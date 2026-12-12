import { AlertCircle, ArrowRight, Bell, BookOpen, CalendarClock, CreditCard, GraduationCap, TrendingUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Alert, Badge, Card, CardHeader, EmptyState, ErrorState, PageHeader, PageSkeleton, ProgressBar, StatCard, StatusBadge } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';
import { fmtDate, fmtDateTime, fromNow, gpa, pkr } from '../../utils/format';

export default function StudentDashboard() {
  const { data: d, loading, error, reload } = useApi('/users/me/dashboard');
  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const r = d.registration;

  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome, ${d.profile.name.split(' ')[0]}`} description={`${d.profile.rollNumber} · ${d.profile.program} · ${d.profile.department} · Semester ${d.profile.semester}`} />

      {d.fee.status !== 'paid' && (
        <Alert tone="red" title="Fee not cleared">
          Registration and exam entry are blocked until your challan is paid.{' '}
          <Link to="/student/fees" className="font-medium underline">
            Go to Fee & Challans
          </Link>
        </Alert>
      )}
      {d.fee.feeDefaulter && <Alert tone="red" title="Fee defaulter">Your account is flagged as a fee defaulter. Contact the accounts office.</Alert>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="CGPA" value={gpa(d.academic.cgpa)} hint={`${d.academic.completedCredits} credits completed`} icon={GraduationCap} />
        <StatCard label="Last semester GPA" value={gpa(d.academic.currentSemesterGpa)} hint={d.academic.history.length ? `Semester ${d.academic.history.at(-1).semester}` : 'No results yet'} icon={TrendingUp} tone="green" />
        <StatCard label="Fee status" value={d.fee.status === 'paid' ? 'Paid' : d.fee.status === 'rejected' ? 'Rejected' : d.fee.status === 'missing' ? 'No challan' : 'Unpaid'} hint={d.fee.challanNumber ? `${d.fee.challanNumber} · ${pkr(d.fee.payableAmount)}` : undefined} icon={CreditCard} tone={d.fee.status === 'paid' ? 'green' : 'red'} />
        <StatCard label="Registered credits" value={`${r.registeredCredits} / ${r.maxCredits}`} hint={`${r.remainingCredits} credit hours remaining`} icon={BookOpen} tone="amber" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Registration" subtitle="Status for the current term" icon={CalendarClock} action={<Link to="/student/registration" className="text-sm font-medium text-brand-700 hover:underline">Open</Link>} />
          <div className="space-y-4 p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="text-xs font-medium uppercase text-slate-500">Your slot</p>
                {d.slot ? (
                  <>
                    <p className="mt-1 font-medium text-slate-900">{fmtDateTime(d.slot.start)}</p>
                    <p className="text-xs text-slate-500">Priority until {fmtDateTime(d.slot.end)}</p>
                    <Badge tone={d.slot.active ? 'green' : 'blue'} className="mt-2">{d.slot.active ? 'Slot active' : 'Not started'}</Badge>
                  </>
                ) : (
                  <p className="mt-1 text-slate-500">Not assigned</p>
                )}
              </div>
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="text-xs font-medium uppercase text-slate-500">Semester window</p>
                {r.window ? (
                  <>
                    <p className="mt-1 font-medium text-slate-900">
                      {fmtDate(r.window.opensAt)} – {fmtDate(r.window.closesAt)}
                    </p>
                    <Badge tone={r.canRegister ? 'green' : 'slate'} className="mt-2">{r.canRegister ? 'You can register' : 'Registration unavailable'}</Badge>
                  </>
                ) : (
                  <p className="mt-1 text-slate-500">Not configured</p>
                )}
              </div>
            </div>
            {!r.canRegister && r.blockers.length > 0 && (
              <ul className="space-y-1 text-sm text-slate-600">
                {r.blockers.map((b) => (
                  <li key={b.code} className="flex gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden /> {b.message}
                  </li>
                ))}
              </ul>
            )}
            <div>
              <div className="mb-1 flex justify-between text-xs text-slate-500">
                <span>Credit load</span>
                <span>
                  {r.registeredCredits}/{r.maxCredits}
                </span>
              </div>
              <ProgressBar value={r.registeredCredits} max={r.maxCredits} tone="auto" />
            </div>
            {r.registeredCourses.length ? (
              <div className="flex flex-wrap gap-2">
                {r.registeredCourses.map((c) => (
                  <Badge key={c.code} tone="green">{c.code} · {c.creditHours} cr</Badge>
                ))}
                {r.waitlisted.map((c) => (
                  <Badge key={c.code} tone="amber">{c.code} · waitlist #{c.queuePosition}</Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No courses registered yet.</p>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Notifications" icon={Bell} action={<Link to="/student/notifications" className="text-sm font-medium text-brand-700 hover:underline">All</Link>} />
          {d.notifications.length ? (
            <ul className="divide-y divide-slate-100">
              {d.notifications.map((n) => (
                <li key={n._id} className="px-5 py-3">
                  <p className={`text-sm ${n.readAt ? 'text-slate-600' : 'font-medium text-slate-900'}`}>{n.title}</p>
                  <p className="text-xs text-slate-500">{fromNow(n.createdAt)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No notifications" />
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Academic progress" subtitle="Semester GPA and running CGPA" icon={TrendingUp} />
          <div className="h-64 p-4">
            {d.academic.history.length ? (
              <ResponsiveContainer>
                <LineChart data={d.academic.history}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="semester" tickFormatter={(s) => `S${s}`} fontSize={12} />
                  <YAxis domain={[0, 4]} fontSize={12} />
                  <Tooltip formatter={(v) => gpa(v)} labelFormatter={(s) => `Semester ${s}`} />
                  <Line type="monotone" dataKey="gpa" name="GPA" stroke="#5786c6" strokeWidth={2} dot />
                  <Line type="monotone" dataKey="cgpa" name="CGPA" stroke="#1f3862" strokeWidth={2} dot />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState title="No published results yet" />
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Upcoming examinations" icon={CalendarClock} action={<Link to="/student/date-sheet" className="text-sm font-medium text-brand-700 hover:underline">Date sheet</Link>} />
          {d.upcomingExams.length ? (
            <ul className="divide-y divide-slate-100">
              {d.upcomingExams.map((e) => (
                <li key={e._id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {e.course.code} · {e.title}
                    </p>
                    <p className="text-xs text-slate-500">
                      {fmtDateTime(e.when)} {e.room ? `· ${e.room}` : '· Online'}
                    </p>
                  </div>
                  <StatusBadge status={e.room ? 'published' : 'upcoming'} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No upcoming exams" description="Published exams for your registered courses will appear here." action={<Link to="/student/exams" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700">Online exams <ArrowRight className="h-4 w-4" /></Link>} />
          )}
        </Card>
      </div>
    </div>
  );
}
