import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronLeft, ChevronRight, Menu, PanelLeft, PanelRight, RefreshCw } from 'lucide-react';
import { api, logout, session } from './shared';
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
import { ModelPicker } from './workspace/model-picker';
import { threadUrl, type Thread } from './workspace/types';
import './workspace/workspace.css';

function NewThread({ data, projectId, close, navigate }: { data: WorkspaceData; projectId?: string; close: () => void; navigate: (url: string) => void }) {
  const [agentId, setAgentId] = useState(data.agents[0]?.id || ''), [project, setProject] = useState(projectId || ''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return <Modal title="New thread" close={close}><form className="ws-form" onSubmit={async event => { event.preventDefault(); setBusy(true); try { const thread = await api<Thread>('/threads', 'POST', { agentId, projectId: project || null }); await data.refreshSidebar(); close(); navigate(threadUrl(thread)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }}><ModelPicker label="Agent and model" value={agentId} onChange={setAgentId} choices={data.agents.map(agent => ({ value: agent.id, model: agent.model, provider: data.providers.find(provider => provider.id === agent.credentialId)?.provider || 'custom', description: agent.name }))} /><Combobox label="Project" value={project} onChange={setProject} options={[{ value: '', label: 'Personal thread' }, ...data.projects.filter(project => project.status === 'READY').map(project => ({ value: project.id, label: project.name }))]} /><ErrorText error={error} /><button className="btn light" disabled={busy || !agentId}>{busy ? 'Creating…' : 'Start thread'}<ChevronRight /></button></form></Modal>;
}
export function Workspace() {
  const data = useWorkspaceData();
  const [route, setRoute] = useState(location.pathname + location.search), [backgroundRoute, setBackgroundRoute] = useState('/workspace'), [collapsed, setCollapsed] = useState(false), [drawer, setDrawer] = useState(false), [panel, setPanel] = useState(false), [settingsOpen, setSettingsOpen] = useState(false), [projectModal, setProjectModal] = useState(false), [threadModal, setThreadModal] = useState(false), [threadDetail, setThreadDetail] = useState<Thread>(), [threadRevision, setThreadRevision] = useState(0), [toolbarError, setToolbarError] = useState(''), [toolbarBusy, setToolbarBusy] = useState(false), [narrow, setNarrow] = useState(matchMedia('(max-width: 899px)').matches);
  useEffect(() => initWorkspaceMotion(), []);
  useEffect(() => { const query = matchMedia('(max-width: 899px)'); const update = () => { setNarrow(query.matches); setDrawer(false); }; query.addEventListener('change', update); const back = () => setRoute(location.pathname + location.search); addEventListener('popstate', back); return () => { query.removeEventListener('change', update); removeEventListener('popstate', back); }; }, []);
  function navigate(url: string) {
    if (url === route) { setDrawer(false); return; }
    if (['agents', 'automations', 'providers', 'usage', 'runs'].includes(new URL(url, location.origin).pathname.split('/')[2] || '') && !management) setBackgroundRoute(route);
    const change = () => { history.pushState({}, '', url); flushSync(() => { setRoute(url); setDrawer(false); if (narrow) setPanel(false); }); };
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
    if (doc.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) doc.startViewTransition(change); else change();
  }
  const url = new URL(route, location.origin), parts = url.pathname.split('/'), section = parts[2] || '';
  const management = ['agents', 'automations', 'providers', 'usage', 'runs'].includes(section);
  const threadLocation = management ? new URL(backgroundRoute, location.origin) : url, threadParts = threadLocation.pathname.split('/'), projectId = threadParts[2] === 'p' ? threadParts[3] : undefined, threadId = threadParts[5] || threadLocation.searchParams.get('thread') || undefined;
  useEffect(() => { if (!threadId) return; const controller = new AbortController(); void api<Thread>(`/threads/${threadId}`, 'GET', undefined, controller.signal).then(setThreadDetail).catch(() => {}); return () => controller.abort(); }, [threadId]);
  const currentThread = data.threads.find(thread => thread.id === threadId) || (threadDetail?.id === threadId ? threadDetail : undefined);
  const title = ({ agents: 'Agents', automations: 'Schedules', providers: 'Providers', usage: 'Usage', runs: 'Run history' } as Record<string, string>)[section] || currentThread?.title || 'New thread';
  const projectName = data.projects.find(project => project.id === projectId)?.name || 'Workspace';
  async function renameThread() { if (!threadId) return; const name = prompt('Thread title', currentThread?.title || title); if (!name?.trim()) return; setToolbarBusy(true); setToolbarError(''); try { setThreadDetail(await api<Thread>(`/threads/${threadId}`, 'PATCH', { title: name.trim() })); await data.refreshSidebar(); setThreadRevision(value => value + 1); } catch (error) { setToolbarError((error as Error).message); } finally { setToolbarBusy(false); } }
  async function toggleArchive() { if (!threadId) return; setToolbarBusy(true); setToolbarError(''); try { setThreadDetail(await api<Thread>(`/threads/${threadId}`, 'PATCH', { archive: !currentThread?.archivedAt })); await data.refreshSidebar(); setThreadRevision(value => value + 1); } catch (error) { setToolbarError((error as Error).message); } finally { setToolbarBusy(false); } }
  const addProject = () => { setDrawer(false); setProjectModal(true); };
  const newThread = () => { setDrawer(false); if (!data.agents.length) navigate('/workspace/agents?new=1'); else navigate(projectId ? `/workspace/p/${projectId}` : '/workspace'); };
  const sidebar = <Sidebar projects={data.projects} threads={data.threads} agents={data.agents} loading={data.loading} selected={threadId} collapsed={!narrow && collapsed} navigate={navigate} addProject={addProject} newThread={newThread} openSettings={() => { setDrawer(false); setSettingsOpen(true); }} />;
  useEffect(() => { const close = (event: KeyboardEvent) => { if (event.key !== 'Escape') return; if (settingsOpen) setSettingsOpen(false); else if (management) navigate(backgroundRoute); }; window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close); }, [settingsOpen, management, backgroundRoute]);
  return <main className={`ws-app ${collapsed ? 'is-sidebar-collapsed' : ''}`}>
    {!narrow && <aside className="ws-sidebar">{sidebar}</aside>}{narrow && drawer && <Modal title="Workspace" close={() => setDrawer(false)} drawer>{sidebar}</Modal>}
    <div className="ws-main"><header className="ws-toolbar"><button className="ws-icon" aria-label={narrow ? 'Open sidebar' : collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => narrow ? setDrawer(true) : setCollapsed(!collapsed)}>{narrow ? <Menu /> : <PanelLeft />}</button><span className="ws-toolbar-divider" /><button className="ws-icon" aria-label="Back" onClick={() => history.back()}><ChevronLeft /></button><button className="ws-icon" aria-label="Forward" onClick={() => history.forward()}><ChevronRight /></button><div className="ws-toolbar-location"><span>{projectName}</span><ChevronRight /><b>{title}</b></div><div className="ws-toolbar-actions">{threadId && !management && <div className="ws-toolbar-thread-actions"><button disabled={toolbarBusy} onClick={() => void renameThread()}>Rename</button><button disabled={toolbarBusy} onClick={() => void toggleArchive()}>{currentThread?.archivedAt ? 'Unarchive' : 'Archive'}</button></div>}<button className="ws-icon" aria-label="Refresh workspace" title="Refresh workspace" onClick={() => void data.refresh()}><RefreshCw /></button>{!management && <button className={`ws-icon ${panel ? 'is-active' : ''}`} aria-label={panel ? 'Hide project details' : 'Show project details'} title="Project details" aria-expanded={panel} onClick={() => setPanel(!panel)}><PanelRight /></button>}</div></header>
      {(data.error || toolbarError) && <div className="ws-banner"><ErrorText error={toolbarError || data.error} /><button onClick={() => { if (toolbarError) setToolbarError(''); else void data.refresh(); }}>{toolbarError ? 'Dismiss' : 'Retry'}</button></div>}
      <div className="ws-route" key={`${management ? 'management' : route}:${threadRevision}`}>{data.loading ? <Skeleton /> : <ThreadView threadId={threadId} projectId={projectId} data={data} panel={panel} closePanel={() => setPanel(false)} narrow={narrow} navigate={navigate} addProject={addProject} addAgent={() => navigate('/workspace/agents?new=1')} />}</div>
    </div>{projectModal && <ProjectModal close={() => { setProjectModal(false); void data.refreshSidebar(); }} complete={project => { setProjectModal(false); void data.refreshSidebar(); navigate(`/workspace/p/${project.id}`); }} />}{threadModal && <NewThread data={data} projectId={projectId} close={() => setThreadModal(false)} navigate={navigate} />}
    {management && <div className="ws-slideover-backdrop" onClick={() => navigate(backgroundRoute)}><aside className="ws-slideover" onClick={event => event.stopPropagation()}><div className="ws-slideover-head"><strong>{title}</strong><button className="ws-icon" aria-label="Close panel" onClick={() => navigate(backgroundRoute)}>×</button></div><div className="ws-slideover-body">{section === 'agents' ? <AgentsPage data={data} initialCreate={url.searchParams.has('new')} /> : section === 'providers' ? <ProvidersPage data={data} /> : section === 'automations' ? <AutomationsPage data={data} navigate={navigate} /> : <ActivityPage usage={section === 'usage'} />}</div></aside></div>}
    {settingsOpen && <div className="ws-slideover-backdrop" onClick={() => setSettingsOpen(false)}><aside className="ws-slideover ws-settings-panel" onClick={event => event.stopPropagation()}><div className="ws-slideover-head"><strong>Settings</strong><button className="ws-icon" aria-label="Close settings" onClick={() => setSettingsOpen(false)}>×</button></div><div className="ws-settings-content"><small>Account</small><p>{session?.user.email}</p><button onClick={logout}>Sign out</button></div></aside></div>}
  </main>;
}
