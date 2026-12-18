import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Terminal, Square } from 'lucide-react';
import { api, session } from '../shared';
import type { Run } from './types';
import { active, date, total } from './types';
import { ErrorText, StatusDot } from './primitives';
type Activity = { id: string; name: string; arguments?: unknown; output?: string; error?: string; status: string };
export function Result({ id, refresh, inline = false, onUpdate, onActivity }: { id: string; refresh: () => void; inline?: boolean; onUpdate?: (run: Run) => void; onActivity?: () => void }) {
  const [run, set] = useState<Run>(), [error, fail] = useState(''), [stream, append] = useState(''), [cancelled, cancel] = useState(false), [activities, setActivities] = useState<Activity[]>([]), [now, setNow] = useState(Date.now());
  const callbacks = useRef({ refresh, onUpdate, onActivity }); callbacks.current = { refresh, onUpdate, onActivity };
  useEffect(() => { if (run) callbacks.current.onUpdate?.(run); }, [run]);
  useEffect(() => { callbacks.current.onActivity?.(); }, [stream, activities, run?.output]);
  useEffect(() => { if (!run || !active(run.status)) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [run?.status]);
  useEffect(() => {
    const c = new AbortController(), signal = c.signal; let cursor = '0';
    async function load() {
      const read = () => api<Run>(`/executions/${id}`, 'GET', undefined, signal);
      let r = await read(); set(r); const wasActive = active(r.status);
      // Result's SSE, heartbeat checks and polling fallback, with cursor-based reconnection.
      for (let attempt = 0; attempt < 3 && !signal.aborted; attempt++) {
        try {
          const response = await fetch(`/executions/${id}/events`, { headers: { Authorization: `Bearer ${session!.token}`, 'Last-Event-ID': cursor }, signal: active(r.status) ? signal : AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
          if (!response.ok || !response.body) throw Error('Live updates unavailable');
          const reader = response.body.pipeThrough(new TextDecoderStream()).getReader(); let pending = '', done = false;
          try { while (!done) {
            const chunk = await reader.read(); if (chunk.done) break;
            const frames = (pending + chunk.value).replace(/\r\n/g, '\n').split('\n\n'); pending = frames.pop()!;
            for (const frame of frames) {
              const nextId = frame.match(/^id: (.+)$/m)?.[1]; if (nextId && BigInt(nextId) <= BigInt(cursor)) continue; if (nextId) cursor = nextId;
              const event = frame.match(/^event: (.+)$/m)?.[1], raw = frame.match(/^data: (.+)$/m)?.[1], data = raw ? JSON.parse(raw) : {};
              if (event === 'text_delta') append(value => value + data.text);
              if (event === 'started') set(previous => previous && active(previous.status) ? { ...previous, status: 'RUNNING' } : previous);
              if (event === 'tool_started') setActivities(items => [...items, { id: data.id, name: data.name, arguments: data.arguments, status: 'RUNNING' }]);
              if (event === 'tool_completed' || event === 'tool_failed') setActivities(items => {
                const index = items.map(item => item.id === data.id && item.status === 'RUNNING').lastIndexOf(true);
                return items.map((item, i) => i === index ? { ...item, output: data.output, error: data.error, status: event === 'tool_failed' ? 'FAILED' : 'COMPLETED' } : item);
              });
              if (['completed', 'failed', 'cancelled'].includes(event || '')) done = true;
              if (frame.startsWith(': heartbeat')) { r = await read(); set(r); done = !active(r.status); }
            }
          } } finally { await reader.cancel().catch(() => {}); }
          if (done) break;
        } catch { if (signal.aborted) return; }
        r = await read(); set(r); if (!active(r.status)) break;
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
      do { r = await read(); set(r); if (active(r.status)) await new Promise(resolve => setTimeout(resolve, 3000)); } while (active(r.status) && !signal.aborted);
      if (!signal.aborted && wasActive) callbacks.current.refresh();
    }
    void load().catch(e => { if (!signal.aborted) fail(e.message); }); return () => c.abort();
  }, [id]);
  const seconds = run ? Math.max(0, Math.floor(((run.finishedAt ? Date.parse(run.finishedAt) : now) - Date.parse(run.startedAt || run.createdAt)) / 1000)) : 0;
  const messages = run?.messages || [];
  const currentMessages = messages.slice(messages.map(message => message.role).lastIndexOf('user') + 1);
  const savedTools: Activity[] = currentMessages.flatMap((message, index) => message.toolCalls?.map(call => {
    const output = currentMessages.slice(index + 1).find(m => m.toolCallId === call.id)?.content;
    const error = output?.startsWith('Tool error:') ? output : undefined;
    return { id: call.id, name: call.name, arguments: call.arguments, output, error, status: error ? 'FAILED' : output !== undefined ? 'COMPLETED' : run && active(run.status) ? 'RUNNING' : 'FAILED' };
  }) || []);
  const activity = activities.length ? activities : savedTools;
  const thinking = !!run && active(run.status) && !run.error && !run.output && !stream;
  return <div className={`result ws-result ${inline ? 'is-inline' : ''} ${run && active(run.status) ? 'is-working' : ''}`}>
    {!inline && <><h3>Run details</h3><small>{run?.status} · {date(run?.createdAt)}</small><h4>Task</h4><p>{run?.input}</p></>}
    <ErrorText error={error} />{run && <><div className="ws-response-label"><StatusDot status={run.status} /><span>Agenly</span><small>{run.status.toLowerCase()}</small></div>
      {(activity.length > 0 || active(run.status)) && <details className={`ws-work ${active(run.status) ? 'is-running' : ''}`}><summary><Terminal /><span>{active(run.status) ? 'Working' : 'Worked'} for {Math.floor(seconds / 60)}m {seconds % 60}s</span><ChevronRight /></summary><div>{activity.length ? activity.map((item, index) => <details key={`${item.id}-${index}`} className="ws-tool"><summary><StatusDot status={item.status} /><code>{item.name}</code><ChevronRight /></summary><h5>Arguments</h5><pre>{JSON.stringify(item.arguments ?? {}, null, 2)}</pre>{item.error ? <><h5>Failed</h5><pre>{item.error}</pre></> : item.output ? <><h5>Output</h5><pre>{item.output}</pre></> : <p>Running…</p>}</details>) : <p>Preparing the response…</p>}</div></details>}
      <div className={`ws-assistant-text ${thinking ? 'is-thinking' : active(run.status) ? 'is-streaming' : ''}`} aria-live={active(run.status) ? 'off' : 'polite'}>{thinking ? <span className="ws-thinking" role="status">Thinking<span className="ws-thinking-dots" aria-hidden="true"><i /><i /><i /></span></span> : run.error || run.output || stream || 'No output.'}</div>
      {!inline && <><p>{total(run.usage || [])} tokens</p>{active(run.status) && <button className="btn light" disabled={cancelled} onClick={async () => { try { cancel(true); await api(`/executions/${id}/cancel`, 'POST'); } catch (e) { cancel(false); fail((e as Error).message); } }}><Square />{cancelled ? 'Cancellation requested' : 'Cancel run'}</button>}</>}
    </>}{!run && !error && <p>Loading run…</p>}
  </div>;
}
