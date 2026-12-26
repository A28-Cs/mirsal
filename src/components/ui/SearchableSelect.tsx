'use client';

// A lightweight, dependency-free searchable dropdown.
//
// Why it exists: several forms (new booking, new task, new maintenance report)
// pick a UNIT out of a list that grows large as the portfolio scales. A plain
// <select> becomes unusable past a few dozen options, so this component adds a
// type-to-filter box, keyboard navigation, and click-outside dismissal while
// staying fully controlled and RTL-friendly.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { Search, ChevronDown, Check, X } from 'lucide-react';

export interface SearchableOption {
  value: string;
  /** Primary label shown in the list and the closed control. */
  label: string;
  /** Optional secondary line (e.g. property name / city). */
  hint?: string;
  /** Optional keywords to match against in addition to label/hint. */
  keywords?: string;
}

interface Props {
  options: SearchableOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Placeholder inside the search box. */
  searchPlaceholder?: string;
  /** Text shown when no option matches the query. */
  emptyText?: string;
  disabled?: boolean;
  /** When true, shows a clear (X) button to reset the selection. */
  clearable?: boolean;
  id?: string;
  className?: string;
  /**
   * Replace the default input-styled button with a custom closed control
   * (e.g. PhoneInput's inline country segment). The panel, filtering and
   * keyboard handling stay the same.
   */
  trigger?: (api: {
    open: boolean;
    toggle: () => void;
    onKeyDown: (e: React.KeyboardEvent) => void;
  }) => ReactNode;
  /**
   * Element the panel measures itself against. Only needed in `trigger` mode
   * when the panel should span a larger composite field than the trigger
   * itself (PhoneInput: the whole phone box, not just the '+966' segment).
   */
  anchorRef?: RefObject<HTMLElement | null>;
}

/** Panel geometry, in viewport coordinates (the panel is `position: fixed`). */
interface PanelPos {
  left: number;
  width: number;
  maxHeight: number;
  /** Exactly one of these is set — `bottom` means the panel flipped upwards. */
  top?: number;
  bottom?: number;
}

/** Gap between the trigger and the panel, and the panel's viewport inset. */
const GAP = 4;
const EDGE = 8;
/** Search box + ~6 rows. Past this the list scrolls instead of growing. */
const MAX_PANEL = 320;

const inputCls =
  'w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50 focus:border-[#C49A6C]';

export default function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = 'اختر…',
  searchPlaceholder = 'بحث…',
  emptyText = 'لا توجد نتائج',
  disabled = false,
  clearable = false,
  id,
  className = '',
  trigger,
  anchorRef,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const [pos, setPos] = useState<PanelPos | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = options.find((o) => o.value === value) ?? null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) =>
      (o.label + ' ' + (o.hint ?? '') + ' ' + (o.keywords ?? '')).toLowerCase().includes(q),
    );
  }, [options, query]);

  // Close on outside click. The panel is portaled to <body>, so it is NOT
  // inside rootRef — it has to be checked separately or every click on a row
  // would read as "outside" and close the menu before it could be chosen.
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      closeMenu();
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  // The panel used to be `absolute` under the trigger, which meant any modal
  // that scrolls its form column (CreateModalShell does) or clips its frame
  // (`overflow-hidden`) cut the list in half. It is portaled to <body> and
  // positioned in VIEWPORT coordinates instead: nothing can clip it, and it
  // flips above the trigger when the space below is too tight.
  const place = useCallback(() => {
    const el = anchorRef?.current ?? rootRef.current;
    if (!el) return;
    let rect = el.getBoundingClientRect();
    // A `display: contents` root (PhoneInput passes className="contents") has
    // no box of its own — measure the trigger it rendered instead.
    if (!rect.width && !rect.height) {
      const child = rootRef.current?.firstElementChild as HTMLElement | null;
      if (!child) return;
      rect = child.getBoundingClientRect();
    }

    // Scrolled past the field: the panel is no longer attached to anything the
    // user can see, so it would just hover over unrelated content.
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      setOpen(false);
      return;
    }

    const below = window.innerHeight - rect.bottom - GAP - EDGE;
    const above = rect.top - GAP - EDGE;
    const flip = below < Math.min(MAX_PANEL, above);
    const width = Math.min(rect.width, window.innerWidth - EDGE * 2);
    setPos({
      left: Math.min(Math.max(EDGE, rect.left), window.innerWidth - width - EDGE),
      width,
      maxHeight: Math.max(120, Math.min(MAX_PANEL, flip ? above : below)),
      ...(flip ? { bottom: window.innerHeight - rect.top + GAP } : { top: rect.bottom + GAP }),
    });
  }, [anchorRef]);

  // Measure before paint so the panel never flashes at the wrong spot, then
  // follow the trigger while it moves (the modal body scrolls, window resizes).
  // `capture` catches scrolls on the modal's own overflow container, which
  // never bubble to window.
  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  // Focus the search box when opening (DOM side-effect only — no React state
  // is set here, so this stays a pure external-system sync per the lint rule).
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => searchRef.current?.focus(), 10);
    return () => clearTimeout(t);
  }, [open]);

  // Open/close helpers own the highlight/query resets so we never call setState
  // synchronously from an effect body.
  function openMenu() {
    setQuery('');
    setHighlight(0);
    setOpen(true);
  }
  function closeMenu() {
    setOpen(false);
  }
  function toggleMenu() {
    if (open) closeMenu();
    else openMenu();
  }

  function choose(v: string) {
    onChange(v);
    closeMenu();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open && (e.key === 'Enter' || e.key === 'ArrowDown')) {
      e.preventDefault();
      openMenu();
      return;
    }
    if (!open) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const opt = filtered[highlight];
      if (opt) choose(opt.value);
    } else if (e.key === 'Escape') {
      closeMenu();
    }
  }

  return (
    <div ref={rootRef} className={`${trigger ? '' : 'relative'} ${className}`}>
      {trigger ? (
        trigger({ open, toggle: () => !disabled && toggleMenu(), onKeyDown })
      ) : (
      <button
        type="button"
        id={id}
        disabled={disabled}
        onClick={() => !disabled && toggleMenu()}
        onKeyDown={onKeyDown}
        className={`${inputCls} flex items-center justify-between gap-2 text-start ${
          disabled ? 'bg-gray-50 text-gray-400 cursor-not-allowed' : 'bg-white cursor-pointer'
        }`}
      >
        <span className={`flex-1 min-w-0 truncate ${selected ? 'text-gray-900' : 'text-gray-400'}`}>
          {selected ? selected.label : placeholder}
          {selected?.hint && <span className="text-gray-400 text-xs"> — {selected.hint}</span>}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {clearable && selected && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => { e.stopPropagation(); onChange(''); }}
              className="p-0.5 rounded hover:bg-gray-100 text-gray-400"
              title="مسح"
            >
              <X size={14} />
            </span>
          )}
          <ChevronDown size={16} className="text-gray-400" />
        </span>
      </button>
      )}

      {open &&
        pos &&
        typeof document !== 'undefined' &&
        createPortal(
          // z-[200] clears CreateModalShell's own overlay (z-[100]) — the panel
          // has to sit above the popup it was opened from.
          <div
            ref={panelRef}
            dir={document.documentElement.dir || 'rtl'}
            style={{
              left: pos.left,
              top: pos.top,
              bottom: pos.bottom,
              width: pos.width,
              maxHeight: pos.maxHeight,
            }}
            className="fixed z-[200] flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg"
          >
            <div className="shrink-0 border-b border-gray-100 p-2">
              <div className="relative">
                <Search size={15} className="absolute top-1/2 -translate-y-1/2 start-2.5 text-gray-400" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => { setQuery(e.target.value); setHighlight(0); }}
                  onKeyDown={onKeyDown}
                  placeholder={searchPlaceholder}
                  className="w-full ps-2 pe-8 py-1.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
                />
              </div>
            </div>
            {/* `min-h-0` lets this shrink inside the flex column — without it
                the list keeps its full height and overflows the panel again. */}
            <div className="min-h-0 flex-1 overflow-y-auto py-1">
              {filtered.length === 0 && (
                <p className="px-3 py-4 text-center text-xs text-gray-400">{emptyText}</p>
              )}
              {filtered.map((o, i) => {
                const active = o.value === value;
                const hi = i === highlight;
                return (
                  <button
                    key={o.value}
                    type="button"
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => choose(o.value)}
                    className={`w-full text-start px-3 py-2 flex items-center justify-between gap-2 text-sm transition-colors ${
                      hi ? 'bg-[#F5EEE4]' : ''
                    } ${active ? 'text-[var(--viora-primary)] font-medium' : 'text-gray-700'}`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{o.label}</span>
                      {o.hint && <span className="block text-xs text-gray-400 truncate">{o.hint}</span>}
                    </span>
                    {active && <Check size={15} className="shrink-0 text-[var(--viora-primary)]" />}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
