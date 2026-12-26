'use client';

// VIORA — «طلب المزامنة» popup (operating company → platform admin).
//
// The operator picks a platform and fills in exactly what THAT platform needs.
// Both halves come from Channex (`GET /channels/list`), never from a VIORA
// hardcoding — see components/channels/ChannexParamFields.tsx.
//
// Two shapes, decided by the adapter itself:
//   • credentials platform (Booking.com, Expedia, Agoda...) — fields to fill,
//     submit reads «طلب المزامنة الآن»
//   • OAuth platform (Airbnb) — nothing to type; the host has to approve a link
//     from their own account, so submit reads «طلب رابط الربط» and the request
//     waits until an admin returns that link.

import { useEffect, useMemo, useState } from 'react';
import { Link2, Loader2, ShieldCheck, RefreshCw, Search } from 'lucide-react';
import CreateModalShell, {
  FormSection,
  PreviewCard,
  PrimaryAction,
} from '@/components/ui/CreateModalShell';
import ChannexParamFields, {
  missingRequiredParams,
  paramValue,
  isParamVisible,
} from './ChannexParamFields';
import { channexTitleAr, channexOptionAr } from './channex-ar';
import { platformBrand } from './platform-brand';
import { toast } from '@/lib/ui/toast-events';
import { labelCls, metaCls } from '@/components/ui/typography';
import type { ChannelAdapter, ChannelConnectionRequest } from '@/types';

interface AdaptersResponse {
  ok?: boolean;
  data?: { stale?: boolean; adapters?: ChannelAdapter[] };
}

export default function ChannelSyncRequestModal({
  property,
  onClose,
  onCreated,
}: {
  property: { id: string; name: string; unitCount?: number };
  onClose: () => void;
  onCreated: (request: ChannelConnectionRequest) => void;
}) {
  const [adapters, setAdapters] = useState<ChannelAdapter[]>([]);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(true);
  const [code, setCode] = useState('');
  const [query, setQuery] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/channel-manager/channex/adapters', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const json = (await res.json()) as AdaptersResponse;
        if (cancelled) return;
        setAdapters(json.data?.adapters ?? []);
        setStale(Boolean(json.data?.stale));
      } catch {
        if (!cancelled) setError('تعذّر تحميل قائمة المنصات. حدّث الصفحة وحاول مرة أخرى.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const adapter = useMemo(() => adapters.find((a) => a.code === code) ?? null, [adapters, code]);
  const brand = platformBrand(adapter?.code ?? '', adapter?.title);

  // Channex's live catalogue is 120+ adapters — a plain dropdown is unusable
  // at that size, and a floating panel overflows the modal. The picker is an
  // INLINE searchable list instead: nothing floats, so nothing can escape the
  // modal. The adapter code is a search keyword too: an operator who knows
  // their channel as "BookingCom" finds it as easily as one typing "Booking.com".
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return adapters;
    return adapters.filter((a) => (a.title + ' ' + a.code).toLowerCase().includes(q));
  }, [adapters, query]);

  function selectAdapter(nextCode: string) {
    setCode(nextCode);
    setError('');
    // Seed the adapter's declared defaults so a `select` with a default isn't
    // submitted empty just because the operator never touched it.
    const next = adapters.find((a) => a.code === nextCode);
    const seeded: Record<string, string> = {};
    next?.params.forEach((p) => {
      const initial = paramValue(p, {});
      if (initial) seeded[p.key] = initial;
    });
    setValues(seeded);
  }

  // Hidden params (Channex fills them) and conditionally-hidden ones (an email
  // behind a notifications toggle) are never "missing" — asking for them would
  // block a form the operator has actually completed.
  const missing = useMemo(
    () => (adapter ? missingRequiredParams(adapter.params, values) : []),
    [adapter, values],
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!adapter || submitting) return;
    if (missing.length) {
      // Not interpolated with the field names: the AR→EN dictionary keys are
      // whole rendered strings, and the names come from Channex in English
      // anyway. The starred labels already point at what's missing.
      setError('أكمل الحقول المطلوبة المعلّمة بعلامة *.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/channel-manager/channex/connection-requests', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propertyId: property.id, channelCode: adapter.code, settings: values }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setError(
          json?.error === 'request_already_open'
            ? 'يوجد طلب مفتوح بالفعل لهذه المنصة على هذا العقار.'
            : json?.error === 'unknown_channel'
              ? 'هذه المنصة لم تعد متاحة في Channex.'
              : 'تعذّر إرسال الطلب. حاول مرة أخرى.',
        );
        return;
      }
      toast.success(
        adapter.oauth ? 'أُرسل طلب رابط الربط للإدارة' : 'أُرسل طلب المزامنة للإدارة',
      );
      onCreated(json.data as ChannelConnectionRequest);
      onClose();
    } catch {
      setError('تعذّر الاتصال بالخادم.');
    } finally {
      setSubmitting(false);
    }
  }

  const submitLabel = adapter?.oauth ? 'طلب رابط الربط' : 'طلب المزامنة الآن';

  return (
    <CreateModalShell
      icon={<Link2 size={20} className="text-[#C49A6C]" />}
      title="طلب مزامنة منصة"
      subtitle={property.name}
      onClose={onClose}
      onSubmit={submit}
      maxWidth="max-w-3xl"
      preview={
        <PreviewCard>
          <div className="flex items-center gap-3">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white shadow-sm"
              style={{ backgroundColor: adapter ? brand.color : '#D8CFC2' }}
            >
              {adapter ? brand.initial : '—'}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#2B2B2B]">
                {adapter?.title ?? 'لم تُختر منصة بعد'}
              </p>
              <p className="truncate text-xs text-[#6E6E6E]">{property.name}</p>
            </div>
          </div>

          <div className="mt-3 space-y-1.5 border-t border-[#EAE3D8] pt-3 text-xs text-[#6E6E6E]">
            {property.unitCount != null && (
              <div className="flex items-center justify-between gap-2">
                <span>الوحدات المشمولة</span>
                <span className="font-semibold text-[#2B2B2B]">{property.unitCount}</span>
              </div>
            )}
            {adapter?.params
              .filter((p) => isParamVisible(p, values, adapter.params))
              .map((p) => {
                const raw = paramValue(p, values);
                // A raw `true`/`false` reads as debug output in a preview card;
                // a masked secret must never be echoed back at all; an option
                // value ("Arrival") shows as its label, not the wire value.
                const optionLabel = p.options?.find((o) => o.value === raw)?.label;
                const shown =
                  p.type === 'boolean'
                    ? raw === 'true'
                      ? 'نعم'
                      : 'لا'
                    : p.type === 'password' && raw
                      ? '••••••••'
                      : optionLabel
                        ? channexOptionAr(optionLabel)
                        : raw || '—';
                const ltr = !/[؀-ۿ]/.test(shown);
                return (
                  <div key={p.key} className="flex items-center justify-between gap-2">
                    <span className="truncate">{channexTitleAr(p.title)}</span>
                    <span
                      className={`max-w-[55%] truncate text-[#2B2B2B] ${ltr ? 'font-mono' : ''}`}
                      dir={ltr ? 'ltr' : 'rtl'}
                    >
                      {shown}
                    </span>
                  </div>
                );
              })}
            {adapter?.oauth && (
              <p className="leading-relaxed">
                لا توجد بيانات تُدخل — سيصلك رابط الربط للموافقة من حسابك على المنصة.
              </p>
            )}
          </div>
        </PreviewCard>
      }
      actions={
        <PrimaryAction disabled={!adapter || submitting}>
          {submitting ? <Loader2 size={16} className="animate-spin" /> : <Link2 size={16} />}
          {submitting ? 'جارٍ الإرسال…' : submitLabel}
        </PrimaryAction>
      }
    >
      <div className="space-y-6">
        <FormSection n={1} title="المنصة" hint="اختر منصة الحجز التي تريد ربط هذا العقار بها.">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-[#9A9A9A]">
              <Loader2 size={16} className="animate-spin" /> جارٍ تحميل المنصات…
            </div>
          ) : adapter ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#C49A6C]/40 bg-[#C49A6C]/5 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white shadow-sm"
                  style={{ backgroundColor: brand.color }}
                >
                  {brand.initial}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#2B2B2B]">{adapter.title}</p>
                  {adapter.oauth && (
                    <p className="truncate text-xs text-[#8a6a42]">ربط بالموافقة من حسابك (OAuth)</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCode('');
                  setValues({});
                  setQuery('');
                  setError('');
                }}
                className="shrink-0 rounded-lg border border-[#E7DFD3] px-3 py-1.5 text-xs font-medium text-[#6E6E6E] transition-colors hover:bg-white"
              >
                تغيير المنصة
              </button>
            </div>
          ) : (
            <>
              <label htmlFor="channel-search" className={`block ${labelCls} mb-1.5 text-[#2B2B2B]`}>
                منصة الحجز <span className="text-[#C49A6C]">*</span>
              </label>
              <div className="relative mb-2">
                <Search
                  size={15}
                  className="absolute start-3 top-1/2 -translate-y-1/2 text-[#9A9A9A]"
                />
                <input
                  id="channel-search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="ابحث باسم المنصة…"
                  className="w-full rounded-xl border border-[#E7DFD3] bg-white py-2.5 pe-3 ps-9 text-sm text-[#2B2B2B] transition-colors focus:border-[#C49A6C] focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
                />
              </div>
              <div className="max-h-56 overflow-y-auto rounded-xl border border-[#F0EBE3] bg-white">
                {filtered.length === 0 && (
                  <p className="px-3 py-6 text-center text-sm text-[#9A9A9A]">
                    لا توجد منصة بهذا الاسم
                  </p>
                )}
                {filtered.map((a) => {
                  const b = platformBrand(a.code, a.title);
                  return (
                    <button
                      key={a.code}
                      type="button"
                      onClick={() => selectAdapter(a.code)}
                      className="flex w-full items-center gap-2.5 border-b border-[#F7F3EC] px-3 py-2 text-start transition-colors last:border-b-0 hover:bg-[#FAF7F2]"
                    >
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
                        style={{ backgroundColor: b.color }}
                      >
                        {b.initial}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-[#2B2B2B]">{a.title}</span>
                        {a.oauth && (
                          <span className="block truncate text-xs text-[#9A9A9A]">
                            ربط بالموافقة من حسابك (OAuth)
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {stale && (
                <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-warning-soft px-2.5 py-2 text-xs text-warning-foreground">
                  <RefreshCw size={13} className="mt-0.5 shrink-0" />
                  تعذّر الوصول لقائمة المنصات المباشرة — تظهر هنا أشهر المنصات فقط.
                </p>
              )}
            </>
          )}

          {!loading && (
            <div className="mt-3 rounded-xl bg-[#FAF7F2] px-3 py-2.5">
              {/* One whole sentence, no interpolation: the AR→EN dictionary
                  matches rendered strings, so the property name goes in the
                  preview card instead of inside the copy. */}
              <p className={`${metaCls} leading-relaxed`}>الطلب يشمل كل وحدات هذا العقار.</p>
            </div>
          )}
        </FormSection>

        {adapter && (
          <FormSection
            n={2}
            title={adapter.oauth ? 'كيف يتم الربط' : 'متطلبات المنصة'}
            hint={
              adapter.oauth
                ? 'هذه المنصة تُربط بموافقتك من حسابك عليها، لا ببيانات تُدخلها هنا.'
                : 'هذه الحقول تطلبها المنصة تحديداً لإتمام الربط.'
            }
          >
            {adapter.oauth ? (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 rounded-xl border border-[#EAE3D8] bg-[#FAF7F2] p-3">
                  <ShieldCheck size={18} className="mt-0.5 shrink-0 text-[#C49A6C]" />
                  <div className="space-y-1.5 text-sm leading-relaxed text-[#6E6E6E]">
                    <p>
                      عند الضغط على «طلب رابط الربط» يصل طلبك للإدارة، وتُجهّز لك رابطاً تفتحه وتوافق
                      من خلاله من حسابك على المنصة.
                    </p>
                    <p>
                      يظل الطلب قيد الانتظار حتى يصلك الرابط — ستجده على بطاقة العقار وفي الإشعارات.
                    </p>
                  </div>
                </div>
                {/* Some OAuth adapters still expose optional preferences. */}
                <ChannexParamFields
                  params={adapter.params}
                  values={values}
                  onChange={(key, value) => setValues((v) => ({ ...v, [key]: value }))}
                />
              </div>
            ) : (
              <div className="space-y-3">
                <ChannexParamFields
                  params={adapter.params}
                  values={values}
                  onChange={(key, value) => {
                    setValues((v) => ({ ...v, [key]: value }));
                    setError('');
                  }}
                />
                <p className={`${metaCls} leading-relaxed`}>
                  تجد هذه البيانات في لوحة تحكم حسابك على المنصة. تُحفظ مشفّرة ولا تظهر لأحد غير
                  الإدارة أثناء تنفيذ الربط.
                </p>
              </div>
            )}
          </FormSection>
        )}

        {error && (
          <p className="rounded-xl bg-destructive/10 px-3 py-2.5 text-sm text-destructive">{error}</p>
        )}
      </div>
    </CreateModalShell>
  );
}
