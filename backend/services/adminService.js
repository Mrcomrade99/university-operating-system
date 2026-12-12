import { stringify } from 'csv-stringify/sync';
import { env } from '../config/env.js';
import { AuditLog, Challan, Course, Registration, RegistrationSlot, RegistrationWindow, Result, User } from '../models/index.js';
import { badRequest, notFound } from '../utils/errors.js';
import { academicSummary } from '../utils/grading.js';
import { escapeRegex } from '../utils/respond.js';
import { audit, getSettings, notify, registrationNow, setSetting } from './core.js';
import { feeSummary } from './feeService.js';
import { changeCapacity, courseRoster, invalidateCourseCache } from './registrationService.js';

/* ---------------- Dashboard ---------------- */

export async function adminOverview() {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const [students, teachers, fees, todaysRegs, activeCourses, courses, windows, recent, clock] = await Promise.all([
    User.countDocuments({ role: 'student', rollNumber: { $not: /^LT-/ } }),
    User.countDocuments({ role: 'teacher' }),
    feeSummary(),
    Registration.countDocuments({ createdAt: { $gte: startOfDay }, source: { $ne: 'dataset' } }),
    Course.countDocuments({ isActive: true, isTestFixture: { $ne: true }, term: env.CURRENT_TERM }),
    Course.find({ isActive: true, isTestFixture: { $ne: true }, term: env.CURRENT_TERM }).select('code title totalSeats enrolledCount waitlistCounter semester').lean(),
    RegistrationWindow.find({ term: env.CURRENT_TERM }).sort({ semester: 1 }).lean(),
    AuditLog.find({}).sort({ createdAt: -1 }).limit(10).lean(),
    registrationNow()
  ]);
  const nearlyFull = courses.filter((c) => c.totalSeats > 0 && c.enrolledCount / c.totalSeats >= 0.8).map((c) => ({ code: c.code, title: c.title, enrolled: c.enrolledCount, total: c.totalSeats, waitlist: c.waitlistCounter }));
  const now = clock.now;
  const openWindows = windows.filter((w) => w.isOpen && now >= w.opensAt && now <= w.closesAt);
  return {
    totals: { students, teachers, activeCourses, todaysRegistrations: todaysRegs, paidChallans: fees.paid, unpaidChallans: fees.generated, rejectedChallans: fees.rejected },
    fees,
    nearlyFull,
    windows,
    currentWindow: openWindows.map((w) => w.semester),
    clock,
    enrollment: courses.map((c) => ({ code: c.code, semester: c.semester, enrolled: c.enrolledCount, total: c.totalSeats })).sort((a, b) => a.code.localeCompare(b.code)),
    recentActivity: recent
  };
}

/** Registrations per day for the last N days (activity chart). */
export async function registrationActivity(days = 14) {
  const since = new Date(Date.now() - days * 86_400_000);
  return Registration.aggregate([
    { $match: { createdAt: { $gte: since } } },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+05:00' } }, registered: { $sum: { $cond: [{ $ne: ['$status', 'waitlisted'] }, 1, 0] } }, waitlisted: { $sum: { $cond: [{ $eq: ['$status', 'waitlisted'] }, 1, 0] } } } },
    { $project: { _id: 0, date: '$_id', registered: 1, waitlisted: 1 } },
    { $sort: { date: 1 } }
  ]);
}

/* ---------------- Students ---------------- */

export async function listUsers({ role = 'student', q, semester, feeStatus, skip, limit }) {
  const filter = { role, rollNumber: { $not: /^LT-/ } };
  if (semester) filter.semester = semester;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { rollNumber: rx }, { email: rx }];
  }
  if (feeStatus === 'defaulter') filter.feeDefaulter = true;
  let ids = null;
  if (feeStatus && feeStatus !== 'defaulter') {
    ids = await Challan.find({ term: env.CURRENT_TERM, status: feeStatus }).distinct('student');
    filter._id = { $in: ids };
  }
  const [items, total] = await Promise.all([User.find(filter).sort({ rollNumber: 1 }).skip(skip).limit(limit).lean(), User.countDocuments(filter)]);
  const challans = await Challan.find({ student: { $in: items.map((i) => i._id) }, term: env.CURRENT_TERM }).select('student status challanNumber').lean();
  const cm = new Map(challans.map((c) => [String(c.student), c]));
  return { items: items.map(({ passwordHash, ...u }) => ({ ...u, challanStatus: cm.get(String(u._id))?.status ?? null })), total };
}

export async function studentProfile(studentId) {
  const user = await User.findById(studentId).lean();
  if (!user || user.role !== 'student') throw notFound('Student not found');
  const [challans, regs, results, slot] = await Promise.all([
    Challan.find({ student: studentId }).lean(),
    Registration.find({ student: studentId }).populate('course', 'code title creditHours').sort({ createdAt: -1 }).lean(),
    Result.find({ student: studentId }).sort({ semester: 1, courseCode: 1 }).lean(),
    RegistrationSlot.findOne({ student: studentId, term: env.CURRENT_TERM }).lean()
  ]);
  const published = results.filter((r) => r.status === 'published');
  const { passwordHash, ...safe } = user;
  return { user: safe, challans, registrations: regs, results, academic: academicSummary(published), slot };
}

/** Defaulter flag change through an explicit, reasoned, audited workflow. */
export async function setFeeDefaulter({ studentId, feeDefaulter, reason }, ctx) {
  const before = await User.findById(studentId).lean();
  if (!before || before.role !== 'student') throw notFound('Student not found');
  await User.updateOne({ _id: studentId }, { $set: { feeDefaulter } });
  await audit(ctx, { action: 'user.fee_defaulter_changed', entityType: 'User', entityId: studentId, previous: { feeDefaulter: before.feeDefaulter }, next: { feeDefaulter }, meta: { reason } });
  return { feeDefaulter };
}

export async function setUserActive({ userId, isActive, reason }, ctx) {
  const before = await User.findById(userId).lean();
  if (!before) throw notFound('User not found');
  if (String(before._id) === ctx.actor) throw badRequest('You cannot deactivate your own account');
  await User.updateOne({ _id: userId }, { $set: { isActive } });
  await audit(ctx, { action: 'user.active_changed', entityType: 'User', entityId: userId, previous: { isActive: before.isActive }, next: { isActive }, meta: { reason } });
  return { isActive };
}

/* ---------------- Courses ---------------- */

export async function adminCourses({ q, semester, skip, limit }) {
  const filter = { term: env.CURRENT_TERM, isTestFixture: { $ne: true } };
  if (semester) filter.semester = semester;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ code: rx }, { title: rx }];
  }
  const [items, total] = await Promise.all([Course.find(filter).populate('instructors', 'name rollNumber').sort({ semester: 1, code: 1 }).skip(skip).limit(limit).lean({ virtuals: true }), Course.countDocuments(filter)]);
  return { items, total };
}

export async function createCourse(input, ctx) {
  const course = await Course.create({ ...input, term: env.CURRENT_TERM, enrolledCount: 0, waitlistCounter: 0 });
  invalidateCourseCache();
  await audit(ctx, { action: 'course.created', entityType: 'Course', entityId: course._id, next: input });
  return course.toJSON();
}

export async function updateCourse(courseId, input, ctx) {
  const before = await Course.findById(courseId).lean();
  if (!before) throw notFound('Course not found');
  const { totalSeats, ...rest } = input;
  let capacity = null;
  if (totalSeats !== undefined && totalSeats !== before.totalSeats) capacity = await changeCapacity({ courseId, totalSeats }, ctx);
  if (Object.keys(rest).length) {
    if (rest.code && rest.code !== before.code) throw badRequest('Course code cannot be changed after creation');
    await Course.updateOne({ _id: courseId }, { $set: rest }, { runValidators: true });
    await audit(ctx, { action: rest.isActive === undefined ? 'course.updated' : rest.isActive ? 'course.activated' : 'course.deactivated', entityType: 'Course', entityId: courseId, previous: Object.fromEntries(Object.keys(rest).map((k) => [k, before[k]])), next: rest });
  }
  invalidateCourseCache();
  return { course: await Course.findById(courseId).lean({ virtuals: true }), capacity };
}

export async function registrationsCsv(courseId) {
  const course = await Course.findById(courseId).lean();
  if (!course) throw notFound('Course not found');
  const rows = await courseRoster(courseId);
  return {
    filename: `${course.code}-registrations.csv`,
    csv: stringify(
      rows.map((r) => ({ courseCode: course.code, rollNumber: r.student.rollNumber, name: r.student.name, program: r.student.program, status: r.status, queuePosition: r.queuePosition ?? '', registeredAt: r.createdAt.toISOString() })),
      { header: true }
    )
  };
}

/* ---------------- Windows, slots, settings ---------------- */

export async function listWindows() {
  const [windows, settings, clock] = await Promise.all([RegistrationWindow.find({ term: env.CURRENT_TERM }).sort({ semester: 1 }).lean(), getSettings({ fresh: true }), registrationNow()]);
  return { windows, settings, clock };
}

export async function updateWindow(windowId, input, ctx) {
  const before = await RegistrationWindow.findById(windowId).lean();
  if (!before) throw notFound('Window not found');
  const next = { ...input };
  const opens = new Date(next.opensAt ?? before.opensAt);
  const closes = new Date(next.closesAt ?? before.closesAt);
  if (closes <= opens) throw badRequest('Window must close after it opens');
  const updated = await RegistrationWindow.findByIdAndUpdate(windowId, { $set: { ...next, updatedBy: ctx.actor } }, { new: true, runValidators: true }).lean();
  await audit(ctx, { action: 'registration.window_updated', entityType: 'RegistrationWindow', entityId: windowId, previous: { isOpen: before.isOpen, opensAt: before.opensAt, closesAt: before.closesAt, maxCreditHours: before.maxCreditHours, mode: before.mode }, next });
  if (!before.isOpen && updated.isOpen) {
    const students = await User.find({ role: 'student', semester: updated.semester, isActive: true }).distinct('_id');
    await notify(students, { type: 'registration_opened', title: `Registration open for semester ${updated.semester}`, message: `Registration runs until ${updated.closesAt.toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}. Check your slot on the dashboard.`, link: '/student/registration', dedupeKey: `winopen:${windowId}:${updated.opensAt.toISOString()}` });
  }
  invalidateCourseCache();
  return updated;
}

export async function listSlots({ semester, q, skip, limit }) {
  const filter = { term: env.CURRENT_TERM };
  if (semester) filter.semester = semester;
  if (q) {
    const ids = await User.find({ rollNumber: new RegExp(escapeRegex(q), 'i') }).distinct('_id');
    filter.student = { $in: ids };
  }
  const [items, total] = await Promise.all([RegistrationSlot.find(filter).populate('student', 'name rollNumber').sort({ slotStart: 1 }).skip(skip).limit(limit).lean(), RegistrationSlot.countDocuments(filter)]);
  return { items, total };
}

export async function updateSlot(slotId, { slotStart, slotEnd }, ctx) {
  if (new Date(slotEnd) <= new Date(slotStart)) throw badRequest('Slot must end after it starts');
  const before = await RegistrationSlot.findById(slotId).lean();
  if (!before) throw notFound('Slot not found');
  const s = await RegistrationSlot.findByIdAndUpdate(slotId, { $set: { slotStart, slotEnd } }, { new: true }).lean();
  await audit(ctx, { action: 'registration.slot_updated', entityType: 'RegistrationSlot', entityId: slotId, previous: { slotStart: before.slotStart, slotEnd: before.slotEnd }, next: { slotStart, slotEnd } });
  return s;
}

/** Registration Clock: pins "now" for window/slot checks during demos. Fully audited and visible to all users. */
export async function setRegistrationClock({ clock }, ctx) {
  const before = (await getSettings({ fresh: true })).registrationClock;
  if (clock && Number.isNaN(new Date(clock).getTime())) throw badRequest('Invalid date');
  await setSetting('registrationClock', clock ? new Date(clock).toISOString() : null, ctx.actor);
  await audit(ctx, { action: 'settings.registration_clock_changed', entityType: 'Setting', entityId: 'registrationClock', previous: { value: before }, next: { value: clock ?? null } });
  invalidateCourseCache();
  return registrationNow();
}

export async function updateSettings(input, ctx) {
  const before = await getSettings({ fresh: true });
  for (const [k, v] of Object.entries(input)) await setSetting(k, v, ctx.actor);
  await audit(ctx, { action: 'settings.updated', entityType: 'Setting', previous: Object.fromEntries(Object.keys(input).map((k) => [k, before[k]])), next: input });
  return getSettings({ fresh: true });
}

/* ---------------- Waitlists & utilisation ---------------- */

export async function seatUtilisation() {
  const courses = await Course.find({ term: env.CURRENT_TERM, isTestFixture: { $ne: true } }).select('code title semester totalSeats enrolledCount waitlistCounter isActive').sort({ semester: 1, code: 1 }).lean();
  return courses.map((c) => ({ ...c, utilisation: c.totalSeats ? Math.round((c.enrolledCount / c.totalSeats) * 100) : 0 }));
}

export async function adminRegistrations({ status, courseCode, q, skip, limit }) {
  const filter = { term: env.CURRENT_TERM };
  if (status) filter.status = status;
  if (courseCode) {
    const c = await Course.findOne({ code: courseCode.toUpperCase() }).select('_id').lean();
    filter.course = c?._id ?? null;
  }
  if (q) filter.student = { $in: await User.find({ $or: [{ rollNumber: new RegExp(escapeRegex(q), 'i') }, { name: new RegExp(escapeRegex(q), 'i') }] }).distinct('_id') };
  const [items, total] = await Promise.all([
    Registration.find(filter).populate('student', 'name rollNumber semester').populate('course', 'code title').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Registration.countDocuments(filter)
  ]);
  return { items, total };
}

export async function assignInstructor({ courseId, teacherId, assign }, ctx) {
  const teacher = await User.findOne({ _id: teacherId, role: 'teacher' }).lean();
  if (!teacher) throw notFound('Teacher not found');
  const update = assign ? { $addToSet: { instructors: teacherId } } : { $pull: { instructors: teacherId } };
  const c = await Course.findByIdAndUpdate(courseId, update, { new: true }).lean();
  if (!c) throw notFound('Course not found');
  await audit(ctx, { action: assign ? 'course.instructor_assigned' : 'course.instructor_removed', entityType: 'Course', entityId: courseId, next: { teacher: teacher.rollNumber } });
  return c;
}

/** Fee report CSV. */
export async function feeCsv({ status }) {
  const filter = { term: env.CURRENT_TERM };
  if (status) filter.status = status;
  const rows = await Challan.find(filter).populate('student', 'name rollNumber program semester').sort({ challanNumber: 1 }).lean();
  return stringify(
    rows.map((c) => ({ challanNumber: c.challanNumber, rollNumber: c.student?.rollNumber, name: c.student?.name, program: c.student?.program, semester: c.student?.semester, amount: c.amount, adjustments: (c.adjustments ?? []).reduce((s, a) => s + a.amount, 0), status: c.status, dueDate: c.dueDate?.toISOString().slice(0, 10), paidAt: c.paidAt?.toISOString() ?? '', paymentReference: c.paymentReference ?? '' })),
    { header: true }
  );
}

