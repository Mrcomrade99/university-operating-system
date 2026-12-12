import { Ban, Download } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, ConfirmDialog, DataTable, ErrorState, Field, PageHeader, Pagination, SearchInput, StatCard, StatusBadge, Tabs, Textarea } from '../../components/common/ui';
import ChallanVerifier from '../../components/forms/ChallanVerifier';
import { useAction, useApi } from '../../hooks/useApi';
import { api, download } from '../../services/api';
import { fmtDate, fmtDateTime, pkr } from '../../utils/format';

export default function AdminFeesPage() {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [reject, setReject] = useState(null);
  const [reason, setReason] = useState('');
  const { data: summary, reload: reloadSummary } = useApi('/fees/summary');
  const { data, meta, loading, error, reload } = useApi('/challans', { params: { status: status || undefined, q: q || undefined, page } });
  const [doReject, rejecting] = useAction(() => api.patch(`/challans/${reject._id}/reject`, { reason }), {
    success: 'Challan rejected and student notified',
    onSuccess: () => { setReject(null); setReason(''); reload(); reloadSummary(); }
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Fee Management" description="Search challans, review payments and export reports." actions={<Button variant="secondary" icon={Download} onClick={() => download(`/fees/report.csv${status ? `?status=${status}` : ''}`, `fee-report-${status || 'all'}.csv`)}>Export CSV</Button>} />
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="Collected" value={pkr(summary?.collected)} tone="green" loading={!summary} />
        <StatCard label="Paid" value={summary?.paid} tone="green" loading={!summary} />
        <StatCard label="Unpaid" value={summary?.generated} tone="amber" loading={!summary} />
        <StatCard label="Rejected" value={summary?.rejected} tone="red" loading={!summary} />
      </div>
      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Challan, roll number or name" />
        </div>
        <div className="px-4 pt-3">
          <Tabs tabs={[{ value: '', label: 'All' }, { value: 'paid', label: 'Paid' }, { value: 'generated', label: 'Unpaid' }, { value: 'rejected', label: 'Rejected' }]} value={status} onChange={(v) => { setStatus(v); setPage(1); }} />
        </div>
        {error ? (
          <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>
        ) : (
          <DataTable
            loading={loading}
            rows={data}
            columns={[
              { key: 'challanNumber', header: 'Challan', render: (c) => <span className="font-mono text-xs">{c.challanNumber}</span> },
              { key: 's', header: 'Student', render: (c) => <div><p className="font-medium">{c.student?.name}</p><p className="font-mono text-xs text-slate-500">{c.student?.rollNumber}</p></div> },
              { key: 'amount', header: 'Amount', render: (c) => <div>{pkr(c.amount)}{c.payableAmount !== c.amount && <p className="text-xs text-emerald-700">Payable {pkr(c.payableAmount)}</p>}</div> },
              { key: 'dueDate', header: 'Due', render: (c) => fmtDate(c.dueDate) },
              { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
              { key: 'paidAt', header: 'Paid', render: (c) => <div className="text-xs">{fmtDateTime(c.paidAt)}<p className="text-slate-400">{c.paymentReference}</p></div> },
              { key: 'a', header: '', render: (c) => c.status === 'generated' && <Button size="sm" variant="ghost" icon={Ban} onClick={() => setReject(c)}>Reject</Button> }
            ]}
          />
        )}
        <Pagination meta={meta} onPage={setPage} />
      </Card>
      <ConfirmDialog open={Boolean(reject)} onClose={() => setReject(null)} onConfirm={doReject} loading={rejecting} tone="danger" title={`Reject ${reject?.challanNumber}?`} confirmLabel="Reject challan" message="The student will be notified and will not be able to pay this challan or register.">
        <div className="mt-3">
          <Field label="Reason" htmlFor="rr" required hint="At least 5 characters">
            <Textarea id="rr" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
      </ConfirmDialog>
    </div>
  );
}

export function AdminVerifyPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Challan Verification" description="Same check as the public verification page; every lookup is recorded in the audit log." />
      <Card className="p-6">
        <ChallanVerifier />
      </Card>
    </div>
  );
}
