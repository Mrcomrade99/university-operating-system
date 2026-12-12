import mongoose from 'mongoose';

export const ROLES = Object.freeze(['student', 'teacher', 'admin']);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    rollNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true, index: true },
    semester: { type: Number, min: 1, max: 12, default: null },
    department: { type: String, trim: true, default: '' },
    program: { type: String, trim: true, default: '' },
    feeDefaulter: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    /** Denormalised registered credit hours for the current term. Changed only inside registration transactions,
     *  with a conditional update, so two parallel requests cannot push a student past the credit limit. */
    registeredCredits: { type: Number, default: 0, min: 0 },
    lastLoginAt: { type: Date, default: null }
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      }
    }
  }
);

userSchema.index({ rollNumber: 1 }, { unique: true });
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ role: 1, semester: 1, department: 1 });
userSchema.index({ name: 'text', rollNumber: 'text', email: 'text' });

export const User = mongoose.model('User', userSchema);
