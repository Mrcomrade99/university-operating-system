import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

/* ---------------- Notification ---------------- */
const notificationSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    type: { type: String, required: true },
    title: { type: String, required: true, maxlength: 200 },
    message: { type: String, required: true, maxlength: 1000 },
    link: { type: String, default: null },
    readAt: { type: Date, default: null },
    dedupeKey: { type: String, default: null } // prevents duplicate reminders
  },
  { timestamps: true }
);
notificationSchema.index({ user: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ user: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
export const Notification = mongoose.model('Notification', notificationSchema);

/* ---------------- AuditLog (append-only) ---------------- */
const auditSchema = new mongoose.Schema(
  {
    actor: { type: ObjectId, ref: 'User', default: null },
    actorLabel: { type: String, default: null }, // roll number / identifier used, e.g. for failed logins
    actorRole: { type: String, default: null },
    action: { type: String, required: true },
    entityType: { type: String, default: null },
    entityId: { type: String, default: null },
    previous: { type: Object, default: null },
    next: { type: Object, default: null },
    meta: { type: Object, default: null },
    outcome: { type: String, enum: ['success', 'failure'], default: 'success' },
    ip: { type: String, default: null },
    requestId: { type: String, default: null }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
auditSchema.index({ createdAt: -1 });
auditSchema.index({ action: 1, createdAt: -1 });
auditSchema.index({ actor: 1, createdAt: -1 });
auditSchema.index({ actorLabel: 1, action: 1, createdAt: -1 });
const blockMutation = function block(next) {
  next(new Error('Audit records are append-only'));
};
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  auditSchema.pre(op, blockMutation);
}
export const AuditLog = mongoose.model('AuditLog', auditSchema);

/* ---------------- Setting (key/value) ---------------- */
const settingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    value: { type: mongoose.Schema.Types.Mixed },
    updatedBy: { type: ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);
settingSchema.index({ key: 1 }, { unique: true });
export const Setting = mongoose.model('Setting', settingSchema);

/* ---------------- RefreshToken ---------------- */
const refreshSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true },
    family: { type: String, required: true }, // rotation family: reuse of an old token revokes the family
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    replacedBy: { type: String, default: null },
    userAgent: { type: String, default: null },
    ip: { type: String, default: null }
  },
  { timestamps: true }
);
refreshSchema.index({ tokenHash: 1 }, { unique: true });
refreshSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const RefreshToken = mongoose.model('RefreshToken', refreshSchema);

/* ---------------- Idempotency record ---------------- */
const idemSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    user: { type: ObjectId, ref: 'User', required: true },
    route: { type: String, required: true },
    statusCode: Number,
    body: Object,
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 }
  },
  { versionKey: false }
);
idemSchema.index({ user: 1, route: 1, key: 1 }, { unique: true });
export const IdempotencyRecord = mongoose.model('IdempotencyRecord', idemSchema);

/* ---------------- Scholarships ---------------- */
const scholarshipSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    amount: { type: Number, required: true, min: 0 }, // fixed PKR amount
    percentage: { type: Number, min: 0, max: 100, default: null }, // or percentage of fee
    minCgpa: { type: Number, min: 0, max: 4, default: null },
    deadline: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
    term: { type: String, required: true }
  },
  { timestamps: true }
);
export const Scholarship = mongoose.model('Scholarship', scholarshipSchema);

const applicationSchema = new mongoose.Schema(
  {
    scholarship: { type: ObjectId, ref: 'Scholarship', required: true },
    student: { type: ObjectId, ref: 'User', required: true },
    statement: { type: String, required: true, maxlength: 3000 },
    monthlyFamilyIncome: { type: Number, min: 0, default: null },
    dependents: { type: Number, min: 0, default: null },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    awardedAmount: { type: Number, default: null },
    decisionNote: { type: String, default: '' },
    decidedBy: { type: ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null }
  },
  { timestamps: true }
);
applicationSchema.index({ scholarship: 1, student: 1 }, { unique: true });
applicationSchema.index({ status: 1, createdAt: -1 });
export const ScholarshipApplication = mongoose.model('ScholarshipApplication', applicationSchema);

/* ---------------- Course sections (timetable for planner) ---------------- */
const sectionSchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: 'Course', required: true },
    name: { type: String, required: true }, // e.g. "A"
    meetings: [
      {
        day: { type: String, enum: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], required: true },
        start: { type: String, required: true }, // HH:mm
        end: { type: String, required: true },
        room: { type: String, default: '' }
      }
    ],
    isDemoData: { type: Boolean, default: false }
  },
  { timestamps: true }
);
sectionSchema.index({ course: 1, name: 1 }, { unique: true });
export const CourseSection = mongoose.model('CourseSection', sectionSchema);

/* ---------------- Fair-registration lottery ---------------- */
const preferenceSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    course: { type: ObjectId, ref: 'Course', required: true },
    term: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
  },
  { versionKey: false }
);
preferenceSchema.index({ student: 1, course: 1, term: 1 }, { unique: true });
export const LotteryPreference = mongoose.model('LotteryPreference', preferenceSchema);

const lotteryRunSchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: 'Course', required: true },
    term: { type: String, required: true },
    /** Seed is committed (hash published) before the draw and revealed after, so outcomes are reproducible and cannot be quietly re-rolled. */
    seedCommitment: { type: String, required: true },
    seed: { type: String, default: null },
    seatsAvailable: Number,
    entrants: [{ type: String }], // roll numbers, sorted, eligible only
    order: [{ type: String }], // shuffled roll numbers
    winners: [{ type: String }],
    waitlisted: [{ type: String }],
    status: { type: String, enum: ['committed', 'drawn'], default: 'committed' },
    runBy: { type: ObjectId, ref: 'User' },
    drawnAt: { type: Date, default: null }
  },
  { timestamps: true }
);
lotteryRunSchema.index({ course: 1, term: 1 }, { unique: true });
export const LotteryRun = mongoose.model('LotteryRun', lotteryRunSchema);
