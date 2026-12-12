import { Router } from 'express';
import * as A from '../controllers/adminController.js';
import * as Auth from '../controllers/authController.js';
import * as M from '../controllers/miscController.js';
import * as S from '../controllers/studentController.js';
import { authenticate, csrfProtect, requireRole } from '../middleware/auth.js';
import { loginLimiter, paymentLimiter, publicVerifyLimiter, registrationLimiter } from '../middleware/security.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler as h } from '../utils/errors.js';
import * as V from '../validators/schemas.js';

const student = [authenticate, requireRole('student')];
const admin = [authenticate, requireRole('admin')];
const staff = [authenticate, requireRole('admin', 'teacher')];
const anyUser = [authenticate];
const id = validate(V.idParam, 'params');

/* /api/auth */
const auth = Router();
auth.get('/csrf', Auth.csrf);
auth.post('/login', loginLimiter, validate(V.loginSchema), h(Auth.login));
auth.post('/refresh', csrfProtect, h(Auth.refresh));
auth.post('/logout', csrfProtect, h(Auth.logout));
auth.get('/me', anyUser, h(Auth.me));

/* /api/users */
const users = Router();
users.get('/me/dashboard', student, h(S.dashboard));
users.get('/', admin, validate(V.pagingQuery, 'query'), h(A.users));
users.get('/:id', admin, id, h(A.student));
users.patch('/:id/fee-defaulter', admin, id, validate(V.defaulterSchema), h(A.setDefaulter));
users.patch('/:id/active', admin, id, validate(V.activeSchema), h(A.setActive));

/* /api/courses */
const courses = Router();
courses.get('/public', h(M.publicCourses));
courses.get('/', student, h(S.courses));
courses.get('/planner', student, h(S.planner));
courses.post('/planner/check', student, validate(V.planSchema), h(S.checkPlan));
courses.get('/admin', admin, validate(V.pagingQuery, 'query'), h(A.courses));
courses.post('/', admin, validate(V.courseCreateSchema), h(A.createCourse));
courses.patch('/:id', admin, id, validate(V.courseUpdateSchema), h(A.updateCourse));
courses.get('/:id/roster', admin, id, h(A.roster));
courses.get('/:id/roster.csv', admin, id, h(A.rosterCsv));
courses.patch('/:id/instructors', admin, id, validate(V.instructorSchema), h(A.assignInstructor));

/* /api/fees */
const fees = Router();
fees.get('/my', student, h(S.myChallans));
fees.get('/my/current', student, h(S.currentChallan));
fees.post('/:id/pay', student, paymentLimiter, id, h(S.pay));
fees.get('/:id/qr', student, id, h(S.receiptQr));
fees.get('/:id/receipt.pdf', anyUser, id, h(S.receiptPdf));
fees.get('/summary', admin, h(A.feeSummary));
fees.get('/report.csv', admin, h(A.feeCsv));

/* /api/challans */
const challans = Router();
challans.post('/verify', publicVerifyLimiter, validate(V.verifyChallanSchema), h(M.verifyChallan));
challans.get('/', admin, validate(V.pagingQuery, 'query'), h(A.challans));
challans.patch('/:id/reject', admin, id, validate(V.rejectChallanSchema), h(A.rejectChallan));

/* /api/registrations */
const registrations = Router();
registrations.get('/my', student, h(S.myRegistrations));
registrations.post('/', student, registrationLimiter, validate(V.registerSchema), h(S.register));
registrations.delete('/:id', student, registrationLimiter, id, h(S.drop));
registrations.get('/preferences', student, h(S.myPreferences));
registrations.post('/preferences', student, validate(V.preferenceSchema), h(S.submitPreference));
registrations.delete('/preferences/:code', student, h(S.withdrawPreference));
registrations.get('/', admin, validate(V.pagingQuery, 'query'), h(A.registrations));
registrations.delete('/admin/:id', admin, id, h(A.dropRegistration));
registrations.get('/utilisation', admin, h(A.utilisation));

/* /api/admin */
const adminR = Router();
adminR.use(admin);
adminR.get('/overview', h(A.overview));
adminR.get('/activity', h(A.activity));
adminR.get('/windows', h(A.windows));
adminR.patch('/windows/:id', id, validate(V.windowUpdateSchema), h(A.updateWindow));
adminR.get('/slots', validate(V.pagingQuery, 'query'), h(A.slots));
adminR.patch('/slots/:id', id, validate(V.slotUpdateSchema), h(A.updateSlot));
adminR.put('/registration-clock', validate(V.clockSchema), h(A.setClock));
adminR.patch('/settings', validate(V.settingsSchema), h(A.updateSettings));
adminR.get('/lottery', h(M.lotteryRuns));
adminR.post('/lottery/:id/commit', id, h(M.lotteryCommit));
adminR.post('/lottery/:id/draw', id, h(M.lotteryDraw));

/* /api/exams */
const exams = Router();
exams.get('/datesheet', staff, h(M.dateSheet));
exams.get('/datesheet/clashes', staff, h(M.clashes));
exams.get('/datesheet/my', student, h(M.myDateSheet));
exams.post('/datesheet/publish', admin, h(M.publishDateSheet));
exams.post('/scheduled', staff, validate(V.scheduledExamSchema), h(M.createScheduled));
exams.patch('/scheduled/:id', staff, id, validate(V.scheduledExamUpdateSchema), h(M.updateScheduled));
exams.get('/online', anyUser, h(M.onlineExams));
exams.post('/online', staff, validate(V.onlineExamSchema), h(M.createOnline));
exams.post('/online/:id/start', student, id, h(M.startAttempt));
exams.put('/online/:id/answer', student, id, validate(V.answerSchema), h(M.saveAnswer));
exams.post('/online/:id/submit', student, id, h(M.submitAttempt));
exams.get('/online/:id/attempts', staff, id, h(M.attempts));
exams.post('/online/:id/publish-results', admin, id, h(M.publishQuiz));
exams.get('/:id/marks', staff, id, h(M.marksSheet));
exams.put('/:id/marks', staff, id, validate(V.marksSchema), h(M.enterMarks));
exams.post('/:id/marks/submit', staff, id, h(M.submitMarks));

/* /api/results */
const results = Router();
results.get('/my', student, h(S.myResults));
results.get('/my/cgpa', student, h(S.myResults));
results.get('/my/target', student, validate(V.targetSchema, 'query'), h(S.target));
results.get('/', admin, validate(V.pagingQuery, 'query'), h(A.resultsList));
results.get('/export.csv', admin, h(A.resultsCsv));
results.post('/exams/:id/publish', admin, id, h(A.publishResults));
results.patch('/:id/correct', admin, id, validate(V.correctionSchema), h(A.correct));

/* /api/teacher */
const teacher = Router();
teacher.use(staff);
teacher.get('/courses', h(M.teacherCourses));
teacher.get('/courses/:id/students', id, h(M.teacherRoster));
teacher.get('/performance', h(M.teacherPerformance));

/* /api/notifications */
const notifications = Router();
notifications.use(anyUser);
notifications.get('/', validate(V.pagingQuery, 'query'), h(M.notifications));
notifications.get('/unread-count', h(M.unreadCount));
notifications.patch('/read-all', h(M.markAllRead));
notifications.patch('/:id/read', id, h(M.markRead));

/* /api/audit (read-only: there are deliberately no write routes) */
const auditR = Router();
auditR.use(admin);
auditR.get('/', validate(V.pagingQuery, 'query'), h(A.auditLogs));
auditR.get('/actions', h(A.auditActions));
auditR.get('/security', h(A.securityFindings));

/* /api/scholarships */
const scholarships = Router();
scholarships.get('/', anyUser, h(M.scholarshipList));
scholarships.post('/', admin, validate(V.scholarshipSchema), h(M.scholarshipCreate));
scholarships.patch('/:id', admin, id, validate(V.scholarshipSchema.partial()), h(M.scholarshipUpdate));
scholarships.get('/applications/my', student, h(M.myApplications));
scholarships.get('/applications', admin, validate(V.pagingQuery, 'query'), h(M.applications));
scholarships.post('/:id/apply', student, id, validate(V.applySchema), h(M.scholarshipApply));
scholarships.patch('/applications/:id/decision', admin, id, validate(V.decisionSchema), h(M.decide));

/* /api/analytics */
const analytics = Router();
analytics.get('/me', student, h(S.myAnalytics));
analytics.get('/admin', admin, h(M.adminAnalytics));
analytics.get('/lottery/:id/verify', anyUser, id, h(M.lotteryVerify));

/* /api/assistant */
const assistant = Router();
assistant.get('/suggestions', anyUser, h(M.suggestions));
assistant.post('/ask', anyUser, validate(V.assistantSchema), h(M.ask));

export function mountRoutes(app) {
  const api = Router();
  api.use('/auth', auth);
  api.use('/users', users);
  api.use('/courses', courses);
  api.use('/fees', fees);
  api.use('/challans', challans);
  api.use('/registrations', registrations);
  api.use('/admin', adminR);
  api.use('/exams', exams);
  api.use('/results', results);
  api.use('/teacher', teacher);
  api.use('/notifications', notifications);
  api.use('/audit', auditR);
  api.use('/scholarships', scholarships);
  api.use('/analytics', analytics);
  api.use('/assistant', assistant);
  app.use('/api', api);
}
