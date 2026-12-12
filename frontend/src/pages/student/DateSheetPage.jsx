import { CalendarDays, Printer } from 'lucide-react';
import { Alert, Badge, Button, Card, DataTable, EmptyState, ErrorState, PageHeader, PageSkeleton } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';

export default function DateSheetPage() {
  const { data, loading, error, reload } = useApi('/exams/datesheet/my');
  if (loading) return <PageSkeleton cards={0} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div className="space-y-6 print:space-y-3">
      <PageHeader title="My Date Sheet" description="Final examinations for your registered courses." actions={<Button variant="secondary" icon={Printer} onClick={() => window.print()} className="print:hidden">Print</Button>} />
      {data.feeRestriction && <Alert tone="red" title="Examination restriction">{data.feeRestriction}</Alert>}
      {data.conflicts.map((c, i) => (
        <Alert key={i} tone="amber" title="Exam clash">{c.message} Contact the examinations office.</Alert>
      ))}
      {data.unpublishedCount > 0 && <Alert tone="blue">{data.unpublishedCount} exam(s) for your courses are not published yet and are hidden.</Alert>}
      <Card>
        {data.exams.length ? (
          <DataTable
            rowKey={(r) => r.id}
            rows={data.exams}
            columns={[
              { key: 'course', header: 'Course', render: (e) => <div><p className="font-medium text-slate-900">{e.course.code}</p><p className="text-xs text-slate-500">{e.course.title}</p></div> },
              { key: 'type', header: 'Type', render: (e) => <span className="capitalize">{e.type}</span> },
              { key: 'date', header: 'Date', render: (e) => new Date(`${e.date}T00:00:00+05:00`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' }) },
              { key: 'startTime', header: 'Start' },
              { key: 'durationMinutes', header: 'Duration', render: (e) => `${e.durationMinutes} min` },
              { key: 'room', header: 'Room', render: (e) => <span className="font-medium">{e.room}</span> },
              { key: 'status', header: 'Status', render: (e) => <div className="flex gap-1"><Badge tone="green">Published</Badge>{e.revised && <Badge tone="amber" title={e.lastRevision?.reason}>Revised v{e.version}</Badge>}</div> }
            ]}
          />
        ) : (
          <EmptyState icon={CalendarDays} title="No published exams" description="The date sheet appears here once the examinations office publishes it." />
        )}
      </Card>
    </div>
  );
}
