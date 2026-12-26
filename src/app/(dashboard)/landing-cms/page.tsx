'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutTemplate,
  Loader2,
  Save,
  RotateCcw,
  ExternalLink,
  Check,
  Globe,
  ChevronDown,
} from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import { confirmDialog } from '@/components/ui/confirm';
import type { MarketingContent, MarketingLocale } from '@/components/marketing/content';
import {
  CMS_SECTIONS,
  getPath,
  setPath,
  type CmsField,
  type CmsArray,
} from '@/components/marketing/cms-fields';
import {
  sectionTitleCls,
  cardTitleCls,
  metaCls,
  navCls,
  buttonCls,
  labelCls,
  badgeMicroCls,
} from '@/components/ui/typography';

type Bundle = Record<MarketingLocale, MarketingContent>;
type Override = Partial<Record<MarketingLocale, Record<string, unknown>>>;

interface RawResponse {
  defaults: Bundle;
  override: Override;
}

const LOCALE_LABEL: Record<MarketingLocale, string> = { ar: 'العربية', en: 'English' };

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const json = await res.json();
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'failed');
  return json.data as T;
}

function LandingCmsContent() {
  const [defaults, setDefaults] = useState<Bundle | null>(null);
  const [override, setOverride] = useState<Override>({ ar: {}, en: {} });
  const [locale, setLocale] = useState<MarketingLocale>('ar');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openSection, setOpenSection] = useState<string>('hero');

  const load = useCallback(async () => {
    try {
      const data = await getJson<RawResponse>('/api/site-content?raw=1');
      setDefaults(data.defaults);
      setOverride({ ar: data.override?.ar ?? {}, en: data.override?.en ?? {} });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل المحتوى');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // The effective override for the active locale.
  const localeOverride = useMemo(
    () => (override[locale] ?? {}) as Record<string, unknown>,
    [override, locale],
  );

  // Count of changed (overridden) fields per locale, for the badge.
  const changeCount = useMemo(() => {
    const count = (o: Record<string, unknown> | undefined) => {
      let n = 0;
      const walk = (v: unknown) => {
        if (v == null) return;
        if (typeof v === 'object') {
          for (const val of Object.values(v as Record<string, unknown>)) walk(val);
        } else {
          n += 1;
        }
      };
      walk(o);
      return n;
    };
    return { ar: count(override.ar), en: count(override.en) };
  }, [override]);

  /** Current value for a field path: override if set, else the default. */
  function valueFor(path: string): string {
    const ov = getPath(localeOverride, path);
    if (typeof ov === 'string') return ov;
    const def = defaults ? getPath(defaults[locale], path) : undefined;
    return typeof def === 'string' ? def : '';
  }

  function defaultFor(path: string): string {
    const def = defaults ? getPath(defaults[locale], path) : undefined;
    return typeof def === 'string' ? def : '';
  }

  function isOverridden(path: string): boolean {
    return typeof getPath(localeOverride, path) === 'string';
  }

  /** Update a field; if it equals the default, remove the override (sparse). */
  function update(path: string, raw: string) {
    setSavedAt(null);
    setOverride((prev) => {
      const cur = (prev[locale] ?? {}) as Record<string, unknown>;
      const def = defaultFor(path);
      const next = raw === def ? unsetPath(cur, path) : setPath({ ...cur }, path, raw);
      return { ...prev, [locale]: next };
    });
  }

  function resetField(path: string) {
    setSavedAt(null);
    setOverride((prev) => {
      const cur = (prev[locale] ?? {}) as Record<string, unknown>;
      return { ...prev, [locale]: unsetPath(cur, path) };
    });
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/site-content', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(override),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'failed');
      setSavedAt(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحفظ');
    } finally {
      setSaving(false);
    }
  }

  async function resetAll() {
    const ok = await confirmDialog({
      title: 'استعادة النصوص الافتراضية؟',
      message: 'ستُحذف كل تعديلاتك على نصوص هذه اللغة. لا يمكن التراجع.',
      confirmLabel: 'استعادة الافتراضي',
      tone: 'destructive',
    });
    if (!ok) return;
    setOverride((prev) => ({ ...prev, [locale]: {} }));
    setSavedAt(null);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-gray-400">
        <Loader2 className="animate-spin" size={28} />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-4xl mx-auto pb-28">
      <div className="mb-6">
        <PageHero
          badge="محرّر المحتوى"
          badgeIcon={LayoutTemplate}
          title="محتوى صفحة الهبوط"
          description="عدّل نصوص الصفحة الرئيسية مباشرةً — الحقول الفارغة تستخدم النص الافتراضي."
          actions={
            <a href="/" target="_blank" rel="noreferrer" className="lux-btn-outline">
              <ExternalLink size={16} /> معاينة الصفحة
            </a>
          }
        />
      </div>

      {/* Locale tabs */}
      <div className="flex items-center gap-2 mb-5">
        {(['ar', 'en'] as MarketingLocale[]).map((lc) => (
          <button
            key={lc}
            onClick={() => setLocale(lc)}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl transition-colors ${navCls} ${
              locale === lc
                ? 'bg-[var(--viora-primary)] text-white'
                : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            <Globe size={15} />
            {LOCALE_LABEL[lc]}
            {changeCount[lc] > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full ${badgeMicroCls} ${
                  locale === lc ? 'bg-white/20 text-white' : 'bg-[#C49A6C]/15 text-[#C49A6C]'
                }`}
              >
                {changeCount[lc]}
              </span>
            )}
          </button>
        ))}
        <button
          onClick={resetAll}
          className={`ms-auto flex items-center gap-1.5 px-3 py-2 text-gray-500 hover:text-red-500 hover:bg-red-50 rounded-xl ${buttonCls}`}
        >
          <RotateCcw size={15} /> استعادة الافتراضي
        </button>
      </div>

      {error && (
        <p className="mb-4 text-sm text-red-500 bg-red-50 border border-red-100 rounded-xl px-4 py-2.5">
          {error}
        </p>
      )}

      {/* Sections (accordion) */}
      <div className="space-y-3" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
        {CMS_SECTIONS.map((section) => {
          const open = openSection === section.key;
          return (
            <div key={section.key} className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
              <button
                onClick={() => setOpenSection(open ? '' : section.key)}
                className="w-full flex items-center justify-between px-5 py-4 text-start"
              >
                <span className={`${sectionTitleCls} text-[#2B2B2B]`}>{section.title}</span>
                <ChevronDown
                  size={18}
                  className={`text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
                />
              </button>
              {open && (
                <div className="px-5 pb-5 space-y-4 border-t border-gray-50 pt-4">
                  {section.fields.map((f) => (
                    <FieldRow
                      key={f.path}
                      field={f}
                      value={valueFor(f.path)}
                      placeholder={defaultFor(f.path)}
                      overridden={isOverridden(f.path)}
                      onChange={(v) => update(f.path, v)}
                      onReset={() => resetField(f.path)}
                    />
                  ))}
                  {section.arrays?.map((arr) => (
                    <ArrayBlock
                      key={arr.path}
                      arr={arr}
                      count={
                        (getPath(defaults?.[locale], arr.path) as unknown[] | undefined)?.length ?? 0
                      }
                      valueFor={valueFor}
                      defaultFor={defaultFor}
                      isOverridden={isOverridden}
                      update={update}
                      resetField={resetField}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Sticky save bar */}
      <div className="fixed bottom-0 inset-x-0 z-40 bg-white/90 backdrop-blur border-t border-gray-100">
        <div className="max-w-4xl mx-auto px-6 py-3 flex items-center justify-between gap-3">
          <span className="text-sm text-gray-500">
            {savedAt ? (
              <span className="flex items-center gap-1.5 text-emerald-600">
                <Check size={16} /> تم الحفظ — التغييرات ظاهرة الآن على الصفحة
              </span>
            ) : (
              `تعديلات غير محفوظة: ${changeCount.ar + changeCount.en} حقل`
            )}
          </span>
          <button
            onClick={save}
            disabled={saving}
            className={`flex items-center gap-2 px-6 py-2.5 bg-[var(--viora-primary)] text-white rounded-xl hover:bg-[var(--viora-primary-dark)] disabled:opacity-60 ${buttonCls}`}
          >
            {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
            حفظ التغييرات
          </button>
        </div>
      </div>
    </div>
  );
}

function ArrayBlock({
  arr,
  count,
  valueFor,
  defaultFor,
  isOverridden,
  update,
  resetField,
}: {
  arr: CmsArray;
  count: number;
  valueFor: (p: string) => string;
  defaultFor: (p: string) => string;
  isOverridden: (p: string) => boolean;
  update: (p: string, v: string) => void;
  resetField: (p: string) => void;
}) {
  return (
    <div className="border border-gray-100 rounded-xl p-4 bg-gray-50/50">
      <p className={`${cardTitleCls} text-gray-700 mb-3`}>{arr.title}</p>
      <div className="space-y-4">
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="bg-white border border-gray-100 rounded-lg p-3 space-y-3">
            <p className={metaCls}>عنصر {i + 1}</p>
            {arr.itemFields.map((f) => {
              const fullPath = `${arr.path}[${i}].${f.path}`;
              return (
                <FieldRow
                  key={fullPath}
                  field={{ ...f, path: fullPath }}
                  value={valueFor(fullPath)}
                  placeholder={defaultFor(fullPath)}
                  overridden={isOverridden(fullPath)}
                  onChange={(v) => update(fullPath, v)}
                  onReset={() => resetField(fullPath)}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function FieldRow({
  field,
  value,
  placeholder,
  overridden,
  onChange,
  onReset,
}: {
  field: CmsField;
  value: string;
  placeholder: string;
  overridden: boolean;
  onChange: (v: string) => void;
  onReset: () => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className={`${labelCls} text-gray-500`}>{field.label}</label>
        {overridden && (
          <button
            onClick={onReset}
            className="flex items-center gap-1 text-xs text-gray-400 hover:text-red-500"
          >
            <RotateCcw size={12} /> افتراضي
          </button>
        )}
      </div>
      {field.kind === 'textarea' ? (
        <textarea
          rows={3}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={inputCls(overridden)}
        />
      ) : (
        <input
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={inputCls(overridden)}
        />
      )}
    </div>
  );
}

function inputCls(overridden: boolean): string {
  return `w-full px-3 py-2 bg-white border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50 ${
    overridden ? 'border-[#C49A6C]/60' : 'border-gray-200'
  }`;
}

/** Immutably remove a value at `path`, pruning now-empty parent objects. */
function unsetPath(root: Record<string, unknown>, path: string): Record<string, unknown> {
  const segs = path.split(/\.|\[|\]/).filter(Boolean);
  const clone: Record<string, unknown> = JSON.parse(JSON.stringify(root ?? {}));
  const stack: Record<string, unknown>[] = [clone];
  let cur: Record<string, unknown> = clone;
  for (let i = 0; i < segs.length - 1; i++) {
    const next = cur[segs[i]];
    if (next == null || typeof next !== 'object') return clone;
    cur = next as Record<string, unknown>;
    stack.push(cur);
  }
  delete cur[segs[segs.length - 1]];
  // Prune empty objects/arrays back up the chain.
  for (let i = stack.length - 1; i > 0; i--) {
    const node = stack[i];
    const isEmpty =
      Array.isArray(node)
        ? (node as unknown[]).every((x) => x == null || (typeof x === 'object' && Object.keys(x).length === 0))
        : Object.keys(node).length === 0;
    if (isEmpty) delete (stack[i - 1] as Record<string, unknown>)[segs[i - 1]];
    else break;
  }
  return clone;
}

export default function LandingCmsPage() {
  return (
    <RouteGuard>
      <LandingCmsContent />
    </RouteGuard>
  );
}
