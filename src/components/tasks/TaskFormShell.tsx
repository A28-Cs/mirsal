'use client';

// TaskFormShell — a pixel-faithful port of the "Clean Sweep" reference's
// <CreateTaskForm> chrome (design/Samples/Clean Sweep (1)/src/components/
// CreateTaskForm.tsx), adapted to be a standalone page instead of a section
// embedded inline on the board page (that's a deliberate VIORA product
// choice — see the plan). Every class below is copied verbatim from the
// reference; only the wrapping element differs (a <form> instead of a bare
// <section>, so the Save button in the aside can submit VIORA's real field
// validation living in the other column — invisible structural change, same
// pixels) and a "cancel" link is added under Save since a standalone page
// needs an explicit way back (the reference's Save button never navigated
// anywhere; it was already on the one page that has the board below it).
//
// Must be rendered inside the `.tasks-theme` scope (globals.css) for the
// surface/primary/accent tokens below to resolve to the reference's palette.

import { ReactNode } from 'react';
import Link from 'next/link';

export default function TaskFormShell({
  icon,
  title,
  subtitle,
  onSubmit,
  preview,
  actions,
  cancelHref,
  children,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  onSubmit: (e: React.FormEvent) => void;
  /** The live preview card + anything else at the top of the aside column. */
  preview: ReactNode;
  /** The primary submit button (rendered under the preview, above cancel). */
  actions: ReactNode;
  cancelHref: string;
  /** The form's numbered <TaskFormSection/> blocks. */
  children: ReactNode;
}) {
  return (
    // Direction follows `<html dir>` (and any worker-locale wrapper above it).
    // The layout below is written with logical properties, so it mirrors
    // correctly instead of staying right-to-left for an English user.
    <form onSubmit={onSubmit} className="rounded-2xl border bg-card shadow-soft">
      <header className="flex items-center gap-3 border-b bg-surface px-6 py-5">
        <div className="flex size-11 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
          {icon}
        </div>
        <div>
          <h1 className="text-lg font-bold">{title}</h1>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_20rem]">
        {/* Preview — order-2 keeps it BELOW the form on mobile AND assigns it
            the second (20rem) grid column on desktop: the side opposite where
            reading starts (user request — the form starts from the reading
            edge, the preview sits across from it). Its inline-start border
            draws the column divider on whichever side that lands.
            On desktop the column pushes its content to the END and pins it
            with sticky-bottom, so the preview card + Save ride along the
            BOTTOM-LEFT of the viewport while the (much taller) form scrolls —
            the primary action stays reachable at every scroll position
            instead of living only at the top of the column. */}
        <aside className="order-2 border-t bg-surface p-6 md:flex md:flex-col md:justify-end md:border-s md:border-t-0">
          <div className="md:sticky md:bottom-6">
            {preview}
            {actions}
            <Link
              href={cancelHref}
              className="mt-2 block text-center text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              إلغاء الأمر
            </Link>
          </div>
        </aside>

        {/* Form fields */}
        <div className="order-1 space-y-8 p-6">{children}</div>
      </div>
    </form>
  );
}

/** Numbered section heading — copied verbatim from the reference's
 *  SectionTitle (CreateTaskForm.tsx). `index` is the pre-formatted Arabic-
 *  numeral string ("٠١", "٠٢", …) — written literally, never built by
 *  concatenating a Latin "0" with an Arabic-Indic digit. */
export function TaskFormSection({
  index,
  step,
  title,
  className,
  children,
}: {
  index: string;
  step: string;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`space-y-4 ${className ?? ''}`}>
      <div className="flex items-center gap-3">
        <span className="text-sm font-bold text-muted-foreground/60">{index}</span>
        <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
          {step}
        </span>
        <h2 className="text-base font-bold">{title}</h2>
        <span className="h-px flex-1 bg-border" />
      </div>
      {children}
    </section>
  );
}

/** A label/value row inside the preview card's <dl> — copied verbatim from
 *  the reference's Row helper. */
export function PreviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-end font-medium">{value}</dd>
    </div>
  );
}
