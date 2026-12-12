import { env } from '../config/env.js';
import { Course, Exam, ExamAttempt, Registration } from '../models/index.js';
import { detectClashes } from '../utils/clash.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { examInterval, pkDateTime } from '../utils/time.js';
import { audit, notify, withTransaction } from './core.js';
import { feeStatus } from './feeService.js';

/* ------------------------------------------------------------------ */
/* Authorization helpers                                               */
/* ------------------------------------------------------------------ */

export async function assertCanManageCourse(user, courseId) {
  const course = await Course.findById(courseId).lean();
  if (!course) throw notFound('Course not found');
  if (user.role === 'admin') return course;
  if (user.role === 'teacher' && course.instructors?.some((i) => String(i) === user.id)) return course;
  throw forbidden('You are not assigned to this course');
}

export async function teacherCourseIds(userId) {
  const list = await Course.find({ instructors: userId }).select('_id').lean();
  return list.map((c) => c._id);
}

/* ------------------------------------------------------------------ */
/* Date sheet (scheduled exams)                                        */
/* ------------------------------------------------------------------ */

const scheduleFields = (e) => ({ date: e.date, startTime: e.startTime, durationMinutes: e.durationMinutes, room: e.room });

async function scheduledExamsWithCourse(filter = {}) {
  return Exam.find({ mode: 'scheduled', term: env.CURRENT_TERM, ...filter }).populate('course', 'code title semester creditHours').sort({ startsAt: 1, room: 1 }).lean();
}

async function studentsByCourseCode(courseIds) {
  const regs = await Registration.find({ course: { $in: courseIds }, status: 'registered' }).populate('course', 'code').select('student course').lean();
  const map = new Map();
  for (const r of regs) {
    const code = r.course.code;
    if (!map.has(code)) map.set(code, new Set());
    map.get(code).add(String(r.student));
  }
  return map;
}

/** Runs clash detection for every scheduled exam in the term. */
export async function dateSheetClashes() {
  const exams = await scheduledExamsWithCourse();
  const byCourse = await studentsByCourseCode(exams.map((e) => e.course._id));
  const flat = exams.map((e) => ({ id: String(e._id), courseCode: e.course.code, semester: e.course.semester, room: e.room, date: e.date, startTime: e.startTime, durationMinutes: e.durationMinutes }));
  return { clashes: detectClashes(flat, byCourse), examCount: exams.length };
}

export async function listDateSheet(user) {
  let filter = {};
  if (user.role === 'teacher') filter = { course: { $in: await teacherCourseIds(user.id) } };
  const exams = await scheduledExamsWithCourse(filter);
  const { clashes } = await dateSheetClashes();
  const clashMap = new Map();
  for (const c of clashes) for (const id of c.exams) clashMap.set(id, [...(clashMap.get(id) ?? []), c]);
  return exams.map((e) => ({ ...e, clashes: clashMap.get(String(e._id)) ?? [] }));
}

export async function createScheduledExam(input, user, ctx) {
  const course = await assertCanManageCourse(user, input.courseId);
  const exam = await Exam.create({
    course: course._id,
    term: env.CURRENT_TERM,
    title: input.title || `${input.type === 'midterm' ? 'Midterm' : 'Final'} Exam - ${course.title}`,
    type: input.type,
    mode: 'scheduled',
    date: input.date,
    startTime: input.startTime,
    startsAt: pkDateTime(input.date, input.startTime),
    durationMinutes: input.durationMinutes,
    room: input.room,
    totalMarks: input.totalMarks,
    createdBy: user.id
  });
  await audit(ctx, { action: 'exam.created', entityType: 'Exam', entityId: exam._id, next: { course: course.code, ...scheduleFields(exam) } });
  return exam.toJSON();
}

/**
 * Updates a scheduled exam. If it is already published, a revision is recorded, the version increments,
 * and every registered student is notified.
 */
export async function updateScheduledExam(examId, input, user, ctx) {
  const exam = await Exam.findById(examId);
  if (!exam || exam.mode !== 'scheduled') throw notFound('Exam not found');
  await assertCanManageCourse(user, exam.course);
  const previous = scheduleFields(exam);
  Object.assign(exam, {
    date: input.date ?? exam.date,
    startTime: input.startTime ?? exam.startTime,
    durationMinutes: input.durationMinutes ?? exam.durationMinutes,
    room: input.room ?? exam.room,
    totalMarks: input.totalMarks ?? exam.totalMarks,
    title: input.title ?? exam.title
  });
  exam.startsAt = pkDateTime(exam.date, exam.startTime);
  const next = scheduleFields(exam);
  const changed = JSON.stringify(previous) !== JSON.stringify(next);

  if (changed && exam.isDateSheetPublished) {
    exam.version += 1;
    exam.revisions.push({ changedBy: user.id, previous, next, reason: input.reason ?? '' });
  }
  await exam.save();
  await audit(ctx, { action: 'exam.schedule_changed', entityType: 'Exam', entityId: exam._id, previous, next, meta: { published: exam.isDateSheetPublished, version: exam.version } });

  if (changed && exam.isDateSheetPublished) {
    const course = await Course.findById(exam.course).lean();
    const regs = await Registration.find({ course: exam.course, status: 'registered' }).select('student').lean();
    await notify(
      regs.map((r) => r.student),
      { type: 'exam_rescheduled', title: `${course.code} exam rescheduled`, message: `${course.code} ${exam.title} is now on ${exam.date} at ${exam.startTime} in ${exam.room}.`, link: '/student/date-sheet', dedupeKey: `resched:${exam._id}:v${exam.version}` }
    );
  }
  return exam.toJSON();
}

/** Publishes the whole date sheet. Blocked (409) while any clash remains. */
export async function publishDateSheet(ctx) {
  const { clashes } = await dateSheetClashes();
  if (clashes.length) throw conflict(`Resolve ${clashes.length} clash(es) before publishing the date sheet.`, { clashes }, 'UNRESOLVED_CLASHES');
  const exams = await scheduledExamsWithCourse({ isDateSheetPublished: false });
  if (!exams.length) return { published: 0 };
  await Exam.updateMany({ _id: { $in: exams.map((e) => e._id) } }, { $set: { isDateSheetPublished: true } });
  const regs = await Registration.find({ course: { $in: exams.map((e) => e.course._id) }, status: 'registered' }).distinct('student');
  await notify(regs, { type: 'datesheet_published', title: 'Date sheet published', message: 'The final examination date sheet has been published.', link: '/student/date-sheet', dedupeKey: `datesheet:${env.CURRENT_TERM}` });
  await audit(ctx, { action: 'exam.datesheet_published', meta: { exams: exams.length } });
  return { published: exams.length };
}

export async function studentDateSheet(studentId) {
  const regs = await Registration.find({ student: studentId, term: env.CURRENT_TERM, status: 'registered' }).select('course').lean();
  const courseIds = regs.map((r) => r.course);
  const exams = await scheduledExamsWithCourse({ course: { $in: courseIds }, isDateSheetPublished: true });
  const flat = exams.map((e) => ({ id: String(e._id), courseCode: e.course.code, semester: null, room: e.room, date: e.date, startTime: e.startTime, durationMinutes: e.durationMinutes }));
  // For a single student every overlap is a personal clash.
  const personal = [];
  const withT = flat.map((e) => ({ ...e, ...examInterval(e) }));
  for (let i = 0; i < withT.length; i += 1)
    for (let j = i + 1; j < withT.length; j += 1)
      if (withT[i].start < withT[j].end && withT[j].start < withT[i].end) personal.push({ courses: [withT[i].courseCode, withT[j].courseCode], message: `${withT[i].courseCode} and ${withT[j].courseCode} overlap.` });
  const fee = await feeStatus(studentId);
  const unpublishedCount = await Exam.countDocuments({ mode: 'scheduled', course: { $in: courseIds }, isDateSheetPublished: false });
  return {
    exams: exams.map((e) => ({ id: e._id, course: e.course, title: e.title, type: e.type, date: e.date, startTime: e.startTime, durationMinutes: e.durationMinutes, room: e.room, version: e.version, revised: e.version > 1, lastRevision: e.revisions?.at(-1) ?? null })),
    conflicts: personal,
    unpublishedCount,
    feeRestriction: fee.cleared ? null : 'Your fee is not cleared. You will not be issued an admit card or allowed to sit examinations until it is paid.'
  };
}

/* ------------------------------------------------------------------ */
/* Online MCQ exams                                                    */
/* ------------------------------------------------------------------ */

const SUBMIT_GRACE_MS = 5000; // network latency allowance after the server deadline

/** Strips answer keys; the question payload sent to students. */
const publicQuestions = (exam) => exam.questions.map((q) => ({ id: String(q._id), text: q.text, options: q.options, marks: q.marks }));

export async function createOnlineExam(input, user, ctx) {
  const course = await assertCanManageCourse(user, input.courseId);
  if (input.questions.length < 10) throw badRequest('An online exam needs at least 10 questions');
  for (const [i, q] of input.questions.entries()) if (q.correctIndex >= q.options.length) throw badRequest(`Question ${i + 1}: correct option is out of range`);
  if (new Date(input.closesAt) <= new Date(input.opensAt)) throw badRequest('Closing time must be after opening time');
  const totalMarks = input.questions.reduce((s, q) => s + q.marks, 0);
  const exam = await Exam.create({
    course: course._id,
    term: env.CURRENT_TERM,
    title: input.title,
    type: input.type ?? 'quiz',
    mode: 'online',
    durationMinutes: input.durationMinutes,
    totalMarks,
    opensAt: input.opensAt,
    closesAt: input.closesAt,
    questions: input.questions,
    createdBy: user.id
  });
  await audit(ctx, { action: 'exam.created', entityType: 'Exam', entityId: exam._id, next: { course: course.code, mode: 'online', questions: input.questions.length, opensAt: input.opensAt, closesAt: input.closesAt } });
  const regs = await Registration.find({ course: course._id, status: 'registered' }).distinct('student');
  await notify(regs, { type: 'exam_scheduled', title: `New online exam: ${course.code}`, message: `${exam.title} opens ${new Date(exam.opensAt).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}.`, link: '/student/exams' });
  return exam.toJSON();
}

export async function listOnlineExams(user) {
  let filter = { mode: 'online', term: env.CURRENT_TERM };
  if (user.role === 'teacher') filter = { ...filter, course: { $in: await teacherCourseIds(user.id) } };
  if (user.role === 'student') {
    const regs = await Registration.find({ student: user.id, status: 'registered', term: env.CURRENT_TERM }).distinct('course');
    filter = { ...filter, course: { $in: regs } };
  }
  const exams = await Exam.find(filter).select('-questions -revisions').populate('course', 'code title').sort({ opensAt: 1 }).lean();
  if (user.role !== 'student') {
    const counts = await ExamAttempt.aggregate([{ $match: { exam: { $in: exams.map((e) => e._id) } } }, { $group: { _id: '$exam', attempts: { $sum: 1 }, avg: { $avg: '$score' } } }]);
    const m = new Map(counts.map((c) => [String(c._id), c]));
    return exams.map((e) => ({ ...e, attempts: m.get(String(e._id))?.attempts ?? 0, averageScore: m.get(String(e._id))?.avg ?? null }));
  }
  const attempts = await ExamAttempt.find({ student: user.id, exam: { $in: exams.map((e) => e._id) } }).lean();
  const am = new Map(attempts.map((a) => [String(a.exam), a]));
  const now = new Date();
  return exams.map((e) => {
    const a = am.get(String(e._id));
    const state = a ? a.status : now < e.opensAt ? 'upcoming' : now > e.closesAt ? 'closed' : 'open';
    return {
      ...e,
      state,
      attempt: a ? { status: a.status, deadline: a.deadline, submittedAt: a.submittedAt, score: e.isResultPublished ? a.score : null } : null
    };
  });
}

async function examEligibility(exam, studentId) {
  const reasons = [];
  const now = new Date();
  const reg = await Registration.exists({ student: studentId, course: exam.course, status: 'registered' });
  if (!reg) reasons.push({ code: 'NOT_REGISTERED', message: 'You are not registered in this course.' });
  const fee = await feeStatus(studentId);
  if (fee.challanStatus !== 'paid') reasons.push({ code: 'FEE_UNPAID', message: 'Your semester fee has not been paid.' });
  if (fee.feeDefaulter) reasons.push({ code: 'FEE_DEFAULTER', message: 'You are marked as a fee defaulter.' });
  if (now < exam.opensAt) reasons.push({ code: 'NOT_OPEN', message: `This exam opens at ${exam.opensAt.toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}.` });
  if (now > exam.closesAt) reasons.push({ code: 'CLOSED', message: 'The exam window has ended.' });
  return reasons;
}

function attemptView(exam, attempt) {
  const now = Date.now();
  return {
    attemptId: String(attempt._id),
    exam: { id: String(exam._id), title: exam.title, durationMinutes: exam.durationMinutes, totalMarks: exam.totalMarks, closesAt: exam.closesAt },
    questions: publicQuestions(exam),
    answers: Object.fromEntries(attempt.answers instanceof Map ? attempt.answers : Object.entries(attempt.answers ?? {})),
    startedAt: attempt.startedAt,
    deadline: attempt.deadline,
    serverNow: new Date(now),
    remainingSeconds: Math.max(0, Math.floor((attempt.deadline.getTime() - now) / 1000)),
    status: attempt.status
  };
}

/**
 * Starts (or resumes) an attempt. The server records startedAt and the deadline; the client timer is display only.
 * A refresh returns the same attempt with recomputed remaining time.
 */
export async function startAttempt(examId, studentId, ctx) {
  const exam = await Exam.findById(examId); // correctIndex excluded by select:false
  if (!exam || exam.mode !== 'online') throw notFound('Exam not found');

  const existing = await ExamAttempt.findOne({ exam: examId, student: studentId });
  if (existing) {
    if (existing.status !== 'in_progress') throw conflict('You have already submitted this exam.', undefined, 'ALREADY_ATTEMPTED');
    if (Date.now() > existing.deadline.getTime() + SUBMIT_GRACE_MS) {
      await finalizeAttempt(existing._id, 'auto_submitted');
      throw conflict('Time is up. Your answers were submitted automatically.', undefined, 'TIME_UP');
    }
    return attemptView(exam, existing); // resume after refresh
  }

  const reasons = await examEligibility(exam, studentId);
  if (reasons.length) throw new AppError(403, 'NOT_ELIGIBLE', reasons[0].message, { reasons });

  const startedAt = new Date();
  const deadline = new Date(Math.min(startedAt.getTime() + exam.durationMinutes * 60_000, exam.closesAt.getTime()));
  try {
    const attempt = await ExamAttempt.create({ exam: examId, student: studentId, startedAt, deadline, totalMarks: exam.totalMarks });
    await audit(ctx, { action: 'exam.attempt_started', entityType: 'ExamAttempt', entityId: attempt._id, meta: { exam: String(examId), deadline } });
    return attemptView(exam, attempt);
  } catch (err) {
    if (err?.code === 11000) {
      // Two tabs raced: return the attempt the other request created.
      const a = await ExamAttempt.findOne({ exam: examId, student: studentId });
      if (a?.status === 'in_progress') return attemptView(exam, a);
      throw conflict('You have already attempted this exam.', undefined, 'ALREADY_ATTEMPTED');
    }
    throw err;
  }
}

/** Progressive answer save. Rejected after the server deadline. */
export async function saveAnswer({ examId, studentId, questionId, optionIndex }) {
  const exam = await Exam.findById(examId).select('questions._id questions.options').lean();
  if (!exam) throw notFound('Exam not found');
  const q = exam.questions.find((x) => String(x._id) === questionId);
  if (!q) throw badRequest('Unknown question');
  if (optionIndex < 0 || optionIndex >= q.options.length) throw badRequest('Invalid option');
  const now = new Date();
  const res = await ExamAttempt.updateOne(
    { exam: examId, student: studentId, status: 'in_progress', deadline: { $gte: new Date(now.getTime() - SUBMIT_GRACE_MS) } },
    { $set: { [`answers.${questionId}`]: optionIndex, lastSavedAt: now } }
  );
  if (res.matchedCount !== 1) {
    const a = await ExamAttempt.findOne({ exam: examId, student: studentId }).lean();
    if (!a) throw notFound('Start the exam first');
    if (a.status !== 'in_progress') throw conflict('This attempt has already been submitted.', undefined, 'ALREADY_SUBMITTED');
    throw conflict('Time is up. Answers can no longer be changed.', undefined, 'DEADLINE_PASSED');
  }
  return { saved: true, savedAt: now };
}

/** Server-side grading. Loads the answer key explicitly; it never leaves this function. */
async function gradeAttempt(examId, answers) {
  const exam = await Exam.findById(examId).select('+questions.correctIndex').lean();
  let score = 0;
  const map = answers instanceof Map ? answers : new Map(Object.entries(answers ?? {}));
  for (const q of exam.questions) if (map.get(String(q._id)) === q.correctIndex) score += q.marks;
  return { score, exam };
}

/** Idempotent finalisation: only an in_progress attempt can be finalised; repeats return the stored result. */
async function finalizeAttempt(attemptId, status) {
  const attempt = await ExamAttempt.findById(attemptId);
  if (!attempt || attempt.status !== 'in_progress') return attempt;
  const { score } = await gradeAttempt(attempt.exam, attempt.answers);
  return ExamAttempt.findOneAndUpdate(
    { _id: attemptId, status: 'in_progress' },
    { $set: { status, submittedAt: new Date(), score } },
    { new: true }
  ).then((a) => a ?? ExamAttempt.findById(attemptId));
}

export async function submitAttempt(examId, studentId, ctx) {
  const attempt = await ExamAttempt.findOne({ exam: examId, student: studentId });
  if (!attempt) throw notFound('No attempt found. Start the exam first.');
  const exam = await Exam.findById(examId).select('isResultPublished totalMarks title').lean();
  if (attempt.status !== 'in_progress') {
    return { status: attempt.status, submittedAt: attempt.submittedAt, alreadySubmitted: true, score: exam.isResultPublished ? attempt.score : null, totalMarks: attempt.totalMarks };
  }
  if (Date.now() > attempt.deadline.getTime() + SUBMIT_GRACE_MS) {
    // Late: the saved answers (up to the deadline) are auto-submitted; this request itself is rejected.
    await finalizeAttempt(attempt._id, 'auto_submitted');
    await audit(ctx, { action: 'exam.late_submission_rejected', entityType: 'ExamAttempt', entityId: attempt._id, outcome: 'failure' });
    throw conflict('Submission received after the deadline. Your answers saved before the deadline were submitted automatically.', undefined, 'DEADLINE_PASSED');
  }
  const done = await finalizeAttempt(attempt._id, 'submitted');
  await audit(ctx, { action: 'exam.submitted', entityType: 'ExamAttempt', entityId: attempt._id, meta: { score: done.score } });
  return { status: done.status, submittedAt: done.submittedAt, alreadySubmitted: false, score: exam.isResultPublished ? done.score : null, totalMarks: done.totalMarks };
}

/** Background sweeper: auto-submit attempts whose deadline (plus grace) has passed. */
export async function autoSubmitExpired() {
  const expired = await ExamAttempt.find({ status: 'in_progress', deadline: { $lt: new Date(Date.now() - SUBMIT_GRACE_MS) } }).select('_id').limit(500).lean();
  for (const a of expired) await finalizeAttempt(a._id, 'auto_submitted');
  return expired.length;
}

export async function examAttempts(examId, user) {
  const exam = await Exam.findById(examId).populate('course', 'code title').lean();
  if (!exam) throw notFound('Exam not found');
  await assertCanManageCourse(user, exam.course._id);
  const attempts = await ExamAttempt.find({ exam: examId }).populate('student', 'name rollNumber').sort({ score: -1 }).lean();
  return { exam: { ...exam, questions: undefined, questionCount: exam.questions.length }, attempts: attempts.map((a) => ({ ...a, answers: undefined, answeredCount: Object.keys(a.answers ?? {}).length })) };
}

/** Publishes quiz scores to students (online exams only; course results use resultService). */
export async function publishOnlineExamResults(examId, user, ctx) {
  const exam = await Exam.findById(examId).populate('course', 'code').lean();
  if (!exam || exam.mode !== 'online') throw notFound('Online exam not found');
  if (user.role !== 'admin') throw forbidden('Only the administration can publish results');
  if (new Date() < exam.closesAt) throw conflict('Results can be published after the exam window closes.', undefined, 'EXAM_STILL_OPEN');
  await autoSubmitExpired();
  await Exam.updateOne({ _id: examId }, { $set: { isResultPublished: true, resultStatus: 'published' } });
  const students = await ExamAttempt.find({ exam: examId }).distinct('student');
  await notify(students, { type: 'result_published', title: `${exam.course.code} quiz result published`, message: `Your score for ${exam.title} is available.`, link: '/student/exams', dedupeKey: `quizres:${examId}` });
  await audit(ctx, { action: 'result.published', entityType: 'Exam', entityId: examId, meta: { attempts: students.length } });
  return { published: true, students: students.length };
}

export async function studentUpcomingExams(studentId, limit = 5) {
  const regs = await Registration.find({ student: studentId, status: 'registered', term: env.CURRENT_TERM }).distinct('course');
  const now = new Date();
  const [online, scheduled] = await Promise.all([
    Exam.find({ mode: 'online', course: { $in: regs }, closesAt: { $gte: now } }).select('title type opensAt closesAt durationMinutes course').populate('course', 'code title').sort({ opensAt: 1 }).limit(limit).lean(),
    Exam.find({ mode: 'scheduled', course: { $in: regs }, isDateSheetPublished: true, startsAt: { $gte: now } }).select('title type startsAt date startTime room durationMinutes course').populate('course', 'code title').sort({ startsAt: 1 }).limit(limit).lean()
  ]);
  return [...online.map((e) => ({ ...e, when: e.opensAt })), ...scheduled.map((e) => ({ ...e, when: e.startsAt }))].sort((a, b) => new Date(a.when) - new Date(b.when)).slice(0, limit);
}
