import { Eye, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, Button, Card, CardHeader, DataTable, EmptyState, ErrorState, Modal, PageHeader, PageSkeleton, Pagination, SearchInput, Select, StatCard } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';
import { fmtDateTime } from '../../utils/format';

export function AuditLogPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [outcome, setOutcome] = useState('');
  const [actor, setActor] = useState('');
  const [view, setView] = useState(null);
  const { data: actions } = useApi('/audit/actions');
  const { data, meta, loading, error, reload } = useApi('/audit', { params: { page, action: action || undefined, outcome: outcome || undefined, actor: actor || undefined } });

  return (
    <div className="space-y-6">
      <PageHeader title="Audit Logs" description="Append-only record of security-relevant actions. Records cannot be edited or deleted from any interface." />
      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row">
          <Select value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} className="sm:w-64" aria-label="Action">
            <option value="">All actions</option>
            {actions?.map((a) => <option key={a} value={a}>{a}</option>)}
          </Select>
          <Select value={outcome} onChange={(e) => { setOutcome(e.target.value); setPage(1); }} className="sm:w-40" aria-label="Outcome">
            <option value="">Any outcome</option>
            <option value="success">Success</option>
            <option value="failure">Failure</option>
          </Select>
          <SearchInput value={actor} onChange={(v) => { setActor(v); setPage(1); }} placeholder="Actor roll number (exact)" />
        </div>
        {error ? (
          <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>
        ) : (
          <DataTable
            loading={loading}
            rows={data}
            columns={[
              { key: 'createdAt', header: 'Time', render: (a) => <span className="text-xs">{fmtDateTime(a.createdAt)}</span> },
              { key: 'actorLabel', header: 'Actor', render: (a) => <span className="font-mono text-xs">{a.actorLabel ?? 'public'}{a.actorRole && <span className="ml-1 text-slate-400">({a.actorRole})</span>}</span> },
              { key: 'action', header: 'Action', render: (a) => <span className="font-medium">{a.action}</span> },
              { key: 'entity', header: 'Target', render: (a) => <span className="text-xs text-slate-500">{a.entityType ? `${a.entityType} ${a.entityId ?? ''}` : '—'}</span> },
              { key: 'outcome', header: 'Outcome', render: (a) => <Badge tone={a.outcome === 'success' ? 'green' : 'red'}>{a.outcome}</Badge> },
              { key: 'requestId', header: 'Request', render: (a) => <span className="font-mono text-[11px] text-slate-400">{a.requestId?.slice(0, 8)}</span> },
              { key: 'v', header: '', render: (a) => <Button size="sm" variant="ghost" icon={Eye} onClick={() => setView(a)} aria-label="View details" /> }
            ]}
          />
        )}
        <Pagination meta={meta} onPage={setPage} />
      </Card>
      <Modal open={Boolean(view)} onClose={() => setView(null)} title={view?.action} size="lg">
        {view && (
          <div className="space-y-3 text-sm">
            <p><strong>Time:</strong> {fmtDateTime(view.createdAt)} · <strong>IP:</strong> {view.ip ?? '—'} · <strong>Request ID:</strong> <span className="font-mono">{view.requestId}</span></p>
            {['previous', 'next', 'meta'].map((k) => view[k] && (
              <div key={k}>
                <p className="mb-1 text-xs font-semibold uppercase text-slate-500">{k === 'next' ? 'New values' : k === 'previous' ? 'Previous values' : 'Details'}</p>
                <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{JSON.stringify(view[k], null, 2)}</pre>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}

export function SecurityCenterPage() {
  const [hours, setHours] = useState(24);
  const { data, loading, error, reload } = useApi('/audit/security', { params: { hours }, poll: 30_000 });
  if (loading) return <PageSkeleton cards={3} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const high = data.findings.filter((f) => f.severity === 'high').length;
  return (
    <div className="space-y-6">
      <PageHeader title="Security Center" description="Suspicious-activity indicators derived from the audit log." actions={<Select value={hours} onChange={(e) => setHours(Number(e.target.value))} aria-label="Time window"><option value={1}>Last hour</option><option value={24}>Last 24 hours</option><option value={168}>Last 7 days</option></Select>} />
      <Alert tone="blue" icon={ShieldCheck}>{data.note}</Alert>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Findings" value={data.findings.length} icon={ShieldAlert} tone={data.findings.length ? 'amber' : 'green'} />
        <StatCard label="High severity" value={high} tone={high ? 'red' : 'green'} />
        <StatCard label="Failed actions" value={data.totals.failure ?? 0} hint={`${data.totals.success ?? 0} successful`} tone="slate" />
      </div>
      <Card>
        <CardHeader title="Flagged for review" />
        {data.findings.length ? (
          <DataTable
            rowKey={(f) => `${f.category}-${f.subject}`}
            rows={data.findings}
            columns={[
              { key: 'severity', header: 'Severity', render: (f) => <Badge tone={f.severity === 'high' ? 'red' : 'amber'}>{f.severity}</Badge> },
              { key: 'category', header: 'Category', render: (f) => <span className="font-medium">{f.category}</span> },
              { key: 'description', header: 'Description' },
              { key: 'ips', header: 'IPs', render: (f) => <span className="font-mono text-xs">{f.ips.join(', ') || '—'}</span> },
              { key: 'lastSeen', header: 'Last seen', render: (f) => fmtDateTime(f.lastSeen) }
            ]}
          />
        ) : (
          <EmptyState icon={ShieldCheck} title="No suspicious activity detected" description="Repeated failed logins, request bursts and unusual admin changes are flagged here." />
        )}
      </Card>
    </div>
  );
}
