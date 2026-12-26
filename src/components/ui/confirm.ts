// confirmDialog — a promise-shaped replacement for window.confirm().
//
// Native confirm() draws in browser chrome: it cannot be styled, and the AR→EN
// DOM translator cannot reach it, so every destructive confirmation in the app
// stayed Arabic regardless of the language setting. This routes the same
// question through the styled ConfirmDialog instead, while keeping call sites
// almost identical:
//
//   if (!confirm('حذف العقار؟')) return;
//   if (!(await confirmDialog({ title: 'حذف العقار؟', confirmLabel: 'حذف' }))) return;
//
// A single <ConfirmHost /> per shell registers the handler.

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { ConfirmTone } from './ConfirmDialog';

export interface ConfirmRequest {
  /** The question. Static — it is looked up in the AR→EN dictionary verbatim. */
  title: string;
  /**
   * The name of the thing being acted on. Rendered on its own line and never
   * translated (it is user data). Keeping it out of `title`/`message` is what
   * lets those stay whole, translatable sentences.
   */
  subject?: string;
  /** The consequence sentence. Static, for the same reason as `title`. */
  message?: ReactNode;
  /** The action verb — never a bare "تأكيد" on a destructive action. */
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  icon?: LucideIcon;
}

type Handler = (request: ConfirmRequest) => Promise<boolean>;

let handler: Handler | null = null;

/** Called by ConfirmHost on mount. Returns an unregister function. */
export function registerConfirmHandler(next: Handler): () => void {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

export function confirmDialog(request: ConfirmRequest): Promise<boolean> {
  if (handler) return handler(request);
  // No host mounted. Fall back rather than silently blocking the action —
  // this means a shell is missing <ConfirmHost />.
  if (process.env.NODE_ENV !== 'production') {
    console.warn('confirmDialog: no ConfirmHost mounted — falling back to window.confirm');
  }
  return Promise.resolve(
    typeof window === 'undefined' ? false : window.confirm(request.title),
  );
}
