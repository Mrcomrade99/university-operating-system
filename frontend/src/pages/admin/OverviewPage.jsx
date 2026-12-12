import { AlertTriangle, BookOpen, CalendarClock, CheckCircle2, ClipboardList, Clock, Users, XCircle } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge, Card, CardHeader, EmptyState, ErrorState, PageHeader, PageSkeleton, ProgressBar, StatCard } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';
import { fmtDate, fmtDateTime, fromNow, pkr, titleCase } from '../../utils/format';

const FEE_COLORS = ['#10b981', '#f59e0b', '#ef4444'];

export default function AdminOverview() {
  const { data: d, loading, error, reload } = useApi('/admin/overview', { poll: 30_000 });
  const { data: activity } = useApi('/admin/activity', { params: { days: 14 } });
  const { data: sem } = useApi('/analytics/admin');
  if (loading) return <PageSkeleton cards={8} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const t = d.totals;
  const feePie = [
    { name: 'Paid', value: d.fees.paid },
    { name: 'Unpaid', value: d.fees.generated },
    { name: 'Rejected', value: d.fees.rejected }
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Administration overview" description={d.clock.simulated ? `Registration clock: ${fmtDateTime(d.clock.now)} (demo)` : 'Live institutional status'} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Students" value={t.students} icon={Users} />
        <StatCard label="Teachers" value={t.teachers} icon={Users} tone="slate" />
        <StatCard label="Active courses" value={t.activeCourses} icon={BookOpen} tone="slate" />
        <StatCard label="Today's registrations" value={t.todaysRegistrations} icon={ClipboardList} tone="amber" />
        <StatCard label="Paid challans" value={t.paidChallans} icon={CheckCircle2} tone="green" hint={pkr(d.fees.collected)} />
        <StatCard label="Unpaid challans" value={t.unpaidChallans} icon={Clock} tone="amber" />
        <StatCard label="Rejected challans" value={t.rejectedChallans} icon={XCircle} tone="red" />
        <StatCard label="Open windows" value={d.currentWindow.length ? d.currentWindow.map((s) => `S${s}`).join(', ') : 'None'} icon={CalendarClock} tone="brand" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Fee collection" subtitle={`${pkr(d.fees.collected)} of ${pkr(d.fees.billed)} billed`} />
          <div className="h-64 p-2">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={feePie} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2}>
                  {feePie.map((_, i) => (
                    <Cell key={i} fill={FEE_COLORS[i]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend verticalAlign="bottom" height={30} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Course enrollment" subtitle="Registered vs capacity" />
          <div className="h-64 p-2">
            <ResponsiveContainer>
              <BarChart data={d.enrollment}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="code" fontSize={10} angle={-45} textAnchor="end" height={50} interval={0} />
                <YAxis fontSize={11} />
                <Tooltip />
                <Bar dataKey="enrolled" name="Enrolled" fill="#3767ad" radius={[3, 3, 0, 0]} />
                <Bar dataKey="total" name="Seats" fill="#d9e6f5" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Registration activity" subtitle="Last 14 days" />
          <div className="h-56 p-2">
            {activity?.length ? (
              <ResponsiveContainer>
                <BarChart data={activity}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" fontSize={10} tickFormatter={(v) => v.slice(5)} />
                  <YAxis allowDecimals={false} fontSize={11} />
                  <Tooltip />
                  <Bar dataKey="registered" stackId="a" name="Registered" fill="#10b981" />
                  <Bar dataKey="waitlisted" stackId="a" name="Waitlisted" fill="#f59e0b" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState title="No registrations in the last 14 days" />
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Semester-wise academic performance" subtitle="Average semester GPA" />
          <div className="h-56 p-2">
            <ResponsiveContainer>
              <BarChart data={sem?.semesters ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="semester" tickFormatter={(s) => `S${s}`} fontSize={11} />
                <YAxis domain={[0, 4]} fontSize={11} />
                <Tooltip />
                <Bar dataKey="averageGpa" name="Avg GPA" fill="#1f3862" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Nearly full courses" subtitle="80% or more of capacity" icon={AlertTriangle} />
          {d.nearlyFull.length ? (
            <ul className="divide-y divide-slate-100">
              {d.nearlyFull.map((c) => (
                <li key={c.code} className="px-5 py-3">
                  <div className="mb-1 flex justify-between text-sm">
                    <span><span className="font-medium">{c.code}</span> <span className="text-slate-500">{c.title}</span></span>
                    <span className="text-slate-600">{c.enrolled}/{c.total}{c.waitlist ? ` · ${c.waitlist} waitlisted` : ''}</span>
                  </div>
                  <ProgressBar value={c.enrolled} max={c.total} tone="auto" />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No courses near capacity" />
          )}
        </Card>
        <Card>
          <CardHeader title="Recent system activity" />
          <ul className="divide-y divide-slate-100">
            {d.recentActivity.map((a) => (
              <li key={a._id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                <span className="truncate">
                  <span className="font-medium text-slate-800">{titleCase(a.action.split('.').pop())}</span> <span className="text-slate-500">· {a.actorLabel ?? 'system'}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {a.outcome === 'failure' && <Badge tone="red">failed</Badge>}
                  <span className="text-xs text-slate-400">{fromNow(a.createdAt)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Card>
        <CardHeader title="Registration windows" />
        <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {d.windows.map((w) => (
            <div key={w._id} className="rounded-lg border border-slate-200 p-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Semester {w.semester}</span>
                <Badge tone={w.isOpen ? 'green' : 'slate'}>{w.isOpen ? 'Enabled' : 'Closed'}</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-500">{fmtDate(w.opensAt)} – {fmtDate(w.closesAt)}</p>
              <p className="text-xs text-slate-500">Mode: {w.mode} · Max {w.maxCreditHours} cr</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
