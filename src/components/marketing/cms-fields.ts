// VIORA — landing CMS field map
//
// Declarative description of every editable text field on the landing page.
// The editor renders straight from this list, so adding a new editable field
// is a one-line change here. `path` is a dot/bracket path into a
// MarketingContent object (e.g. "hero.title1", "features.items[0].title").
//
// Keeping this separate from the page component lets both the editor and any
// future preview reuse the exact same field definitions.

export type CmsFieldKind = 'text' | 'textarea';

export interface CmsField {
  path: string;
  label: string;
  kind: CmsFieldKind;
}

export interface CmsSection {
  key: string;
  title: string;
  /** Static fields directly under the section. */
  fields: CmsField[];
  /** Repeated item arrays (e.g. features.items, faq.items). */
  arrays?: CmsArray[];
}

export interface CmsArray {
  /** Path to the array, e.g. "features.items". */
  path: string;
  title: string;
  /** Fields rendered per array item (relative to the item). */
  itemFields: CmsField[];
}

export const CMS_SECTIONS: CmsSection[] = [
  {
    key: 'nav',
    title: 'الشريط العلوي',
    fields: [
      { path: 'nav.home', label: 'رابط: الرئيسية', kind: 'text' },
      { path: 'nav.about', label: 'رابط: من نحن', kind: 'text' },
      { path: 'nav.services', label: 'رابط: الخدمات', kind: 'text' },
      { path: 'nav.features', label: 'رابط: المزايا', kind: 'text' },
      { path: 'nav.app', label: 'رابط: التطبيق', kind: 'text' },
      { path: 'nav.packages', label: 'رابط: الباقات', kind: 'text' },
      { path: 'nav.faq', label: 'رابط: الأسئلة الشائعة', kind: 'text' },
      { path: 'nav.contact', label: 'رابط: تواصل معنا', kind: 'text' },
      { path: 'nav.login', label: 'زر: دخول', kind: 'text' },
      { path: 'nav.cta', label: 'زر: ابدأ الآن', kind: 'text' },
    ],
  },
  {
    key: 'hero',
    title: 'القسم الرئيسي (Hero)',
    fields: [
      { path: 'hero.badge', label: 'الشارة العلوية', kind: 'text' },
      { path: 'hero.title1', label: 'العنوان — السطر الأول', kind: 'text' },
      { path: 'hero.title2', label: 'العنوان — السطر الثاني', kind: 'text' },
      { path: 'hero.subtitle', label: 'النص التعريفي', kind: 'textarea' },
      { path: 'hero.ctaPrimary', label: 'الزر الأساسي', kind: 'text' },
      { path: 'hero.ctaSecondary', label: 'الزر الثانوي', kind: 'text' },
    ],
    arrays: [
      {
        path: 'hero.stats',
        title: 'الأرقام (الإحصائيات)',
        itemFields: [
          { path: 'value', label: 'القيمة', kind: 'text' },
          { path: 'label', label: 'الوصف', kind: 'text' },
        ],
      },
    ],
  },
  {
    key: 'why',
    title: 'لماذا VIORA',
    fields: [
      { path: 'why.eyebrow', label: 'العنوان الصغير', kind: 'text' },
      { path: 'why.title', label: 'العنوان', kind: 'text' },
      { path: 'why.subtitle', label: 'النص', kind: 'textarea' },
    ],
    arrays: [
      {
        path: 'why.items',
        title: 'البطاقات',
        itemFields: [
          { path: 'title', label: 'العنوان', kind: 'text' },
          { path: 'desc', label: 'الوصف', kind: 'textarea' },
        ],
      },
    ],
  },
  {
    key: 'features',
    title: 'المزايا',
    fields: [
      { path: 'features.eyebrow', label: 'العنوان الصغير', kind: 'text' },
      { path: 'features.title', label: 'العنوان', kind: 'text' },
      { path: 'features.subtitle', label: 'النص', kind: 'textarea' },
    ],
    arrays: [
      {
        path: 'features.items',
        title: 'بطاقات المزايا',
        itemFields: [
          { path: 'title', label: 'العنوان', kind: 'text' },
          { path: 'desc', label: 'الوصف', kind: 'textarea' },
        ],
      },
    ],
  },
  {
    key: 'how',
    title: 'آلية العمل',
    fields: [
      { path: 'how.eyebrow', label: 'العنوان الصغير', kind: 'text' },
      { path: 'how.title', label: 'العنوان', kind: 'text' },
      { path: 'how.subtitle', label: 'النص', kind: 'textarea' },
    ],
    arrays: [
      {
        path: 'how.steps',
        title: 'الخطوات',
        itemFields: [
          { path: 'title', label: 'العنوان', kind: 'text' },
          { path: 'desc', label: 'الوصف', kind: 'textarea' },
        ],
      },
    ],
  },
  {
    key: 'integrations',
    title: 'التكاملات',
    fields: [
      { path: 'integrations.eyebrow', label: 'العنوان الصغير', kind: 'text' },
      { path: 'integrations.title', label: 'العنوان', kind: 'text' },
      { path: 'integrations.subtitle', label: 'النص', kind: 'textarea' },
      { path: 'integrations.note', label: 'ملاحظة', kind: 'textarea' },
    ],
  },
  {
    key: 'screens',
    title: 'لقطات الشاشة',
    fields: [
      { path: 'screens.eyebrow', label: 'العنوان الصغير', kind: 'text' },
      { path: 'screens.title', label: 'العنوان', kind: 'text' },
      { path: 'screens.subtitle', label: 'النص', kind: 'textarea' },
      { path: 'screens.captionDashboard', label: 'تعليق: لوحة التحكم', kind: 'text' },
      { path: 'screens.captionMobile', label: 'تعليق: الجوال', kind: 'text' },
    ],
  },
  {
    key: 'testimonials',
    title: 'آراء العملاء',
    fields: [
      { path: 'testimonials.eyebrow', label: 'العنوان الصغير', kind: 'text' },
      { path: 'testimonials.title', label: 'العنوان', kind: 'text' },
      { path: 'testimonials.subtitle', label: 'النص', kind: 'textarea' },
      { path: 'testimonials.placeholder', label: 'نص العنصر النائب', kind: 'textarea' },
    ],
  },
  {
    key: 'licenses',
    title: 'التراخيص والاعتمادات',
    fields: [
      { path: 'licenses.eyebrow', label: 'العنوان الصغير', kind: 'text' },
      { path: 'licenses.title', label: 'العنوان', kind: 'text' },
      { path: 'licenses.subtitle', label: 'النص', kind: 'textarea' },
      { path: 'licenses.placeholder', label: 'نص العنصر النائب', kind: 'textarea' },
    ],
  },
  {
    key: 'faq',
    title: 'الأسئلة الشائعة',
    fields: [
      { path: 'faq.eyebrow', label: 'العنوان الصغير', kind: 'text' },
      { path: 'faq.title', label: 'العنوان', kind: 'text' },
      { path: 'faq.subtitle', label: 'النص', kind: 'textarea' },
    ],
    arrays: [
      {
        path: 'faq.items',
        title: 'الأسئلة',
        itemFields: [
          { path: 'q', label: 'السؤال', kind: 'text' },
          { path: 'a', label: 'الإجابة', kind: 'textarea' },
        ],
      },
    ],
  },
  {
    key: 'cta',
    title: 'الدعوة النهائية (CTA)',
    fields: [
      { path: 'cta.title', label: 'العنوان', kind: 'text' },
      { path: 'cta.subtitle', label: 'النص', kind: 'textarea' },
      { path: 'cta.button', label: 'الزر', kind: 'text' },
    ],
  },
  {
    key: 'footer',
    title: 'التذييل',
    fields: [
      { path: 'footer.tagline', label: 'الوصف', kind: 'textarea' },
      { path: 'footer.platform', label: 'عنوان: المنصة', kind: 'text' },
      { path: 'footer.account', label: 'عنوان: الحساب', kind: 'text' },
      { path: 'footer.contactTitle', label: 'عنوان: تواصل', kind: 'text' },
      { path: 'footer.location', label: 'الموقع', kind: 'text' },
      { path: 'footer.email', label: 'البريد الإلكتروني', kind: 'text' },
      { path: 'footer.rights', label: 'حقوق النشر', kind: 'text' },
    ],
  },
];

// ---- tiny path get/set helpers (support "a.b[0].c") ----

type AnyObj = Record<string, unknown>;

function tokens(path: string): (string | number)[] {
  const out: (string | number)[] = [];
  for (const seg of path.split('.')) {
    const m = seg.match(/^([^[]+)((\[\d+\])*)$/);
    if (!m) {
      out.push(seg);
      continue;
    }
    out.push(m[1]);
    const idx = m[2].match(/\d+/g);
    if (idx) for (const n of idx) out.push(Number(n));
  }
  return out;
}

export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const tk of tokens(path)) {
    if (cur == null) return undefined;
    cur = (cur as AnyObj)[tk as string];
  }
  return cur;
}

/** Immutably set `value` at `path`, creating intermediate objects/arrays. */
export function setPath<T extends AnyObj>(root: T, path: string, value: unknown): T {
  const tks = tokens(path);
  const clone: AnyObj = Array.isArray(root) ? [...(root as unknown[])] as unknown as AnyObj : { ...root };
  let cur: AnyObj = clone;
  for (let i = 0; i < tks.length - 1; i++) {
    const tk = tks[i];
    const next = tks[i + 1];
    const existing = cur[tk as string];
    const copy = Array.isArray(existing)
      ? [...(existing as unknown[])]
      : existing && typeof existing === 'object'
        ? { ...(existing as AnyObj) }
        : typeof next === 'number'
          ? []
          : {};
    cur[tk as string] = copy;
    cur = copy as AnyObj;
  }
  cur[tks[tks.length - 1] as string] = value;
  return clone as T;
}
