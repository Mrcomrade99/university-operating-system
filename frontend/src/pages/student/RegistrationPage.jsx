import { AlertCircle, CheckCircle2, Clock, ListPlus, RefreshCw, Ticket } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert, Badge, Button, Card, CardHeader, ConfirmDialog, DataTable, ErrorState, PageHeader, PageSkeleton, ProgressBar, Tabs } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';
import { api, errorCode, errorMessage, errorReasons } from '../../services/api';
import { fmtDateTime } from '../../utils/format';

export default function RegistrationPage() {
  const { data, loading, error, reload } = useApi('/courses', { poll: 15_000 });
  const { data: prefs, reload: reloadPrefs } = useApi('/registrations/preferences');
  const [tab, setTab] = useState('mine');
  const [pending, setPending] = useState(null); // course code being processed
  const [confirm, setConfirm] = useState(null); // { course, waitlist }
  const [blocked, setBlocked] = useState(null); // { code, reasons }

  if (loading) return <PageSkeleton cards={0} rows={8} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  const lottery = data.general.window?.mode === 'lottery';
  const courses = tab === 'mine' ? data.courses.filter((c) => c.forMySemester) : data.courses;
  const prefSet = new Set((prefs ?? []).map((p) => p.course.code));

  const submit = async ({ course, waitlist }) => {
    setPending(course.code);
    try {
      const res = await api.post('/registrations', { courseCode: course.code, joinWaitlist: waitlist });
      const out = res.data.data;
      toast.success(out.status === 'registered' ? `Registered in ${course.code}` : `Added to the ${course.code} waitlist at position ${out.queuePosition}`);
      setConfirm(null);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'COURSE_FULL') {
        setConfirm({ course, waitlist: true, full: true });
      } else if (code === 'NOT_ELIGIBLE') {
        setConfirm(null);
        setBlocked({ code: course.code, reasons: errorReasons(err) });
      } else {
        toast.error(errorMessage(err));
        setConfirm(null);
      }
    } finally {
      setPending(null);
      reload({ silent: true });
    }
  };

  const togglePref = async (course) => {
    try {
      if (prefSet.has(course.code)) await api.delete(`/registrations/preferences/${course.code}`);
      else await api.post('/registrations/preferences', { courseCode: course.code });
      toast.success(prefSet.has(course.code) ? 'Preference withdrawn' : 'Preference submitted');
      reloadPrefs();
    } catch (err) {
      const r = errorReasons(err);
      toast.error(r[0]?.message ?? errorMessage(err));
    }
  };

  const columns = [
    {
      key: 'code',
      header: 'Course',
      render: (c) => (
        <div>
          <p className="font-medium text-slate-900">{c.code}</p>
          <p className="text-xs text-slate-500">{c.title}</p>
        </div>
      )
    },
    { key: 'creditHours', header: 'Credits', className: 'text-center' },
    { key: 'semester', header: 'Sem', className: 'text-center' },
    {
      key: 'seats',
      header: 'Seats',
      render: (c) => (
        <div className="w-36">
          <div className="mb-1 flex justify-between text-xs">
            <span className="text-slate-500">
              {c.occupiedSeats}/{c.totalSeats} taken
            </span>
            <span className={c.remainingSeats ? 'font-medium text-emerald-700' : 'font-medium text-red-600'}>{c.remainingSeats ? `${c.remainingSeats} left` : 'Full'}</span>
          </div>
          <ProgressBar value={c.occupiedSeats} max={c.totalSeats} tone="auto" />
          {c.waitlistLength > 0 && <p className="mt-1 text-[11px] text-amber-700">{c.waitlistLength} waitlisted</p>}
        </div>
      )
    },
    { key: 'prereq', header: 'Prerequisites', render: (c) => (c.prerequisites?.length ? c.prerequisites.join(', ') : <span className="text-slate-400">None</span>) },
    {
      key: 'status',
      header: 'Status',
      render: (c) =>
        c.myStatus === 'registered' ? (
          <Badge tone="green"><CheckCircle2 className="h-3 w-3" /> Registered</Badge>
        ) : c.myStatus === 'waitlisted' ? (
          <Badge tone="amber">Waitlist #{c.myQueuePosition}</Badge>
        ) : lottery && prefSet.has(c.code) ? (
          <Badge tone="blue">Preference submitted</Badge>
        ) : (
          <span className="text-xs text-slate-400">Not registered</span>
        )
    },
    {
      key: 'action',
      header: '',
      className: 'text-right',
      render: (c) => {
        if (c.myStatus || !c.forMySemester) return null;
        if (lottery) return <Button size="sm" variant={prefSet.has(c.code) ? 'secondary' : 'primary'} icon={Ticket} onClick={() => togglePref(c)}>{prefSet.has(c.code) ? 'Withdraw' : 'Add preference'}</Button>;
        return c.remainingSeats > 0 ? (
          <Button size="sm" loading={pending === c.code} onClick={() => setConfirm({ course: c, waitlist: false })}>Register</Button>
        ) : (
          <Button size="sm" variant="secondary" icon={ListPlus} loading={pending === c.code} onClick={() => setConfirm({ course: c, waitlist: true, full: true })}>Join waitlist</Button>
        );
      }
    }
  ];

  const g = data.general;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Course Registration"
        description="Seat counts are live and refresh automatically. Seats are allocated by the server; you cannot lose a confirmed seat by refreshing."
        actions={<Button variant="secondary" icon={RefreshCw} onClick={() => reload()}>Refresh</Button>}
      />

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs font-medium uppercase text-slate-500">Eligibility</p>
          <p className={`mt-1 flex items-center gap-2 font-semibold ${g.eligible ? 'text-emerald-700' : 'text-amber-700'}`}>
            {g.eligible ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />} {g.eligible ? 'You can register' : 'Registration blocked'}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase text-slate-500">Your slot</p>
          <p className="mt-1 flex items-center gap-2 font-semibold text-slate-900">
            <Clock className="h-4 w-4 text-brand-600" /> {g.slot ? fmtDateTime(g.slot.slotStart) : 'Not assigned'}
          </p>
          {g.window && <p className="text-xs text-slate-500">Window closes {fmtDateTime(g.window.closesAt)}</p>}
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase text-slate-500">Credit load</p>
          <p className="mt-1 font-semibold text-slate-900">
            {data.student.registeredCredits} / {data.student.maxCredits} credit hours
          </p>
          <div className="mt-2">
            <ProgressBar value={data.student.registeredCredits} max={data.student.maxCredits} tone="auto" />
          </div>
        </Card>
      </div>

      {!g.eligible && (
        <Alert tone="amber" title="Why you cannot register right now">
          <ul className="list-inside list-disc">
            {g.reasons.map((r) => (
              <li key={r.code}>{r.message}</li>
            ))}
          </ul>
        </Alert>
      )}
      {lottery && (
        <Alert tone="blue" icon={Ticket} title="Fair lottery mode">
          This semester uses lottery allocation. Submit preferences while the window is open. After it closes, seats are drawn with a published, reproducible random seed, and unsuccessful students join the waitlist. This is different from first-come registration.
        </Alert>
      )}

      <Card>
        <CardHeader title="Courses offered" subtitle={data.clock.simulated ? `Evaluated at demo time ${fmtDateTime(data.clock.now)}` : undefined} />
        <div className="px-5 pt-3">
          <Tabs tabs={[{ value: 'mine', label: `Semester ${data.student.semester}`, count: data.courses.filter((c) => c.forMySemester).length }, { value: 'all', label: 'All courses', count: data.courses.length }]} value={tab} onChange={setTab} />
        </div>
        <DataTable columns={columns} rows={courses} rowKey={(c) => c.id} empty="No courses offered" />
      </Card>

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => submit(confirm)}
        loading={Boolean(pending)}
        title={confirm?.waitlist ? `Join ${confirm?.course.code} waitlist?` : `Register for ${confirm?.course.code}?`}
        confirmLabel={confirm?.waitlist ? 'Join waitlist' : 'Register'}
        message={
          confirm?.waitlist
            ? `${confirm?.course.code} is full. You will get a queue position and be registered automatically if a seat opens and you are still eligible.`
            : `${confirm?.course.title} · ${confirm?.course.creditHours} credit hours. Your seat is confirmed only after the server responds.`
        }
      />
      <ConfirmDialog open={Boolean(blocked)} onClose={() => setBlocked(null)} onConfirm={() => setBlocked(null)} title={`Cannot register for ${blocked?.code}`} confirmLabel="OK" message="The server rejected this registration for the following reasons:">
        <ul className="mt-3 space-y-1.5 text-sm text-slate-700">
          {blocked?.reasons.map((r) => (
            <li key={r.code} className="flex gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" /> {r.message}
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </div>
  );
}
