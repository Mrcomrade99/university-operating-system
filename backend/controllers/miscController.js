import { env } from '../config/env.js';
import { Course, Notification, Registration } from '../models/index.js';
import * as assistant from '../services/assistantService.js';
import { auditCtx } from '../services/core.js';
import * as exams from '../services/examService.js';
import * as fees from '../services/feeService.js';
import * as lottery from '../services/lotteryService.js';
import * as results from '../services/resultService.js';
import * as scholarships from '../services/scholarshipService.js';
import * as admin from '../services/adminService.js';
import { created, ok, paginate } from '../utils/respond.js';

/* ---------------- Public ---------------- */
export const verifyChallan = async (req, res) => ok(res, await fees.verifyChallan(req.body, auditCtx(req)));

/** Lightweight public course listing (no auth, no seat-sensitive decisions) — cache-friendly. */
export async function publicCourses(_req, res) {
  const list = await Course.find({ term: env.CURRENT_TERM, isActive: true, isTestFixture: { $ne: true } }).select('code title creditHours semester totalSeats enrolledCount -_id').sort({ semester: 1, code: 1 }).lean();
  res.setHeader('Cache-Control', 'public, max-age=5');
  ok(res, list);
}

/* ---------------- Exams ---------------- */
export const dateSheet = async (req, res) => ok(res, await exams.listDateSheet(req.user));
export const clashes = async (_req, res) => ok(res, await exams.dateSheetClashes());
export const createScheduled = async (req, res) => created(res, await exams.createScheduledExam(req.body, req.user, auditCtx(req)));
export const updateScheduled = async (req, res) => ok(res, await exams.updateScheduledExam(req.params.id, req.body, req.user, auditCtx(req)));
export const publishDateSheet = async (req, res) => ok(res, await exams.publishDateSheet(auditCtx(req)));
export const myDateSheet = async (req, res) => ok(res, await exams.studentDateSheet(req.user.id));

export const onlineExams = async (req, res) => ok(res, await exams.listOnlineExams(req.user));
export const createOnline = async (req, res) => created(res, await exams.createOnlineExam(req.body, req.user, auditCtx(req)));
export const startAttempt = async (req, res) => ok(res, await exams.startAttempt(req.params.id, req.user.id, auditCtx(req)));
export const saveAnswer = async (req, res) => ok(res, await exams.saveAnswer({ examId: req.params.id, studentId: req.user.id, ...req.body }));
export const submitAttempt = async (req, res) => ok(res, await exams.submitAttempt(req.params.id, req.user.id, auditCtx(req)));
export const attempts = async (req, res) => ok(res, await exams.examAttempts(req.params.id, req.user));
export const publishQuiz = async (req, res) => ok(res, await exams.publishOnlineExamResults(req.params.id, req.user, auditCtx(req)));

/* ---------------- Teacher ---------------- */
export async function teacherCourses(req, res) {
  const filter = req.user.role === 'admin' ? { term: env.CURRENT_TERM, isTestFixture: { $ne: true } } : { instructors: req.user.id, term: env.CURRENT_TERM };
  const list = await Course.find(filter).select('code title creditHours semester totalSeats enrolledCount waitlistCounter').sort({ code: 1 }).lean();
  ok(res, list);
}
export async function teacherRoster(req, res) {
  await exams.assertCanManageCourse(req.user, req.params.id);
  const regs = await Registration.find({ course: req.params.id, status: 'registered' }).populate('student', 'name rollNumber email program semester').sort({ createdAt: 1 }).lean();
  ok(res, regs.map((r) => r.student));
}
export const marksSheet = async (req, res) => ok(res, await results.examMarksSheet(req.params.id, req.user));
export const enterMarks = async (req, res) => ok(res, await results.enterMarks({ examId: req.params.id, entries: req.body.entries }, req.user, auditCtx(req)));
export const submitMarks = async (req, res) => ok(res, await results.submitForApproval(req.params.id, req.user, auditCtx(req)));
export async function teacherPerformance(req, res) {
  const courseIds = req.user.role === 'admin' ? undefined : await exams.teacherCourseIds(req.user.id);
  const codes = (await Course.find(courseIds ? { _id: { $in: courseIds } } : {}).select('code').lean()).map((c) => c.code);
  const all = await results.courseResultAnalytics();
  const quizzes = await exams.listOnlineExams(req.user);
  ok(res, { courses: all.filter((r) => codes.includes(r.courseCode)), quizzes });
}

/* ---------------- Notifications ---------------- */
export async function notifications(req, res) {
  const p = paginate(req.query);
  const filter = { user: req.user.id, ...(req.query.unread === 'true' ? { readAt: null } : {}) };
  const [items, total, unread] = await Promise.all([Notification.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(), Notification.countDocuments(filter), Notification.countDocuments({ user: req.user.id, readAt: null })]);
  ok(res, items, { ...p.meta(total), unread });
}
export async function unreadCount(req, res) {
  ok(res, { unread: await Notification.countDocuments({ user: req.user.id, readAt: null }) });
}
export async function markRead(req, res) {
  await Notification.updateOne({ _id: req.params.id, user: req.user.id }, { $set: { readAt: new Date() } });
  ok(res, { read: true });
}
export async function markAllRead(req, res) {
  const r = await Notification.updateMany({ user: req.user.id, readAt: null }, { $set: { readAt: new Date() } });
  ok(res, { updated: r.modifiedCount });
}

/* ---------------- Scholarships ---------------- */
export const scholarshipList = async (req, res) => ok(res, await scholarships.listScholarships({ includeInactive: req.user.role === 'admin' }));
export const scholarshipCreate = async (req, res) => created(res, await scholarships.upsertScholarship(null, req.body, auditCtx(req)));
export const scholarshipUpdate = async (req, res) => ok(res, await scholarships.upsertScholarship(req.params.id, req.body, auditCtx(req)));
export const scholarshipApply = async (req, res) => created(res, await scholarships.apply({ scholarshipId: req.params.id, studentId: req.user.id, ...req.body }, auditCtx(req)));
export const myApplications = async (req, res) => ok(res, await scholarships.myApplications(req.user.id));
export async function applications(req, res) {
  const p = paginate(req.query);
  const { items, total } = await scholarships.listApplications({ status: req.query.status, ...p });
  ok(res, items, p.meta(total));
}
export const decide = async (req, res) => ok(res, await scholarships.decide({ applicationId: req.params.id, ...req.body }, auditCtx(req)));

/* ---------------- Analytics ---------------- */
export async function adminAnalytics(_req, res) {
  const [courses, semesters, fee, utilisation, activity] = await Promise.all([results.courseResultAnalytics(), results.semesterPerformance(), fees.feeSummary(), admin.seatUtilisation(), admin.registrationActivity(30)]);
  ok(res, { courses, semesters, fee, demand: utilisation.map((c) => ({ code: c.code, enrolled: c.enrolledCount, seats: c.totalSeats, waitlist: c.waitlistCounter })), activity });
}

/* ---------------- Assistant ---------------- */
export const ask = async (req, res) => ok(res, await assistant.ask(req.user, req.body.message));
export const suggestions = async (_req, res) => ok(res, assistant.assistantSuggestions());

/* ---------------- Lottery (admin) ---------------- */
export const lotteryRuns = async (_req, res) => ok(res, await lottery.listRuns());
export const lotteryCommit = async (req, res) => created(res, await lottery.commit(req.params.id, auditCtx(req)));
export const lotteryDraw = async (req, res) => ok(res, await lottery.draw(req.params.id, auditCtx(req)));
export const lotteryVerify = async (req, res) => ok(res, await lottery.verifyRun(req.params.id));
