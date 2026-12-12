import { CheckCircle2, Download, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, CardHeader, DataTable, ErrorState, Field, Input, Modal, PageHeader, Pagination, SearchInput, StatusBadge, Tabs, Textarea } from '../../components/common/ui';
import { useAction, useApi } from '../../hooks/useApi';
import { api, download } from '../../services/api';

export default function AdminResultsPage() {
  const [status, setStatus] = useState('submitted');
  const [courseCode, setCourseCode] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [page, setPage] = useState(1);
  const [fix, setFix] = useState(null);
  const { data, meta, loading, error, reload } = useApi('/results', { params: { status, page, courseCode: courseCode || undefined, rollNumber: rollNumber || undefined } });
  const pendingExams = [...new Map((status === 'submitted' ? data ?? [] : []).filter((r) => r.exam).map((r) => [r.exam, r.courseCode])).entries()];
  const [publish, publishing] = useAction((examId) => api.post(`/results/exams/${examId}/publish`), { success: (r) => `${r.data.data.published} result(s) published`, onSuccess: () => reload() });

  return (
    <div className="space-y-6">
      <PageHeader title="Results" description="Approve submitted marks, correct published marks, and export records." actions={<Button variant="secondary" icon={Download} onClick={() => download(`/results/export.csv?status=published${courseCode ? `&courseCode=${courseCode}` : ''}`, `results-${courseCode || 'all'}.csv`)}>Export CSV</Button>} />
      {pendingExams.length > 0 && (
        <Card>
          <CardHeader title="Awaiting approval" subtitle="Submitted by teachers" />
          <div className="flex flex-wrap gap-2 p-5">
            {pendingExams.map(([examId, code]) => (
              <Button key={examId} icon={CheckCircle2} variant="success" loading={publishing} onClick={() => publish(examId)}>Publish {code} results</Button>
            ))}
          </div>
        </Card>
      )}
      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row">
          <SearchInput value={courseCode} onChange={(v) => { setCourseCode(v.toUpperCase()); setPage(1); }} placeholder="Course code" />
          <SearchInput value={rollNumber} onChange={(v) => { setRollNumber(v.toUpperCase()); setPage(1); }} placeholder="Roll number (exact)" />
        </div>
        <div className="px-4 pt-3">
          <Tabs tabs={[{ value: 'submitted', label: 'Submitted' }, { value: 'draft', label: 'Draft' }, { value: 'published', label: 'Published' }]} value={status} onChange={(v) => { setStatus(v); setPage(1); }} />
        </div>
        {error ? (
          <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>
        ) : (
          <DataTable
            loading={loading}
            rows={data}
            columns={[
              { key: 's', header: 'Student', render: (r) => <span><span className="font-mono text-xs">{r.student?.rollNumber}</span> {r.student?.name}</span> },
              { key: 'courseCode', header: 'Course' },
              { key: 'semester', header: 'Sem' },
              { key: 'marks', header: 'Marks', render: (r) => `${r.marks} / ${r.totalMarks}` },
              { key: 'grade', header: 'Grade', render: (r) => <Badge tone={r.gradePoints > 0 ? 'blue' : 'red'}>{r.grade}</Badge> },
              { key: 'status', header: 'Status', render: (r) => <div className="flex gap-1"><StatusBadge status={r.status} />{r.corrections?.length > 0 && <Badge tone="amber">corrected</Badge>}</div> },
              { key: 'a', header: '', render: (r) => <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setFix(r)}>Correct</Button> }
            ]}
          />
        )}
        <Pagination meta={meta} onPage={setPage} />
      </Card>
      {fix && <CorrectionModal result={fix} onClose={() => setFix(null)} onSaved={() => { setFix(null); reload(); }} />}
    </div>
  );
}

function CorrectionModal({ result, onClose, onSaved }) {
  const [marks, setMarks] = useState(result.marks);
  const [reason, setReason] = useState('');
  const [save, pending] = useAction(() => api.patch(`/results/${result._id}/correct`, { marks: Number(marks), reason }), {
    success: (r) => `Corrected: ${r.data.data.result.grade}. CGPA ${r.data.data.cgpaBefore} → ${r.data.data.cgpaAfter}`,
    onSuccess: onSaved
  });
  return (
    <Modal open onClose={onClose} title={`Correct ${result.courseCode} · ${result.student?.rollNumber}`} size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={pending} disabled={reason.trim().length < 5}>Save correction</Button></>}>
      <div className="space-y-4">
        <Field label={`Marks (out of ${result.totalMarks})`} htmlFor="m"><Input id="m" type="number" min={0} max={result.totalMarks} value={marks} onChange={(e) => setMarks(e.target.value)} /></Field>
        <Field label="Reason (audited)" htmlFor="r" required hint="At least 5 characters"><Textarea id="r" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <p className="text-xs text-slate-500">Grade, GPA and CGPA are recalculated automatically and the change is recorded in the audit log.</p>
      </div>
    </Modal>
  );
}
