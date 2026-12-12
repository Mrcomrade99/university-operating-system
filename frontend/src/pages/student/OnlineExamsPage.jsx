import { FilePen, PlayCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, PageSkeleton, StatusBadge } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';
import { fmtDateTime } from '../../utils/format';

export default function OnlineExamsPage() {
  const { data, loading, error, reload } = useApi('/exams/online', { poll: 30_000 });
  const navigate = useNavigate();
  if (loading) return <PageSkeleton cards={0} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Online Exams" description="MCQ exams for your registered courses. The timer is controlled by the server." />
      {data.length === 0 ? (
        <Card>
          <EmptyState icon={FilePen} title="No online exams" description="Exams for courses you are registered in will appear here." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.map((e) => (
            <Card key={e._id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase text-brand-700">{e.course.code}</p>
                  <h3 className="mt-0.5 font-semibold text-slate-900">{e.title}</h3>
                </div>
                <StatusBadge status={e.state} />
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
                <dt className="text-slate-500">Opens</dt>
                <dd>{fmtDateTime(e.opensAt)}</dd>
                <dt className="text-slate-500">Closes</dt>
                <dd>{fmtDateTime(e.closesAt)}</dd>
                <dt className="text-slate-500">Duration</dt>
                <dd>{e.durationMinutes} minutes</dd>
                <dt className="text-slate-500">Marks</dt>
                <dd>{e.totalMarks}</dd>
              </dl>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
                {e.attempt?.status && e.attempt.status !== 'in_progress' ? (
                  <p className="text-sm text-slate-600">{e.attempt.score != null ? <Badge tone="green">Score: {e.attempt.score} / {e.totalMarks}</Badge> : 'Submitted · result not published yet'}</p>
                ) : (
                  <span className="text-xs text-slate-500">One attempt only</span>
                )}
                {(e.state === 'open' || e.state === 'in_progress') && (
                  <Button icon={PlayCircle} onClick={() => navigate(`/student/exams/${e._id}`)}>
                    {e.state === 'in_progress' ? 'Resume' : 'Start'}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
