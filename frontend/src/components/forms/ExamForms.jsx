import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAction } from '../../hooks/useApi';
import { api } from '../../services/api';
import { fromLocalInput } from '../../utils/format';
import { Alert, Button, Card, CardHeader, Field, Input, Select } from '../common/ui';

const questionSchema = z.object({
  text: z.string().trim().min(3, 'Question text is required'),
  options: z.array(z.object({ value: z.string().trim().min(1, 'Option cannot be empty') })).min(2).max(6),
  correctIndex: z.coerce.number().int().min(0),
  marks: z.coerce.number().min(0.5).max(100)
});
const onlineSchema = z
  .object({
    courseId: z.string().min(1, 'Select a course'),
    title: z.string().trim().min(3, 'Title is required').max(200),
    durationMinutes: z.coerce.number().int().min(5).max(300),
    opensAt: z.string().min(1, 'Required'),
    closesAt: z.string().min(1, 'Required'),
    questions: z.array(questionSchema).min(10, 'At least 10 questions are required')
  })
  .refine((v) => v.closesAt > v.opensAt, { path: ['closesAt'], message: 'Must be after opening time' })
  .refine((v) => v.questions.every((q) => q.correctIndex < q.options.length), { path: ['questions'], message: 'Each correct answer must be one of the options' });

const blankQ = () => ({ text: '', options: [{ value: '' }, { value: '' }, { value: '' }, { value: '' }], correctIndex: 0, marks: 1 });

/** Online MCQ exam builder. The answer key is sent to the server once, at creation, and never returned. */
export function OnlineExamForm({ courses, onCreated }) {
  const { register, control, handleSubmit, formState, watch, reset } = useForm({
    resolver: zodResolver(onlineSchema),
    defaultValues: { courseId: '', title: '', durationMinutes: 15, opensAt: '', closesAt: '', questions: Array.from({ length: 10 }, blankQ) }
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'questions' });
  const [create, pending] = useAction(
    (v) => api.post('/exams/online', { ...v, opensAt: fromLocalInput(v.opensAt), closesAt: fromLocalInput(v.closesAt), questions: v.questions.map((q) => ({ ...q, options: q.options.map((o) => o.value) })) }),
    { success: 'Online exam created and students notified', onSuccess: () => { reset(); onCreated?.(); } }
  );
  const e = formState.errors;
  const total = (watch('questions') ?? []).reduce((s, q) => s + (Number(q.marks) || 0), 0);

  return (
    <form onSubmit={handleSubmit(create)} className="space-y-6" noValidate>
      <Card>
        <CardHeader title="Exam details" />
        <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Course" htmlFor="course" error={e.courseId?.message} required>
            <Select id="course" {...register('courseId')}>
              <option value="">Select course…</option>
              {courses?.map((c) => <option key={c._id} value={c._id}>{c.code} · {c.title}</option>)}
            </Select>
          </Field>
          <Field label="Title" htmlFor="title" error={e.title?.message} required><Input id="title" {...register('title')} placeholder="Quiz 2" /></Field>
          <Field label="Duration (minutes)" htmlFor="dur" error={e.durationMinutes?.message}><Input id="dur" type="number" {...register('durationMinutes')} /></Field>
          <Field label="Opens (PKT)" htmlFor="op" error={e.opensAt?.message} required><Input id="op" type="datetime-local" {...register('opensAt')} /></Field>
          <Field label="Closes (PKT)" htmlFor="cl" error={e.closesAt?.message} required><Input id="cl" type="datetime-local" {...register('closesAt')} /></Field>
          <div className="flex items-end text-sm text-slate-600">Total marks: <strong className="ml-1">{total}</strong></div>
        </div>
      </Card>
      {e.questions?.message && <Alert tone="red">{e.questions.message}</Alert>}
      {e.questions?.root?.message && <Alert tone="red">{e.questions.root.message}</Alert>}
      {fields.map((f, i) => (
        <Card key={f.id} className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-700">Question {i + 1}</p>
            <Button type="button" size="sm" variant="ghost" icon={Trash2} onClick={() => remove(i)} disabled={fields.length <= 10} aria-label={`Remove question ${i + 1}`} />
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
            <Field error={e.questions?.[i]?.text?.message}><Input placeholder="Question text" {...register(`questions.${i}.text`)} /></Field>
            <Field error={e.questions?.[i]?.marks?.message}><Input type="number" step="0.5" placeholder="Marks" {...register(`questions.${i}.marks`)} aria-label="Marks" /></Field>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {[0, 1, 2, 3].map((k) => (
              <label key={k} className="flex items-center gap-2">
                <input type="radio" value={k} {...register(`questions.${i}.correctIndex`)} className="h-4 w-4 text-emerald-600" aria-label={`Option ${k + 1} is correct`} />
                <Input placeholder={`Option ${k + 1}`} {...register(`questions.${i}.options.${k}.value`)} aria-invalid={Boolean(e.questions?.[i]?.options?.[k])} />
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">Select the radio button next to the correct option.</p>
        </Card>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" icon={Plus} onClick={() => append(blankQ())}>Add question</Button>
        <Button type="submit" loading={pending}>Create exam</Button>
      </div>
    </form>
  );
}

const schedSchema = z.object({
  courseId: z.string().min(1, 'Select a course'),
  type: z.enum(['final', 'midterm']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Pick a time'),
  durationMinutes: z.coerce.number().int().min(15).max(480),
  room: z.string().trim().min(1, 'Room is required').max(20),
  totalMarks: z.coerce.number().int().min(1).max(1000)
});

export function ScheduledExamForm({ courses, onCreated }) {
  const { register, handleSubmit, formState, reset } = useForm({ resolver: zodResolver(schedSchema), defaultValues: { type: 'final', durationMinutes: 120, totalMarks: 100, startTime: '09:00' } });
  const [create, pending] = useAction((v) => api.post('/exams/scheduled', v), { success: 'Exam scheduled. Check the date sheet for clashes.', onSuccess: () => { reset(); onCreated?.(); } });
  const e = formState.errors;
  return (
    <form onSubmit={handleSubmit(create)} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" noValidate>
      <Field label="Course" htmlFor="sc" error={e.courseId?.message} required>
        <Select id="sc" {...register('courseId')}>
          <option value="">Select…</option>
          {courses?.map((c) => <option key={c._id} value={c._id}>{c.code}</option>)}
        </Select>
      </Field>
      <Field label="Type" htmlFor="st"><Select id="st" {...register('type')}><option value="final">Final</option><option value="midterm">Midterm</option></Select></Field>
      <Field label="Date" htmlFor="sd" error={e.date?.message}><Input id="sd" type="date" {...register('date')} /></Field>
      <Field label="Start" htmlFor="sts" error={e.startTime?.message}><Input id="sts" type="time" {...register('startTime')} /></Field>
      <Field label="Duration (min)" htmlFor="sdu" error={e.durationMinutes?.message}><Input id="sdu" type="number" {...register('durationMinutes')} /></Field>
      <Field label="Room" htmlFor="sr" error={e.room?.message}><Input id="sr" {...register('room')} placeholder="LH-1" /></Field>
      <Field label="Total marks" htmlFor="stm" error={e.totalMarks?.message}><Input id="stm" type="number" {...register('totalMarks')} /></Field>
      <div className="flex items-end"><Button type="submit" loading={pending} className="w-full">Schedule</Button></div>
    </form>
  );
}
