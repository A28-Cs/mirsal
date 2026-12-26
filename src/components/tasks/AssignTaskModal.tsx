'use client';

import { useMemo, useState } from 'react';
import { X, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { Task, User } from '@/types';
import { supervisorRoleForTaskType } from '@/lib/task-permissions';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { modalTitleCls, labelCls, buttonCls } from '../ui/typography';

/**
 * Dialog admin/operator uses to hand a still-unassigned MAINTENANCE report to
 * a maintenance supervisor — the first step of the admin/operator →
 * supervisor → technician chain. This is the same first hop the assignee
 * picker in "بلاغ صيانة جديد" offers at creation time; this modal covers the
 * case where the report was left unassigned and is now being assigned via
 * the row's "إسناد المهمة" action. Only admin/operator ever reach this modal
 * — see `canAssignFirstHop` in lib/task-permissions.ts.
 */
export default function AssignTaskModal({
  task,
  users,
  approvedExecutorCompanyIds,
  onClose,
  onConfirm,
}: {
  task: Task;
  users: User[];
  /**
   * The caller's own APPROVED CompanyPartnership executor companies for this
   * task's type — `null` = gate not applicable to this caller (e.g. admin;
   * preserves pre-feature behaviour), a `string[]` (possibly empty) = an
   * operator's real list, filtered against below. See
   * useApprovedExecutorCompanyIds and CompanyPartnership in the schema.
   */
  approvedExecutorCompanyIds?: string[] | null;
  onClose: () => void;
  onConfirm: (supervisorId: string) => void;
}) {
  const [supervisorId, setSupervisorId] = useState('');
  const gateActive = approvedExecutorCompanyIds !== undefined && approvedExecutorCompanyIds !== null;

  const supervisors = useMemo(() => {
    const role = supervisorRoleForTaskType(task.type);
    return users.filter(
      (u) =>
        u.role === role &&
        u.isActive &&
        (!gateActive || (u.companyId && approvedExecutorCompanyIds!.includes(u.companyId))),
    );
  }, [users, task.type, gateActive, approvedExecutorCompanyIds]);

  const supervisorOptions = supervisors.map((u) => ({
    value: u.id,
    label: u.companyName ?? u.name,
    hint: u.companyName ? u.name : undefined,
  }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-card text-card-foreground" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b p-5">
          <div>
            <h2 className={modalTitleCls}>إسناد البلاغ إلى مشرف الصيانة</h2>
            <p className="text-xs text-muted-foreground">{task.title}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 hover:bg-muted">
            <X size={20} />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {supervisors.length === 0 ? (
            <div className="space-y-2 rounded-lg border border-border bg-muted p-4 text-sm text-muted-foreground">
              <p>
                {gateActive && approvedExecutorCompanyIds!.length === 0
                  ? 'لا يوجد لديكم تعاقد فعّال مع أي شركة صيانة بعد.'
                  : 'لا يوجد مشرفو صيانة متاحون حالياً.'}
              </p>
              {gateActive && (
                <Link href="/company-partnerships" className="font-medium text-primary hover:underline">
                  التعاقد مع شركة صيانة ←
                </Link>
              )}
            </div>
          ) : (
            <div>
              <label className={`block ${labelCls} mb-1 text-muted-foreground`}>مشرف الصيانة *</label>
              <SearchableSelect
                options={supervisorOptions}
                value={supervisorId}
                onChange={setSupervisorId}
                placeholder="اختر مشرف الصيانة…"
                searchPlaceholder="ابحث باسم الشركة أو المسؤول…"
                emptyText="لا يوجد مشرفو صيانة متاحون"
              />
              <p className="mt-1 text-xs text-muted-foreground/70">
                سيصل إشعار للمشرف بالبلاغ، وله بعدها توزيعه على أحد فنييه.
              </p>
            </div>
          )}

          <div className="flex gap-3">
            <button
              type="button"
              disabled={!supervisorId}
              onClick={() => supervisorId && onConfirm(supervisorId)}
              className={`flex flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-primary-foreground shadow-md shadow-primary/25 transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 ${buttonCls}`}
            >
              <UserCheck size={18} />
              <span>تأكيد الإسناد</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className={`rounded-full border border-border px-5 py-2.5 text-muted-foreground transition-colors hover:bg-muted ${buttonCls}`}
            >
              إلغاء
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
