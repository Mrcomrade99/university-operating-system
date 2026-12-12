/**
 * Registration-day concurrency test (end to end, through the real HTTP API).
 *
 *   1. Start the API:      npm run dev            (in another terminal)
 *   2. Run:                npm run loadtest       [-- --students 50 --seats 5 --cleanup]
 *
 * What it does:
 *   - Creates/resets an ISOLATED fixture: course LOADTEST-501 (5 seats, semester 11) and 50 test students
 *     LT-0001..LT-0050 with paid challans, an always-open window and active slots. Competition seed data
 *     is never touched (no real student is semester 11, and the course is hidden from normal listings).
 *   - Logs every test student in through POST /api/auth/login (authenticated requests).
 *   - Fires all registration requests at the same instant (barrier) via POST /api/registrations.
 *   - Reports HTTP outcomes AND re-reads the database to verify the final state. Nothing is assumed.
 *
 * Exit code 0 only if the database shows exactly `seats` registrations and enrolledCount === seats.
 */
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { Challan, Course, Registration, RegistrationSlot, RegistrationWindow, User, RefreshToken } from '../models/index.js';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
};
const STUDENTS = Number(arg('students', 50));
const SEATS = Number(arg('seats', 5));
const API = process.env.LOADTEST_API || `http://localhost:${env.PORT}/api`;
const CODE = 'LOADTEST-501';
const SEMESTER = 11;
const PASSWORD = 'LoadTest@123';
const TERM = env.CURRENT_TERM;

async function prepareFixture() {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const rolls = Array.from({ length: STUDENTS }, (_, i) => `LT-${String(i + 1).padStart(4, '0')}`);

  await User.bulkWrite(
    rolls.map((r) => ({
      updateOne: {
        filter: { rollNumber: r },
        update: { $set: { name: `Load Test ${r}`, email: `${r.toLowerCase()}@loadtest.test`, role: 'student', semester: SEMESTER, department: 'Load Test', program: 'LT', feeDefaulter: false, isActive: true, registeredCredits: 0 }, $setOnInsert: { passwordHash: hash } },
        upsert: true
      }
    }))
  );
  const users = await User.find({ rollNumber: { $in: rolls } }).select('_id rollNumber').lean();

  let course = await Course.findOneAndUpdate(
    { code: CODE },
    { $set: { title: 'Isolated Load Test Course', creditHours: 3, semester: SEMESTER, department: 'Load Test', totalSeats: SEATS, enrolledCount: 0, waitlistCounter: 0, term: TERM, isActive: true, isTestFixture: true, prerequisites: [], programs: [] } },
    { upsert: true, new: true }
  );
  await Registration.deleteMany({ course: course._id });

  await RegistrationWindow.updateOne({ term: TERM, semester: SEMESTER }, { $set: { opensAt: new Date('2000-01-01T00:00:00Z'), closesAt: new Date('2100-01-01T00:00:00Z'), isOpen: true, maxCreditHours: 18, mode: 'immediate' } }, { upsert: true });
  await RegistrationSlot.bulkWrite(users.map((u) => ({ updateOne: { filter: { student: u._id, term: TERM }, update: { $set: { semester: SEMESTER, slotStart: new Date('2000-01-01T00:00:00Z'), slotEnd: new Date('2100-01-01T00:00:00Z') } }, upsert: true } })));
  await Challan.bulkWrite(
    users.map((u) => ({
      updateOne: {
        filter: { challanNumber: `LT-CH-${u.rollNumber}` },
        update: { $setOnInsert: { challanNumber: `LT-CH-${u.rollNumber}`, student: u._id, term: TERM, semester: SEMESTER, amount: 1, dueDate: new Date('2100-01-01'), status: 'paid', paidAt: new Date(), paidAmount: 1, verificationCode: 'LOADTEST' } },
        upsert: true
      }
    }))
  );
  // Any credits from a previous run were for this course only, which we just cleared.
  await User.updateMany({ rollNumber: { $in: rolls } }, { $set: { registeredCredits: 0 } });
  course = await Course.findById(course._id).lean();
  return { course, rolls };
}

async function cleanup() {
  const users = await User.find({ rollNumber: /^LT-\d{4}$/ }).select('_id').lean();
  const ids = users.map((u) => u._id);
  const course = await Course.findOne({ code: CODE }).lean();
  if (course) await Registration.deleteMany({ course: course._id });
  await Promise.all([
    Challan.deleteMany({ student: { $in: ids } }),
    RegistrationSlot.deleteMany({ student: { $in: ids } }),
    RefreshToken.deleteMany({ user: { $in: ids } }),
    RegistrationWindow.deleteOne({ term: TERM, semester: SEMESTER }),
    Course.deleteOne({ code: CODE }),
    User.deleteMany({ _id: { $in: ids } })
  ]);
  console.log('Load-test fixture removed.');
}

async function login(roll) {
  const res = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: roll, password: PASSWORD }) });
  const body = await res.json();
  if (!res.ok) throw new Error(`Login failed for ${roll}: ${res.status} ${body?.error?.message}`);
  return body.data.accessToken;
}

async function main() {
  await connectDB();
  if (process.argv.includes('--cleanup')) {
    await cleanup();
    await disconnectDB();
    return;
  }
  try {
    await fetch(`${API}/health`);
  } catch {
    console.error(`API not reachable at ${API}. Start the backend first (npm run dev).`);
    process.exit(2);
  }

  console.log(`Preparing isolated fixture: ${CODE} with ${SEATS} seats, ${STUDENTS} eligible students...`);
  const { course, rolls } = await prepareFixture();

  console.log('Authenticating test students...');
  const tokens = [];
  for (let i = 0; i < rolls.length; i += 10) tokens.push(...(await Promise.all(rolls.slice(i, i + 10).map(login))));

  console.log(`Firing ${tokens.length} simultaneous registration requests...`);
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const started = Date.now();
  const requests = tokens.map(async (token) => {
    await gate; // barrier: every request is queued, then all are released together
    const res = await fetch(`${API}/registrations`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ courseCode: CODE }) });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, code: body?.error?.code ?? body?.data?.status };
  });
  release();
  const outcomes = await Promise.all(requests);
  const elapsed = Date.now() - started;

  const succeeded = outcomes.filter((o) => o.status === 201 && o.code === 'registered').length;
  const full = outcomes.filter((o) => o.status === 409 && o.code === 'COURSE_FULL').length;
  const other = outcomes.filter((o) => !(o.status === 201 && o.code === 'registered') && !(o.status === 409 && o.code === 'COURSE_FULL'));

  // Verify ACTUAL database state — the source of truth.
  const finalCourse = await Course.findById(course._id).lean();
  const dbRegistered = await Registration.countDocuments({ course: course._id, status: 'registered' });
  const dupes = await Registration.aggregate([{ $match: { course: course._id, status: 'registered' } }, { $group: { _id: '$student', n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }]);

  console.log('\n========== Load test result ==========');
  console.log(`Requests sent: ${outcomes.length} in ${elapsed} ms`);
  console.log(`Successful registrations: ${succeeded}`);
  console.log(`Failed registrations: ${full + other.length}`);
  if (other.length) console.log(`  (of which unexpected errors: ${other.length} → ${JSON.stringify(other.slice(0, 5))})`);
  console.log(`Final enrolled count: ${finalCourse.enrolledCount}`);
  console.log(`Available seats: ${finalCourse.totalSeats - finalCourse.enrolledCount}`);
  console.log('--------------------------------------');
  console.log(`DB check: registration rows = ${dbRegistered}, duplicate students = ${dupes.length}`);
  const pass = finalCourse.enrolledCount === SEATS && dbRegistered === SEATS && succeeded === SEATS && dupes.length === 0 && finalCourse.enrolledCount <= finalCourse.totalSeats;
  console.log(pass ? 'RESULT: PASS — no overbooking, counts consistent' : 'RESULT: FAIL — see numbers above');
  console.log('======================================\n');

  await disconnectDB();
  process.exit(pass ? 0 : 1);
}

main().catch(async (err) => {
  console.error('Load test error:', err.message);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
