import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import clsx from 'clsx';
import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { forwardRef, useEffect, useState } from 'react';

/* ---------------- Buttons ---------------- */
const variants = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 focus-visible:outline-brand-700',
  secondary: 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50',
  danger: 'bg-red-600 text-white hover:bg-red-700 focus-visible:outline-red-600',
  ghost: 'text-slate-600 hover:bg-slate-100',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700'
};
export const Button = forwardRef(function Button({ variant = 'primary', size = 'md', loading, icon: Icon, className, children, disabled, ...props }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : size === 'lg' ? 'px-5 py-3 text-sm' : 'px-3.5 py-2 text-sm',
        variants[variant],
        className
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : Icon ? <Icon className="h-4 w-4" aria-hidden /> : null}
      {children}
    </button>
  );
});

/* ---------------- Layout primitives ---------------- */
export const Card = ({ className, children, ...p }) => (
  <div className={clsx('rounded-xl border border-slate-200 bg-white shadow-card', className)} {...p}>
    {children}
  </div>
);
export const CardHeader = ({ title, subtitle, action, icon: Icon }) => (
  <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
    <div className="flex items-start gap-3">
      {Icon && <Icon className="mt-0.5 h-5 w-5 text-brand-600" aria-hidden />}
      <div>
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
    </div>
    {action}
  </div>
);
export const PageHeader = ({ title, description, actions }) => (
  <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div>
      <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
      {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>
);

export function StatCard({ label, value, hint, icon: Icon, tone = 'brand', loading }) {
  const tones = { brand: 'bg-brand-50 text-brand-700', green: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700', red: 'bg-red-50 text-red-700', slate: 'bg-slate-100 text-slate-700' };
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
          {loading ? <Skeleton className="mt-2 h-7 w-20" /> : <p className="mt-1 truncate text-2xl font-semibold text-slate-900">{value ?? '—'}</p>}
          {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
        </div>
        {Icon && (
          <span className={clsx('rounded-lg p-2', tones[tone])}>
            <Icon className="h-5 w-5" aria-hidden />
          </span>
        )}
      </div>
    </Card>
  );
}

/* ---------------- Badges ---------------- */
const badgeTones = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  blue: 'bg-brand-50 text-brand-700 ring-brand-600/20',
  slate: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  purple: 'bg-violet-50 text-violet-700 ring-violet-600/20'
};
export const Badge = ({ tone = 'slate', children, className }) => (
  <span className={clsx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset', badgeTones[tone], className)}>{children}</span>
);
const statusTone = {
  paid: 'green', registered: 'green', published: 'green', approved: 'green', submitted: 'blue', success: 'green', open: 'green', GENUINE_PAID: 'green',
  generated: 'amber', unpaid: 'amber', waitlisted: 'amber', pending: 'amber', draft: 'slate', upcoming: 'blue', in_progress: 'blue', UNPAID: 'amber',
  rejected: 'red', dropped: 'slate', failure: 'red', closed: 'slate', auto_submitted: 'purple', INVALID_CODE: 'red', REJECTED: 'red', NOT_FOUND: 'slate'
};
const statusLabel = { generated: 'Unpaid', auto_submitted: 'Auto-submitted', in_progress: 'In progress' };
export const StatusBadge = ({ status }) => <Badge tone={statusTone[status] ?? 'slate'}>{statusLabel[status] ?? String(status ?? '—').replace(/_/g, ' ')}</Badge>;

/* ---------------- Feedback states ---------------- */
export const Skeleton = ({ className }) => <div className={clsx('animate-pulse rounded-md bg-slate-200/70', className)} aria-hidden />;
export const Spinner = ({ className }) => <Loader2 className={clsx('h-5 w-5 animate-spin text-brand-600', className)} aria-label="Loading" />;

export function PageSkeleton({ cards = 4, rows = 5 }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-64" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: cards }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Card className="space-y-3 p-5">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-5" />
        ))}
      </Card>
    </div>
  );
}

export const EmptyState = ({ icon: Icon = Inbox, title, description, action }) => (
  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
    <span className="rounded-full bg-slate-100 p-3">
      <Icon className="h-6 w-6 text-slate-400" aria-hidden />
    </span>
    <p className="mt-3 text-sm font-medium text-slate-900">{title}</p>
    {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const ErrorState = ({ message, onRetry }) => (
  <Card className="flex flex-col items-center gap-3 px-6 py-10 text-center" role="alert">
    <AlertTriangle className="h-7 w-7 text-amber-500" aria-hidden />
    <p className="text-sm text-slate-700">{message}</p>
    {onRetry && (
      <Button variant="secondary" icon={RefreshCw} onClick={() => onRetry()}>
        Retry
      </Button>
    )}
  </Card>
);

export const Alert = ({ tone = 'amber', title, children, icon: Icon = AlertTriangle }) => {
  const t = { amber: 'border-amber-200 bg-amber-50 text-amber-900', red: 'border-red-200 bg-red-50 text-red-900', blue: 'border-brand-200 bg-brand-50 text-brand-900', green: 'border-emerald-200 bg-emerald-50 text-emerald-900' }[tone];
  return (
    <div className={clsx('flex gap-3 rounded-lg border p-3 text-sm', t)} role="status">
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div>
        {title && <p className="font-medium">{title}</p>}
        <div className={title ? 'mt-0.5 opacity-90' : ''}>{children}</div>
      </div>
    </div>
  );
};

/* ---------------- Modal & confirm ---------------- */
export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  return (
    <Dialog open={open} onClose={onClose} className="relative z-50">
      <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]" aria-hidden />
      <div className="fixed inset-0 flex items-end justify-center p-0 sm:items-center sm:p-4">
        <DialogPanel className={clsx('max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-xl sm:rounded-2xl', { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' }[size])}>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <DialogTitle className="text-base font-semibold text-slate-900">{title}</DialogTitle>
            <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Close dialog">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">{footer}</div>}
        </DialogPanel>
      </div>
    </Dialog>
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', tone = 'primary', loading, children }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-600">{message}</p>
      {children}
    </Modal>
  );
}

/* ---------------- Forms ---------------- */
export const Field = ({ label, error, hint, children, htmlFor, required }) => (
  <div>
    {label && (
      <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-slate-700">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
    )}
    {children}
    {error ? <p className="mt-1 text-xs text-red-600" role="alert">{error}</p> : hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
  </div>
);
const inputCls = 'block w-full rounded-lg border-0 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-brand-600 disabled:bg-slate-50 disabled:text-slate-500 aria-[invalid=true]:ring-red-400';
export const Input = forwardRef((props, ref) => <input ref={ref} className={clsx(inputCls, props.className)} {...props} />);
Input.displayName = 'Input';
export const Select = forwardRef(({ children, className, ...props }, ref) => (
  <select ref={ref} className={clsx(inputCls, 'pr-8', className)} {...props}>
    {children}
  </select>
));
Select.displayName = 'Select';
export const Textarea = forwardRef((props, ref) => <textarea ref={ref} rows={4} className={clsx(inputCls, props.className)} {...props} />);
Textarea.displayName = 'Textarea';

export function SearchInput({ value, onChange, placeholder = 'Search…', delay = 350 }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => {
    const t = setTimeout(() => v !== value && onChange(v), delay);
    return () => clearTimeout(t);
  }, [v, value, onChange, delay]);
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
      <Input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className="pl-9" aria-label={placeholder} />
    </div>
  );
}

/* ---------------- Table & pagination ---------------- */
export function DataTable({ columns, rows, loading, empty = 'No records found', rowKey = (r) => r._id ?? r.id, onRowClick }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50">
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={clsx('whitespace-nowrap px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-500', c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {loading
            ? Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c.key} className="px-4 py-3">
                      <Skeleton className="h-4" />
                    </td>
                  ))}
                </tr>
              ))
            : rows?.map((r, i) => (
                <tr key={rowKey(r) ?? i} onClick={onRowClick ? () => onRowClick(r) : undefined} className={clsx(onRowClick && 'cursor-pointer hover:bg-slate-50')}>
                  {columns.map((c) => (
                    <td key={c.key} className={clsx('whitespace-nowrap px-4 py-3 text-slate-700', c.className)}>
                      {c.render ? c.render(r) : r[c.key]}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
      {!loading && !rows?.length && <EmptyState title={empty} />}
    </div>
  );
}

export function Pagination({ meta, onPage }) {
  if (!meta || meta.totalPages <= 1) return meta ? <p className="px-4 py-3 text-xs text-slate-500">{meta.total} record(s)</p> : null;
  return (
    <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
      <p className="text-xs text-slate-500">
        Page {meta.page} of {meta.totalPages} · {meta.total} records
      </p>
      <div className="flex gap-1">
        <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} aria-label="Previous page" />
        <Button size="sm" variant="secondary" icon={ChevronRight} disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)} aria-label="Next page" />
      </div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={clsx('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors', value === t.value ? 'border-brand-700 text-brand-800' : 'border-transparent text-slate-500 hover:text-slate-700')}
        >
          {t.label}
          {t.count != null && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-xs text-slate-600">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export const ProgressBar = ({ value, max = 100, tone = 'brand' }) => {
  const pct = Math.min(100, Math.max(0, (value / (max || 1)) * 100));
  const c = { brand: 'bg-brand-600', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500' }[pct >= 100 ? 'red' : pct >= 80 && tone === 'auto' ? 'amber' : tone === 'auto' ? 'green' : tone];
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={value} aria-valuemax={max}>
      <div className={clsx('h-full rounded-full transition-all', c)} style={{ width: `${pct}%` }} />
    </div>
  );
};
