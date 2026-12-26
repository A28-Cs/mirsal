'use client';

// ConfirmDialog — a generic, styled confirmation for sensitive/irreversible
// actions, replacing native window.confirm() (previously used by
// LockDetailModal for delete-lock and revoke-code, with no busy state and
// no visual consistency with the rest of the app). Centered card, above any
// drawer (z-40) or create-modal (z-[95]) that might be open behind it.
//
// Deliberately minimal: a title, a message, and two buttons. Callers own
// their own `open` state and the async action itself — this component never
// calls onConfirm's result, it just relays the click and (optionally) shows
// a busy spinner while the caller awaits.

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Loader2 } from 'lucide-react';
import { modalTitleCls, bodyCls, buttonCls } from './typography';

export type ConfirmTone = 'primary' | 'destructive';

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = 'إلغاء',
  tone = 'primary',
  busy = false,
  icon: Icon,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  busy?: boolean;
  icon?: LucideIcon;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (!open) return null;

  const confirmCls =
    tone === 'destructive'
      ? `inline-flex flex-1 items-center justify-center gap-2 rounded-full ${buttonCls} h-10 bg-destructive text-destructive-foreground shadow-md shadow-destructive/25 transition-colors hover:bg-destructive/90 disabled:pointer-events-none disabled:opacity-50`
      : `inline-flex flex-1 items-center justify-center gap-2 rounded-full ${buttonCls} h-10 bg-primary text-primary-foreground shadow-md shadow-primary/25 transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50`;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        className="surface-card w-full max-w-sm rounded-2xl bg-card p-5 shadow-lifted"
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
      >
        <div className="flex items-start gap-3">
          {Icon && (
            <div
              className={`flex size-10 shrink-0 items-center justify-center rounded-full ${
                tone === 'destructive' ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary'
              }`}
            >
              <Icon size={18} />
            </div>
          )}
          <div className="min-w-0">
            <h3 className={modalTitleCls}>{title}</h3>
            <div className={`mt-1.5 ${bodyCls} text-muted-foreground`}>{message}</div>
          </div>
        </div>
        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className={`inline-flex flex-1 items-center justify-center gap-2 rounded-full ${buttonCls} h-10 border border-input bg-background text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50`}
          >
            {cancelLabel}
          </button>
          <button type="button" onClick={onConfirm} disabled={busy} className={confirmCls}>
            {busy && <Loader2 size={16} className="animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
