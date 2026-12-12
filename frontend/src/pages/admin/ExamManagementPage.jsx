import { Eye, Send } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, CardHeader, ConfirmDialog, DataTable, ErrorState, Modal, PageHeader, StatusBadge, Tabs } from '../../components/common/ui';
import { OnlineExamForm, ScheduledExamForm } from '../../components/forms/ExamForms';
import { useAuth } from '../../context/AuthContext';
import { useAction, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { fmtDateTime } from '../../utils/format';

/** Exam management for admins (all courses) and teachers (assigned courses only — enforced by the API). */
export default function ExamManagementPage({ initialTab = 'online' }) {
  const { user } = useAuth();
  const [tab, setTab] = useState(initialTab);
  const { data: exams, loading, error, reload } = useApi('/exams/online');
  const { data: courses } = useApi('/teacher/courses');
  const [view, setView] = useState(null);
  const [publish, setPublish] = useState(null);
  const [doPublish, publishing] = useAction(() => api.post(`/exams/online/${publish._id}/publish-results`), { success: 'Quiz results published to students', onSuccess: () => { setPublish(null); reload(); } });
  const now = Date.now();

  return (
    <div className="space-y-6">
      <PageHeader title={user.role === 'teacher' ? (initialTab === 'create' ? 'Create Examination' : 'Manage Exams') : 'Exam Management'} description="Online MCQ exams are graded on the server; answer keys are never sent to students." />
      <Tabs tabs={[{ value: 'online', label: 'Online exams', count: exams?.length }, { value: 'create', label: 'Create MCQ exam' }, { value: 'scheduled', label: 'Schedule paper exam' }]} value={tab} onChange={setTab} />
      {tab === 'online' &&
        (error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : (
          <Card>
            <DataTable
              loading={loading}
              rows={exams}
              empty="No online exams yet"
              columns={[
                { key: 'c', header: 'Course', render: (e) => <span className="font-medium">{e.course?.code}</span> },
                { key: 'title', header: 'Title' },
                { key: 'w', header: 'Window', render: (e) => <span className="text-xs">{fmtDateTime(e.opensAt)} → {fmtDateTime(e.closesAt)}</span> },
                { key: 's', header: 'State', render: (e) => <StatusBadge status={now < new Date(e.opensAt) ? 'upcoming' : now > new Date(e.closesAt) ? 'closed' : 'open'} /> },
                { key: 'attempts', header: 'Attempts' },
                { key: 'avg', header: 'Avg score', render: (e) => (e.averageScore != null ? `${e.averageScore.toFixed(1)} / ${e.totalMarks}` : '—') },
                { key: 'pub', header: 'Results', render: (e) => <Badge tone={e.isResultPublished ? 'green' : 'slate'}>{e.isResultPublished ? 'Published' : 'Hidden'}</Badge> },
                {
                  key: 'a',
                  header: '',
                  render: (e) => (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" icon={Eye} onClick={() => setView(e)}>Attempts</Button>
                      {user.role === 'admin' && !e.isResultPublished && now > new Date(e.closesAt) && <Button size="sm" variant="ghost" icon={Send} onClick={() => setPublish(e)}>Publish</Button>}
                    </div>
                  )
                }
              ]}
            />
          </Card>
        ))}
      {tab === 'create' && <OnlineExamForm courses={courses} onCreated={() => { reload(); setTab('online'); }} />}
      {tab === 'scheduled' && (
        <Card>
          <CardHeader title="Schedule a paper exam" subtitle="It is added to the date sheet as unpublished; clash detection runs on the date sheet page." />
          <div className="p-5">
            <ScheduledExamForm courses={courses} />
          </div>
        </Card>
      )}
      {view && <AttemptsModal exam={view} onClose={() => setView(null)} />}
      <ConfirmDialog open={Boolean(publish)} onClose={() => setPublish(null)} onConfirm={doPublish} loading={publishing} title="Publish quiz results?" confirmLabel="Publish" message={`Students will see their scores for ${publish?.title}.`} />
    </div>
  );
}

function AttemptsModal({ exam, onClose }) {
  const { data, loading } = useApi(`/exams/online/${exam._id}/attempts`);
  return (
    <Modal open onClose={onClose} title={`${exam.course?.code} · ${exam.title}`} size="xl">
      <DataTable
        loading={loading}
        rows={data?.attempts}
        empty="No attempts yet"
        columns={[
          { key: 'r', header: 'Student', render: (a) => <span><span className="font-mono text-xs">{a.student?.rollNumber}</span> {a.student?.name}</span> },
          { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} /> },
          { key: 'answeredCount', header: 'Answered', render: (a) => `${a.answeredCount}/${data.exam.questionCount}` },
          { key: 'score', header: 'Score', render: (a) => (a.score != null ? `${a.score} / ${a.totalMarks}` : '—') },
          { key: 'startedAt', header: 'Started', render: (a) => fmtDateTime(a.startedAt) },
          { key: 'submittedAt', header: 'Submitted', render: (a) => fmtDateTime(a.submittedAt) }
        ]}
      />
    </Modal>
  );
}
