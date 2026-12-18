import { useEffect, useId, useRef, useState } from 'react';
import { Bot, Check, ChevronDown, Plus, Search } from 'lucide-react';

export type ModelChoice = { value: string; model: string; provider: string; description?: string };

export function ModelPicker({ label, value, onChange, choices, placeholder = 'Choose agent', disabled = false, compact = false, onCreate }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  choices: ModelChoice[];
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
  onCreate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const selected = choices.find(choice => choice.value === value);
  const filtered = choices.filter(choice => `${choice.description || ''} ${choice.model} ${choice.provider}`.toLowerCase().includes(query.toLowerCase()));

  useEffect(() => { if (open) search.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const choose = (choice: ModelChoice) => { onChange(choice.value); setOpen(false); trigger.current?.focus(); };
  return <div className={`ws-model-picker ${compact ? 'is-compact' : ''}`} ref={root} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    {!compact && <span className="ws-field-label" id={`${id}-label`}>{label}</span>}
    <button ref={trigger} type="button" className="ws-model-trigger" aria-label={compact ? label : undefined} aria-labelledby={compact ? undefined : `${id}-label ${id}-value`} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-choices`} disabled={disabled} onClick={() => { setQuery(''); setIndex(0); setOpen(!open); }}>
      <span className="ws-model-trigger-value" id={`${id}-value`}><Bot /><span>{selected ? `${selected.description || 'Agent'} · ${selected.model}` : placeholder}</span></span><ChevronDown />
    </button>
    {open && <div className="ws-model-menu">
      <div className="ws-model-search"><Search /><input ref={search} aria-label="Search agents" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls={`${id}-choices`} aria-activedescendant={filtered[index] ? `${id}-choice-${index}` : undefined} placeholder="Search agents" value={query} onChange={event => { setQuery(event.target.value); setIndex(0); }} onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
        if (event.key === 'ArrowDown') { event.preventDefault(); setIndex(i => Math.min(i + 1, filtered.length - 1)); }
        if (event.key === 'ArrowUp') { event.preventDefault(); setIndex(i => Math.max(0, i - 1)); }
        if (event.key === 'Enter' && filtered[index]) { event.preventDefault(); choose(filtered[index]); }
      }} /></div>
      <div className="ws-model-list" id={`${id}-choices`} role="listbox" aria-label={label}>
        {filtered.map((choice, i) => <button type="button" key={choice.value} id={`${id}-choice-${i}`} role="option" aria-selected={choice.value === value} className={`ws-model-choice ${i === index ? 'is-highlighted' : ''}`} onPointerMove={() => setIndex(i)} onMouseDown={event => event.preventDefault()} onClick={() => choose(choice)}>
          <span className="ws-agent-avatar"><Bot /></span><span className="ws-model-choice-copy"><b>{choice.description || choice.model}</b><small>{choice.provider} · {choice.model}</small></span>{choice.value === value && <Check className="ws-model-check" />}
        </button>)}
        {!filtered.length && <p className="ws-model-empty">No agents found</p>}
      </div>
      {onCreate && <button className="ws-model-create" type="button" onClick={() => { setOpen(false); onCreate(); }}><Plus />Create agent</button>}
    </div>}
  </div>;
}
