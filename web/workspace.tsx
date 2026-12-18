import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronRight, Menu, PanelRight, RefreshCw } from 'lucide-react';
import { api } from './shared';
import { initWorkspaceMotion } from './motion';
import { useWorkspaceData, type WorkspaceData } from './workspace/data';
import { Sidebar } from './workspace/sidebar';
import { ThreadView } from './workspace/thread-view';
import { AgentsPage } from './workspace/agents';
import { ProvidersPage } from './workspace/providers';
import { AutomationsPage } from './workspace/automations';
import { ActivityPage } from './workspace/activity';
import { ProjectModal } from './workspace/project-modal';
import { Combobox, ErrorText, Modal, Skeleton } from './workspace/primitives';
import { threadUrl, type Thread } from './workspace/types';
import './workspace/workspace.css';

function NewThread({ data, projectId, close, navigate }: { data: WorkspaceData; projectId?: string; close: () => void; navigate: (url: string) => void }) {
  const [agentId, setAgentId] = useState(data.agents[0]?.id || ''), [project, setProject] = useState(projectId || ''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return <Modal title="New thread" close={close}><form className="ws-form" onSubmit={async event => { event.preventDefault(); setBusy(true); try { const thread = await api<Thread>('/threads', 'POST', { agentId, projectId: project || null }); await data.refreshSidebar(); close(); navigate(threadUrl(thread)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }}><Combobox label="Agent" value={agentId} onChange={setAgentId} options={data.agents.map(agent => ({ value: agent.id, label: agent.name, description: agent.model }))} /><Combobox label="Project" value={project} onChange={setProject} options={[{ value: '', label: 'Personal thread' }, ...data.projects.filter(project => project.status === 'READY').map(project => ({ value: project.id, label: project.name }))]} /><ErrorText error={error} /><button className="btn light" disabled={busy || !agentId}>{busy ? 'Creating…' : 'Start thread'}<ChevronRight /></button></form></Modal>;
}
export function Workspace() {
  const data = useWorkspaceData();
  const [route, setRoute] = useState(location.pathname + location.search), [collapsed, setCollapsed] = useState(false), [drawer, setDrawer] = useState(false), [panel, setPanel] = useState(false), [projectModal, setProjectModal] = useState(false), [threadModal, setThreadModal] = useState(false), [narrow, setNarrow] = useState(matchMedia('(max-width: 899px)').matches);
  useEffect(() => initWorkspaceMotion(), []);
  useEffect(() => { const query = matchMedia('(max-width: 899px)'); const update = () => { setNarrow(query.matches); setDrawer(false); }; query.addEventListener('change', update); const back = () => setRoute(location.pathname + location.search); addEventListener('popstate', back); return () => { query.removeEventListener('change', update); removeEventListener('popstate', back); }; }, []);
  function navigate(url: string) {
    if (url === route) { setDrawer(false); return; }
    const change = () => { history.pushState({}, '', url); flushSync(() => { setRoute(url); setDrawer(false); if (narrow) setPanel(false); }); };
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
    if (doc.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) doc.startViewTransition(change); else change();
  }
  const url = new URL(route, location.origin), parts = url.pathname.split('/'), section = parts[2] || '', projectId = section === 'p' ? parts[3] : undefined, threadId = parts[5] || url.searchParams.get('thread') || undefined;
  const management = ['agents', 'automations', 'providers', 'usage', 'runs'].includes(section);
  const title = ({ agents: 'Agents', automations: 'Scheduled tasks', providers: 'Providers', usage: 'Usage', runs: 'Run history' } as Record<string, string>)[section] || data.projects.find(project => project.id === projectId)?.name || 'Workspace';
  const addProject = () => { setDrawer(false); setProjectModal(true); };
  const newThread = () => { setDrawer(false); if (!data.agents.length) navigate('/workspace/agents?new=1'); else setThreadModal(true); };
  const sidebar = <Sidebar projects={data.projects} threads={data.threads} loading={data.loading} selected={threadId} collapsed={!narrow && collapsed} collapse={() => narrow ? setDrawer(false) : setCollapsed(!collapsed)} navigate={navigate} addProject={addProject} newThread={newThread} />;
  return <main className={`ws-app ${collapsed ? 'is-sidebar-collapsed' : ''}`}>
    {!narrow && <aside className="ws-sidebar">{sidebar}</aside>}{narrow && drawer && <Modal title="Workspace" close={() => setDrawer(false)} drawer>{sidebar}</Modal>}
    <div className="ws-main"><header className="ws-toolbar">{narrow && <button className="ws-icon" aria-label="Open sidebar" onClick={() => setDrawer(true)}><Menu /></button>}<span>Agenly</span><ChevronRight /><b>{title}</b><div className="ws-toolbar-actions"><button className="ws-icon" aria-label="Refresh workspace" onClick={() => void data.refresh()}><RefreshCw /></button>{!management && <button className={`ws-icon ${panel ? 'is-active' : ''}`} aria-label={panel ? 'Hide project details' : 'Show project details'} aria-expanded={panel} onClick={() => setPanel(!panel)}><PanelRight /></button>}</div></header>
      {data.error && <div className="ws-banner"><ErrorText error={data.error} /><button onClick={() => void data.refresh()}>Retry</button></div>}
      <div className={`ws-route ${management ? 'is-management' : ''}`} key={route}>{data.loading ? <Skeleton /> : section === 'agents' ? <AgentsPage data={data} initialCreate={url.searchParams.has('new')} /> : section === 'providers' ? <ProvidersPage data={data} /> : section === 'automations' ? <AutomationsPage data={data} navigate={navigate} /> : section === 'usage' || section === 'runs' ? <ActivityPage usage={section === 'usage'} /> : <ThreadView threadId={threadId} projectId={projectId} data={data} panel={panel} closePanel={() => setPanel(false)} narrow={narrow} navigate={navigate} addProject={addProject} addAgent={() => navigate('/workspace/agents?new=1')} />}</div>
    </div>{projectModal && <ProjectModal close={() => { setProjectModal(false); void data.refreshSidebar(); }} complete={project => { setProjectModal(false); void data.refreshSidebar(); navigate(`/workspace/p/${project.id}`); }} />}{threadModal && <NewThread data={data} projectId={projectId} close={() => setThreadModal(false)} navigate={navigate} />}
  </main>;
}
