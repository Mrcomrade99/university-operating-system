import { env } from '../config/env.js';
import { RegistrationSlot } from '../models/index.js';
import { notify, registrationNow } from '../services/core.js';
import { autoSubmitExpired } from '../services/examService.js';
import { logger } from '../utils/logger.js';

const timers = [];

/** Auto-submits online exam attempts whose server deadline has passed (students who closed the tab). */
async function examSweeper() {
  try {
    const n = await autoSubmitExpired();
    if (n) logger.info({ count: n }, 'Auto-submitted expired exam attempts');
  } catch (err) {
    logger.error({ err }, 'Exam sweeper failed');
  }
}

/** "Registration slot approaching" reminders, 30 minutes before each slot (deduplicated per slot). */
async function slotReminders() {
  try {
    const { now } = await registrationNow();
    const soon = new Date(now.getTime() + 30 * 60_000);
    const slots = await RegistrationSlot.find({ term: env.CURRENT_TERM, slotStart: { $gt: now, $lte: soon } }).limit(1000).lean();
    for (const s of slots) {
      await notify(s.student, {
        type: 'slot_approaching',
        title: 'Your registration slot starts soon',
        message: `Your slot opens at ${s.slotStart.toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit' })}.`,
        link: '/student/registration',
        dedupeKey: `slot:${s._id}:${s.slotStart.toISOString()}`
      });
    }
  } catch (err) {
    logger.error({ err }, 'Slot reminder job failed');
  }
}

export function startJobs() {
  timers.push(setInterval(examSweeper, 30_000));
  timers.push(setInterval(slotReminders, 60_000));
}

export function stopJobs() {
  while (timers.length) clearInterval(timers.pop());
}
