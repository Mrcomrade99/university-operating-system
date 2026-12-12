import * as admin from '../services/adminService.js';
import { auditCtx } from '../services/core.js';
import * as fees from '../services/feeService.js';
import * as reg from '../services/registrationService.js';
import * as results from '../services/resultService.js';
import * as security from '../services/securityService.js';
import { AuditLog } from '../models/index.js';
import { created, ok, paginate } from '../utils/respond.js';

const sendCsv = (res, filename, csv) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
};

export const overview = async (_req, res) => ok(res, await admin.adminOverview());
export const activity = async (req, res) => ok(res, await admin.registrationActivity(Math.min(90, Number(req.query.days) || 14)));

/* Users */
export async function users(req, res) {
  const p = paginate(req.query);
  const { items, total } = await admin.listUsers({ role: req.query.role === 'teacher' ? 'teacher' : 'student', q: req.query.q, semester: Number(req.query.semester) || undefined, feeStatus: req.query.feeStatus, ...p });
  ok(res, items, p.meta(total));
}
export const student = async (req, res) => ok(res, await admin.studentProfile(req.params.id));
export const setDefaulter = async (req, res) => ok(res, await admin.setFeeDefaulter({ studentId: req.params.id, ...req.body }, auditCtx(req)));
export const setActive = async (req, res) => ok(res, await admin.setUserActive({ userId: req.params.id, ...req.body }, auditCtx(req)));

/* Courses */
export async function courses(req, res) {
  const p = paginate(req.query, { defaultLimit: 50 });
  const { items, total } = await admin.adminCourses({ q: req.query.q, semester: Number(req.query.semester) || undefined, ...p });
  ok(res, items, p.meta(total));
}
export const createCourse = async (req, res) => created(res, await admin.createCourse(req.body, auditCtx(req)));
export const updateCourse = async (req, res) => ok(res, await admin.updateCourse(req.params.id, req.body, auditCtx(req)));
export const roster = async (req, res) => ok(res, await reg.courseRoster(req.params.id, { status: req.query.status }));
export async function rosterCsv(req, res) {
  const { filename, csv } = await admin.registrationsCsv(req.params.id);
  sendCsv(res, filename, csv);
}
export const assignInstructor = async (req, res) => ok(res, await admin.assignInstructor({ courseId: req.params.id, ...req.body }, auditCtx(req)));
export const dropRegistration = async (req, res) => ok(res, await reg.drop({ registrationId: req.params.id, actor: req.user }, auditCtx(req)));

/* Registrations, windows, slots, clock */
export async function registrations(req, res) {
  const p = paginate(req.query);
  const { items, total } = await admin.adminRegistrations({ status: req.query.status, courseCode: req.query.courseCode, q: req.query.q, ...p });
  ok(res, items, p.meta(total));
}
export const utilisation = async (_req, res) => ok(res, await admin.seatUtilisation());
export const windows = async (_req, res) => ok(res, await admin.listWindows());
export const updateWindow = async (req, res) => ok(res, await admin.updateWindow(req.params.id, req.body, auditCtx(req)));
export async function slots(req, res) {
  const p = paginate(req.query, { defaultLimit: 50 });
  const { items, total } = await admin.listSlots({ semester: Number(req.query.semester) || undefined, q: req.query.q, ...p });
  ok(res, items, p.meta(total));
}
export const updateSlot = async (req, res) => ok(res, await admin.updateSlot(req.params.id, req.body, auditCtx(req)));
export const setClock = async (req, res) => ok(res, await admin.setRegistrationClock(req.body, auditCtx(req)));
export const updateSettings = async (req, res) => ok(res, await admin.updateSettings(req.body, auditCtx(req)));

/* Fees */
export async function challans(req, res) {
  const p = paginate(req.query);
  const { items, total } = await fees.adminListChallans({ status: req.query.status, q: req.query.q, term: req.query.term, ...p });
  ok(res, items, p.meta(total));
}
export const rejectChallan = async (req, res) => ok(res, await fees.rejectChallan({ challanId: req.params.id, reason: req.body.reason }, auditCtx(req)));
export const feeSummary = async (_req, res) => ok(res, await fees.feeSummary());
export const feeCsv = async (req, res) => sendCsv(res, `fee-report-${req.query.status || 'all'}.csv`, await admin.feeCsv({ status: req.query.status }));

/* Results */
export async function resultsList(req, res) {
  const p = paginate(req.query);
  const { items, total } = await results.adminResults({ courseCode: req.query.courseCode, status: req.query.status, rollNumber: req.query.rollNumber, ...p });
  ok(res, items, p.meta(total));
}
export const publishResults = async (req, res) => ok(res, await results.publishExamResults(req.params.id, auditCtx(req)));
export const correct = async (req, res) => ok(res, await results.correctMarks({ resultId: req.params.id, ...req.body }, auditCtx(req)));
export const resultsCsv = async (req, res) => sendCsv(res, `results-${req.query.courseCode || 'all'}.csv`, await results.resultsCsv({ courseCode: req.query.courseCode, status: req.query.status || 'published' }));

/* Audit & security (read-only) */
export async function auditLogs(req, res) {
  const p = paginate(req.query, { defaultLimit: 50 });
  const filter = {};
  if (req.query.action) filter.action = String(req.query.action).slice(0, 60);
  if (req.query.outcome) filter.outcome = req.query.outcome === 'failure' ? 'failure' : 'success';
  if (req.query.actor) filter.actorLabel = String(req.query.actor).toUpperCase().slice(0, 60);
  const [items, total] = await Promise.all([AuditLog.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(), AuditLog.countDocuments(filter)]);
  ok(res, items, p.meta(total));
}
export const auditActions = async (_req, res) => ok(res, (await AuditLog.distinct('action')).sort());
export const securityFindings = async (req, res) => ok(res, await security.securityFindings({ hours: Math.min(168, Number(req.query.hours) || 24) }));
