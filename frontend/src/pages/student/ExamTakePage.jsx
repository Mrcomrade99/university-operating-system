import clsx from 'clsx';
import { AlertCircle, CheckCircle2, Clock, CloudOff, Loader2, Send } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Button, Card, ConfirmDialog, PageHeader, PageSkeleton } from '../../components/common/ui';
import { api, errorCode, errorMessage, errorReasons } from '../../services/api';

const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

export default function ExamTakePage() {
  const { id } = useParams();
  const [attempt, setAttempt] = useState(null);
  const [answers, setAnswers] = useState({});
  const [saveState, setSaveState] = useState({}); // qid -> saving|saved|error
  const [remaining, setRemaining] = useState(null);
  const [blocked, setBlocked] = useState(null);
  const [done, setDone] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const deadlineRef = useRef(null);
  const submittedRef = useRef(false);

  // Start or resume. The server returns its own deadline; the local clock is only used to display it.
  useEffect(() => {
    api
      .post(`/exams/online/${id}/start`)
      .then((res) => {
        const a = res.data.data;
        const skew = Date.now() - new Date(a.serverNow).getTime();
        deadlineRef.current = new Date(a.deadline).getTime() + skew;
        setAttempt(a);
        setAnswers(a.answers);
        setRemaining(a.remainingSeconds);
      })
      .catch((err) => setBlocked({ message: errorMessage(err), reasons: errorReasons(err), code: errorCode(err) }));
  }, [id]);

  const submit = useCallback(
    async (auto = false) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      try {
        const res = await api.post(`/exams/online/${id}/submit`);
        setDone({ ...res.data.data, auto });
      } catch (err) {
        setDone({ error: errorMessage(err), auto });
      } finally {
        setSubmitting(false);
        setConfirm(false);
      }
    },
    [id]
  );

  useEffect(() => {
    if (!attempt || done) return undefined;
    const t = setInterval(() => {
      const s = Math.max(0, Math.round((deadlineRef.current - Date.now()) / 1000));
      setRemaining(s);
      if (s === 0) submit(true);
    }, 1000);
    return () => clearInterval(t);
  }, [attempt, done, submit]);

  const choose = async (qid, idx) => {
    setAnswers((a) => ({ ...a, [qid]: idx }));
    setSaveState((s) => ({ ...s, [qid]: 'saving' }));
    try {
      await api.put(`/exams/online/${id}/answer`, { questionId: qid, optionIndex: idx });
      setSaveState((s) => ({ ...s, [qid]: 'saved' }));
    } catch (err) {
      setSaveState((s) => ({ ...s, [qid]: 'error' }));
      if (['DEADLINE_PASSED', 'ALREADY_SUBMITTED'].includes(errorCode(err))) submit(true);
    }
  };

  if (blocked)
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <PageHeader title="Cannot start this exam" />
        <Alert tone="red" title={blocked.message}>
          {blocked.reasons.length > 1 && (
            <ul className="mt-1 list-inside list-disc">
              {blocked.reasons.map((r) => (
                <li key={r.code}>{r.message}</li>
              ))}
            </ul>
          )}
        </Alert>
        <Link to="/student/exams" className="text-sm font-medium text-brand-700">← Back to exams</Link>
      </div>
    );
  if (done)
    return (
      <Card className="mx-auto max-w-xl p-8 text-center">
        {done.error ? <AlertCircle className="mx-auto h-10 w-10 text-amber-500" /> : <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />}
        <h1 className="mt-3 text-xl font-semibold">{done.error ? 'Exam closed' : done.auto ? 'Time is up — submitted automatically' : 'Exam submitted'}</h1>
        <p className="mt-2 text-sm text-slate-600">{done.error ?? (done.score != null ? `Your score: ${done.score} / ${done.totalMarks}` : 'Your answers were graded on the server. Results will be visible after publication.')}</p>
        <Link to="/student/exams" className="mt-6 inline-block text-sm font-medium text-brand-700">Back to exams</Link>
      </Card>
    );
  if (!attempt) return <PageSkeleton cards={0} rows={10} />;

  const answered = Object.keys(answers).length;
  const low = remaining <= 60;
  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-24">
      <div className="sticky top-16 z-20 -mx-4 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900">{attempt.exam.title}</p>
          <p className="text-xs text-slate-500">
            {answered}/{attempt.questions.length} answered · answers save automatically
          </p>
        </div>
        <div className={clsx('flex items-center gap-2 rounded-lg px-3 py-1.5 font-mono text-lg font-semibold', low ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-800')} aria-live="polite" aria-label={`Time remaining ${fmt(remaining)}`}>
          <Clock className="h-4 w-4" /> {fmt(remaining)}
        </div>
      </div>
      {attempt.questions.map((q, i) => (
        <Card key={q.id} className="p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="font-medium text-slate-900">
              <span className="mr-2 text-slate-400">{i + 1}.</span>
              {q.text}
            </p>
            <span className="shrink-0 text-xs text-slate-500">
              {q.marks} mark{q.marks !== 1 && 's'}
              {saveState[q.id] === 'saving' && <Loader2 className="ml-1 inline h-3 w-3 animate-spin" aria-label="Saving" />}
              {saveState[q.id] === 'saved' && <CheckCircle2 className="ml-1 inline h-3 w-3 text-emerald-600" aria-label="Saved" />}
              {saveState[q.id] === 'error' && <CloudOff className="ml-1 inline h-3 w-3 text-red-600" aria-label="Not saved" />}
            </span>
          </div>
          <fieldset className="mt-3 space-y-2">
            <legend className="sr-only">Options for question {i + 1}</legend>
            {q.options.map((opt, idx) => (
              <label key={idx} className={clsx('flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors', answers[q.id] === idx ? 'border-brand-600 bg-brand-50 text-brand-900' : 'border-slate-200 hover:bg-slate-50')}>
                <input type="radio" name={q.id} className="h-4 w-4 text-brand-700 focus:ring-brand-600" checked={answers[q.id] === idx} onChange={() => choose(q.id, idx)} />
                {opt}
              </label>
            ))}
          </fieldset>
        </Card>
      ))}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white p-3 sm:static sm:border-0 sm:bg-transparent sm:p-0">
        <Button className="w-full sm:w-auto" size="lg" icon={Send} onClick={() => setConfirm(true)}>
          Submit exam
        </Button>
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => submit(false)} loading={submitting} title="Submit your exam?" confirmLabel="Submit" message={`You have answered ${answered} of ${attempt.questions.length} questions. You cannot change answers after submitting.`} />
    </div>
  );
}
