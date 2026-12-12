import { env } from '../config/env.js';
import { Challan, Course, Registration, RegistrationSlot, RegistrationWindow, Result, User } from '../models/index.js';
import { AppError, conflict, forbidden, notFound } from '../utils/errors.js';
import { audit, getSettings, notify, registrationNow, withTransaction } from './core.js';

/* ------------------------------------------------------------------ */
/* Course listing cache (display only — never used for seat decisions) */
/* ------------------------------------------------------------------ */
const listingCache = new Map();
const LISTING_TTL_MS = 5000;
export function invalidateCourseCache() {
  listingCache.clear();
}

async function cachedCourses(term, semester) {
  const key = `${term}:${semester ?? 'all'}`;
  const hit = listingCache.get(key);
  if (hit && Date.now() - hit.at < LISTING_TTL_MS) return hit.data;
  const filter = { term, isActive: true, isTestFixture: { $ne: true } };
  if (semester) filter.semester = semester;
  const data = await Course.find(filter)
    .select('code title creditHours semester department programs totalSeats enrolledCount waitlistCounter prerequisites description')
    .sort({ semester: 1, code: 1 })
    .lean();
  listingCache.set(key, { at: Date.now(), data });
  return data;
}

/* ------------------------------------------------------------------ */
/* Eligibility (shared by API, assistant, planner and lottery)         */
/* ------------------------------------------------------------------ */

const reason = (code, message) => ({ code, message });

/**
 * Evaluates every non-seat rule. Returns all failing reasons (not just the first) so the UI and the
 * academic assistant can explain exactly why a student cannot register.
 */
/** Student-level gate (window, slot, fee) that applies to every course in the term. */
export async function studentGate({ student, term, session = null, now, settings, skipWindow = false }) {
  const reasons = [];
  const s = settings ?? (await getSettings());
  const clock = now ?? (await registrationNow()).now;
  if (!student.isActive) reasons.push(reason('ACCOUNT_INACTIVE', 'Your account is not active.'));
  const q = (m) => (session ? m.session(session) : m);
  // Sequential on purpose: operations sharing one transaction session must not run in parallel.
  const window = await q(RegistrationWindow.findOne({ term, semester: student.semester }).lean());
  const slot = await q(RegistrationSlot.findOne({ student: student._id, term }).lean());
  const challan = await q(Challan.findOne({ student: student._id, term }).lean());
  const maxCredits = window?.maxCreditHours ?? s.maxCreditHours;

  if (!skipWindow) {
    if (!window) reasons.push(reason('NO_WINDOW', `No registration window is configured for semester ${student.semester}.`));
    else if (!window.isOpen) reasons.push(reason('WINDOW_CLOSED', `Registration for semester ${student.semester} is closed.`));
    else if (clock < window.opensAt) reasons.push(reason('WINDOW_NOT_OPEN', `Registration for semester ${student.semester} opens on ${fmt(window.opensAt)}.`));
    else if (clock > window.closesAt) reasons.push(reason('WINDOW_CLOSED', `Registration for semester ${student.semester} closed on ${fmt(window.closesAt)}.`));
    else if (window.mode === 'lottery') reasons.push(reason('LOTTERY_MODE', 'This window uses lottery allocation. Submit preferences instead of registering directly.'));

    // Staggered slots: a student may register from the start of their slot until the window closes.
    if (!slot) reasons.push(reason('NO_SLOT', 'You have not been assigned a registration slot.'));
    else if (clock < slot.slotStart) reasons.push(reason('SLOT_NOT_ACTIVE', `Your registration slot starts on ${fmt(slot.slotStart)}.`));
  }

  if (!challan) reasons.push(reason('NO_CHALLAN', `No ${term} fee challan found.`));
  else if (challan.status === 'rejected') reasons.push(reason('FEE_REJECTED', 'Your fee challan was rejected. Contact the accounts office.'));
  else if (challan.status !== 'paid') reasons.push(reason('FEE_UNPAID', 'Your semester fee has not been paid.'));
  if (student.feeDefaulter) reasons.push(reason('FEE_DEFAULTER', 'You are marked as a fee defaulter. Clear outstanding dues first.'));
  return { reasons, maxCredits, window, slot, challan };
}

export async function evaluateEligibility({ student, course, session = null, now, settings, skipWindow = false }) {
  const gate = await studentGate({ student, term: course.term, session, now, settings, skipWindow });
  const { reasons, maxCredits, window, slot } = gate;
  const q = (m) => (session ? m.session(session) : m);
  if (!course.isActive) reasons.push(reason('COURSE_INACTIVE', 'This course is not currently offered.'));

  if (course.semester !== student.semester) reasons.push(reason('WRONG_SEMESTER', `${course.code} is offered to semester ${course.semester}, you are in semester ${student.semester}.`));
  if (course.programs?.length && !course.programs.includes(student.program))
    reasons.push(reason('WRONG_PROGRAM', `${course.code} is not offered to the ${student.program} program.`));

  if (student.registeredCredits + course.creditHours > maxCredits)
    reasons.push(reason('CREDIT_LIMIT', `Adding ${course.code} (${course.creditHours} cr) would take you to ${student.registeredCredits + course.creditHours} credit hours. The limit is ${maxCredits}.`));

  if (course.prerequisites?.length) {
    const passed = await q(Result.find({ student: student._id, status: 'published', courseCode: { $in: course.prerequisites }, gradePoints: { $gt: 0 } }).select('courseCode').lean());
    const have = new Set(passed.map((p) => p.courseCode));
    const missing = course.prerequisites.filter((c) => !have.has(c));
    if (missing.length) reasons.push(reason('PREREQUISITE_MISSING', `Missing prerequisite(s): ${missing.join(', ')}.`));
  }

  return { eligible: reasons.length === 0, reasons, maxCredits, window, slot };
}

const fmt = (d) => new Date(d).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });

/* ------------------------------------------------------------------ */
/* Register                                                            */
/* ------------------------------------------------------------------ */

/**
 * Registers a student for a course, or waitlists them when it is full.
 *
 * Safety (all inside ONE transaction — commit everything or nothing):
 *  1. Conditional atomic increment: enrolledCount is incremented only if enrolledCount < totalSeats.
 *     Two concurrent requests cannot both take the last seat; the loser matches nothing.
 *  2. Conditional credit update on the student (registeredCredits <= max - creditHours) stops two
 *     parallel requests from the same student exceeding the credit limit.
 *  3. Unique partial index on active registrations rejects duplicates even under a race.
 *  If any step fails the transaction aborts and the seat increment is rolled back.
 */
export async function register({ studentId, courseCode, joinWaitlist = false }, ctx) {
  const code = String(courseCode).toUpperCase();
  try {
    const outcome = await withTransaction(async (session) => {
      const settings = await getSettings();
      const clock = await registrationNow();
      const student = await User.findById(studentId).session(session).lean();
      const course = await Course.findOne({ code, term: env.CURRENT_TERM }).session(session).lean();
      if (!student || student.role !== 'student') throw forbidden('Only students can register for courses');
      if (!course) throw notFound(`Course ${code} is not offered this term`);

      const existing = await Registration.findOne({ student: studentId, course: course._id, status: { $in: ['registered', 'waitlisted'] } }).session(session).lean();
      if (existing)
        throw conflict(existing.status === 'registered' ? `You are already registered in ${code}.` : `You are already on the ${code} waitlist (position ${existing.queuePosition}).`, { status: existing.status }, 'ALREADY_REGISTERED');

      const elig = await evaluateEligibility({ student, course, session, now: clock.now, settings });
      if (!elig.eligible) throw new AppError(403, 'NOT_ELIGIBLE', elig.reasons[0].message, { reasons: elig.reasons });

      // (1) atomic seat claim
      const seated = await Course.findOneAndUpdate(
        { _id: course._id, isActive: true, $expr: { $lt: ['$enrolledCount', '$totalSeats'] } },
        { $inc: { enrolledCount: 1 } },
        { new: true, session, projection: { enrolledCount: 1, totalSeats: 1 } }
      );

      if (seated) {
        // (2) atomic credit claim
        const credit = await User.updateOne(
          { _id: studentId, registeredCredits: { $lte: elig.maxCredits - course.creditHours } },
          { $inc: { registeredCredits: course.creditHours } },
          { session }
        );
        if (credit.modifiedCount !== 1) throw new AppError(403, 'NOT_ELIGIBLE', `Credit-hour limit of ${elig.maxCredits} would be exceeded.`, { reasons: [reason('CREDIT_LIMIT', 'Credit-hour limit exceeded')] });

        const [reg] = await Registration.create([{ student: studentId, course: course._id, term: course.term, status: 'registered', creditHours: course.creditHours, source: 'direct' }], { session });
        await audit(ctx, { action: 'registration.registered', entityType: 'Registration', entityId: reg._id, next: { course: code, enrolledCount: seated.enrolledCount, totalSeats: seated.totalSeats } }, session);
        await notify(studentId, { type: 'registration_success', title: `Registered in ${code}`, message: `You are registered in ${code} ${course.title}.`, link: '/student/courses' }, session);
        return { status: 'registered', registrationId: String(reg._id), course: code, remainingSeats: seated.totalSeats - seated.enrolledCount };
      }

      // Course full
      if (!joinWaitlist) throw conflict(`${code} is full. You can join the waitlist.`, { waitlistAvailable: true }, 'COURSE_FULL');
      const counter = await Course.findOneAndUpdate({ _id: course._id }, { $inc: { waitlistCounter: 1 } }, { new: true, session, projection: { waitlistCounter: 1 } });
      const [reg] = await Registration.create(
        [{ student: studentId, course: course._id, term: course.term, status: 'waitlisted', queuePosition: counter.waitlistCounter, creditHours: course.creditHours, source: 'direct' }],
        { session }
      );
      await audit(ctx, { action: 'registration.waitlisted', entityType: 'Registration', entityId: reg._id, next: { course: code, queuePosition: reg.queuePosition } }, session);
      await notify(studentId, { type: 'waitlist_confirmed', title: `Waitlisted for ${code}`, message: `${code} is full. You are number ${reg.queuePosition} on the waitlist and will be promoted automatically if a seat opens.`, link: '/student/courses' }, session);
      return { status: 'waitlisted', registrationId: String(reg._id), course: code, queuePosition: reg.queuePosition };
    });
    invalidateCourseCache();
    return outcome;
  } catch (err) {
    if (err?.code === 11000) throw conflict(`You are already registered or waitlisted in ${code}.`, undefined, 'ALREADY_REGISTERED');
    if (err instanceof AppError && ['NOT_ELIGIBLE', 'COURSE_FULL', 'ALREADY_REGISTERED'].includes(err.code)) {
      await audit(ctx, { action: 'registration.rejected', entityType: 'Course', entityId: code, outcome: 'failure', meta: { code: err.code, reasons: err.details?.reasons?.map((r) => r.code) } });
    }
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/* Waitlist promotion                                                  */
/* ------------------------------------------------------------------ */

/** Removes a waitlist position and shifts everyone behind it forward. Keeps waitlistCounter == waitlist length. */
async function closeQueueGap(courseId, position, session) {
  await Registration.updateMany({ course: courseId, status: 'waitlisted', queuePosition: { $gt: position } }, { $inc: { queuePosition: -1 } }, { session });
  await Course.updateOne({ _id: courseId, waitlistCounter: { $gt: 0 } }, { $inc: { waitlistCounter: -1 } }, { session });
}

/**
 * Promotes the earliest ELIGIBLE waitlisted student into each free seat. Students whose fee is unpaid,
 * who are defaulters, or who would exceed the credit limit are skipped and keep their position.
 * Must be called inside a transaction.
 */
export async function promoteFromWaitlist(courseId, session, ctx) {
  const promoted = [];
  const settings = await getSettings();
  for (;;) {
    const course = await Course.findById(courseId).session(session).lean();
    if (!course || course.enrolledCount >= course.totalSeats) break;

    const queue = await Registration.find({ course: courseId, status: 'waitlisted' }).sort({ queuePosition: 1 }).session(session).lean();
    let chosen = null;
    const skipped = [];
    for (const entry of queue) {
      const student = await User.findById(entry.student).session(session).lean();
      const elig = await evaluateEligibility({ student, course, session, settings, skipWindow: true });
      if (elig.eligible) {
        chosen = { entry, student, maxCredits: elig.maxCredits };
        break;
      }
      skipped.push({ rollNumber: student?.rollNumber, reasons: elig.reasons.map((r) => r.code) });
    }
    if (!chosen) break;

    const seat = await Course.updateOne({ _id: courseId, $expr: { $lt: ['$enrolledCount', '$totalSeats'] } }, { $inc: { enrolledCount: 1 } }, { session });
    if (seat.modifiedCount !== 1) break;
    const credit = await User.updateOne(
      { _id: chosen.student._id, registeredCredits: { $lte: chosen.maxCredits - course.creditHours } },
      { $inc: { registeredCredits: course.creditHours } },
      { session }
    );
    if (credit.modifiedCount !== 1) throw conflict('Concurrent change while promoting waitlist, retry', undefined, 'RETRY');

    const oldPos = chosen.entry.queuePosition;
    await Registration.updateOne({ _id: chosen.entry._id, status: 'waitlisted' }, { $set: { status: 'registered', queuePosition: null, promotedAt: new Date(), source: 'promotion' } }, { session });
    await closeQueueGap(courseId, oldPos, session);
    await audit(ctx, { action: 'registration.waitlist_promoted', entityType: 'Registration', entityId: chosen.entry._id, previous: { status: 'waitlisted', queuePosition: oldPos }, next: { status: 'registered' }, meta: { course: course.code, student: chosen.student.rollNumber, skipped } }, session);
    await notify(chosen.student._id, { type: 'waitlist_promoted', title: `Seat confirmed in ${course.code}`, message: `A seat opened in ${course.code} ${course.title} and you have been registered automatically.`, link: '/student/courses' }, session);
    promoted.push(chosen.student.rollNumber);
  }
  return promoted;
}

/* ------------------------------------------------------------------ */
/* Drop                                                                */
/* ------------------------------------------------------------------ */

export async function drop({ registrationId, actor }, ctx) {
  const result = await withTransaction(async (session) => {
    const reg = await Registration.findById(registrationId).populate('course').session(session);
    if (!reg || !['registered', 'waitlisted'].includes(reg.status)) throw notFound('Active registration not found');
    if (actor.role === 'student' && String(reg.student) !== actor.id) throw forbidden('You can only drop your own courses');

    if (actor.role === 'student') {
      const settings = await getSettings();
      const student = await User.findById(reg.student).session(session).lean();
      const window = await RegistrationWindow.findOne({ term: reg.term, semester: student.semester }).session(session).lean();
      const { now } = await registrationNow();
      const windowOpen = window && window.isOpen && now >= window.opensAt && now <= window.closesAt;
      if (!windowOpen && !settings.allowDropAfterWindow) throw forbidden('Courses can only be dropped while your registration window is open.', 'DROP_NOT_ALLOWED');
    }

    const wasStatus = reg.status;
    const pos = reg.queuePosition;
    const updated = await Registration.findOneAndUpdate(
      { _id: reg._id, status: wasStatus },
      { $set: { status: 'dropped', droppedAt: new Date(), queuePosition: null } },
      { new: true, session }
    );
    if (!updated) throw conflict('Registration changed, refresh and try again', undefined, 'RETRY');

    let promoted = [];
    if (wasStatus === 'registered') {
      await Course.updateOne({ _id: reg.course._id, enrolledCount: { $gt: 0 } }, { $inc: { enrolledCount: -1 } }, { session });
      await User.updateOne({ _id: reg.student, registeredCredits: { $gte: reg.creditHours } }, { $inc: { registeredCredits: -reg.creditHours } }, { session });
      await audit(ctx, { action: 'registration.dropped', entityType: 'Registration', entityId: reg._id, previous: { status: wasStatus }, next: { status: 'dropped' }, meta: { course: reg.course.code } }, session);
      promoted = await promoteFromWaitlist(reg.course._id, session, ctx);
    } else {
      await closeQueueGap(reg.course._id, pos, session);
      await audit(ctx, { action: 'registration.waitlist_left', entityType: 'Registration', entityId: reg._id, previous: { status: wasStatus, queuePosition: pos }, next: { status: 'dropped' }, meta: { course: reg.course.code } }, session);
    }
    return { dropped: String(reg._id), course: reg.course.code, previousStatus: wasStatus, promoted };
  });
  invalidateCourseCache();
  return result;
}

/* ------------------------------------------------------------------ */
/* Admin: seat capacity                                                */
/* ------------------------------------------------------------------ */

/** Capacity cannot drop below current registrations; raising it promotes waitlisted students. */
export async function changeCapacity({ courseId, totalSeats }, ctx) {
  const result = await withTransaction(async (session) => {
    const before = await Course.findById(courseId).session(session).lean();
    if (!before) throw notFound('Course not found');
    const updated = await Course.findOneAndUpdate({ _id: courseId, enrolledCount: { $lte: totalSeats } }, { $set: { totalSeats } }, { new: true, session });
    if (!updated)
      throw conflict(
        `Cannot set capacity to ${totalSeats}: ${before.enrolledCount} students are already registered. Drop or move students first.`,
        { enrolledCount: before.enrolledCount },
        'CAPACITY_BELOW_ENROLLMENT'
      );
    await audit(ctx, { action: 'course.capacity_changed', entityType: 'Course', entityId: courseId, previous: { totalSeats: before.totalSeats }, next: { totalSeats } }, session);
    const promoted = totalSeats > before.totalSeats ? await promoteFromWaitlist(courseId, session, ctx) : [];
    return { course: updated.code, totalSeats, promoted };
  });
  invalidateCourseCache();
  return result;
}

/* ------------------------------------------------------------------ */
/* Read models                                                         */
/* ------------------------------------------------------------------ */

export async function availableCoursesFor(studentId) {
  const student = await User.findById(studentId).lean();
  const [courses, mine, clock] = await Promise.all([
    cachedCourses(env.CURRENT_TERM, null),
    Registration.find({ student: studentId, term: env.CURRENT_TERM, status: { $in: ['registered', 'waitlisted'] } }).lean(),
    registrationNow()
  ]);
  const myMap = new Map(mine.map((r) => [String(r.course), r]));
  const gate = await studentGate({ student, term: env.CURRENT_TERM, now: clock.now });
  return {
    clock: { now: clock.now, simulated: clock.simulated },
    student: { semester: student.semester, program: student.program, registeredCredits: student.registeredCredits, maxCredits: gate.maxCredits },
    general: { eligible: gate.reasons.length === 0, reasons: gate.reasons, window: gate.window, slot: gate.slot },
    courses: courses.map((c) => {
      const r = myMap.get(String(c._id));
      return {
        id: String(c._id),
        code: c.code,
        title: c.title,
        creditHours: c.creditHours,
        semester: c.semester,
        totalSeats: c.totalSeats,
        occupiedSeats: c.enrolledCount,
        remainingSeats: Math.max(0, c.totalSeats - c.enrolledCount),
        waitlistLength: c.waitlistCounter,
        prerequisites: c.prerequisites,
        description: c.description,
        forMySemester: c.semester === student.semester,
        myStatus: r?.status ?? null,
        myQueuePosition: r?.queuePosition ?? null,
        registrationId: r ? String(r._id) : null
      };
    })
  };
}

export async function myRegistrations(studentId) {
  const regs = await Registration.find({ student: studentId, term: env.CURRENT_TERM, status: { $in: ['registered', 'waitlisted'] } })
    .populate('course', 'code title creditHours semester totalSeats enrolledCount')
    .sort({ status: 1, createdAt: 1 })
    .lean();
  const registered = regs.filter((r) => r.status === 'registered');
  return {
    registered,
    waitlisted: regs.filter((r) => r.status === 'waitlisted'),
    totalCredits: registered.reduce((s, r) => s + r.creditHours, 0)
  };
}

export async function courseRoster(courseId, { status } = {}) {
  const filter = { course: courseId, status: status ? status : { $in: ['registered', 'waitlisted'] } };
  return Registration.find(filter).populate('student', 'name rollNumber email program semester').sort({ status: 1, queuePosition: 1, createdAt: 1 }).lean();
}
