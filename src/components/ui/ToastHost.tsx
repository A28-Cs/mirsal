'use client';

// ToastHost — the app's single toast stack, generalized from the tasks
// module's original host so every page can report an outcome without
// window.alert(). Subscribes to the toast bus (src/lib/ui/toast-events).
//
// Mount once per shell, INSIDE the `.viora-app` wrapper. The AR→EN translator
// observes that subtree, so toast text is swapped to English before paint —
// portalling this to document.body would silently break that.

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { onToast, type ToastKind } from '@/lib/ui/toast-events';
import { badgeCls, bodyCls } from '@/components/ui/typography';

interface Toast {
  id: string;
  kind: ToastKind;
  message: string;
  value?: string;
}

const AUTO_DISMISS_MS = 6000;

const ICONS: Record<ToastKind, LucideIcon> = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
};

const ACCENT: Record<ToastKind, string> = {
  success: 'border-primary/30 text-primary',
  error: 'border-destructive/30 text-destructive',
  info: 'border-border text-muted-foreground',
};

export default function ToastHost() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(
    () =>
      onToast(({ kind, message, value, durationMs }) => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        setToasts((prev) => [...prev, { id, kind, message, value }]);
        setTimeout(
          () => setToasts((prev) => prev.filter((t) => t.id !== id)),
          durationMs ?? AUTO_DISMISS_MS,
        );
      }),
    [],
  );

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 inset-x-4 z-[120] flex flex-col items-center gap-2 sm:inset-x-auto sm:inline-start-4">
      {toasts.map((toast) => {
        const Icon = ICONS[toast.kind];
        const [border, tint] = ACCENT[toast.kind].split(' ');
        return (
          <div
            key={toast.id}
            role={toast.kind === 'error' ? 'alert' : 'status'}
            className={`flex w-full max-w-sm items-start gap-2.5 rounded-xl border ${border} bg-card p-3 text-card-foreground shadow-lifted`}
          >
            <Icon size={18} className={`mt-0.5 shrink-0 ${tint}`} />
            <div className={`flex-1 ${bodyCls} text-sm leading-snug`}>
              <p>{toast.message}</p>
              {/* Its own node: user data, never looked up in the dictionary. */}
              {toast.value && (
                <p className="mt-0.5 font-semibold" dir="auto">
                  {toast.value}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              className={`shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted ${badgeCls}`}
              aria-label="إغلاق"
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
