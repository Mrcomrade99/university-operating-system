import { zodResolver } from '@hookform/resolvers/zod';
import { Award } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, Card, CardHeader, DataTable, EmptyState, ErrorState, Field, Input, Modal, PageHeader, PageSkeleton, StatusBadge, Textarea } from '../../components/common/ui';
import { useAction, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { fmtDate, pkr } from '../../utils/format';

const schema = z.object({
  statement: z.string().trim().min(30, 'Describe your situation in at least 30 characters').max(3000),
  monthlyFamilyIncome: z.coerce.number().min(0).max(100_000_000).optional().or(z.literal('').transform(() => undefined)),
  dependents: z.coerce.number().int().min(0).max(30).optional().or(z.literal('').transform(() => undefined))
});

export default function ScholarshipsPage() {
  const { data: list, loading, error, reload } = useApi('/scholarships');
  const { data: mine, reload: reloadMine } = useApi('/scholarships/applications/my');
  const [applyTo, setApplyTo] = useState(null);
  const { register, handleSubmit, formState, reset } = useForm({ resolver: zodResolver(schema) });
  const [submit, pending] = useAction((v) => api.post(`/scholarships/${applyTo._id}/apply`, v), {
    success: 'Application submitted',
    onSuccess: () => {
      setApplyTo(null);
      reset();
      reloadMine();
    }
  });

  if (loading) return <PageSkeleton cards={0} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const appliedIds = new Set((mine ?? []).map((a) => a.scholarship?._id));

  return (
    <div className="space-y-6">
      <PageHeader title="Scholarships & Fee Assistance" description="Approved awards are applied to your challan as a separate, traceable adjustment." />
      <div className="grid gap-4 md:grid-cols-2">
        {list.length === 0 && <Card className="md:col-span-2"><EmptyState icon={Award} title="No scholarships open" /></Card>}
        {list.map((s) => (
          <Card key={s._id} className="flex flex-col p-5">
            <h3 className="font-semibold text-slate-900">{s.name}</h3>
            <p className="mt-1 flex-1 text-sm text-slate-600">{s.description}</p>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
              <span>Award: <strong>{s.percentage ? `${s.percentage}% of fee` : pkr(s.amount)}</strong></span>
              {s.minCgpa != null && <span>Min CGPA: <strong>{s.minCgpa}</strong></span>}
              {s.deadline && <span>Deadline: {fmtDate(s.deadline)}</span>}
            </div>
            <div className="mt-4">
              <Button disabled={appliedIds.has(s._id)} onClick={() => setApplyTo(s)}>{appliedIds.has(s._id) ? 'Applied' : 'Apply'}</Button>
            </div>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader title="My applications" />
        <DataTable
          rows={mine ?? []}
          empty="You have not applied yet"
          columns={[
            { key: 's', header: 'Scholarship', render: (a) => a.scholarship?.name },
            { key: 'createdAt', header: 'Applied', render: (a) => fmtDate(a.createdAt) },
            { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} /> },
            { key: 'awardedAmount', header: 'Awarded', render: (a) => (a.awardedAmount ? pkr(a.awardedAmount) : '—') },
            { key: 'decisionNote', header: 'Note', render: (a) => <span className="text-xs text-slate-500">{a.decisionNote || '—'}</span> }
          ]}
        />
      </Card>
      <Modal open={Boolean(applyTo)} onClose={() => setApplyTo(null)} title={`Apply: ${applyTo?.name ?? ''}`} footer={<><Button variant="secondary" onClick={() => setApplyTo(null)}>Cancel</Button><Button onClick={handleSubmit(submit)} loading={pending}>Submit application</Button></>}>
        <form className="space-y-4" onSubmit={handleSubmit(submit)} noValidate>
          <Field label="Statement" htmlFor="st" required error={formState.errors.statement?.message}>
            <Textarea id="st" {...register('statement')} placeholder="Explain why you are applying and your circumstances." />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Monthly family income (PKR)" htmlFor="inc" error={formState.errors.monthlyFamilyIncome?.message}>
              <Input id="inc" type="number" {...register('monthlyFamilyIncome')} />
            </Field>
            <Field label="Dependents" htmlFor="dep" error={formState.errors.dependents?.message}>
              <Input id="dep" type="number" {...register('dependents')} />
            </Field>
          </div>
        </form>
      </Modal>
    </div>
  );
}
