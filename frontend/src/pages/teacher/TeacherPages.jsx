import { BookOpen, ClipboardCheck, FilePen, Save, Send, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Alert, Badge, Button, Card, CardHeader, ConfirmDialog, DataTable, EmptyState, ErrorState, Field, Input, PageHeader, PageSkeleton, ProgressBar, Select, StatCard, StatusBadge } from '../../components/common/ui';
import { useAuth } from '../../context/AuthContext';
import { useAction, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { fmtDateTime } from '../../utils/format';

export function TeacherDashboard() {
  const { user } = useAuth();
  const courses = useApi('/teacher/courses');
  const exams = useApi('/exams/online');
  const sheet = useApi('/exams/datesheet');
  if (courses.loading || exams.loading) return <PageSkeleton />;
  if (courses.error) return <ErrorState message={courses.error} onRetry={courses.reload} />;
  const students = courses.data.reduce((s, c) => s + c.enrolledCount, 0);
  const now = Date.now();
  const openExams = (exams.data ?? []).filter((e) => now >= new Date(e.opensAt) && now <= new Date(e.closesAt));
  const awaiting = (sheet.data ?? []).filter((e) => e.resultStatus === 'draft');
  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome, ${user.name}`} description="Your teaching overview for the current term." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Assigned courses" value={courses.data.length} icon={BookOpen} />
        <StatCard label="Registered students" value={students} icon={Users} tone="green" />
        <StatCard label="Online exams" value={exams.data?.length ?? 0} hint={`${openExams.length} open now`} icon={FilePen} tone="amber" />
        <StatCard label="Marks not submitted" value={awaiting.length} icon={ClipboardCheck} tone="slate" />
      </div>
      <Card>
        <CardHeader title="My courses" action={<Link to="/teacher/courses" className="text-sm font-medium text-brand-700">All</Link>} />
        <DataTable rows={courses.data} columns={[{ key: 'code', header: 'Code', render: (c) => <span className="font-medium">{c.code}</span> }, { key: 'title', header: 'Title' }, { key: 'semester', header: 'Sem' }, { key: 'e', header: 'Enrolled', render: (c) => `${c.enrolledCount}/${c.totalSeats}` }]} />
      </Card>
    </div>
  );
}

export function TeacherCoursesPage() {
  const { data, loading, error, reload } = useApi('/teacher/courses');
  if (error) return <ErrorState message={error} onRetry={reload} />;
  return (
    <div className="space-y-6">
      <PageHeader title="My Courses" description="Courses you are authorised to manage." />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {loading && <PageSkeleton cards={3} rows={0} />}
        {data?.map((c) => (
          <Card key={c._id} className="p-5">
            <p className="text-xs font-semibold uppercase text-brand-700">{c.code} · Semester {c.semester}</p>
            <h3 className="mt-1 font-semibold text-slate-900">{c.title}</h3>
            <p className="mt-1 text-sm text-slate-500">{c.creditHours} credit hours</p>
            <div className="mt-4">
              <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Enrollment</span><span>{c.enrolledCount}/{c.totalSeats}{c.waitlistCounter ? ` · ${c.waitlistCounter} waitlisted` : ''}</span></div>
              <ProgressBar value={c.enrolledCount} max={c.totalSeats} tone="auto" />
            </div>
            <Link to={`/teacher/students?course=${c._id}`} className="mt-4 inline-block text-sm font-medium text-brand-700">View students →</Link>
          </Card>
        ))}
        {!loading && !data?.length && <Card className="md:col-span-3"><EmptyState title="No courses assigned" description="Ask the administration to assign you to a course." /></Card>}
      </div>
    </div>
  );
}

export function TeacherStudentsPage() {
  const params = new URLSearchParams(window.location.search);
  const { data: courses } = useApi('/teacher/courses');
  const [courseId, setCourseId] = useState(params.get('course') ?? '');
  useEffect(() => {
    if (!courseId && courses?.length) setCourseId(courses[0]._id);
  }, [courses, courseId]);
  const { data, loading, error, reload } = useApi(courseId ? `/teacher/courses/${courseId}/students` : null);
  return (
    <div className="space-y-6">
      <PageHeader title="Students" description="Students registered in your courses." />
      <Card>
        <div className="border-b border-slate-100 p-4">
          <Select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="sm:w-80" aria-label="Course">
            {courses?.map((c) => <option key={c._id} value={c._id}>{c.code} · {c.title}</option>)}
          </Select>
        </div>
        {error ? <div className="p-4"><ErrorState message={error} onRetry={reload} /></div> : (
          <DataTable loading={loading} rows={data} empty="No students registered" columns={[{ key: 'rollNumber', header: 'Roll number', render: (s) => <span className="font-mono text-xs">{s.rollNumber}</span> }, { key: 'name', header: 'Name' }, { key: 'email', header: 'Email' }, { key: 'program', header: 'Program' }, { key: 'semester', header: 'Sem' }]} />
        )}
      </Card>
    </div>
  );
}

export function EnterMarksPage() {
  const { data: exams, loading } = useApi('/exams/datesheet');
  const [examId, setExamId] = useState('');
  const sheet = useApi(examId ? `/exams/${examId}/marks` : null);
  const [marks, setMarks] = useState({});
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (sheet.data) setMarks(Object.fromEntries(sheet.data.rows.map((r) => [r.rollNumber, r.marks ?? ''])));
  }, [sheet.data]);
  const total = sheet.data?.exam.totalMarks;
  const invalid = Object.values(marks).some((m) => m !== '' && (Number(m) < 0 || Number(m) > total));
  const [save, saving] = useAction(
    async () => (await api.put(`/exams/${examId}/marks`, { entries: Object.entries(marks).filter(([, m]) => m !== '').map(([rollNumber, m]) => ({ rollNumber, marks: Number(m) })) })).data.data,
    { success: (r) => `Saved ${r.saved} mark(s) as draft${r.errors.length ? `, ${r.errors.length} skipped` : ''}`, onSuccess: () => sheet.reload() }
  );
  const [submit, submitting] = useAction(() => api.post(`/exams/${examId}/marks/submit`), { success: 'Submitted to the administration for approval', onSuccess: () => { setConfirm(false); sheet.reload(); } });
  const locked = sheet.data && ['submitted', 'published'].includes(sheet.data.exam.resultStatus);

  return (
    <div className="space-y-6">
      <PageHeader title="Enter Marks" description="Marks stay private (draft) until you submit them and the administration publishes them." />
      <Card className="p-4">
        <Field label="Examination" htmlFor="ex">
          <Select id="ex" value={examId} onChange={(e) => setExamId(e.target.value)} disabled={loading} className="sm:w-96">
            <option value="">Select an exam…</option>
            {exams?.map((e) => <option key={e._id} value={e._id}>{e.course.code} · {e.title}</option>)}
          </Select>
        </Field>
      </Card>
      {sheet.error && <ErrorState message={sheet.error} onRetry={sheet.reload} />}
      {sheet.data && (
        <Card>
          <CardHeader title={`${sheet.data.exam.course.code} · ${sheet.data.exam.title}`} subtitle={`Out of ${total} marks`} action={<StatusBadge status={sheet.data.exam.resultStatus} />} />
          {locked && <div className="p-4"><Alert tone="blue">Marks have been {sheet.data.exam.resultStatus}. Changes now require an administrative mark correction.</Alert></div>}
          {invalid && <div className="px-4 pt-4"><Alert tone="red">Marks must be between 0 and {total}.</Alert></div>}
          <DataTable
            rowKey={(r) => r.rollNumber}
            rows={sheet.data.rows}
            empty="No students registered in this course"
            columns={[
              { key: 'rollNumber', header: 'Roll number', render: (r) => <span className="font-mono text-xs">{r.rollNumber}</span> },
              { key: 'name', header: 'Name' },
              { key: 'm', header: 'Marks', render: (r) => <Input type="number" min={0} max={total} className="w-24" value={marks[r.rollNumber] ?? ''} disabled={locked} aria-label={`Marks for ${r.rollNumber}`} aria-invalid={marks[r.rollNumber] !== '' && (Number(marks[r.rollNumber]) < 0 || Number(marks[r.rollNumber]) > total)} onChange={(e) => setMarks((x) => ({ ...x, [r.rollNumber]: e.target.value }))} /> },
              { key: 'grade', header: 'Grade', render: (r) => r.grade ?? '—' },
              { key: 'status', header: 'Status', render: (r) => (r.status ? <StatusBadge status={r.status} /> : <span className="text-xs text-slate-400">Not entered</span>) }
            ]}
          />
          {!locked && sheet.data.rows.length > 0 && (
            <div className="flex flex-wrap gap-2 border-t border-slate-100 p-4">
              <Button icon={Save} variant="secondary" onClick={save} loading={saving} disabled={invalid}>Save draft</Button>
              <Button icon={Send} onClick={() => setConfirm(true)} disabled={!sheet.data.rows.some((r) => r.status === 'draft')}>Submit for approval</Button>
            </div>
          )}
        </Card>
      )}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={submit} loading={submitting} title="Submit marks for approval?" confirmLabel="Submit" message="After submission you cannot edit these marks. The administration will review and publish them." />
    </div>
  );
}

export function PerformancePage() {
  const { data, loading, error, reload } = useApi('/teacher/performance');
  if (loading) return <PageSkeleton cards={0} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  return (
    <div className="space-y-6">
      <PageHeader title="Performance Reports" description="Results for your courses (published only) and online exam statistics." />
      <Card>
        <CardHeader title="Online exam performance" />
        <DataTable rows={data.quizzes} empty="No online exams yet" columns={[{ key: 'c', header: 'Course', render: (e) => e.course?.code }, { key: 'title', header: 'Exam' }, { key: 'attempts', header: 'Attempts' }, { key: 'avg', header: 'Average', render: (e) => (e.averageScore != null ? `${e.averageScore.toFixed(1)} / ${e.totalMarks}` : '—') }, { key: 'closesAt', header: 'Closed', render: (e) => fmtDateTime(e.closesAt) }, { key: 'pub', header: 'Results', render: (e) => <Badge tone={e.isResultPublished ? 'green' : 'slate'}>{e.isResultPublished ? 'Published' : 'Hidden'}</Badge> }]} />
      </Card>
      <Card>
        <CardHeader title="Course results" subtitle="Average, highest and lowest percentage" />
        {data.courses.length ? (
          <div className="h-72 p-2">
            <ResponsiveContainer>
              <BarChart data={data.courses}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="courseCode" fontSize={11} />
                <YAxis domain={[0, 100]} fontSize={11} />
                <Tooltip />
                <Bar dataKey="average" name="Average %" fill="#3767ad" />
                <Bar dataKey="highest" name="Highest %" fill="#10b981" />
                <Bar dataKey="lowest" name="Lowest %" fill="#f59e0b" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState title="No published results for your courses yet" />
        )}
      </Card>
    </div>
  );
}
