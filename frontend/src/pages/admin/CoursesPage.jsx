import { zodResolver } from '@hookform/resolvers/zod';
import { Download, Pencil, Plus, Power, Users } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Badge, Button, Card, DataTable, ErrorState, Field, Input, Modal, PageHeader, Pagination, ProgressBar, SearchInput, Select, StatusBadge, Tabs, Textarea } from '../../components/common/ui';
import { useAction, useApi } from '../../hooks/useApi';
import { api, download } from '../../services/api';
import { fmtDateTime } from '../../utils/format';

const schema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,10}-?\d{2,4}$/, 'Format like CSC499'),
  title: z.string().trim().min(3, 'Title is required').max(160),
  creditHours: z.coerce.number().int().min(1).max(6),
  semester: z.coerce.number().int().min(1).max(12),
  totalSeats: z.coerce.number().int().min(0).max(1000),
  prerequisites: z.string().optional(),
  description: z.string().max(2000).optional()
});

export default function CoursesPage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null); // course | 'new'
  const [roster, setRoster] = useState(null);
  const { data, meta, loading, error, reload } = useApi('/courses/admin', { params: { page, q: q || undefined } });
  const [toggle] = useAction((c) => api.patch(`/courses/${c._id}`, { isActive: !c.isActive }), { success: 'Course status updated', onSuccess: () => reload() });

  return (
    <div className="space-y-6">
      <PageHeader title="Courses" description="Manage offerings and seat limits. Capacity can never be set below current registrations." actions={<Button icon={Plus} onClick={() => setEditing('new')}>Add course</Button>} />
      <Card>
        <div className="border-b border-slate-100 p-4">
          <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search code or title" />
        </div>
        {error ? (
          <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>
        ) : (
          <DataTable
            loading={loading}
            rows={data}
            columns={[
              { key: 'code', header: 'Course', render: (c) => <div><p className="font-medium text-slate-900">{c.code}</p><p className="text-xs text-slate-500">{c.title}</p></div> },
              { key: 'semester', header: 'Sem' },
              { key: 'creditHours', header: 'Cr' },
              { key: 'seats', header: 'Seats', render: (c) => <div className="w-32"><p className="mb-1 text-xs text-slate-600">{c.enrolledCount}/{c.totalSeats}{c.waitlistCounter ? ` · ${c.waitlistCounter} wl` : ''}</p><ProgressBar value={c.enrolledCount} max={c.totalSeats} tone="auto" /></div> },
              { key: 'instructors', header: 'Teacher', render: (c) => <span className="text-xs">{c.instructors?.map((i) => i.name).join(', ') || '—'}</span> },
              { key: 'isActive', header: 'Status', render: (c) => <Badge tone={c.isActive ? 'green' : 'slate'}>{c.isActive ? 'Active' : 'Inactive'}</Badge> },
              {
                key: 'a',
                header: '',
                className: 'text-right',
                render: (c) => (
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" icon={Users} onClick={() => setRoster(c)} aria-label={`Students in ${c.code}`} />
                    <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(c)} aria-label={`Edit ${c.code}`} />
                    <Button size="sm" variant="ghost" icon={Power} onClick={() => toggle(c)} aria-label={c.isActive ? 'Deactivate' : 'Activate'} />
                  </div>
                )
              }
            ]}
          />
        )}
        <Pagination meta={meta} onPage={setPage} />
      </Card>
      {editing && <CourseForm course={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {roster && <RosterModal course={roster} onClose={() => setRoster(null)} onChanged={reload} />}
    </div>
  );
}

function CourseForm({ course, onClose, onSaved }) {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(schema),
    defaultValues: course ? { ...course, prerequisites: course.prerequisites?.join(', ') ?? '' } : { creditHours: 3, semester: 2, totalSeats: 40, prerequisites: '' }
  });
  const [save, pending] = useAction(
    async (v) => {
      const body = { ...v, prerequisites: v.prerequisites ? v.prerequisites.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) : [] };
      if (course) {
        const { code, ...rest } = body;
        return api.patch(`/courses/${course._id}`, rest);
      }
      return api.post('/courses', body);
    },
    { success: course ? 'Course updated' : 'Course created', onSuccess: onSaved }
  );
  const e = formState.errors;
  return (
    <Modal open onClose={onClose} title={course ? `Edit ${course.code}` : 'Add course'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={handleSubmit(save)} loading={pending}>Save</Button></>}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit(save)} noValidate>
        <Field label="Code" htmlFor="code" error={e.code?.message} required><Input id="code" disabled={Boolean(course)} {...register('code')} /></Field>
        <Field label="Title" htmlFor="title" error={e.title?.message} required><Input id="title" {...register('title')} /></Field>
        <Field label="Credit hours" htmlFor="ch" error={e.creditHours?.message}><Input id="ch" type="number" {...register('creditHours')} /></Field>
        <Field label="Semester" htmlFor="sem" error={e.semester?.message}><Input id="sem" type="number" {...register('semester')} /></Field>
        <Field label="Total seats" htmlFor="seats" error={e.totalSeats?.message} hint={course ? `Currently ${course.enrolledCount} registered` : undefined}><Input id="seats" type="number" {...register('totalSeats')} /></Field>
        <Field label="Prerequisites" htmlFor="pre" hint="Comma-separated course codes"><Input id="pre" {...register('prerequisites')} /></Field>
        <div className="sm:col-span-2"><Field label="Description" htmlFor="desc"><Textarea id="desc" rows={3} {...register('description')} /></Field></div>
      </form>
    </Modal>
  );
}

function RosterModal({ course, onClose, onChanged }) {
  const [tab, setTab] = useState('registered');
  const { data, reload } = useApi(`/courses/${course._id}/roster`);
  const { data: teachers } = useApi('/users', { params: { role: 'teacher', limit: 50 } });
  const [drop] = useAction((r) => api.delete(`/registrations/admin/${r._id}`), { success: 'Registration dropped', onSuccess: () => { reload(); onChanged(); } });
  const [assign] = useAction((body) => api.patch(`/courses/${course._id}/instructors`, body), { success: 'Instructor updated', onSuccess: onChanged });
  const rows = (data ?? []).filter((r) => r.status === tab);
  return (
    <Modal open onClose={onClose} title={`${course.code} · ${course.title}`} size="xl">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-end gap-2">
          <Field label="Assign teacher" htmlFor="t">
            <Select id="t" defaultValue="" onChange={(e) => e.target.value && assign({ teacherId: e.target.value, assign: true })} className="w-56">
              <option value="">Select teacher…</option>
              {teachers?.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
            </Select>
          </Field>
        </div>
        <Button variant="secondary" icon={Download} onClick={() => download(`/courses/${course._id}/roster.csv`, `${course.code}-registrations.csv`)}>Export CSV</Button>
      </div>
      <Tabs tabs={[{ value: 'registered', label: 'Registered', count: data?.filter((r) => r.status === 'registered').length }, { value: 'waitlisted', label: 'Waitlist', count: data?.filter((r) => r.status === 'waitlisted').length }]} value={tab} onChange={setTab} />
      <DataTable
        rows={rows}
        empty={tab === 'waitlisted' ? 'Nobody is waitlisted' : 'No students registered'}
        columns={[
          ...(tab === 'waitlisted' ? [{ key: 'q', header: '#', render: (r) => r.queuePosition }] : []),
          { key: 'roll', header: 'Roll number', render: (r) => <span className="font-mono text-xs">{r.student.rollNumber}</span> },
          { key: 'name', header: 'Name', render: (r) => r.student.name },
          { key: 'program', header: 'Program', render: (r) => r.student.program },
          { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'createdAt', header: 'Since', render: (r) => fmtDateTime(r.createdAt) },
          { key: 'a', header: '', render: (r) => <Button size="sm" variant="ghost" onClick={() => drop(r)}>Drop</Button> }
        ]}
      />
    </Modal>
  );
}
