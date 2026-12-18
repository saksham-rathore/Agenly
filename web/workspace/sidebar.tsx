import { useState } from 'react';
import { CalendarClock, ChartNoAxesColumn, ChevronDown, ChevronsLeft, ChevronsRight, FolderPlus, KeyRound, LogOut, MessageSquarePlus, Search, Settings, UserRound } from 'lucide-react';
import { session, logout } from '../shared';
import { relative, threadUrl, type Project, type Thread } from './types';
import { Skeleton, StatusDot } from './primitives';

export function Sidebar({ projects, threads, loading, selected, collapsed, collapse, navigate, addProject, newThread }: { projects: Project[]; threads: Thread[]; loading: boolean; selected?: string; collapsed: boolean; collapse: () => void; navigate: (url: string) => void; addProject: () => void; newThread: () => void }) {
  const [search, setSearch] = useState(''), [closed, setClosed] = useState<string[]>([]);
  const match = (value: string) => value.toLowerCase().includes(search.toLowerCase());
  const groups = [...projects.map(project => ({ id: project.id, name: project.name, project })), { id: '', name: 'Personal threads', project: undefined }];
  return <div className={`ws-sidebar-content ${collapsed ? 'is-collapsed' : ''}`}>
    <div className="ws-sidebar-heading"><button className="ws-wordmark" onClick={() => navigate('/workspace')} aria-label="Workspace home">{collapsed ? 'A' : 'AGENLY'}</button><button className="ws-icon" onClick={collapse} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>{collapsed ? <ChevronsRight /> : <ChevronsLeft />}</button></div>
    <div className="ws-sidebar-actions"><button className="ws-icon" title="New thread" aria-label="New thread" onClick={newThread}><MessageSquarePlus /></button><button className="ws-icon" title="Add project" aria-label="Add project" onClick={addProject}><FolderPlus /></button></div>
    {!collapsed && <><div className="ws-search"><Search /><input aria-label="Search projects and threads" placeholder="Search workspace" value={search} onChange={event => setSearch(event.target.value)} /></div>
      <nav className="ws-project-groups" aria-label="Projects and threads">{loading ? <Skeleton /> : groups.map((group, i) => {
        const items = threads.filter(thread => (thread.projectId || '') === group.id && (match(thread.title) || match(group.name)));
        if ((!items.length && (!group.project || !match(group.name)))) return null;
        return <section className="ws-project-group" key={group.id} style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}><div className="ws-project-heading">
          <button className="ws-icon" aria-label={`${closed.includes(group.id) ? 'Expand' : 'Collapse'} ${group.name}`} aria-expanded={!closed.includes(group.id)} onClick={() => setClosed(value => value.includes(group.id) ? value.filter(id => id !== group.id) : [...value, group.id])}><ChevronDown className={closed.includes(group.id) ? 'is-folded' : ''} /></button>
          <button className="ws-project-name" onClick={() => navigate(group.project ? `/workspace/p/${group.id}` : '/workspace')}><span className="ws-repo-initials">{group.name.slice(0, 2).toUpperCase()}</span><span>{group.name}</span></button>{group.project && <StatusDot status={group.project.status} />}
        </div>{!closed.includes(group.id) && <div className="ws-thread-links">{items.map(thread => <a href={threadUrl(thread)} onClick={event => { event.preventDefault(); navigate(threadUrl(thread)); }} key={thread.id} className={selected === thread.id ? 'is-selected' : ''} aria-current={selected === thread.id ? 'page' : undefined}><StatusDot status={thread.executions?.[0]?.status} /><span>{thread.title}{thread.automationId && <small><CalendarClock /> Scheduled</small>}</span><time dateTime={thread.updatedAt}>{relative(thread.updatedAt)}</time></a>)}{!items.length && <button className="ws-empty-thread" onClick={() => { navigate(`/workspace/p/${group.id}`); newThread(); }}>Start a thread</button>}</div>}</section>;
      })}{!loading && !projects.length && <button className="ws-add-inline" onClick={addProject}><FolderPlus /> Add a project</button>}</nav></>}
    <div className="ws-sidebar-footer"><nav aria-label="Workspace settings">{[['/workspace/agents', 'Settings and agents', Settings], ['/workspace/providers', 'Providers', KeyRound], ['/workspace/automations', 'Automations', CalendarClock], ['/workspace/usage', 'Usage', ChartNoAxesColumn]].map(([url, label, Icon]) => { const Glyph = Icon as typeof Settings; return <button className="ws-icon" key={url as string} title={label as string} aria-label={label as string} onClick={() => navigate(url as string)}><Glyph /></button>; })}</nav><details className="ws-account"><summary aria-label="Account menu"><UserRound />{!collapsed && <span>{session?.user.email}</span>}</summary><div><button onClick={logout}><LogOut /> Sign out</button></div></details></div>
  </div>;
}
