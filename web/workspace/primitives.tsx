import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export function Modal({ title, close, children, wide = false, sheet = false, drawer = false }: { title: string; close: () => void; children: ReactNode; wide?: boolean; sheet?: boolean; drawer?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null), titleId = useId();
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; const node = dialog.current!; node.showModal(); return () => { node.close(); previous?.focus(); }; }, []);
  return <dialog ref={dialog} className={`ws-dialog ${wide ? 'ws-dialog-wide' : ''} ${sheet ? 'ws-sheet' : ''} ${drawer ? 'ws-drawer' : ''}`} onCancel={event => { event.preventDefault(); close(); }} aria-labelledby={titleId}>
    <button className="dismiss" aria-label="Close dialog" onClick={close}><X /></button><h2 id={titleId}>{title}</h2>{children}
  </dialog>;
}
export type Option = { value: string; label: string; description?: string };
export function Combobox({ label, value, onChange, options, placeholder = 'Choose…', disabled = false }: { label: string; value: string; onChange: (value: string) => void; options: Option[]; placeholder?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState(''), [index, setIndex] = useState(0);
  const root = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), trigger = useRef<HTMLButtonElement>(null), id = useId();
  const filtered = options.filter(option => `${option.label} ${option.description ?? ''}`.toLowerCase().includes(query.toLowerCase()));
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => { if (!open) return; const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); }; document.addEventListener('pointerdown', outside); return () => document.removeEventListener('pointerdown', outside); }, [open]);
  useEffect(() => { if (open) document.getElementById(`${id}-${index}`)?.scrollIntoView({ block: 'nearest' }); }, [index, open, id]);
  const choose = (option: Option) => { onChange(option.value); setOpen(false); trigger.current?.focus(); };
  return <div className="ws-combobox" ref={root} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <span className="ws-field-label" id={`${id}-label`}>{label}</span>
    <button ref={trigger} type="button" className="ws-picker" aria-labelledby={`${id}-label ${id}-value`} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`} disabled={disabled} onClick={() => { setQuery(''); setIndex(0); setOpen(!open); }} onKeyDown={event => { if (['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); setOpen(true); setQuery(''); setIndex(0); } }}><span id={`${id}-value`}>{options.find(option => option.value === value)?.label || placeholder}</span><ChevronDown /></button>
    {open && <div className="ws-options"><div className="ws-search"><Search /><input ref={input} role="combobox" aria-label={`Search ${label.toLowerCase()}`} aria-expanded="true" aria-autocomplete="list" aria-controls={`${id}-list`} aria-activedescendant={filtered[index] ? `${id}-${index}` : undefined} value={query} onChange={event => { setQuery(event.target.value); setIndex(0); }} onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
      if (event.key === 'ArrowDown') { event.preventDefault(); setIndex(i => Math.min(i + 1, filtered.length - 1)); }
      if (event.key === 'ArrowUp') { event.preventDefault(); setIndex(i => Math.max(0, i - 1)); }
      if (event.key === 'Home') { event.preventDefault(); setIndex(0); }
      if (event.key === 'End') { event.preventDefault(); setIndex(filtered.length - 1); }
      if (event.key === 'Enter') { event.preventDefault(); if (filtered[index]) choose(filtered[index]!); }
    }} /></div><ul id={`${id}-list`} role="listbox" aria-labelledby={`${id}-label`}>{filtered.map((option, i) => <li id={`${id}-${i}`} key={option.value} role="option" aria-selected={value === option.value} className={i === index ? 'is-highlighted' : ''} onPointerMove={() => setIndex(i)} onMouseDown={event => event.preventDefault()} onClick={() => choose(option)}><span>{option.label}{option.description && <small>{option.description}</small>}</span>{value === option.value && <Check />}</li>)}</ul>{!filtered.length && <p className="ws-muted">No matches.</p>}</div>}
  </div>;
}
export function StatusDot({ status = 'IDLE' }: { status?: string }) { return <span className={`ws-status ws-status-${status.toLowerCase()}`} role="img" aria-label={status.toLowerCase()} title={status.toLowerCase()} />; }
export function Skeleton() { return <div className="ws-skeletons" role="status" aria-label="Loading workspace"><span /><span /><span /></div>; }
export function ErrorText({ error }: { error?: string }) { return error ? <p className="ws-error" role="alert">{error}</p> : null; }
