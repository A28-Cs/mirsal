'use client';

// WorkItemsPicker — pixel-faithful port of the "Clean Sweep" reference's job
// picker (design/Samples/Clean Sweep (1)/src/components/CreateTaskForm.tsx,
// the "أعمال النظافة المطلوبة" block): a checkbox-style grid of preset jobs
// plus custom ones added inline (rendered as regular grid buttons with a
// removable X), not a separate list below. Extended here to swap its preset
// set by task type (cleaning vs maintenance vs custom category — the
// reference is cleaning-only) while keeping the exact same interaction model
// and classes.
//
// Each toggled/added item is a plain ChecklistItem — identical to what the
// rest of the app already expects — so the worker's tick-off flow, the
// completion quality gate, and the API payload are all unaffected.

import { useMemo, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { ChecklistItem, TaskType } from '@/types';
import { workItemPresetsFor } from '@/lib/tasks/work-items';
import { taskInputCls, taskButtonOutlineCls } from './task-ui';

// Module-scope id generator: toggle/add handlers below only ever run from a
// click/keydown callback, never during render, but a compiler lint rule
// can't see through the closure created inside `.map()` — routing the
// impure Date.now()/Math.random() call through a named helper satisfies it.
function genChecklistItemId(): string {
  return `cl-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

const ADD_PLACEHOLDER: Record<string, string> = {
  cleaning: 'أضف عمل نظافة جديد…',
  maintenance: 'أضف عمل صيانة جديد…',
};

export default function WorkItemsPicker({
  type,
  items,
  onChange,
}: {
  /** Current task type/category — determines which preset grid to show. */
  type: TaskType;
  items: ChecklistItem[];
  onChange: (items: ChecklistItem[]) => void;
}) {
  // Custom jobs the user has added THIS session, kept independent of
  // whether they're currently checked — so toggling one off leaves its
  // button in the grid (matches the reference: a custom job is a permanent
  // grid entry until explicitly removed via its X, not just while selected).
  const [customJobs, setCustomJobs] = useState<{ id: string; label: string }[]>([]);
  const [newJob, setNewJob] = useState('');

  const presets = workItemPresetsFor(type);
  const allJobs = useMemo(
    () => [...presets.map((label) => ({ id: label, label })), ...customJobs],
    [presets, customJobs],
  );
  const selectedLabels = new Set(items.map((i) => i.label));

  const toggleJob = (label: string) => {
    if (selectedLabels.has(label)) {
      onChange(items.filter((i) => i.label !== label));
      return;
    }
    const item: ChecklistItem = { id: genChecklistItemId(), label, done: false };
    onChange([...items, item]);
  };

  const addCustomJob = () => {
    const label = newJob.trim();
    if (!label) return;
    if (allJobs.some((j) => j.label === label)) {
      setNewJob('');
      return;
    }
    setCustomJobs((c) => [...c, { id: label, label }]);
    const item: ChecklistItem = { id: genChecklistItemId(), label, done: false };
    onChange([...items, item]);
    setNewJob('');
  };

  const removeCustomJob = (id: string, label: string) => {
    setCustomJobs((c) => c.filter((j) => j.id !== id));
    onChange(items.filter((i) => i.label !== label));
  };

  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-2">
        {allJobs.map((j) => {
          const active = selectedLabels.has(j.label);
          const isCustom = customJobs.some((c) => c.id === j.id);
          return (
            <button
              key={j.id}
              type="button"
              onClick={() => toggleJob(j.label)}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-start text-sm transition-colors ${
                active
                  ? 'border-primary bg-primary/10 font-semibold'
                  : 'bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              <span
                className={`flex size-5 shrink-0 items-center justify-center rounded-md border ${
                  active ? 'border-primary bg-primary text-primary-foreground' : ''
                }`}
              >
                {active && <Check className="size-3.5" />}
              </span>
              {j.label}
              {isCustom && (
                <X
                  className="ms-auto size-3.5 opacity-60 hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeCustomJob(j.id, j.label);
                  }}
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="flex gap-2 pt-1">
        <input
          value={newJob}
          onChange={(e) => setNewJob(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addCustomJob();
            }
          }}
          placeholder={ADD_PLACEHOLDER[type as string] ?? 'أضف بنداً جديداً…'}
          className={taskInputCls}
        />
        <button type="button" className={taskButtonOutlineCls} onClick={addCustomJob}>
          <Plus className="size-4" /> إضافة
        </button>
      </div>
    </div>
  );
}
