/**
 * Seeds MongoDB from the supplied UniversityChaos dataset (source of truth).
 *
 *   npm run seed          idempotent upsert (safe to run repeatedly; no duplicates)
 *   npm run seed:reset    drop UniversityOS collections in the configured DB, then seed
 *
 * Relationships are resolved through rollNumber and course code. Passwords are bcrypt-hashed;
 * plain-text passwords are never stored. A validation report compares imported counts with the
 * dataset README and checks relationships.
 */
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import {
  AuditLog,
  CatalogCourse,
  Challan,
  Course,
  Exam,
  ExamAttempt,
  IdempotencyRecord,
  LotteryPreference,
  LotteryRun,
  Notification,
  RefreshToken,
  Registration,
  RegistrationSlot,
  RegistrationWindow,
  Result,
  Scholarship,
  ScholarshipApplication,
  CourseSection,
  Setting,
  User
} from '../models/index.js';
import { SETTING_DEFAULTS } from '../services/core.js';
import { pkDateTime } from '../utils/time.js';

const DIR = env.DATASET_DIR;
const TERM = env.CURRENT_TERM;
const TEACHER_COURSES = ['CSC241', 'CSC361', 'CSC362', 'CSC363', 'CSC364', 'CSC365', 'CSC366', 'CSC367']; // documented seed assumption (dataset has no mapping)
const EXPECTED = { users: 202, challans: 200, courses: 24, registrations: 77, windows: 4, slots: 200, dateSheet: 24, onlineExams: 3, results: 4220, catalog: 44 };

const load = (name) => {
  const file = path.join(DIR, `${name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Dataset file missing: ${file}. Set DATASET_DIR in backend/.env`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};
const bool = (v) => v === true || v === 'True' || v === 'true';
const log = (...a) => console.log(...a);

async function reset() {
  const models = [AuditLog, CatalogCourse, Challan, Course, Exam, ExamAttempt, IdempotencyRecord, LotteryPreference, LotteryRun, Notification, RefreshToken, Registration, RegistrationSlot, RegistrationWindow, Result, Scholarship, ScholarshipApplication, CourseSection, Setting, User];
  for (const m of models) await m.collection.drop().catch((e) => (e.codeName === 'NamespaceNotFound' ? null : Promise.reject(e)));
  log(`Reset: dropped ${models.length} UniversityOS collections in "${mongoose.connection.name}"`);
}

async function main() {
  const doReset = process.argv.includes('--reset');
  const seededAt = new Date();
  await connectDB();
  if (doReset) await reset();
  await Promise.all(mongoose.modelNames().map((n) => mongoose.model(n).syncIndexes()));

  /* ---------- Users (hash only for users that do not exist yet) ---------- */
  const users = load('users');
  const existing = new Set((await User.find({ rollNumber: { $in: users.map((u) => u.rollNumber.toUpperCase()) } }).select('rollNumber').lean()).map((u) => u.rollNumber));
  const toHash = users.filter((u) => !existing.has(u.rollNumber.toUpperCase()));
  const hashes = new Map();
  for (let i = 0; i < toHash.length; i += 16) {
    const chunk = toHash.slice(i, i + 16);
    const h = await Promise.all(chunk.map((u) => bcrypt.hash(u.password, 10)));
    chunk.forEach((u, k) => hashes.set(u.rollNumber, h[k]));
  }
  await User.bulkWrite(
    users.map((u) => ({
      updateOne: {
        filter: { rollNumber: u.rollNumber.toUpperCase() },
        update: {
          $set: { name: u.name, email: u.email.toLowerCase(), role: u.role, semester: u.semester === '' || u.semester == null ? null : Number(u.semester), department: u.department ?? '', program: u.program ?? '', feeDefaulter: bool(u.feeDefaulter), isActive: true },
          $setOnInsert: { passwordHash: hashes.get(u.rollNumber), registeredCredits: 0 }
        },
        upsert: true
      }
    }))
  );
  const userByRoll = new Map((await User.find({}).select('_id rollNumber semester').lean()).map((u) => [u.rollNumber, u]));
  const teacher = userByRoll.get('TCH-001');
  log(`Users: ${users.length} upserted (${toHash.length} newly hashed)`);

  /* ---------- Catalogue & courses ---------- */
  const catalog = load('course_catalog');
  await CatalogCourse.bulkWrite(catalog.map((c) => ({ updateOne: { filter: { code: c.courseCode }, update: { $set: { title: c.title, creditHours: Number(c.creditHours), semester: Number(c.semester), offeredThisTerm: bool(c.offeredThisTerm) } }, upsert: true } })));
  const catalogByCode = new Map(catalog.map((c) => [c.courseCode, c]));

  const courses = load('courses');
  await Course.bulkWrite(
    courses.map((c) => ({
      updateOne: {
        filter: { code: c.code },
        update: {
          $set: { title: c.title, creditHours: Number(c.creditHours), semester: Number(c.semester), department: c.department, totalSeats: Number(c.totalSeats), term: TERM, isActive: true, isTestFixture: false, ...(teacher && TEACHER_COURSES.includes(c.code) ? { instructors: [teacher._id] } : {}) },
          $setOnInsert: { enrolledCount: 0, waitlistCounter: 0, prerequisites: [], programs: [], description: '' }
        },
        upsert: true
      }
    }))
  );
  const courseByCode = new Map((await Course.find({ code: { $in: courses.map((c) => c.code) } }).lean()).map((c) => [c.code, c]));
  log(`Courses: ${courses.length}, catalogue: ${catalog.length}`);

  /* ---------- Registrations (existing, then derive counters) ---------- */
  const regs = load('registrations');
  const regErrors = [];
  const regOps = [];
  for (const r of regs) {
    const st = userByRoll.get(r.rollNumber);
    const co = courseByCode.get(r.courseCode);
    if (!st || !co) {
      regErrors.push(`${r.rollNumber}/${r.courseCode}`);
      continue;
    }
    regOps.push({
      updateOne: {
        filter: { student: st._id, course: co._id, status: { $in: ['registered', 'waitlisted'] } },
        // Keep the dataset's createdAt; timestamps disabled for this op so Mongoose does not overwrite it.
        update: { $setOnInsert: { student: st._id, course: co._id, term: TERM, status: r.status, creditHours: co.creditHours, source: 'dataset', createdAt: new Date(r.createdAt), updatedAt: new Date(r.createdAt) } },
        upsert: true,
        timestamps: false
      }
    });
  }
  if (regOps.length) await Registration.bulkWrite(regOps, { ordered: false });

  // Counters are derived from actual registration rows so they are always consistent.
  const counts = await Registration.aggregate([{ $match: { status: 'registered' } }, { $group: { _id: '$course', n: { $sum: 1 } } }]);
  const countMap = new Map(counts.map((c) => [String(c._id), c.n]));
  const wl = await Registration.aggregate([{ $match: { status: 'waitlisted' } }, { $group: { _id: '$course', n: { $sum: 1 } } }]);
  const wlMap = new Map(wl.map((c) => [String(c._id), c.n]));
  await Course.bulkWrite([...courseByCode.values()].map((c) => ({ updateOne: { filter: { _id: c._id }, update: { $set: { enrolledCount: countMap.get(String(c._id)) ?? 0, waitlistCounter: wlMap.get(String(c._id)) ?? 0 } } } })));
  const credits = await Registration.aggregate([{ $match: { status: 'registered', term: TERM } }, { $group: { _id: '$student', ch: { $sum: '$creditHours' } } }]);
  await User.updateMany({ role: 'student' }, { $set: { registeredCredits: 0 } });
  if (credits.length) await User.bulkWrite(credits.map((c) => ({ updateOne: { filter: { _id: c._id }, update: { $set: { registeredCredits: c.ch } } } })));
  const datasetMismatch = courses.filter((c) => (countMap.get(String(courseByCode.get(c.code)._id)) ?? 0) !== Number(c.enrolledCount)).map((c) => c.code);
  log(`Registrations: ${regs.length} (${regErrors.length} unresolved)`);

  /* ---------- Challans ---------- */
  const challans = load('challans');
  await Challan.bulkWrite(
    challans.map((c) => {
      const st = userByRoll.get(c.rollNumber);
      return {
        updateOne: {
          filter: { challanNumber: c.challanNumber },
          update: {
            // Only set on insert, so re-seeding never overwrites a payment or rejection made during the demo.
            $setOnInsert: { challanNumber: c.challanNumber, student: st?._id, term: c.term, semester: st?.semester ?? null, amount: Number(c.amount), dueDate: pkDateTime(c.dueDate, '23:59') }
          },
          upsert: true
        }
      };
    })
  );
  // Apply dataset status only to challans still in their dataset state (fresh or reset DB).
  await Challan.bulkWrite(
    challans.map((c) => ({
      updateOne: {
        filter: { challanNumber: c.challanNumber, paymentReference: null, rejectedAt: null, status: 'generated' },
        update: { $set: { status: c.status, paidAt: c.paidAt ? new Date(c.paidAt) : null, verificationCode: c.verificationCode || null, paidAmount: c.status === 'paid' ? Number(c.amount) : null, rejectionReason: c.status === 'rejected' ? 'Rejected by accounts office (dataset)' : null } }
      }
    }))
  );
  log(`Challans: ${challans.length}`);

  /* ---------- Windows & slots ---------- */
  const windows = load('registration_windows');
  await RegistrationWindow.bulkWrite(windows.map((w) => ({ updateOne: { filter: { term: TERM, semester: Number(w.semester) }, update: { $setOnInsert: { opensAt: new Date(w.opensAt), closesAt: new Date(w.closesAt), isOpen: bool(w.isOpen), maxCreditHours: 18, mode: 'immediate' } }, upsert: true } })));
  const slots = load('registration_slots');
  await RegistrationSlot.bulkWrite(
    slots.filter((s) => userByRoll.get(s.rollNumber)).map((s) => ({ updateOne: { filter: { student: userByRoll.get(s.rollNumber)._id, term: TERM }, update: { $setOnInsert: { semester: Number(s.semester), slotStart: new Date(s.slotStart), slotEnd: new Date(s.slotEnd) } }, upsert: true } }))
  );
  log(`Windows: ${windows.length}, slots: ${slots.length}`);

  /* ---------- Date sheet ---------- */
  const dsheet = load('date_sheet_exams');
  for (const e of dsheet) {
    const co = courseByCode.get(e.courseCode);
    await Exam.updateOne(
      { course: co._id, mode: 'scheduled', type: e.type, term: TERM },
      { $setOnInsert: { title: e.title, date: e.date, startTime: e.startTime, startsAt: pkDateTime(e.date, e.startTime), durationMinutes: Number(e.durationMinutes), room: e.room, totalMarks: Number(e.totalMarks), isDateSheetPublished: bool(e.isDateSheetPublished), isResultPublished: bool(e.isResultPublished), demoNote: e.demoNote || '', createdBy: userByRoll.get('ADMIN-001')?._id } },
      { upsert: true }
    );
  }

  /* ---------- Online exams (offsets are relative to seed time, per dataset README) ---------- */
  const online = load('online_exams');
  for (const e of online) {
    const co = courseByCode.get(e.courseCode);
    const opensAt = new Date(seededAt.getTime() + e.opensInMinutes * 60_000);
    const closesAt = new Date(seededAt.getTime() + e.closesInMinutes * 60_000);
    const existingExam = await Exam.findOne({ course: co._id, mode: 'online', title: e.title });
    const attempts = existingExam ? await ExamAttempt.countDocuments({ exam: existingExam._id }) : 0;
    const doc = { course: co._id, term: TERM, title: e.title, type: e.type === 'quiz' ? 'quiz' : 'mcq', mode: 'online', durationMinutes: Number(e.durationMinutes), totalMarks: Number(e.totalMarks), opensAt, closesAt, questions: e.questions.map((q) => ({ text: q.text, options: q.options, correctIndex: q.correctIndex, marks: q.marks })), demoNote: e.demoNote || '', createdBy: teacher?._id };
    if (!existingExam) await Exam.create(doc);
    else if (attempts === 0) await Exam.updateOne({ _id: existingExam._id }, { $set: { opensAt, closesAt } }); // refresh window only if untouched
  }
  log(`Exams: ${dsheet.length} scheduled, ${online.length} online (windows relative to ${seededAt.toISOString()})`);

  /* ---------- Historical results ---------- */
  const history = load('results_history');
  for (let i = 0; i < history.length; i += 1000) {
    const chunk = history.slice(i, i + 1000);
    await Result.bulkWrite(
      chunk.map((r) => {
        const st = userByRoll.get(r.rollNumber);
        const marks = Number(r.marks);
        const total = Number(r.totalMarks);
        return {
          updateOne: {
            filter: { student: st._id, courseCode: r.courseCode },
            update: { $setOnInsert: { student: st._id, courseCode: r.courseCode, courseTitle: catalogByCode.get(r.courseCode)?.title ?? '', semester: Number(r.semester), creditHours: Number(r.creditHours), marks, totalMarks: total, percentage: Math.round((marks / total) * 10000) / 100, grade: r.grade, gradePoints: Number(r.gradePoints), status: bool(r.isPublished) ? 'published' : 'draft', publishedAt: bool(r.isPublished) ? seededAt : null, source: 'history' } },
            upsert: true
          }
        };
      }),
      { ordered: false }
    );
  }
  log(`Results history: ${history.length}`);

  /* ---------- Settings & demo configuration (not competition test data) ---------- */
  for (const [key, value] of Object.entries(SETTING_DEFAULTS)) await Setting.updateOne({ key }, { $setOnInsert: { value } }, { upsert: true });
  const scholarshipDefaults = [
    { name: 'Need-Based Financial Assistance', description: 'Partial fee support for students with demonstrated financial need.', amount: 20000, percentage: null, minCgpa: null },
    { name: 'Merit Scholarship', description: 'Fee concession for students with CGPA 3.50 or above.', amount: 0, percentage: 25, minCgpa: 3.5 }
  ];
  for (const s of scholarshipDefaults) await Scholarship.updateOne({ name: s.name, term: TERM }, { $setOnInsert: { ...s, term: TERM, isActive: true } }, { upsert: true });

  /* ---------- Validation report ---------- */
  const actual = {
    users: await User.countDocuments({ rollNumber: { $not: /^LT-/ } }),
    challans: await Challan.countDocuments({ challanNumber: { $not: /^LT-/ } }),
    courses: await Course.countDocuments({ isTestFixture: { $ne: true } }),
    registrations: await Registration.countDocuments({ source: 'dataset' }),
    windows: await RegistrationWindow.countDocuments({ term: TERM }),
    slots: await RegistrationSlot.countDocuments({ term: TERM, semester: { $lt: 90 } }),
    dateSheet: await Exam.countDocuments({ mode: 'scheduled' }),
    onlineExams: await Exam.countDocuments({ mode: 'online', title: { $in: online.map((o) => o.title) } }),
    results: await Result.countDocuments({ source: 'history' }),
    catalog: await CatalogCourse.countDocuments()
  };
  const orphanChallans = await Challan.countDocuments({ student: null });
  const statusCounts = Object.fromEntries((await Challan.aggregate([{ $match: { challanNumber: { $not: /^LT-/ } } }, { $group: { _id: '$status', n: { $sum: 1 } } }])).map((r) => [r._id, r.n]));
  const scenario = Object.fromEntries((await Course.find({ code: { $in: ['CSC363', 'CSC366', 'CSC485'] } }).lean()).map((c) => [c.code, `${c.enrolledCount}/${c.totalSeats}`]));

  log('\n=========== Seed validation ===========');
  let ok = true;
  for (const k of Object.keys(EXPECTED)) {
    const pass = actual[k] === EXPECTED[k];
    ok &&= pass;
    log(`${pass ? 'PASS' : 'FAIL'}  ${k.padEnd(14)} expected ${String(EXPECTED[k]).padStart(5)}  actual ${String(actual[k]).padStart(5)}`);
  }
  log(`${orphanChallans === 0 && regErrors.length === 0 ? 'PASS' : 'FAIL'}  relationships  unresolved registrations: ${regErrors.length}, challans without student: ${orphanChallans}`);
  log(`${datasetMismatch.length === 0 ? 'PASS' : 'WARN'}  enrolledCount  matches dataset${datasetMismatch.length ? ` except ${datasetMismatch.join(', ')} (demo activity since last reset)` : ''}`);
  log(`INFO  challan status ${JSON.stringify(statusCounts)} (dataset: paid 151, generated 42, rejected 7 on a fresh seed)`);
  log(`INFO  scenarios      ${JSON.stringify(scenario)} (dataset: CSC363 2/3, CSC366 1/5, CSC485 0/4)`);
  log('=======================================\n');

  await disconnectDB();
  process.exit(ok && regErrors.length === 0 && orphanChallans === 0 ? 0 : 1);
}

main().catch(async (err) => {
  console.error('Seed failed:', err.message);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
