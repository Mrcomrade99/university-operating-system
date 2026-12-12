import { env } from '../config/env.js';
import { Challan, Scholarship, ScholarshipApplication } from '../models/index.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { audit, notify, withTransaction } from './core.js';
import { academicRecord } from './resultService.js';

export async function listScholarships({ includeInactive = false } = {}) {
  return Scholarship.find({ term: env.CURRENT_TERM, ...(includeInactive ? {} : { isActive: true }) }).sort({ createdAt: -1 }).lean();
}

export async function upsertScholarship(id, input, ctx) {
  const doc = id
    ? await Scholarship.findByIdAndUpdate(id, { $set: input }, { new: true, runValidators: true }).lean()
    : (await Scholarship.create({ ...input, term: env.CURRENT_TERM })).toJSON();
  if (!doc) throw notFound('Scholarship not found');
  await audit(ctx, { action: id ? 'scholarship.updated' : 'scholarship.created', entityType: 'Scholarship', entityId: doc._id, next: input });
  return doc;
}

export async function apply({ scholarshipId, studentId, statement, monthlyFamilyIncome, dependents }, ctx) {
  const s = await Scholarship.findById(scholarshipId).lean();
  if (!s || !s.isActive) throw notFound('Scholarship not available');
  if (s.deadline && new Date() > s.deadline) throw conflict('The application deadline has passed.', undefined, 'DEADLINE_PASSED');
  if (s.minCgpa != null) {
    const rec = await academicRecord(studentId);
    if ((rec.cgpa ?? 0) < s.minCgpa) throw badRequest(`This scholarship requires a minimum CGPA of ${s.minCgpa}. Your CGPA is ${rec.cgpa ?? 'not available'}.`);
  }
  try {
    const app = await ScholarshipApplication.create({ scholarship: scholarshipId, student: studentId, statement, monthlyFamilyIncome, dependents });
    await audit(ctx, { action: 'scholarship.applied', entityType: 'ScholarshipApplication', entityId: app._id });
    return app.toJSON();
  } catch (err) {
    if (err?.code === 11000) throw conflict('You have already applied for this scholarship.', undefined, 'ALREADY_APPLIED');
    throw err;
  }
}

export async function myApplications(studentId) {
  return ScholarshipApplication.find({ student: studentId }).populate('scholarship', 'name amount percentage').sort({ createdAt: -1 }).lean();
}

export async function listApplications({ status, skip, limit }) {
  const filter = status ? { status } : {};
  const [items, total] = await Promise.all([
    ScholarshipApplication.find(filter).populate('scholarship', 'name amount percentage').populate('student', 'name rollNumber semester program').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ScholarshipApplication.countDocuments(filter)
  ]);
  return { items, total };
}

/**
 * Decision. Approval adds an explicit, traceable negative adjustment to the student's current challan.
 * The original challan amount is never changed. A paid challan is not adjusted (refunds are outside scope);
 * the decision note records that.
 */
export async function decide({ applicationId, decision, awardedAmount, note }, ctx) {
  return withTransaction(async (session) => {
    const app = await ScholarshipApplication.findById(applicationId).populate('scholarship').session(session);
    if (!app) throw notFound('Application not found');
    if (app.status !== 'pending') throw conflict('This application has already been decided.', undefined, 'ALREADY_DECIDED');
    const challan = await Challan.findOne({ student: app.student, term: env.CURRENT_TERM }).session(session);
    let adjustment = null;
    if (decision === 'approved') {
      const base = challan?.amount ?? 0;
      const amount = awardedAmount ?? (app.scholarship.percentage != null ? Math.round((base * app.scholarship.percentage) / 100) : app.scholarship.amount);
      if (!(amount > 0)) throw badRequest('Awarded amount must be positive');
      app.awardedAmount = amount;
      if (challan && challan.status === 'generated') {
        const payable = challan.payableAmount;
        const applied = Math.min(amount, payable);
        challan.adjustments.push({ type: 'scholarship', amount: -applied, reason: `${app.scholarship.name} (application ${app._id})`, reference: app._id, createdBy: ctx.actor });
        await challan.save({ session });
        adjustment = { challan: challan.challanNumber, amount: -applied };
      }
    }
    app.status = decision;
    app.decisionNote = note ?? '';
    app.decidedBy = ctx.actor;
    app.decidedAt = new Date();
    await app.save({ session });
    await audit(ctx, { action: `scholarship.${decision}`, entityType: 'ScholarshipApplication', entityId: app._id, next: { status: decision, awardedAmount: app.awardedAmount, adjustment } }, session);
    await notify(app.student, { type: 'scholarship_decision', title: `Scholarship ${decision}`, message: decision === 'approved' ? `Your ${app.scholarship.name} application was approved (PKR ${app.awardedAmount.toLocaleString('en-PK')}).${adjustment ? ' Your challan has been adjusted.' : ''}` : `Your ${app.scholarship.name} application was not approved. ${note ?? ''}`, link: '/student/scholarships' }, session);
    return { application: app.toJSON(), adjustment };
  });
}

