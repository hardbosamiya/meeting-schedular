import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';

export interface MultiSelectOption {
  value: string;
  label: string;
}

interface MultiSelectProps {
  id?: string;
  options: MultiSelectOption[];
  value: string[];
  onChange: (value: string[]) => void;
  onBlur?: () => void;
  placeholder: string;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  /** Accessible name for the listbox. */
  label: string;
}

/**
 * Multi-select dropdown with checkboxes and removable chips.
 * Keyboard: Enter/Space/ArrowDown opens; ArrowUp/ArrowDown move; Enter/Space toggle;
 * Home/End jump; Escape or Tab closes. Selections can never contain duplicates.
 */
export function MultiSelect({ id, options, value, onChange, onBlur, placeholder, invalid, describedBy, disabled, label }: MultiSelectProps) {
  const generatedId = useId();
  const baseId = id ?? generatedId;
  const listId = `${baseId}-listbox`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selected = new Set(value);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
        onBlur?.();
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, onBlur]);

  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const toggle = (v: string) => {
    onChange(selected.has(v) ? value.filter((x) => x !== v) : [...value, v]);
  };
  const remove = (v: string) => onChange(value.filter((x) => x !== v));

  const openList = () => {
    if (disabled) return;
    setOpen(true);
    const firstSelected = options.findIndex((o) => selected.has(o.value));
    setActive(firstSelected >= 0 ? firstSelected : 0);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive((a) => Math.min(a + 1, options.length - 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((a) => Math.max(a - 1, 0));
        break;
      case 'Home':
        e.preventDefault();
        setActive(0);
        break;
      case 'End':
        e.preventDefault();
        setActive(options.length - 1);
        break;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        const opt = options[active];
        if (opt) toggle(opt.value);
        break;
      }
      case 'Escape':
        e.preventDefault();
        e.stopPropagation(); // keep the dialog open
        setOpen(false);
        break;
      case 'Tab':
        setOpen(false);
        onBlur?.();
        break;
    }
  };

  const labels = new Map(options.map((o) => [o.value, o.label]));

  return (
    <div ref={rootRef} className="relative">
      <div
        className={`flex min-h-12 w-full items-center gap-2 rounded-xl border bg-white px-3 py-2 text-left transition focus-within:ring-2 ${
          invalid ? 'border-red-400 focus-within:ring-red-200' : 'border-slate-300 focus-within:border-brand-blue focus-within:ring-brand-blue/20'
        } ${disabled ? 'opacity-60' : ''}`}
      >
        <div className="flex flex-1 flex-wrap gap-1.5">
          {value.length === 0 && <span className="py-1 text-slate-500">{placeholder}</span>}
          {value.map((v) => (
            <span key={v} className="inline-flex items-center gap-1 rounded-full bg-brand-mist py-1 pl-3 pr-1 text-sm font-medium text-brand-navy">
              {labels.get(v) ?? v}
              <button
                type="button"
                onClick={() => remove(v)}
                disabled={disabled}
                className="rounded-full p-0.5 text-brand-slate hover:bg-white hover:text-red-600"
                aria-label={`Remove ${labels.get(v) ?? v}`}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </span>
          ))}
        </div>
        <button
          ref={triggerRef}
          id={baseId}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`${label}${value.length ? `, ${value.length} selected` : ''}`}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          aria-activedescendant={open ? `${baseId}-opt-${active}` : undefined}
          disabled={disabled}
          onClick={() => (open ? setOpen(false) : openList())}
          onKeyDown={onKeyDown}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
        >
          <ChevronDown className={`size-5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
        </button>
      </div>

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-multiselectable="true"
          aria-label={label}
          className="absolute z-20 mt-2 max-h-64 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          {options.map((o, i) => {
            const isSelected = selected.has(o.value);
            return (
              <li
                key={o.value}
                id={`${baseId}-opt-${i}`}
                data-index={i}
                role="option"
                aria-selected={isSelected}
                onMouseDown={(e) => e.preventDefault()} // keep focus on the combobox
                onClick={() => {
                  toggle(o.value);
                  setActive(i);
                  triggerRef.current?.focus();
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${
                  i === active ? 'bg-brand-mist' : ''
                } ${isSelected ? 'font-semibold text-brand-navy' : 'text-slate-700'}`}
              >
                <span
                  aria-hidden
                  className={`flex size-5 shrink-0 items-center justify-center rounded border ${
                    isSelected ? 'border-brand-navy bg-brand-navy text-white' : 'border-slate-300 bg-white'
                  }`}
                >
                  {isSelected && <Check className="size-3.5" strokeWidth={3} />}
                </span>
                {o.label}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
