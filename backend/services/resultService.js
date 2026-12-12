import { stringify } from 'csv-stringify/sync';
import { Exam, Registration, Result, User } from '../models/index.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { academicSummary, gradeFor, requiredGpaForTarget, round2 } from '../utils/grading.js';
import { audit, notify, withTransaction } from './core.js';
import { assertCanManageCourse } from './examService.js';

/** Published results only — drafts and submitted-but-unapproved marks are never visible to students. */
export async function publishedResultsFor(studentId) {
  return Result.find({ student: studentId, status: 'published' }).sort({ semester: 1, courseCode: 1 }).lean();
}

export async function academicRecord(studentId) {
  const results = await publishedResultsFor(studentId);
  const summary = academicSummary(results);
  const bySemester = summary.history.map((h) => ({ ...h, courses: results.filter((r) => r.semester === h.semester) }));
  return { ...summary, semesters: bySemester, currentSemesterGpa: summary.history.at(-1)?.gpa ?? null };
}

export async function analyticsFor(studentId) {
  const rec = await academicRecord(studentId);
  const all = rec.semesters.flatMap((s) => s.courses);
  const sorted = [...all].sort((a, b) => b.percentage - a.percentage);
  const student = await User.findById(studentId).lean();
  const PROGRAM_CREDITS = 136; // typical BS computing programme; shown as indicative only
  return {
    cgpa: rec.cgpa,
    totalCredits: rec.totalCredits,
    history: rec.history,
    strongest: sorted.slice(0, 5).map(pick),
    weakest: sorted.slice(-5).reverse().map(pick),
    creditCompletion: { completed: rec.totalCredits, registered: student.registeredCredits, programTotal: PROGRAM_CREDITS, percent: round2((rec.totalCredits / PROGRAM_CREDITS) * 100) },
    gradeDistribution: Object.entries(all.reduce((m, r) => ({ ...m, [r.grade]: (m[r.grade] ?? 0) + 1 }), {})).map(([grade, count]) => ({ grade, count }))
  };
}
const pick = (r) => ({ courseCode: r.courseCode, courseTitle: r.courseTitle, semester: r.semester, marks: r.marks, percentage: r.percentage, grade: r.grade });

export async function targetCgpa(studentId, { target, futureCredits }) {
  const rec = await academicRecord(studentId);
  return { currentCgpa: rec.cgpa, completedCredits: rec.totalCredits, target, futureCredits, ...requiredGpaForTarget({ currentCgpa: rec.cgpa ?? 0, completedCredits: rec.totalCredits, futureCredits, target }), disclaimer: 'This is an arithmetic estimate, not a prediction or guarantee.' };
}

/* ---------------- Teacher: enter marks for a scheduled exam ---------------- */

export async function enterMarks({ examId, entries }, user, ctx) {
  const exam = await Exam.findById(examId).lean();
  if (!exam) throw notFound('Exam not found');
  const course = await assertCanManageCourse(user, exam.course);
  if (exam.resultStatus === 'published') throw conflict('Results are already published. Use mark correction instead.', undefined, 'ALREADY_PUBLISHED');

  const regs = await Registration.find({ course: course._id, status: 'registered' }).populate('student', 'rollNumber semester').lean();
  const byRoll = new Map(regs.map((r) => [r.student.rollNumber, r.student]));
  const errors = [];
  const ops = [];
  for (const e of entries) {
    const st = byRoll.get(String(e.rollNumber).toUpperCase());
    if (!st) {
      errors.push({ rollNumber: e.rollNumber, message: 'Student is not registered in this course' });
      continue;
    }
    if (e.marks < 0 || e.marks > exam.totalMarks) {
      errors.push({ rollNumber: e.rollNumber, message: `Marks must be between 0 and ${exam.totalMarks}` });
      continue;
    }
    const g = gradeFor(e.marks, exam.totalMarks);
    ops.push({
      updateOne: {
        filter: { student: st._id, courseCode: course.code, status: { $ne: 'published' } },
        update: { $set: { exam: exam._id, courseTitle: course.title, semester: st.semester, creditHours: course.creditHours, marks: e.marks, totalMarks: exam.totalMarks, ...g, status: 'draft', source: 'exam', enteredBy: user.id } },
        upsert: true
      }
    });
  }
  if (ops.length) {
    try {
      await Result.bulkWrite(ops, { ordered: false });
    } catch (err) {
      if (err?.code !== 11000 && !err?.writeErrors) throw err;
      errors.push({ message: 'Some students already have a published result for this course' });
    }
  }
  await audit(ctx, { action: 'result.marks_entered', entityType: 'Exam', entityId: examId, meta: { saved: ops.length, errors: errors.length } });
  return { saved: ops.length, errors };
}

export async function examMarksSheet(examId, user) {
  const exam = await Exam.findById(examId).populate('course', 'code title creditHours').lean();
  if (!exam) throw notFound('Exam not found');
  await assertCanManageCourse(user, exam.course._id);
  const regs = await Registration.find({ course: exam.course._id, status: 'registered' }).populate('student', 'name rollNumber').lean();
  const results = await Result.find({ courseCode: exam.course.code, student: { $in: regs.map((r) => r.student._id) } }).lean();
  const rm = new Map(results.map((r) => [String(r.student), r]));
  return {
    exam: { id: exam._id, title: exam.title, totalMarks: exam.totalMarks, resultStatus: exam.resultStatus, course: exam.course },
    rows: regs.map((r) => {
      const res = rm.get(String(r.student._id));
      return { studentId: r.student._id, name: r.student.name, rollNumber: r.student.rollNumber, marks: res?.marks ?? null, grade: res?.grade ?? null, status: res?.status ?? null, resultId: res?._id ?? null };
    })
  };
}

export async function submitForApproval(examId, user, ctx) {
  const exam = await Exam.findById(examId).populate('course', 'code').lean();
  if (!exam) throw notFound('Exam not found');
  await assertCanManageCourse(user, exam.course._id);
  const drafts = await Result.countDocuments({ exam: examId, status: 'draft' });
  if (!drafts) throw badRequest('Enter marks before submitting');
  await Result.updateMany({ exam: examId, status: 'draft' }, { $set: { status: 'submitted' } });
  await Exam.updateOne({ _id: examId }, { $set: { resultStatus: 'submitted' } });
  const admins = await User.find({ role: 'admin', isActive: true }).distinct('_id');
  await notify(admins, { type: 'results_submitted', title: `${exam.course.code} results awaiting approval`, message: `${drafts} result(s) submitted for ${exam.title}.`, link: '/admin/results' });
  await audit(ctx, { action: 'result.submitted_for_approval', entityType: 'Exam', entityId: examId, meta: { count: drafts } });
  return { submitted: drafts };
}

/** Admin approval: publishes submitted results atomically and notifies students. */
export async function publishExamResults(examId, ctx) {
  const out = await withTransaction(async (session) => {
    const exam = await Exam.findById(examId).populate('course', 'code').session(session).lean();
    if (!exam) throw notFound('Exam not found');
    const pending = await Result.find({ exam: examId, status: { $in: ['submitted'] } }).session(session).lean();
    if (!pending.length) throw badRequest('No submitted results to publish. The teacher must submit marks first.');
    const publishedAt = new Date();
    await Result.updateMany({ exam: examId, status: 'submitted' }, { $set: { status: 'published', publishedAt } }, { session });
    await Exam.updateOne({ _id: examId }, { $set: { isResultPublished: true, resultStatus: 'published' } }, { session });
    await audit(ctx, { action: 'result.published', entityType: 'Exam', entityId: examId, meta: { count: pending.length, course: exam.course.code } }, session);
    await notify(pending.map((p) => p.student), { type: 'result_published', title: `${exam.course.code} result published`, message: `Your ${exam.course.code} result is now available.`, link: '/student/results', dedupeKey: `res:${examId}` }, session);
    return { published: pending.length };
  });
  return out;
}

/** Mark correction: re-grades, keeps a correction trail and an audit record. GPA/CGPA are derived on read. */
export async function correctMarks({ resultId, marks, reason }, ctx) {
  return withTransaction(async (session) => {
    const r = await Result.findById(resultId).session(session);
    if (!r) throw notFound('Result not found');
    if (marks < 0 || marks > r.totalMarks) throw badRequest(`Marks must be between 0 and ${r.totalMarks}`);
    const before = { marks: r.marks, grade: r.grade, gradePoints: r.gradePoints };
    const beforeCgpa = academicSummary(await Result.find({ student: r.student, status: 'published' }).session(session).lean()).cgpa;
    const g = gradeFor(marks, r.totalMarks);
    r.corrections.push({ previousMarks: r.marks, newMarks: marks, reason, correctedBy: ctx.actor });
    Object.assign(r, { marks, ...g });
    await r.save({ session });
    const afterCgpa = academicSummary(await Result.find({ student: r.student, status: 'published' }).session(session).lean()).cgpa;
    await audit(ctx, { action: 'result.mark_corrected', entityType: 'Result', entityId: r._id, previous: { ...before, cgpa: beforeCgpa }, next: { marks, grade: g.grade, gradePoints: g.gradePoints, cgpa: afterCgpa }, meta: { reason, courseCode: r.courseCode } }, session);
    if (r.status === 'published') await notify(r.student, { type: 'result_corrected', title: `${r.courseCode} result updated`, message: `Your ${r.courseCode} marks were corrected (${before.marks} → ${marks}).`, link: '/student/results' }, session);
    return { result: r.toJSON(), cgpaBefore: beforeCgpa, cgpaAfter: afterCgpa };
  });
}

export async function adminResults({ courseCode, status, rollNumber, skip, limit }) {
  const filter = {};
  if (courseCode) filter.courseCode = courseCode.toUpperCase();
  if (status) filter.status = status;
  if (rollNumber) {
    const u = await User.findOne({ rollNumber: rollNumber.toUpperCase() }).select('_id').lean();
    filter.student = u?._id ?? null;
  }
  const [items, total] = await Promise.all([
    Result.find(filter).populate('student', 'name rollNumber').sort({ semester: -1, courseCode: 1 }).skip(skip).limit(limit).lean(),
    Result.countDocuments(filter)
  ]);
  return { items, total };
}

export async function resultsCsv({ courseCode, status = 'published' }) {
  const filter = { status };
  if (courseCode) filter.courseCode = courseCode.toUpperCase();
  const rows = await Result.find(filter).populate('student', 'name rollNumber').sort({ courseCode: 1 }).lean();
  return stringify(
    rows.map((r) => ({ rollNumber: r.student?.rollNumber, name: r.student?.name, courseCode: r.courseCode, semester: r.semester, creditHours: r.creditHours, marks: r.marks, totalMarks: r.totalMarks, percentage: r.percentage, grade: r.grade, gradePoints: r.gradePoints, status: r.status })),
    { header: true }
  );
}

export async function courseResultAnalytics() {
  return Result.aggregate([
    { $match: { status: 'published' } },
    { $group: { _id: '$courseCode', title: { $first: '$courseTitle' }, semester: { $first: '$semester' }, avg: { $avg: '$percentage' }, max: { $max: '$percentage' }, min: { $min: '$percentage' }, count: { $sum: 1 }, failed: { $sum: { $cond: [{ $eq: ['$gradePoints', 0] }, 1, 0] } } } },
    { $project: { _id: 0, courseCode: '$_id', title: 1, semester: 1, average: { $round: ['$avg', 1] }, highest: '$max', lowest: '$min', students: '$count', failed: 1 } },
    { $sort: { semester: 1, courseCode: 1 } }
  ]);
}

/** Semester-wise performance: average semester GPA across students. */
export async function semesterPerformance() {
  return Result.aggregate([
    { $match: { status: 'published' } },
    { $group: { _id: { s: '$semester', st: '$student' }, qp: { $sum: { $multiply: ['$gradePoints', '$creditHours'] } }, ch: { $sum: '$creditHours' } } },
    { $group: { _id: '$_id.s', avgGpa: { $avg: { $divide: ['$qp', '$ch'] } }, students: { $sum: 1 } } },
    { $project: { _id: 0, semester: '$_id', averageGpa: { $round: ['$avgGpa', 2] }, students: 1 } },
    { $sort: { semester: 1 } }
  ]);
}

export async function ensureStudentAccess(user, studentId) {
  if (user.role === 'student' && user.id !== String(studentId)) throw forbidden('You can only view your own results');
}

