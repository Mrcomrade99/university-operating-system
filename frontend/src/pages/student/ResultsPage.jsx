import { GraduationCap } from 'lucide-react';
import { useState } from 'react';
import { Badge, Card, CardHeader, DataTable, EmptyState, ErrorState, PageHeader, PageSkeleton, StatCard, Tabs } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';
import { gpa } from '../../utils/format';

const gradeTone = (g) => (g.startsWith('A') ? 'green' : g.startsWith('B') ? 'blue' : g.startsWith('C') ? 'amber' : g === 'F' ? 'red' : 'slate');

export default function ResultsPage() {
  const { data, loading, error, reload } = useApi('/results/my');
  const [sem, setSem] = useState(null);
  if (loading) return <PageSkeleton cards={3} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data.semesters.length)
    return (
      <>
        <PageHeader title="My Results" />
        <Card>
          <EmptyState icon={GraduationCap} title="No published results" description="Results appear here once the examinations office publishes them." />
        </Card>
      </>
    );
  const active = data.semesters.find((s) => s.semester === (sem ?? data.semesters.at(-1).semester));

  return (
    <div className="space-y-6">
      <PageHeader title="My Results" description="Only published results are shown. CGPA = Σ(grade points × credit hours) ÷ Σ credit hours." />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Cumulative CGPA" value={gpa(data.cgpa)} icon={GraduationCap} />
        <StatCard label="Credits completed" value={data.totalCredits} tone="green" />
        <StatCard label="Latest semester GPA" value={gpa(data.currentSemesterGpa)} tone="amber" />
      </div>
      <Card>
        <CardHeader title="Semester history" subtitle="Semester GPA and running CGPA" />
        <DataTable
          rowKey={(r) => r.semester}
          rows={data.history}
          columns={[
            { key: 'semester', header: 'Semester', render: (r) => `Semester ${r.semester}` },
            { key: 'credits', header: 'Credits' },
            { key: 'gpa', header: 'GPA', render: (r) => <span className="font-medium">{gpa(r.gpa)}</span> },
            { key: 'cgpa', header: 'Running CGPA', render: (r) => <span className="font-semibold text-brand-800">{gpa(r.cgpa)}</span> },
            { key: 'cumulativeCredits', header: 'Cumulative credits' }
          ]}
        />
      </Card>
      <Card>
        <CardHeader title="Course results" />
        <div className="px-5 pt-3">
          <Tabs tabs={data.semesters.map((s) => ({ value: s.semester, label: `Sem ${s.semester}` }))} value={active.semester} onChange={setSem} />
        </div>
        <DataTable
          rows={active.courses}
          columns={[
            { key: 'courseCode', header: 'Code', render: (r) => <span className="font-medium text-slate-900">{r.courseCode}</span> },
            { key: 'courseTitle', header: 'Title' },
            { key: 'creditHours', header: 'Credits' },
            { key: 'marks', header: 'Marks', render: (r) => `${r.marks} / ${r.totalMarks}` },
            { key: 'percentage', header: '%', render: (r) => `${r.percentage}%` },
            { key: 'grade', header: 'Grade', render: (r) => <Badge tone={gradeTone(r.grade)}>{r.grade}</Badge> },
            { key: 'gradePoints', header: 'GP', render: (r) => gpa(r.gradePoints) }
          ]}
        />
        <p className="border-t border-slate-100 px-5 py-3 text-sm text-slate-600">
          Semester {active.semester} GPA: <strong>{gpa(active.gpa)}</strong> · Running CGPA: <strong>{gpa(active.cgpa)}</strong>
        </p>
      </Card>
    </div>
  );
}
