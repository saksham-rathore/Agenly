export function AgentDiagram({ active }: { active: number }) {
  const nodes = [
    { x: 112, y: 210, label: "CONTEXT", number: "01" },
    { x: 310, y: 108, label: "MODEL", number: "02" },
    { x: 508, y: 210, label: "TOOLS", number: "03" },
    { x: 310, y: 312, label: "RESULT", number: "04" },
  ];
  return (
    <svg
      className="agentDiagram"
      viewBox="0 0 620 420"
      role="img"
      aria-label="Context passes to the model, approved tools run, and results return to the model until the task is complete."
    >
      <defs>
        <marker
          id="agent-flow-arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="8"
          markerHeight="8"
          orient="auto-start-reverse"
        >
          <path d="m1 1 8 4-8 4" className="diagramArrow" />
        </marker>
      </defs>
      <ellipse cx="310" cy="210" rx="238" ry="150" className="diagramGuide" />
      <ellipse cx="310" cy="210" rx="185" ry="95" className="diagramGuide" />
      <circle cx="548" cy="210" r="3" className="orbitMotionDot" />
      {[
        "M150 188 272 126",
        "M348 126 470 188",
        "M470 232 348 294",
        "M282 286C220 250 220 172 282 135",
      ].map((d) => (
        <path
          key={d}
          d={d}
          className="diagramLink"
          markerEnd="url(#agent-flow-arrow)"
        />
      ))}
      <text x="310" y="209" textAnchor="middle" className="diagramCenter">
        AGENLY
      </text>
      <text x="310" y="229" textAnchor="middle" className="diagramCaption">
        EXECUTION ENGINE
      </text>
      {nodes.map((node, i) => (
        <g
          key={node.label}
          className={i === active ? "diagramNode active" : "diagramNode"}
        >
          <circle cx={node.x} cy={node.y} r="37" />
          <text x={node.x} y={node.y + 5} textAnchor="middle">
            {node.number}
          </text>
          <text
            x={node.x}
            y={node.y + (i === 1 ? -56 : 61)}
            textAnchor="middle"
            className="diagramCaption"
          >
            {node.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function ScheduleDiagram() {
  return (
    <svg
      className="scheduleDiagram"
      viewBox="0 0 600 420"
      role="img"
      aria-label="Three scheduled agent runs progress through queued, running, and complete states. Each run keeps its own history."
    >
      <path d="M80 56v306M280 56v306M480 56v306" className="diagramGuide" />
      {["MON", "WED", "FRI"].map((day, i) => (
        <text
          key={day}
          x={80 + i * 200}
          y="36"
          textAnchor="middle"
          className="diagramCaption"
        >
          {day}
        </text>
      ))}
      {[120, 210, 300].map((y, i) => (
        <g key={y}>
          <path d={`M80 ${y}H480`} className="diagramLink" />
          <circle cx="80" cy={y} r="5" className="diagramDot" />
          <rect
            x={120 + i * 45}
            y={y - 25}
            width="220"
            height="50"
            className="timelineRun"
          />
          <text x={136 + i * 45} y={y + 5} className="timelineLabel">
            {["Research briefing", "Workspace review", "Weekly summary"][i]}
          </text>
          <circle cx="480" cy={y} r="14" className="timelineEnd" />
          {i < 2 ? (
            <path d={`m474 ${y} 4 4 8-9`} className="diagramArrow" />
          ) : (
            <path d={`M480 ${y - 7}v7l5 3`} className="diagramArrow" />
          )}
        </g>
      ))}
      <text x="80" y="397" className="diagramCaption">
        ONE ENGINE. EVERY EXECUTION.
      </text>
    </svg>
  );
}
