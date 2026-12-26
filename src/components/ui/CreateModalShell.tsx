'use client';

// Shared "create/add" popup shell.
//
// Why it exists: VIORA had 13 hand-rolled create modals, each with its own
// wrapper, header and button styling — visually drifting apart over time. This
// component is the single source of truth for the two-column create popup the
// product settled on: a live PREVIEW + primary CTA on one side, and the form
// split into big NUMBERED sections on the other.
//
// It is deliberately PRESENTATIONAL ONLY. Each caller keeps its own form state,
// validation and submit handler and feeds this shell three slots:
//   • preview  — the live card (or a compact summary) shown beside the form
//   • actions  — the primary submit button (rendered via <PrimaryAction/>)
//   • children — the numbered <FormSection/> blocks
//
// The whole thing is RTL-first (the app is Arabic): the preview column sits to
// the visual right, the form to the left, and it collapses to a single stacked
// column (preview on top) on small screens.

import { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useFormat } from '@/lib/time/useFormat';
import { modalTitleCls } from './typography';

/** Numbered gold circle used in section headings and previews. */
export function StepBadge({ n }: { n: number }) {
  const fmt = useFormat();
  return (
    <span
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
      style={{ background: '#C49A6C' }}
    >
      {fmt.number(n)}
    </span>
  );
}

/**
 * One numbered block of the form (e.g. "01 أساسيات"). Renders a large faded
 * index number + a StepBadge + title, then the fields, separated from the
 * previous section by a hairline.
 */
export function FormSection({
  n,
  title,
  hint,
  children,
}: {
  n: number;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  const fmt = useFormat();
  return (
    <section className="space-y-3 border-t border-[#F0EBE3] pt-5 first:border-t-0 first:pt-0">
      <div className="flex items-center gap-2.5">
        <span className="select-none text-2xl font-bold leading-none text-[#EBDFCE]" aria-hidden>
          {fmt.number(n).padStart(2, '0')}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-bold text-[#2B2B2B]">
            <StepBadge n={n} /> {title}
          </div>
          {hint && <p className="mt-0.5 text-xs text-[#9A9A9A]">{hint}</p>}
        </div>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/**
 * The generic preview card chrome (cream gradient + gold border). Each modal
 * fills it with its own rows/badges so every preview shares the same frame.
 */
export function PreviewCard({ children }: { children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-xs font-semibold text-[#C49A6C]">معاينة البطاقة</div>
      <div
        className="relative overflow-hidden rounded-2xl border border-[#EAE3D8] p-4 shadow-[0_2px_12px_rgba(0,0,0,0.05)]"
        style={{ background: 'linear-gradient(150deg, #FBF8F3, #FFFFFF)' }}
      >
        {/* Gold accent strip — the signature top edge from the design reference. */}
        <span
          aria-hidden
          className="absolute inset-x-0 top-0 h-1"
          style={{ background: 'linear-gradient(135deg, #DBB38A, #A87F50)' }}
        />
        {children}
      </div>
    </div>
  );
}

/** Primary submit button for the actions slot (gold, full-width). */
export function PrimaryAction({
  children,
  type = 'submit',
  onClick,
  disabled,
}: {
  children: ReactNode;
  type?: 'submit' | 'button';
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="lux-btn w-full justify-center py-3 text-sm disabled:cursor-not-allowed disabled:opacity-60"
    >
      {children}
    </button>
  );
}

/**
 * The popup frame. Overlay + click-outside-to-close + gold-chip header + the
 * two-column body. `preview` and `actions` render in the side column; `children`
 * (the form + its numbered sections) render in the main column.
 */
export default function CreateModalShell({
  icon,
  title,
  subtitle,
  onClose,
  onSubmit,
  preview,
  actions,
  children,
  maxWidth = 'max-w-4xl',
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  onClose: () => void;
  /**
   * The form submit handler. The shell owns the <form> element so that the
   * primary submit button (in the side column) and the fields (in the main
   * column) live inside the same form.
   */
  onSubmit: (e: React.FormEvent) => void;
  /** Live card / compact summary shown in the side column. */
  preview?: ReactNode;
  /** Primary CTA(s) shown under the preview. */
  actions: ReactNode;
  /** The form's <FormSection/> blocks. */
  children: ReactNode;
  maxWidth?: string;
}) {
  // Modals only mount on user interaction, so document always exists here;
  // the guard keeps any future SSR render from crashing.
  if (typeof document === 'undefined') return null;

  return createPortal(
    // Portaled to <body>: page wrappers (e.g. `animate-fade-in`) create their
    // own stacking contexts that trap a nested fixed overlay UNDER the mobile
    // nav toggle (z-[60]) no matter how high its z-index is. From <body>,
    // z-[100] genuinely sits above the toggle and the sidebar drawer (z-[80]).
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#2B2B2B]/40 p-4"
      onClick={onClose}
    >
      <div
        className={`flex max-h-[92vh] w-full ${maxWidth} flex-col overflow-hidden rounded-2xl bg-white shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#F0EBE3] p-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="lux-icon-chip flex h-11 w-11 shrink-0 items-center justify-center">
              {icon}
            </div>
            <div className="min-w-0">
              <h2 className={`truncate ${modalTitleCls} text-[#2B2B2B]`}>{title}</h2>
              {subtitle && <p className="truncate text-xs text-[#6E6E6E]">{subtitle}</p>}
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-lg p-2 text-[#6E6E6E] transition-colors hover:bg-[#F0EBE3]"
          >
            <X size={20} />
          </button>
        </div>

        {/* Two-column body — one <form> spans both columns so the side-column
            submit button drives the fields in the main column.
            Source order is form-then-aside so that in RTL the form fills the
            visual RIGHT and the preview sits on the visual LEFT (matching the
            reference). On mobile it collapses to one column with the FIELDS
            first — the preview + submit sit below, so the user fills the form
            before meeting the confirm button. The whole body scrolls as one
            column on mobile (overflow moves from the fields div to the form). */}
        <form
          onSubmit={onSubmit}
          className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[1fr_minmax(0,340px)] md:overflow-visible"
        >
          {/* Main column — the fields. `min-h-0` only on md+: it enables the
              internal scroll there, but on mobile it lets the grid row
              collapse under the aside's height, squashing the fields. */}
          <div className="p-6 md:min-h-0 md:overflow-y-auto">{children}</div>

          {/* Side column — preview + actions (visual left in RTL, below the fields on mobile) */}
          <aside className="flex flex-col gap-4 border-t border-[#F0EBE3] bg-[#FAF7F2] p-5 md:border-t-0 md:border-s">
            {preview}
            <div className="mt-auto space-y-2 pt-2">
              {actions}
              <button
                type="button"
                onClick={onClose}
                className="w-full py-1.5 text-center text-sm font-medium text-[#9A9A9A] transition-colors hover:text-[#6E6E6E]"
              >
                إلغاء الأمر
              </button>
            </div>
          </aside>
        </form>
      </div>
    </div>,
    document.body,
  );
}
