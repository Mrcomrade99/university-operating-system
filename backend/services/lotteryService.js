import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { Course, LotteryPreference, LotteryRun, Registration, RegistrationWindow, User } from '../models/index.js';
import { AppError, badRequest, conflict, notFound } from '../utils/errors.js';
import { audit, notify, registrationNow, withTransaction } from './core.js';
import { evaluateEligibility, invalidateCourseCache } from './registrationService.js';

/**
 * Fair lottery allocation (optional mode, per semester window).
 *
 * Transparency: before the draw the admin "commits" — the server generates a random seed and publishes
 * only SHA-256(seed). The draw then shuffles the alphabetically sorted entrant list with a deterministic PRNG
 * seeded from that seed. After the draw the seed is revealed, so anyone can recompute the order and check it
 * against the published commitment. Administrators cannot choose or re-roll the seed after seeing entrants.
 */

/** Deterministic PRNG (SHA-256 counter mode) → uniform integers without modulo bias. */
export function seededShuffle(items, seed) {
  const arr = [...items];
  let counter = 0;
  const nextUint32 = () => {
    const h = crypto.createHash('sha256').update(`${seed}:${counter++}`).digest();
    return h.readUInt32BE(0);
  };
  const randBelow = (n) => {
    const limit = Math.floor(0x1_0000_0000 / n) * n;
    for (;;) {
      const x = nextUint32();
      if (x < limit) return x % n;
    }
  };
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = randBelow(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const commitmentFor = (seed) => crypto.createHash('sha256').update(seed).digest('hex');

async function assertLotteryWindow(semester, { requireOpen }) {
  const w = await RegistrationWindow.findOne({ term: env.CURRENT_TERM, semester }).lean();
  if (!w || w.mode !== 'lottery') throw badRequest(`Semester ${semester} is not in lottery mode.`);
  const { now } = await registrationNow();
  const open = w.isOpen && now >= w.opensAt && now <= w.closesAt;
  if (requireOpen && !open) throw conflict('The preference submission period is not open.', undefined, 'PREFERENCES_CLOSED');
  if (!requireOpen && open) throw conflict('Close preference submissions before drawing.', undefined, 'PREFERENCES_OPEN');
  return w;
}

export async function submitPreference({ studentId, courseCode }, ctx) {
  const student = await User.findById(studentId).lean();
  const course = await Course.findOne({ code: courseCode.toUpperCase(), term: env.CURRENT_TERM }).lean();
  if (!course) throw notFound('Course not found');
  await assertLotteryWindow(student.semester, { requireOpen: true });
  const elig = await evaluateEligibility({ student, course, skipWindow: true });
  if (!elig.eligible) throw new AppError(403, 'NOT_ELIGIBLE', elig.reasons[0].message, { reasons: elig.reasons });
  await LotteryPreference.updateOne({ student: studentId, course: course._id, term: env.CURRENT_TERM }, { $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  await audit(ctx, { action: 'lottery.preference_submitted', entityType: 'Course', entityId: course.code });
  return { course: course.code, submitted: true };
}

export async function withdrawPreference({ studentId, courseCode }) {
  const course = await Course.findOne({ code: courseCode.toUpperCase(), term: env.CURRENT_TERM }).lean();
  if (!course) throw notFound('Course not found');
  const student = await User.findById(studentId).lean();
  await assertLotteryWindow(student.semester, { requireOpen: true });
  await LotteryPreference.deleteOne({ student: studentId, course: course._id, term: env.CURRENT_TERM });
  return { withdrawn: true };
}

export async function myPreferences(studentId) {
  return LotteryPreference.find({ student: studentId, term: env.CURRENT_TERM }).populate('course', 'code title creditHours totalSeats enrolledCount').lean();
}

export async function commit(courseId, ctx) {
  const course = await Course.findById(courseId).lean();
  if (!course) throw notFound('Course not found');
  await assertLotteryWindow(course.semester, { requireOpen: false });
  const existing = await LotteryRun.findOne({ course: courseId, term: env.CURRENT_TERM }).lean();
  if (existing) throw conflict('A lottery has already been committed for this course and cannot be re-rolled.', undefined, 'ALREADY_COMMITTED');
  const seed = crypto.randomBytes(32).toString('hex');
  // The seed is stored server-side but is not returned by any API until after the draw.
  const run = await LotteryRun.create({ course: courseId, term: env.CURRENT_TERM, seedCommitment: commitmentFor(seed), seed, runBy: ctx.actor });
  await audit(ctx, { action: 'lottery.committed', entityType: 'LotteryRun', entityId: run._id, next: { course: course.code, seedCommitment: run.seedCommitment } });
  return { runId: String(run._id), course: course.code, seedCommitment: run.seedCommitment };
}

export async function draw(courseId, ctx) {
  const result = await withTransaction(async (session) => {
    const run = await LotteryRun.findOne({ course: courseId, term: env.CURRENT_TERM, status: 'committed' }).session(session);
    if (!run) throw conflict('Commit the lottery first (or it has already been drawn).', undefined, 'NOT_COMMITTED');
    const course = await Course.findById(courseId).session(session).lean();
    const prefs = await LotteryPreference.find({ course: courseId, term: env.CURRENT_TERM }).populate('student').session(session).lean();

    const entrants = [];
    const maxCreditsByRoll = new Map();
    for (const p of prefs) {
      const elig = await evaluateEligibility({ student: p.student, course, session, skipWindow: true });
      const already = await Registration.exists({ student: p.student._id, course: courseId, status: { $in: ['registered', 'waitlisted'] } }).session(session);
      if (elig.eligible && !already) {
        entrants.push(p.student.rollNumber);
        maxCreditsByRoll.set(p.student.rollNumber, elig.maxCredits);
      }
    }
    entrants.sort();
    const order = seededShuffle(entrants, run.seed);
    const seats = Math.max(0, course.totalSeats - course.enrolledCount);
    const winners = [];
    const waitlisted = [];
    for (const roll of order) {
      const st = prefs.find((p) => p.student.rollNumber === roll).student;
      if (winners.length < seats) {
        const seat = await Course.updateOne({ _id: courseId, $expr: { $lt: ['$enrolledCount', '$totalSeats'] } }, { $inc: { enrolledCount: 1 } }, { session });
        const credit = await User.updateOne({ _id: st._id, registeredCredits: { $lte: maxCreditsByRoll.get(roll) - course.creditHours } }, { $inc: { registeredCredits: course.creditHours } }, { session });
        if (seat.modifiedCount === 1 && credit.modifiedCount === 1) {
          await Registration.create([{ student: st._id, course: courseId, term: env.CURRENT_TERM, status: 'registered', creditHours: course.creditHours, source: 'lottery' }], { session });
          winners.push(roll);
          continue;
        }
        if (seat.modifiedCount === 1) await Course.updateOne({ _id: courseId }, { $inc: { enrolledCount: -1 } }, { session });
      }
      const c = await Course.findOneAndUpdate({ _id: courseId }, { $inc: { waitlistCounter: 1 } }, { new: true, session });
      await Registration.create([{ student: st._id, course: courseId, term: env.CURRENT_TERM, status: 'waitlisted', queuePosition: c.waitlistCounter, creditHours: course.creditHours, source: 'lottery' }], { session });
      waitlisted.push(roll);
    }
    Object.assign(run, { entrants, order, winners, waitlisted, seatsAvailable: seats, status: 'drawn', drawnAt: new Date() });
    await run.save({ session });
    await audit(ctx, { action: 'lottery.drawn', entityType: 'LotteryRun', entityId: run._id, next: { course: course.code, entrants: entrants.length, winners: winners.length, seed: run.seed } }, session);
    const ids = prefs.map((p) => p.student);
    for (const st of ids) {
      const won = winners.includes(st.rollNumber);
      if (!entrants.includes(st.rollNumber)) continue;
      await notify(st._id, { type: won ? 'registration_success' : 'waitlist_confirmed', title: won ? `Lottery: seat in ${course.code}` : `Lottery: waitlisted for ${course.code}`, message: won ? `You won a seat in ${course.code}.` : `You were not drawn for ${course.code} and are on the waitlist.`, link: '/student/courses' }, session);
    }
    return publicRun(run, course);
  });
  invalidateCourseCache();
  return result;
}

const publicRun = (run, course) => ({
  id: String(run._id),
  course: course ? { code: course.code, title: course.title } : undefined,
  status: run.status,
  seedCommitment: run.seedCommitment,
  seed: run.status === 'drawn' ? run.seed : null, // revealed only after the draw
  seatsAvailable: run.seatsAvailable,
  entrants: run.entrants,
  order: run.order,
  winners: run.winners,
  waitlisted: run.waitlisted,
  drawnAt: run.drawnAt,
  verification: run.status === 'drawn' ? 'Recompute: sha256(seed) must equal seedCommitment; seededShuffle(sorted entrants, seed) must equal order.' : null
});

export async function listRuns() {
  const runs = await LotteryRun.find({ term: env.CURRENT_TERM }).populate('course', 'code title').sort({ createdAt: -1 }).lean();
  return runs.map((r) => publicRun(r, r.course));
}

/** Anyone (authenticated) can independently verify a drawn lottery. */
export async function verifyRun(runId) {
  const run = await LotteryRun.findById(runId).lean();
  if (!run || run.status !== 'drawn') throw notFound('Drawn lottery not found');
  const commitmentOk = commitmentFor(run.seed) === run.seedCommitment;
  const recomputed = seededShuffle([...run.entrants].sort(), run.seed);
  const orderOk = JSON.stringify(recomputed) === JSON.stringify(run.order);
  return { commitmentOk, orderOk, valid: commitmentOk && orderOk };
}
