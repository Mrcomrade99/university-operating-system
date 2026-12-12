import { BookOpen, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, CardHeader, ConfirmDialog, DataTable, EmptyState, ErrorState, PageHeader, PageSkeleton, StatCard } from '../../components/common/ui';
import { useAction, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { fmtDateTime } from '../../utils/format';

export default function MyCoursesPage() {
  const { data, loading, error, reload } = useApi('/registrations/my');
  const [drop, setDrop] = useState(null);
  const [doDrop, dropping] = useAction((r) => api.delete(`/registrations/${r._id}`).then((x) => x.data.data), {
    success: (out) => `${out.course} ${out.previousStatus === 'waitlisted' ? 'waitlist left' : 'dropped'}${out.promoted?.length ? '. The next waitlisted student was promoted.' : ''}`,
    onSuccess: () => {
      setDrop(null);
      reload();
    }
  });

  if (loading) return <PageSkeleton cards={3} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  const cols = (waitlist) => [
    { key: 'code', header: 'Code', render: (r) => <span className="font-medium text-slate-900">{r.course.code}</span> },
    { key: 'title', header: 'Title', render: (r) => r.course.title },
    { key: 'cr', header: 'Credits', render: (r) => r.creditHours },
    waitlist ? { key: 'pos', header: 'Queue position', render: (r) => <span className="font-semibold text-amber-700">#{r.queuePosition}</span> } : { key: 'src', header: 'Registered', render: (r) => <span className="text-xs text-slate-500">{r.source === 'promotion' ? `Promoted ${fmtDateTime(r.promotedAt)}` : fmtDateTime(r.createdAt)}</span> },
    { key: 'a', header: '', className: 'text-right', render: (r) => <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setDrop(r)}>{waitlist ? 'Leave' : 'Drop'}</Button> }
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="My Courses" description="Courses you are registered in or waiting for this term." />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Registered courses" value={data.registered.length} icon={BookOpen} />
        <StatCard label="Registered credit hours" value={data.totalCredits} tone="green" />
        <StatCard label="Waitlisted" value={data.waitlisted.length} tone="amber" />
      </div>
      <Card>
        <CardHeader title="Registered" />
        {data.registered.length ? <DataTable rows={data.registered} columns={cols(false)} /> : <EmptyState title="No registered courses" action={<Link to="/student/registration"><Button>Register for courses</Button></Link>} />}
      </Card>
      <Card>
        <CardHeader title="Waitlisted" subtitle="You will be promoted automatically when a seat opens, if you are still eligible." />
        {data.waitlisted.length ? <DataTable rows={data.waitlisted} columns={cols(true)} /> : <EmptyState title="You are not on any waitlist" />}
      </Card>
      <ConfirmDialog
        open={Boolean(drop)}
        onClose={() => setDrop(null)}
        onConfirm={() => doDrop(drop)}
        loading={dropping}
        tone="danger"
        title={drop?.status === 'waitlisted' ? `Leave the ${drop?.course.code} waitlist?` : `Drop ${drop?.course.code}?`}
        confirmLabel={drop?.status === 'waitlisted' ? 'Leave waitlist' : 'Drop course'}
        message={drop?.status === 'waitlisted' ? 'You will lose your queue position.' : 'Your seat will be released and offered to the next eligible waitlisted student. Dropping is only allowed while your registration window is open.'}
      />
    </div>
  );
}
