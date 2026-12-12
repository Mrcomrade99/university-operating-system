import mongoose from 'mongoose';

const windowSchema = new mongoose.Schema(
  {
    term: { type: String, required: true },
    semester: { type: Number, required: true },
    opensAt: { type: Date, required: true },
    closesAt: { type: Date, required: true },
    /** Admin master switch. Registration needs isOpen AND clock within [opensAt, closesAt]. */
    isOpen: { type: Boolean, default: false },
    maxCreditHours: { type: Number, default: 18, min: 1, max: 30 },
    mode: { type: String, enum: ['immediate', 'lottery'], default: 'immediate' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);
windowSchema.index({ term: 1, semester: 1 }, { unique: true });
export const RegistrationWindow = mongoose.model('RegistrationWindow', windowSchema);

const slotSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    term: { type: String, required: true },
    semester: { type: Number, required: true },
    slotStart: { type: Date, required: true },
    slotEnd: { type: Date, required: true }
  },
  { timestamps: true }
);
slotSchema.index({ student: 1, term: 1 }, { unique: true });
slotSchema.index({ semester: 1, slotStart: 1 });
export const RegistrationSlot = mongoose.model('RegistrationSlot', slotSchema);
