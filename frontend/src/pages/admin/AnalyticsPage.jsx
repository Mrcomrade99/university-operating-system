import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardHeader, DataTable, ErrorState, PageHeader, PageSkeleton, StatCard } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';
import { pkr } from '../../utils/format';

export default function AdminAnalyticsPage() {
  const { data, loading, error, reload } = useApi('/analytics/admin');
  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const f = data.fee;
  return (
    <div className="space-y-6">
      <PageHeader title="Analytics" description="Course performance, enrollment demand and fee statistics from live data." />
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="Billed" value={pkr(f.billed)} />
        <StatCard label="Collected" value={pkr(f.collected)} tone="green" />
        <StatCard label="Collection rate" value={`${f.billed ? Math.round((f.collected / f.billed) * 100) : 0}%`} tone="amber" />
        <StatCard label="Outstanding challans" value={f.generated} tone="red" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Enrollment demand" subtitle="Enrolled, capacity and waitlist" />
          <div className="h-72 p-2">
            <ResponsiveContainer>
              <BarChart data={data.demand}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="code" fontSize={10} angle={-45} textAnchor="end" height={50} interval={0} />
                <YAxis fontSize={11} />
                <Tooltip />
                <Legend />
                <Bar dataKey="enrolled" name="Enrolled" fill="#3767ad" />
                <Bar dataKey="waitlist" name="Waitlist" fill="#f59e0b" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Semester-wise performance" subtitle="Average semester GPA across students" />
          <div className="h-72 p-2">
            <ResponsiveContainer>
              <BarChart data={data.semesters}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="semester" tickFormatter={(s) => `S${s}`} fontSize={11} />
                <YAxis domain={[0, 4]} fontSize={11} />
                <Tooltip />
                <Bar dataKey="averageGpa" name="Average GPA" fill="#1f3862" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
      <Card>
        <CardHeader title="Course performance" subtitle="Average, highest and lowest marks (%) from published results" />
        <DataTable
          rowKey={(r) => r.courseCode}
          rows={data.courses}
          columns={[
            { key: 'courseCode', header: 'Course', render: (r) => <span className="font-medium">{r.courseCode} <span className="font-normal text-slate-500">{r.title}</span></span> },
            { key: 'semester', header: 'Sem' },
            { key: 'students', header: 'Students' },
            { key: 'average', header: 'Average' },
            { key: 'highest', header: 'Highest' },
            { key: 'lowest', header: 'Lowest' },
            { key: 'failed', header: 'Failed' }
          ]}
        />
      </Card>
    </div>
  );
}
