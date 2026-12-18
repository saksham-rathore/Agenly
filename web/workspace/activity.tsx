import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { api } from '../shared';
import { date, total, type Run, type Usage } from './types';
import { ErrorText, Modal, Skeleton, StatusDot } from './primitives';
import { Result } from './result';
export function ActivityPage({ usage = false }: { usage?: boolean }) {
  const [runs, setRuns] = useState<Run[]>([]), [records, setRecords] = useState<Usage[]>([]), [selected, setSelected] = useState(''), [loading, setLoading] = useState(true), [error, setError] = useState('');
  async function load() { try { if (usage) setRecords((await api<{ records: Usage[] }>('/usage')).records); else setRuns(await api('/executions')); } catch (e) { setError((e as Error).message); } finally { setLoading(false); } }
  useEffect(() => { void load(); }, [usage]);
  return <div className="ws-page"><div className="ws-page-heading"><div><small>THE WHOLE PICTURE</small><h1>{usage ? 'Usage' : 'Run history'}</h1><p>{usage ? `${total(records)} tokens across your recorded runs.` : 'Every execution, in one place.'}</p></div></div><ErrorText error={error} />{loading ? <Skeleton /> : <div className="rows">{usage ? records.map((record, i) => <div key={i}><b>{record.model}<small>{record.provider}</small></b><span>{(record.inputTokens + record.outputTokens).toLocaleString()} tokens</span><span>{record.costUsd === null ? 'Not priced' : `$${Number(record.costUsd).toFixed(4)}`}</span><small>{date(record.createdAt)}</small></div>) : runs.map(run => <button key={run.id} onClick={() => setSelected(run.id)}><StatusDot status={run.status} /><b>{run.input}</b><span>{date(run.createdAt)}</span><ChevronRight /></button>)}{!(usage ? records : runs).length && <p>No activity yet.</p>}</div>}{selected && <Modal title="Run details" close={() => setSelected('')} wide><Result id={selected} refresh={() => void load()} /></Modal>}</div>;
}
