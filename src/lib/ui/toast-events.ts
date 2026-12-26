// App-wide toast bus — same module-level pub/sub shape as task-write-events.
//
// Pages used to report outcomes with window.alert(). That renders in browser
// chrome, outside the document, which puts it beyond the reach of the AR→EN
// DOM translator (src/lib/i18n/auto-translate.ts): every alert stayed Arabic
// even for a user who chose English, and none of them matched the app's visual
// language. Toasts render inside the page, so they translate and theme like
// everything else.
//
// Deliberately not a hook: lib code with no React context (e.g. the statement
// printer) needs to report failures too, and it can just import `toast`.

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastOptions {
  /**
   * A value the message refers to — an email, an amount, a record name.
   *
   * Keep it OUT of `message`. The translator matches whole rendered strings,
   * and it can only stand in for a run of digits; a sentence with an address
   * or a formatted amount spliced into it matches nothing and stays Arabic.
   * Passed here, the value renders in its own element and the sentence around
   * it stays a clean, translatable string.
   */
  value?: string;
  /** Override the host's default dismiss delay. */
  durationMs?: number;
}

export interface ToastEvent extends ToastOptions {
  kind: ToastKind;
  message: string;
}

const listeners = new Set<(event: ToastEvent) => void>();

/** Subscribe to toasts. Returns an unsubscribe function. */
export function onToast(cb: (event: ToastEvent) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function emit(kind: ToastKind, message: string, options?: ToastOptions): void {
  const event: ToastEvent = { kind, message, ...options };
  listeners.forEach((l) => l(event));
}

export const toast = {
  success: (message: string, options?: ToastOptions) => emit('success', message, options),
  error: (message: string, options?: ToastOptions) => emit('error', message, options),
  info: (message: string, options?: ToastOptions) => emit('info', message, options),
};
