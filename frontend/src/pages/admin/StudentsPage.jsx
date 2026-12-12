import { Flag, UserX } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, DataTable, ErrorState, Field, Modal, PageHeader, Pagination, SearchInput, Select, Skeleton, StatusBadge, Tabs, Textarea } from '../../components/common/ui';
import { useAction, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { fmtDate, fmtDateTime, gpa } from '../../utils/format';

export function UserDirectory({ role }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [semester, setSemester] = useState('');
  const [feeStatus, setFeeStatus] = useState('');
  const [selected, setSelected] = useState(null);
  const { data, meta, loading, error, reload } = useApi('/users', { params: { role, page, q: q || undefined, semester: semester || undefined, feeStatus: feeStatus || undefined } });

  return (
    <div className="space-y-6">
      <PageHeader title={role === 'student' ? 'Students' : 'Teachers'} description={role === 'student' ? 'Search students and review academic, fee and registration records.' : 'Teaching staff accounts.'} />
      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row">
          <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Name, roll number or email" />
          {role === 'student' && (
            <>
              <Select value={semester} onChange={(e) => { setSemester(e.target.value); setPage(1); }} className="sm:w-40" aria-label="Semester">
                <option value="">All semesters</option>
                {[2, 4, 6, 8].map((s) => <option key={s} value={s}>Semester {s}</option>)}
              </Select>
              <Select value={feeStatus} onChange={(e) => { setFeeStatus(e.target.value); setPage(1); }} className="sm:w-44" aria-label="Fee status">
                <option value="">Any fee status</option>
                <option value="paid">Paid</option>
                <option value="generated">Unpaid</option>
                <option value="rejected">Rejected</option>
                <option value="defaulter">Defaulters</option>
              </Select>
            </>
          )}
        </div>
        {error ? (
          <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>
        ) : (
          <DataTable
            loading={loading}
            rows={data}
            onRowClick={role === 'student' ? (u) => setSelected(u._id) : undefined}
            columns={[
              { key: 'rollNumber', header: 'Roll number', render: (u) => <span className="font-mono text-xs">{u.rollNumber}</span> },
              { key: 'name', header: 'Name', render: (u) => <span className="font-medium text-slate-900">{u.name}</span> },
              { key: 'email', header: 'Email', render: (u) => <span className="text-xs text-slate-500">{u.email}</span> },
              ...(role === 'student'
                ? [
                    { key: 'program', header: 'Program', render: (u) => `${u.program} · S${u.semester}` },
                    { key: 'fee', header: 'Fee', render: (u) => <div className="flex gap-1">{u.challanStatus && <StatusBadge status={u.challanStatus} />}{u.feeDefaulter && <Badge tone="red">Defaulter</Badge>}</div> },
                    { key: 'cr', header: 'Credits', render: (u) => u.registeredCredits }
                  ]
                : [{ key: 'department', header: 'Department' }]),
              { key: 'active', header: 'Account', render: (u) => <Badge tone={u.isActive ? 'green' : 'slate'}>{u.isActive ? 'Active' : 'Inactive'}</Badge> }
            ]}
          />
        )}
        <Pagination meta={meta} onPage={setPage} />
      </Card>
      {selected && <StudentProfileModal id={selected} onClose={() => setSelected(null)} onChanged={reload} />}
    </div>
  );
}

function StudentProfileModal({ id, onClose, onChanged }) {
  const { data, loading, reload } = useApi(`/users/${id}`);
  const [tab, setTab] = useState('overview');
  const [action, setAction] = useState(null); // 'defaulter' | 'active'
  const [reason, setReason] = useState('');
  const [run, pending] = useAction(
    () =>
      action === 'defaulter'
        ? api.patch(`/users/${id}/fee-defaulter`, { feeDefaulter: !data.user.feeDefaulter, reason })
        : api.patch(`/users/${id}/active`, { isActive: !data.user.isActive, reason }),
    { success: 'Saved and recorded in the audit log', onSuccess: () => { setAction(null); setReason(''); reload(); onChanged(); } }
  );

  return (
    <Modal open onClose={onClose} title={data ? `${data.user.name} · ${data.user.rollNumber}` : 'Student'} size="xl">
      {loading || !data ? (
        <div className="space-y-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-6" />)}</div>
      ) : (
        <div>
          <div className="mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><p className="text-xs uppercase text-slate-500">Program</p><p className="font-medium">{data.user.program} · S{data.user.semester}</p></div>
            <div><p className="text-xs uppercase text-slate-500">CGPA</p><p className="font-medium">{gpa(data.academic.cgpa)} ({data.academic.totalCredits} cr)</p></div>
            <div><p className="text-xs uppercase text-slate-500">Slot</p><p className="font-medium">{data.slot ? fmtDateTime(data.slot.slotStart) : '—'}</p></div>
            <div className="flex flex-wrap gap-1">{data.user.feeDefaulter && <Badge tone="red">Defaulter</Badge>}<Badge tone={data.user.isActive ? 'green' : 'slate'}>{data.user.isActive ? 'Active' : 'Inactive'}</Badge></div>
          </div>
          <Tabs tabs={[{ value: 'overview', label: 'Fees' }, { value: 'reg', label: 'Registrations', count: data.registrations.length }, { value: 'res', label: 'Academic history', count: data.results.length }]} value={tab} onChange={setTab} />
          {tab === 'overview' && (
            <DataTable rows={data.challans} columns={[{ key: 'challanNumber', header: 'Challan' }, { key: 'term', header: 'Term' }, { key: 'amount', header: 'Amount' }, { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> }, { key: 'paidAt', header: 'Paid', render: (c) => fmtDate(c.paidAt) }]} />
          )}
          {tab === 'reg' && (
            <DataTable rows={data.registrations} columns={[{ key: 'c', header: 'Course', render: (r) => `${r.course.code} ${r.course.title}` }, { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> }, { key: 'q', header: 'Queue', render: (r) => r.queuePosition ?? '—' }, { key: 'source', header: 'Source' }, { key: 'createdAt', header: 'Date', render: (r) => fmtDateTime(r.createdAt) }]} />
          )}
          {tab === 'res' && (
            <div className="max-h-80 overflow-y-auto">
              <DataTable rows={data.results} columns={[{ key: 'semester', header: 'Sem' }, { key: 'courseCode', header: 'Course' }, { key: 'creditHours', header: 'Cr' }, { key: 'marks', header: 'Marks' }, { key: 'grade', header: 'Grade' }, { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> }]} />
            </div>
          )}
          <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <Button variant="secondary" icon={Flag} onClick={() => setAction('defaulter')}>{data.user.feeDefaulter ? 'Clear defaulter flag' : 'Mark as fee defaulter'}</Button>
            <Button variant="secondary" icon={UserX} onClick={() => setAction('active')}>{data.user.isActive ? 'Deactivate account' : 'Reactivate account'}</Button>
          </div>
          {action && (
            <div className="mt-4 space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
              <Field label="Reason (recorded in the audit log)" htmlFor="reason" required hint="At least 5 characters">
                <Textarea id="reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <div className="flex gap-2">
                <Button onClick={run} loading={pending} disabled={reason.trim().length < 5}>Confirm</Button>
                <Button variant="ghost" onClick={() => setAction(null)}>Cancel</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

export default function StudentsPage() {
  return <UserDirectory role="student" />;
}
export function TeachersPage() {
  return <UserDirectory role="teacher" />;
}
