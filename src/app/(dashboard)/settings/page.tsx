'use client';

// Settings (الإعدادات) — profile summary, notification & display preferences
// (persisted to localStorage, UI-level only), and account actions.
// Available to all authenticated roles (RouteGuard default-allows unknown paths).

import { useEffect, useState } from 'react';
import { useAppStore } from '@/store';
import { roleConfig } from '@/lib/config';
import { detectTimezone, usePreferences } from '@/components/prefs/PreferencesProvider';
import { useFormat } from '@/lib/time/useFormat';
import { useNow } from '@/lib/time/useNow';
import { pickLabel } from '@/lib/i18n/dictionary';
import {
  TIMEZONE_OPTIONS,
  timezoneLabel,
  timezoneOffsetLabel,
  type AppLanguage,
} from '@/lib/prefs/preferences';
import {
  Bell,
  Globe,
  Moon,
  Sun,
  Monitor,
  Clock,
  Mail,
  Phone,
  Shield,
  LogOut,
  ChevronLeft,
  KeyRound,
  Loader2,
  Share2,
  CheckCircle2,
  XCircle,
  Save,
  Plug,
  MessageCircle,
  Send,
  Lock,
  History,
  Settings as SettingsIcon,
  Percent,
  Activity,
  AlertTriangle,
  BatteryFull,
  BatteryLow,
  Wifi,
  WifiOff,
  RefreshCw,
  QrCode,
  CreditCard,
  Landmark,
} from 'lucide-react';
import Link from 'next/link';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import PhoneInput from '@/components/ui/PhoneInput';
import { confirmDialog } from '@/components/ui/confirm';
import {
  sectionTitleCls,
  badgeCls,
  metaCls,
  labelCls,
  buttonCls,
  tableHeadCls,
} from '@/components/ui/typography';

const GOLD = '#C49A6C';

function SettingsPageContent() {
  const currentUser = useAppStore((s) => s.currentUser);
  const logout = useAppStore((s) => s.logout);
  const {
    prefs,
    language,
    theme,
    timezone,
    setLanguage,
    setTheme,
    setTimezone,
    update,
    t,
  } = usePreferences();
  const fmt = useFormat();

  // Live "current time" preview for the timezone picker. `useNow` is null
  // until mounted, so the server render and the first client render agree.
  const now = useNow();

  function handleLogout() {
    logout();
    window.location.href = '/login';
  }

  const role = currentUser?.role;
  const roleLabel = role ? pickLabel(roleConfig[role], language, role) : '';
  const isAdmin = role === 'admin';
  // Payment logs are a company-management concern (mirrors ROUTE_ACCESS
  // '/payment-logs'): admins and operating companies only.
  const canSeePaymentLogs = role === 'admin' || role === 'operator';
  // Every role EXCEPT the crew (cleaning/maintenance workers) keeps a payout
  // bank account on file for settlements and other financial dealings —
  // mirrors the 'account/bank' API entry (lib/api-permissions.ts).
  const canEditBank =
    Boolean(role) && role !== 'cleaning_worker' && role !== 'maintenance_worker';
  const deviceTimezone = detectTimezone();

  return (
    <div className="p-4 lg:p-6 max-w-3xl mx-auto animate-fade-in">
      <div className="mb-6">
        <PageHero
          badge="تفضيلات الحساب"
          badgeIcon={SettingsIcon}
          title={t('settings.title')}
          description={t('settings.subtitle')}
        />
      </div>

      {/* Profile */}
      <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
        <div className="flex items-center gap-4">
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center text-white text-2xl font-bold"
            style={{ backgroundColor: GOLD }}
          >
            {currentUser?.name?.charAt(0) ?? '؟'}
          </div>
          <div className="flex-1">
            <p className="text-lg font-bold text-gray-900">
              {currentUser?.name ?? t('common.user')}
            </p>
            <span className={`inline-block px-2 py-0.5 rounded-full ${badgeCls} mt-1 ${role ? roleConfig[role]?.color : 'bg-gray-100 text-gray-600'}`}>
              {roleLabel}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-4">
          <InfoRow icon={Mail} label={t('settings.email')} value={currentUser?.email ?? '—'} ltr />
          <InfoRow icon={Phone} label={t('settings.phone')} value={currentUser?.phone ?? '—'} ltr />
        </div>
      </div>

      {/* Bank account — self-declared payout details, read at settlement time.
          Hidden from cleaning/maintenance workers (no financial dealings). */}
      {canEditBank && <BankAccountSection />}

      {/* Notifications */}
      <Section title={t('settings.notifications')} icon={Bell}>
        <Toggle
          label={t('settings.notifEmail')}
          checked={prefs.notifEmail}
          onChange={(v) => update({ notifEmail: v })}
        />
        <Toggle
          label={t('settings.notifPush')}
          checked={prefs.notifPush}
          onChange={(v) => update({ notifPush: v })}
        />
        <Toggle
          label={t('settings.notifTasks')}
          checked={prefs.notifTasks}
          onChange={(v) => update({ notifTasks: v })}
        />
      </Section>

      {/* Payments: the "المدفوعات" sidebar module was retired 2026-08-21 —
          links are created from the booking card (one live link per booking)
          and every payment is logged at /payment-logs, reached from here. */}
      {canSeePaymentLogs && (
        <Section title="المدفوعات" icon={CreditCard}>
          <LinkRow
            label="سجلات الدفع"
            hint="كل عمليات الدفع وروابط الدفع الخاصة بالحجوزات وحالاتها"
            href="/payment-logs"
          />
        </Section>
      )}

      {/* Display: language + appearance + timezone.
          Each change applies to the whole app immediately and is persisted
          per-device, so there is no explicit "save" button here. */}
      <Section title={t('settings.display')} icon={Globe}>
        {/* Language */}
        <div className="py-3">
          <div className="flex items-center justify-between gap-4">
            <span className={`${labelCls} text-gray-700`}>{t('settings.language')}</span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as AppLanguage)}
              aria-label={t('settings.language')}
              className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
            >
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
          </div>
          <p className="text-xs text-gray-400 mt-1.5">{t('settings.languageHint')}</p>
        </div>

        {/* Appearance — light / dark / system */}
        <div className="py-3">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <span className={`${labelCls} text-gray-700 flex items-center gap-2`}>
              {theme === 'dark' ? <Moon size={15} /> : theme === 'light' ? <Sun size={15} /> : <Monitor size={15} />}
              {t('settings.theme')}
            </span>
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-gray-100">
              {([
                { value: 'light', label: t('settings.themeLight'), icon: Sun },
                { value: 'dark', label: t('settings.themeDark'), icon: Moon },
                { value: 'system', label: t('settings.themeSystem'), icon: Monitor },
              ] as const).map((opt) => {
                const active = theme === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setTheme(opt.value)}
                    aria-pressed={active}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      active ? 'text-white shadow-sm' : 'text-gray-600 hover:text-gray-900'
                    }`}
                    style={active ? { backgroundColor: GOLD } : undefined}
                  >
                    <opt.icon size={14} />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-xs text-gray-400 mt-1.5">{t('settings.themeHint')}</p>
        </div>

        {/* Time zone */}
        <div className="py-3">
          <div className="flex items-center justify-between gap-4">
            <span className={`${labelCls} text-gray-700 flex items-center gap-2`}>
              <Clock size={15} /> {t('settings.timezone')}
            </span>
            <select
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              aria-label={t('settings.timezone')}
              className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 bg-white max-w-[60%] focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
            >
              {/* An unlisted zone (e.g. carried over from the device) stays
                  selectable instead of silently snapping to the default. */}
              {!TIMEZONE_OPTIONS.some((o) => o.id === timezone) && (
                <option value={timezone}>{timezoneLabel(timezone, language)}</option>
              )}
              {TIMEZONE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {`${language === 'en' ? opt.labelEn : opt.labelAr} (${timezoneOffsetLabel(opt.id)})`}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between gap-4 mt-1.5 flex-wrap">
            <p className="text-xs text-gray-400">{t('settings.timezoneHint')}</p>
            {deviceTimezone !== timezone && (
              <button
                type="button"
                onClick={() => setTimezone(deviceTimezone)}
                className="text-xs font-semibold hover:underline"
                style={{ color: GOLD }}
              >
                {t('settings.timezoneDevice')} ({deviceTimezone})
              </button>
            )}
          </div>
          <p className="text-xs text-gray-500 mt-2" suppressHydrationWarning>
            {t('settings.timePreview')}: {now ? `${fmt.dateFull(now)} — ${fmt.time(now)}` : '—'}
          </p>
        </div>
      </Section>

      {/* Changelog moved here from the sidebar footer (2026-08-24) to
          declutter that panel — still admin-only, matching ROUTE_ACCESS
          for /changelog. */}
      {isAdmin && (
        <Section title="سجل التحديثات" icon={History}>
          <LinkRow label="سجل التحديثات والإشعارات" href="/changelog" />
        </Section>
      )}

      {/* Admin-only: config diagnostics — one screen for every DB-backed
          integration's effective source (db/env/unset). Deliberately first
          among the admin sections so a misconfiguration is visible before
          it's discovered by a failed send. */}
      {isAdmin && <ConfigDiagnosticsSection />}

      {/* Admin-only: administrative fee rate (المصاريف الإدارية) */}
      {isAdmin && <AdminFeeSection />}

      {/* Admin-only: OTP dev-mode toggle */}
      {isAdmin && <OtpDevModeSection />}

      {/* Admin-only: outbound email provider (Resend/SMTP) */}
      {isAdmin && <EmailSettingsSection />}

      {/* Admin-only: payment gateway (Tap) */}
      {isAdmin && <PaymentSettingsSection />}

      {/* Admin-only: Channex channel-manager integration */}
      {isAdmin && <ChannexSettingsSection />}

      {/* Admin-only: WhatsApp Business integration */}
      {isAdmin && <WhatsAppSettingsSection />}

      {/* Admin-only: per-case WhatsApp message templates */}
      {isAdmin && <WhatsAppCaseTemplatesSection />}

      {isAdmin && <TtlockSettingsSection />}
      {isAdmin && <TtlockLinkedLocksSection />}

      {/* Security / about */}
      <Section title={t('settings.security')} icon={Shield}>
        <LinkRow label={t('settings.privacyPolicy')} />
        <LinkRow label={t('settings.terms')} />
        <LinkRow label={t('settings.sessions')} />
      </Section>

      {/* Logout */}
      <button
        onClick={handleLogout}
        className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-red-200 text-red-600 font-medium hover:bg-red-50 transition-colors mt-2"
      >
        <LogOut size={18} /> {t('common.logout')}
      </button>

      <p className="text-center text-xs text-gray-400 mt-6">{t('settings.copyright')}</p>
    </div>
  );
}

type BankState = {
  bankName: string;
  bankAccountHolder: string;
  bankIban: string;
};

// Same shape the server enforces (PUT /api/account/bank): country code + 2
// check digits + 10–30 alphanumerics. Format-only, no checksum.
const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/;

/**
 * «الحساب البنكي» — the caller's own payout bank account, kept on file so it
 * is ready at settlement time («تسوية») and for any other payout. Shown to
 * every role except cleaning/maintenance workers (see canEditBank in
 * SettingsPageContent + the 'account/bank' entry in lib/api-permissions.ts).
 */
function BankAccountSection() {
  const [form, setForm] = useState<BankState>({
    bankName: '',
    bankAccountHolder: '',
    bankIban: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/account/bank');
        const json = await res.json();
        if (alive && res.ok && json?.ok) {
          setForm(json.data as BankState);
        } else if (alive) {
          setError('تعذّر تحميل الحساب البنكي');
        }
      } catch {
        if (alive) setError('تعذّر الاتصال بالخادم');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  function set(patch: Partial<BankState>) {
    setForm((f) => ({ ...f, ...patch }));
    setSaved(false);
  }

  async function save() {
    if (saving) return;
    const bankName = form.bankName.trim();
    const bankAccountHolder = form.bankAccountHolder.trim();
    const bankIban = form.bankIban.replace(/\s+/g, '').toUpperCase();
    const anyFilled = Boolean(bankName || bankAccountHolder || bankIban);
    if (anyFilled && (!bankName || !bankAccountHolder || !bankIban)) {
      setError('أكمل بيانات الحساب الثلاثة، أو اترك الحقول فارغة لإزالة الحساب');
      return;
    }
    if (anyFilled && !IBAN_RE.test(bankIban)) {
      setError('رقم الآيبان غير صالح');
      return;
    }
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const res = await fetch('/api/account/bank', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bankName, bankAccountHolder, bankIban }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setForm(json.data as BankState);
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
      } else {
        setError('تعذّر حفظ الحساب البنكي');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <h2 className={`${sectionTitleCls} text-gray-900 mb-1 flex items-center gap-2`}>
        <Landmark size={18} style={{ color: GOLD }} /> الحساب البنكي
      </h2>
      <p className={`${metaCls} mb-3`}>
        بيانات حسابك البنكي تُستخدم عند التسويات وصرف المستحقات وأي معاملة مالية أخرى.
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-2">
          <Loader2 size={16} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-50">
          <div>
            <label className={`${labelCls} text-gray-700 block mb-1`}>اسم البنك</label>
            <input
              type="text"
              value={form.bankName}
              onChange={(e) => set({ bankName: e.target.value })}
              disabled={saving}
              maxLength={120}
              className="lux-input w-full"
            />
          </div>
          <div>
            <label className={`${labelCls} text-gray-700 block mb-1`}>اسم صاحب الحساب</label>
            <input
              type="text"
              value={form.bankAccountHolder}
              onChange={(e) => set({ bankAccountHolder: e.target.value })}
              disabled={saving}
              maxLength={120}
              className="lux-input w-full"
            />
          </div>
          <div className="sm:col-span-2">
            <label className={`${labelCls} text-gray-700 block mb-1`}>رقم الآيبان (IBAN)</label>
            <input
              type="text"
              value={form.bankIban}
              onChange={(e) => set({ bankIban: e.target.value })}
              disabled={saving}
              dir="ltr"
              placeholder="SA00 0000 0000 0000 0000 0000"
              maxLength={40}
              className="lux-input w-full text-left"
            />
          </div>
          <div className="sm:col-span-2 flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl ${buttonCls} text-white disabled:opacity-60`}
              style={{ backgroundColor: GOLD }}
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              حفظ
            </button>
            {saved && <p className="text-xs text-emerald-600">تم حفظ الحساب البنكي.</p>}
            {error && <p className="text-xs text-red-600">{error}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

type SettingGroup =
  | 'otp'
  | 'channel_manager'
  | 'whatsapp'
  | 'locks'
  | 'finance'
  | 'email'
  | 'payments'
  | 'sms'
  | 'push'
  | 'misc';

type SettingDiagnostic = {
  key: string;
  group: SettingGroup;
  label: string;
  source: 'db' | 'env' | 'unset';
  set: boolean;
  secret: boolean;
  masked: string | null;
  envVar: string | null;
  envAlsoSet: boolean;
  decryptError: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
};

type MessageProviderStatus = {
  email: { provider: string; live: boolean };
  sms: { provider: string; live: boolean };
  whatsapp: { provider: string; live: boolean };
  live: boolean;
};

const CHANNEL_LABELS: Record<keyof Omit<MessageProviderStatus, 'live'>, string> = {
  email: 'البريد',
  sms: 'الرسائل النصية',
  whatsapp: 'واتساب',
};

const SETTING_GROUP_LABELS: Record<SettingGroup, string> = {
  otp: 'رمز الدخول (OTP)',
  channel_manager: 'مزامنة القنوات (Channex)',
  whatsapp: 'واتساب',
  locks: 'الأقفال الذكية (TTLock)',
  finance: 'المالية',
  email: 'البريد الإلكتروني',
  payments: 'المدفوعات',
  sms: 'الرسائل النصية (SMS)',
  push: 'الإشعارات (Push)',
  misc: 'متفرقات',
};

/**
 * Admin-only configuration diagnostics — one row per DB-backed setting,
 * showing whether its effective value currently comes from the database, an
 * env var, or is unset entirely. Deliberately the first admin section on
 * this page: it's the screen that would have caught an integration silently
 * resolving to "unset" (and a provider quietly falling back to a mock that
 * reports success) before a user ever hit the broken send path.
 */
function ConfigDiagnosticsSection() {
  const [settings, setSettings] = useState<SettingDiagnostic[] | null>(null);
  const [messages, setMessages] = useState<MessageProviderStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [resettingKey, setResettingKey] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/settings/diagnostics');
        const json = await res.json();
        if (alive && res.ok && json?.ok) {
          setSettings(json.data.settings as SettingDiagnostic[]);
          setMessages((json.data.messages as MessageProviderStatus) ?? null);
        } else if (alive) setError('تعذّر تحميل التشخيص');
      } catch {
        if (alive) setError('تعذّر الاتصال بالخادم');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function resetToEnv(key: string) {
    if (resettingKey) return;
    setResettingKey(key);
    try {
      const res = await fetch('/api/admin/settings/diagnostics', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys: [key] }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) setSettings(json.data.settings as SettingDiagnostic[]);
      else setError('تعذّر إعادة الضبط');
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setResettingKey(null);
    }
  }

  const groups: SettingGroup[] = settings
    ? (Array.from(new Set(settings.map((s) => s.group))) as SettingGroup[])
    : [];

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <h2 className={`${sectionTitleCls} text-gray-900 mb-1 flex items-center gap-2`}>
        <Activity size={18} style={{ color: GOLD }} /> تشخيص الإعدادات
        <span className={`me-1 ${badgeCls} px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200`}>
          للمدير فقط
        </span>
      </h2>
      <p className={`${metaCls} mb-3`}>
        مصدر كل إعداد حالياً: قاعدة البيانات، أو متغيرات البيئة، أو غير مضبوط. أي
        تكامل متوقف بصمت — كالبريد أو واتساب — يظهر هنا قبل أن يصل أثره إلى مستخدم
        حقيقي.
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-2">
          <Loader2 size={16} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : error ? (
        <p className="text-xs text-red-600">{error}</p>
      ) : (
        <div className="space-y-4">
          {/* Resolved provider per channel — the actual outcome of
              dispatchMessage(), not just where each key's value comes from.
              Per-key rows below can all read "env" as intended while the
              underlying env var is still missing on THIS deployment; this
              strip is what would have caught vioraops.vip running mock
              email for days while reporting success. */}
          {messages && (
            <div className="flex flex-wrap gap-2 pb-1">
              {(Object.keys(CHANNEL_LABELS) as Array<keyof typeof CHANNEL_LABELS>).map((ch) => {
                const st = messages[ch];
                return (
                  <span
                    key={ch}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${badgeCls} border ${
                      st.live
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-gray-50 text-gray-500 border-gray-200'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${st.live ? 'bg-emerald-500' : 'bg-gray-400'}`}
                    />
                    {CHANNEL_LABELS[ch]}: {st.provider}
                    {st.live ? ' (حيّ)' : ' (وهمي/غير مفعّل)'}
                  </span>
                );
              })}
            </div>
          )}
          {groups.map((group) => {
            const rows = (settings ?? []).filter((s) => s.group === group);
            return (
              <div key={group}>
                <h3 className="text-xs font-bold text-gray-500 mb-1.5">
                  {SETTING_GROUP_LABELS[group]}
                </h3>
                <div className="rounded-xl border border-gray-100 divide-y divide-gray-50 overflow-hidden">
                  {rows.map((row) => (
                    <div
                      key={row.key}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-gray-700">{row.label}</span>
                          {row.decryptError && (
                            <span
                              title="موجود في قاعدة البيانات لكن تعذّر فك تشفيره — مفتاح التشفير غير مطابق"
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full ${badgeCls} bg-red-50 text-red-700 border border-red-200`}
                            >
                              <AlertTriangle size={10} /> غير قابل للقراءة
                            </span>
                          )}
                          {!row.decryptError && row.envAlsoSet && (
                            <span
                              title="مضبوط في قاعدة البيانات وفي متغيرات البيئة معاً — قاعدة البيانات هي المعتمدة"
                              className={`px-1.5 py-0.5 rounded-full ${badgeCls} bg-amber-50 text-amber-700 border border-amber-200`}
                            >
                              يتخطّى env
                            </span>
                          )}
                        </div>
                        {row.envVar && (
                          <p className="text-xs text-gray-400 mt-0.5 font-mono truncate">
                            {row.envVar}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full ${badgeCls} ${
                            row.decryptError
                              ? 'bg-red-50 text-red-700 border border-red-200'
                              : row.source === 'db'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : row.source === 'env'
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                  : 'bg-gray-50 text-gray-500 border border-gray-200'
                          }`}
                        >
                          {row.source === 'db' ? 'قاعدة البيانات' : row.source === 'env' ? 'env' : 'غير مضبوط'}
                        </span>
                        {row.source === 'db' && (
                          <button
                            type="button"
                            onClick={() => resetToEnv(row.key)}
                            disabled={resettingKey === row.key}
                            title="إعادة الضبط لقيمة env (حذف الإعداد من قاعدة البيانات)"
                            className="p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                          >
                            {resettingKey === row.key ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <RefreshCw size={14} />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

type AdminFeeState = {
  rate: number;
  default: number;
  overridden: boolean;
};

/**
 * Admin-only control for the platform administrative fee rate (المصاريف
 * الإدارية) charged on every transaction. Persisted server-side (app_settings)
 * via /api/admin/settings/admin-fee — see lib/finance/admin-fee.ts.
 */
function AdminFeeSection() {
  const [state, setState] = useState<AdminFeeState | null>(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/settings/admin-fee');
        const json = await res.json();
        if (alive && res.ok && json?.ok) {
          setState(json.data as AdminFeeState);
          setInput(String(json.data.rate));
        } else if (alive) {
          setError('تعذّر تحميل الإعداد');
        }
      } catch {
        if (alive) setError('تعذّر الاتصال بالخادم');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function save() {
    if (saving) return;
    const rate = Number(input);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      setError('أدخل نسبة صحيحة بين 0 و100');
      return;
    }
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const res = await fetch('/api/admin/settings/admin-fee', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rate }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setState(json.data as AdminFeeState);
        setInput(String(json.data.rate));
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
      } else {
        setError('تعذّر حفظ الإعداد');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <h2 className={`${sectionTitleCls} text-gray-900 mb-1 flex items-center gap-2`}>
        <Percent size={18} style={{ color: GOLD }} /> المصاريف الإدارية
        <span className={`me-1 ${badgeCls} px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200`}>
          للمدير فقط
        </span>
      </h2>
      <p className={`${metaCls} mb-3`}>
        النسبة المئوية المُضافة فوق كل معاملة مالية (تُخصَم من تسوية المالك عند صرف المستحقات).
        تُطبَّق تلقائياً على كل حركة جديدة فور الحفظ.
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-2">
          <Loader2 size={16} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 py-2 border-t border-gray-50">
            <div className="relative flex-1 max-w-[140px]">
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={saving}
                className="lux-input w-full pe-7"
              />
              <span className="absolute end-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">%</span>
            </div>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl ${buttonCls} text-white disabled:opacity-60`}
              style={{ backgroundColor: GOLD }}
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              حفظ
            </button>
          </div>

          <div className="mt-2 text-xs">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${badgeCls} bg-amber-50 text-amber-700 border border-amber-200`}>
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              {state?.overridden
                ? `النسبة الحالية: ${state.rate}٪ (مخصّصة)`
                : `النسبة الحالية: ${state?.rate ?? state?.default}٪ (افتراضية)`}
            </span>
          </div>

          {saved && <p className="mt-2 text-xs text-emerald-600">تم حفظ النسبة بنجاح.</p>}
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        </>
      )}
    </div>
  );
}

type OtpModeState = {
  devMode: boolean;
  envDefault: boolean;
  overridden: boolean;
  lockedInProduction: boolean;
  devCode: string;
};

/**
 * Admin-only control that flips the login OTP "dev mode" at runtime.
 *  - ON  : login accepts the fixed dev code (e.g. 1234), no email is sent.
 *  - OFF : login sends a real one-time code by email.
 * Persisted server-side (app_settings) so it survives redeploys and applies
 * to everyone immediately.
 */
function OtpDevModeSection() {
  const [state, setState] = useState<OtpModeState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/settings/otp-mode');
        const json = await res.json();
        if (alive && res.ok && json?.ok) setState(json.data as OtpModeState);
        else if (alive) setError('تعذّر تحميل الإعداد');
      } catch {
        if (alive) setError('تعذّر الاتصال بالخادم');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function toggle(enabled: boolean) {
    if (saving || state?.lockedInProduction) return;
    setSaving(true);
    setError('');
    // Optimistic update.
    setState((prev) => (prev ? { ...prev, devMode: enabled, overridden: true } : prev));
    try {
      const res = await fetch('/api/admin/settings/otp-mode', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setState(json.data as OtpModeState);
      } else {
        setError(
          json?.error === 'locked_in_production'
            ? 'موقوف نهائياً على النسخة الحية — لا يمكن تفعيل وضع التطوير في الإنتاج'
            : 'تعذّر حفظ الإعداد',
        );
        // Revert on failure.
        setState((prev) => (prev ? { ...prev, devMode: !enabled, lockedInProduction: json?.error === 'locked_in_production' ? true : prev.lockedInProduction } : prev));
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
      setState((prev) => (prev ? { ...prev, devMode: !enabled } : prev));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <h2 className={`${sectionTitleCls} text-gray-900 mb-1 flex items-center gap-2`}>
        <KeyRound size={18} style={{ color: GOLD }} /> وضع تطوير تسجيل الدخول
        <span className={`me-1 ${badgeCls} px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200`}>
          للمدير فقط
        </span>
      </h2>
      <p className={`${metaCls} mb-3`}>
        عند التفعيل، يقبل تسجيل الدخول الرمز الثابت{' '}
        <span className="font-mono font-bold text-gray-700">
          {state?.devCode ?? '1234'}
        </span>{' '}
        بدون إرسال بريد — مفيد للتجربة. عند الإيقاف، يُرسَل رمز حقيقي عبر البريد
        الإلكتروني في كل مرة.
      </p>

      {!loading && state?.lockedInProduction && (
        <p className="mb-3 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          موقوف نهائياً على النسخة الحية (Production) — لا يمكن تفعيل وضع
          التطوير على تسجيل الدخول الفعلي مهما كانت إعدادات قاعدة البيانات أو
          البيئة.
        </p>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-2">
          <Loader2 size={16} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between py-2.5 border-t border-gray-50">
            <span className={`${labelCls} text-gray-700 flex items-center gap-2`}>
              تفعيل وضع التطوير
              {saving && <Loader2 size={14} className="animate-spin text-gray-400" />}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={!!state?.devMode}
              disabled={saving || state?.lockedInProduction}
              onClick={() => toggle(!state?.devMode)}
              className="relative w-11 h-6 rounded-full transition-colors disabled:opacity-60"
              style={{ backgroundColor: state?.devMode ? GOLD : '#D1D5DB' }}
            >
              <span
                className="absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all"
                style={{ right: state?.devMode ? '2px' : '22px' }}
              />
            </button>
          </div>

          <div className="mt-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${badgeCls} ${
                state?.devMode
                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  state?.devMode ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
              />
              {state?.devMode
                ? `الوضع الحالي: تطوير (الرمز ${state?.devCode ?? '1234'})`
                : 'الوضع الحالي: إنتاج (بريد حقيقي)'}
            </span>
          </div>

          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        </>
      )}
    </div>
  );
}

type EmailProviderKind = 'resend' | 'smtp';

type EmailState = {
  provider: EmailProviderKind | null;
  from: string | null;
  resendApiKeyMask: string | null;
  resendApiKeySet: boolean;
  smtp: {
    host: string | null;
    port: number;
    user: string | null;
    passwordSet: boolean;
    secure: boolean;
  };
  complete: boolean;
  active: boolean;
  source: 'db' | 'env' | 'none';
};

/**
 * Admin-only outbound email settings (Resend or SMTP). Without a real
 * provider configured here, OTP/notification emails silently fail in
 * production (see UnconfiguredEmailProvider) — this is where an admin fixes
 * that from the dashboard, no redeploy or server access needed.
 */
function EmailSettingsSection() {
  const [state, setState] = useState<EmailState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Editable form fields.
  const [provider, setProvider] = useState<EmailProviderKind>('resend');
  const [from, setFrom] = useState('');
  const [resendApiKey, setResendApiKey] = useState('');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [smtpSecure, setSmtpSecure] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/settings/email');
        const json = await res.json();
        if (alive && res.ok && json?.ok) {
          const data = json.data as EmailState;
          setState(data);
          setProvider(data.provider ?? 'resend');
          setFrom(data.from ?? '');
          setSmtpHost(data.smtp.host ?? '');
          setSmtpPort(String(data.smtp.port || 587));
          setSmtpUser(data.smtp.user ?? '');
          setSmtpSecure(data.smtp.secure);
        } else if (alive) {
          setError('تعذّر تحميل إعدادات البريد');
        }
      } catch {
        if (alive) setError('تعذّر الاتصال بالخادم');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function save() {
    if (saving) return;
    setSaving(true);
    setError('');
    setTestResult(null);
    try {
      const port = Number(smtpPort);
      const res = await fetch('/api/admin/settings/email', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          from: from.trim() || undefined,
          resendApiKey: resendApiKey.trim() || undefined,
          smtpHost: smtpHost.trim() || undefined,
          smtpPort: Number.isFinite(port) && port > 0 ? port : undefined,
          smtpUser: smtpUser.trim() || undefined,
          smtpPassword: smtpPassword.trim() || undefined,
          smtpSecure,
        }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        const data = json.data as EmailState;
        setState(data);
        setResendApiKey(''); // clear secret inputs after a successful save
        setSmtpPassword('');
      } else {
        setError('تعذّر حفظ الإعدادات');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setSaving(false);
    }
  }

  async function runTest() {
    if (testing) return;
    setTesting(true);
    setError('');
    setTestResult(null);
    try {
      const res = await fetch('/api/admin/settings/email', { method: 'POST' });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setTestResult({ ok: true, message: `تم إرسال رسالة اختبار إلى ${json.data.to}` });
      } else {
        setTestResult({ ok: false, message: json?.error || 'تعذّر إرسال رسالة الاختبار' });
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <h2 className={`${sectionTitleCls} text-gray-900 mb-1 flex items-center gap-2`}>
        <Mail size={18} style={{ color: GOLD }} /> إعدادات البريد الصادر
        <span className={`me-1 ${badgeCls} px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200`}>
          للمدير فقط
        </span>
      </h2>
      <p className={`${metaCls} mb-3`}>
        بدون إعداد حقيقي هنا، رسائل رمز التحقق والإشعارات تفشل في الإنتاج بصمت.
        اختر مزوّد البريد (Resend أو SMTP) وأدخل بياناته ثم احفظ.
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-2">
          <Loader2 size={16} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : (
        <>
          <div className="mb-3 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${badgeCls} ${
                state?.active
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-red-50 text-red-700 border border-red-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  state?.active ? 'bg-emerald-500' : 'bg-red-500'
                }`}
              />
              {state?.active ? `مفعّل (${state.provider})` : 'غير مُهيّأ — البريد لا يُرسَل'}
            </span>
          </div>

          <div className="flex gap-2 mb-3">
            {(['resend', 'smtp'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setProvider(p)}
                className={`px-3 py-1.5 rounded-full border ${badgeCls} ${
                  provider === p
                    ? 'bg-[#C49A6C]/10 border-[#C49A6C] text-[#8a6a45]'
                    : 'border-gray-200 text-gray-500'
                }`}
              >
                {p === 'resend' ? 'Resend' : 'SMTP'}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            <div>
              <label className={`block ${labelCls} text-gray-500 mb-1`}>عنوان المرسل (From)</label>
              <input
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                dir="ltr"
                placeholder="VIORA <no-reply@viora.sa>"
                className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
              />
            </div>

            {provider === 'resend' ? (
              <div>
                <label className={`block ${labelCls} text-gray-500 mb-1`}>
                  مفتاح Resend API {state?.resendApiKeySet && (
                    <span className="text-emerald-600 font-mono">(محفوظ: {state.resendApiKeyMask})</span>
                  )}
                </label>
                <input
                  value={resendApiKey}
                  onChange={(e) => setResendApiKey(e.target.value)}
                  dir="ltr"
                  type="password"
                  placeholder={state?.resendApiKeySet ? '••••••••  (اترك فارغاً للإبقاء على المفتاح الحالي)' : 're_xxxxxxxx'}
                  className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
                />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={`block ${labelCls} text-gray-500 mb-1`}>خادم SMTP</label>
                    <input
                      value={smtpHost}
                      onChange={(e) => setSmtpHost(e.target.value)}
                      dir="ltr"
                      placeholder="smtp.example.com"
                      className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
                    />
                  </div>
                  <div>
                    <label className={`block ${labelCls} text-gray-500 mb-1`}>المنفذ (Port)</label>
                    <input
                      value={smtpPort}
                      onChange={(e) => setSmtpPort(e.target.value)}
                      dir="ltr"
                      inputMode="numeric"
                      className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
                    />
                  </div>
                </div>
                <div>
                  <label className={`block ${labelCls} text-gray-500 mb-1`}>مستخدم SMTP</label>
                  <input
                    value={smtpUser}
                    onChange={(e) => setSmtpUser(e.target.value)}
                    dir="ltr"
                    placeholder="user@example.com"
                    className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
                  />
                </div>
                <div>
                  <label className={`block ${labelCls} text-gray-500 mb-1`}>
                    كلمة مرور SMTP {state?.smtp.passwordSet && (
                      <span className="text-emerald-600">(محفوظة)</span>
                    )}
                  </label>
                  <input
                    value={smtpPassword}
                    onChange={(e) => setSmtpPassword(e.target.value)}
                    dir="ltr"
                    type="password"
                    placeholder={state?.smtp.passwordSet ? '••••••••  (اترك فارغاً للإبقاء عليها)' : ''}
                    className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
                  />
                </div>
                <label className="flex items-center gap-2 text-sm font-medium text-gray-600">
                  <input
                    type="checkbox"
                    checked={smtpSecure}
                    onChange={(e) => setSmtpSecure(e.target.checked)}
                  />
                  اتصال آمن (TLS الضمني — يُفعّل تلقائياً على المنفذ 465)
                </label>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 mt-4">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="text-xs px-4 py-2 rounded-lg font-medium text-white disabled:opacity-60 flex items-center gap-1.5"
              style={{ backgroundColor: GOLD }}
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              حفظ
            </button>
            <button
              type="button"
              onClick={runTest}
              disabled={testing || !state?.active}
              className="text-xs px-4 py-2 rounded-lg font-medium border border-gray-200 text-gray-700 disabled:opacity-50 flex items-center gap-1.5"
            >
              {testing ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              أرسل رسالة اختبار
            </button>
          </div>

          {testResult && (
            <p className={`mt-2 text-xs ${testResult.ok ? 'text-emerald-600' : 'text-red-600'}`}>
              {testResult.message}
            </p>
          )}
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        </>
      )}
    </div>
  );
}

type PaymentsState = {
  enabled: boolean;
  provider: 'tap' | null;
  tap: {
    secretKeyMask: string | null;
    secretKeySet: boolean;
    mode: 'charge' | 'invoice';
    apiBase: string;
    merchantId: string | null;
  };
  complete: boolean;
  active: boolean;
  liveKey: boolean;
  source: 'db' | 'env' | 'none';
};

/**
 * Admin-only payment gateway (Tap) settings. Before this existed, Tap was
 * env-only AND memoised for the whole process lifetime — meaning live
 * money-moving credentials had zero admin visibility and couldn't be rotated
 * without a redeploy. The connectivity test is a READ-ONLY probe; it verifies
 * the key authenticates without ever creating a charge.
 */
function PaymentSettingsSection() {
  const [state, setState] = useState<PaymentsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Editable form fields.
  const [secretKey, setSecretKey] = useState('');
  const [mode, setMode] = useState<'charge' | 'invoice'>('charge');
  const [apiBase, setApiBase] = useState('');
  const [merchantId, setMerchantId] = useState('');

  function applyState(data: PaymentsState) {
    setState(data);
    setMode(data.tap.mode);
    setApiBase(data.tap.apiBase ?? '');
    setMerchantId(data.tap.merchantId ?? '');
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/settings/payments');
        const json = await res.json();
        if (alive && res.ok && json?.ok) applyState(json.data as PaymentsState);
        else if (alive) setError('تعذّر تحميل إعدادات الدفع');
      } catch {
        if (alive) setError('تعذّر الاتصال بالخادم');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function save(nextEnabled?: boolean) {
    if (saving) return;
    setSaving(true);
    setError('');
    setTestResult(null);
    try {
      const res = await fetch('/api/admin/settings/payments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'tap',
          enabled: nextEnabled ?? state?.enabled,
          // Empty secret means "leave the stored key alone" — never wipe it.
          tapSecretKey: secretKey.trim() ? secretKey.trim() : undefined,
          tapMode: mode,
          tapApiBase: apiBase.trim() || undefined,
          tapMerchantId: merchantId.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        applyState(json.data as PaymentsState);
        setSecretKey(''); // clear the input after a successful save
      } else {
        setError(json?.error || 'تعذّر حفظ الإعدادات');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setSaving(false);
    }
  }

  async function runTest() {
    if (testing) return;
    setTesting(true);
    setError('');
    setTestResult(null);
    try {
      const res = await fetch('/api/admin/settings/payments', { method: 'POST' });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setTestResult({ ok: true, message: 'الاتصال بـ Tap ناجح والمفتاح صالح ✅' });
      } else {
        const msg =
          json?.error === 'invalid_credentials'
            ? 'المفتاح مرفوض من Tap — تأكد من صحته'
            : json?.error === 'not_configured'
              ? 'أدخل مفتاح Tap واحفظ أولاً'
              : json?.error === 'connection_failed'
                ? 'تعذّر الوصول إلى Tap من هذا الخادم'
                : json?.error || 'فشل الاختبار';
        setTestResult({ ok: false, message: msg });
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <h2 className={`${sectionTitleCls} text-gray-900 mb-1 flex items-center gap-2`}>
        <CreditCard size={18} style={{ color: GOLD }} /> بوابة الدفع (Tap)
        <span className={`me-1 ${badgeCls} px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200`}>
          للمدير فقط
        </span>
      </h2>
      <p className={`${metaCls} mb-3`}>
        بدون إعداد حقيقي هنا، روابط الدفع لا تعمل في الإنتاج. أدخل مفتاح Tap
        السري ثم احفظ — يُخزَّن مشفّراً ولا يظهر مرة أخرى.
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-2">
          <Loader2 size={16} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : (
        <>
          {state?.liveKey && (
            <p className="mb-3 text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              مفتاح حقيقي (sk_live) — أي عملية دفع هنا تخصم مبلغاً فعلياً.
            </p>
          )}

          <div className="mb-3 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${badgeCls} ${
                state?.active
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-red-50 text-red-700 border border-red-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  state?.active ? 'bg-emerald-500' : 'bg-red-500'
                }`}
              />
              {state?.active
                ? `مفعّل (Tap — ${state.liveKey ? 'حقيقي' : 'تجريبي'})`
                : 'غير مُهيّأ — روابط الدفع لا تعمل'}
            </span>
          </div>

          <div className="space-y-3">
            <div>
              <label className={`block ${labelCls} text-gray-500 mb-1`}>
                مفتاح Tap السري{' '}
                {state?.tap.secretKeySet && (
                  <span className="text-emerald-600 font-mono">
                    (محفوظ: {state.tap.secretKeyMask})
                  </span>
                )}
              </label>
              <input
                value={secretKey}
                onChange={(e) => setSecretKey(e.target.value)}
                dir="ltr"
                type="password"
                placeholder={
                  state?.tap.secretKeySet
                    ? '••••••••  (اترك فارغاً للإبقاء على المفتاح الحالي)'
                    : 'sk_test_xxxx أو sk_live_xxxx'
                }
                className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
              />
            </div>

            <div>
              <label className={`block ${labelCls} text-gray-500 mb-1`}>نوع الرابط</label>
              <div className="flex gap-2">
                {(['charge', 'invoice'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`px-3 py-1.5 rounded-full border ${badgeCls} ${
                      mode === m
                        ? 'bg-[#C49A6C]/10 border-[#C49A6C] text-[#8a6a45]'
                        : 'border-gray-200 text-gray-500'
                    }`}
                  >
                    {m === 'charge' ? 'Charge (افتراضي)' : 'Invoice'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={`block ${labelCls} text-gray-500 mb-1`}>رابط واجهة Tap</label>
                <input
                  value={apiBase}
                  onChange={(e) => setApiBase(e.target.value)}
                  dir="ltr"
                  placeholder="https://api.tap.company/v2"
                  className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
                />
              </div>
              <div>
                <label className={`block ${labelCls} text-gray-500 mb-1`}>معرّف التاجر (اختياري)</label>
                <input
                  value={merchantId}
                  onChange={(e) => setMerchantId(e.target.value)}
                  dir="ltr"
                  placeholder="merchant_id"
                  className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between py-2.5 mt-3 border-t border-gray-50">
            <span className={`${labelCls} text-gray-700`}>تفعيل بوابة الدفع الحقيقية</span>
            <button
              type="button"
              role="switch"
              aria-checked={!!state?.enabled}
              disabled={saving}
              onClick={() => save(!state?.enabled)}
              className="relative w-11 h-6 rounded-full transition-colors disabled:opacity-60"
              style={{ backgroundColor: state?.enabled ? GOLD : '#D1D5DB' }}
            >
              <span
                className="absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all"
                style={{ right: state?.enabled ? '2px' : '22px' }}
              />
            </button>
          </div>

          <div className="flex gap-2 mt-3">
            <button
              type="button"
              onClick={() => save()}
              disabled={saving}
              className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg text-white disabled:opacity-60"
              style={{ backgroundColor: GOLD }}
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              حفظ
            </button>
            <button
              type="button"
              onClick={runTest}
              disabled={testing || !state?.complete}
              className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-gray-200 text-gray-600 disabled:opacity-50"
            >
              {testing ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />}
              اختبار الاتصال
            </button>
          </div>

          {testResult && (
            <p className={`mt-2 text-xs ${testResult.ok ? 'text-emerald-600' : 'text-red-600'}`}>
              {testResult.message}
            </p>
          )}
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        </>
      )}
    </div>
  );
}

type ChannexState = {
  enabled: boolean;
  baseUrl: string | null;
  apiKeyMask: string | null;
  apiKeySet: boolean;
  propertyId: string | null;
  complete: boolean;
  active: boolean;
  source: 'db' | 'env' | 'none';
};

type ChannexTestResult =
  | { success: true; channelCount: number }
  | { success: false; message: string };

/**
 * Admin-only Channex (channel manager) integration settings.
 * Lets an admin enter the Channex API URL + key + property id, toggle the live
 * integration on/off, save (stored server-side in app_settings), and run a
 * live connectivity test — all without a redeploy.
 */
function ChannexSettingsSection() {
  const [state, setState] = useState<ChannexState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [testResult, setTestResult] = useState<ChannexTestResult | null>(null);

  // Editable form fields.
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [propertyId, setPropertyId] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/settings/channex');
        const json = await res.json();
        if (alive && res.ok && json?.ok) {
          const data = json.data as ChannexState;
          setState(data);
          setBaseUrl(data.baseUrl ?? '');
          setPropertyId(data.propertyId ?? '');
        } else if (alive) {
          setError('تعذّر تحميل إعدادات Channex');
        }
      } catch {
        if (alive) setError('تعذّر الاتصال بالخادم');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function save(nextEnabled?: boolean) {
    if (saving) return;
    setSaving(true);
    setError('');
    setTestResult(null);
    try {
      const res = await fetch('/api/admin/settings/channex', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: typeof nextEnabled === 'boolean' ? nextEnabled : state?.enabled,
          baseUrl: baseUrl.trim() || undefined,
          apiKey: apiKey.trim() || undefined,
          propertyId: propertyId.trim(),
        }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        const data = json.data as ChannexState;
        setState(data);
        setBaseUrl(data.baseUrl ?? '');
        setPropertyId(data.propertyId ?? '');
        setApiKey(''); // clear the secret input after a successful save
      } else if (json?.error === 'invalid_base_url') {
        setError('رابط API غير صالح');
      } else {
        setError('تعذّر حفظ الإعدادات');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setSaving(false);
    }
  }

  async function runTest() {
    if (testing) return;
    setTesting(true);
    setError('');
    setTestResult(null);
    try {
      const res = await fetch('/api/admin/settings/channex', { method: 'POST' });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setTestResult(json.data as ChannexTestResult);
      } else if (json?.error === 'not_configured') {
        setError('أكمل إدخال رابط API ومفتاح API أولاً');
      } else {
        setError('تعذّر إجراء الاختبار');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <h2 className={`${sectionTitleCls} text-gray-900 mb-1 flex items-center gap-2`}>
        <Share2 size={18} style={{ color: GOLD }} /> ربط مدير القنوات (Channex)
        <span className={`me-1 ${badgeCls} px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200`}>
          للمدير فقط
        </span>
      </h2>
      <p className={`${metaCls} mb-3`}>
        اربط حساب Channex.io لتوزيع الوحدات تلقائياً على Booking.com و Airbnb و Expedia و
        Agoda وغيرها. أدخل رابط API ومفتاح API ومعرّف العقار في Channex ثم فعّل التكامل.
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-2">
          <Loader2 size={16} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : (
        <>
          {/* Status pill */}
          <div className="mb-3 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${badgeCls} ${
                state?.active
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-gray-100 text-gray-600 border border-gray-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  state?.active ? 'bg-emerald-500' : 'bg-gray-400'
                }`}
              />
              {state?.active
                ? 'التكامل مفعّل ومتصل'
                : state?.enabled
                  ? 'مُفعّل لكن الإعدادات غير مكتملة'
                  : 'الوضع الحالي: تجريبي (Mock)'}
            </span>
          </div>

          {/* Config fields */}
          <div className="space-y-3">
            <div>
              <label className={`block ${labelCls} text-gray-500 mb-1`}>رابط API</label>
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                dir="ltr"
                placeholder="https://staging.channex.io/api/v1"
                className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
              />
            </div>
            <div>
              <label className={`block ${labelCls} text-gray-500 mb-1`}>
                مفتاح API {state?.apiKeySet && (
                  <span className="text-emerald-600 font-mono">(محفوظ: {state.apiKeyMask})</span>
                )}
              </label>
              <input
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                dir="ltr"
                type="password"
                placeholder={state?.apiKeySet ? '••••••••  (اترك فارغاً للإبقاء على المفتاح الحالي)' : 'user-api-key'}
                className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
              />
            </div>
            <div>
              <label className={`block ${labelCls} text-gray-500 mb-1`}>معرّف العقار في Channex (اختياري)</label>
              <input
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                dir="ltr"
                placeholder="property-uuid"
                className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
              />
            </div>
          </div>

          {/* Enable toggle */}
          <div className="flex items-center justify-between py-3 mt-1 border-t border-gray-50">
            <span className={`${labelCls} text-gray-700 flex items-center gap-2`}>
              تفعيل التكامل المباشر
              {saving && <Loader2 size={14} className="animate-spin text-gray-400" />}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={!!state?.enabled}
              disabled={saving}
              onClick={() => save(!state?.enabled)}
              className="relative w-11 h-6 rounded-full transition-colors disabled:opacity-60"
              style={{ backgroundColor: state?.enabled ? GOLD : '#D1D5DB' }}
            >
              <span
                className="absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all"
                style={{ right: state?.enabled ? '2px' : '22px' }}
              />
            </button>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap gap-2 mt-2">
            <button
              type="button"
              onClick={() => save()}
              disabled={saving}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl ${buttonCls} text-white disabled:opacity-60`}
              style={{ backgroundColor: GOLD }}
            >
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              حفظ الإعدادات
            </button>
            <button
              type="button"
              onClick={runTest}
              disabled={testing || !state?.complete}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl ${buttonCls} border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50`}
              title={!state?.complete ? 'أدخل رابط API ومفتاح API أولاً' : undefined}
            >
              {testing ? <Loader2 size={15} className="animate-spin" /> : <Plug size={15} />}
              اختبار الاتصال
            </button>
          </div>

          {/* Test result */}
          {testResult && (
            <div
              className={`mt-3 flex items-start gap-2 text-xs px-3 py-2 rounded-lg ${
                testResult.success
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-red-50 text-red-600 border border-red-200'
              }`}
            >
              {testResult.success ? (
                <>
                  <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                  <span>تم الاتصال بنجاح — عدد القنوات المتاحة: {testResult.channelCount}</span>
                </>
              ) : (
                <>
                  <XCircle size={15} className="shrink-0 mt-0.5" />
                  <span dir="ltr" className="break-all">فشل الاتصال: {testResult.message}</span>
                </>
              )}
            </div>
          )}

          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        </>
      )}
    </div>
  );
}

type WhatsAppProviderKind = 'meta_cloud' | 'twilio' | 'dialog360' | 'waslatech';

type WhatsAppState = {
  enabled: boolean;
  provider: WhatsAppProviderKind | null;
  complete: boolean;
  active: boolean;
  source: 'db' | 'env' | 'none';
  meta: { phoneNumberId: string | null; accessTokenMask: string | null; accessTokenSet: boolean };
  twilio: {
    accountSid: string | null;
    authTokenMask: string | null;
    authTokenSet: boolean;
    fromNumber: string | null;
  };
  dialog360: { apiKeyMask: string | null; apiKeySet: boolean };
  waslatech: { deviceId: string | null; deviceTokenMask: string | null; deviceTokenSet: boolean };
};

const WA_PROVIDER_LABEL: Record<WhatsAppProviderKind, string> = {
  meta_cloud: 'Meta WhatsApp Cloud API',
  twilio: 'Twilio',
  dialog360: '360dialog',
  waslatech: 'WaslaTech (جهاز مقترن عبر QR)',
};

/**
 * Admin-only WhatsApp Business integration settings.
 * The admin selects one of three providers (Meta Cloud / Twilio / 360dialog),
 * enters its credentials, enables the integration, and can send a live test
 * message. All values persist server-side in app_settings (no redeploy).
 */
function WhatsAppSettingsSection() {
  const [state, setState] = useState<WhatsAppState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [testMsg, setTestMsg] = useState('');
  const [provider, setProvider] = useState<WhatsAppProviderKind>('meta_cloud');
  const [testTo, setTestTo] = useState('');

  // Editable non-secret fields.
  const [metaPhoneId, setMetaPhoneId] = useState('');
  const [metaToken, setMetaToken] = useState('');
  const [twilioSid, setTwilioSid] = useState('');
  const [twilioToken, setTwilioToken] = useState('');
  const [twilioFrom, setTwilioFrom] = useState('');
  const [dialogKey, setDialogKey] = useState('');
  const [waslatechDeviceId, setWaslatechDeviceId] = useState('');
  const [waslatechDeviceToken, setWaslatechDeviceToken] = useState('');

  function hydrate(data: WhatsAppState) {
    setState(data);
    setProvider(data.provider ?? 'meta_cloud');
    setMetaPhoneId(data.meta.phoneNumberId ?? '');
    setTwilioSid(data.twilio.accountSid ?? '');
    setTwilioFrom(data.twilio.fromNumber ?? '');
    setWaslatechDeviceId(data.waslatech.deviceId ?? '');
    // secrets are never sent back — leave blank
    setMetaToken('');
    setTwilioToken('');
    setDialogKey('');
    setWaslatechDeviceToken('');
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/settings/whatsapp');
        const json = await res.json();
        if (alive && res.ok && json?.ok) hydrate(json.data as WhatsAppState);
        else if (alive) setError('تعذّر تحميل إعدادات واتساب');
      } catch {
        if (alive) setError('تعذّر الاتصال بالخادم');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function save(nextEnabled?: boolean) {
    if (saving) return;
    setSaving(true);
    setError('');
    setTestMsg('');
    try {
      const res = await fetch('/api/admin/settings/whatsapp', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: typeof nextEnabled === 'boolean' ? nextEnabled : state?.enabled,
          provider,
          metaPhoneNumberId: metaPhoneId.trim() || undefined,
          metaAccessToken: metaToken.trim() || undefined,
          twilioAccountSid: twilioSid.trim() || undefined,
          twilioAuthToken: twilioToken.trim() || undefined,
          twilioFromNumber: twilioFrom.trim() || undefined,
          dialog360ApiKey: dialogKey.trim() || undefined,
          waslatechDeviceId: waslatechDeviceId.trim() || undefined,
          waslatechDeviceToken: waslatechDeviceToken.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) hydrate(json.data as WhatsAppState);
      else setError('تعذّر حفظ الإعدادات');
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setSaving(false);
    }
  }

  async function runTest() {
    if (testing) return;
    if (!testTo.trim()) {
      setError('أدخل رقم المستلم لإرسال رسالة الاختبار');
      return;
    }
    setTesting(true);
    setError('');
    setTestMsg('');
    try {
      const res = await fetch('/api/admin/settings/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: testTo.trim() }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        if (json.data.success) setTestMsg('تم إرسال رسالة الاختبار بنجاح ✅');
        else setError(`فشل الإرسال: ${json.data.error ?? 'خطأ غير معروف'}`);
      } else if (json?.error === 'not_configured') {
        setError('فعّل التكامل وأكمل بيانات المزوّد أولاً');
      } else {
        setError('تعذّر إجراء الاختبار');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setTesting(false);
    }
  }

  const inputCls =
    'w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40';

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <h2 className={`${sectionTitleCls} text-gray-900 mb-1 flex items-center gap-2`}>
        <MessageCircle size={18} style={{ color: GOLD }} /> ربط واتساب للأعمال (WhatsApp)
        <span className={`me-1 ${badgeCls} px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200`}>
          للمدير فقط
        </span>
      </h2>
      <p className={`${metaCls} mb-3`}>
        اربط واتساب لإرسال إشعارات الحجوزات والرموز للنزلاء. اختر المزوّد وأدخل بياناته ثم فعّل
        التكامل. المزوّدون المدعومون: Meta Cloud API و Twilio و 360dialog، أو WaslaTech (جهاز
        عادي مقترن عبر QR — لا يحتاج حساب Meta Business).
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-2">
          <Loader2 size={16} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : (
        <>
          {/* Status pill */}
          <div className="mb-3 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${badgeCls} ${
                state?.active
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-gray-100 text-gray-600 border border-gray-200'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${state?.active ? 'bg-emerald-500' : 'bg-gray-400'}`} />
              {state?.active
                ? `مفعّل عبر ${state.provider ? WA_PROVIDER_LABEL[state.provider] : ''}`
                : state?.enabled
                  ? 'مُفعّل لكن البيانات غير مكتملة'
                  : 'الوضع الحالي: تجريبي (Mock)'}
            </span>
          </div>

          {/* Provider picker */}
          <div className="mb-3">
            <label className={`block ${labelCls} text-gray-500 mb-1`}>المزوّد</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as WhatsAppProviderKind)}
              className={inputCls}
            >
              <option value="meta_cloud">{WA_PROVIDER_LABEL.meta_cloud}</option>
              <option value="twilio">{WA_PROVIDER_LABEL.twilio}</option>
              <option value="dialog360">{WA_PROVIDER_LABEL.dialog360}</option>
              <option value="waslatech">{WA_PROVIDER_LABEL.waslatech}</option>
            </select>
          </div>

          {/* Provider-specific fields */}
          {provider === 'meta_cloud' && (
            <div className="space-y-3">
              <div>
                <label className={`block ${labelCls} text-gray-500 mb-1`}>معرّف رقم الهاتف (Phone Number ID)</label>
                <input value={metaPhoneId} onChange={(e) => setMetaPhoneId(e.target.value)} dir="ltr" placeholder="1234567890" className={inputCls} />
              </div>
              <div>
                <label className={`block ${labelCls} text-gray-500 mb-1`}>
                  Access Token {state?.meta.accessTokenSet && (
                    <span className="text-emerald-600 font-mono">(محفوظ: {state.meta.accessTokenMask})</span>
                  )}
                </label>
                <input value={metaToken} onChange={(e) => setMetaToken(e.target.value)} dir="ltr" type="password" placeholder={state?.meta.accessTokenSet ? '•••• (اترك فارغاً للإبقاء)' : 'EAAG…'} className={inputCls} />
              </div>
            </div>
          )}

          {provider === 'twilio' && (
            <div className="space-y-3">
              <div>
                <label className={`block ${labelCls} text-gray-500 mb-1`}>معرّف الحساب (Account SID)</label>
                <input value={twilioSid} onChange={(e) => setTwilioSid(e.target.value)} dir="ltr" placeholder="ACxxxxxxxx" className={inputCls} />
              </div>
              <div>
                <label className={`block ${labelCls} text-gray-500 mb-1`}>
                  Auth Token {state?.twilio.authTokenSet && (
                    <span className="text-emerald-600 font-mono">(محفوظ: {state.twilio.authTokenMask})</span>
                  )}
                </label>
                <input value={twilioToken} onChange={(e) => setTwilioToken(e.target.value)} dir="ltr" type="password" placeholder={state?.twilio.authTokenSet ? '•••• (اترك فارغاً للإبقاء)' : 'auth token'} className={inputCls} />
              </div>
              <div>
                <label className={`block ${labelCls} text-gray-500 mb-1`}>رقم المُرسِل (From)</label>
                <input value={twilioFrom} onChange={(e) => setTwilioFrom(e.target.value)} dir="ltr" placeholder="whatsapp:+14155238886" className={inputCls} />
              </div>
            </div>
          )}

          {provider === 'dialog360' && (
            <div className="space-y-3">
              <div>
                <label className={`block ${labelCls} text-gray-500 mb-1`}>
                  API Key {state?.dialog360.apiKeySet && (
                    <span className="text-emerald-600 font-mono">(محفوظ: {state.dialog360.apiKeyMask})</span>
                  )}
                </label>
                <input value={dialogKey} onChange={(e) => setDialogKey(e.target.value)} dir="ltr" type="password" placeholder={state?.dialog360.apiKeySet ? '•••• (اترك فارغاً للإبقاء)' : 'D360 API key'} className={inputCls} />
              </div>
            </div>
          )}

          {provider === 'waslatech' && (
            <div className="space-y-3">
              <div>
                <label className={`block ${labelCls} text-gray-500 mb-1`}>معرّف الجهاز (Device ID)</label>
                <input value={waslatechDeviceId} onChange={(e) => setWaslatechDeviceId(e.target.value)} dir="ltr" placeholder="device id من حساب WaslaTech" className={inputCls} />
              </div>
              <div>
                <label className={`block ${labelCls} text-gray-500 mb-1`}>
                  Device Token {state?.waslatech.deviceTokenSet && (
                    <span className="text-emerald-600 font-mono">(محفوظ: {state.waslatech.deviceTokenMask})</span>
                  )}
                </label>
                <input value={waslatechDeviceToken} onChange={(e) => setWaslatechDeviceToken(e.target.value)} dir="ltr" type="password" placeholder={state?.waslatech.deviceTokenSet ? '•••• (اترك فارغاً للإبقاء)' : 'device token'} className={inputCls} />
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                يظهر Device ID وDevice Token في لوحة تحكم WaslaTech بعد إنشاء جهاز جديد.
              </p>
            </div>
          )}

          {/* Enable toggle */}
          <div className="flex items-center justify-between py-3 mt-1 border-t border-gray-50">
            <span className={`${labelCls} text-gray-700 flex items-center gap-2`}>
              تفعيل التكامل المباشر
              {saving && <Loader2 size={14} className="animate-spin text-gray-400" />}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={!!state?.enabled}
              disabled={saving}
              onClick={() => save(!state?.enabled)}
              className="relative w-11 h-6 rounded-full transition-colors disabled:opacity-60"
              style={{ backgroundColor: state?.enabled ? GOLD : '#D1D5DB' }}
            >
              <span
                className="absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all"
                style={{ right: state?.enabled ? '2px' : '22px' }}
              />
            </button>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap gap-2 mt-2">
            <button
              type="button"
              onClick={() => save()}
              disabled={saving}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl ${buttonCls} text-white disabled:opacity-60`}
              style={{ backgroundColor: GOLD }}
            >
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              حفظ الإعدادات
            </button>
          </div>

          {/* WaslaTech: connection status + QR pairing — only relevant once
              waslatech is the SAVED provider (state.provider), not just the
              unsaved dropdown selection. */}
          {state?.provider === 'waslatech' && <WaslaTechStatusPanel />}

          {/* Test message */}
          <div className="mt-4 pt-3 border-t border-gray-50">
            <label className={`block ${labelCls} text-gray-500 mb-1`}>إرسال رسالة اختبار إلى رقم</label>
            <div className="flex gap-2">
              {/* The picker makes the field a two-part row, so it needs its own
                  flex item to keep filling the space beside the send button. */}
              <div className="flex-1 min-w-0">
                <PhoneInput value={testTo} onChange={setTestTo} className={inputCls} />
              </div>
              <button
                type="button"
                onClick={runTest}
                disabled={testing || !state?.active}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50 shrink-0"
                title={!state?.active ? 'فعّل التكامل وأكمل البيانات أولاً' : undefined}
              >
                {testing ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                إرسال
              </button>
            </div>
          </div>

          {testMsg && (
            <div className="mt-3 flex items-start gap-2 text-xs px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
              <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
              <span>{testMsg}</span>
            </div>
          )}
          {error && (
            <div className="mt-3 flex items-start gap-2 text-xs px-3 py-2 rounded-lg bg-red-50 text-red-600 border border-red-200">
              <XCircle size={15} className="shrink-0 mt-0.5" />
              <span dir="auto" className="break-all">{error}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

type WaslaTechStatus = {
  provider: string;
  live: boolean;
  reachable: boolean;
  status: string;
  ready: boolean;
  qr: string | null;
};

/**
 * WaslaTech connection status + QR pairing. Backed by GET/POST
 * /api/whatsapp/status, which resolves the SAME provider instance that
 * actually sends messages (resolveWhatsAppProvider — DB override > env) —
 * so "ready" here means messages will really go out, not just that
 * credentials are saved. Polls while waiting for the phone to scan the QR;
 * stops once paired.
 */
function WaslaTechStatusPanel() {
  const [status, setStatus] = useState<WaslaTechStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [err, setErr] = useState('');

  async function refresh() {
    try {
      const res = await fetch('/api/whatsapp/status');
      const json = await res.json();
      if (res.ok && json?.ok) {
        setStatus(json.data as WaslaTechStatus);
        setErr('');
      } else {
        setErr('تعذّر تحميل حالة الاتصال');
      }
    } catch {
      setErr('تعذّر الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    // Poll every 5s while unpaired so a freshly-scanned QR flips to
    // "connected" without the admin having to manually refresh.
    const t = setInterval(() => {
      setStatus((s) => {
        if (s?.ready) return s; // stop needing polls once paired
        refresh();
        return s;
      });
    }, 5_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startDevice() {
    if (starting) return;
    setStarting(true);
    setErr('');
    try {
      const res = await fetch('/api/whatsapp/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start' }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) setStatus(json.data as WaslaTechStatus);
      else setErr('تعذّر بدء الجهاز — تأكد من حفظ Device ID/Token أولاً');
    } catch {
      setErr('تعذّر الاتصال بالخادم');
    } finally {
      setStarting(false);
    }
  }

  /**
   * Unpair the currently-connected number so a different phone can scan a
   * fresh QR. WaslaTech has no "swap number" concept — the paired number is
   * whichever phone scanned the QR, so changing it means resetting the
   * device session first.
   */
  async function resetDevice() {
    if (resetting) return;
    const ok = await confirmDialog({
      title: 'فصل رقم واتساب عن الجهاز؟',
      message: 'سيتوقف إرسال رسائل واتساب حتى تمسح رمز QR من جوال جديد.',
      confirmLabel: 'فصل الرقم',
      tone: 'destructive',
    });
    if (!ok) return;
    setResetting(true);
    setErr('');
    try {
      const res = await fetch('/api/whatsapp/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset' }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) setStatus(json.data as WaslaTechStatus);
      else setErr('تعذّر فصل الجهاز — حاول مرة أخرى');
    } catch {
      setErr('تعذّر الاتصال بالخادم');
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="mt-4 pt-3 border-t border-gray-50">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium text-gray-700 flex items-center gap-1.5">
          <QrCode size={15} style={{ color: GOLD }} /> حالة اقتران الجهاز (WaslaTech)
        </span>
        <button
          type="button"
          onClick={refresh}
          className="text-gray-400 hover:text-gray-600"
          title="تحديث الحالة"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-2">
          <Loader2 size={16} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : status?.ready ? (
        <div className="flex flex-col items-start gap-2">
          <div className="flex items-center gap-2 text-xs px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 w-full">
            <CheckCircle2 size={15} /> الجهاز مقترن ومتصل — جاهز للإرسال.
          </div>
          <button
            type="button"
            onClick={resetDevice}
            disabled={resetting}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {resetting ? <Loader2 size={13} className="animate-spin" /> : <QrCode size={13} />}
            تغيير الرقم (فصل وإعادة الاقتران)
          </button>
        </div>
      ) : status?.qr ? (
        <div className="flex flex-col items-center gap-2 p-4 rounded-xl border border-gray-100 bg-gray-50">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={status.qr} alt="QR pairing code" className="w-44 h-44 bg-white rounded-lg p-2 border border-gray-200" />
          <p className="text-xs text-gray-500 text-center leading-relaxed">
            من واتساب على الجوال: الإعدادات ← الأجهزة المرتبطة ← ربط جهاز، وامسح الرمز.
          </p>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <p className="text-xs text-gray-500">
            {status?.reachable === false
              ? 'تعذّر الوصول لخدمة WaslaTech — تأكد من صحة Device ID/Token المحفوظة.'
              : 'الجهاز غير مبدوء بعد. اضغط "بدء الجهاز" لإصدار رمز QR جديد للاقتران.'}
          </p>
          <button
            type="button"
            onClick={startDevice}
            disabled={starting}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {starting ? <Loader2 size={13} className="animate-spin" /> : <QrCode size={13} />}
            بدء الجهاز
          </button>
        </div>
      )}

      {err && (
        <div className="mt-2 flex items-start gap-2 text-xs px-3 py-2 rounded-lg bg-red-50 text-red-600 border border-red-200">
          <XCircle size={15} className="shrink-0 mt-0.5" />
          <span>{err}</span>
        </div>
      )}
    </div>
  );
}

type WhatsAppCaseTemplateState = {
  key: string;
  labelAr: string;
  descriptionAr: string;
  placeholders: string[];
  enabled: boolean;
  body: string;
  offsetHours: number | null;
};

/**
 * Admin-only: customize the WhatsApp message text sent for each of a fixed
 * set of guest lifecycle cases (booking confirmed / cancelled, payment
 * received, check-in/out reminders). Each card saves independently and
 * persists server-side, so it can be revisited and edited any time.
 */
function WhatsAppCaseTemplatesSection() {
  const [items, setItems] = useState<WhatsAppCaseTemplateState[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [errorByKey, setErrorByKey] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/settings/whatsapp-templates');
        const json = await res.json();
        if (alive && res.ok && json?.ok) setItems(json.data.templates as WhatsAppCaseTemplateState[]);
        else if (alive) setLoadError('تعذّر تحميل قوالب رسائل واتساب');
      } catch {
        if (alive) setLoadError('تعذّر الاتصال بالخادم');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  function update(key: string, patch: Partial<WhatsAppCaseTemplateState>) {
    setItems((prev) => prev?.map((it) => (it.key === key ? { ...it, ...patch } : it)) ?? prev);
  }

  async function save(item: WhatsAppCaseTemplateState) {
    setSavingKey(item.key);
    setSavedKey(null);
    setErrorByKey((e) => ({ ...e, [item.key]: '' }));
    try {
      const res = await fetch('/api/admin/settings/whatsapp-templates', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          case: item.key,
          enabled: item.enabled,
          body: item.body,
          offsetHours: item.offsetHours ?? undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        update(item.key, json.data.template as WhatsAppCaseTemplateState);
        setSavedKey(item.key);
      } else {
        setErrorByKey((e) => ({ ...e, [item.key]: json?.message || 'تعذّر الحفظ' }));
      }
    } catch {
      setErrorByKey((e) => ({ ...e, [item.key]: 'تعذّر الاتصال بالخادم' }));
    } finally {
      setSavingKey(null);
    }
  }

  const textareaCls =
    'w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40 leading-relaxed';
  const numberCls =
    'w-20 text-sm border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40';

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <h2 className={`${sectionTitleCls} text-gray-900 mb-1 flex items-center gap-2`}>
        <MessageCircle size={18} style={{ color: GOLD }} /> رسائل واتساب حسب الحالة
        <span className={`me-1 ${badgeCls} px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200`}>
          للمدير فقط
        </span>
      </h2>
      <p className={`${metaCls} mb-3`}>
        خصّص نص رسالة الواتساب لكل حالة على حدة، وارجع عدّلها في أي وقت. استخدم المتغيرات
        الموضّحة أسفل كل رسالة ليتم استبدالها تلقائياً ببيانات الحجز.
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-2">
          <Loader2 size={16} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : loadError ? (
        <div className="flex items-start gap-2 text-xs px-3 py-2 rounded-lg bg-red-50 text-red-600 border border-red-200">
          <XCircle size={15} className="shrink-0 mt-0.5" />
          <span>{loadError}</span>
        </div>
      ) : (
        <div className="space-y-3">
          {items?.map((item) => (
            <div key={item.key} className="border border-gray-100 rounded-xl p-4">
              <div className="flex items-center justify-between gap-3 mb-2">
                <div>
                  <h3 className="text-sm font-bold text-gray-800">{item.labelAr}</h3>
                  <p className="text-xs text-gray-400 mt-0.5">{item.descriptionAr}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.enabled}
                  onClick={() => update(item.key, { enabled: !item.enabled })}
                  className="relative w-11 h-6 rounded-full transition-colors shrink-0"
                  style={{ backgroundColor: item.enabled ? GOLD : '#D1D5DB' }}
                >
                  <span
                    className="absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all"
                    style={{ right: item.enabled ? '2px' : '22px' }}
                  />
                </button>
              </div>

              <textarea
                dir="rtl"
                rows={4}
                value={item.body}
                onChange={(e) => update(item.key, { body: e.target.value })}
                className={textareaCls}
              />
              <p className="text-xs text-gray-400 mt-1">المتاح: {item.placeholders.join('  ')}</p>

              {item.offsetHours !== null && (
                <div className="flex items-center gap-2 mt-2">
                  <label className="text-sm font-medium text-gray-500">إرسال قبل الموعد بـ</label>
                  <input
                    type="number"
                    min={0}
                    value={item.offsetHours}
                    onChange={(e) => update(item.key, { offsetHours: Number(e.target.value) || 0 })}
                    className={numberCls}
                  />
                  <span className="text-xs text-gray-500">ساعة</span>
                </div>
              )}

              <div className="flex items-center gap-3 mt-3">
                <button
                  type="button"
                  onClick={() => save(item)}
                  disabled={savingKey === item.key}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-medium text-white disabled:opacity-60"
                  style={{ backgroundColor: GOLD }}
                >
                  {savingKey === item.key ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                  حفظ
                </button>
                {savedKey === item.key && (
                  <span className="flex items-center gap-1 text-xs text-emerald-600">
                    <CheckCircle2 size={13} /> تم الحفظ
                  </span>
                )}
                {errorByKey[item.key] && <span className="text-xs text-red-600">{errorByKey[item.key]}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

type TtlockState = {
  enabled: boolean;
  complete: boolean;
  active: boolean;
  source: 'db' | 'env' | 'none';
  apiBase: string;
  clientId: string | null;
  username: string | null;
  clientSecretMask: string | null;
  clientSecretSet: boolean;
  passwordSet: boolean;
};

/**
 * Admin-only TTLock smart-lock integration settings.
 * The admin enters the TTLock application (client id/secret) and the TTLock
 * app-user account (username + password) that owns the locks, enables the
 * integration, and can run a live credential test. All values persist
 * server-side in app_settings (no redeploy). Password is stored md5-hashed.
 */
function TtlockSettingsSection() {
  const [state, setState] = useState<TtlockState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [testMsg, setTestMsg] = useState('');

  // Editable fields.
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [apiBase, setApiBase] = useState('');

  function hydrate(data: TtlockState) {
    setState(data);
    setClientId(data.clientId ?? '');
    setUsername(data.username ?? '');
    setApiBase(data.apiBase ?? '');
    // secrets are never sent back — leave blank
    setClientSecret('');
    setPassword('');
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/settings/ttlock');
        const json = await res.json();
        if (alive && res.ok && json?.ok) hydrate(json.data as TtlockState);
        else if (alive) setError('تعذّر تحميل إعدادات الأقفال الذكية');
      } catch {
        if (alive) setError('تعذّر الاتصال بالخادم');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function save(nextEnabled?: boolean) {
    if (saving) return;
    setSaving(true);
    setError('');
    setTestMsg('');
    try {
      const res = await fetch('/api/admin/settings/ttlock', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: typeof nextEnabled === 'boolean' ? nextEnabled : state?.enabled,
          clientId: clientId.trim() || undefined,
          clientSecret: clientSecret.trim() || undefined,
          username: username.trim() || undefined,
          password: password.trim() || undefined,
          apiBase: apiBase.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) hydrate(json.data as TtlockState);
      else if (json?.error === 'invalid_api_base') setError('عنوان الـ API غير صالح');
      else setError('تعذّر حفظ الإعدادات');
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setSaving(false);
    }
  }

  async function runTest() {
    if (testing) return;
    setTesting(true);
    setError('');
    setTestMsg('');
    try {
      const res = await fetch('/api/admin/settings/ttlock', { method: 'POST' });
      const json = await res.json();
      if (res.ok && json?.ok) {
        if (json.data.success) setTestMsg('تم الاتصال بـ TTLock والتحقق من بيانات الاعتماد بنجاح ✅');
        else setError(`فشل الاختبار: ${json.data.message ?? 'خطأ غير معروف'}`);
      } else {
        setError('تعذّر إجراء الاختبار');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setTesting(false);
    }
  }

  const inputCls =
    'w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40';

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <h2 className={`${sectionTitleCls} text-gray-900 mb-1 flex items-center gap-2`}>
        <Lock size={18} style={{ color: GOLD }} /> الأقفال الذكية (TTLock)
        <span className={`me-1 ${badgeCls} px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200`}>
          للمدير فقط
        </span>
      </h2>
      <p className={`${metaCls} mb-3`}>
        اربط حساب TTLock لتشغيل الأقفال الذكية فعلياً: الفتح عن بُعد وتوليد رموز الدخول للنزلاء.
        أدخل بيانات تطبيق TTLock (Client ID/Secret) وحساب المستخدم المالك للأقفال (اسم المستخدم
        وكلمة المرور) ثم فعّل التكامل. تُحفظ كلمة المرور مُشفّرة (md5).
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-2">
          <Loader2 size={16} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : (
        <>
          {/* Status pill */}
          <div className="mb-3 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${badgeCls} ${
                state?.active
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-gray-100 text-gray-600 border border-gray-200'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${state?.active ? 'bg-emerald-500' : 'bg-gray-400'}`} />
              {state?.active
                ? 'مفعّل — أقفال حقيقية (TTLock)'
                : state?.enabled
                  ? 'مُفعّل لكن البيانات غير مكتملة'
                  : 'الوضع الحالي: تجريبي (Mock)'}
            </span>
          </div>

          {/* Credential fields */}
          <div className="space-y-3">
            <div>
              <label className={`block ${labelCls} text-gray-500 mb-1`}>معرّف العميل (Client ID)</label>
              <input value={clientId} onChange={(e) => setClientId(e.target.value)} dir="ltr" placeholder="TTLock application client id" className={inputCls} />
            </div>
            <div>
              <label className={`block ${labelCls} text-gray-500 mb-1`}>
                Client Secret {state?.clientSecretSet && (
                  <span className="text-emerald-600 font-mono">(محفوظ: {state.clientSecretMask})</span>
                )}
              </label>
              <input value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} dir="ltr" type="password" placeholder={state?.clientSecretSet ? '•••• (اترك فارغاً للإبقاء)' : 'client secret'} className={inputCls} />
            </div>
            <div>
              <label className={`block ${labelCls} text-gray-500 mb-1`}>اسم مستخدم TTLock</label>
              <input value={username} onChange={(e) => setUsername(e.target.value)} dir="ltr" placeholder="TTLock app username" className={inputCls} />
            </div>
            <div>
              <label className={`block ${labelCls} text-gray-500 mb-1`}>
                كلمة المرور {state?.passwordSet && (
                  <span className="text-emerald-600 font-mono">(محفوظة)</span>
                )}
              </label>
              <input value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" type="password" placeholder={state?.passwordSet ? '•••• (اترك فارغاً للإبقاء)' : 'كلمة المرور'} className={inputCls} />
            </div>
            <div>
              <label className={`block ${labelCls} text-gray-500 mb-1`}>عنوان API (اختياري)</label>
              <input value={apiBase} onChange={(e) => setApiBase(e.target.value)} dir="ltr" placeholder="https://euapi.ttlock.com" className={inputCls} />
            </div>
          </div>

          {/* Enable toggle */}
          <div className="flex items-center justify-between py-3 mt-1 border-t border-gray-50">
            <span className={`${labelCls} text-gray-700 flex items-center gap-2`}>
              تفعيل التكامل المباشر
              {saving && <Loader2 size={14} className="animate-spin text-gray-400" />}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={!!state?.enabled}
              disabled={saving}
              onClick={() => save(!state?.enabled)}
              className="relative w-11 h-6 rounded-full transition-colors disabled:opacity-60"
              style={{ backgroundColor: state?.enabled ? GOLD : '#D1D5DB' }}
            >
              <span
                className="absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all"
                style={{ right: state?.enabled ? '2px' : '22px' }}
              />
            </button>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap gap-2 mt-2">
            <button
              type="button"
              onClick={() => save()}
              disabled={saving}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl ${buttonCls} text-white disabled:opacity-60`}
              style={{ backgroundColor: GOLD }}
            >
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              حفظ الإعدادات
            </button>
            <button
              type="button"
              onClick={runTest}
              disabled={testing || !state?.complete}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl ${buttonCls} border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50`}
              title={!state?.complete ? 'أكمل بيانات الاعتماد أولاً' : undefined}
            >
              {testing ? <Loader2 size={15} className="animate-spin" /> : <Plug size={15} />}
              اختبار الاتصال
            </button>
          </div>

          {testMsg && (
            <div className="mt-3 flex items-start gap-2 text-xs px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
              <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
              <span>{testMsg}</span>
            </div>
          )}
          {error && (
            <div className="mt-3 flex items-start gap-2 text-xs px-3 py-2 rounded-lg bg-red-50 text-red-600 border border-red-200">
              <XCircle size={15} className="shrink-0 mt-0.5" />
              <span dir="auto" className="break-all">{error}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

type TtlockAccountLockRow = {
  lockId: number;
  lockName: string;
  lockMac: string | null;
  battery: number | null;
  hasGateway: boolean | null;
};

/**
 * Admin-only: pulls every lock registered under the configured TTLock account
 * straight from the Cloud API, so the numeric lockId needed for
 * `SmartLock.externalId` can be found from inside VIORA instead of copying it
 * out of the TTLock/Sciener app or calling the API by hand.
 */
function TtlockLinkedLocksSection() {
  const [locks, setLocks] = useState<TtlockAccountLockRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);

  async function load() {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/settings/ttlock/locks');
      const json = await res.json();
      if (res.ok && json?.ok) {
        setLocks((json.data?.locks as TtlockAccountLockRow[] | undefined) ?? []);
        if (json.data?.error) setError(json.data.error);
      } else {
        setError('تعذّر جلب قائمة الأقفال');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  }

  function copy(id: number) {
    navigator.clipboard?.writeText(String(id)).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500);
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <div className="flex items-center justify-between mb-1 gap-2">
        <h2 className={`${sectionTitleCls} text-gray-900 flex items-center gap-2`}>
          <Lock size={18} style={{ color: GOLD }} /> الأقفال المرتبطة بحساب TTLock
        </h2>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50 shrink-0"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          {locks === null ? 'عرض الأقفال' : 'تحديث'}
        </button>
      </div>
      <p className={`${metaCls} mb-3`}>
        يسحب مباشرةً كل الأقفال المسجّلة في حساب TTLock (بيانات الاعتماد أعلاه) لتعرف
        الـ Lock ID الصحيح لكل قفل قبل إضافته في صفحة الأقفال الذكية — بدون نسخه يدوياً من تطبيق TTLock.
      </p>

      {locks === null && !loading && !error && (
        <p className="text-xs text-gray-400 py-2">اضغط «عرض الأقفال» لجلب القائمة من TTLock.</p>
      )}

      {error && (
        <div className="mb-3 flex items-start gap-2 text-xs px-3 py-2 rounded-lg bg-red-50 text-red-600 border border-red-200">
          <XCircle size={15} className="shrink-0 mt-0.5" />
          <span dir="auto" className="break-all">{error}</span>
        </div>
      )}

      {locks && locks.length === 0 && !error && (
        <p className="text-xs text-gray-400 py-2">لا توجد أقفال مسجّلة في هذا الحساب بعد.</p>
      )}

      {locks && locks.length > 0 && (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-sm min-w-[560px]">
            <thead>
              <tr className="text-start text-xs text-gray-400 border-b border-gray-100">
                <th className="text-xs font-semibold py-1.5 px-1">اسم القفل</th>
                <th className="text-xs font-semibold py-1.5 px-1">Lock ID</th>
                <th className="text-xs font-semibold py-1.5 px-1">MAC</th>
                <th className="text-xs font-semibold py-1.5 px-1">البطارية</th>
                <th className="text-xs font-semibold py-1.5 px-1">Gateway</th>
                <th className="text-xs font-semibold py-1.5 px-1" />
              </tr>
            </thead>
            <tbody>
              {locks.map((l) => (
                <tr key={l.lockId} className="border-b border-gray-50 last:border-0">
                  <td className="py-2 px-1 font-medium text-gray-800">{l.lockName}</td>
                  <td className="py-2 px-1 font-mono text-gray-700" dir="ltr">{l.lockId}</td>
                  <td className="py-2 px-1 text-gray-500 font-mono text-xs" dir="ltr">{l.lockMac ?? '—'}</td>
                  <td className="py-2 px-1">
                    {l.battery == null ? (
                      <span className="text-gray-400">—</span>
                    ) : (
                      <span className={`inline-flex items-center gap-1 ${l.battery < 25 ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {l.battery < 25 ? <BatteryLow size={13} /> : <BatteryFull size={13} />}
                        {l.battery}%
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-1">
                    {l.hasGateway == null ? (
                      <span className="text-gray-400">—</span>
                    ) : l.hasGateway ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600"><Wifi size={13} /> متصلة</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-600"><WifiOff size={13} /> بدون Gateway</span>
                    )}
                  </td>
                  <td className="py-2 px-1 text-end">
                    <button
                      type="button"
                      onClick={() => copy(l.lockId)}
                      className="text-xs px-2 py-1 rounded-md border border-gray-200 text-gray-600 hover:bg-gray-50"
                    >
                      {copiedId === l.lockId ? 'تم النسخ ✓' : 'نسخ ID'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-4">
      <h2 className={`${sectionTitleCls} text-gray-900 mb-3 flex items-center gap-2`}>
        <Icon size={18} style={{ color: GOLD }} /> {title}
      </h2>
      <div className="divide-y divide-gray-50">{children}</div>
    </div>
  );
}

function InfoRow({
  icon: Icon,
  label,
  value,
  ltr,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  ltr?: boolean;
}) {
  return (
    <div className="flex items-center gap-2 p-3 bg-gray-50 rounded-xl text-sm">
      <Icon size={16} style={{ color: GOLD }} />
      <span className="text-gray-500">{label}:</span>
      <span className="text-gray-800 truncate" dir={ltr ? 'ltr' : undefined}>
        {value}
      </span>
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <span className={`${labelCls} text-gray-700`}>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="relative w-11 h-6 rounded-full transition-colors"
        style={{ backgroundColor: checked ? GOLD : '#D1D5DB' }}
      >
        <span
          className="absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all"
          style={{ right: checked ? '2px' : '22px' }}
        />
      </button>
    </div>
  );
}

function LinkRow({ label, hint, href }: { label: string; hint?: string; href?: string }) {
  const inner = (
    <>
      <span className="min-w-0">
        <span className="block">{label}</span>
        {hint && <span className="block text-xs text-gray-400 mt-0.5">{hint}</span>}
      </span>
      <ChevronLeft size={16} className="text-gray-400 shrink-0" />
    </>
  );
  const cls = 'w-full flex items-center justify-between gap-3 py-3 text-sm text-gray-700 hover:text-gray-900';
  if (href) {
    return (
      <Link href={href} className={cls}>
        {inner}
      </Link>
    );
  }
  return <button className={cls}>{inner}</button>;
}

export default function SettingsPage() {
  return (
    <RouteGuard>
      <SettingsPageContent />
    </RouteGuard>
  );
}
