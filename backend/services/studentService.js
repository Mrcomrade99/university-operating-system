import { env } from '../config/env.js';
import { Course, CourseSection, Notification, RegistrationSlot, User } from '../models/index.js';
import { badRequest } from '../utils/errors.js';
import { overlaps, toMinutes } from '../utils/time.js';
import { registrationNow } from './core.js';
import { studentUpcomingExams } from './examService.js';
import { currentChallan } from './feeService.js';
import { evaluateEligibility, myRegistrations, studentGate } from './registrationService.js';
import { academicRecord } from './resultService.js';

/** Aggregated dashboard — all real data, nothing hard-coded. */
export async function studentDashboard(studentId) {
  const student = await User.findById(studentId).lean();
  const [challan, regs, record, exams, notifications, unread, slot, clock] = await Promise.all([
    currentChallan(studentId),
    myRegistrations(studentId),
    academicRecord(studentId),
    studentUpcomingExams(studentId, 5),
    Notification.find({ user: studentId }).sort({ createdAt: -1 }).limit(5).lean(),
    Notification.countDocuments({ user: studentId, readAt: null }),
    RegistrationSlot.findOne({ student: studentId, term: env.CURRENT_TERM }).lean(),
    registrationNow()
  ]);
  const gate = await studentGate({ student, term: env.CURRENT_TERM, now: clock.now });
  return {
    profile: { name: student.name, rollNumber: student.rollNumber, department: student.department, program: student.program, semester: student.semester, email: student.email },
    academic: { cgpa: record.cgpa, currentSemesterGpa: record.currentSemesterGpa, completedCredits: record.totalCredits, history: record.history },
    fee: challan ? { status: challan.status, challanNumber: challan.challanNumber, payableAmount: challan.payableAmount, dueDate: challan.dueDate, feeDefaulter: student.feeDefaulter } : { status: 'missing', feeDefaulter: student.feeDefaulter },
    registration: {
      canRegister: gate.reasons.length === 0,
      blockers: gate.reasons,
      registeredCourses: regs.registered.map((r) => ({ code: r.course.code, title: r.course.title, creditHours: r.creditHours })),
      waitlisted: regs.waitlisted.map((r) => ({ code: r.course.code, title: r.course.title, queuePosition: r.queuePosition })),
      registeredCredits: regs.totalCredits,
      maxCredits: gate.maxCredits,
      remainingCredits: Math.max(0, gate.maxCredits - regs.totalCredits),
      window: gate.window ? { opensAt: gate.window.opensAt, closesAt: gate.window.closesAt, isOpen: gate.window.isOpen, mode: gate.window.mode } : null
    },
    slot: slot ? { start: slot.slotStart, end: slot.slotEnd, active: clock.now >= slot.slotStart } : null,
    clock: { now: clock.now, simulated: clock.simulated },
    upcomingExams: exams,
    notifications,
    unreadNotifications: unread
  };
}

/* ---------------- Smart course planner (selection only, never registers) ---------------- */

export async function plannerOptions(studentId) {
  const student = await User.findById(studentId).lean();
  const courses = await Course.find({ term: env.CURRENT_TERM, isActive: true, isTestFixture: { $ne: true }, semester: student.semester }).sort({ code: 1 }).lean();
  const sections = await CourseSection.find({ course: { $in: courses.map((c) => c._id) } }).lean();
  return {
    maxCredits: (await studentGate({ student, term: env.CURRENT_TERM })).maxCredits,
    registeredCredits: student.registeredCredits,
    courses: courses.map((c) => ({
      id: String(c._id),
      code: c.code,
      title: c.title,
      creditHours: c.creditHours,
      prerequisites: c.prerequisites,
      remainingSeats: Math.max(0, c.totalSeats - c.enrolledCount),
      sections: sections.filter((s) => String(s.course) === String(c._id)).map((s) => ({ id: String(s._id), name: s.name, meetings: s.meetings, isDemoData: s.isDemoData }))
    })),
    timetableConfigured: sections.length > 0
  };
}

/**
 * Checks a proposed selection: credit limit, prerequisites/eligibility per course, and timetable clashes
 * between chosen sections. Suggests alternative sections that remove a clash.
 */
export async function checkPlan(studentId, selections) {
  if (!Array.isArray(selections) || selections.length === 0) throw badRequest('Select at least one course');
  const student = await User.findById(studentId).lean();
  const courses = await Course.find({ _id: { $in: selections.map((s) => s.courseId) } }).lean();
  const sections = await CourseSection.find({ course: { $in: courses.map((c) => c._id) } }).lean();
  const chosen = selections.map((s) => ({ course: courses.find((c) => String(c._id) === s.courseId), section: sections.find((x) => String(x._id) === s.sectionId) ?? null })).filter((x) => x.course);

  const totalCredits = chosen.reduce((s, x) => s + x.course.creditHours, 0);
  const perCourse = [];
  for (const x of chosen) {
    const elig = await evaluateEligibility({ student: { ...student, registeredCredits: 0 }, course: x.course, skipWindow: true });
    perCourse.push({ code: x.course.code, issues: elig.reasons.filter((r) => r.code !== 'CREDIT_LIMIT') });
  }
  const gate = await studentGate({ student, term: env.CURRENT_TERM, skipWindow: true });

  const conflicts = [];
  const slots = (x) => (x.section?.meetings ?? []).map((m) => ({ ...m, s: toMinutes(m.start), e: toMinutes(m.end) }));
  const clashBetween = (a, b) => {
    for (const m of a) for (const n of b) if (m.day === n.day && overlaps(m.s, m.e, n.s, n.e)) return { day: m.day, a: `${m.start}-${m.end}`, b: `${n.start}-${n.end}` };
    return null;
  };
  for (let i = 0; i < chosen.length; i += 1)
    for (let j = i + 1; j < chosen.length; j += 1) {
      const hit = clashBetween(slots(chosen[i]), slots(chosen[j]));
      if (hit) {
        const others = chosen.filter((_, k) => k !== j);
        const alternatives = sections
          .filter((s) => String(s.course) === String(chosen[j].course._id) && String(s._id) !== String(chosen[j].section?._id))
          .filter((alt) => others.every((o) => !clashBetween(slots(o), slots({ section: alt }))))
          .map((s) => ({ id: String(s._id), name: s.name }));
        conflicts.push({ courses: [chosen[i].course.code, chosen[j].course.code], ...hit, alternatives });
      }
    }

  return {
    totalCredits,
    maxCredits: gate.maxCredits,
    withinCreditLimit: totalCredits <= gate.maxCredits,
    perCourse,
    conflicts,
    ready: totalCredits <= gate.maxCredits && conflicts.length === 0 && perCourse.every((p) => p.issues.length === 0),
    note: 'This is a plan only. Nothing is registered until you register from the Course Registration page.'
  };
}
