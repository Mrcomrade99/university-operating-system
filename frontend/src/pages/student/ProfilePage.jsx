import { Mail, User } from 'lucide-react';
import { Badge, Card, CardHeader, ErrorState, PageHeader, PageSkeleton } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';
import { fmtDateTime, gpa } from '../../utils/format';

export default function ProfilePage() {
  const { data, loading, error, reload } = useApi('/users/me/dashboard');
  if (loading) return <PageSkeleton cards={0} rows={6} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const p = data.profile;
  const rows = [
    ['Full name', p.name],
    ['Roll number', p.rollNumber],
    ['Email', p.email],
    ['Department', p.department],
    ['Program', p.program],
    ['Current semester', p.semester],
    ['CGPA', gpa(data.academic.cgpa)],
    ['Credits completed', data.academic.completedCredits],
    ['Registration slot', data.slot ? fmtDateTime(data.slot.start) : '—']
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="My Profile" description="Personal details are managed by the registrar. Contact the office to correct them." />
      <Card>
        <CardHeader title={p.name} subtitle={p.rollNumber} icon={User} action={<Badge tone={data.fee.status === 'paid' ? 'green' : 'amber'}>Fee {data.fee.status === 'paid' ? 'cleared' : 'pending'}</Badge>} />
        <dl className="grid gap-x-8 gap-y-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs uppercase text-slate-500">{k}</dt>
              <dd className="mt-0.5 flex items-center gap-1.5 text-sm font-medium text-slate-900">
                {k === 'Email' && <Mail className="h-3.5 w-3.5 text-slate-400" />}
                {v ?? '—'}
              </dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
