import { AlertTriangle, CheckCircle2, Info, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, PageHeader, PageSkeleton, ProgressBar, Select } from '../../components/common/ui';
import { useAction, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = Array.from({ length: 10 }, (_, i) => 8 + i);
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export default function PlannerPage() {
  const { data, loading, error, reload } = useApi('/courses/planner');
  const [selected, setSelected] = useState({}); // courseId -> sectionId | ''
  const [result, setResult] = useState(null);
  const [check, checking] = useAction(async () => (await api.post('/courses/planner/check', { selections: Object.entries(selected).map(([courseId, sectionId]) => ({ courseId, sectionId: sectionId || null })) })).data.data, { onSuccess: setResult });

  const chosen = useMemo(() => (data?.courses ?? []).filter((c) => c.id in selected), [data, selected]);
  const credits = chosen.reduce((s, c) => s + c.creditHours, 0);
  const blocks = chosen.flatMap((c) => (c.sections.find((s) => s.id === selected[c.id])?.meetings ?? []).map((m) => ({ ...m, code: c.code })));

  if (loading) return <PageSkeleton cards={0} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  const toggle = (c) => {
    setResult(null);
    setSelected((s) => {
      const n = { ...s };
      if (c.id in n) delete n[c.id];
      else n[c.id] = c.sections[0]?.id ?? '';
      return n;
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Smart Course Planner" description="Try combinations, preview your week and check for clashes before you register. Planning never registers you." />
      {!data.timetableConfigured && (
        <Alert tone="blue" icon={Info} title="Timetable not published yet">
          No class sections have been configured for your semester, so timetable clash checks are unavailable. Credit-limit and eligibility checks still work.
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_1fr]">
        <Card>
          <CardHeader title="Choose courses" subtitle={`Semester courses · limit ${data.maxCredits} credit hours`} icon={Sparkles} />
          <ul className="divide-y divide-slate-100">
            {data.courses.map((c) => (
              <li key={c.id} className="px-5 py-3">
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600" checked={c.id in selected} onChange={() => toggle(c)} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900">
                      {c.code} · {c.title}
                    </p>
                    <p className="text-xs text-slate-500">
                      {c.creditHours} cr · {c.remainingSeats} seats left{c.prerequisites.length ? ` · Prereq: ${c.prerequisites.join(', ')}` : ''}
                    </p>
                  </div>
                </label>
                {c.id in selected && c.sections.length > 0 && (
                  <Select
                    className="mt-2"
                    value={selected[c.id]}
                    aria-label={`Section for ${c.code}`}
                    onChange={(e) => {
                      setResult(null);
                      setSelected((s) => ({ ...s, [c.id]: e.target.value }));
                    }}
                  >
                    {c.sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        Section {s.name}: {s.meetings.map((m) => `${m.day} ${m.start}-${m.end}`).join(', ')}
                      </option>
                    ))}
                  </Select>
                )}
              </li>
            ))}
          </ul>
          <div className="space-y-3 border-t border-slate-100 p-5">
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Selected credits</span>
              <span className={credits > data.maxCredits ? 'font-semibold text-red-600' : 'font-semibold'}>
                {credits} / {data.maxCredits}
              </span>
            </div>
            <ProgressBar value={credits} max={data.maxCredits} tone="auto" />
            <Button className="w-full" onClick={check} loading={checking} disabled={!chosen.length}>
              Review selection
            </Button>
          </div>
        </Card>

        <div className="space-y-6">
          {result && (
            <Card className="p-5">
              {result.ready ? (
                <Alert tone="green" icon={CheckCircle2} title="This plan works">
                  {result.totalCredits} credit hours, no clashes. <Link to="/student/registration" className="font-medium underline">Go to registration</Link> to register for real.
                </Alert>
              ) : (
                <div className="space-y-3">
                  {!result.withinCreditLimit && <Alert tone="red" title="Credit limit exceeded">{result.totalCredits} selected, the limit is {result.maxCredits}.</Alert>}
                  {result.conflicts.map((c, i) => (
                    <Alert key={i} tone="amber" icon={AlertTriangle} title={`${c.courses.join(' and ')} clash on ${c.day}`}>
                      {c.a} overlaps {c.b}. {c.alternatives.length ? `Try ${c.courses[1]} section ${c.alternatives.map((a) => a.name).join(' or ')}.` : 'No clash-free alternative section is available.'}
                    </Alert>
                  ))}
                  {result.perCourse.filter((p) => p.issues.length).map((p) => (
                    <Alert key={p.code} tone="amber" title={p.code}>{p.issues.map((x) => x.message).join(' ')}</Alert>
                  ))}
                </div>
              )}
              <p className="mt-3 text-xs text-slate-500">{result.note}</p>
            </Card>
          )}
          <Card>
            <CardHeader title="Weekly preview" />
            <div className="overflow-x-auto p-4">
              <div className="grid min-w-[640px] grid-cols-[48px_repeat(6,1fr)] text-xs">
                <div />
                {DAYS.map((d) => (
                  <div key={d} className="pb-2 text-center font-semibold text-slate-600">{d}</div>
                ))}
                <div className="relative col-span-7 grid grid-cols-[48px_repeat(6,1fr)]" style={{ height: HOURS.length * 44 }}>
                  <div className="relative">
                    {HOURS.map((h, i) => (
                      <span key={h} className="absolute -translate-y-2 text-slate-400" style={{ top: i * 44 }}>{`${h}:00`}</span>
                    ))}
                  </div>
                  {DAYS.map((d) => (
                    <div key={d} className="relative border-l border-slate-100">
                      {HOURS.map((h, i) => (
                        <div key={h} className="absolute inset-x-0 border-t border-slate-100" style={{ top: i * 44 }} />
                      ))}
                      {blocks.filter((b) => b.day === d).map((b, i) => {
                        const top = ((toMin(b.start) - 8 * 60) / 60) * 44;
                        const h = ((toMin(b.end) - toMin(b.start)) / 60) * 44;
                        const clash = blocks.some((o) => o !== b && o.day === d && toMin(o.start) < toMin(b.end) && toMin(b.start) < toMin(o.end));
                        return (
                          <div key={i} className={`absolute inset-x-1 rounded-md px-1.5 py-1 font-medium ${clash ? 'bg-red-100 text-red-800 ring-1 ring-red-300' : 'bg-brand-100 text-brand-900'}`} style={{ top, height: h }}>
                            {b.code}
                            <span className="block font-normal opacity-75">{b.start}–{b.end}</span>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
              {!blocks.length && <p className="mt-2 text-center text-sm text-slate-400">Select courses with sections to see them here.</p>}
            </div>
          </Card>
          {chosen.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {chosen.map((c) => (
                <Badge key={c.id} tone="blue">{c.code}</Badge>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
