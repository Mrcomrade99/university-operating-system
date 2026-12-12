/** Pure interval helpers (no DB) used by clash detection and timetable conflicts. */

/** True when [aStart,aEnd) and [bStart,bEnd) overlap. Touching edges (a ends when b starts) do not overlap. */
export const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

/** Builds an absolute Date from 'YYYY-MM-DD' + 'HH:mm' in Pakistan time (UTC+05:00, no DST). */
export function pkDateTime(date, time) {
  return new Date(`${date}T${time}:00+05:00`);
}

export function examInterval(exam) {
  const start = exam.startsAt ? new Date(exam.startsAt) : pkDateTime(exam.date, exam.startTime);
  return { start, end: new Date(start.getTime() + exam.durationMinutes * 60_000) };
}

/** Minutes since midnight for 'HH:mm'. */
export const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
