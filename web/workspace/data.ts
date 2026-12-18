import { useCallback, useEffect, useState } from 'react';
import { api } from '../shared';
import type { Agent, Project, Provider, Template, Thread, Tool } from './types';

export function useWorkspaceData() {
  const [projects, setProjects] = useState<Project[]>([]), [threads, setThreads] = useState<Thread[]>([]), [agents, setAgents] = useState<Agent[]>([]), [providers, setProviders] = useState<Provider[]>([]), [templates, setTemplates] = useState<Template[]>([]), [tools, setTools] = useState<Tool[]>([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const refreshSidebar = useCallback(async () => { const [p, t] = await Promise.all([api<Project[]>('/projects'), api<Thread[]>('/threads')]); setProjects(p); setThreads(t); }, []);
  const refresh = useCallback(async () => {
    try {
      const [a, p, t, tools] = await Promise.all([api<Agent[]>('/agents'), api<Provider[]>('/credentials'), api<{ templates: Template[] }>('/agent-templates'), api<{ tools: string[]; definitions: Tool[] }>('/tools'), refreshSidebar()]);
      setAgents(a); setProviders(p); setTemplates(t.templates); setTools(tools.definitions); setError('');
    } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, [refreshSidebar]);
  useEffect(() => { void refresh(); const timer = setInterval(() => { if (!document.hidden) void refreshSidebar().catch(e => setError(e.message)); }, 15000); return () => clearInterval(timer); }, [refresh, refreshSidebar]);
  return { projects, threads, agents, providers, templates, tools, loading, error, refresh, refreshSidebar };
}
export type WorkspaceData = ReturnType<typeof useWorkspaceData>;
