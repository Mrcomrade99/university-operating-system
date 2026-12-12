import mongoose from 'mongoose';

export const CHALLAN_STATUS = Object.freeze(['generated', 'paid', 'rejected']);

const adjustmentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['scholarship', 'waiver', 'fine'], required: true },
    amount: { type: Number, required: true }, // negative reduces payable amount
    reason: { type: String, required: true },
    reference: { type: mongoose.Schema.Types.ObjectId, refPath: 'adjustments.referenceModel' },
    referenceModel: { type: String, enum: ['ScholarshipApplication'], default: 'ScholarshipApplication' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const challanSchema = new mongoose.Schema(
  {
    challanNumber: { type: String, required: true, trim: true, uppercase: true, immutable: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    term: { type: String, required: true },
    semester: { type: Number, default: null },
    /** Original billed amount — never modified. Adjustments are stored separately. */
    amount: { type: Number, required: true, min: 0, immutable: true },
    adjustments: { type: [adjustmentSchema], default: [] },
    dueDate: { type: Date, required: true },
    status: { type: String, enum: CHALLAN_STATUS, default: 'generated', index: true },
    paidAt: { type: Date, default: null },
    paidAmount: { type: Number, default: null },
    verificationCode: { type: String, default: null, select: false },
    paymentReference: { type: String, default: null },
    idempotencyKey: { type: String, default: null, select: false },
    rejectedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: null }
  },
  { timestamps: true }
);

challanSchema.index({ challanNumber: 1 }, { unique: true });
challanSchema.index({ student: 1, term: 1 });
challanSchema.index({ status: 1, term: 1 });

challanSchema.virtual('payableAmount').get(function payable() {
  const adj = (this.adjustments || []).reduce((s, a) => s + a.amount, 0);
  return Math.max(0, this.amount + adj);
});
challanSchema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform(_d, ret) {
    delete ret.idempotencyKey;
    return ret;
  }
});

export const Challan = mongoose.model('Challan', challanSchema);
