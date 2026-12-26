// VIORA — /packages default plan content.
//
// These are the code DEFAULTS shown when the `plans` table has no visible
// rows for an audience (fresh install, DB hiccup, etc). Once the admin
// manages plans at /(dashboard)/plans, `getPlansContent()` in
// `@/lib/data/plans` serves the DB rows instead — see that file for the
// merge logic. Mirrors the code-default + DB-override pattern already used
// by `@/components/marketing/content.ts` / `@/lib/data/site-content.ts`.

export type Bilingual = { ar: string; en: string };
export const pick = (v: Bilingual, isRtl: boolean) => (isRtl ? v.ar : v.en);

export type PlanAudience = 'cleaning' | 'operator' | 'maintenance';

export type Plan = {
  name: Bilingual;
  price: Bilingual;
  tag: Bilingual;
  features: Bilingual[];
  highlighted?: boolean;
};

// Same 3-tier lineup (from the client's pricing spec) reused across all
// three audiences — see plan notes for why they're intentionally identical.
const CLEANING_TIERS: Plan[] = [
  {
    name: { ar: '🥉 الأساسية', en: 'Starter 🥉' },
    price: { ar: '٢٥', en: '25' },
    tag: { ar: 'لشركات النظافة الجديدة — كل شيء تحتاجه للبدء', en: 'For new cleaning companies — everything you need to get started' },
    features: [
      { ar: 'استقبال المهام تلقائياً', en: 'Automatic task receipt' },
      { ar: 'متابعة حالة كل مهمة لحظة بلحظة', en: 'Real-time status for every task' },
      { ar: 'صور قبل وبعد التنظيف', en: 'Before/after cleaning photos' },
      { ar: 'قائمة فحص Checklist', en: 'Checklist for every task' },
      { ar: 'اعتماد المهمة من المشرف أو العميل مباشرة', en: 'Approval from supervisor or client directly' },
      { ar: 'عرض الوحدات المطلوب تنظيفها', en: 'View all units that need cleaning' },
      { ar: 'تنبيهات فورية بالمهام الجديدة', en: 'Instant alerts for new tasks' },
      { ar: 'تطبيق iOS و Android', en: 'iOS & Android app' },
    ],
  },
  {
    name: { ar: '✦ النمو', en: 'VIORA+ ✦' },
    price: { ar: '٤٩', en: '49' },
    tag: { ar: 'لشركات تدير فرق نظافة وتريد تحكم أوسع', en: 'For companies managing cleaning teams who want broader control' },
    highlighted: true,
    features: [
      { ar: 'كل مزايا Starter كاملة', en: 'Everything in Starter' },
      { ar: 'توزيع المهام بضغطة زر', en: 'Distribute tasks with one tap' },
      { ar: 'جدولة يومية وأسبوعية', en: 'Daily and weekly scheduling' },
      { ar: 'حساب خاص لكل عامل', en: 'A dedicated account for every worker' },
      { ar: 'قياس سرعة الإنجاز', en: 'Measure completion speed' },
      { ar: 'عدد المهام يومياً وشهرياً', en: 'Daily and monthly task counts' },
      { ar: 'نسبة الالتزام بالمواعيد', en: 'On-time completion rate' },
      { ar: 'ملاحظات فنية على كل عملية', en: 'Technical notes on every job' },
    ],
  },
  {
    name: { ar: '💎 الاحترافية', en: 'Professional 💎' },
    price: { ar: '٦٩', en: '69' },
    tag: { ar: 'للشركات الكبيرة متعددة الفرق والعقارات', en: 'For large companies with multiple teams and properties' },
    features: [
      { ar: 'كل مزايا VIORA+ كاملة', en: 'Everything in VIORA+' },
      { ar: 'متوسط وقت إنجاز المهمة', en: 'Average task completion time' },
      { ar: 'تقارير أداء الشركة والموظفين', en: 'Company & staff performance reports' },
      { ar: 'سجل كامل لجميع المهام', en: 'Full log of every task' },
      { ar: 'إدارة كل العقارات والعملاء', en: 'Manage all properties & clients' },
      { ar: 'إشعارات وتذكيرات متقدمة', en: 'Advanced notifications & reminders' },
      { ar: 'احتساب المستحقات تلقائياً', en: 'Automatic payout calculation' },
      { ar: 'دعم أولوية + مدير حساب', en: 'Priority support + account manager' },
    ],
  },
];

// Maintenance tiers reuse the exact same lineup (name/price/features) as
// cleaning/operator for now — the client's pricing spec only defines one
// 25/49/69 SAR set today. See the plan doc for why this is intentional and
// temporary.
export const DEFAULT_PLANS: Record<PlanAudience, Plan[]> = {
  cleaning: CLEANING_TIERS,
  operator: CLEANING_TIERS,
  maintenance: CLEANING_TIERS,
};

/* ----------------- Bulk / volume discounts (packages page) ----------------- */

export type DiscountTier = { range: Bilingual; label: Bilingual; desc: Bilingual; highlighted?: boolean };

export const DISCOUNTS_CONTENT = {
  eyebrow: { ar: 'خصومات الجملة', en: 'Bulk discounts' },
  title: { ar: 'لعدد أكبر من الشقق', en: 'For a larger number of units' },
  subtitle: { ar: 'كل ما زاد عدد الشقق اللي تخدمها، كل ما انخفض السعر تلقائياً', en: 'The more units you serve, the more the price automatically drops' },
  footnote: { ar: 'تواصل معنا على واتساب لتفعيل خصم الجملة على حسابك', en: 'Contact us on WhatsApp to activate the bulk discount on your account' },
};

export const DISCOUNT_TIERS: DiscountTier[] = [
  { range: { ar: '1–4', en: '1–4' }, label: { ar: 'شقق — السعر الكامل', en: 'Units — full price' }, desc: { ar: 'بدون خصم — سعر الباقة المختارة', en: 'No discount — the price of your selected plan' } },
  { range: { ar: '5–15', en: '5–15' }, label: { ar: 'شقة — خصم 10%', en: 'Units — 10% off' }, desc: { ar: 'على سعر كل شقة تلقائياً', en: "Automatically applied to every unit's price" } },
  { range: { ar: '16–40', en: '16–40' }, label: { ar: 'شقة — خصم 20%', en: 'Units — 20% off' }, desc: { ar: 'على سعر كل شقة تلقائياً', en: "Automatically applied to every unit's price" } },
  { range: { ar: '+41', en: '41+' }, label: { ar: 'شقة — خصم 30%', en: 'Units — 30% off' }, desc: { ar: 'على سعر كل شقة تلقائياً + مدير حساب مخصص مجاناً', en: 'Automatically applied + a free dedicated account manager' }, highlighted: true },
];
