import { auditCtx } from '../services/core.js';
import * as fees from '../services/feeService.js';
import * as reg from '../services/registrationService.js';
import * as results from '../services/resultService.js';
import * as student from '../services/studentService.js';
import * as lottery from '../services/lotteryService.js';
import { created, ok } from '../utils/respond.js';

export const dashboard = async (req, res) => ok(res, await student.studentDashboard(req.user.id));
export const planner = async (req, res) => ok(res, await student.plannerOptions(req.user.id));
export const checkPlan = async (req, res) => ok(res, await student.checkPlan(req.user.id, req.body.selections));

/* Fees */
export const myChallans = async (req, res) => ok(res, await fees.myChallans(req.user.id));
export const currentChallan = async (req, res) => ok(res, await fees.currentChallan(req.user.id));
export async function pay(req, res) {
  const out = await fees.payChallan({ challanId: req.params.id, studentId: req.user.id, idempotencyKey: req.get('idempotency-key')?.slice(0, 80) }, auditCtx(req));
  ok(res, out);
}
export async function receiptQr(req, res) {
  const list = await fees.myChallans(req.user.id);
  const c = list.find((x) => x.id === req.params.id);
  if (!c || c.status !== 'paid') return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Paid challan not found' }, requestId: req.id });
  return ok(res, { qr: await fees.receiptQr(c), verificationUrl: c.verificationUrl });
}
export async function receiptPdf(req, res) {
  const { doc, filename } = await fees.receiptPdf({ challanId: req.params.id, user: req.user });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  doc.pipe(res);
}

/* Registration */
export const courses = async (req, res) => ok(res, await reg.availableCoursesFor(req.user.id));
export const myRegistrations = async (req, res) => ok(res, await reg.myRegistrations(req.user.id));
export async function register(req, res) {
  const out = await reg.register({ studentId: req.user.id, courseCode: req.body.courseCode, joinWaitlist: req.body.joinWaitlist }, auditCtx(req));
  created(res, out);
}
export const drop = async (req, res) => ok(res, await reg.drop({ registrationId: req.params.id, actor: req.user }, auditCtx(req)));

/* Lottery preferences */
export const myPreferences = async (req, res) => ok(res, await lottery.myPreferences(req.user.id));
export const submitPreference = async (req, res) => created(res, await lottery.submitPreference({ studentId: req.user.id, courseCode: req.body.courseCode }, auditCtx(req)));
export const withdrawPreference = async (req, res) => ok(res, await lottery.withdrawPreference({ studentId: req.user.id, courseCode: req.params.code }));

/* Results */
export const myResults = async (req, res) => ok(res, await results.academicRecord(req.user.id));
export const myAnalytics = async (req, res) => ok(res, await results.analyticsFor(req.user.id));
export const target = async (req, res) => ok(res, await results.targetCgpa(req.user.id, req.query));
