import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Bot,
  CalendarClock,
  ChartNoAxesColumn,
  CircleCheck,
  Clock3,
  CodeXml,
  History,
  LayoutGrid,
  Play,
  Plus,
  ScanSearch,
  Sun,
  Unplug,
  X,
  PanelLeft,
  ChevronRight,
  Layers3,
  Settings2,
} from 'lucide-react';
import { Brand, Header, Start, session } from './shared';

const examples = [
  {
    name: 'Research Scout',
    icon: ScanSearch,
    model: 'GPT-4o',
    schedule: 'Daily at 8:00 AM',
    task: 'Read the notes in this workspace and summarize the most important findings.',
    result: 'Reviewed 6 notes and grouped the findings into 3 research themes.',
  },
  {
    name: 'Code Reviewer',
    icon: CodeXml,
    model: 'Claude Sonnet',
    schedule: 'On demand',
    task: 'Review the changes in the workspace and flag anything that could break a build.',
    result: 'Reviewed 12 files and flagged 2 missing error checks.',
  },
  {
    name: 'Daily Brief',
    icon: Sun,
    model: 'Gemini Flash',
    schedule: 'Weekdays at 9:00 AM',
    task: 'Turn the updates in my prompt into a short morning brief with clear priorities.',
    result: 'Prepared a brief with 3 priorities and 2 open questions.',
  },
];
const tabs = [
  ['Overview', LayoutGrid],
  ['Agents', Bot],
  ['Automations', CalendarClock],
  ['Run history', History],
  ['Providers', Layers3],
  ['Usage', ChartNoAxesColumn],
] as const;
const steps = [
  [
    'Connect a model',
    'Choose a provider and add your API key. Browse its catalog to pick the right model for the job.',
    Unplug,
  ],
  [
    'Build your agent',
    'Give it instructions, choose the tools it can use, and set limits on time and tokens.',
    Settings2,
  ],
  [
    'Run on your terms',
    'Start a task now or set a schedule. Follow each run and review the output and usage.',
    CalendarClock,
  ],
] as const;
const questions = [
  [
    'Do I need my own API key?',
    'Yes, for hosted models. You connect a key from your provider, which bills you directly. You can also use a local Ollama server.',
  ],
  [
    'Can my agents run while I’m away?',
    'Yes. One-time and recurring tasks run in the background as long as the Agenly worker and its database and queue are running. You can close this tab.',
  ],
  [
    'What can an agent access?',
    'You choose its tools. Each run gets a separate workspace for files. Shell and Git commands run in a container with networking disabled.',
  ],
  [
    'How do I track a run?',
    'Open Run history in your workspace to inspect the task, tool calls, results, and token usage. You can cancel an active run there.',
  ],
];
function Preview() {
  const [tab, select] = useState(0),
    [current, inspect] = useState<number | null>(null);
  const agent = current === null ? null : examples[current];
  return (
    <div className="frame" id="product" aria-label="Sample workspace">
      <div className="demo">
        <aside>
          <Brand />
          <small>WORKSPACE</small>
          {tabs.map(([title, Icon], i) => (
            <button
              key={title}
              className={i === tab ? 'selected' : ''}
              onClick={() => {
                select(i);
                inspect(null);
              }}
            >
              <Icon />
              {title}
            </button>
          ))}
        </aside>
        <div className="surface">
          <div className="crumb">
            <PanelLeft /> Workspace <ChevronRight />
            <strong>{tabs[tab][0]}</strong>
            <span className="avatar">JD</span>
          </div>
          <div className="demoBody">
            <div className="between">
              <h3>{tab === 0 ? 'My agents' : tabs[tab][0]}</h3>
              <a className="btn orange" href={session ? '/workspace/agents' : '/signup'}>
                <Plus />
                New agent
              </a>
            </div>
            {agent ? (
              <div className="exampleDetail">
                <div className="between">
                  <b>{agent.name}</b>
                  <button aria-label="Back to examples" onClick={() => inspect(null)}>
                    <X />
                  </button>
                </div>
                <p>{agent.task}</p>
                <b>
                  <CircleCheck /> Last run
                </b>
                <p>{agent.result}</p>
              </div>
            ) : tab < 2 ? (
              <div className="cards">
                {examples.map(({ name, icon: Icon, model, schedule }, i) => (
                  <button key={name} className="card" onClick={() => inspect(i)}>
                    <span className="between">
                      <i className={'tile c' + i}>
                        <Icon />
                      </i>
                      <span className={i === 1 ? 'status idle' : 'status'}>
                        {i === 1 ? 'Idle' : 'Active'}
                      </span>
                    </span>
                    <b>{name}</b>
                    <span>{model}</span>
                    <span className="when">
                      <Clock3 />
                      {schedule}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rows">
                {examples.map((x, i) => (
                  <button key={x.name} onClick={() => inspect(i)}>
                    <b>{x.name}</b>
                    {
                      [x.schedule, 'Completed', x.model, ['1,405 tokens', '2,050 tokens', '864 tokens'][i]][
                        tab - 2
                      ]
                    }
                    <ChevronRight />
                  </button>
                ))}
              </div>
            )}
            {tab === 0 && !agent && (
              <>
                <div className="between recent">
                  <b>Recent runs</b>
                  <button onClick={() => select(3)}>
                    View all <ArrowRight />
                  </button>
                </div>
                <button className="sampleRun" onClick={() => inspect(2)}>
                  <CircleCheck /> Daily Brief <span>Completed</span> 2 min ago
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
export function Landing() {
  useEffect(() => {
    if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const sections = document.querySelectorAll<HTMLElement>('.revealOnScroll');
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.removeAttribute('data-reveal');
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.12 });
    sections.forEach((section) => {
      section.dataset.reveal = 'waiting';
      observer.observe(section);
    });
    return () => observer.disconnect();
  }, []);
  return (
    <main className="landing">
      <div className="vista">
        <Header />
        <section className="hero">
          <h1>
            AI agents that work
            <br />
            <em>on your schedule.</em>
          </h1>
          <p>
            Build custom AI agents, connect your favorite models,
            <br className="desktop" /> and automate recurring tasks in one workspace.
          </p>
          <div className="actions">
            <Start hero />
            <a className="btn light" href="#workflow">
              <Play className="play" />
              How it works
            </a>
          </div>
        </section>
        <Preview />
      </div>
      <section className="section revealOnScroll" id="workflow">
        <small>HOW IT WORKS</small>
        <h2>
          From idea to <em>automation.</em>
        </h2>
        <div className="steps">
          {steps.map(([title, desc, Icon], i) => (
            <article key={title}>
              <Icon />
              <small>0{i + 1}</small>
              <h3>{title}</h3>
              <p>{desc}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="storySection revealOnScroll" aria-labelledby="loop-title">
        <div className="storyCopy">
          <small>THE AGENT LOOP</small>
          <h2 id="loop-title">More than a single answer.</h2>
          <p>
            Give an agent a goal. It can reason through the task, use approved tools, read the results,
            and keep going until the work is done.
          </p>
          <a href="#product">Explore the workspace <ArrowRight /></a>
        </div>
        <svg className="loopArt" viewBox="0 0 580 390" role="img" aria-label="Agent loop: prompt, model, tools, result">
          <defs>
            <linearGradient id="loop-sky" x2="1" y2="1">
              <stop stopColor="#e1f9fc" />
              <stop offset="1" stopColor="#fff5e9" />
            </linearGradient>
          </defs>
          <rect x="1" y="1" width="578" height="388" rx="30" fill="url(#loop-sky)" stroke="#c8eaf1" />
          <path className="flowLine" d="M146 104H286Q306 104 306 124V167M306 224V270Q306 290 326 290H430" fill="none" stroke="#1cb7d8" strokeWidth="3" strokeDasharray="8 10" strokeLinecap="round" />
          <path className="flowLine" d="M416 104H442Q462 104 462 124V250" fill="none" stroke="#e68c3f" strokeWidth="3" strokeDasharray="8 10" strokeLinecap="round" />
          <rect x="45" y="67" width="144" height="74" rx="20" fill="white" stroke="#bce5ed" />
          <circle cx="76" cy="104" r="15" fill="#dff8fc" />
          <path d="m70 104 5 5 9-10" fill="none" stroke="#087e9a" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <text x="102" y="111">Prompt</text>
          <rect x="234" y="165" width="145" height="74" rx="20" fill="#113d50" />
          <circle cx="266" cy="202" r="16" fill="#1cb7d8" />
          <path d="M259 202h14m-7-7v14" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
          <text x="291" y="209" fill="white">Agent</text>
          <rect x="375" y="67" width="150" height="74" rx="20" fill="white" stroke="#bce5ed" />
          <circle cx="406" cy="104" r="15" fill="#ffeddc" />
          <path d="M400 99h12v10h-12z" fill="none" stroke="#bd6d2a" strokeWidth="2" />
          <text x="431" y="111">Tools</text>
          <rect x="381" y="254" width="147" height="74" rx="20" fill="white" stroke="#bce5ed" />
          <circle cx="412" cy="291" r="15" fill="#dff8fc" />
          <path d="m406 291 5 5 9-10" fill="none" stroke="#087e9a" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <text x="438" y="298">Result</text>
          <circle className="orbitDot" cx="306" cy="146" r="6" fill="#1cb7d8" />
        </svg>
      </section>
      <section id="providers" className="section revealOnScroll">
        <small>MODEL PROVIDERS</small>
        <h2>
          One workspace, <em>many models.</em>
        </h2>
        <div className="providers">
          {[
            'OpenAI',
            'Anthropic',
            'Gemini',
            'OpenRouter',
            'Groq',
            'DeepSeek',
            'Ollama',
            'OpenAI-compatible APIs',
          ].map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
      </section>
      <section className="storySection scheduleStory revealOnScroll" aria-labelledby="schedule-title">
        <svg className="scheduleArt" viewBox="0 0 580 390" role="img" aria-label="Recurring agent runs on a weekly schedule">
          <rect x="1" y="1" width="578" height="388" rx="30" fill="#e8f9fc" stroke="#c8eaf1" />
          <circle cx="478" cy="83" r="42" fill="#ffe8cf" />
          <path d="M0 290Q150 230 290 292T580 279V390H0Z" fill="#d5f3f8" />
          <rect x="66" y="72" width="390" height="245" rx="25" fill="white" stroke="#bce5ed" />
          <rect x="66" y="72" width="390" height="53" rx="25" fill="#113d50" />
          <path d="M66 101h390v24H66z" fill="#113d50" />
          <text x="96" y="106" fill="white">Your week, on autopilot</text>
          <path d="M92 179h338M92 240h338" stroke="#dcecf0" strokeWidth="2" />
          <circle cx="116" cy="155" r="12" fill="#1cb7d8" />
          <path d="m110 155 4 4 8-9" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" />
          <text x="143" y="161">Monday / Research brief</text>
          <circle cx="116" cy="216" r="12" fill="#1cb7d8" />
          <path d="m110 216 4 4 8-9" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" />
          <text x="143" y="222">Wednesday / Code review</text>
          <circle cx="116" cy="277" r="12" fill="#e68c3f" />
          <path d="M116 270v7l5 3" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" />
          <text x="143" y="283">Friday / Weekly wrap-up</text>
          <circle className="sunPulse" cx="478" cy="83" r="42" fill="none" stroke="#e68c3f" strokeWidth="2" />
        </svg>
        <div className="storyCopy">
          <small>SCHEDULED WORK</small>
          <h2 id="schedule-title">Set the rhythm. See the results.</h2>
          <p>
            Run an agent once or repeat it on a schedule. Every execution has its own history, so you
            can see what happened and pick up where it left off.
          </p>
          <Start />
        </div>
      </section>
      <section id="faq" className="section revealOnScroll">
        <h2>
          Common <em>questions.</em>
        </h2>
        {questions.map(([q, a]) => (
          <details key={q}>
            <summary>
              {q}
              <Plus />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
      <footer>
        <Brand />
        <Start />
      </footer>
    </main>
  );
}
