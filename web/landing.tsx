import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Clock3,
  Plus,
} from "lucide-react";
import { Brand, Header, session } from "./shared";
import { AgentDiagram, ScheduleDiagram } from "./diagrams";
import { NightScene } from "./night-scene";
import heroImage from "./assets/orbit-hero.png";
import { initLandingMotion, markWorkflowInteraction } from "./motion";

const workflow = [
  {
    title: "Give it a direction.",
    detail:
      "Write the instructions. Choose a model. Your agent starts with a clear purpose and its own context.",
    label: "ASSEMBLE CONTEXT",
  },
  {
    title: "Let it think ahead.",
    detail:
      "The model breaks down the task and decides what to do next, within the time and token limits you set.",
    label: "INVOKE THE MODEL",
  },
  {
    title: "Put tools to work.",
    detail:
      "Approved tools read files, execute tasks, and return results. Every action stays inside the permissions you choose.",
    label: "EXECUTE APPROVED TOOLS",
  },
  {
    title: "Follow the whole story.",
    detail:
      "Results feed back into the loop. Inspect the execution, final output, and usage in one persistent history.",
    label: "REVIEW THE RESULT",
  },
];
const samples = [
  {
    name: "Research scout",
    role: "Turn workspace notes into a useful briefing.",
    model: "OpenAI",
    task: "Review the research notes and prepare a brief with the key findings and open questions.",
    tools: [
      "Read workspace notes",
      "Compare the findings",
      "Write a concise brief",
    ],
    output:
      "Three themes identified. Two open questions flagged. Your research brief is ready for review.",
  },
  {
    name: "Code reviewer",
    role: "A second look at the details that matter.",
    model: "Anthropic",
    task: "Review the project changes and flag potential bugs, missing checks, and unclear assumptions.",
    tools: [
      "Inspect the working tree",
      "Read the changed files",
      "Summarize review findings",
    ],
    output:
      "Twelve files reviewed. Two missing error checks identified, with suggested fixes and file references.",
  },
  {
    name: "Weekly summary",
    role: "Close the week with a clearer picture.",
    model: "Gemini",
    task: "Summarize this week’s workspace updates into progress, decisions, and next steps.",
    tools: [
      "Read the weekly notes",
      "Group updates by project",
      "Prepare the summary",
    ],
    output:
      "A weekly summary organized into completed work, pending decisions, and priorities for next week.",
  },
];
const providers = [
  "OpenAI",
  "Anthropic",
  "Gemini",
  "OpenRouter",
  "Groq",
  "DeepSeek",
  "Ollama",
  "Custom APIs",
];
const questions = [
  [
    "What makes an agent different from a chat?",
    "An agent can work through a task over multiple steps. It invokes a model, uses approved tools, reads the results, and continues until the task is complete or reaches the limits you set.",
  ],
  [
    "Can I bring my own models?",
    "Yes. Connect your provider API keys and select from its model catalog. Agenly supports OpenAI, Anthropic, Gemini, OpenRouter, Groq, DeepSeek, Ollama, and custom OpenAI-compatible APIs.",
  ],
  [
    "Will scheduled work run when I close the browser?",
    "Yes. Schedules run through the background worker. Keep your Agenly server, worker, database, and queue running; the browser does not need to stay open.",
  ],
  [
    "What can my agents access?",
    "You choose the tools each agent can use. Runs have separate file workspaces, and shell and Git tools use containers. You can set execution limits and cancel active runs.",
  ],
];
function CircleLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="circleLink" href={href}>
      <span className="circleArrow">
        <ArrowUpRight />
      </span>
      <span>{children}</span>
    </a>
  );
}
function ProductPreview() {
  const [index, select] = useState(0);
  const interacted = useRef(false);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const panel = document.querySelector(".productWindow");
    if (!panel) return;
    let timer = 0;
    const observer = new IntersectionObserver(([entry]) => {
      window.clearInterval(timer);
      if (entry.isIntersecting && !interacted.current) {
        timer = window.setInterval(() => {
          if (!document.hidden && !interacted.current) select((current) => (current + 1) % samples.length);
        }, 4000);
      }
    }, { threshold: 0.45 });
    observer.observe(panel);
    return () => { window.clearInterval(timer); observer.disconnect(); };
  }, []);
  const choose = (next: number) => {
    interacted.current = true;
    select(next);
  };
  const sample = samples[index];
  return (
    <div className="productWindow">
      <div className="productBar">
        <span>AGENLY / WORKSPACE</span>
        <small>ILLUSTRATIVE EXECUTION</small>
      </div>
      <div className="productLayout">
        <div
          className="sampleAgents"
          role="tablist"
          aria-label="Example agents"
        >
          <small>YOUR AGENTS</small>
          {samples.map((agent, i) => (
            <button
              key={agent.name}
              id={"sample-tab-" + i}
              role="tab"
              aria-selected={index === i}
              aria-controls="sample-panel"
              tabIndex={index === i ? 0 : -1}
              className={index === i ? "active" : ""}
              onClick={() => choose(i)}
              onKeyDown={(event) => {
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? samples.length - 1
                      : ["ArrowRight", "ArrowDown"].includes(event.key)
                        ? (i + 1) % samples.length
                        : ["ArrowLeft", "ArrowUp"].includes(event.key)
                          ? (i + samples.length - 1) % samples.length
                          : null;
                if (next === null) return;
                event.preventDefault();
                choose(next);
                document.getElementById("sample-tab-" + next)?.focus();
              }}
            >
              <span>0{i + 1}</span>
              {agent.name}
              <ChevronRight />
            </button>
          ))}
          <a
            href={session ? "/workspace/agents" : "/signup"}
            className="addAgent"
          >
            <Plus /> Create your own agent
          </a>
        </div>
        <div
          id="sample-panel"
          role="tabpanel"
          aria-labelledby={"sample-tab-" + index}
          className="samplePanel"
          key={index}
        >
          <div className="between">
            <small>{sample.model} / CONNECTED MODEL</small>
            <span className="sampleStatus">
              <Check /> COMPLETED
            </span>
          </div>
          <h3>{sample.name}</h3>
          <p>{sample.role}</p>
          <div className="sampleTask">
            <small>THE TASK</small>
            <p>{sample.task}</p>
          </div>
          <ol className="trace">
            {sample.tools.map((tool, i) => (
              <li key={tool}>
                <span>0{i + 1}</span>
                <Check />
                {tool}
              </li>
            ))}
          </ol>
          <div className="sampleOutput">
            <small>FINAL OUTPUT</small>
            <p>{sample.output}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
export function Landing() {
  const [active, setActive] = useState(0);
  useEffect(() => initLandingMotion(setActive), []);
  return (
    <main className="landing">
      <div className="cinema">
        <div className="heroArt"><img className="heroImage" src={heroImage} alt="" fetchPriority="high" /></div>
        <div className="starField" aria-hidden="true">{Array.from({ length: 36 }, (_, i) => <i key={i} style={{ left: `${(i * 71 + 13) % 97}%`, top: `${(i * 37 + 11) % 77}%`, animationDelay: `${(i % 9) * -0.7}s` }} />)}</div>
        <span className="satelliteFlight" aria-hidden="true"><i /></span>
        <Header />
        <section className="hero">
          <small className="heroEyebrow">
            AN INDEPENDENT AI AGENT WORKSPACE
          </small>
          <h1>
            <span className="heroLine"><span>Your agents.</span></span>
            <span className="heroLine"><span>A world of</span></span>
            <span className="heroLine"><span>possibility.</span></span>
          </h1>
          <p>
            Build agents that think, use tools, and get things done.
            <br className="desktop" /> On your models. On your schedule.
          </p>
          <CircleLink href={session ? "/workspace" : "/signup"}>
            {session ? "ENTER YOUR WORKSPACE" : "CREATE YOUR WORKSPACE"}
          </CircleLink>
        </section>
        <div className="heroMeta">
          <span>YOUR MODELS. YOUR MISSION.</span>
          <a href="#workflow">
            EXPLORE AGENLY <ArrowDown />
          </a>
        </div>
      </div>

      <section className="manifesto pageWidth reveal">
        <small>01 / THE POSSIBILITIES</small>
        <div>
          <h2>
            <span className="lineMask"><span className="lineInner">From a passing thought</span></span>
            <span className="lineMask"><span className="lineInner">to <em>work in motion.</em></span></span>
          </h2>
          <p>
            Bring your instructions, models, and tools together. Agenly gives
            each agent a place to work, a clear set of boundaries, and a history
            you can follow.
          </p>
        </div>
      </section>

      <section className="pageWidth sectionSpace reveal" id="workflow">
        <div className="sectionHeading">
          <small>02 / HOW IT WORKS</small>
          <h2>
            <span className="lineMask"><span className="lineInner">A clear path.</span></span>
            <span className="lineMask"><span className="lineInner"><em>Every step of the way.</em></span></span>
          </h2>
        </div>
        <div className="workflowGrid">
          <div className="workflowSteps">
            {workflow.map((step, i) => (
              <button
                key={step.title}
                aria-pressed={active === i}
                className={active === i ? "active" : ""}
                onClick={() => { markWorkflowInteraction(); setActive(i); }}
              >
                <span className="stepIndex">0{i + 1}</span>
                <span>
                  <strong>{step.title}</strong>
                  {active === i && <p>{step.detail}</p>}
                </span>
                <ArrowUpRight />
              </button>
            ))}
          </div>
          <div className="diagramWrap">
            <AgentDiagram active={active} />
            <div className="diagramLegend">
              <span>THE AUTONOMOUS LOOP</span>
              <span aria-live="polite">{workflow[active].label}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="pageWidth sectionSpace reveal" id="product">
        <div className="sectionHeading splitHeading">
          <div>
            <small>03 / YOUR WORKSPACE</small>
            <h2>
              <span className="lineMask"><span className="lineInner">Every agent.</span></span>
              <span className="lineMask"><span className="lineInner"><em>One clear view.</em></span></span>
            </h2>
          </div>
          <p>
            Move from an instruction to an execution. See what your agents are
            doing, inspect their output, and choose what happens next.
          </p>
        </div>
        <ProductPreview />
        <div className="productCaption">
          <span>SAMPLE DATA / YOUR WORKSPACE STARTS WITH YOU</span>
          <a href={session ? "/workspace" : "/signup"}>
            OPEN YOUR WORKSPACE <ArrowUpRight />
          </a>
        </div>
      </section>

      <section
        className="pageWidth sectionSpace providerSection reveal"
        id="providers"
      >
        <div className="sectionHeading splitHeading">
          <div>
            <small>04 / MODEL FREEDOM</small>
            <h2>
              <span className="lineMask"><span className="lineInner">Choose your</span></span>
              <span className="lineMask"><span className="lineInner"><em>intelligence.</em></span></span>
            </h2>
          </div>
          <p>
            Connect a hosted provider or run local models with Ollama. Your
            keys, your models, and the flexibility to choose for each task.
          </p>
        </div>
        <div className="providerList">
          {providers.map((provider, i) => (
            <div key={provider}>
              <small>0{i + 1}</small>
              <span>{provider}</span>
              <ArrowUpRight />
            </div>
          ))}
        </div>
      </section>

      <section
        className="pageWidth sectionSpace automationSection reveal"
        id="automation"
      >
        <div className="automationCopy">
          <small>05 / YOUR RHYTHM</small>
          <h2>
            <span className="lineMask"><span className="lineInner">The right work.</span></span>
            <span className="lineMask"><span className="lineInner">At the <em>right time.</em></span></span>
          </h2>
          <p>
            Schedule it once. Make it a routine. Agent executions run in the
            background, with retries, history, and the same engine that powers
            your interactive tasks.
          </p>
          <CircleLink href={session ? "/workspace/automations" : "/signup"}>
            BUILD YOUR FIRST ROUTINE
          </CircleLink>
        </div>
        <div className="diagramWrap">
          <ScheduleDiagram />
          <div className="diagramLegend">
            <span>
              <Clock3 /> PERSISTENT SCHEDULING
            </span>
            <span>YOUR TIME ZONE</span>
          </div>
        </div>
      </section>

      <section className="nightSection reveal">
        <div className="pageWidth nightCopy">
          <small>SPACE TO STEP AWAY</small>
          <h2>
            <span className="lineMask"><span className="lineInner">While you’re <em>elsewhere.</em></span></span>
          </h2>
          <p>The browser can close. Your scheduled work continues.</p>
        </div>
        <NightScene />
      </section>

      <section className="pageWidth sectionSpace faqSection reveal" id="faq">
        <div>
          <small>06 / A FEW ANSWERS</small>
          <h2>
            <span className="lineMask"><span className="lineInner">Good questions.</span></span>
            <span className="lineMask"><span className="lineInner"><em>Clear answers.</em></span></span>
          </h2>
        </div>
        <div className="faqList">
          {questions.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <Plus />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="pageWidth closing reveal">
        <small>YOUR NEXT CHAPTER STARTS HERE</small>
        <div className="between">
          <h2>
            <span className="lineMask"><span className="lineInner">Give your ideas</span></span>
            <span className="lineMask"><span className="lineInner"><em>room to work.</em></span></span>
          </h2>
          <CircleLink href={session ? "/workspace" : "/signup"}>
            GET STARTED
          </CircleLink>
        </div>
      </section>
      <footer className="pageWidth">
        <Brand />
        <span>© {new Date().getFullYear()} AGENLY</span>
        <a href="#workflow">
          BACK TO THE POSSIBILITIES <ArrowRight />
        </a>
      </footer>
    </main>
  );
}
