import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, CardHeader, DataTable, Field, Input, Modal, PageHeader, Pagination, Select, StatusBadge, Tabs, Textarea } from '../../components/common/ui';
import { useAction, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { fmtDate, pkr } from '../../utils/format';

export default function ScholarshipsAdminPage() {
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [decide, setDecide] = useState(null);
  const [create, setCreate] = useState(false);
  const schemes = useApi('/scholarships');
  const apps = useApi('/scholarships/applications', { params: { status, page } });

  return (
    <div className="space-y-6">
      <PageHeader title="Scholarships" description="Approvals create a traceable adjustment on the student's challan; the original amount is kept." actions={<Button icon={Plus} onClick={() => setCreate(true)}>New scholarship</Button>} />
      <Card>
        <CardHeader title="Schemes" />
        <DataTable
          rows={schemes.data}
          loading={schemes.loading}
          columns={[
            { key: 'name', header: 'Name', render: (s) => <span className="font-medium">{s.name}</span> },
            { key: 'award', header: 'Award', render: (s) => (s.percentage ? `${s.percentage}%` : pkr(s.amount)) },
            { key: 'minCgpa', header: 'Min CGPA', render: (s) => s.minCgpa ?? '—' },
            { key: 'deadline', header: 'Deadline', render: (s) => fmtDate(s.deadline) },
            { key: 'isActive', header: 'Status', render: (s) => <Badge tone={s.isActive ? 'green' : 'slate'}>{s.isActive ? 'Open' : 'Closed'}</Badge> }
          ]}
        />
      </Card>
      <Card>
        <CardHeader title="Applications" />
        <div className="px-4 pt-3">
          <Tabs tabs={[{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }]} value={status} onChange={(v) => { setStatus(v); setPage(1); }} />
        </div>
        <DataTable
          loading={apps.loading}
          rows={apps.data}
          empty="No applications"
          columns={[
            { key: 's', header: 'Student', render: (a) => <span><span className="font-mono text-xs">{a.student?.rollNumber}</span> {a.student?.name}</span> },
            { key: 'sch', header: 'Scholarship', render: (a) => a.scholarship?.name },
            { key: 'inc', header: 'Family income', render: (a) => pkr(a.monthlyFamilyIncome) },
            { key: 'dep', header: 'Dependents', render: (a) => a.dependents ?? '—' },
            { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} /> },
            { key: 'award', header: 'Awarded', render: (a) => (a.awardedAmount ? pkr(a.awardedAmount) : '—') },
            { key: 'a', header: '', render: (a) => a.status === 'pending' && <Button size="sm" onClick={() => setDecide(a)}>Review</Button> }
          ]}
        />
        <Pagination meta={apps.meta} onPage={setPage} />
      </Card>
      {decide && <DecisionModal app={decide} onClose={() => setDecide(null)} onDone={() => { setDecide(null); apps.reload(); }} />}
      {create && <SchemeModal onClose={() => setCreate(false)} onDone={() => { setCreate(false); schemes.reload(); }} />}
    </div>
  );
}

function DecisionModal({ app, onClose, onDone }) {
  const [decision, setDecision] = useState('approved');
  const [awardedAmount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [save, pending] = useAction(() => api.patch(`/scholarships/applications/${app._id}/decision`, { decision, note, ...(awardedAmount ? { awardedAmount: Number(awardedAmount) } : {}) }), {
    success: (r) => (r.data.data.adjustment ? `Approved — challan ${r.data.data.adjustment.challan} adjusted by ${pkr(r.data.data.adjustment.amount)}` : 'Decision recorded'),
    onSuccess: onDone
  });
  return (
    <Modal open onClose={onClose} title={`Review: ${app.student?.name}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={pending} variant={decision === 'approved' ? 'success' : 'danger'}>Record decision</Button></>}>
      <div className="space-y-4">
        <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{app.statement}</div>
        <Field label="Decision" htmlFor="d"><Select id="d" value={decision} onChange={(e) => setDecision(e.target.value)}><option value="approved">Approve</option><option value="rejected">Reject</option></Select></Field>
        {decision === 'approved' && <Field label="Awarded amount (PKR)" htmlFor="amt" hint={`Leave empty to use the scheme default (${app.scholarship?.percentage ? `${app.scholarship.percentage}%` : pkr(app.scholarship?.amount)})`}><Input id="amt" type="number" value={awardedAmount} onChange={(e) => setAmount(e.target.value)} /></Field>}
        <Field label="Note to student" htmlFor="n"><Textarea id="n" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function SchemeModal({ onClose, onDone }) {
  const [f, setF] = useState({ name: '', description: '', amount: 0, percentage: '', minCgpa: '' });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [save, pending] = useAction(() => api.post('/scholarships', { name: f.name, description: f.description, amount: Number(f.amount) || 0, percentage: f.percentage === '' ? null : Number(f.percentage), minCgpa: f.minCgpa === '' ? null : Number(f.minCgpa) }), { success: 'Scholarship created', onSuccess: onDone });
  return (
    <Modal open onClose={onClose} title="New scholarship" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={pending} disabled={f.name.trim().length < 3}>Create</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Name" htmlFor="nm" required><Input id="nm" value={f.name} onChange={set('name')} /></Field></div>
        <Field label="Fixed amount (PKR)" htmlFor="am"><Input id="am" type="number" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Or % of fee" htmlFor="pc"><Input id="pc" type="number" value={f.percentage} onChange={set('percentage')} /></Field>
        <Field label="Minimum CGPA" htmlFor="mc"><Input id="mc" type="number" step="0.01" value={f.minCgpa} onChange={set('minCgpa')} /></Field>
        <div className="sm:col-span-2"><Field label="Description" htmlFor="ds"><Textarea id="ds" rows={2} value={f.description} onChange={set('description')} /></Field></div>
      </div>
    </Modal>
  );
}
