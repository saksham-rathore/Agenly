import { useState } from 'react';
import { Bot, CalendarClock, ChartNoAxesColumn, ChevronDown, ChevronsLeft, ChevronsRight, FolderPlus, KeyRound, LogOut, MessageSquare, MessageSquarePlus, Search, Settings, UserRound } from 'lucide-react';
import { session, logout } from '../shared';
import logoMark from '../mark.svg';
import logoWordmark from '../assets/agenly-logo.png';
import { relative, threadUrl, type Project, type Thread } from './types';
import { Skeleton, StatusDot } from './primitives';

export function Sidebar({ projects, threads, loading, selected, collapsed, collapse, navigate, addProject, newThread, openSettings }: { projects: Project[]; threads: Thread[]; loading: boolean; selected?: string; collapsed: boolean; collapse: () => void; navigate: (url: string) => void; addProject: () => void; newThread: () => void; openSettings: () => void }) {
  const [search, setSearch] = useState(''), [closed, setClosed] = useState<string[]>([]);
  const match = (value: string) => value.toLowerCase().includes(search.toLowerCase());
  const groups = [...projects.map(project => ({ id: project.id, name: project.name, project })), { id: '', name: 'Personal threads', project: undefined }];
  const destinations = [
    { url: '/workspace/agents', label: 'Agents', Icon: Bot },
    { url: '/workspace/providers', label: 'Providers', Icon: KeyRound },
    { url: '/workspace/automations', label: 'Automations', Icon: CalendarClock },
    { url: '/workspace/usage', label: 'Usage', Icon: ChartNoAxesColumn },
  ];
  return <div className={`ws-sidebar-content ${collapsed ? 'is-collapsed' : ''}`}>
    <div className="ws-sidebar-heading"><button className="ws-wordmark" onClick={() => navigate('/workspace')} aria-label="Workspace home"><img className={collapsed ? 'ws-brand-icon' : 'ws-brand-full'} src={collapsed ? logoMark : logoWordmark} alt="Agenly" /></button><button className="ws-icon" onClick={collapse} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>{collapsed ? <ChevronsRight /> : <ChevronsLeft />}</button></div>
    <div className="ws-sidebar-actions">{!collapsed && <div className="ws-search ws-sidebar-search"><Search /><input aria-label="Search projects and threads" placeholder="Search" value={search} onChange={event => setSearch(event.target.value)} /></div>}<button className="ws-primary-action" title="New thread" aria-label="New thread" onClick={newThread}><MessageSquarePlus /></button></div>
    <div className="ws-sidebar-section-title">{!collapsed && <span>Workspace</span>}{!collapsed && <small>{projects.length}</small>}</div>
    <nav className="ws-project-groups" aria-label="Projects and threads">{loading ? <Skeleton /> : groups.map(group => {
      const items = threads.filter(thread => (thread.projectId || '') === group.id && (match(thread.title) || match(group.name)));
      if (search && !items.length && !match(group.name)) return null;
      if (!group.project && !items.length && !search) return null;
      return <section className="ws-project-group" key={group.id}><div className="ws-project-heading">
        {!collapsed && <button className="ws-icon ws-fold" aria-label={`${closed.includes(group.id) ? 'Expand' : 'Collapse'} ${group.name}`} aria-expanded={!closed.includes(group.id)} onClick={() => setClosed(value => value.includes(group.id) ? value.filter(id => id !== group.id) : [...value, group.id])}><ChevronDown className={closed.includes(group.id) ? 'is-folded' : ''} /></button>}
        <button className="ws-project-name" title={group.name} onClick={() => navigate(group.project ? `/workspace/p/${group.id}` : '/workspace')}>{group.project ? <span className="ws-repo-initials">{group.name.slice(0, 1).toUpperCase()}</span> : <MessageSquare />}{!collapsed && <span>{group.name}</span>}</button>{!collapsed && group.project && <StatusDot status={group.project.status} />}
      </div>{!collapsed && !closed.includes(group.id) && <div className="ws-thread-links">{items.map(thread => <a href={threadUrl(thread)} onClick={event => { event.preventDefault(); navigate(threadUrl(thread)); }} key={thread.id} className={selected === thread.id ? 'is-selected' : ''} aria-current={selected === thread.id ? 'page' : undefined}><StatusDot status={thread.executions?.[0]?.status} /><span><b>{thread.title}</b><small>{group.project?.name || 'Personal'}{thread.automationId && <CalendarClock />}</small></span><time dateTime={thread.updatedAt}>{relative(thread.updatedAt)}</time></a>)}{group.project && !items.length && <button className="ws-empty-thread" onClick={() => { navigate(`/workspace/p/${group.id}`); newThread(); }}><MessageSquarePlus /> Start a thread</button>}</div>}</section>;
    })}{!loading && !projects.length && !collapsed && <button className="ws-add-inline" onClick={addProject}><FolderPlus /> Add your first project</button>}</nav>
    <div className="ws-sidebar-footer"><nav aria-label="Workspace settings"><button className="ws-nav-link" title="Settings" aria-label="Settings" onClick={openSettings}><Settings /></button>{destinations.map(({ url, label, Icon }) => <button className={`ws-nav-link ${location.pathname === url ? 'is-active' : ''}`} key={url} title={label} aria-label={label} aria-current={location.pathname === url ? 'page' : undefined} onClick={() => navigate(url)}><Icon />{!collapsed && <span>{label}</span>}</button>)}</nav><details className="ws-account"><summary aria-label="Account menu"><span className="ws-account-avatar"><UserRound /></span>{!collapsed && <span className="ws-account-name">{session?.user.email}</span>}<ChevronDown /></summary><div><button onClick={logout}><LogOut /> Sign out</button></div></details></div>
  </div>;
}
