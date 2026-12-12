import { Dices, Lock, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, CardHeader, DataTable, ErrorState, Field, Input, Modal, PageHeader, PageSkeleton, Select } from '../../components/common/ui';
import { useAction, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { fmtDateTime } from '../../utils/format';

export default function SettingsPage() {
  const { data, loading, error, reload } = useApi('/admin/windows');
  const [form, setForm] = useState(null);
  useEffect(() => data && setForm({ maxCreditHours: data.settings.maxCreditHours, allowDropAfterWindow: data.settings.allowDropAfterWindow }), [data]);
  const [save, pending] = useAction(() => api.patch('/admin/settings', { maxCreditHours: Number(form.maxCreditHours), allowDropAfterWindow: form.allowDropAfterWindow }), { success: 'Settings saved', onSuccess: () => reload() });

  if (loading || !form) return <PageSkeleton cards={0} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Institution-wide registration policy and the fair lottery." />
      <Card>
        <CardHeader title="Registration policy" icon={Lock} />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Default maximum credit hours" htmlFor="mc" hint="Used when a window has no specific limit (windows currently set their own limit)">
            <Input id="mc" type="number" min={1} max={30} value={form.maxCreditHours} onChange={(e) => setForm({ ...form, maxCreditHours: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium text-slate-700">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-700" checked={form.allowDropAfterWindow} onChange={(e) => setForm({ ...form, allowDropAfterWindow: e.target.checked })} />
            Allow students to drop courses after their window closes
          </label>
        </div>
        <div className="border-t border-slate-100 px-5 py-3"><Button onClick={save} loading={pending}>Save settings</Button></div>
      </Card>
      <LotteryPanel />
    </div>
  );
}

function LotteryPanel() {
  const runs = useApi('/admin/lottery');
  const courses = useApi('/courses/admin', { params: { limit: 100 } });
  const [courseId, setCourseId] = useState('');
  const [view, setView] = useState(null);
  const [verify, setVerify] = useState(null);
  const [commit, committing] = useAction(() => api.post(`/admin/lottery/${courseId}/commit`), { success: (r) => `Committed. Published seed hash ${r.data.data.seedCommitment.slice(0, 16)}…`, onSuccess: () => runs.reload() });
  const [draw, drawing] = useAction(() => api.post(`/admin/lottery/${courseId}/draw`), { success: (r) => `Drawn: ${r.data.data.winners.length} seat(s) allocated`, onSuccess: () => runs.reload() });
  const check = async (run) => setVerify({ id: run.id, ...(await api.get(`/analytics/lottery/${run.id}/verify`)).data.data });

  return (
    <Card>
      <CardHeader title="Fair lottery allocation" subtitle="Optional mode, set per semester on the Registration Windows page" icon={Dices} />
      <div className="space-y-4 p-5">
        <Alert tone="blue" icon={ShieldCheck}>
          1) Switch a semester window to <strong>lottery</strong> mode; students submit preferences while it is open. 2) Close the window. 3) <strong>Commit</strong>: the server generates a secret random seed and publishes only its SHA-256 hash, so it cannot be chosen after seeing entrants. 4) <strong>Draw</strong>: eligible entrants (sorted) are shuffled deterministically from the seed, seats are allocated, the rest are waitlisted, and the seed is revealed so anyone can re-run the draw. A course can be drawn only once.
        </Alert>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label="Course" htmlFor="lc">
            <Select id="lc" value={courseId} onChange={(e) => setCourseId(e.target.value)} className="sm:w-72">
              <option value="">Select course…</option>
              {courses.data?.map((c) => <option key={c._id} value={c._id}>{c.code} · Sem {c.semester}</option>)}
            </Select>
          </Field>
          <Button variant="secondary" onClick={commit} loading={committing} disabled={!courseId}>1. Commit seed</Button>
          <Button onClick={draw} loading={drawing} disabled={!courseId}>2. Draw</Button>
        </div>
        <DataTable
          rows={runs.data}
          empty="No lottery runs"
          columns={[
            { key: 'c', header: 'Course', render: (r) => r.course?.code },
            { key: 'status', header: 'Status', render: (r) => <Badge tone={r.status === 'drawn' ? 'green' : 'amber'}>{r.status}</Badge> },
            { key: 'seedCommitment', header: 'Seed hash', render: (r) => <span className="font-mono text-xs">{r.seedCommitment.slice(0, 16)}…</span> },
            { key: 'n', header: 'Entrants / winners', render: (r) => (r.status === 'drawn' ? `${r.entrants.length} / ${r.winners.length}` : '—') },
            { key: 'drawnAt', header: 'Drawn', render: (r) => fmtDateTime(r.drawnAt) },
            { key: 'a', header: '', render: (r) => r.status === 'drawn' && <div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => setView(r)}>Details</Button><Button size="sm" variant="ghost" onClick={() => check(r)}>Verify</Button></div> }
          ]}
        />
        {verify && <Alert tone={verify.valid ? 'green' : 'red'}>Independent re-computation: seed matches commitment {verify.commitmentOk ? '✓' : '✗'}, shuffle order reproduced {verify.orderOk ? '✓' : '✗'}.</Alert>}
      </div>
      <Modal open={Boolean(view)} onClose={() => setView(null)} title={`Lottery · ${view?.course?.code}`} size="lg">
        {view && (
          <div className="space-y-3 text-sm">
            <p><strong>Seed (revealed):</strong> <span className="break-all font-mono text-xs">{view.seed}</span></p>
            <p><strong>Seed hash:</strong> <span className="break-all font-mono text-xs">{view.seedCommitment}</span></p>
            <p><strong>Seats available:</strong> {view.seatsAvailable}</p>
            <p><strong>Draw order:</strong> {view.order.join(', ') || '—'}</p>
            <p><strong>Winners:</strong> {view.winners.join(', ') || '—'}</p>
            <p><strong>Waitlisted:</strong> {view.waitlisted.join(', ') || '—'}</p>
          </div>
        )}
      </Modal>
    </Card>
  );
}
