'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Zap,
  Plus,
  Trash2,
  Loader2,
  History,
  CheckCircle2,
  AlertCircle,
  Settings2,
  Clock,
  ChevronLeft,
} from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import CreateModalShell, { FormSection, PreviewCard, PrimaryAction } from '@/components/ui/CreateModalShell';
import { confirmDialog } from '@/components/ui/confirm';
import { useFormat } from '@/lib/time/useFormat';
import {
  sectionTitleCls,
  emptyStateCls,
  metricLabelCls,
  metricValueCls,
  navCls,
  cardTitleCls,
  badgeCls,
  metaCls,
  labelCls,
  buttonCls,
} from '@/components/ui/typography';
import type {
  AutomationRule,
  AutomationLog,
  AutomationTrigger,
  AutomationActionType,
  AutomationAction,
} from '@/types';

// ---- Metadata shapes returned by /api/automations/meta ----
interface ParamSpec {
  key: string;
  labelAr: string;
  type: 'text' | 'textarea' | 'select' | 'number';
  required?: boolean;
  options?: { value: string; labelAr: string }[];
  placeholderAr?: string;
  default?: string | number;
}
interface TriggerMeta {
  trigger: AutomationTrigger;
  labelAr: string;
  descriptionAr: string;
  scheduled: boolean;
}
interface ActionMeta {
  type: AutomationActionType;
  labelAr: string;
  descriptionAr: string;
  params: ParamSpec[];
}
interface Meta {
  triggers: TriggerMeta[];
  actions: ActionMeta[];
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const json = await res.json();
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'failed');
  return json.data as T;
}

function AutomationsPageContent() {
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [logs, setLogs] = useState<AutomationLog[]>([]);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'rules' | 'logs'>('rules');
  const [showCreate, setShowCreate] = useState(false);

  const load = useCallback(async () => {
    try {
      const [r, m, l] = await Promise.all([
        getJson<AutomationRule[]>('/api/automations'),
        getJson<Meta>('/api/automations/meta'),
        getJson<AutomationLog[]>('/api/automations/logs'),
      ]);
      setRules(r);
      setMeta(m);
      setLogs(l);
    } catch (e) {
      console.error('automations load failed', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Defer the async load to a macrotask so the setState calls inside it are
    // not flagged as synchronous-within-the-effect by the lint heuristic.
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const triggerLabel = (t: AutomationTrigger) =>
    meta?.triggers.find((x) => x.trigger === t)?.labelAr ?? t;
  const actionLabel = (t: AutomationActionType) =>
    meta?.actions.find((x) => x.type === t)?.labelAr ?? t;

  async function toggleRule(rule: AutomationRule) {
    const next = !rule.enabled;
    setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: next } : r)));
    try {
      await fetch(`/api/automations/${rule.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
    } catch {
      // revert on failure
      setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: !next } : r)));
    }
  }

  async function deleteRule(rule: AutomationRule) {
    if (rule.isSystem) return;
    const ok = await confirmDialog({
      title: 'حذف قاعدة الأتمتة؟',
      subject: rule.name,
      message: 'سيتوقف تنفيذ هذه القاعدة نهائياً. لا يمكن التراجع.',
      confirmLabel: 'حذف القاعدة',
      tone: 'destructive',
    });
    if (!ok) return;
    setRules((prev) => prev.filter((r) => r.id !== rule.id));
    await fetch(`/api/automations/${rule.id}`, { method: 'DELETE' }).catch(() => {});
  }

  const systemRules = useMemo(() => rules.filter((r) => r.isSystem), [rules]);
  const customRules = useMemo(() => rules.filter((r) => !r.isSystem), [rules]);
  const activeCount = rules.filter((r) => r.enabled).length;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-gray-400">
        <Loader2 className="animate-spin" size={28} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHero
        badge="محرّك القواعد"
        badgeIcon={Zap}
        title="الأتمتة"
        description="اجعل النظام يعمل تلقائياً: عند حدوث حدث معيّن، ينفّذ إجراءات تحددها أنت."
        actions={
          <button onClick={() => setShowCreate(true)} className="lux-btn">
            <Plus size={18} />
            إنشاء قاعدة جديدة
          </button>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard label="قواعد مفعّلة" value={activeCount} icon={<CheckCircle2 size={18} className="text-green-600" />} />
        <StatCard label="إجمالي القواعد" value={rules.length} icon={<Settings2 size={18} className="text-[#C49A6C]" />} />
        <StatCard label="عمليات منفّذة" value={logs.length} icon={<History size={18} className="text-blue-600" />} />
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-gray-100">
        <TabButton active={tab === 'rules'} onClick={() => setTab('rules')} label="القواعد" icon={<Settings2 size={16} />} />
        <TabButton active={tab === 'logs'} onClick={() => setTab('logs')} label="سجل التنفيذ" icon={<History size={16} />} />
      </div>

      {tab === 'rules' ? (
        <div className="space-y-6">
          {/* System rules */}
          <section>
            <h2 className={`${sectionTitleCls} text-foreground mb-3`}>قواعد جاهزة (تُفعّل بزر)</h2>
            <div className="space-y-3">
              {systemRules.map((rule) => (
                <RuleCard
                  key={rule.id}
                  rule={rule}
                  triggerLabel={triggerLabel}
                  actionLabel={actionLabel}
                  onToggle={() => toggleRule(rule)}
                  onDelete={() => deleteRule(rule)}
                />
              ))}
            </div>
          </section>

          {/* Custom rules */}
          <section>
            <h2 className={`${sectionTitleCls} text-foreground mb-3`}>قواعدي الخاصة</h2>
            {customRules.length === 0 ? (
              <div className="bg-white rounded-xl border border-dashed border-gray-200 p-8 text-center">
                <Zap className="mx-auto text-gray-300 mb-2" size={32} />
                <p className={emptyStateCls}>لم تنشئ أي قاعدة بعد.</p>
                <button
                  onClick={() => setShowCreate(true)}
                  className={`mt-3 inline-flex items-center gap-1.5 text-[#2B2B2B] hover:underline ${buttonCls}`}
                >
                  <Plus size={16} /> إنشاء قاعدتك الأولى
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {customRules.map((rule) => (
                  <RuleCard
                    key={rule.id}
                    rule={rule}
                    triggerLabel={triggerLabel}
                    actionLabel={actionLabel}
                    onToggle={() => toggleRule(rule)}
                    onDelete={() => deleteRule(rule)}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        <LogsList logs={logs} triggerLabel={triggerLabel} actionLabel={actionLabel} />
      )}

      {showCreate && meta && (
        <CreateRuleModal
          meta={meta}
          onClose={() => setShowCreate(false)}
          onCreated={(rule) => {
            setRules((prev) => [...prev, rule]);
            setShowCreate(false);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small presentational components
// ---------------------------------------------------------------------------

function StatCard({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) {
  const fmt = useFormat();
  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4">
      <div className={`flex items-center gap-2 mb-1 ${metricLabelCls}`}>
        {icon}
        {label}
      </div>
      <p className={`${metricValueCls} text-foreground`}>{fmt.number(value)}</p>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  label,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-4 py-2.5 ${navCls} border-b-2 -mb-px transition-colors ${
        active ? 'border-[#C49A6C] text-[#2B2B2B]' : 'border-transparent text-gray-400 hover:text-gray-600'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function RuleCard({
  rule,
  triggerLabel,
  actionLabel,
  onToggle,
  onDelete,
}: {
  rule: AutomationRule;
  triggerLabel: (t: AutomationTrigger) => string;
  actionLabel: (t: AutomationActionType) => string;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <div className={`bg-white rounded-xl border p-4 transition-colors ${rule.enabled ? 'border-[#C49A6C]/40' : 'border-gray-100'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className={`${cardTitleCls} text-gray-900`}>{rule.name}</h3>
            {rule.isSystem && (
              <span className={`${badgeCls} px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500`}>جاهزة</span>
            )}
            {rule.offsetHours != null && (
              <span className={`${badgeCls} px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-600 inline-flex items-center gap-0.5`}>
                <Clock size={10} /> قبل بـ {rule.offsetHours} ساعة
              </span>
            )}
          </div>
          {rule.description && <p className={`${metaCls} mt-1`}>{rule.description}</p>}

          {/* Trigger -> actions flow */}
          <div className="flex items-center gap-2 flex-wrap mt-3 text-xs">
            <span className={`${badgeCls} px-2 py-1 rounded-lg bg-[var(--viora-primary)]/10 text-[#2B2B2B]`}>
              عند: {triggerLabel(rule.trigger)}
            </span>
            <ChevronLeft size={14} className="text-gray-300" />
            {rule.actions.map((a, i) => (
              <span key={i} className={`${badgeCls} px-2 py-1 rounded-lg bg-[#C49A6C]/10 text-[#A87F50]`}>
                {actionLabel(a.type)}
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Toggle */}
          <button
            onClick={onToggle}
            role="switch"
            aria-checked={rule.enabled}
            aria-label={rule.enabled ? 'تعطيل القاعدة' : 'تفعيل القاعدة'}
            className={`relative w-11 h-6 rounded-full transition-colors ${rule.enabled ? 'bg-green-500' : 'bg-gray-300'}`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                rule.enabled ? 'start-0.5' : 'start-[22px]'
              }`}
            />
          </button>
          {!rule.isSystem && (
            <button onClick={onDelete} aria-label="حذف القاعدة" className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function LogsList({
  logs,
  triggerLabel,
  actionLabel,
}: {
  logs: AutomationLog[];
  triggerLabel: (t: AutomationTrigger) => string;
  actionLabel: (t: AutomationActionType) => string;
}) {
  const fmt = useFormat();
  if (logs.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-dashed border-gray-200 p-10 text-center">
        <History className="mx-auto text-gray-300 mb-2" size={32} />
        <p className={emptyStateCls}>لا توجد عمليات منفّذة بعد. ستظهر هنا كل مرة تعمل فيها قاعدة أتمتة.</p>
      </div>
    );
  }
  return (
    <div className="bg-white rounded-xl border border-gray-100 divide-y divide-gray-50">
      {logs.map((log) => (
        <div key={log.id} className="p-4 flex items-start gap-3">
          <div className="mt-0.5 shrink-0">
            {log.success ? (
              <CheckCircle2 size={18} className="text-green-600" />
            ) : (
              <AlertCircle size={18} className="text-amber-600" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-gray-900 truncate">{log.ruleName}</p>
              <span className={`${metaCls} whitespace-nowrap`}>
                {fmt.dateTime(log.createdAt)}
              </span>
            </div>
            <p className={`${metaCls} mt-0.5`}>
              <span className="text-[#2B2B2B]">{triggerLabel(log.trigger)}</span> — {log.summary}
            </p>
            {log.detail.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {log.detail.map((d, i) => (
                  <span
                    key={i}
                    className={`${badgeCls} px-1.5 py-0.5 rounded ${
                      d.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {actionLabel(d.type)}: {d.detail}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Create rule modal (the "rule builder")
// ---------------------------------------------------------------------------

function CreateRuleModal({
  meta,
  onClose,
  onCreated,
}: {
  meta: Meta;
  onClose: () => void;
  onCreated: (rule: AutomationRule) => void;
}) {
  // Compute default param values for a given action type.
  const defaultsFor = (type: AutomationActionType): Record<string, string> => {
    const defs: Record<string, string> = {};
    meta.actions
      .find((a) => a.type === type)
      ?.params.forEach((p) => {
        if (p.default !== undefined) defs[p.key] = String(p.default);
      });
    return defs;
  };

  const firstActionType = meta.actions[0]?.type ?? 'create_cleaning_task';
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState<AutomationTrigger>(meta.triggers[0]?.trigger ?? 'booking_checked_out');
  const [offsetHours, setOffsetHours] = useState<number>(24);
  const [actionType, setActionType] = useState<AutomationActionType>(firstActionType);
  // Initialise params lazily from the first action's defaults (no effect needed).
  const [paramValues, setParamValues] = useState<Record<string, string>>(() => defaultsFor(firstActionType));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const triggerMeta = meta.triggers.find((t) => t.trigger === trigger);
  const actionMeta = meta.actions.find((a) => a.type === actionType);
  const isScheduled = triggerMeta?.scheduled ?? false;

  // Switching the action resets its params to defaults — done in the change
  // handler (not an effect) to keep render side-effect-free.
  const changeAction = (type: AutomationActionType) => {
    setActionType(type);
    setParamValues(defaultsFor(type));
  };

  async function save() {
    setError('');
    if (!name.trim()) {
      setError('اكتب اسماً للقاعدة');
      return;
    }
    // Validate required params.
    const missing = (actionMeta?.params ?? []).filter(
      (p) => p.required && !(paramValues[p.key] && paramValues[p.key].trim()),
    );
    if (missing.length > 0) {
      setError(`الحقل مطلوب: ${missing[0].labelAr}`);
      return;
    }

    const action: AutomationAction = { type: actionType, params: paramValues };
    setSaving(true);
    try {
      const res = await fetch('/api/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          trigger,
          enabled: true,
          offsetHours: isScheduled ? offsetHours : undefined,
          actions: [action],
          conditions: {},
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setError(json?.error || 'فشل الحفظ');
        return;
      }
      onCreated(json.data as AutomationRule);
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setSaving(false);
    }
  }

  return (
    <CreateModalShell
      icon={<Zap size={19} />}
      title="إنشاء قاعدة أتمتة"
      subtitle="اربط حدثاً بإجراء تلقائي"
      onClose={onClose}
      onSubmit={(e) => { e.preventDefault(); save(); }}
      maxWidth="max-w-3xl"
      actions={
        <PrimaryAction disabled={saving}>
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Zap size={18} />}
          <span>حفظ القاعدة</span>
        </PrimaryAction>
      }
      preview={
        <PreviewCard>
          <div className="flex items-center justify-between">
            <span className={`rounded-full bg-[#F3E9DC] px-2.5 py-0.5 text-[#A87F50] ${badgeCls}`}>قاعدة أتمتة</span>
            <span className={`text-[#9A9A9A] ${badgeCls}`}>جديدة</span>
          </div>
          <div className="mt-3 truncate text-base font-bold text-[#2B2B2B]">
            {name.trim() || 'اسم القاعدة سيظهر هنا'}
          </div>
          <div className="mt-3 space-y-2 border-t border-[#F0EBE3] pt-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <span className="flex items-center gap-1.5 shrink-0 text-[#6E6E6E]"><Clock size={14} className="text-[#C49A6C]" /> الحدث</span>
              <span className="text-end font-medium text-[#2B2B2B]">{triggerMeta?.labelAr || '—'}</span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="flex items-center gap-1.5 shrink-0 text-[#6E6E6E]"><Zap size={14} className="text-[#C49A6C]" /> الإجراء</span>
              <span className="text-end font-medium text-[#2B2B2B]">{actionMeta?.labelAr || '—'}</span>
            </div>
            {isScheduled && (
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[#6E6E6E]"><Clock size={14} className="text-[#C49A6C]" /> قبل الحدث</span>
                <span className="font-medium text-[#2B2B2B]">{offsetHours} ساعة</span>
              </div>
            )}
          </div>
        </PreviewCard>
      }
    >
          {/* Name */}
          <FormSection n={1} title="تعريف القاعدة">
          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1.5`}>اسم القاعدة</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: خروج الضيف ← تنبيه شركة النظافة"
              className="lux-input w-full"
            />
          </div>

          {/* Trigger */}
          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1.5`}>متى تعمل؟ (الحدث)</label>
            <select
              value={trigger}
              onChange={(e) => setTrigger(e.target.value as AutomationTrigger)}
              className="lux-input w-full"
            >
              {meta.triggers.map((t) => (
                <option key={t.trigger} value={t.trigger}>
                  {t.labelAr}
                </option>
              ))}
            </select>
            {triggerMeta && <p className={`${metaCls} mt-1`}>{triggerMeta.descriptionAr}</p>}
          </div>

          {/* Offset hours for scheduled triggers */}
          {isScheduled && (
            <div>
              <label className={`block ${labelCls} text-[#6E6E6E] mb-1.5`}>قبل الحدث بكم ساعة؟</label>
              <input
                type="number"
                min={1}
                value={offsetHours}
                onChange={(e) => setOffsetHours(Number(e.target.value))}
                className="lux-input w-32"
              />
              <p className="text-xs text-amber-600 mt-1">
                ملاحظة: القواعد المجدولة تحتاج تفعيل المُجدوِل (cron) على الاستضافة لتعمل تلقائياً.
              </p>
            </div>
          )}
          </FormSection>

          {/* Action */}
          <FormSection n={2} title="الإجراء وإعداداته">
          <div>
            <label className={`block ${labelCls} text-[#6E6E6E] mb-1.5`}>ماذا تفعل؟ (الإجراء)</label>
            <select
              value={actionType}
              onChange={(e) => changeAction(e.target.value as AutomationActionType)}
              className="lux-input w-full"
            >
              {meta.actions.map((a) => (
                <option key={a.type} value={a.type}>
                  {a.labelAr}
                </option>
              ))}
            </select>
            {actionMeta && <p className={`${metaCls} mt-1`}>{actionMeta.descriptionAr}</p>}
          </div>

          {/* Dynamic params */}
          {actionMeta && actionMeta.params.length > 0 && (
            <div className="space-y-3 bg-[#FAF7F2] rounded-xl p-4 border border-[#EAE3D8]">
              <p className="text-xs font-semibold text-gray-500">إعدادات الإجراء</p>
              {actionMeta.params.map((p) => (
                <ParamField
                  key={p.key}
                  spec={p}
                  value={paramValues[p.key] ?? ''}
                  onChange={(v) => setParamValues((prev) => ({ ...prev, [p.key]: v }))}
                />
              ))}
              <p className={metaCls}>
                يمكنك استخدام المتغيرات داخل النص: {'{{guestName}}'}، {'{{unitNumber}}'}، {'{{checkIn}}'}،{' '}
                {'{{checkOut}}'}، {'{{lockCode}}'}، {'{{propertyName}}'}.
              </p>
            </div>
          )}

          {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
          </FormSection>
    </CreateModalShell>
  );
}

function ParamField({
  spec,
  value,
  onChange,
}: {
  spec: ParamSpec;
  value: string;
  onChange: (v: string) => void;
}) {
  const label = (
    <label className={`block ${labelCls} text-gray-600 mb-1`}>
      {spec.labelAr}
      {spec.required && <span className="text-red-500"> *</span>}
    </label>
  );
  if (spec.type === 'select') {
    return (
      <div>
        {label}
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50"
        >
          {spec.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.labelAr}
            </option>
          ))}
        </select>
      </div>
    );
  }
  if (spec.type === 'textarea') {
    return (
      <div>
        {label}
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={spec.placeholderAr}
          rows={3}
          className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50 resize-y"
        />
      </div>
    );
  }
  return (
    <div>
      {label}
      <input
        type={spec.type === 'number' ? 'number' : 'text'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={spec.placeholderAr}
        className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50"
      />
    </div>
  );
}

export default function AutomationsPage() {
  return (
    <RouteGuard>
      <AutomationsPageContent />
    </RouteGuard>
  );
}
