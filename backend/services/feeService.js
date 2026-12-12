import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { env } from '../config/env.js';
import { Challan, User } from '../models/index.js';
import { conflict, forbidden, notFound } from '../utils/errors.js';
import { escapeRegex } from '../utils/respond.js';
import { audit, notify, withTransaction } from './core.js';
import { decideVerification, generateVerificationCode, VERIFY, VERIFY_MESSAGES } from './challanVerification.js';

const verifyUrl = (c, code) =>
  `${env.PUBLIC_APP_URL}/verify-challan?challan=${encodeURIComponent(c.challanNumber)}${code ? `&code=${encodeURIComponent(code)}` : ''}`;

/** Shape returned to the challan owner (includes their own verification code once paid). */
function ownerView(c) {
  const o = c.toJSON ? c.toJSON() : c;
  return {
    id: String(o._id),
    challanNumber: o.challanNumber,
    term: o.term,
    semester: o.semester,
    amount: o.amount,
    adjustments: o.adjustments ?? [],
    payableAmount: o.payableAmount ?? Math.max(0, o.amount + (o.adjustments ?? []).reduce((s, a) => s + a.amount, 0)),
    dueDate: o.dueDate,
    status: o.status,
    paidAt: o.paidAt,
    paidAmount: o.paidAmount,
    paymentReference: o.paymentReference,
    verificationCode: o.status === 'paid' ? o.verificationCode : null,
    verificationUrl: o.status === 'paid' ? verifyUrl(o, o.verificationCode) : null,
    rejectionReason: o.rejectionReason,
    isOverdue: o.status === 'generated' && new Date(o.dueDate) < new Date()
  };
}

export async function myChallans(studentId) {
  const list = await Challan.find({ student: studentId }).select('+verificationCode').sort({ dueDate: -1 });
  return list.map(ownerView);
}

export async function currentChallan(studentId, term = env.CURRENT_TERM) {
  const c = await Challan.findOne({ student: studentId, term }).select('+verificationCode');
  return c ? ownerView(c) : null;
}

/** Fee is considered cleared only when the current-term challan is paid AND the student is not flagged defaulter. */
export async function feeStatus(studentId, term = env.CURRENT_TERM) {
  const [c, u] = await Promise.all([Challan.findOne({ student: studentId, term }).lean(), User.findById(studentId).lean()]);
  return {
    challanStatus: c?.status ?? 'missing',
    feeDefaulter: Boolean(u?.feeDefaulter),
    cleared: c?.status === 'paid' && !u?.feeDefaulter
  };
}

/**
 * Simulated payment.
 * - Ownership enforced in the filter (student: me).
 * - Atomic state transition generated → paid in one conditional update: a second click / refresh / replay
 *   matches nothing, so a payment can never be recorded twice.
 * - Server generates the unpredictable verification code.
 * - Idempotent: repeating the request returns the same receipt with alreadyPaid=true.
 */
export async function payChallan({ challanId, studentId, idempotencyKey }, ctx) {
  const existing = await Challan.findById(challanId).select('+verificationCode +idempotencyKey');
  if (!existing) throw notFound('Challan not found');
  if (String(existing.student) !== String(studentId)) {
    await audit(ctx, { action: 'fee.payment_forbidden', entityType: 'Challan', entityId: challanId, outcome: 'failure' });
    throw forbidden('You can only pay your own challan');
  }
  if (existing.status === 'paid') return { challan: ownerView(existing), alreadyPaid: true };
  if (existing.status === 'rejected') throw conflict('This challan was rejected and cannot be paid. Contact the accounts office.', undefined, 'CHALLAN_REJECTED');

  const result = await withTransaction(async (session) => {
    const paidAt = new Date();
    const updated = await Challan.findOneAndUpdate(
      { _id: challanId, student: studentId, status: 'generated' },
      [
        {
          $set: {
            status: 'paid',
            paidAt,
            verificationCode: generateVerificationCode(),
            paymentReference: `SIM-${paidAt.getTime().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
            idempotencyKey: idempotencyKey ?? null,
            paidAmount: { $max: [0, { $add: ['$amount', { $sum: '$adjustments.amount' }] }] }
          }
        }
      ],
      { new: true, session, projection: { verificationCode: 1, idempotencyKey: 1, challanNumber: 1, student: 1, term: 1, semester: 1, amount: 1, adjustments: 1, dueDate: 1, status: 1, paidAt: 1, paidAmount: 1, paymentReference: 1, rejectionReason: 1 } }
    );
    if (!updated) return null; // lost the race to a concurrent request
    await audit(ctx, { action: 'fee.payment', entityType: 'Challan', entityId: updated._id, previous: { status: 'generated' }, next: { status: 'paid', paymentReference: updated.paymentReference, amount: updated.paidAmount } }, session);
    await notify(studentId, { type: 'payment_confirmed', title: 'Payment confirmed', message: `Challan ${updated.challanNumber} has been paid. Your receipt is ready.`, link: '/student/fees', dedupeKey: `paid:${updated._id}` }, session);
    return updated;
  });

  if (!result) {
    const now = await Challan.findById(challanId).select('+verificationCode');
    if (now?.status === 'paid') return { challan: ownerView(now), alreadyPaid: true };
    throw conflict('Challan could not be paid in its current state', undefined, 'CHALLAN_STATE');
  }
  return { challan: ownerView(result), alreadyPaid: false };
}

/** Public verification — returns only what is needed to judge authenticity. */
export async function verifyChallan({ challanNumber, verificationCode }, ctx) {
  const number = String(challanNumber || '').trim().toUpperCase();
  const challan = /^[A-Z0-9-]{3,40}$/.test(number)
    ? await Challan.findOne({ challanNumber: number }).select('+verificationCode challanNumber status term paidAt amount paidAmount').lean()
    : null;
  const result = decideVerification(challan, verificationCode);
  await audit({ ...ctx, actor: null }, { action: 'fee.verify', entityType: 'Challan', entityId: number, outcome: result === VERIFY.GENUINE_PAID ? 'success' : 'failure', meta: { result } });
  return {
    result,
    message: VERIFY_MESSAGES[result],
    challanNumber: number,
    ...(result === VERIFY.GENUINE_PAID ? { term: challan.term, paidOn: challan.paidAt, amountPaid: challan.paidAmount ?? challan.amount } : {}),
    ...(result === VERIFY.UNPAID || result === VERIFY.REJECTED ? { term: challan.term } : {})
  };
}

export async function receiptQr(challan) {
  return QRCode.toDataURL(verifyUrl(challan, challan.verificationCode), { margin: 1, width: 220 });
}

/** Streams a PDF receipt for a PAID challan owned by the student (admins may download any). */
export async function receiptPdf({ challanId, user }) {
  const c = await Challan.findById(challanId).select('+verificationCode').populate('student', 'name rollNumber department program semester');
  if (!c) throw notFound('Challan not found');
  if (user.role === 'student' && String(c.student._id) !== user.id) throw forbidden();
  if (c.status !== 'paid') throw conflict('A receipt is only available for paid challans', undefined, 'NOT_PAID');

  const qrPng = await QRCode.toBuffer(verifyUrl(c, c.verificationCode), { margin: 1, width: 300 });
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Receipt ${c.challanNumber}` } });
  const navy = '#1e3a5f';
  doc.rect(0, 0, doc.page.width, 90).fill(navy);
  doc.fillColor('#ffffff').fontSize(22).text('UniversityOS', 50, 28).fontSize(11).text('Official Fee Payment Receipt', 50, 56);
  doc.fillColor('#111111').moveDown(3);
  const row = (label, value, y) => {
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#555555').text(label, 50, y);
    doc.font('Helvetica').fontSize(11).fillColor('#111111').text(String(value ?? '-'), 200, y);
  };
  let y = 120;
  const payable = c.payableAmount;
  const fields = [
    ['Challan number', c.challanNumber],
    ['Student', c.student.name],
    ['Roll number', c.student.rollNumber],
    ['Program', `${c.student.program || '-'} · Semester ${c.student.semester ?? '-'}`],
    ['Term', c.term],
    ['Billed amount', `PKR ${c.amount.toLocaleString('en-PK')}`],
    ...c.adjustments.map((a) => [`Adjustment (${a.type})`, `PKR ${a.amount.toLocaleString('en-PK')} — ${a.reason}`]),
    ['Amount paid', `PKR ${(c.paidAmount ?? payable).toLocaleString('en-PK')}`],
    ['Paid on', c.paidAt?.toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })],
    ['Payment reference', c.paymentReference ?? 'Recorded before system migration'],
    ['Verification code', c.verificationCode]
  ];
  for (const [l, v] of fields) {
    row(l, v, y);
    y += 24;
  }
  doc.image(qrPng, 400, 120, { width: 140 });
  doc.fontSize(8).fillColor('#555555').text('Scan to verify authenticity', 400, 265, { width: 140, align: 'center' });
  doc.moveTo(50, y + 10).lineTo(545, y + 10).strokeColor('#dddddd').stroke();
  doc.fontSize(9).fillColor('#555555').text(
    `Verify this receipt at ${env.PUBLIC_APP_URL}/verify-challan using the challan number and verification code. ` +
      'This is a simulated payment generated for the CITE 2026 competition. No real money was transferred.',
    50,
    y + 20,
    { width: 495 }
  );
  doc.end();
  return { doc, filename: `receipt-${c.challanNumber}.pdf` };
}

/* ---------------- Admin ---------------- */

export async function adminListChallans({ status, q, term, skip, limit }) {
  const filter = {};
  if (status) filter.status = status;
  if (term) filter.term = term;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    const students = await User.find({ role: 'student', $or: [{ rollNumber: rx }, { name: rx }] }).select('_id').limit(200).lean();
    filter.$or = [{ challanNumber: rx }, { student: { $in: students.map((s) => s._id) } }];
  }
  const [items, total] = await Promise.all([
    Challan.find(filter).populate('student', 'name rollNumber semester program').sort({ challanNumber: 1 }).skip(skip).limit(limit).lean({ virtuals: true }),
    Challan.countDocuments(filter)
  ]);
  return { items: items.map((c) => ({ ...c, payableAmount: Math.max(0, c.amount + (c.adjustments ?? []).reduce((s, a) => s + a.amount, 0)) })), total };
}

export async function rejectChallan({ challanId, reason }, ctx) {
  return withTransaction(async (session) => {
    const before = await Challan.findById(challanId).session(session);
    if (!before) throw notFound('Challan not found');
    if (before.status === 'paid') throw conflict('A paid challan cannot be rejected', undefined, 'ALREADY_PAID');
    if (before.status === 'rejected') return before.toJSON();
    const c = await Challan.findOneAndUpdate(
      { _id: challanId, status: 'generated' },
      { $set: { status: 'rejected', rejectedAt: new Date(), rejectionReason: reason } },
      { new: true, session }
    );
    if (!c) throw conflict('Challan state changed, refresh and try again', undefined, 'CHALLAN_STATE');
    await audit(ctx, { action: 'fee.challan_rejected', entityType: 'Challan', entityId: c._id, previous: { status: before.status }, next: { status: 'rejected', reason } }, session);
    await notify(c.student, { type: 'challan_rejected', title: 'Challan rejected', message: `Challan ${c.challanNumber} was rejected: ${reason}`, link: '/student/fees' }, session);
    return c.toJSON();
  });
}

export async function feeSummary(term = env.CURRENT_TERM) {
  const rows = await Challan.aggregate([
    { $match: { term } },
    { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' }, collected: { $sum: { $ifNull: ['$paidAmount', { $cond: [{ $eq: ['$status', 'paid'] }, '$amount', 0] }] } } } }
  ]);
  const out = { paid: 0, generated: 0, rejected: 0, billed: 0, collected: 0 };
  for (const r of rows) {
    out[r._id] = r.count;
    out.billed += r.amount;
    out.collected += r.collected;
  }
  return out;
}
