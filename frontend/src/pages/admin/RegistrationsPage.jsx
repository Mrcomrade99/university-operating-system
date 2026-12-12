import { useState } from 'react';
import { Card, CardHeader, DataTable, ErrorState, PageHeader, Pagination, ProgressBar, SearchInput, Select, StatusBadge, Tabs } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';
import { fmtDateTime } from '../../utils/format';

export default function RegistrationsPage() {
  const [tab, setTab] = useState('list');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const list = useApi('/registrations', { params: { page, status: status || undefined, q: q || undefined, courseCode: courseCode || undefined }, enabled: tab === 'list' });
  const util = useApi('/registrations/utilisation', { enabled: tab === 'seats', poll: tab === 'seats' ? 15000 : undefined });

  return (
    <div className="space-y-6">
      <PageHeader title="Registrations" description="All registrations, waitlists and live seat utilisation." />
      <Tabs tabs={[{ value: 'list', label: 'Registrations' }, { value: 'seats', label: 'Seat utilisation' }]} value={tab} onChange={setTab} />
      {tab === 'list' ? (
        <Card>
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row">
            <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Student name or roll number" />
            <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="sm:w-44" aria-label="Status">
              <option value="">Any status</option>
              <option value="registered">Registered</option>
              <option value="waitlisted">Waitlisted</option>
              <option value="dropped">Dropped</option>
            </Select>
            <SearchInput value={courseCode} onChange={(v) => { setCourseCode(v); setPage(1); }} placeholder="Course code (exact)" />
          </div>
          {list.error ? (
            <div className="p-4"><ErrorState message={list.error} onRetry={list.reload} /></div>
          ) : (
            <DataTable
              loading={list.loading}
              rows={list.data}
              columns={[
                { key: 's', header: 'Student', render: (r) => <div><p className="font-medium">{r.student?.name}</p><p className="font-mono text-xs text-slate-500">{r.student?.rollNumber}</p></div> },
                { key: 'c', header: 'Course', render: (r) => `${r.course?.code} · ${r.course?.title}` },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                { key: 'q', header: 'Queue', render: (r) => r.queuePosition ?? '—' },
                { key: 'source', header: 'Source' },
                { key: 'createdAt', header: 'Created', render: (r) => fmtDateTime(r.createdAt) }
              ]}
            />
          )}
          <Pagination meta={list.meta} onPage={setPage} />
        </Card>
      ) : (
        <Card>
          <CardHeader title="Seat utilisation" subtitle="Refreshes every 15 seconds" />
          <DataTable
            loading={util.loading}
            rows={util.data}
            columns={[
              { key: 'code', header: 'Course', render: (c) => <span className="font-medium">{c.code} <span className="font-normal text-slate-500">{c.title}</span></span> },
              { key: 'semester', header: 'Sem' },
              { key: 'u', header: 'Utilisation', render: (c) => <div className="w-48"><p className="mb-1 text-xs">{c.enrolledCount}/{c.totalSeats} ({c.utilisation}%)</p><ProgressBar value={c.enrolledCount} max={c.totalSeats} tone="auto" /></div> },
              { key: 'waitlistCounter', header: 'Waitlist' }
            ]}
          />
        </Card>
      )}
    </div>
  );
}
