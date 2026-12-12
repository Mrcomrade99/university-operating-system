import { zodResolver } from '@hookform/resolvers/zod';
import { Calculator, TrendingDown, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { z } from 'zod';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, Field, Input, PageHeader, PageSkeleton, ProgressBar, StatCard } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';
import { api, errorMessage } from '../../services/api';
import { gpa } from '../../utils/format';

const schema = z.object({ target: z.coerce.number().min(0.01, 'Enter a target').max(4, 'Maximum is 4.00'), futureCredits: z.coerce.number().int().min(1, 'At least 1').max(200) });

export default function AnalyticsPage() {
  const { data, loading, error, reload } = useApi('/analytics/me');
  const [target, setTarget] = useState(null);
  const [tErr, setTErr] = useState(null);
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(schema), defaultValues: { target: 3.5, futureCredits: 18 } });
  const calc = async (v) => {
    setTErr(null);
    try {
      setTarget((await api.get('/results/my/target', { params: v })).data.data);
    } catch (e) {
      setTErr(errorMessage(e));
    }
  };

  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const cc = data.creditCompletion;

  return (
    <div className="space-y-6">
      <PageHeader title="Academic Analytics" description="Trends and planning tools based on your published results." />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="CGPA" value={gpa(data.cgpa)} />
        <StatCard label="Credits completed" value={cc.completed} hint={`${cc.registered} registered this term`} tone="green" />
        <StatCard label="Programme progress" value={`${Math.min(100, cc.percent)}%`} hint={`of an indicative ${cc.programTotal} credit hours`} tone="amber" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="GPA history" />
          <div className="h-64 p-4">
            <ResponsiveContainer>
              <LineChart data={data.history}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="semester" tickFormatter={(s) => `S${s}`} fontSize={12} />
                <YAxis domain={[0, 4]} fontSize={12} />
                <Tooltip formatter={(v) => gpa(v)} />
                <Line dataKey="gpa" name="Semester GPA" stroke="#5786c6" strokeWidth={2} />
                <Line dataKey="cgpa" name="Running CGPA" stroke="#1f3862" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Grade distribution" />
          <div className="h-64 p-4">
            <ResponsiveContainer>
              <BarChart data={[...data.gradeDistribution].sort((a, b) => a.grade.localeCompare(b.grade))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="grade" fontSize={12} />
                <YAxis allowDecimals={false} fontSize={12} />
                <Tooltip />
                <Bar dataKey="count" name="Courses" fill="#3767ad" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {[
          ['Strongest subjects', data.strongest, TrendingUp, 'green'],
          ['Weakest subjects', data.weakest, TrendingDown, 'amber']
        ].map(([title, rows, Icon, tone]) => (
          <Card key={title}>
            <CardHeader title={title} icon={Icon} />
            <ul className="divide-y divide-slate-100">
              {rows.map((r) => (
                <li key={r.courseCode} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                  <span>
                    <span className="font-medium">{r.courseCode}</span> <span className="text-slate-500">{r.courseTitle}</span>
                  </span>
                  <Badge tone={tone}>
                    {r.grade} · {r.percentage}%
                  </Badge>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader title="Target CGPA calculator" subtitle="Work out the average you need in future credits" icon={Calculator} />
        <form onSubmit={handleSubmit(calc)} className="grid gap-4 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end" noValidate>
          <Field label="Target CGPA" htmlFor="t" error={formState.errors.target?.message}>
            <Input id="t" type="number" step="0.01" {...register('target')} />
          </Field>
          <Field label="Future credit hours" htmlFor="fc" error={formState.errors.futureCredits?.message}>
            <Input id="fc" type="number" {...register('futureCredits')} />
          </Field>
          <Button type="submit" loading={formState.isSubmitting}>Calculate</Button>
        </form>
        <div className="px-5 pb-5">
          {tErr && <Alert tone="red">{tErr}</Alert>}
          {target && (
            <div className="space-y-3">
              <Alert tone={target.achievable ? 'green' : 'red'} title={target.alreadySecured ? 'Target already secured' : target.achievable ? `You need a GPA of ${gpa(target.requiredGpa)}` : 'Not reachable in these credits'}>
                {target.alreadySecured
                  ? `Even with 0.00 in the next ${target.futureCredits} credits you stay at or above ${target.target}.`
                  : target.achievable
                    ? `Averaging about ${target.nearestGrade} or better over the next ${target.futureCredits} credit hours would take your CGPA from ${gpa(target.currentCgpa)} to ${target.target}.`
                    : `Reaching ${target.target} would need ${gpa(target.requiredGpa)}, above the 4.00 maximum. Try more future credits.`}
              </Alert>
              {target.achievable && !target.alreadySecured && <ProgressBar value={target.requiredGpa} max={4} tone="auto" />}
              <p className="text-xs text-slate-500">{target.disclaimer}</p>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
