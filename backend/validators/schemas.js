import { z } from 'zod';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const courseCode = z.string().trim().toUpperCase().regex(/^[A-Z]{2,10}-?\d{2,4}$/, 'Invalid course code');
const isoDate = z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?Z?$/));
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const idParam = z.object({ id: objectId });
export const pagingQuery = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }).passthrough();

export const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Enter your roll number or email').max(160),
  password: z.string().min(1, 'Enter your password').max(128)
});

export const verifyChallanSchema = z.object({
  challanNumber: z.string().trim().min(3).max(40),
  verificationCode: z.string().trim().max(20).optional().default('')
});

export const rejectChallanSchema = z.object({ reason: z.string().trim().min(5, 'Give a reason (min 5 characters)').max(300) });

export const registerSchema = z.object({ courseCode, joinWaitlist: z.boolean().optional().default(false) });

export const courseCreateSchema = z.object({
  code: courseCode,
  title: z.string().trim().min(3).max(160),
  creditHours: z.number().int().min(1).max(6),
  semester: z.number().int().min(1).max(12),
  department: z.string().trim().max(80).optional(),
  totalSeats: z.number().int().min(0).max(1000),
  description: z.string().max(2000).optional(),
  prerequisites: z.array(courseCode).max(10).optional(),
  programs: z.array(z.string().trim().max(10)).max(10).optional(),
  isActive: z.boolean().optional()
});
export const courseUpdateSchema = courseCreateSchema.partial().omit({ code: true });

export const windowUpdateSchema = z
  .object({
    opensAt: isoDate.optional(),
    closesAt: isoDate.optional(),
    isOpen: z.boolean().optional(),
    maxCreditHours: z.number().int().min(1).max(30).optional(),
    mode: z.enum(['immediate', 'lottery']).optional()
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const slotUpdateSchema = z.object({ slotStart: isoDate, slotEnd: isoDate });
export const clockSchema = z.object({ clock: isoDate.nullable() });
export const settingsSchema = z.object({ maxCreditHours: z.number().int().min(1).max(30).optional(), allowDropAfterWindow: z.boolean().optional() });

export const defaulterSchema = z.object({ feeDefaulter: z.boolean(), reason: z.string().trim().min(5).max(300) });
export const activeSchema = z.object({ isActive: z.boolean(), reason: z.string().trim().min(5).max(300) });
export const instructorSchema = z.object({ teacherId: objectId, assign: z.boolean() });

export const scheduledExamSchema = z.object({
  courseId: objectId,
  title: z.string().trim().max(200).optional(),
  type: z.enum(['final', 'midterm']),
  date: ymd,
  startTime: hhmm,
  durationMinutes: z.number().int().min(15).max(480),
  room: z.string().trim().toUpperCase().min(1).max(20),
  totalMarks: z.number().int().min(1).max(1000)
});
export const scheduledExamUpdateSchema = scheduledExamSchema.omit({ courseId: true, type: true }).partial().extend({ reason: z.string().trim().max(300).optional() });

export const onlineExamSchema = z.object({
  courseId: objectId,
  title: z.string().trim().min(3).max(200),
  type: z.enum(['quiz', 'mcq']).optional(),
  durationMinutes: z.number().int().min(5).max(300),
  opensAt: isoDate,
  closesAt: isoDate,
  questions: z
    .array(
      z.object({
        text: z.string().trim().min(3).max(1000),
        options: z.array(z.string().trim().min(1).max(300)).min(2).max(6),
        correctIndex: z.number().int().min(0),
        marks: z.number().min(0.5).max(100)
      })
    )
    .min(10, 'An online exam needs at least 10 questions')
    .max(200)
});

export const answerSchema = z.object({ questionId: objectId, optionIndex: z.number().int().min(0).max(5) });

export const marksSchema = z.object({
  entries: z.array(z.object({ rollNumber: z.string().trim().min(3).max(40), marks: z.number().min(0) })).min(1).max(500)
});
export const correctionSchema = z.object({ marks: z.number().min(0), reason: z.string().trim().min(5).max(300) });
export const targetSchema = z.object({ target: z.coerce.number().min(0.01).max(4), futureCredits: z.coerce.number().int().min(1).max(200) });

export const scholarshipSchema = z.object({
  name: z.string().trim().min(3).max(120),
  description: z.string().max(2000).optional(),
  amount: z.number().min(0).max(10_000_000),
  percentage: z.number().min(0).max(100).nullable().optional(),
  minCgpa: z.number().min(0).max(4).nullable().optional(),
  deadline: isoDate.nullable().optional(),
  isActive: z.boolean().optional()
});
export const applySchema = z.object({
  statement: z.string().trim().min(30, 'Describe your situation in at least 30 characters').max(3000),
  monthlyFamilyIncome: z.number().min(0).max(100_000_000).optional(),
  dependents: z.number().int().min(0).max(30).optional()
});
export const decisionSchema = z.object({ decision: z.enum(['approved', 'rejected']), awardedAmount: z.number().positive().optional(), note: z.string().trim().max(500).optional() });

export const planSchema = z.object({ selections: z.array(z.object({ courseId: objectId, sectionId: objectId.optional().nullable() })).min(1).max(12) });
export const preferenceSchema = z.object({ courseCode });
export const assistantSchema = z.object({ message: z.string().trim().min(1).max(500) });
