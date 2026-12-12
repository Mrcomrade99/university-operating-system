import { AlertTriangle, CheckCircle2, Pencil, Send } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, ErrorState, Field, Input, Modal, PageHeader, PageSkeleton } from '../../components/common/ui';
import { useAuth } from '../../context/AuthContext';
import { useAction, useApi } from '../../hooks/useApi';
import { api, errorCode, errorMessage } from '../../services/api';
import { toast } from 'sonner';

export default function AdminDateSheetPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi('/exams/datesheet');
  const { data: clashData, reload: reloadClashes } = useApi('/exams/datesheet/clashes');
  const [edit, setEdit] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const refresh = () => { reload(); reloadClashes(); };

  const publish = async () => {
    setPublishing(true);
    try {
      const res = await api.post('/exams/datesheet/publish');
      toast.success(`Published ${res.data.data.published} exam(s). Students have been notified.`);
      refresh();
    } catch (err) {
      toast.error(errorCode(err) === 'UNRESOLVED_CLASHES' ? 'Publishing blocked: resolve the clashes listed above first.' : errorMessage(err));
    } finally {
      setPublishing(false);
      setConfirm(false);
    }
  };

  if (loading) return <PageSkeleton cards={0} rows={10} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const clashes = clashData?.clashes ?? [];
  const unpublished = data.filter((e) => !e.isDateSheetPublished).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Date Sheet"
        description="Clash detection compares real time intervals for rooms and for students who share courses."
        actions={user.role === 'admin' && <Button icon={Send} onClick={() => setConfirm(true)} disabled={!unpublished}>Publish date sheet{unpublished ? ` (${unpublished})` : ''}</Button>}
      />
      {clashes.length ? (
        <Alert tone="red" icon={AlertTriangle} title={`${clashes.length} unresolved clash(es) — publishing is blocked`}>
          <ul className="mt-1 list-inside list-disc">
            {clashes.map((c, i) => (
              <li key={i}><Badge tone={c.type === 'room' ? 'red' : 'amber'} className="mr-1">{c.type}</Badge>{c.message}</li>
            ))}
          </ul>
        </Alert>
      ) : (
        <Alert tone="green" icon={CheckCircle2}>No clashes detected.</Alert>
      )}
      <Card>
        <DataTable
          rows={data}
          columns={[
            { key: 'c', header: 'Course', render: (e) => <div className="flex items-center gap-2">{e.clashes.length > 0 && <AlertTriangle className="h-4 w-4 text-red-500" aria-label="Has clash" />}<div><p className="font-medium">{e.course.code}</p><p className="text-xs text-slate-500">Sem {e.course.semester}</p></div></div> },
            { key: 'date', header: 'Date' },
            { key: 'startTime', header: 'Start' },
            { key: 'durationMinutes', header: 'Duration', render: (e) => `${e.durationMinutes} min` },
            { key: 'room', header: 'Room', render: (e) => <span className={e.clashes.some((c) => c.type === 'room') ? 'font-semibold text-red-600' : ''}>{e.room}</span> },
            { key: 'pub', header: 'Status', render: (e) => <div className="flex gap-1"><Badge tone={e.isDateSheetPublished ? 'green' : 'slate'}>{e.isDateSheetPublished ? 'Published' : 'Draft'}</Badge>{e.version > 1 && <Badge tone="amber">v{e.version}</Badge>}</div> },
            { key: 'a', header: '', render: (e) => <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEdit({ ...e, reason: '' })}>Edit</Button> }
          ]}
        />
      </Card>
      {edit && <EditExam exam={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); refresh(); }} />}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={publish} loading={publishing} title="Publish the date sheet?" confirmLabel="Publish" message="Students registered in these courses will be notified. Later changes create a revision and notify affected students again." />
    </div>
  );
}

function EditExam({ exam, onClose, onSaved }) {
  const [f, setF] = useState({ date: exam.date, startTime: exam.startTime, durationMinutes: exam.durationMinutes, room: exam.room, reason: '' });
  const [save, pending] = useAction(() => api.patch(`/exams/scheduled/${exam._id}`, { ...f, durationMinutes: Number(f.durationMinutes) }), { success: exam.isDateSheetPublished ? 'Revision saved and students notified' : 'Exam updated', onSuccess: onSaved });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal open onClose={onClose} title={`Edit ${exam.course.code} ${exam.type} exam`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={pending}>Save</Button></>}>
      {exam.isDateSheetPublished && <div className="mb-4"><Alert tone="amber">This exam is published. Saving a change records a revision and notifies registered students.</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date" htmlFor="d"><Input id="d" type="date" value={f.date} onChange={set('date')} /></Field>
        <Field label="Start time" htmlFor="t"><Input id="t" type="time" value={f.startTime} onChange={set('startTime')} /></Field>
        <Field label="Duration (min)" htmlFor="du"><Input id="du" type="number" value={f.durationMinutes} onChange={set('durationMinutes')} /></Field>
        <Field label="Room" htmlFor="r"><Input id="r" value={f.room} onChange={set('room')} /></Field>
        {exam.isDateSheetPublished && <div className="sm:col-span-2"><Field label="Reason for change" htmlFor="rs"><Input id="rs" value={f.reason} onChange={set('reason')} /></Field></div>}
      </div>
    </Modal>
  );
}
