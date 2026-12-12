import { CheckCircle2, CreditCard, Download, QrCode, Receipt } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert, Button, Card, CardHeader, ConfirmDialog, DataTable, EmptyState, ErrorState, Modal, PageHeader, PageSkeleton, StatusBadge } from '../../components/common/ui';
import { useAction, useApi } from '../../hooks/useApi';
import { api, download } from '../../services/api';
import { fmtDate, fmtDateTime, pkr } from '../../utils/format';

export default function FeesPage() {
  const { data: list, loading, error, reload } = useApi('/fees/my');
  const [confirm, setConfirm] = useState(false);
  const [qr, setQr] = useState(null);
  const current = list?.[0];

  // One idempotency key per payment intent: a double-click or retry re-sends the same key.
  const [idemKey] = useState(() => crypto.randomUUID());
  const [pay, paying] = useAction(
    async () => {
      const res = await api.post(`/fees/${current.id}/pay`, null, { headers: { 'Idempotency-Key': idemKey } });
      return res.data.data;
    },
    {
      success: (out) => (out.alreadyPaid ? 'This challan was already paid. Showing your receipt.' : 'Payment successful.'),
      onSuccess: () => {
        setConfirm(false);
        reload();
      }
    }
  );

  const showQr = async (c) => {
    try {
      const res = await api.get(`/fees/${c.id}/qr`);
      setQr({ ...res.data.data, challan: c });
    } catch {
      toast.error('Could not load the QR code');
    }
  };
  const getReceipt = (c) => download(`/fees/${c.id}/receipt.pdf`, `receipt-${c.challanNumber}.pdf`).catch(() => toast.error('Could not download the receipt'));

  if (loading) return <PageSkeleton cards={0} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Fee & Challans" description="View your challan, make a simulated payment and download a verifiable receipt." />
      {!current ? (
        <Card>
          <EmptyState icon={Receipt} title="No challan issued" description="Contact the accounts office if you expected a challan for this term." />
        </Card>
      ) : (
        <Card>
          <CardHeader title={`Current challan · ${current.term}`} icon={CreditCard} action={<StatusBadge status={current.status} />} />
          <div className="grid gap-6 p-5 md:grid-cols-[1fr_auto]">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs uppercase text-slate-500">Challan number</dt>
                <dd className="mt-0.5 font-mono font-medium">{current.challanNumber}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-slate-500">Billed amount</dt>
                <dd className="mt-0.5 font-medium">{pkr(current.amount)}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-slate-500">Payable</dt>
                <dd className="mt-0.5 text-lg font-semibold text-slate-900">{pkr(current.status === 'paid' ? current.paidAmount ?? current.payableAmount : current.payableAmount)}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-slate-500">Due date</dt>
                <dd className={`mt-0.5 font-medium ${current.isOverdue ? 'text-red-600' : ''}`}>
                  {fmtDate(current.dueDate)} {current.isOverdue && '(overdue)'}
                </dd>
              </div>
              {current.status === 'paid' && (
                <>
                  <div>
                    <dt className="text-xs uppercase text-slate-500">Paid on</dt>
                    <dd className="mt-0.5 font-medium">{fmtDateTime(current.paidAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase text-slate-500">Verification code</dt>
                    <dd className="mt-0.5 font-mono font-semibold tracking-wider text-emerald-700">{current.verificationCode}</dd>
                  </div>
                </>
              )}
              {current.adjustments.length > 0 && (
                <div className="col-span-full">
                  <dt className="text-xs uppercase text-slate-500">Adjustments</dt>
                  {current.adjustments.map((a) => (
                    <dd key={a._id} className="mt-0.5 text-emerald-700">
                      {pkr(a.amount)} — {a.reason}
                    </dd>
                  ))}
                </div>
              )}
            </dl>
            <div className="flex flex-col gap-2 md:w-48">
              {current.status === 'generated' && (
                <Button icon={CreditCard} onClick={() => setConfirm(true)}>
                  Pay now
                </Button>
              )}
              {current.status === 'paid' && (
                <>
                  <Button variant="secondary" icon={Download} onClick={() => getReceipt(current)}>
                    PDF receipt
                  </Button>
                  <Button variant="secondary" icon={QrCode} onClick={() => showQr(current)}>
                    Show QR code
                  </Button>
                </>
              )}
            </div>
          </div>
          {current.status === 'rejected' && (
            <div className="px-5 pb-5">
              <Alert tone="red" title="Challan rejected">{current.rejectionReason || 'Contact the accounts office.'}</Alert>
            </div>
          )}
          {current.status === 'paid' && (
            <div className="px-5 pb-5">
              <Alert tone="green" icon={CheckCircle2}>Payment confirmed. Anyone can verify this challan at the public verification page using the challan number and verification code.</Alert>
            </div>
          )}
        </Card>
      )}

      <Card>
        <CardHeader title="Payment history" />
        <DataTable
          rowKey={(r) => r.id}
          rows={list}
          columns={[
            { key: 'challanNumber', header: 'Challan', render: (r) => <span className="font-mono">{r.challanNumber}</span> },
            { key: 'term', header: 'Term' },
            { key: 'amount', header: 'Amount', render: (r) => pkr(r.paidAmount ?? r.payableAmount) },
            { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            { key: 'paidAt', header: 'Paid on', render: (r) => fmtDateTime(r.paidAt) },
            { key: 'ref', header: 'Reference', render: (r) => <span className="text-xs text-slate-500">{r.paymentReference ?? '—'}</span> },
            { key: 'a', header: '', render: (r) => r.status === 'paid' && <Button size="sm" variant="ghost" icon={Download} onClick={() => getReceipt(r)}>Receipt</Button> }
          ]}
        />
      </Card>

      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={pay} loading={paying} title="Confirm simulated payment" confirmLabel={`Pay ${pkr(current?.payableAmount)}`} message={`This simulates paying challan ${current?.challanNumber}. No real money is transferred. Paying twice is not possible.`} />
      <Modal open={Boolean(qr)} onClose={() => setQr(null)} title="Verification QR code" size="sm">
        {qr && (
          <div className="flex flex-col items-center gap-3 text-center">
            <img src={qr.qr} alt={`QR code to verify challan ${qr.challan.challanNumber}`} className="h-56 w-56" />
            <p className="text-sm text-slate-600">Scan to open the public verification page for {qr.challan.challanNumber}.</p>
            <a href={qr.verificationUrl} target="_blank" rel="noreferrer" className="break-all text-xs text-brand-700 underline">
              {qr.verificationUrl}
            </a>
          </div>
        )}
      </Modal>
    </div>
  );
}
