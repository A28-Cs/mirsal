'use client';

// TaskToastHost — bridges task write failures onto the app-wide toast bus.
//
// The store's task write methods are fire-and-forget; on a failed save they
// roll the optimistic change back and emit a failure here (see
// lib/tasks/task-write-events) so the user learns the save did not stick.
// Rendering now belongs to the shared ToastHost mounted in the shell — this is
// only the subscription, kept where the tasks module already mounted it.

import { useEffect } from 'react';
import { onTaskWriteFailure, type TaskWriteFailure } from '@/lib/tasks/task-write-events';
import { taskErrorMessageAr } from '@/lib/tasks/task-error-messages';
import { toast } from '@/lib/ui/toast-events';

export default function TaskToastHost() {
  useEffect(
    () => onTaskWriteFailure((failure: TaskWriteFailure) => toast.error(taskErrorMessageAr(failure.code))),
    [],
  );
  return null;
}
