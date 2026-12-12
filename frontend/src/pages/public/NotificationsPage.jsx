import clsx from 'clsx';
import { Bell, CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, EmptyState, ErrorState, PageHeader, Pagination, Skeleton, Tabs } from '../../components/common/ui';
import { useAction, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { fmtDateTime, fromNow } from '../../utils/format';

/** Shared notification centre for every role. */
export default function NotificationsPage() {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState('all');
  const navigate = useNavigate();
  const { data, meta, loading, error, reload } = useApi('/notifications', { params: { page, limit: 15, unread: filter === 'unread' ? 'true' : undefined } });
  const [readAll, pending] = useAction(() => api.patch('/notifications/read-all'), { success: 'All notifications marked as read', onSuccess: () => reload() });

  const open = async (n) => {
    if (!n.readAt) await api.patch(`/notifications/${n._id}/read`).catch(() => {});
    if (n.link) navigate(n.link);
    else reload({ silent: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Notifications" description="Registration, fee, exam and result updates." actions={<Button variant="secondary" icon={CheckCheck} onClick={readAll} loading={pending} disabled={!meta?.unread}>Mark all as read</Button>} />
      <Card>
        <div className="px-5 pt-3">
          <Tabs tabs={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread', count: meta?.unread }]} value={filter} onChange={(v) => { setFilter(v); setPage(1); }} />
        </div>
        {error ? (
          <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>
        ) : loading ? (
          <div className="space-y-3 p-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : data.length ? (
          <ul className="divide-y divide-slate-100">
            {data.map((n) => (
              <li key={n._id}>
                <button onClick={() => open(n)} className="flex w-full items-start gap-3 px-5 py-3.5 text-left hover:bg-slate-50">
                  <span className={clsx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand-600')} aria-label={n.readAt ? 'Read' : 'Unread'} />
                  <span className="min-w-0 flex-1">
                    <span className={clsx('block text-sm', n.readAt ? 'text-slate-700' : 'font-semibold text-slate-900')}>{n.title}</span>
                    <span className="mt-0.5 block text-sm text-slate-600">{n.message}</span>
                    <span className="mt-1 block text-xs text-slate-400" title={fmtDateTime(n.createdAt)}>{fromNow(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Bell} title={filter === 'unread' ? 'You are all caught up' : 'No notifications yet'} />
        )}
        <Pagination meta={meta} onPage={setPage} />
      </Card>
    </div>
  );
}
