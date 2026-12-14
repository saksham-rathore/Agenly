import { useEffect, useState, type FormEvent } from 'react';
import { api, session } from './shared';

type Project = { id: string; name: string; status: string; repoUrl: string; error?: string };
type Thread = { id: string; title: string; projectId?: string; agentId: string; automationId?: string; archivedAt?: string };
type Execution = { id: string; input: string; output?: string; error?: string; status: string };
type Conversation = Thread & { executions: Execution[]; messages: { executionId: string; role: string; content: string }[] };
type Changes = { files: string[]; diff: string };
const threadUrl = (thread: Thread) => thread.projectId ? `/workspace/p/${thread.projectId}/t/${thread.id}` : `/workspace/threads?thread=${thread.id}`;

export function ProjectThreads({ agents }: { agents: { id: string; name: string }[] }) {
  const parts = location.pathname.split('/');
  const projectId = parts[2] === 'p' ? parts[3] : undefined;
  const threadId = parts[5] || new URLSearchParams(location.search).get('thread');
  const [projects, setProjects] = useState<Project[]>([]), [threads, setThreads] = useState<Thread[]>([]);
  const [conversation, setConversation] = useState<Conversation>(), [changes, setChanges] = useState<Changes>();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [live, setLive] = useState('');
  const project = projects.find(item => item.id === projectId);
  async function refresh() {
    const [p, t] = await Promise.all([api<Project[]>('/projects'), api<Thread[]>('/threads' + (projectId ? `?projectId=${projectId}` : ''))]);
    setProjects(p); setThreads(t);
    if (threadId) setConversation(await api<Conversation>(`/threads/${threadId}`));
  }
  useEffect(() => {
    let disposed = false;
    const update = () => { if (!disposed) void refresh().catch(e => { if (!disposed) setError(e.message); }); };
    update();
    const timer = setInterval(update, 8000);
    return () => { disposed = true; clearInterval(timer); };
  }, [projectId, threadId]);
  const running = conversation?.executions.find(run => run.status === 'RUNNING') ?? conversation?.executions.find(run => run.status === 'QUEUED');
  useEffect(() => {
    setLive('');
    if (!running) return;
    const controller = new AbortController();
    let cursor = '0';
    async function stream() {
      while (!controller.signal.aborted) {
        try {
          const response = await fetch(`/executions/${running!.id}/events`, { headers: { Authorization: `Bearer ${session!.token}`, 'Last-Event-ID': cursor }, signal: controller.signal });
          if (!response.ok || !response.body) throw new Error('Live updates unavailable');
          const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
          let pending = '';
          try {
            while (!controller.signal.aborted) {
              const chunk = await reader.read();
              if (chunk.done) break;
              const frames = (pending + chunk.value).split('\n\n'); pending = frames.pop()!;
              for (const frame of frames) {
                const id = frame.match(/^id: (.+)$/m)?.[1];
                if (id) cursor = id;
                const event = frame.match(/^event: (.+)$/m)?.[1];
                const payload = frame.match(/^data: (.+)$/m)?.[1];
                if (event === 'text_delta' && payload) setLive(value => value + JSON.parse(payload).text);
                if (['completed', 'failed', 'cancelled'].includes(event ?? '')) { await refresh(); return; }
              }
            }
          } finally { await reader.cancel().catch(() => {}); }
        } catch { if (controller.signal.aborted) return; }
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
    }
    void stream();
    return () => controller.abort();
  }, [running?.id]);
  async function action(fn: () => Promise<void>) {
    setBusy(true); setError('');
    try { await fn(); await refresh(); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget, data = new FormData(form);
    void action(async () => { const p = await api<Project>('/projects', 'POST', { repoUrl: data.get('repoUrl'), githubToken: data.get('githubToken') || undefined }); form.reset(); location.assign(`/workspace/p/${p.id}`); });
  }
  function newThread(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    void action(async () => { const thread = await api<Thread>('/threads', 'POST', { agentId: data.get('agentId'), projectId }); location.assign(threadUrl(thread)); });
  }
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget, data = new FormData(form);
    void action(async () => { await api(`/threads/${threadId}/messages`, 'POST', { input: data.get('input'), agentId: data.get('agentId') || undefined }); form.reset(); setChanges(undefined); });
  }
  return <div className="projectThreads">
    {error && <p role="alert" className="error">{error}</p>}
    <details className="projectConnect"><summary>Connect a GitHub repository</summary><form onSubmit={connect}>
      <label>Repository URL<input name="repoUrl" type="url" placeholder="https://github.com/owner/repo" required /></label>
      <label>Private repository token (optional)<input name="githubToken" type="password" autoComplete="off" /></label>
      <button className="btn light" disabled={busy}>Connect repository</button>
    </form></details>
    <div className="threadLayout">
      <nav className="threadSidebar" aria-label="Projects and threads">
        <h3>Projects</h3>
        {projects.map(p => <a key={p.id} href={`/workspace/p/${p.id}`} aria-current={p.id === projectId ? 'page' : undefined}>{p.name}<small>{p.status}</small></a>)}
        {!projects.length && <p>No repositories connected.</p>}
        <h3>Threads</h3>
        {threads.map(t => <a key={t.id} href={threadUrl(t)} aria-current={t.id === threadId ? 'page' : undefined}>{t.title}{t.automationId && <small>Scheduled task</small>}</a>)}
        {!threads.length && <p>No threads yet.</p>}
        <form onSubmit={newThread}><label>Agent<select name="agentId" required>{agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <button className="btn light" disabled={busy || !agents.length || (!!project && project.status !== 'READY')}>New thread</button></form>
      </nav>
      <div className="threadConversation">
        {project && <div className="projectInfo"><h3>{project.name}</h3><p>{project.error || project.status}</p><div className="row">
          <button disabled={busy || project.status === 'CLONING'} onClick={() => void action(async () => { await api(`/projects/${project.id}/sync`, 'POST'); })}>Sync repository</button>
          <button disabled={busy || project.status === 'CLONING'} onClick={() => { if (confirm('Delete this project and all its local files? Thread history will be kept.')) void action(async () => { await api(`/projects/${project.id}`, 'DELETE'); location.assign('/workspace/projects'); }); }}>Delete project</button>
        </div></div>}
        {conversation ? <>
          <form className="row" onSubmit={event => { event.preventDefault(); const title = new FormData(event.currentTarget).get('title'); void action(async () => { await api(`/threads/${threadId}`, 'PATCH', { title }); }); }}>
            <input aria-label="Thread title" name="title" key={conversation.title} defaultValue={conversation.title} maxLength={200} required /><button disabled={busy}>Rename</button>
            <button type="button" disabled={busy} onClick={() => void action(async () => { await api(`/threads/${threadId}`, 'PATCH', { archive: !conversation.archivedAt }); })}>{conversation.archivedAt ? 'Unarchive' : 'Archive'}</button>
          </form>
          <div className="threadMessages" aria-label="Conversation">
            {conversation.executions.map(run => <article key={run.id}>
              <small>You</small><p>{run.input}</p><small>Agent · {run.status}</small>
              <p>{run.error || run.output || (run.id === running?.id ? live : '') || 'Waiting for a response…'}</p>
              {conversation.messages.filter(m => m.executionId === run.id && m.role === 'tool').map((m, i) => <details key={i}><summary>Tool result</summary><pre>{m.content}</pre></details>)}
              {['RUNNING', 'QUEUED'].includes(run.status) && <button disabled={busy} onClick={() => void action(async () => { await api(`/executions/${run.id}/cancel`, 'POST'); })}>Cancel run</button>}
            </article>)}
          </div>
          {!conversation.archivedAt && <form onSubmit={send}><label>Message<textarea name="input" required maxLength={100000} rows={4} /></label>
            <div className="row"><label>Agent<select name="agentId" defaultValue={conversation.agentId}>{agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><button className="btn orange" disabled={busy}>Send message</button></div></form>}
          {conversation.projectId && <div className="threadChanges"><button disabled={busy} onClick={() => void action(async () => { setChanges(await api<Changes>(`/threads/${threadId}/changes`)); })}>View changes</button>
            {changes && <><p>{changes.files.length} changed files</p><ul>{changes.files.map(file => <li key={file}>{file}</li>)}</ul><pre>{changes.diff || 'No changes yet.'}</pre></>}
          </div>}
        </> : <p>Select a thread or start a conversation with an agent.</p>}
      </div>
    </div>
  </div>;
}
