import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  LayoutGrid,
  Bot,
  CalendarClock,
  History,
  Layers3,
  ChartNoAxesColumn,
  LogOut,
  Plus,
  Play,
  X,
  Menu,
  ArrowRight,
  Pencil,
  RefreshCw,
  KeyRound,
  ChevronRight,
  ScanSearch,
  CodeXml,
  Sun,
} from "lucide-react";
import { Brand, session, api, logout } from "./shared";
import { ProjectThreads } from "./project-threads";
type Provider = { id: string; name: string; provider: string };
type Agent = {
  id: string;
  name: string;
  credentialId: string;
  model: string;
  enabledTools: string[];
  systemPrompt: string;
  maxIterations: number;
  timeoutSeconds: number;
  tokenBudget: number;
  description?: string;
  templateKey?: string;
  defaultProjectId?: string;
  maxOutputTokens: number;
};
type AgentTemplate = { key: string; name: string; description: string; systemPrompt: string; suggestedTools: string[]; limits: { maxIterations: number; timeoutSeconds: number; tokenBudget: number; maxOutputTokens: number } };
type Run = {
  id: string;
  input: string;
  agentId: string;
  status: string;
  output?: string;
  error?: string;
  createdAt: string;
  messages?: {
    role: string;
    content: string;
    toolCalls?: { name: string }[];
  }[];
  usage?: Usage[];
};
type Schedule = {
  id: string;
  name: string;
  status: string;
  cron?: string;
  runAt?: string;
  timezone: string;
  nextRunAt?: string;
  agentId: string;
  prompt: string;
  projectId?: string;
  threadMode: string;
  retryLimit: number;
  notifyUrl?: string;
};
type Usage = {
  inputTokens: number;
  outputTokens: number;
  model: string;
  provider: string;
  costUsd: string | null;
  createdAt: string;
};
const pages = [
  ["", "Overview", LayoutGrid],
  ["agents", "Agents", Bot],
  ["projects", "Projects", CodeXml],
  ["threads", "Threads", History],
  ["automations", "Automations", CalendarClock],
  ["runs", "Run history", History],
  ["providers", "Providers", Layers3],
  ["usage", "Usage", ChartNoAxesColumn],
] as const;
const section = location.pathname.split("/")[2] || "";
const projectArea = ['projects', 'threads', 'p'].includes(section);
const date = (iso: string) => new Date(iso).toLocaleString();
const providers = [
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "groq",
  "deepseek",
  "ollama",
  "custom",
];
const active = (s: string) => ["RUNNING", "QUEUED"].includes(s);
const total = (records: Usage[]) =>
  records
    .reduce((n, u) => n + u.inputTokens + u.outputTokens, 0)
    .toLocaleString();
function Modal({
  close,
  children,
}: {
  close: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      aria-labelledby="workspace-dialog-title"
    >
      <button className="dismiss" aria-label="Close" onClick={close}>
        <X />
      </button>
      {children}
    </dialog>
  );
}
function Result({ id, refresh }: { id: string; refresh: () => void }) {
  const [run, set] = useState<Run>(),
    [error, fail] = useState(""),
    [stream, append] = useState(""),
    [cancelled, cancel] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    const signal = c.signal;
    async function load() {
      const read = () =>
        api<Run>("/executions/" + id, "GET", undefined, signal);
      let r = await read();
      set(r);
      if (!active(r.status)) return;
      try {
        const response = await fetch("/executions/" + id + "/events", {
          headers: { Authorization: "Bearer " + session!.token },
          signal,
        });
        if (!response.ok || !response.body) throw Error();
        const reader = response.body
          .pipeThrough(new TextDecoderStream())
          .getReader();
        let pending = "",
          done = false;
        while (!done) {
          const chunk = await reader.read();
          if (chunk.done) break;
          const frames = (pending + chunk.value).split("\n\n");
          pending = frames.pop()!;
          for (const frame of frames) {
            const event = frame.match(/event: (.+)/)?.[1];
            if (event === "text_delta") {
              const text = JSON.parse(frame.match(/data: (.+)/)![1]).text;
              append((v) => v + text);
            }
            if (event === "started")
              set((previous) => previous && { ...previous, status: "RUNNING" });
            if (event === "tool_started") {
              const name = JSON.parse(frame.match(/data: (.+)/)![1]).name;
              append((value) => value + "\nUsing " + name + "…\n");
            }
            if (["completed", "failed", "cancelled"].includes(event || ""))
              done = true;
            if (frame.startsWith(": heartbeat")) {
              r = await read();
              set(r);
              done = !active(r.status);
            }
          }
        }
        await reader.cancel();
      } catch {
        if (signal.aborted) return;
      }
      do {
        r = await read();
        set(r);
        if (active(r.status))
          await new Promise((resolve) => setTimeout(resolve, 3000));
      } while (active(r.status) && !signal.aborted);
      if (!signal.aborted) refresh();
    }
    load().catch((e) => {
      if (!signal.aborted) fail(e.message);
    });
    return () => c.abort();
  }, [id]);
  return (
    <>
      <h2 id="workspace-dialog-title">Run details</h2>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {run ? (
        <div className="result">
          <small>
            {run.status} · {date(run.createdAt)}
          </small>
          <h4>Task</h4>
          <p>{run.input}</p>
          {run.messages?.map((m, i) =>
            m.role === "tool" ? (
              <details key={i}>
                <summary>Tool result</summary>
                <pre>{m.content}</pre>
              </details>
            ) : (
              m.toolCalls?.map((t, j) => (
                <code key={i + "-" + j}>{t.name} </code>
              ))
            ),
          )}
          <h4>Output</h4>
          <p aria-live="polite">
            {run.error || run.output || stream || "Waiting for a response…"}
          </p>
          <p>{total(run.usage || [])} tokens</p>
          {active(run.status) && (
            <button
              className="btn light"
              disabled={cancelled}
              onClick={async () => {
                try {
                  cancel(true);
                  await api("/executions/" + id + "/cancel", "POST");
                } catch (e) {
                  cancel(false);
                  fail((e as Error).message);
                }
              }}
            >
              {cancelled ? "Cancellation requested" : "Cancel run"}
            </button>
          )}
        </div>
      ) : (
        !error && "Loading…"
      )}
    </>
  );
}
export function Workspace() {
  const [agents, setAgents] = useState<Agent[]>([]),
    [keys, setKeys] = useState<Provider[]>([]),
    [runs, setRuns] = useState<Run[]>([]),
    [schedules, setSchedules] = useState<Schedule[]>([]),
    [usage, setUsage] = useState<Usage[]>([]),
    [tools, setTools] = useState<string[]>([]);
  const [loading, load] = useState(true),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [menu, toggle] = useState(false);
  const [modal, show] = useState(""),
    [id, pick] = useState(""),
    [provider, choose] = useState("openai"),
    [key, connect] = useState(""),
    [models, list] = useState<string[]>([]),
    [hint, note] = useState(""),
    [recurring, repeat] = useState(false);
  const [history, view] = useState<Run[]>([]);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [templates, setTemplates] = useState<AgentTemplate[]>([]), [templateKey, setTemplateKey] = useState('');
  const template = templates.find(t => t.key === templateKey);
  const [toolDetails, setToolDetails] = useState<{ name: string; description: string; risk: string }[]>([]);
  const [preview, setPreview] = useState<{ nextRuns: string[]; description: string }>();
  const schedule = schedules.find(s => s.id === id);
  const agent = agents.find((a) => a.id === id);
  async function refresh() {
    fail("");
    try {
      if (section === "usage") {
        setUsage((await api<{ records: Usage[] }>("/usage")).records);
        return;
      }
      const [a, k, r, s, t] = await Promise.all([
        api<Agent[]>("/agents"),
        api<Provider[]>("/credentials"),
        !section || section === "runs" ? api<Run[]>("/executions") : [],
        section === "automations" ? api<Schedule[]>("/automations") : [],
        api<{ tools: string[]; definitions: { name: string; description: string; risk: string }[] }>("/tools"),
      ]);
      setAgents(a);
      setKeys(k);
      setRuns(r);
      setSchedules(s);
      setTools(t.tools);
      setToolDetails(t.definitions);
      setProjects(await api('/projects'));
      setTemplates((await api<{ templates: AgentTemplate[] }>('/agent-templates')).templates);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      load(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    if (modal !== "Agent" || !key) return;
    const c = new AbortController();
    list([]);
    note("Loading model catalog…");
    api<{ models: string[] }>(
      "/credentials/" + key + "/models",
      "GET",
      undefined,
      c.signal,
    )
      .then((r) => {
        list(r.models);
        note(r.models.length + " models available. Choose one or enter an ID.");
      })
      .catch(() => {
        if (!c.signal.aborted)
          note("Catalog unavailable. Check your provider connection before saving.");
      });
    return () => c.abort();
  }, [modal, key]);
  function open(name: string, value = "") {
    fail("");
    pick(value);
    choose("openai");
    repeat(Boolean(schedules.find(s => s.id === value)?.cron));
    setPreview(undefined);
    setTemplateKey('');
    connect(
      agents.find((a) => a.id === value)?.credentialId || keys[0]?.id || "",
    );
    show(name);
  }
  async function action(fn: () => Promise<void>) {
    wait(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget),
      v = Object.fromEntries(form) as Record<string, string>;
    void action(async () => {
      if (modal === "Provider") {
        const p = await api<Provider>("/credentials", "POST", {
          ...v,
          apiKey: v.apiKey || "ollama",
        });
        setKeys((old) => [p, ...old]);
        open("Agent");
        connect(p.id);
        return;
      }
      if (modal === "Rotate key")
        await api("/credentials/" + id, "PATCH", { apiKey: v.apiKey });
      if (modal === "Agent")
        await api("/agents" + (id ? "/" + id : ""), id ? "PATCH" : "POST", {
          ...v,
          defaultProjectId: v.defaultProjectId || null,
          templateKey: templateKey || agent?.templateKey || null,
          enabledTools: form.getAll("enabledTools"),
          maxIterations: Number(v.maxIterations),
          timeoutSeconds: Number(v.timeoutSeconds),
          tokenBudget: Number(v.tokenBudget),
          maxOutputTokens: Number(v.maxOutputTokens),
        });
      if (modal === "Run agent") {
        const r = await api<Run>("/executions", "POST", v);
        open("Run details", r.id);
        return;
      }
      if (modal === "Automation") {
        if (v.runAt && Date.parse(v.runAt) <= Date.now())
          throw Error("Choose a time in the future.");
        await api("/automations" + (schedule ? '/' + schedule.id : ''), schedule ? 'PATCH' : 'POST', {
          ...v,
          runAt: v.runAt ? new Date(v.runAt).toISOString() : undefined,
          projectId: v.projectId || null,
          notifyUrl: v.notifyUrl || null,
          retryLimit: Number(v.retryLimit),
        });
        if (section !== "automations") {
          location.assign("/workspace/automations");
          return;
        }
      }
      show("");
      await refresh();
    });
  }
  const agentSelect = (
    <label>
      Agent
      <select name="agentId" defaultValue={schedule?.agentId || id || agents[0]?.id} required>
        {agents.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
  const runRows = (items: Run[]) => (
    <div className="rows">
      {items.length ? (
        items.map((r) => (
          <button key={r.id} onClick={() => open("Run details", r.id)}>
            <b>{r.input}</b>
            <span>{date(r.createdAt)}</span>
            <small>{r.status}</small>
            <ChevronRight />
          </button>
        ))
      ) : (
        <p>No runs yet.</p>
      )}
    </div>
  );
  const newItem =
    section === "providers" || !keys.length
      ? "Provider"
      : section === "automations" && agents.length
        ? "Automation"
        : section === "runs" && agents.length
          ? "Run agent"
          : "Agent";
  const title = section === 'p' ? 'Project' : pages.find(([path]) => path === section)?.[1] || "Overview";
  return (
    <main className="workspace">
      <aside className={menu ? "open" : ""}>
        <Brand />
        <small>WORKSPACE</small>
        {pages.map(([path, label, Icon]) => (
          <a
            key={path}
            className={section === path ? "selected" : ""}
            href={"/workspace" + (path ? "/" + path : "")}
          >
            <Icon />
            {label}
          </a>
        ))}
        <div className="account">{session!.user.email}</div>
        <button onClick={logout}>
          <LogOut />
          Sign out
        </button>
      </aside>
      <div className="surface">
        <div className="crumb">
          <button
            className="mobile"
            aria-label="Toggle navigation"
            aria-expanded={menu}
            onClick={() => toggle(!menu)}
          >
            <Menu />
          </button>{" "}
          Workspace <ChevronRight />
          {title}
          <button
            aria-label="Refresh"
            className="push"
            onClick={() => {
              load(true);
              void refresh();
            }}
          >
            <RefreshCw />
          </button>
        </div>
        <section className="content">
          <div className="between">
            <h1>{section ? title : "My agents"}</h1>
            {section !== "usage" && !projectArea && !loading && (
              <button className="btn orange" onClick={() => open(newItem)}>
                <Plus />
                {newItem === "Provider"
                  ? "Connect provider"
                  : newItem === "Agent"
                    ? "New agent"
                    : newItem === "Automation"
                      ? "New automation"
                      : "Run agent"}
              </button>
            )}
          </div>
          {!modal && error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {loading ? (
            <p>Loading workspace…</p>
          ) : (
            <>
              {projectArea && <ProjectThreads agents={agents} />}
              {(!section || section === "agents") && (
                <div className="cards">
                  {agents.map((a, i) => {
                    const Icon = [ScanSearch, CodeXml, Sun][i % 3];
                    return (
                      <article className="card" key={a.id}>
                        <div className="between">
                          <i className={"tile c" + (i % 3)}>
                            <Icon />
                          </i>
                          <button
                            aria-label={"Edit " + a.name}
                            onClick={() => open("Agent", a.id)}
                          >
                            <Pencil />
                          </button>
                        </div>
                        <b>{a.name}</b>
                        <span>{a.model}</span>
                        {a.description && <p>{a.description}</p>}
                        <div className="when">
                          <button disabled={busy} onClick={() => void action(async () => { await api(`/agents/${a.id}/duplicate`, 'POST'); await refresh(); })}>Duplicate</button>
                          <button onClick={() => open("Run agent", a.id)}>
                            <Play />
                            Run
                          </button>
                          <button onClick={() => open("Automation", a.id)}>
                            <CalendarClock />
                            Schedule
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
              {!agents.length &&
                section !== "providers" &&
                section !== "usage" && (
                  <div className="empty">
                    <Bot />
                    <h3>Build your first agent</h3>
                    <p>
                      {keys.length
                        ? "Choose a model, give it instructions, and select its tools."
                        : "Connect a model provider to start building your first agent."}
                    </p>
                    <button className="btn dark" onClick={() => open(newItem)}>
                      {keys.length ? "Create agent" : "Connect provider"}
                      <ArrowRight />
                    </button>
                  </div>
                )}
              {(!section || section === "runs") && agents.length > 0 && (
                <>
                  <h3>Recent runs</h3>
                  {runRows(section ? runs : runs.slice(0, 5))}
                </>
              )}
              {section === "providers" && (
                <div className="rows">
                  {!keys.length && (
                    <p>
                      Connect a provider to use its models. API keys are
                      encrypted at rest.
                    </p>
                  )}
                  {keys.map((k) => (
                    <div key={k.id}>
                      <b>{k.name}</b>
                      {k.provider}
                      <button onClick={() => open("Rotate key", k.id)}>
                        <KeyRound />
                        Update key
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {section === "automations" && (
                <div className="rows">
                  {!schedules.length && agents.length > 0 && (
                    <p>
                      Schedule an agent to run once or on a recurring basis.
                    </p>
                  )}
                  {schedules.map((s) => (
                    <div key={s.id}>
                      <b>{s.name}</b>
                      <span>
                        {s.cron ? s.cron + " · " + s.timezone : date(s.runAt!)}
                        <br />
                        {s.nextRunAt && s.status === "ACTIVE"
                          ? "Next " + date(s.nextRunAt)
                          : s.status}
                      </span>
                      <button disabled={busy} onClick={() => open('Automation', s.id)}>Edit</button>
                      <button disabled={busy} onClick={() => void action(async () => {
                        const run = await api<{ threadId: string }>(`/automations/${s.id}/run`, 'POST');
                        location.assign(`/workspace/threads?thread=${run.threadId}`);
                      })}>Run now</button>
                      <button
                        disabled={busy}
                        onClick={() =>
                          action(async () => {
                            view(
                              await api<Run[]>(
                                "/automations/" + s.id + "/history",
                              ),
                            );
                            open("Schedule history");
                          })
                        }
                      >
                        History
                      </button>
                      {(s.cron || Date.parse(s.runAt!) > Date.now()) && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            action(async () => {
                              await api("/automations/" + s.id, "PATCH", {
                                status:
                                  s.status === "ACTIVE" ? "PAUSED" : "ACTIVE",
                              });
                              await refresh();
                            })
                          }
                        >
                          {s.status === "ACTIVE" ? "Pause" : "Resume"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {section === "usage" && (
                <>
                  <h3>{total(usage)} tokens</h3>
                  <p>Across the latest {usage.length} model requests</p>
                  <div className="rows">
                    {usage.map((u, i) => (
                      <div key={i}>
                        <b>
                          {u.provider} · {u.model}
                        </b>
                        <span>{date(u.createdAt)}</span>
                        {u.inputTokens} in · {u.outputTokens} out{" "}
                        {u.costUsd && "$" + u.costUsd}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </section>
      </div>
      {modal && (
        <Modal
          close={() => {
            show("");
            fail("");
          }}
        >
          {modal === "Run details" ? (
            <Result id={id} refresh={refresh} />
          ) : modal === "Schedule history" ? (
            <>
              <h2 id="workspace-dialog-title">{modal}</h2>
              {runRows(history)}
            </>
          ) : (
            <form key={modal} onSubmit={submit}>
              <h2 id="workspace-dialog-title">
                {modal === "Agent"
                  ? id
                    ? "Edit agent"
                    : "New agent"
                  : modal === "Provider"
                    ? "Connect provider"
                    : modal === "Automation"
                      ? "New automation"
                      : modal}
              </h2>
              {modal === "Provider" && (
                <>
                  <label>
                    Provider
                    <select
                      name="provider"
                      value={provider}
                      onChange={(e) => choose(e.target.value)}
                    >
                      {providers.map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Connection name
                    <input
                      required
                      name="name"
                      maxLength={100}
                      placeholder="My account"
                    />
                  </label>
                  {["custom", "ollama"].includes(provider) && (
                    <label>
                      API base URL
                      <input
                        type="url"
                        name="baseUrl"
                        defaultValue={
                          provider === "ollama"
                            ? "http://localhost:11434/v1"
                            : ""
                        }
                        required
                      />
                    </label>
                  )}
                </>
              )}
              {["Provider", "Rotate key"].includes(modal) && (
                <label>
                  API key {provider === "ollama" ? "(optional)" : ""}
                  <input
                    name="apiKey"
                    autoComplete="off"
                    type="password"
                    required={provider !== "ollama"}
                  />
                </label>
              )}
              {modal === "Agent" && (
                <>
                  {!agent && <label>Start from a template<select value={templateKey} onChange={event => setTemplateKey(event.target.value)}><option value="">Custom agent</option>{templates.map(t => <option key={t.key} value={t.key}>{t.name}</option>)}</select></label>}
                  <label>
                    Agent name
                    <input
                      required
                      name="name"
                      key={'name-' + templateKey}
                      defaultValue={agent?.name || template?.name}
                      maxLength={100}
                      placeholder="Research Scout"
                    />
                  </label>
                  <label>Description<textarea key={'description-' + templateKey} name="description" maxLength={2000} defaultValue={agent?.description || template?.description} /></label>
                  <label>Default project<select name="defaultProjectId" defaultValue={agent?.defaultProjectId || ''}><option value="">No project</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                  <label>
                    Provider
                    <select
                      required
                      name="credentialId"
                      value={key}
                      onChange={(e) => connect(e.target.value)}
                    >
                      {keys.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.name} · {k.provider}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Model
                    <input
                      key={key}
                      list="models"
                      required
                      name="model"
                      defaultValue={
                        agent?.credentialId === key ? agent.model : ""
                      }
                      placeholder="Choose or type a model ID"
                    />
                    <datalist id="models">
                      {models.map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                    <span>{hint}</span>
                  </label>
                  <label>
                    Instructions
                    <textarea
                      name="systemPrompt"
                      key={'prompt-' + templateKey}
                      required
                      defaultValue={agent?.systemPrompt || template?.systemPrompt}
                      maxLength={100000}
                      placeholder="What should this agent do?"
                    />
                  </label>
                  <fieldset>
                    <legend>Allowed tools</legend>
                    {tools.map((t) => (
                      <label className="check" key={templateKey + t} title={toolDetails.find(detail => detail.name === t)?.description}>
                        <input
                          type="checkbox"
                          name="enabledTools"
                          value={t}
                          defaultChecked={(agent?.enabledTools || template?.suggestedTools || []).includes(t)}
                        />
                        {t.replaceAll("_", " ")}
                        {toolDetails.find(detail => detail.name === t)?.risk === 'high' && ' — High risk'}
                      </label>
                    ))}
                  </fieldset>
                  <details>
                    <summary>Execution limits</summary>
                    {(
                      [
                        ["maxIterations", "Iterations", 20, 100],
                        ["timeoutSeconds", "Timeout in seconds", 600, 3600],
                        ["tokenBudget", "Token budget", 100000, 10000000],
                        ["maxOutputTokens", "Maximum output tokens", 4096, 32768],
                      ] as const
                    ).map(([name, label, value, max]) => (
                      <label key={templateKey + name}>
                        {label}
                        <input
                          type="number"
                          name={name}
                          required
                          min="1"
                          max={max}
                          defaultValue={agent?.[name] ?? template?.limits[name] ?? value}
                        />
                      </label>
                    ))}
                  </details>
                </>
              )}
              {modal === "Run agent" && (
                <>
                  {agentSelect}
                  <label>
                    Task
                    <textarea
                      required
                      maxLength={100000}
                      name="input"
                      placeholder="What should your agent work on?"
                    />
                  </label>
                </>
              )}
              {modal === "Automation" && (
                <>
                  {agentSelect}
                  <label>
                    Name
                    <input name="name" required maxLength={100} defaultValue={schedule?.name} />
                  </label>
                  <label>
                    Task
                    <textarea name="prompt" required maxLength={100000} defaultValue={schedule?.prompt} />
                  </label>
                  <label>
                    Schedule
                    <select value={recurring ? 'cron' : 'once'} onChange={(e) => repeat(e.target.value === "cron")}>
                      <option value="once">Once</option>
                      <option value="cron">Recurring</option>
                    </select>
                  </label>
                  <label>
                    {Intl.DateTimeFormat().resolvedOptions().timeZone}
                    {recurring ? (
                      <input
                        required
                        name="cron"
                        defaultValue={schedule?.cron}
                        placeholder="0 9 * * 1-5"
                        pattern="(\S+\s+){4}\S+"
                      />
                    ) : (
                      <input required type="datetime-local" name="runAt" defaultValue={schedule?.runAt ? new Date(Date.parse(schedule.runAt) - new Date(schedule.runAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''} />
                    )}
                    {recurring && (
                      <span>
                        Use five cron fields. 0 9 * * 1-5 runs weekdays at 9 AM.
                      </span>
                    )}
                  </label>
                  <label>Timezone<input name="timezone" required defaultValue={schedule?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone} /></label>
                  <label>Project<select name="projectId" defaultValue={schedule?.projectId || ''}><option value="">Agent's default project</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                  <label>Thread behavior<select name="threadMode" defaultValue={schedule?.threadMode || 'NEW_THREAD_EACH_RUN'}><option value="NEW_THREAD_EACH_RUN">New thread for each run</option><option value="SAME_THREAD">Continue the same thread</option></select></label>
                  <label>Status<select name="status" defaultValue={schedule?.status || 'ACTIVE'}><option value="ACTIVE">Active</option><option value="PAUSED">Paused</option></select></label>
                  <label>Notification URL (optional)<input type="url" name="notifyUrl" defaultValue={schedule?.notifyUrl || ''} /></label>
                  {recurring && <><button type="button" disabled={busy} onClick={event => {
                    const form = new FormData(event.currentTarget.form!);
                    void action(async () => { setPreview(await api('/automations/preview?' + new URLSearchParams({ cron: String(form.get('cron')), timezone: String(form.get('timezone')) }))); });
                  }}>Preview next runs</button>{preview && <div><p>{preview.description}</p><ol>{preview.nextRuns.map(time => <li key={time}>{date(time)}</li>)}</ol></div>}</>}
                  <label>
                    Retries
                    <input
                      name="retryLimit"
                      type="number"
                      min="0"
                      max="10"
                      required
                      defaultValue={schedule?.retryLimit ?? 2}
                    />
                  </label>
                </>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <button className="btn dark" disabled={busy}>
                {busy
                  ? "Saving…"
                  : modal === "Provider"
                    ? "Connect and create agent"
                    : modal === "Run agent"
                      ? modal
                      : "Save"}
                <ArrowRight />
              </button>
            </form>
          )}
        </Modal>
      )}
    </main>
  );
}
