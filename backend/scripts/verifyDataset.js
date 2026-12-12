/**
 * Offline verification of business logic against the supplied dataset (no database needed):
 *   - CGPA for all students vs expected_cgpa
 *   - All 22 challan verification test cases
 *   - Date-sheet clash detection finds exactly the documented clashes
 *   - Dataset grades agree with the grading scale
 *
 *   npm run verify:dataset
 */
import fs from 'node:fs';
import path from 'node:path';
import { decideVerification } from '../services/challanVerification.js';
import { detectClashes } from '../utils/clash.js';
import { academicSummary, gradeFor } from '../utils/grading.js';

const DIR = process.env.DATASET_DIR || path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../dataset/data');
const load = (n) => JSON.parse(fs.readFileSync(path.join(DIR, `${n}.json`), 'utf8'));

export function verifyAll() {
  const report = {};

  // CGPA
  const history = load('results_history');
  const expected = load('expected_cgpa');
  const byStudent = new Map();
  for (const r of history) {
    if (!byStudent.has(r.rollNumber)) byStudent.set(r.rollNumber, []);
    byStudent.get(r.rollNumber).push({ semester: Number(r.semester), gradePoints: Number(r.gradePoints), creditHours: Number(r.creditHours) });
  }
  const cgpaMismatches = [];
  for (const e of expected) {
    const s = academicSummary(byStudent.get(e.rollNumber) ?? []);
    if (s.cgpa !== Number(e.expectedCGPA) || s.totalCredits !== Number(e.totalCreditHours) || s.history.length !== Number(e.completedSemesters))
      cgpaMismatches.push({ roll: e.rollNumber, expected: e.expectedCGPA, got: s.cgpa });
  }
  report.cgpa = { total: expected.length, passed: expected.length - cgpaMismatches.length, mismatches: cgpaMismatches.slice(0, 5) };

  // Grade scale consistency
  const gradeMismatch = history.filter((r) => gradeFor(Number(r.marks), Number(r.totalMarks)).grade !== r.grade);
  report.grades = { total: history.length, passed: history.length - gradeMismatch.length };

  // Challan verification
  const challans = new Map(load('challans').map((c) => [c.challanNumber, c]));
  const cases = load('challan_verification_tests');
  const failed = cases
    .map((t) => ({ t, got: decideVerification(challans.get(t.challanNumber) ?? null, t.verificationCode) }))
    .filter(({ t, got }) => got !== t.expectedResult)
    .map(({ t, got }) => ({ challan: t.challanNumber, expected: t.expectedResult, got }));
  report.challanVerification = { total: cases.length, passed: cases.length - failed.length, failed };

  // Clashes
  const courses = new Map(load('courses').map((c) => [c.code, c]));
  const exams = load('date_sheet_exams').map((e, i) => ({ id: String(i), courseCode: e.courseCode, semester: Number(courses.get(e.courseCode).semester), room: e.room, date: e.date, startTime: e.startTime, durationMinutes: Number(e.durationMinutes) }));
  const clashes = detectClashes(exams);
  report.clashes = clashes.map((c) => `${c.type}:${[...c.courses].sort().join('+')}`).sort();
  return report;
}

if (process.argv[1] && process.argv[1].endsWith('verifyDataset.js')) {
  const r = verifyAll();
  const line = (ok, label, detail) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(24)} ${detail}`);
  line(r.cgpa.passed === r.cgpa.total, 'CGPA vs expected_cgpa', `${r.cgpa.passed}/${r.cgpa.total}`);
  line(r.grades.passed === r.grades.total, 'Grades vs grading scale', `${r.grades.passed}/${r.grades.total}`);
  line(r.challanVerification.passed === r.challanVerification.total, 'Challan verification', `${r.challanVerification.passed}/${r.challanVerification.total}`);
  // CSC362 and CSC365 share room LH-3 as well as the semester-6 cohort, so they produce a room AND a cohort clash.
  const expectedClashes = ['cohort:CSC362+CSC365', 'room:CSC241+CSC361', 'room:CSC362+CSC365'];
  line(JSON.stringify(r.clashes) === JSON.stringify(expectedClashes), 'Date-sheet clashes', r.clashes.join(', '));
  if (r.cgpa.mismatches.length) console.log(r.cgpa.mismatches);
  if (r.challanVerification.failed.length) console.log(r.challanVerification.failed);
}
