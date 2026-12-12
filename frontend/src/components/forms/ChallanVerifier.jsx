import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, CircleSlash, HelpCircle, ShieldCheck, ShieldX, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api, errorMessage } from '../../services/api';
import { fmtDateTime, pkr } from '../../utils/format';
import { Alert, Button, Field, Input } from '../common/ui';

const schema = z.object({
  challanNumber: z.string().trim().min(3, 'Enter the challan number').max(40),
  verificationCode: z.string().trim().max(20).optional()
});

const OUTCOME = {
  GENUINE_PAID: { icon: CheckCircle2, cls: 'border-emerald-200 bg-emerald-50 text-emerald-900', title: 'Genuine and paid' },
  UNPAID: { icon: HelpCircle, cls: 'border-amber-200 bg-amber-50 text-amber-900', title: 'Genuine but unpaid' },
  REJECTED: { icon: CircleSlash, cls: 'border-red-200 bg-red-50 text-red-900', title: 'Rejected challan' },
  INVALID_CODE: { icon: ShieldX, cls: 'border-red-200 bg-red-50 text-red-900', title: 'Invalid verification code' },
  NOT_FOUND: { icon: XCircle, cls: 'border-slate-200 bg-slate-50 text-slate-800', title: 'Challan not found' }
};

/** Public challan verification form (also used inside the admin portal). Prefills from QR-code links. */
export default function ChallanVerifier({ initial }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState, reset } = useForm({ resolver: zodResolver(schema), defaultValues: { challanNumber: '', verificationCode: '' } });

  const verify = async (values) => {
    setError(null);
    setResult(null);
    try {
      const res = await api.post('/challans/verify', values);
      setResult(res.data.data);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  useEffect(() => {
    if (initial?.challanNumber) {
      reset(initial);
      verify(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial?.challanNumber, initial?.verificationCode]);

  const o = result && OUTCOME[result.result];
  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit(verify)} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" noValidate>
        <Field label="Challan number" htmlFor="cn" error={formState.errors.challanNumber?.message}>
          <Input id="cn" placeholder="CH-2027S-00040" autoComplete="off" {...register('challanNumber')} />
        </Field>
        <Field label="Verification code" htmlFor="vc" hint="Printed on paid receipts">
          <Input id="vc" placeholder="8 characters" autoComplete="off" className="uppercase" {...register('verificationCode')} />
        </Field>
        <Button type="submit" icon={ShieldCheck} loading={formState.isSubmitting}>
          Verify
        </Button>
      </form>
      {error && <Alert tone="red">{error}</Alert>}
      {o && (
        <div className={`flex gap-3 rounded-xl border p-4 ${o.cls}`} role="status" aria-live="polite">
          <o.icon className="h-6 w-6 shrink-0" aria-hidden />
          <div className="text-sm">
            <p className="font-semibold">{o.title}</p>
            <p className="mt-0.5">{result.message}</p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-xs opacity-90">
              <dt>Challan</dt>
              <dd className="font-mono">{result.challanNumber}</dd>
              {result.term && (
                <>
                  <dt>Term</dt>
                  <dd>{result.term}</dd>
                </>
              )}
              {result.paidOn && (
                <>
                  <dt>Paid on</dt>
                  <dd>{fmtDateTime(result.paidOn)}</dd>
                  <dt>Amount</dt>
                  <dd>{pkr(result.amountPaid)}</dd>
                </>
              )}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
