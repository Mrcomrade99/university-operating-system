import { env } from '../config/env.js';
import { Course, User } from '../models/index.js';
import { registrationNow } from './core.js';
import { studentUpcomingExams } from './examService.js';
import { currentChallan } from './feeService.js';
import { availableCoursesFor, evaluateEligibility, myRegistrations } from './registrationService.js';
import { academicRecord, targetCgpa } from './resultService.js';

/**
 * Rule-based academic assistant.
 * Every answer comes from the same backend services the rest of the app uses, scoped to the
 * authenticated user. It never accepts a student ID from the message and never invents data.
 *
 * Extensibility: `intents` is an ordered list of { name, match, handle }. A local LLM can later be added as an
 * intent classifier that returns one of these names; the handlers (and their authorization) stay the same.
 */
const fmt = (d) => new Date(d).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });
const COURSE_RX = /\b([A-Z]{2,4}\s?-?\d{3})\b/i;

const intents = [
  {
    name: 'why_cannot_register',
    match: (t) => /(why|can'?t|cannot|unable|not able).*(register|enrol)|eligib/i.test(t),
    async handle(user, text) {
      const student = await User.findById(user.id).lean();
      const codeMatch = text.match(COURSE_RX);
      if (!codeMatch) {
        const data = await availableCoursesFor(user.id);
        if (data.general.eligible) return { answer: 'Your registration gate is clear (window, slot and fee). Name a course code, for example "Why can\'t I register for CSC363?", and I will check the course-specific rules.' };
        return { answer: `You currently cannot register because:\n${data.general.reasons.map((r) => `• ${r.message}`).join('\n')}` };
      }
      const code = codeMatch[1].replace(/[\s-]/g, '').toUpperCase();
      const course = await Course.findOne({ code, term: env.CURRENT_TERM }).lean();
      if (!course) return { answer: `${code} is not offered this term.` };
      const elig = await evaluateEligibility({ student, course });
      const full = course.enrolledCount >= course.totalSeats;
      if (elig.eligible && !full) return { answer: `You are eligible for ${code}. ${course.totalSeats - course.enrolledCount} seat(s) remain.`, link: '/student/registration' };
      const lines = elig.reasons.map((r) => `• ${r.message}`);
      if (full) lines.push(`• ${code} is full (${course.enrolledCount}/${course.totalSeats}). You can join the waitlist.`);
      return { answer: `You cannot register for ${code} right now:\n${lines.join('\n')}`, link: '/student/registration' };
    }
  },
  {
    name: 'target_gpa',
    match: (t) => /(need|required|reach|target|get).*(cgpa|gpa)/i.test(t) && /\d(\.\d+)?/.test(t),
    async handle(user, text) {
      const target = Number(text.match(/(\d(?:\.\d{1,2})?)/)[1]);
      if (!(target > 0 && target <= 4)) return { answer: 'Please give a target CGPA between 0 and 4, for example "What GPA do I need to reach 3.5?"' };
      const creditsMatch = text.match(/(\d{1,3})\s*(credit|cr)/i);
      const regs = await myRegistrations(user.id);
      const futureCredits = creditsMatch ? Number(creditsMatch[1]) : regs.totalCredits || 18;
      const r = await targetCgpa(user.id, { target, futureCredits });
      if (r.currentCgpa == null) return { answer: 'You do not have published results yet, so a target cannot be calculated.' };
      if (r.alreadySecured) return { answer: `Your CGPA is ${r.currentCgpa}. Even with 0.00 in the next ${futureCredits} credit hours you would stay at or above ${target}.` };
      if (!r.achievable) return { answer: `Your CGPA is ${r.currentCgpa} over ${r.completedCredits} credits. Reaching ${target} after ${futureCredits} more credits would need a GPA of ${r.requiredGpa}, which is above 4.00, so it is not possible in that many credits. Try more credits (e.g. "...reach ${target} in 36 credits").` };
      return { answer: `Your CGPA is ${r.currentCgpa} over ${r.completedCredits} credits. To reach ${target} you need a GPA of about ${r.requiredGpa} (around ${r.nearestGrade} average) in your next ${futureCredits} credit hours. This is arithmetic, not a guarantee.`, link: '/student/analytics' };
    }
  },
  {
    name: 'credits',
    match: (t) => /credit/i.test(t),
    async handle(user) {
      const regs = await myRegistrations(user.id);
      const list = regs.registered.map((r) => `${r.course.code} (${r.creditHours})`).join(', ');
      return { answer: regs.registered.length ? `You are registered for ${regs.totalCredits} credit hours: ${list}.${regs.waitlisted.length ? ` Waitlisted: ${regs.waitlisted.map((w) => `${w.course.code} (#${w.queuePosition})`).join(', ')}.` : ''}` : 'You have not registered for any course this term.', link: '/student/courses' };
    }
  },
  {
    name: 'seats',
    match: (t) => /seat|available|open course|still have/i.test(t),
    async handle(user) {
      const data = await availableCoursesFor(user.id);
      const mine = data.courses.filter((c) => c.forMySemester);
      const open = mine.filter((c) => c.remainingSeats > 0);
      if (!mine.length) return { answer: 'No courses are offered for your semester this term.' };
      return { answer: open.length ? `Courses for semester ${data.student.semester} with seats:\n${open.map((c) => `• ${c.code} ${c.title}: ${c.remainingSeats} of ${c.totalSeats} left`).join('\n')}` : `All semester ${data.student.semester} courses are full. You can join waitlists.`, link: '/student/registration' };
    }
  },
  {
    name: 'cgpa',
    match: (t) => /\b(c?gpa|grade point|result)/i.test(t),
    async handle(user) {
      const r = await academicRecord(user.id);
      if (r.cgpa == null) return { answer: 'You do not have any published results yet.' };
      const last = r.history.at(-1);
      return { answer: `Your CGPA is ${r.cgpa.toFixed(2)} over ${r.totalCredits} credit hours. Your latest semester (${last.semester}) GPA was ${last.gpa.toFixed(2)}.`, link: '/student/results' };
    }
  },
  {
    name: 'exam',
    match: (t) => /exam|quiz|test|date ?sheet/i.test(t),
    async handle(user) {
      const exams = await studentUpcomingExams(user.id, 3);
      if (!exams.length) return { answer: 'You have no upcoming published exams for your registered courses.' };
      return { answer: `Your next exam${exams.length > 1 ? 's' : ''}:\n${exams.map((e) => `• ${e.course.code} ${e.title}: ${fmt(e.when)}${e.room ? ` in ${e.room}` : ' (online)'}`).join('\n')}`, link: '/student/date-sheet' };
    }
  },
  {
    name: 'fee',
    match: (t) => /challan|fee|paid|payment|dues/i.test(t),
    async handle(user) {
      const c = await currentChallan(user.id);
      if (!c) return { answer: `No ${env.CURRENT_TERM} challan was found for you. Contact the accounts office.` };
      const msg = {
        paid: `Yes. Challan ${c.challanNumber} was paid on ${fmt(c.paidAt)}.`,
        generated: `No. Challan ${c.challanNumber} (PKR ${c.payableAmount.toLocaleString('en-PK')}) is unpaid. It is due ${fmt(c.dueDate)}.`,
        rejected: `Challan ${c.challanNumber} was rejected${c.rejectionReason ? `: ${c.rejectionReason}` : ''}. Contact the accounts office.`
      }[c.status];
      return { answer: msg, link: '/student/fees' };
    }
  },
  {
    name: 'slot',
    match: (t) => /slot|when.*(register|registration)|registration.*(start|begin|open)/i.test(t),
    async handle(user) {
      const data = await availableCoursesFor(user.id);
      const { now, simulated } = await registrationNow();
      const s = data.general.slot;
      const w = data.general.window;
      if (!s) return { answer: 'You have not been assigned a registration slot yet.' };
      const status = now >= s.slotStart ? 'Your slot is active now.' : `Your slot has not started yet.`;
      return { answer: `Your registration slot starts ${fmt(s.slotStart)} (priority period until ${fmt(s.slotEnd)}). ${status}${w ? ` The semester ${data.student.semester} window runs ${fmt(w.opensAt)} to ${fmt(w.closesAt)}.` : ''}${simulated ? ' (The administration has set a simulated registration clock for the demo.)' : ''}`, link: '/student/registration' };
    }
  }
];

const HELP = [
  "Why can't I register for CSC363?",
  'How many credit hours have I registered?',
  'Which courses still have seats?',
  'What is my current CGPA?',
  'What is my upcoming examination?',
  'Is my challan paid?',
  'When does my registration slot begin?',
  'What GPA do I need to reach 3.5 CGPA?'
];

export async function ask(user, message) {
  const text = String(message || '').slice(0, 500);
  if (user.role !== 'student') return { intent: 'unsupported', answer: 'The academic assistant currently answers questions for students about their own records.', suggestions: [] };
  const intent = intents.find((i) => i.match(text));
  if (!intent) return { intent: 'help', answer: "I can answer questions about your own registration, fees, exams and results. Try one of these:", suggestions: HELP };
  const res = await intent.handle(user, text);
  return { intent: intent.name, ...res, suggestions: [] };
}

export const assistantSuggestions = () => HELP;
