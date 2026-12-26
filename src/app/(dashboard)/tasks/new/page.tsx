'use client';

// /tasks/new — pixel-faithful port of the "Clean Sweep" reference's
// <CreateTaskForm> (design/Samples/Clean Sweep (1)/src/components/
// CreateTaskForm.tsx) as a standalone page (product decision — the reference
// embeds this inline on the board page; VIORA keeps it a dedicated route so
// the board and the create flow don't compete for the same screen).
//
// All business logic is carried over UNCHANGED from the prior version: the
// submit payload, the audit-log seed, the partnership gate, the maintenance
// first-hop assignment restriction, and the unit-status side effect. Only the
// layout, classes and copy were rebuilt against the reference source (see
// TaskFormShell.tsx and task-ui.ts for the shared chrome/classes).

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAppStore } from '@/store';
import { resolveTaskCategory } from '@/lib/config';
import { ClipboardList, Check, Clock, Link2, Repeat, Handshake } from 'lucide-react';
import { Task, TaskType, TaskAuditEntry, ChecklistItem, RecurrenceFrequency, MaintenanceFaultType } from '@/types';
import { canCreateTasks, canAssignFirstHop, supervisorRoleForTaskType, buildAuditEntry } from '@/lib/task-permissions';
import RouteGuard from '@/components/layout/RouteGuard';
import TaskFormShell, { TaskFormSection, PreviewRow } from '@/components/tasks/TaskFormShell';
import { taskInputCls, taskTextareaCls, taskLabelCls, taskSelectCls, taskButtonLgCls } from '@/components/tasks/task-ui';
import { modalTitleCls, cardTitleCls, metaCls, badgeCls, badgeMicroCls } from '@/components/ui/typography';
import SearchableSelect from '@/components/ui/SearchableSelect';
import WorkItemsPicker from '@/components/tasks/WorkItemsPicker';
import PhotoUpload from '@/components/tasks/PhotoUpload';
import { buildUnitOptions } from '@/lib/unit-options';
import { useApprovedExecutorCompanyIds } from '@/lib/data/useApprovedExecutorCompanyIds';
import { useFormat } from '@/lib/time/useFormat';
import { FAULT_TYPES, FAULT_TYPE_KEYS } from '@/lib/tasks/fault-types';
import { lastTaskWriteFailure } from '@/lib/tasks/task-write-events';
import { taskErrorMessageAr } from '@/lib/tasks/task-error-messages';
import TaskToastHost from '@/components/tasks/TaskToastHost';
import { AlertCircle } from 'lucide-react';

export default function NewTaskPage() {
  return (
    // Explicitly pass '/tasks' rather than relying on the current pathname:
    // this page's access should be identical to the list it's created from,
    // and never accidentally drift into its own (unregistered → fail-closed
    // for department admins) route-permission entry.
    <RouteGuard path="/tasks">
      <div className="tasks-theme mx-auto max-w-6xl">
        <NewTaskForm />
        <TaskToastHost />
      </div>
    </RouteGuard>
  );
}

function NewTaskForm() {
  const router = useRouter();
  const { units, properties, users, bookings, taskCategories, addTask, updateUnitStatus, currentUser } = useAppStore();
  const fmt = useFormat();

  // Only a manager may create tasks at all — a worker could otherwise reach
  // this route directly by URL even with the "مهمة جديدة" button hidden.
  const canCreate = canCreateTasks(currentUser);

  const [form, setForm] = useState({
    type: 'cleaning' as TaskType,
    unitId: '',
    // Priority was removed from the UI entirely (user request) — the field
    // stays in the payload because Task.priority is required end-to-end;
    // every task now simply carries the server's own default.
    priority: 'medium' as Task['priority'],
    // Fault classification — maintenance reports only (the picker below is
    // hidden for every other type, and the value is dropped from the payload).
    // Ported from the retired /maintenance dashboard's own create modal.
    faultType: 'other' as MaintenanceFaultType,
    title: '',
    description: '',
    assignedTo: '',
    bookingId: '',
    scheduledDate: '',
    startTime: '',
    endTime: '',
  });
  const [recurFreq, setRecurFreq] = useState<RecurrenceFrequency>('none');
  const [recurInterval, setRecurInterval] = useState(1);
  const [recurUntil, setRecurUntil] = useState('');
  const [photoReport, setPhotoReport] = useState<string[]>([]);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [errors, setErrors] = useState<{ unitId?: string; time?: string; server?: string }>({});
  const [busy, setBusy] = useState(false);

  // Built-in + admin-defined custom categories. "مهمة عامة" (general) stays
  // excluded — task creation is scoped to cleaning/maintenance/custom only.
  const categoryOptions = useMemo(
    () => [
      { key: 'cleaning', labelAr: 'تنظيف' },
      { key: 'maintenance', labelAr: 'صيانة' },
      ...taskCategories.map((c) => ({ key: c.key, labelAr: c.labelAr })),
    ],
    [taskCategories],
  );

  const canAssignThisType = form.type !== 'maintenance' || canAssignFirstHop(currentUser);

  const approvedByType = useApprovedExecutorCompanyIds();
  const isGatedType = form.type === 'cleaning' || form.type === 'maintenance';
  const approvedForType = isGatedType ? approvedByType[form.type as 'cleaning' | 'maintenance'] : null;
  const isFullyBlocked = approvedForType !== null && approvedForType.length === 0;

  const assignableUsers = users.filter(
    (u) =>
      u.role === supervisorRoleForTaskType(form.type) &&
      u.isActive &&
      (approvedForType === null || (u.companyId && approvedForType.includes(u.companyId))),
  );

  const autoAssignedTo =
    canAssignThisType && approvedForType && approvedForType.length === 1 && assignableUsers.length === 1
      ? assignableUsers[0].id
      : '';
  const effectiveAssignedTo = form.assignedTo || autoAssignedTo;
  const assignableUserOptions = assignableUsers.map((u) => ({
    value: u.id,
    label: u.companyName ?? u.name,
    hint: u.companyName ? u.name : undefined,
  }));
  const unitOptions = useMemo(() => buildUnitOptions(units, properties), [units, properties]);

  const bookingOptions = useMemo(() => {
    if (!form.unitId) return [];
    return bookings
      .filter((b) => b.unitId === form.unitId)
      .sort((a, b) => new Date(b.checkIn).getTime() - new Date(a.checkIn).getTime());
  }, [bookings, form.unitId]);

  const buildDateTime = (date: string, time: string): string | undefined => {
    if (!date || !time) return undefined;
    const iso = new Date(`${date}T${time}:00`).toISOString();
    return Number.isNaN(new Date(iso).getTime()) ? undefined : iso;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (isFullyBlocked) return; // the inline banner below already explains why + links to the fix.

    const nextErrors: { unitId?: string; time?: string } = {};
    if (!form.unitId) nextErrors.unitId = 'اختر الوحدة';
    if (form.startTime && form.endTime && form.endTime <= form.startTime) {
      nextErrors.time = 'وقت الانتهاء يجب أن يكون بعد وقت البدء';
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }
    setErrors({});

    const unit = units.find((u) => u.id === form.unitId);
    const status: Task['status'] = effectiveAssignedTo ? 'assigned' : 'new';

    const auditLog: TaskAuditEntry[] = [];
    if (currentUser) {
      auditLog.push(buildAuditEntry(currentUser, 'created', 'new'));
      if (effectiveAssignedTo) {
        auditLog.push(buildAuditEntry(currentUser, 'assign', 'assigned', 'new'));
      }
    }

    const startTime = buildDateTime(form.scheduledDate, form.startTime);
    const endTime = buildDateTime(form.scheduledDate, form.endTime);

    const newTask: Task = {
      id: `t${Date.now()}`,
      type: form.type,
      unitId: form.unitId,
      propertyId: unit?.propertyId || '',
      bookingId: form.bookingId || undefined,
      status,
      priority: form.priority,
      faultType: form.type === 'maintenance' ? form.faultType : undefined,
      title: form.title,
      description: form.description,
      assignedTo: effectiveAssignedTo || undefined,
      photoReport: photoReport.length ? photoReport : undefined,
      checklist: checklist.length ? checklist : undefined,
      scheduledDate: form.scheduledDate,
      startTime,
      endTime,
      recurrence:
        recurFreq !== 'none'
          ? { frequency: recurFreq, interval: Math.max(1, recurInterval), until: recurUntil || undefined }
          : undefined,
      createdAt: new Date().toISOString().split('T')[0],
      createdBy: currentUser?.id ?? 'u1',
      auditLog,
    };

    setBusy(true);
    const saved = await addTask(newTask);
    setBusy(false);

    if (!saved) {
      // The store already rolled the optimistic row back — surface WHY it
      // failed (e.g. the partnership gate, `worker_not_in_your_crew`) instead
      // of silently leaving the user on a form that looked like it saved.
      const failure = lastTaskWriteFailure();
      setErrors({ server: taskErrorMessageAr(failure?.code ?? 'request_failed') });
      return;
    }

    if (form.type === 'cleaning') {
      updateUnitStatus(form.unitId, 'cleaning');
    } else if (form.type === 'maintenance') {
      updateUnitStatus(form.unitId, 'maintenance');
    }
    router.push('/tasks');
  };

  if (!canCreate) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="rounded-2xl border bg-card p-10 text-center shadow-soft">
          <h2 className={`mb-2 ${modalTitleCls}`}>لا تملك صلاحية إنشاء مهام</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            دورك الحالي لا يسمح بإنشاء مهام جديدة. إذا كنت تعتقد أن هذا خطأ، تواصل مع مدير النظام.
          </p>
          <Link href="/tasks" className={`${taskButtonLgCls} mt-5 inline-flex w-auto`}>
            العودة إلى مركز المهام
          </Link>
        </div>
      </div>
    );
  }

  const activeCategory = resolveTaskCategory(form.type, taskCategories);
  const selectedUnitLabel = unitOptions.find((o) => o.value === form.unitId)?.label;
  const selectedAssignee = users.find((u) => u.id === effectiveAssignedTo);
  const previewSchedule = form.scheduledDate
    ? `${fmt.dateShort(form.scheduledDate)}${form.startTime ? ` · ${form.startTime}` : ''}`
    : 'لم يُحدَّد الموعد بعد';

  // Reference's own "active" pill pattern (priorities.map in CreateTaskForm)
  // — a single unified active style, reused here for the type pills too
  // (a VIORA-only addition the reference doesn't have, styled to match its
  // established pill language: a small colored dot carries the meaning,
  // the border/background just carries selected state).
  const pillCls = (active: boolean) =>
    `flex items-center gap-2 rounded-full border px-4 py-2 text-sm transition-colors ${
      active ? 'border-primary bg-primary/10 font-semibold text-foreground' : 'bg-card text-muted-foreground hover:bg-muted'
    }`;

  return (
    <TaskFormShell
      icon={<ClipboardList className="size-5" />}
      title="إنشاء مهمة جديدة"
      subtitle="حدد النوع والوحدة والجدولة لإسناد المهمة"
      cancelHref="/tasks"
      onSubmit={handleSubmit}
      actions={
        <div className="mt-6 space-y-2">
          {errors.server && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <p>{errors.server}</p>
            </div>
          )}
          <button type="submit" disabled={isFullyBlocked || busy} className={`${taskButtonLgCls} w-full disabled:cursor-not-allowed disabled:opacity-50`}>
            <Check className="size-4" /> {busy ? 'جارٍ الحفظ…' : 'حفظ المهمة الآن'}
          </button>
        </div>
      }
      preview={
        <div>
          <p className={`mb-3 ${metaCls}`}>معاينة البطاقة</p>
          <div className="rounded-2xl border bg-card p-4 shadow-soft">
            <div className="flex items-center justify-between">
              <span className={`rounded-full px-2.5 py-1 ${badgeCls} ${activeCategory.bg} ${activeCategory.text}`}>
                {activeCategory.labelAr}
              </span>
              <span className={metaCls}>#مهمة جديدة</span>
            </div>
            <h3 className={`mt-3 ${cardTitleCls}`}>
              {form.title.trim() || 'عنوان المهمة سيظهر هنا'}
            </h3>
            <dl className="mt-4 space-y-2 border-t pt-3 text-xs">
              <PreviewRow label="الوحدة" value={selectedUnitLabel || '—'} />
              <PreviewRow label="الموعد" value={previewSchedule} />
              <PreviewRow label="الأعمال المطلوبة" value={checklist.length ? `${fmt.number(checklist.length)} عمل` : '—'} />
            </dl>
            {checklist.length > 0 && (
              <ul className={`mt-3 space-y-1 border-t pt-3 ${metaCls}`}>
                {checklist.map((c) => (
                  <li key={c.id} className="flex items-center gap-1.5">
                    <Check className="size-3 text-primary" />
                    {c.label}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {!selectedAssignee ? (
                <span className={metaCls}>لم يُسند لأي عامل</span>
              ) : (
                <span className="flex items-center gap-2 rounded-full bg-secondary py-1 pe-3 ps-1 text-xs">
                  <span className={`flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground ${badgeMicroCls}`}>
                    {(selectedAssignee.companyName ?? selectedAssignee.name).charAt(0)}
                  </span>
                  {selectedAssignee.companyName ?? selectedAssignee.name}
                </span>
              )}
            </div>
          </div>
        </div>
      }
    >
      {/* Section ١ — أساسيات المهمة */}
      <TaskFormSection index="٠١" step="1" title="أساسيات المهمة">
        <div className="space-y-2">
          <label className={taskLabelCls}>نوع المهمة / التصنيف</label>
          <div className="flex flex-wrap gap-2">
            {categoryOptions.map((c) => {
              const style = resolveTaskCategory(c.key as TaskType, taskCategories);
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setForm({ ...form, type: c.key as TaskType, assignedTo: '' })}
                  className={pillCls(form.type === c.key)}
                >
                  <span className={`size-2 rounded-full ${style.dot}`} />
                  {c.labelAr}
                </button>
              );
            })}
          </div>
        </div>

        {/* Fault classification — the one field the retired /maintenance page
            captured that this form did not. Maintenance only: it drives the
            fault filter on the workspace and the fault breakdown in reports. */}
        {form.type === 'maintenance' && (
          <div className="space-y-2">
            <label className={taskLabelCls}>نوع العطل</label>
            <div className="flex flex-wrap gap-2">
              {FAULT_TYPE_KEYS.map((key) => {
                const fault = FAULT_TYPES[key];
                const Icon = fault.icon;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setForm({ ...form, faultType: key })}
                    className={pillCls(form.faultType === key)}
                  >
                    <Icon size={14} className={form.faultType === key ? undefined : fault.tint} />
                    {fault.labelAr}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {isFullyBlocked && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            <Handshake className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">
                لا يمكن إنشاء مهمة {form.type === 'cleaning' ? 'نظافة' : 'صيانة'} قبل التعاقد مع شركة {form.type === 'cleaning' ? 'نظافة' : 'صيانة'} واحدة على الأقل.
              </p>
              <Link href="/company-partnerships" className="font-medium underline hover:no-underline">
                الذهاب إلى شراكات التنفيذ ←
              </Link>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <label className={taskLabelCls} htmlFor="title">عنوان المهمة</label>
          <input
            id="title"
            type="text"
            required
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="مثال: تنظيف شامل بعد المغادرة"
            className={taskInputCls}
          />
        </div>

        <div className="space-y-2">
          <label className={taskLabelCls}>أعمال المهمة المطلوبة</label>
          <p className={metaCls}>اختر ما يجب على العامل تنفيذه داخل الوحدة</p>
          <WorkItemsPicker type={form.type} items={checklist} onChange={setChecklist} />
        </div>

        <div className="space-y-2">
          <label className={taskLabelCls} htmlFor="instructions">تعليمات للعامل (اختياري)</label>
          <textarea
            id="instructions"
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="مثال: استخدم معقم الأرضيات ولا تدخل غرفة النوم قبل التاسعة"
            className={taskTextareaCls}
          />
        </div>

        <div className="space-y-2">
          <PhotoUpload
            label="صورة البلاغ / المشكلة (اختيارية)"
            value={photoReport}
            onChange={setPhotoReport}
            max={4}
          />
          <p className={metaCls}>أرفق صورة توضّح المشكلة أو الحالة الحالية للوحدة.</p>
        </div>
      </TaskFormSection>

      {/* Section ٢ — الوحدة والإسناد */}
      <TaskFormSection index="٠٢" step="2" title="الوحدة والإسناد">
        <div className="space-y-2">
          <label className={taskLabelCls}>الوحدة</label>
          <SearchableSelect
            options={unitOptions}
            value={form.unitId}
            onChange={(v) => { setForm({ ...form, unitId: v }); setErrors((er) => ({ ...er, unitId: undefined })); }}
            placeholder="اختر الوحدة"
            searchPlaceholder="ابحث برقم الوحدة أو اسم العقار…"
            emptyText="لا توجد وحدات مطابقة"
          />
          {errors.unitId && <p className="text-xs text-destructive">{errors.unitId}</p>}
        </div>

        {canAssignThisType && (
          <div className="space-y-2">
            <label className={taskLabelCls}>إسناد إلى مشرف</label>
            <SearchableSelect
              options={assignableUserOptions}
              value={effectiveAssignedTo}
              onChange={(v) => setForm({ ...form, assignedTo: v })}
              placeholder="بدون إسناد (جديدة)"
              searchPlaceholder="ابحث باسم الشركة أو المسؤول…"
              emptyText="لا يوجد مشرفون متاحون"
              clearable
            />
          </div>
        )}

        <div className="space-y-2">
          <label className={`${taskLabelCls} inline-flex items-center gap-1.5`}>
            <Link2 className="size-3.5" /> ربط بحجز (اختياري)
          </label>
          <select
            value={form.bookingId}
            onChange={(e) => setForm({ ...form, bookingId: e.target.value })}
            disabled={!form.unitId}
            className={taskSelectCls}
          >
            <option value="">{form.unitId ? 'بدون حجز' : 'اختر الوحدة أولاً'}</option>
            {bookingOptions.map((b) => (
              <option key={b.id} value={b.id}>
                {b.guestName} · {fmt.dateShort(b.checkIn)} ← {fmt.dateShort(b.checkOut)}
              </option>
            ))}
          </select>
        </div>
      </TaskFormSection>

      {/* Section ٣ — الجدولة (single bordered box, matching the reference exactly) */}
      <TaskFormSection index="٠٣" step="3" title="الجدولة" className="rounded-2xl border bg-surface p-4">
        <div className="space-y-2">
          <label className={taskLabelCls} htmlFor="date">تاريخ التنفيذ</label>
          <input
            id="date"
            type="date"
            required
            value={form.scheduledDate}
            onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })}
            className={taskInputCls}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label className={`${taskLabelCls} inline-flex items-center gap-1.5`} htmlFor="start">
              <Clock className="size-3.5" /> وقت البدء (اختياري)
            </label>
            <input
              id="start"
              type="time"
              value={form.startTime}
              onChange={(e) => setForm({ ...form, startTime: e.target.value })}
              className={taskInputCls}
            />
          </div>
          <div className="space-y-2">
            <label className={`${taskLabelCls} inline-flex items-center gap-1.5`} htmlFor="end">
              <Clock className="size-3.5" /> وقت الانتهاء (اختياري)
            </label>
            <input
              id="end"
              type="time"
              value={form.endTime}
              onChange={(e) => { setForm({ ...form, endTime: e.target.value }); setErrors((er) => ({ ...er, time: undefined })); }}
              className={taskInputCls}
            />
          </div>
        </div>
        {errors.time && <p className="text-xs text-destructive">{errors.time}</p>}
        <div className="space-y-2">
          <label className={`${taskLabelCls} inline-flex items-center gap-1.5`}>
            <Repeat className="size-3.5" /> التكرار
          </label>
          <select
            value={recurFreq}
            onChange={(e) => setRecurFreq(e.target.value as RecurrenceFrequency)}
            className={taskSelectCls}
          >
            <option value="none">بدون تكرار</option>
            <option value="daily">يومياً</option>
            <option value="weekly">أسبوعياً</option>
            <option value="monthly">شهرياً</option>
          </select>
        </div>
        {/* Recurrence detail fields (interval / until) are a VIORA addition
            the reference doesn't have (its repeat select has no interval or
            end date) — kept, shown only once a repeating pattern is chosen. */}
        {recurFreq !== 'none' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <label className={taskLabelCls}>كل (فاصل)</label>
              <input
                type="number"
                min={1}
                value={recurInterval}
                onChange={(e) => setRecurInterval(Number(e.target.value) || 1)}
                className={taskInputCls}
              />
            </div>
            <div className="space-y-2">
              <label className={taskLabelCls}>حتى تاريخ (اختياري)</label>
              <input
                type="date"
                value={recurUntil}
                min={form.scheduledDate || undefined}
                onChange={(e) => setRecurUntil(e.target.value)}
                className={taskInputCls}
              />
            </div>
          </div>
        )}
      </TaskFormSection>
    </TaskFormShell>
  );
}
