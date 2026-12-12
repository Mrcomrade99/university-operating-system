/**
 * End-to-end acceptance tests against a real MongoDB replica set seeded from the supplied dataset.
 * Tests run in order and share state (like a real registration day).
 */
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, login, PW, startStack } from './helpers.js';

let stack;
let app;
let models;
const tokens = {};
const DATA = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../../dataset/data');
const load = (n) => JSON.parse(fs.readFileSync(path.join(DATA, `${n}.json`), 'utf8'));

beforeAll(async () => {
  stack = await startStack();
  app = stack.app;
  models = await import('../../models/index.js');
  const accounts = {
    admin: ['ADMIN-001', PW.admin],
    teacher: ['TCH-001', PW.teacher],
    ayesha: ['FA24-BCS-001', PW.student],
    hamza: ['fa24-bcs-002@student.cite.test', PW.student], // email login
    sana: ['FA24-BCS-003', PW.student],
    usman: ['FA24-BSE-001', PW.student],
    zara: ['FA24-BAI-001', PW.student],
    bilal: ['FA24-BAI-002', PW.student],
    maryam: ['FA25-BCS-001', PW.student],
    noor: ['FA25-BCS-002', PW.student],
    daniyal: ['FA23-BCS-001', PW.student],
    iqra: ['FA26-BCS-001', PW.student],
    sem4: ['FA25-BAI-002', PW.student]
  };
  for (const [k, [id, pw]] of Object.entries(accounts)) tokens[k] = await login(app, id, pw);
});

afterAll(async () => {
  await stack?.stop();
});

const api = (who) => as(app, tokens[who]);
const courseId = async (code) => String((await models.Course.findOne({ code }).lean())._id);
const challanOf = async (roll) => {
  const u = await models.User.findOne({ rollNumber: roll }).lean();
  return models.Challan.findOne({ student: u._id }).select('+verificationCode').lean();
};

/* ------------------------------------------------------------------ */
describe('Seed', () => {
  it('imports exact dataset counts with hashed passwords', async () => {
    expect(await models.User.countDocuments()).toBe(202);
    expect(await models.Challan.countDocuments()).toBe(200);
    expect(await models.Course.countDocuments()).toBe(24);
    expect(await models.Registration.countDocuments()).toBe(77);
    expect(await models.Result.countDocuments()).toBe(4220);
    const u = await models.User.findOne({ rollNumber: 'FA24-BCS-001' }).select('+passwordHash').lean();
    expect(u.passwordHash).toMatch(/^\$2[aby]\$10\$/);
    expect(u.passwordHash).not.toContain('Student@123');
  });
  it('preconfigured seat scenarios', async () => {
    const c = Object.fromEntries((await models.Course.find({ code: { $in: ['CSC363', 'CSC366', 'CSC485'] } }).lean()).map((x) => [x.code, [x.enrolledCount, x.totalSeats]]));
    expect(c).toEqual({ CSC363: [2, 3], CSC366: [1, 5], CSC485: [0, 4] });
  });
});

/* ------------------------------------------------------------------ */
describe('Authentication & authorization', () => {
  it('all three roles authenticate (roll number or email)', () => {
    expect(tokens.admin && tokens.teacher && tokens.ayesha && tokens.hamza).toBeTruthy();
  });
  it('invalid password is rejected with a generic message', async () => {
    const res = await request(app).post('/api/auth/login').send({ identifier: 'FA24-BCS-001', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });
  it('never returns passwordHash', async () => {
    const res = await api('ayesha').get('/api/auth/me');
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
    expect(res.body.data.user.role).toBe('student');
  });
  it('student cannot access admin routes', async () => {
    expect((await api('ayesha').get('/api/admin/overview')).status).toBe(403);
    expect((await api('ayesha').get('/api/audit')).status).toBe(403);
    expect((await api('ayesha').get('/api/users')).status).toBe(403);
  });
  it('teacher cannot access admin routes or unassigned courses', async () => {
    expect((await api('teacher').get('/api/admin/overview')).status).toBe(403);
    expect((await api('teacher').get(`/api/teacher/courses/${await courseId('CSC481')}/students`)).status).toBe(403);
    expect((await api('teacher').get(`/api/teacher/courses/${await courseId('CSC361')}/students`)).status).toBe(200);
  });
  it('inactive account cannot log in', async () => {
    const iqra = await models.User.findOne({ rollNumber: 'FA26-BCS-002' }).lean();
    expect((await api('admin').patch(`/api/users/${iqra._id}/active`, { isActive: false, reason: 'Integration test' })).status).toBe(200);
    const res = await request(app).post('/api/auth/login').send({ identifier: 'FA26-BCS-002', password: PW.student });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('ACCOUNT_INACTIVE');
    await api('admin').patch(`/api/users/${iqra._id}/active`, { isActive: true, reason: 'Integration test restore' });
  });
  it('refresh token rotation and logout via HttpOnly cookie + CSRF', async () => {
    const agent = request.agent(app);
    const l = await agent.post('/api/auth/login').send({ identifier: 'FA23-BCS-001', password: PW.student });
    const cookies = l.headers['set-cookie'].join(';');
    expect(cookies).toMatch(/uos_rt=.*HttpOnly/i);
    const csrf = /uos_csrf=([^;]+)/.exec(cookies)[1];
    const r = await agent.post('/api/auth/refresh').set('X-CSRF-Token', csrf);
    expect(r.status).toBe(200);
    expect(r.body.data.accessToken).toBeTruthy();
    expect((await agent.post('/api/auth/logout').set('X-CSRF-Token', csrf)).status).toBe(200);
    expect((await agent.post('/api/auth/refresh').set('X-CSRF-Token', csrf)).status).toBe(401);
  });
});

/* ------------------------------------------------------------------ */
describe('Challan verification (all 22 supplied cases via public API)', () => {
  const cases = load('challan_verification_tests');
  it.each(cases.map((c) => [c.challanNumber, c.verificationCode, c.expectedResult]))('%s / "%s" → %s', async (challanNumber, verificationCode, expected) => {
    const res = await request(app).post('/api/challans/verify').send({ challanNumber, verificationCode });
    expect(res.status).toBe(200);
    expect(res.body.data.result).toBe(expected);
    expect(JSON.stringify(res.body)).not.toMatch(/rollNumber|student|email/); // minimum disclosure
  });
});

/* ------------------------------------------------------------------ */
describe('Fees & payment', () => {
  it('student can only pay their own challan', async () => {
    const other = await challanOf('FA25-BCS-002');
    const res = await api('sana').post(`/api/fees/${other._id}/pay`);
    expect(res.status).toBe(403);
  });
  it('rejected challan cannot be paid', async () => {
    const rejected = await models.Challan.findOne({ status: 'rejected' }).populate('student').lean();
    const t = await login(app, rejected.student.rollNumber, PW.student);
    expect((await as(app, t).post(`/api/fees/${rejected._id}/pay`)).status).toBe(409);
  });
  it('valid payment generates a server-side verification code; repeating does not pay twice', async () => {
    const c = await challanOf('FA24-BCS-003');
    expect(c.status).toBe('generated');
    const first = await api('sana').post(`/api/fees/${c._id}/pay`);
    expect(first.status).toBe(200);
    expect(first.body.data.alreadyPaid).toBe(false);
    expect(first.body.data.challan.verificationCode).toMatch(/^[A-Z0-9]{8}$/);
    const second = await api('sana').post(`/api/fees/${c._id}/pay`);
    expect(second.body.data.alreadyPaid).toBe(true);
    expect(second.body.data.challan.paymentReference).toBe(first.body.data.challan.paymentReference);
    expect(second.body.data.challan.verificationCode).toBe(first.body.data.challan.verificationCode);
    const v = await request(app).post('/api/challans/verify').send({ challanNumber: c.challanNumber, verificationCode: first.body.data.challan.verificationCode });
    expect(v.body.data.result).toBe('GENUINE_PAID');
  });
  it('10 simultaneous payment requests record exactly one payment', async () => {
    const c = await models.Challan.findOne({ status: 'generated', challanNumber: { $nin: ['CH-2027S-00009', 'CH-2027S-00061', 'CH-2027S-00130'] } }).populate('student').lean();
    const t = await login(app, c.student.rollNumber, PW.student);
    const res = await Promise.all(Array.from({ length: 10 }, () => as(app, t).post(`/api/fees/${c._id}/pay`)));
    expect(res.every((r) => r.status === 200)).toBe(true);
    expect(res.filter((r) => r.body.data.alreadyPaid === false)).toHaveLength(1);
    expect(new Set(res.map((r) => r.body.data.challan.paymentReference)).size).toBe(1);
    expect(await models.AuditLog.countDocuments({ action: 'fee.payment', entityId: String(c._id) })).toBe(1);
  });
  it('PDF receipt is generated for a paid challan', async () => {
    const c = await challanOf('FA24-BCS-003');
    const res = await api('sana').get(`/api/fees/${c._id}/receipt.pdf`).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (d) => chunks.push(d));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.body.subarray(0, 4).toString()).toBe('%PDF');
  });
});

/* ------------------------------------------------------------------ */
describe('Course registration', () => {
  it('real time (Dec 2026) is before every window, so registration is blocked server-side', async () => {
    await models.Setting.updateOne({ key: 'registrationClock' }, { $set: { value: '2026-12-12T12:00:00+05:00' } });
    const { invalidateSettingsCache } = await import('../../services/core.js');
    invalidateSettingsCache();
    const res = await api('ayesha').post('/api/registrations', { courseCode: 'CSC363' });
    expect(res.status).toBe(403);
    expect(res.body.error.details.reasons.map((r) => r.code)).toContain('WINDOW_NOT_OPEN');
  });
  it('admin sets the registration clock to 6 Jan 2027 09:20 (semester 6 window, early slots active)', async () => {
    const res = await api('admin').put('/api/admin/registration-clock', { clock: '2027-01-06T09:20:00+05:00' });
    expect(res.status).toBe(200);
    expect(res.body.data.simulated).toBe(true);
    expect(await models.AuditLog.countDocuments({ action: 'settings.registration_clock_changed' })).toBeGreaterThan(0);
  });
  it('unpaid student (Sana before payment scenario) — a student with an unpaid challan is blocked', async () => {
    // Sana paid in the fee tests, so use another unpaid semester-6 student
    const unpaid = await models.Challan.findOne({ status: 'generated', semester: 6 }).populate('student').lean();
    const t = await login(app, unpaid.student.rollNumber, PW.student);
    const res = await as(app, t).post('/api/registrations', { courseCode: 'CSC364' });
    expect(res.status).toBe(403);
    expect(res.body.error.details.reasons.map((r) => r.code)).toEqual(expect.arrayContaining(['FEE_UNPAID']));
  });
  it('fee defaulter (Noor) is blocked', async () => {
    const res = await api('noor').post('/api/registrations', { courseCode: 'CSC243' });
    expect(res.status).toBe(403);
    expect(res.body.error.details.reasons.map((r) => r.code)).toEqual(expect.arrayContaining(['FEE_UNPAID', 'FEE_DEFAULTER', 'WINDOW_CLOSED']));
  });
  it('closed semester-4 window (Maryam) is blocked', async () => {
    const res = await api('maryam').post('/api/registrations', { courseCode: 'CSC243' });
    expect(res.status).toBe(403);
    expect(res.body.error.details.reasons.map((r) => r.code)).toContain('WINDOW_CLOSED');
  });
  it('slot not yet active is blocked (Usman slot 09:30)', async () => {
    const res = await api('usman').post('/api/registrations', { courseCode: 'CSC364' });
    expect(res.status).toBe(403);
    expect(res.body.error.details.reasons.map((r) => r.code)).toContain('SLOT_NOT_ACTIVE');
  });
  it('duplicate registration rejected (Usman already in CSC363)', async () => {
    const res = await api('usman').post('/api/registrations', { courseCode: 'CSC363' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_REGISTERED');
  });
  it('18-credit limit enforced (Bilal at 17 + CSC363)', async () => {
    const res = await api('bilal').post('/api/registrations', { courseCode: 'CSC363' });
    expect(res.status).toBe(403);
    expect(res.body.error.details.reasons.map((r) => r.code)).toContain('CREDIT_LIMIT');
  });
  it('wrong semester course is blocked', async () => {
    const res = await api('ayesha').post('/api/registrations', { courseCode: 'CSC481' });
    expect(res.status).toBe(403);
    expect(res.body.error.details.reasons.map((r) => r.code)).toContain('WRONG_SEMESTER');
  });
  it('Ayesha and Hamza race for the last CSC363 seat: exactly one succeeds', async () => {
    const [a, h] = await Promise.all([api('ayesha').post('/api/registrations', { courseCode: 'CSC363' }), api('hamza').post('/api/registrations', { courseCode: 'CSC363' })]);
    const statuses = [a.status, h.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = a.status === 409 ? a : h;
    expect(loser.body.error.code).toBe('COURSE_FULL');
    const c = await models.Course.findOne({ code: 'CSC363' }).lean();
    expect(c.enrolledCount).toBe(3);
    expect(await models.Registration.countDocuments({ course: c._id, status: 'registered' })).toBe(3);
  });
  it('20 concurrent requests on CSC366 (4 seats left) never overbook', async () => {
    const sem6Paid = await models.Challan.find({ status: 'paid', semester: 6 }).populate('student').lean();
    const slotOk = await models.RegistrationSlot.find({ slotStart: { $lte: new Date('2027-01-06T09:20:00+05:00') }, semester: 6 }).distinct('student');
    const okSet = new Set(slotOk.map(String));
    const candidates = sem6Paid.filter((c) => okSet.has(String(c.student._id)) && !c.student.feeDefaulter && c.student.registeredCredits <= 15 && c.student.rollNumber !== 'FA24-BAI-002').slice(0, 20);
    const ts = await Promise.all(candidates.map((c) => login(app, c.student.rollNumber, PW.student)));
    const res = await Promise.all(ts.map((t) => as(app, t).post('/api/registrations', { courseCode: 'CSC366' })));
    const ok = res.filter((r) => r.status === 201).length;
    const c = await models.Course.findOne({ code: 'CSC366' }).lean();
    expect(c.enrolledCount).toBeLessThanOrEqual(5);
    expect(await models.Registration.countDocuments({ course: c._id, status: 'registered' })).toBe(c.enrolledCount);
    expect(ok).toBe(Math.min(4, candidates.length));
  });
  it('full course offers waitlist; dropping promotes the first eligible waitlisted student', async () => {
    const reg = await models.Registration.findOne({ course: await courseId('CSC363'), status: 'registered', source: 'direct' }).populate('student').lean();
    const winner = reg.student.rollNumber === 'FA24-BCS-001' ? 'ayesha' : 'hamza';
    const loser = winner === 'ayesha' ? 'hamza' : 'ayesha';
    const w = await api(loser).post('/api/registrations', { courseCode: 'CSC363', joinWaitlist: true });
    expect(w.status).toBe(201);
    expect(w.body.data).toMatchObject({ status: 'waitlisted', queuePosition: 1 });

    const d = await api(winner).delete(`/api/registrations/${reg._id}`);
    expect(d.status).toBe(200);
    expect(d.body.data.promoted).toHaveLength(1);
    const c = await models.Course.findOne({ code: 'CSC363' }).lean();
    expect(c.enrolledCount).toBe(3);
    expect(c.waitlistCounter).toBe(0);
    const mine = await api(loser).get('/api/registrations/my');
    expect(mine.body.data.registered.map((r) => r.course.code)).toContain('CSC363');
    const notes = await api(loser).get('/api/notifications');
    expect(notes.body.data.some((n) => n.type === 'waitlist_promoted')).toBe(true);
  });
  it('admin cannot reduce capacity below current registrations', async () => {
    const res = await api('admin').patch(`/api/courses/${await courseId('CSC363')}`, { totalSeats: 1 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CAPACITY_BELOW_ENROLLMENT');
  });
});

/* ------------------------------------------------------------------ */
describe('Date sheet', () => {
  it('detects the room clash (CSC241/CSC361) and the student clash (CSC362/CSC365)', async () => {
    const res = await api('admin').get('/api/exams/datesheet/clashes');
    const pairs = res.body.data.clashes.map((c) => `${c.type}:${[...c.courses].sort().join('+')}`);
    expect(pairs).toContain('room:CSC241+CSC361');
    expect(pairs.some((p) => /^(student|cohort):CSC362\+CSC365$/.test(p))).toBe(true);
  });
  it('publishing is blocked while clashes exist', async () => {
    const res = await api('admin').post('/api/exams/datesheet/publish');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('UNRESOLVED_CLASHES');
  });
  it('after resolving clashes the date sheet publishes; changes create revisions and notifications', async () => {
    const e361 = await models.Exam.findOne({ course: await courseId('CSC361'), mode: 'scheduled' }).lean();
    const e365 = await models.Exam.findOne({ course: await courseId('CSC365'), mode: 'scheduled' }).lean();
    expect((await api('admin').patch(`/api/exams/scheduled/${e361._id}`, { room: 'LH-9' })).status).toBe(200);
    expect((await api('admin').patch(`/api/exams/scheduled/${e365._id}`, { date: '2027-05-16', startTime: '09:00', room: 'LH-4' })).status).toBe(200);
    const pub = await api('admin').post('/api/exams/datesheet/publish');
    expect(pub.status).toBe(200);
    expect(pub.body.data.published).toBe(24);

    const r = await api('admin').patch(`/api/exams/scheduled/${e361._id}`, { startTime: '14:00', date: '2027-05-16', reason: 'Room maintenance' });
    expect(r.body.data.version).toBe(2);
    const sheet = await api('ayesha').get('/api/exams/datesheet/my');
    const ex = sheet.body.data.exams.find((x) => x.course.code === 'CSC361');
    expect(ex.revised).toBe(true);
    const notes = await api('ayesha').get('/api/notifications');
    expect(notes.body.data.some((n) => n.type === 'exam_rescheduled')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
describe('Online MCQ exams', () => {
  let quiz361;
  let quiz362;
  let quiz241;
  beforeAll(async () => {
    quiz361 = await models.Exam.findOne({ course: await courseId('CSC361'), mode: 'online' }).lean();
    quiz362 = await models.Exam.findOne({ course: await courseId('CSC362'), mode: 'online' }).lean();
    quiz241 = await models.Exam.findOne({ course: await courseId('CSC241'), mode: 'online' }).lean();
  });

  it('unregistered student is blocked', async () => {
    const res = await api('zara').post(`/api/exams/online/${quiz361._id}/start`);
    expect(res.status).toBe(403);
    expect(res.body.error.details.reasons.map((r) => r.code)).toContain('NOT_REGISTERED');
  });
  it('unpaid student is blocked', async () => {
    // make a registered CSC361 student unpaid temporarily
    const bilal = await models.User.findOne({ rollNumber: 'FA24-BAI-002' }).lean();
    await models.Challan.updateOne({ student: bilal._id }, { $set: { status: 'generated' } });
    const res = await api('bilal').post(`/api/exams/online/${quiz361._id}/start`);
    expect(res.status).toBe(403);
    expect(res.body.error.details.reasons.map((r) => r.code)).toContain('FEE_UNPAID');
    await models.Challan.updateOne({ student: bilal._id }, { $set: { status: 'paid' } });
  });
  it('exam opening tomorrow is blocked', async () => {
    const res = await api('ayesha').post(`/api/exams/online/${quiz362._id}/start`);
    expect(res.status).toBe(403);
    expect(res.body.error.details.reasons.map((r) => r.code)).toContain('NOT_OPEN');
  });
  it('ended exam is blocked', async () => {
    const res = await api('sem4').post(`/api/exams/online/${quiz241._id}/start`);
    expect(res.status).toBe(403);
    expect(res.body.error.details.reasons.map((r) => r.code)).toContain('CLOSED');
  });

  let attemptId;
  it('eligible student starts; answer key is never sent', async () => {
    const res = await api('bilal').post(`/api/exams/online/${quiz361._id}/start`);
    expect(res.status).toBe(200);
    expect(res.body.data.questions).toHaveLength(10);
    expect(JSON.stringify(res.body)).not.toContain('correctIndex');
    expect(res.body.data.remainingSeconds).toBeGreaterThan(0);
    attemptId = res.body.data.attemptId;
    const list = await api('bilal').get('/api/exams/online');
    expect(JSON.stringify(list.body)).not.toContain('correctIndex');
  });
  it('answers save progressively and survive a refresh', async () => {
    const key = await models.Exam.findById(quiz361._id).select('+questions.correctIndex').lean();
    for (const q of key.questions) {
      const r = await api('bilal').put(`/api/exams/online/${quiz361._id}/answer`, { questionId: String(q._id), optionIndex: q.correctIndex });
      expect(r.status).toBe(200);
    }
    const again = await api('bilal').post(`/api/exams/online/${quiz361._id}/start`);
    expect(again.body.data.attemptId).toBe(attemptId);
    expect(Object.keys(again.body.data.answers)).toHaveLength(10);
  });
  it('submits, auto-grades on the server and is idempotent; second attempt blocked', async () => {
    const s1 = await api('bilal').post(`/api/exams/online/${quiz361._id}/submit`);
    expect(s1.status).toBe(200);
    expect(s1.body.data.alreadySubmitted).toBe(false);
    const s2 = await api('bilal').post(`/api/exams/online/${quiz361._id}/submit`);
    expect(s2.body.data.alreadySubmitted).toBe(true);
    const a = await models.ExamAttempt.findById(attemptId).lean();
    expect(a.score).toBe(10);
    expect((await api('bilal').post(`/api/exams/online/${quiz361._id}/start`)).status).toBe(409);
  });
  it('late submission is rejected and the attempt is auto-submitted', async () => {
    const st = await api('ayesha').post(`/api/exams/online/${quiz361._id}/start`);
    expect(st.status).toBe(200);
    await models.ExamAttempt.updateOne({ _id: st.body.data.attemptId }, { $set: { deadline: new Date(Date.now() - 60_000) } });
    const saveLate = await api('ayesha').put(`/api/exams/online/${quiz361._id}/answer`, { questionId: st.body.data.questions[0].id, optionIndex: 1 });
    expect(saveLate.status).toBe(409);
    const sub = await api('ayesha').post(`/api/exams/online/${quiz361._id}/submit`);
    expect(sub.status).toBe(409);
    expect(sub.body.error.code).toBe('DEADLINE_PASSED');
    expect((await models.ExamAttempt.findById(st.body.data.attemptId).lean()).status).toBe('auto_submitted');
  });
  it('teacher creating an exam needs at least 10 questions and an authorized course', async () => {
    const q = { text: 'Q?', options: ['a', 'b'], correctIndex: 0, marks: 1 };
    const base = { title: 'Test quiz', durationMinutes: 10, opensAt: new Date().toISOString(), closesAt: new Date(Date.now() + 3600_000).toISOString() };
    expect((await api('teacher').post('/api/exams/online', { ...base, courseId: await courseId('CSC361'), questions: Array(9).fill(q) })).status).toBe(400);
    expect((await api('teacher').post('/api/exams/online', { ...base, courseId: await courseId('CSC481'), questions: Array(10).fill(q) })).status).toBe(403);
    expect((await api('teacher').post('/api/exams/online', { ...base, courseId: await courseId('CSC361'), questions: Array(10).fill(q) })).status).toBe(201);
  });
});

/* ------------------------------------------------------------------ */
describe('Results & CGPA', () => {
  it('CGPA matches expected_cgpa for every student', async () => {
    const { academicRecord } = await import('../../services/resultService.js');
    const expected = load('expected_cgpa');
    const users = new Map((await models.User.find({ role: 'student' }).lean()).map((u) => [u.rollNumber, u._id]));
    let pass = 0;
    for (const e of expected) if ((await academicRecord(users.get(e.rollNumber))).cgpa === Number(e.expectedCGPA)) pass += 1;
    expect(pass).toBe(200);
  });
  it('Daniyal sees CGPA 3.68 through the API', async () => {
    const res = await api('daniyal').get('/api/results/my');
    expect(res.body.data.cgpa).toBe(3.68);
  });
  it('marks stay hidden until published, then combine with history', async () => {
    const exam = await models.Exam.findOne({ course: await courseId('CSC363'), mode: 'scheduled' }).lean();
    const before = (await api('usman').get('/api/results/my')).body.data;
    const save = await api('teacher').put(`/api/exams/${exam._id}/marks`, { entries: [{ rollNumber: 'FA24-BSE-001', marks: 91 }] });
    expect(save.body.data.saved).toBe(1);
    let mine = (await api('usman').get('/api/results/my')).body.data;
    expect(mine.semesters.flatMap((s) => s.courses).some((c) => c.courseCode === 'CSC363')).toBe(false);
    expect((await api('admin').post(`/api/results/exams/${exam._id}/publish`)).status).toBe(400); // not yet submitted
    expect((await api('teacher').post(`/api/exams/${exam._id}/marks/submit`)).status).toBe(200);
    expect((await api('admin').post(`/api/results/exams/${exam._id}/publish`)).status).toBe(200);
    mine = (await api('usman').get('/api/results/my')).body.data;
    expect(mine.semesters.flatMap((s) => s.courses).find((c) => c.courseCode === 'CSC363')).toMatchObject({ grade: 'A', gradePoints: 4 });
    expect(mine.totalCredits).toBe(before.totalCredits + 3);
  });
  it('mark correction recalculates grade and CGPA and is audited', async () => {
    const u = await models.User.findOne({ rollNumber: 'FA24-BSE-001' }).lean();
    const r = await models.Result.findOne({ student: u._id, courseCode: 'CSC363' }).lean();
    const res = await api('admin').patch(`/api/results/${r._id}/correct`, { marks: 40, reason: 'Totalling error on script' });
    expect(res.status).toBe(200);
    expect(res.body.data.result).toMatchObject({ grade: 'F', gradePoints: 0 });
    expect(res.body.data.cgpaAfter).toBeLessThan(res.body.data.cgpaBefore);
    expect(await models.AuditLog.countDocuments({ action: 'result.mark_corrected', entityId: String(r._id) })).toBe(1);
  });
  it('students cannot read other students’ records', async () => {
    const other = await models.User.findOne({ rollNumber: 'FA23-BCS-001' }).lean();
    expect((await api('ayesha').get(`/api/users/${other._id}`)).status).toBe(403);
  });
});

/* ------------------------------------------------------------------ */
describe('Audit log', () => {
  it('records actions with actor and correlation id, and cannot be modified', async () => {
    const log = await models.AuditLog.findOne({ action: 'registration.registered' }).lean();
    expect(log.actor).toBeTruthy();
    expect(log.requestId).toBeTruthy();
    await expect(models.AuditLog.updateOne({ _id: log._id }, { $set: { action: 'x' } })).rejects.toThrow(/append-only/);
  });
  it('failed logins appear in security findings after repeated attempts', async () => {
    for (let i = 0; i < 6; i += 1) await request(app).post('/api/auth/login').send({ identifier: 'FA26-BCS-001', password: 'bad' });
    const res = await api('admin').get('/api/audit/security');
    expect(res.body.data.findings.some((f) => f.category === 'Repeated failed logins' && f.subject === 'FA26-BCS-001')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
describe('Assistant', () => {
  it('answers from the user’s own data', async () => {
    const res = await api('bilal').post('/api/assistant/ask', { message: "Why can't I register for CSC363?" });
    expect(res.body.data.answer).toMatch(/limit/i);
    const fee = await api('noor').post('/api/assistant/ask', { message: 'Is my challan paid?' });
    expect(fee.body.data.answer).toMatch(/unpaid/i);
  });
});
