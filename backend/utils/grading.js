import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Grading scale. Loaded from the supplied dataset file when present so the dataset stays the source of truth;
 * the embedded copy is identical and only used if the dataset folder is missing.
 */
const EMBEDDED_SCALE = [
  { minMarks: 85, grade: 'A', gradePoints: 4.0 },
  { minMarks: 80, grade: 'A-', gradePoints: 3.67 },
  { minMarks: 75, grade: 'B+', gradePoints: 3.33 },
  { minMarks: 70, grade: 'B', gradePoints: 3.0 },
  { minMarks: 65, grade: 'B-', gradePoints: 2.67 },
  { minMarks: 60, grade: 'C+', gradePoints: 2.33 },
  { minMarks: 55, grade: 'C', gradePoints: 2.0 },
  { minMarks: 50, grade: 'D', gradePoints: 1.0 },
  { minMarks: 0, grade: 'F', gradePoints: 0.0 }
];

function loadScale() {
  const dir = process.env.DATASET_DIR || path.resolve(here, '../../dataset/data');
  try {
    const scale = JSON.parse(fs.readFileSync(path.join(dir, 'grading_scale.json'), 'utf8'));
    if (Array.isArray(scale) && scale.length) return [...scale].sort((a, b) => b.minMarks - a.minMarks);
  } catch {
    /* fall back to embedded copy */
  }
  return EMBEDDED_SCALE;
}

export const GRADING_SCALE = Object.freeze(loadScale());

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Converts marks to percentage, grade and grade points. */
export function gradeFor(marks, totalMarks = 100) {
  if (!(totalMarks > 0)) throw new Error('totalMarks must be positive');
  if (marks < 0 || marks > totalMarks) throw new Error('marks out of range');
  const percentage = round2((marks / totalMarks) * 100);
  const band = GRADING_SCALE.find((g) => percentage >= g.minMarks) ?? GRADING_SCALE.at(-1);
  return { percentage, grade: band.grade, gradePoints: band.gradePoints };
}

/**
 * CGPA = Σ(gradePoints × creditHours) / Σ(creditHours), rounded to 2 decimals.
 * Accepts any iterable of { gradePoints, creditHours }.
 */
export function weightedGpa(rows) {
  let points = 0;
  let credits = 0;
  for (const r of rows) {
    points += Number(r.gradePoints) * Number(r.creditHours);
    credits += Number(r.creditHours);
  }
  return { gpa: credits ? round2(points / credits) : null, credits, qualityPoints: round2(points) };
}

/** Semester GPAs, running CGPA per semester, and overall CGPA. */
export function academicSummary(results) {
  const bySem = new Map();
  for (const r of results) {
    if (!bySem.has(r.semester)) bySem.set(r.semester, []);
    bySem.get(r.semester).push(r);
  }
  const semesters = [...bySem.keys()].sort((a, b) => a - b);
  const history = [];
  const cumulative = [];
  for (const s of semesters) {
    const rows = bySem.get(s);
    cumulative.push(...rows);
    const sem = weightedGpa(rows);
    const run = weightedGpa(cumulative);
    history.push({ semester: s, gpa: sem.gpa, credits: sem.credits, cgpa: run.gpa, cumulativeCredits: run.credits });
  }
  const overall = weightedGpa(results);
  return { cgpa: overall.gpa, totalCredits: overall.credits, qualityPoints: overall.qualityPoints, history };
}

/**
 * Target CGPA calculator: GPA needed across `futureCredits` to reach `target`.
 * Returns { requiredGpa, achievable } — never a guarantee.
 */
export function requiredGpaForTarget({ currentCgpa, completedCredits, futureCredits, target }) {
  if (!(futureCredits > 0)) return { requiredGpa: null, achievable: false, reason: 'No future credits entered' };
  const required = (target * (completedCredits + futureCredits) - (currentCgpa ?? 0) * completedCredits) / futureCredits;
  const requiredGpa = round2(required);
  return {
    requiredGpa,
    achievable: requiredGpa <= 4.0,
    alreadySecured: requiredGpa <= 0,
    nearestGrade: GRADING_SCALE.slice().reverse().find((g) => g.gradePoints >= requiredGpa)?.grade ?? null
  };
}
