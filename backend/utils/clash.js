import { examInterval, overlaps } from './time.js';

/**
 * Pure clash detection over scheduled exams. Compares real time intervals (start + duration),
 * not just identical start times.
 *
 * @param {Array<{id:string, courseCode:string, semester:number, room:string, date:string, startTime:string, durationMinutes:number}>} exams
 * @param {Map<string, Set<string>>} [studentsByCourse] courseCode -> set of registered student ids
 * @returns {Array<{type:'room'|'student'|'cohort', exams:[string,string], courses:[string,string], room?:string, sharedStudents?:number, message:string}>}
 *
 * Clash types:
 *  - room:    same room, overlapping intervals
 *  - student: at least one student registered in both courses, overlapping intervals
 *  - cohort:  both courses belong to the same semester's programme of study (students of that semester are expected
 *             to take both), overlapping intervals — catches clashes before registrations are complete.
 */
export function detectClashes(exams, studentsByCourse = new Map()) {
  const clashes = [];
  const withTimes = exams.map((e) => ({ ...e, ...examInterval(e) }));
  for (let i = 0; i < withTimes.length; i += 1) {
    for (let j = i + 1; j < withTimes.length; j += 1) {
      const a = withTimes[i];
      const b = withTimes[j];
      if (!overlaps(a.start, a.end, b.start, b.end)) continue;
      const pair = { exams: [a.id, b.id], courses: [a.courseCode, b.courseCode] };
      if (a.room && b.room && a.room === b.room) {
        clashes.push({ type: 'room', ...pair, room: a.room, message: `${a.courseCode} and ${b.courseCode} both use room ${a.room} at overlapping times.` });
      }
      const sa = studentsByCourse.get(a.courseCode);
      const sb = studentsByCourse.get(b.courseCode);
      let shared = 0;
      if (sa && sb) for (const s of sa) if (sb.has(s)) shared += 1;
      if (shared > 0) {
        clashes.push({ type: 'student', ...pair, sharedStudents: shared, message: `${shared} student(s) are registered in both ${a.courseCode} and ${b.courseCode}, which overlap.` });
      } else if (a.semester != null && a.semester === b.semester) {
        clashes.push({ type: 'cohort', ...pair, message: `${a.courseCode} and ${b.courseCode} are both semester ${a.semester} courses and overlap; semester ${a.semester} students take both.` });
      }
    }
  }
  return clashes;
}
