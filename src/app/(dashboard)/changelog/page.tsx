'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  History,
  Loader2,
  Mail,
  Plus,
  Trash2,
  Send,
  Check,
  X,
  AlertCircle,
  BellRing,
  Power,
  CheckCircle2,
} from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import { confirmDialog } from '@/components/ui/confirm';
import { useFormat } from '@/lib/time/useFormat';

/* ------------------------- types ------------------------- */

interface ChangeGroup {
  title: string;
  items: string[];
}
interface Version {
  version: string;
  date: string | null;
  groups: ChangeGroup[];
  allItems: string[];
}
interface Subscriber {
  id: string;
  email: string;
  active: boolean;
  addedBy: string | null;
  createdAt: string;
}
interface Notification {
  id: string;
  version: string;
  recipients: number;
  succeeded: number;
  failed: number;
  sentBy: string | null;
  createdAt: string;
}
interface EmailStatus {
  provider: string;
  live: boolean;
}
interface ChangelogData {
  versions: Version[];
  subscribers: Subscriber[];
  notifications: Notification[];
  email: EmailStatus;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const json = await res.json();
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'failed');
  return json.data as T;
}
async function sendJson<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'failed');
  return json.data as T;
}


/* ------------------------- page ------------------------- */

function ChangelogContent() {
  const fmt = useFormat();
  const [data, setData] = useState<ChangelogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add-subscriber form
  const [newEmail, setNewEmail] = useState('');
  const [adding, setAdding] = useState(false);

  // Test email
  const [testEmail, setTestEmail] = useState('');
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Notify
  const [notifyingVersion, setNotifyingVersion] = useState<string | null>(null);
  const [notifyMsg, setNotifyMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await getJson<ChangelogData>('/api/changelog');
      setData(d);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل البيانات');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const addSubscriber = async () => {
    const email = newEmail.trim();
    if (!email) return;
    setAdding(true);
    try {
      await sendJson('/api/changelog/subscribers', 'POST', { email });
      setNewEmail('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? errorLabel(e.message) : 'تعذّرت الإضافة');
    } finally {
      setAdding(false);
    }
  };

  const toggleSubscriber = async (s: Subscriber) => {
    try {
      await sendJson(`/api/changelog/subscribers/${s.id}`, 'PATCH', { active: !s.active });
      await load();
    } catch {
      setError('تعذّر تحديث المشترك');
    }
  };

  const deleteSubscriber = async (s: Subscriber) => {
    const ok = await confirmDialog({
      title: 'إزالة المشترك من قائمة الإشعارات؟',
      subject: s.email,
      message: 'لن تصله إشعارات الإصدارات الجديدة بعد الآن.',
      confirmLabel: 'إزالة المشترك',
      tone: 'destructive',
    });
    if (!ok) return;
    try {
      await sendJson(`/api/changelog/subscribers/${s.id}`, 'DELETE');
      await load();
    } catch {
      setError('تعذّر إزالة المشترك. حاول مرة أخرى.');
    }
  };

  const sendTest = async () => {
    const email = testEmail.trim();
    if (!email) return;
    setTesting(true);
    setTestMsg(null);
    try {
      await sendJson('/api/changelog/test', 'POST', { email });
      setTestMsg({ ok: true, text: `تم إرسال رسالة اختبار إلى ${email} بنجاح.` });
    } catch (e) {
      setTestMsg({ ok: false, text: e instanceof Error ? errorLabel(e.message) : 'فشل الإرسال' });
    } finally {
      setTesting(false);
    }
  };

  const notify = async (version: string) => {
    const activeCount = data?.subscribers.filter((s) => s.active).length ?? 0;
    if (activeCount === 0) {
      setNotifyMsg({ ok: false, text: 'لا يوجد مشتركون مفعّلون لإرسال الإشعار لهم.' });
      return;
    }
    const ok = await confirmDialog({
      title: 'إرسال إشعار الإصدار؟',
      subject: version,
      message: `سيصل الإشعار إلى ${fmt.number(activeCount)} مشترك مفعّل.`,
      confirmLabel: 'إرسال الإشعار',
    });
    if (!ok) return;
    setNotifyingVersion(version);
    setNotifyMsg(null);
    try {
      const r = await sendJson<{ succeeded: number; failed: number; recipients: number }>(
        '/api/changelog/notify',
        'POST',
        { version },
      );
      setNotifyMsg({
        ok: r.failed === 0,
        text: `تم إرسال الإصدار ${version} إلى ${r.succeeded} من ${r.recipients}${r.failed ? ` (فشل ${r.failed})` : ''}.`,
      });
      await load();
    } catch (e) {
      setNotifyMsg({ ok: false, text: e instanceof Error ? errorLabel(e.message) : 'فشل الإرسال' });
    } finally {
      setNotifyingVersion(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-gray-400">
        <Loader2 className="animate-spin" size={28} />
      </div>
    );
  }

  const email = data?.email;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <PageHero
        badge={
          email
            ? email.live
              ? `البريد مفعّل (${email.provider})`
              : `وضع المحاكاة (${email.provider})`
            : undefined
        }
        badgeIcon={Mail}
        title="سجل التحديثات والإشعارات"
        description="النسخ وما الجديد فيها (من ملف CHANGELOG)، وإدارة من يصله إشعار بالبريد عند كل تحديث."
        icon={History}
      />

      {error && (
        <div className="flex items-center gap-2 bg-red-50 text-red-700 rounded-lg px-4 py-3 text-sm">
          <AlertCircle size={16} /> {error}
          <button onClick={() => setError(null)} className="ms-auto"><X size={16} /></button>
        </div>
      )}

      {!email?.live && (
        <div className="flex items-start gap-2 bg-amber-50 text-amber-800 rounded-lg px-4 py-3 text-sm">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>
            مزوّد البريد الحالي في وضع المحاكاة، فلن تصل رسائل فعلية. اضبط متغيرات
            البيئة <code className="bg-amber-100 px-1 rounded">MESSAGE_EMAIL_PROVIDER=smtp</code> و
            <code className="bg-amber-100 px-1 rounded">SMTP_*</code> لتفعيل الإرسال الحقيقي.
          </span>
        </div>
      )}

      {/* Subscribers + test (two columns on wide screens) */}
      <div className="grid lg:grid-cols-2 gap-6">
        {/* Subscribers */}
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <h2 className="text-lg font-bold text-[#2B2B2B] mb-1 flex items-center gap-2">
            <BellRing size={18} className="text-[#C49A6C]" /> مشتركو الإشعارات
          </h2>
          <p className="text-xs text-gray-500 mb-4">الإيميلات التي تصلها رسالة عند نشر تحديث.</p>

          <div className="flex gap-2 mb-4">
            <input
              type="email"
              dir="ltr"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addSubscriber()}
              placeholder="name@example.com"
              className="flex-1 min-w-0 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
            />
            <button
              onClick={addSubscriber}
              disabled={adding || !newEmail.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[var(--viora-primary)] text-white rounded-lg text-sm font-medium hover:bg-[var(--viora-primary-dark)] disabled:opacity-50 transition-colors"
            >
              {adding ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
              إضافة
            </button>
          </div>

          {data && data.subscribers.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-6">لا يوجد مشتركون بعد.</p>
          ) : (
            <ul className="space-y-2">
              {data?.subscribers.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center gap-3 px-3 py-2 rounded-lg border border-gray-100 bg-gray-50/60"
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${s.active ? 'bg-green-500' : 'bg-gray-300'}`}
                    title={s.active ? 'مفعّل' : 'متوقف'}
                  />
                  <span dir="ltr" className="text-sm text-[#2B2B2B] truncate flex-1 text-end">
                    {s.email}
                  </span>
                  <button
                    onClick={() => toggleSubscriber(s)}
                    title={s.active ? 'إيقاف الإشعارات' : 'تفعيل الإشعارات'}
                    className="p-1.5 rounded-md hover:bg-gray-200 text-gray-500"
                  >
                    <Power size={15} />
                  </button>
                  <button
                    onClick={() => deleteSubscriber(s)}
                    title="حذف"
                    className="p-1.5 rounded-md hover:bg-red-100 text-red-500"
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Test email */}
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <h2 className="text-lg font-bold text-[#2B2B2B] mb-1 flex items-center gap-2">
            <Send size={18} className="text-[#C49A6C]" /> اختبار البريد
          </h2>
          <p className="text-xs text-gray-500 mb-4">
            أرسل رسالة تجريبية للتأكد من إعدادات البريد قبل إشعار المشتركين.
          </p>
          <div className="flex gap-2">
            <input
              type="email"
              dir="ltr"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendTest()}
              placeholder="name@example.com"
              className="flex-1 min-w-0 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
            />
            <button
              onClick={sendTest}
              disabled={testing || !testEmail.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#C49A6C] text-[#8a7248] rounded-lg text-sm font-medium hover:bg-[#C49A6C]/10 disabled:opacity-50 transition-colors"
            >
              {testing ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              إرسال
            </button>
          </div>
          {testMsg && (
            <div
              className={`flex items-center gap-2 mt-3 text-sm rounded-lg px-3 py-2 ${
                testMsg.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
              }`}
            >
              {testMsg.ok ? <Check size={15} /> : <AlertCircle size={15} />}
              {testMsg.text}
            </div>
          )}
        </section>
      </div>

      {notifyMsg && (
        <div
          className={`flex items-center gap-2 text-sm rounded-lg px-4 py-3 ${
            notifyMsg.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
          }`}
        >
          {notifyMsg.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          {notifyMsg.text}
        </div>
      )}

      {/* Versions */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-[#2B2B2B] flex items-center gap-2">
          <History size={18} className="text-[#C49A6C]" /> النسخ والتحديثات
        </h2>

        {data && data.versions.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-gray-400 text-sm">
            لا توجد نسخ في ملف CHANGELOG.md بعد.
          </div>
        ) : (
          data?.versions.map((v) => (
            <article key={v.version} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
              <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 bg-[var(--viora-primary)] text-white rounded-lg text-sm font-bold">
                      v{v.version}
                    </span>
                    {v.date && <span className="text-xs text-gray-400">{v.date}</span>}
                  </div>
                </div>
                <button
                  onClick={() => notify(v.version)}
                  disabled={notifyingVersion === v.version}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#C49A6C] text-white rounded-lg text-sm font-medium hover:bg-[#A87F50] disabled:opacity-50 transition-colors"
                >
                  {notifyingVersion === v.version ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <BellRing size={15} />
                  )}
                  إشعار المشتركين
                </button>
              </div>

              <div className="space-y-3">
                {v.groups.map((g, gi) => (
                  <div key={gi}>
                    {g.title && (
                      <h3 className="text-sm font-bold text-[#8a7248] mb-1.5">{g.title}</h3>
                    )}
                    <ul className="space-y-1">
                      {g.items.map((it, ii) => (
                        <li key={ii} className="flex gap-2 text-sm text-gray-700 leading-relaxed">
                          <span className="text-[#C49A6C] mt-1.5 shrink-0">•</span>
                          <span>{it}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </article>
          ))
        )}
      </section>

      {/* Notification history */}
      {data && data.notifications.length > 0 && (
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <h2 className="text-lg font-bold text-[#2B2B2B] mb-3 flex items-center gap-2">
            <Mail size={18} className="text-[#C49A6C]" /> سجل الإشعارات المرسلة
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-gray-400 text-xs border-b border-gray-100">
                  <th className="text-start text-xs font-semibold py-2 px-2">النسخة</th>
                  <th className="text-start text-xs font-semibold py-2 px-2">المستلمون</th>
                  <th className="text-start text-xs font-semibold py-2 px-2">نجح</th>
                  <th className="text-start text-xs font-semibold py-2 px-2">فشل</th>
                  <th className="text-start text-xs font-semibold py-2 px-2">بواسطة</th>
                  <th className="text-start text-xs font-semibold py-2 px-2">التاريخ</th>
                </tr>
              </thead>
              <tbody>
                {data.notifications.map((n) => (
                  <tr key={n.id} className="border-b border-gray-50 last:border-0">
                    <td className="py-2 px-2 font-medium text-[#2B2B2B]">v{n.version}</td>
                    <td className="py-2 px-2 text-gray-600">{n.recipients}</td>
                    <td className="py-2 px-2 text-green-600">{n.succeeded}</td>
                    <td className="py-2 px-2 text-red-500">{n.failed}</td>
                    <td className="py-2 px-2 text-gray-600">{n.sentBy ?? '—'}</td>
                    <td className="py-2 px-2 text-gray-400 whitespace-nowrap">{fmt.dateTime(n.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

/** Map API error codes to friendly Arabic messages. */
function errorLabel(code: string): string {
  const map: Record<string, string> = {
    invalid_email: 'صيغة البريد غير صالحة.',
    invalid_version: 'النسخة غير صالحة.',
    version_not_found: 'النسخة غير موجودة في ملف CHANGELOG.',
    no_subscribers: 'لا يوجد مشتركون مفعّلون.',
    send_failed: 'فشل الإرسال — تحقق من إعدادات البريد.',
    forbidden: 'لا تملك صلاحية.',
    unauthorized: 'الجلسة منتهية، أعد تسجيل الدخول.',
  };
  return map[code] ?? code;
}

export default function ChangelogPage() {
  return (
    <RouteGuard>
      <ChangelogContent />
    </RouteGuard>
  );
}
