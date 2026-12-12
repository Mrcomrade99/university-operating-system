import mongoose from 'mongoose';

const correctionSchema = new mongoose.Schema(
  {
    previousMarks: Number,
    newMarks: Number,
    reason: String,
    correctedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    correctedAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const resultSchema = new mongoose.Schema(
  {
    exam: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', default: null }, // null for imported history
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    courseCode: { type: String, required: true, uppercase: true },
    courseTitle: { type: String, default: '' },
    semester: { type: Number, required: true },
    creditHours: { type: Number, required: true, min: 1 },
    marks: { type: Number, required: true, min: 0 },
    totalMarks: { type: Number, required: true, min: 1 },
    percentage: { type: Number, required: true },
    grade: { type: String, required: true },
    gradePoints: { type: Number, required: true, min: 0, max: 4 },
    status: { type: String, enum: ['draft', 'submitted', 'published'], default: 'draft' },
    publishedAt: { type: Date, default: null },
    source: { type: String, enum: ['history', 'exam', 'manual'], default: 'manual' },
    enteredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    corrections: { type: [correctionSchema], default: [] }
  },
  { timestamps: true }
);

// A student has one final result per course (course codes do not repeat in the dataset).
resultSchema.index({ student: 1, courseCode: 1 }, { unique: true });
resultSchema.index({ student: 1, status: 1, semester: 1 });
resultSchema.index({ courseCode: 1, status: 1 });

export const Result = mongoose.model('Result', resultSchema);
