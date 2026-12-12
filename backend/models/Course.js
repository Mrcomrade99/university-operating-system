import mongoose from 'mongoose';

const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 20 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    creditHours: { type: Number, required: true, min: 1, max: 6 },
    semester: { type: Number, required: true, min: 1, max: 12 },
    department: { type: String, trim: true, default: 'Computing' },
    /** Programs allowed to take the course. Empty = open to every program of that semester. */
    programs: { type: [String], default: [] },
    totalSeats: { type: Number, required: true, min: 0 },
    enrolledCount: { type: Number, required: true, min: 0, default: 0 },
    waitlistCounter: { type: Number, default: 0, min: 0 },
    description: { type: String, default: '', maxlength: 2000 },
    prerequisites: { type: [String], default: [] }, // course codes
    instructors: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    term: { type: String, required: true },
    isActive: { type: Boolean, default: true },
    /** True only for the isolated load-test course; hidden from normal listings. */
    isTestFixture: { type: Boolean, default: false }
  },
  { timestamps: true }
);

courseSchema.index({ code: 1 }, { unique: true });
courseSchema.index({ term: 1, semester: 1, isActive: 1 });
courseSchema.index({ instructors: 1 });

courseSchema.virtual('remainingSeats').get(function remaining() {
  return Math.max(0, this.totalSeats - this.enrolledCount);
});
courseSchema.set('toJSON', { virtuals: true, versionKey: false });

export const Course = mongoose.model('Course', courseSchema);

/** Full catalogue (semesters 1-8) used for historical results and prerequisite lookups. */
const catalogSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, uppercase: true, trim: true },
    title: { type: String, required: true },
    creditHours: { type: Number, required: true, min: 1 },
    semester: { type: Number, required: true },
    offeredThisTerm: { type: Boolean, default: false }
  },
  { timestamps: true }
);
catalogSchema.index({ code: 1 }, { unique: true });
export const CatalogCourse = mongoose.model('CatalogCourse', catalogSchema);
