import { describe, expect, it } from 'vitest';
import { verifyAll } from '../../scripts/verifyDataset.js';
import { decideVerification, generateVerificationCode, VERIFY } from '../../services/challanVerification.js';
import { commitmentFor, seededShuffle } from '../../services/lotteryService.js';
import { detectClashes } from '../../utils/clash.js';
import { academicSummary, gradeFor, requiredGpaForTarget, weightedGpa } from '../../utils/grading.js';
import { overlaps } from '../../utils/time.js';

describe('Dataset-driven checks', () => {
  const report = verifyAll();

  it('CGPA matches all 200 expected_cgpa records', () => {
    expect(report.cgpa.total).toBe(200);
    expect(report.cgpa.passed).toBe(200);
  });

  it('all 22 challan verification cases return the expected result', () => {
    expect(report.challanVerification.total).toBe(22);
    expect(report.challanVerification.failed).toEqual([]);
  });

  it('dataset grades agree with the grading scale for all 4,220 results', () => {
    expect(report.grades.passed).toBe(4220);
  });

  it('date-sheet clash detection finds exactly the documented clashes', () => {
    expect(report.clashes).toEqual(['cohort:CSC362+CSC365', 'room:CSC241+CSC361', 'room:CSC362+CSC365']);
  });
});

describe('Grading & CGPA', () => {
  it('maps band edges correctly', () => {
    expect(gradeFor(85, 100).grade).toBe('A');
    expect(gradeFor(84.99, 100).grade).toBe('A-');
    expect(gradeFor(50, 100)).toMatchObject({ grade: 'D', gradePoints: 1 });
    expect(gradeFor(49, 100)).toMatchObject({ grade: 'F', gradePoints: 0 });
    expect(gradeFor(8, 10)).toMatchObject({ percentage: 80, grade: 'A-' });
  });

  it('rejects out-of-range marks', () => {
    expect(() => gradeFor(101, 100)).toThrow();
    expect(() => gradeFor(-1, 100)).toThrow();
  });

  it('computes credit-weighted CGPA, not a simple average', () => {
    const r = weightedGpa([
      { gradePoints: 4, creditHours: 4 },
      { gradePoints: 2, creditHours: 1 }
    ]);
    expect(r.gpa).toBe(3.6); // (16 + 2) / 5, a simple average would give 3.0
  });

  it('builds semester GPA and running CGPA history', () => {
    const s = academicSummary([
      { semester: 1, gradePoints: 4, creditHours: 3 },
      { semester: 2, gradePoints: 2, creditHours: 3 }
    ]);
    expect(s.history).toEqual([
      { semester: 1, gpa: 4, credits: 3, cgpa: 4, cumulativeCredits: 3 },
      { semester: 2, gpa: 2, credits: 3, cgpa: 3, cumulativeCredits: 6 }
    ]);
  });

  it('target CGPA calculator', () => {
    expect(requiredGpaForTarget({ currentCgpa: 3.0, completedCredits: 60, futureCredits: 18, target: 3.2 })).toMatchObject({ requiredGpa: 3.87, achievable: true });
    expect(requiredGpaForTarget({ currentCgpa: 2.0, completedCredits: 100, futureCredits: 18, target: 3.5 }).achievable).toBe(false);
  });
});

describe('Challan verification', () => {
  it('checks status before code (unpaid/rejected cases carry no code)', () => {
    expect(decideVerification({ status: 'generated', verificationCode: null }, '')).toBe(VERIFY.UNPAID);
    expect(decideVerification({ status: 'rejected', verificationCode: null }, 'ANYTHING')).toBe(VERIFY.REJECTED);
    expect(decideVerification(null, 'X')).toBe(VERIFY.NOT_FOUND);
  });
  it('is case- and whitespace-insensitive for the code but exact otherwise', () => {
    const c = { status: 'paid', verificationCode: 'T3VPD4EV' };
    expect(decideVerification(c, ' t3vp d4ev ')).toBe(VERIFY.GENUINE_PAID);
    expect(decideVerification(c, 'T3VPD4EW')).toBe(VERIFY.INVALID_CODE);
    expect(decideVerification(c, '')).toBe(VERIFY.INVALID_CODE);
  });
  it('generates unpredictable 8-character codes', () => {
    const codes = new Set(Array.from({ length: 2000 }, () => generateVerificationCode()));
    expect(codes.size).toBe(2000);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });
});

describe('Clash detection', () => {
  const base = { semester: null, durationMinutes: 120 };
  it('detects partial overlaps, not only identical start times', () => {
    const clashes = detectClashes([
      { ...base, id: 'a', courseCode: 'A', room: 'R1', date: '2027-05-10', startTime: '09:00' },
      { ...base, id: 'b', courseCode: 'B', room: 'R1', date: '2027-05-10', startTime: '10:30' }
    ]);
    expect(clashes).toHaveLength(1);
    expect(clashes[0].type).toBe('room');
  });
  it('back-to-back exams do not clash', () => {
    expect(detectClashes([
      { ...base, id: 'a', courseCode: 'A', room: 'R1', date: '2027-05-10', startTime: '09:00' },
      { ...base, id: 'b', courseCode: 'B', room: 'R1', date: '2027-05-10', startTime: '11:00' }
    ])).toHaveLength(0);
  });
  it('detects student clashes from shared registrations', () => {
    const clashes = detectClashes(
      [
        { ...base, id: 'a', courseCode: 'A', room: 'R1', date: '2027-05-10', startTime: '09:00' },
        { ...base, id: 'b', courseCode: 'B', room: 'R2', date: '2027-05-10', startTime: '09:30' }
      ],
      new Map([['A', new Set(['s1', 's2'])], ['B', new Set(['s2'])]])
    );
    expect(clashes).toEqual([expect.objectContaining({ type: 'student', sharedStudents: 1 })]);
  });
  it('interval helper', () => {
    expect(overlaps(0, 10, 10, 20)).toBe(false);
    expect(overlaps(0, 10, 9, 20)).toBe(true);
  });
});

describe('Lottery fairness', () => {
  const entrants = Array.from({ length: 30 }, (_, i) => `R${i}`);
  it('is reproducible from the revealed seed', () => {
    expect(seededShuffle(entrants, 'seed-1')).toEqual(seededShuffle(entrants, 'seed-1'));
    expect(seededShuffle(entrants, 'seed-1')).not.toEqual(seededShuffle(entrants, 'seed-2'));
  });
  it('is a permutation (no one dropped or duplicated)', () => {
    expect([...seededShuffle(entrants, 'x')].sort()).toEqual([...entrants].sort());
  });
  it('commitment binds the seed', () => {
    expect(commitmentFor('abc')).toMatch(/^[a-f0-9]{64}$/);
    expect(commitmentFor('abc')).not.toBe(commitmentFor('abd'));
  });
  it('is roughly uniform', () => {
    const firsts = new Map();
    for (let i = 0; i < 3000; i += 1) {
      const w = seededShuffle(['a', 'b', 'c'], `s${i}`)[0];
      firsts.set(w, (firsts.get(w) ?? 0) + 1);
    }
    for (const v of firsts.values()) expect(v).toBeGreaterThan(850);
  });
});
