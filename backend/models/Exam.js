import mongoose from 'mongoose';

const questionSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, maxlength: 1000 },
    options: {
      type: [String],
      validate: { validator: (v) => v.length >= 2 && v.length <= 6, message: 'A question needs 2 to 6 options' }
    },
    /** Answer key. select:false keeps it out of every query unless explicitly requested with +questions.correctIndex. */
    correctIndex: { type: Number, required: true, min: 0, select: false },
    marks: { type: Number, required: true, min: 0.5, max: 100 }
  },
  { _id: true }
);

const revisionSchema = new mongoose.Schema(
  {
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    changedAt: { type: Date, default: Date.now },
    previous: { type: Object },
    next: { type: Object },
    reason: { type: String, default: '' }
  },
  { _id: true }
);

const examSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    term: { type: String, required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    /** final/midterm = scheduled paper exam on the date sheet; quiz/mcq = online MCQ exam. */
    type: { type: String, enum: ['final', 'midterm', 'quiz', 'mcq'], required: true },
    mode: { type: String, enum: ['scheduled', 'online'], required: true },
    // Scheduled exam fields (date sheet). Dates are stored as 'YYYY-MM-DD' + 'HH:mm' in PKT and as an absolute startsAt.
    date: { type: String, default: null },
    startTime: { type: String, default: null },
    startsAt: { type: Date, default: null },
    durationMinutes: { type: Number, required: true, min: 5, max: 600 },
    room: { type: String, default: null, uppercase: true, trim: true },
    totalMarks: { type: Number, required: true, min: 1 },
    // Online exam fields
    questions: { type: [questionSchema], default: [] },
    opensAt: { type: Date, default: null },
    closesAt: { type: Date, default: null },
    isDateSheetPublished: { type: Boolean, default: false },
    isResultPublished: { type: Boolean, default: false },
    resultStatus: { type: String, enum: ['draft', 'submitted', 'published'], default: 'draft' },
    version: { type: Number, default: 1 },
    revisions: { type: [revisionSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    demoNote: { type: String, default: '' }
  },
  { timestamps: true }
);

examSchema.index({ course: 1, type: 1, term: 1 });
examSchema.index({ room: 1, startsAt: 1 });
examSchema.index({ mode: 1, opensAt: 1, closesAt: 1 });
examSchema.index({ isDateSheetPublished: 1 });

examSchema.set('toJSON', {
  versionKey: false,
  transform(_d, ret) {
    // Defence in depth: never serialise answer keys, even if a query selected them by mistake.
    if (Array.isArray(ret.questions)) ret.questions = ret.questions.map(({ correctIndex, ...q }) => q);
    return ret;
  }
});

export const Exam = mongoose.model('Exam', examSchema);

const attemptSchema = new mongoose.Schema(
  {
    exam: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    answers: { type: Map, of: Number, default: {} }, // questionId -> selected option index
    startedAt: { type: Date, required: true },
    deadline: { type: Date, required: true },
    submittedAt: { type: Date, default: null },
    score: { type: Number, default: null },
    totalMarks: { type: Number, required: true },
    status: { type: String, enum: ['in_progress', 'submitted', 'auto_submitted'], default: 'in_progress' },
    lastSavedAt: { type: Date, default: null }
  },
  { timestamps: true }
);
attemptSchema.index({ exam: 1, student: 1 }, { unique: true }); // one attempt per student
attemptSchema.index({ status: 1, deadline: 1 }); // auto-submit sweeper
export const ExamAttempt = mongoose.model('ExamAttempt', attemptSchema);
