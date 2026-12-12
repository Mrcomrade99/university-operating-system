import { Clock, Pencil, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, Button, Card, CardHeader, DataTable, ErrorState, Field, Input, Modal, PageHeader, PageSkeleton, Pagination, SearchInput, Select, Tabs } from '../../components/common/ui';
import { useAuth } from '../../context/AuthContext';
import { useAction, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { fmtDateTime, fromLocalInput, toLocalInput } from '../../utils/format';

export default function WindowsPage() {
  const { data, loading, error, reload } = useApi('/admin/windows');
  const { refreshMe } = useAuth();
  const [tab, setTab] = useState('windows');
  const [edit, setEdit] = useState(null);
  const [clock, setClock] = useState('');
  const [setClockReq, clockPending] = useAction((value) => api.put('/admin/registration-clock', { clock: value }), {
    success: (r) => (r.data.data.simulated ? 'Registration clock set' : 'Registration clock cleared — using real time'),
    onSuccess: () => { reload(); refreshMe(); }
  });

  if (loading) return <PageSkeleton cards={0} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Registration Windows" description="Configure semester windows, credit limits, allocation mode and staggered slots. All changes are audited." />
      <Card>
        <CardHeader title="Registration clock" subtitle="The dataset's windows and slots are in January 2027. Pin a simulated time to demonstrate window and slot enforcement. Exams and payments always use real time." icon={Clock} />
        <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-end">
          <Field label="Simulated date & time (PKT)" htmlFor="clk">
            <Input id="clk" type="datetime-local" value={clock || toLocalInput(data.clock.simulated ? data.clock.now : null)} onChange={(e) => setClock(e.target.value)} />
          </Field>
          <Button onClick={() => setClockReq(fromLocalInput(clock || toLocalInput(data.clock.now)))} loading={clockPending}>Set clock</Button>
          <Button variant="secondary" onClick={() => setClockReq('2027-01-06T09:20:00+05:00')}>Demo: 6 Jan 09:20</Button>
          <Button variant="ghost" icon={RotateCcw} onClick={() => { setClock(''); setClockReq(null); }} disabled={!data.clock.simulated}>Use real time</Button>
        </div>
        <div className="px-5 pb-5">
          <Alert tone={data.clock.simulated ? 'amber' : 'blue'}>{data.clock.simulated ? `Simulated: ${fmtDateTime(data.clock.now)}. All users see a banner while this is active.` : `Real time: ${fmtDateTime(data.clock.now)}`}</Alert>
        </div>
      </Card>

      <Tabs tabs={[{ value: 'windows', label: 'Semester windows' }, { value: 'slots', label: 'Student slots' }]} value={tab} onChange={setTab} />
      {tab === 'windows' ? (
        <Card>
          <DataTable
            rows={data.windows}
            columns={[
              { key: 'semester', header: 'Semester', render: (w) => <span className="font-semibold">Semester {w.semester}</span> },
              { key: 'opensAt', header: 'Opens', render: (w) => fmtDateTime(w.opensAt) },
              { key: 'closesAt', header: 'Closes', render: (w) => fmtDateTime(w.closesAt) },
              { key: 'isOpen', header: 'Switch', render: (w) => <Badge tone={w.isOpen ? 'green' : 'slate'}>{w.isOpen ? 'Enabled' : 'Closed'}</Badge> },
              { key: 'live', header: 'Live now', render: (w) => { const n = new Date(data.clock.now); const live = w.isOpen && n >= new Date(w.opensAt) && n <= new Date(w.closesAt); return <Badge tone={live ? 'green' : 'slate'}>{live ? 'Open' : 'No'}</Badge>; } },
              { key: 'maxCreditHours', header: 'Max credits' },
              { key: 'mode', header: 'Mode', render: (w) => <Badge tone={w.mode === 'lottery' ? 'purple' : 'blue'}>{w.mode}</Badge> },
              { key: 'a', header: '', render: (w) => <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEdit(w)}>Edit</Button> }
            ]}
          />
        </Card>
      ) : (
        <SlotsTable />
      )}
      {edit && <WindowForm w={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

function WindowForm({ w, onClose, onSaved }) {
  const [form, setForm] = useState({ opensAt: toLocalInput(w.opensAt), closesAt: toLocalInput(w.closesAt), isOpen: w.isOpen, maxCreditHours: w.maxCreditHours, mode: w.mode });
  const [save, pending] = useAction(() => api.patch(`/admin/windows/${w._id}`, { ...form, opensAt: fromLocalInput(form.opensAt), closesAt: fromLocalInput(form.closesAt), maxCreditHours: Number(form.maxCreditHours) }), { success: 'Window updated', onSuccess: onSaved });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  return (
    <Modal open onClose={onClose} title={`Semester ${w.semester} window`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={pending}>Save</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Opens (PKT)" htmlFor="o"><Input id="o" type="datetime-local" value={form.opensAt} onChange={set('opensAt')} /></Field>
        <Field label="Closes (PKT)" htmlFor="c"><Input id="c" type="datetime-local" value={form.closesAt} onChange={set('closesAt')} /></Field>
        <Field label="Maximum credit hours" htmlFor="m"><Input id="m" type="number" min={1} max={30} value={form.maxCreditHours} onChange={set('maxCreditHours')} /></Field>
        <Field label="Allocation mode" htmlFor="md" hint="Lottery: students submit preferences, seats drawn after the window closes">
          <Select id="md" value={form.mode} onChange={set('mode')}>
            <option value="immediate">Immediate (slot-based)</option>
            <option value="lottery">Fair lottery</option>
          </Select>
        </Field>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700 sm:col-span-2">
          <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-700" checked={form.isOpen} onChange={set('isOpen')} /> Registration enabled (master switch)
        </label>
      </div>
    </Modal>
  );
}

function SlotsTable() {
  const [page, setPage] = useState(1);
  const [semester, setSemester] = useState('');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const { data, meta, loading, reload } = useApi('/admin/slots', { params: { page, semester: semester || undefined, q: q || undefined } });
  const [save, pending] = useAction(() => api.patch(`/admin/slots/${edit._id}`, { slotStart: fromLocalInput(edit.start), slotEnd: fromLocalInput(edit.end) }), { success: 'Slot updated', onSuccess: () => { setEdit(null); reload(); } });
  return (
    <Card>
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row">
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Roll number" />
        <Select value={semester} onChange={(e) => { setSemester(e.target.value); setPage(1); }} className="sm:w-40" aria-label="Semester">
          <option value="">All semesters</option>
          {[2, 4, 6, 8].map((s) => <option key={s} value={s}>Semester {s}</option>)}
        </Select>
      </div>
      <DataTable
        loading={loading}
        rows={data}
        columns={[
          { key: 'r', header: 'Student', render: (s) => <span><span className="font-mono text-xs">{s.student?.rollNumber}</span> <span className="text-slate-500">{s.student?.name}</span></span> },
          { key: 'semester', header: 'Sem' },
          { key: 'slotStart', header: 'Slot start', render: (s) => fmtDateTime(s.slotStart) },
          { key: 'slotEnd', header: 'Priority until', render: (s) => fmtDateTime(s.slotEnd) },
          { key: 'a', header: '', render: (s) => <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEdit({ ...s, start: toLocalInput(s.slotStart), end: toLocalInput(s.slotEnd) })}>Edit</Button> }
        ]}
      />
      <Pagination meta={meta} onPage={setPage} />
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={`Slot · ${edit.student?.rollNumber}`} size="sm" footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save} loading={pending}>Save</Button></>}>
          <div className="space-y-4">
            <Field label="Start" htmlFor="ss"><Input id="ss" type="datetime-local" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} /></Field>
            <Field label="Priority until" htmlFor="se"><Input id="se" type="datetime-local" value={edit.end} onChange={(e) => setEdit({ ...edit, end: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </Card>
  );
}
