import dayjs from 'dayjs';

const TZ_OPTS = { timeZone: 'Asia/Karachi' };
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { ...TZ_OPTS, day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-GB', { ...TZ_OPTS, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-GB', { ...TZ_OPTS, hour: '2-digit', minute: '2-digit' }) : '—');
export const pkr = (n) => (n == null ? '—' : `PKR ${Number(n).toLocaleString('en-PK')}`);
export const gpa = (n) => (n == null ? '—' : Number(n).toFixed(2));
export const fromNow = (d) => {
  const diff = (Date.now() - new Date(d).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  return fmtDate(d);
};
/** Value for <input type="datetime-local"> in Pakistan time. */
export const toLocalInput = (d) => (d ? dayjs(new Date(new Date(d).getTime() + 5 * 3600_000)).toISOString().slice(0, 16) : '');
/** Converts a datetime-local value (interpreted as PKT) to ISO with offset. */
export const fromLocalInput = (v) => (v ? `${v}:00+05:00` : null);
export const titleCase = (s = '') => s.replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
