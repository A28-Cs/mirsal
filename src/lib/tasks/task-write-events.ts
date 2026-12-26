// Tiny module-level pub/sub for task write failures.
//
// The store's task write methods (addTask/updateTask/updateTaskWithAudit/
// deleteTask in src/store/index.ts) are fire-and-forget: the UI updates
// optimistically and the write happens in the background. Previously a
// failed write (e.g. `no_approved_partnership`, the photo close-guard 422,
// `worker_not_in_your_crew`) was only `console.error`'d — the optimistic
// change stayed on screen looking saved. The store now rolls the change back
// AND emits a failure here so the tasks module's TaskToastHost can surface it
// without the store importing any UI code (breaking the store↔UI cycle) and
// without any other module having to know this exists.

export interface TaskWriteFailure {
  action: 'addTask' | 'updateTask' | 'updateTaskWithAudit' | 'deleteTask';
  taskId?: string;
  /** The raw server error code (ApiError.message), e.g. 'no_approved_partnership'. */
  code: string;
}

const listeners = new Set<(failure: TaskWriteFailure) => void>();
let last: TaskWriteFailure | null = null;

export function emitTaskWriteFailure(failure: TaskWriteFailure): void {
  last = failure;
  listeners.forEach((l) => l(failure));
}

/** Subscribe to task write failures. Returns an unsubscribe function. */
export function onTaskWriteFailure(cb: (failure: TaskWriteFailure) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** The most recent failure, if any — used by /tasks/new to read the result of
 *  an `await addTask(...)` that resolved to `null`. */
export function lastTaskWriteFailure(): TaskWriteFailure | null {
  return last;
}
