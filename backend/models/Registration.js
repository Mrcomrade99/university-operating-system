import mongoose from 'mongoose';

export const REG_STATUS = Object.freeze(['registered', 'waitlisted', 'dropped']);

const registrationSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    term: { type: String, required: true },
    status: { type: String, enum: REG_STATUS, required: true },
    queuePosition: { type: Number, default: null }, // only for waitlisted
    creditHours: { type: Number, required: true },
    source: { type: String, enum: ['dataset', 'direct', 'lottery', 'promotion', 'admin'], default: 'direct' },
    promotedAt: { type: Date, default: null },
    droppedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

// One ACTIVE (registered or waitlisted) row per student+course. Dropped rows are kept as history.
registrationSchema.index(
  { student: 1, course: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['registered', 'waitlisted'] } }, name: 'uniq_active_registration' }
);
registrationSchema.index({ course: 1, status: 1, queuePosition: 1 });
registrationSchema.index({ student: 1, term: 1, status: 1 });
registrationSchema.index({ createdAt: -1 });

export const Registration = mongoose.model('Registration', registrationSchema);
