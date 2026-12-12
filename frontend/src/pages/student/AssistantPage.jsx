import clsx from 'clsx';
import { Bot, Send, User } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Input, PageHeader } from '../../components/common/ui';
import { useApi } from '../../hooks/useApi';
import { api, errorMessage } from '../../services/api';

export default function AssistantPage() {
  const { data: suggestions } = useApi('/assistant/suggestions');
  const [messages, setMessages] = useState([{ from: 'bot', text: 'Hi! I answer questions about your own registration, fees, exams and results using live university records. What would you like to know?' }]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  useEffect(() => end.current?.scrollIntoView({ behavior: 'smooth' }), [messages]);

  const ask = async (q) => {
    const question = (q ?? text).trim();
    if (!question || busy) return;
    setText('');
    setMessages((m) => [...m, { from: 'me', text: question }]);
    setBusy(true);
    try {
      const res = await api.post('/assistant/ask', { message: question });
      setMessages((m) => [...m, { from: 'bot', text: res.data.data.answer, link: res.data.data.link, suggestions: res.data.data.suggestions }]);
    } catch (err) {
      setMessages((m) => [...m, { from: 'bot', text: errorMessage(err) }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Academic Assistant" description="Answers come from your records through the same rules the portal uses. It cannot see other students' data." />
      <Card className="flex h-[min(70vh,640px)] flex-col">
        <div className="flex-1 space-y-4 overflow-y-auto p-5" aria-live="polite">
          {messages.map((m, i) => (
            <div key={i} className={clsx('flex gap-3', m.from === 'me' && 'flex-row-reverse')}>
              <span className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', m.from === 'me' ? 'bg-slate-200' : 'bg-brand-100')}>{m.from === 'me' ? <User className="h-4 w-4 text-slate-600" /> : <Bot className="h-4 w-4 text-brand-700" />}</span>
              <div className={clsx('max-w-[80%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-sm', m.from === 'me' ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-800')}>
                {m.text}
                {m.link && (
                  <Link to={m.link} className="mt-2 block text-xs font-medium text-brand-700 underline">
                    Open related page
                  </Link>
                )}
                {m.suggestions?.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {m.suggestions.map((s) => (
                      <button key={s} onClick={() => ask(s)} className="rounded-full bg-white px-2.5 py-1 text-xs text-brand-800 ring-1 ring-brand-200 hover:bg-brand-50">{s}</button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {busy && <p className="pl-11 text-xs text-slate-400">Checking your records…</p>}
          <div ref={end} />
        </div>
        {messages.length === 1 && suggestions && (
          <div className="flex flex-wrap gap-2 border-t border-slate-100 px-5 py-3">
            {suggestions.map((s) => (
              <button key={s} onClick={() => ask(s)} className="rounded-full bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-100">{s}</button>
            ))}
          </div>
        )}
        <form onSubmit={(e) => { e.preventDefault(); ask(); }} className="flex gap-2 border-t border-slate-100 p-3">
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about your courses, fees, exams or CGPA…" maxLength={500} aria-label="Your question" />
          <Button type="submit" icon={Send} loading={busy} disabled={!text.trim()} aria-label="Send" />
        </form>
      </Card>
    </div>
  );
}
