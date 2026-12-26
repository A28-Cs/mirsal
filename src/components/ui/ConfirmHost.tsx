'use client';

// ConfirmHost — renders the one ConfirmDialog that `confirmDialog()` resolves
// through. Mount once per shell, INSIDE the `.viora-app` wrapper so the AR→EN
// translator can reach the dialog text (portalling to document.body would
// silently leave it Arabic in English mode).

import { useCallback, useEffect, useState } from 'react';
import ConfirmDialog from './ConfirmDialog';
import { registerConfirmHandler, type ConfirmRequest } from './confirm';

interface Pending {
  request: ConfirmRequest;
  resolve: (confirmed: boolean) => void;
}

export default function ConfirmHost() {
  const [queue, setQueue] = useState<Pending[]>([]);
  const current = queue[0] ?? null;

  useEffect(
    () =>
      registerConfirmHandler(
        (request) =>
          new Promise<boolean>((resolve) => {
            setQueue((prev) => [...prev, { request, resolve }]);
          }),
      ),
    [],
  );

  // Resolve outside the state updater — updaters must stay pure.
  const settle = useCallback(
    (confirmed: boolean) => {
      current?.resolve(confirmed);
      setQueue((prev) => prev.slice(1));
    },
    [current],
  );

  if (!current) return null;

  const { subject, message } = current.request;

  return (
    <ConfirmDialog
      open
      title={current.request.title}
      message={
        <>
          {subject && (
            <span className="mb-1 block truncate font-semibold text-foreground" dir="auto">
              {subject}
            </span>
          )}
          {message}
        </>
      }
      confirmLabel={current.request.confirmLabel ?? 'تأكيد'}
      cancelLabel={current.request.cancelLabel}
      tone={current.request.tone}
      icon={current.request.icon}
      onConfirm={() => settle(true)}
      onClose={() => settle(false)}
    />
  );
}
