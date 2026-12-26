// VIORA — Default subscription plans seed (idempotent)
//
// Ships the default plans shown on the landing page (/packages), one set per
// audience (cleaning companies, daily-rental operators, maintenance
// companies).
// Safe to run repeatedly: each plan is upserted by a stable slug, so
// re-running never creates duplicates. We only set fields on create so the
// admin's later edits (price, features, visibility) are never clobbered.
//
// 2026-08-24: the supplier role was removed platform-wide (no supplier
// tier here anymore), and owners are never billed (the 'owner-single' tier
// is retired — see lib/api-permissions.ts COMPANY_MANAGERS). The one
// pre-existing owner-single plan row is hidden, not deleted, by the
// migration that made this change; it is deliberately NOT re-seeded here.
//
// Run with:  npx tsx prisma/seed-plans.ts

import { PrismaClient, type PlanAudience, type BillingPeriod } from '@prisma/client';

const prisma = new PrismaClient();

interface DefaultPlan {
  slug: string;
  name: string;
  description: string; // short caption shown under the name
  priceMinor: number; // halalas — ignored when isCustomPrice is true
  isCustomPrice: boolean;
  period: BillingPeriod;
  audience: PlanAudience;
  features: string[];
  maxUnits: number; // -1 = unlimited
  maxUsers: number;
  highlighted: boolean;
  sortOrder: number;
}

const DEFAULT_PLANS: DefaultPlan[] = [
  // ── شركات النظافة (cleaning) — 3 tiers, 15 SAR/unit overage beyond maxUnits ──
  {
    slug: 'cleaning-starter',
    name: '🥉 الأساسية',
    description: 'حتى وحدة واحدة',
    priceMinor: 2500,
    isCustomPrice: false,
    period: 'monthly',
    audience: 'cleaning',
    features: ['جدولة المهام', 'تتبع الحضور', 'تقارير أسبوعية', 'دعم واتساب'],
    maxUnits: 1,
    maxUsers: 5,
    highlighted: false,
    sortOrder: 1,
  },
  {
    slug: 'cleaning-growth',
    name: '✦ النمو',
    description: 'حتى 3 وحدات',
    priceMinor: 4900,
    isCustomPrice: false,
    period: 'monthly',
    audience: 'cleaning',
    features: [
      'كل مزايا الأساسية',
      'فرق غير محدودة',
      'تكامل مع المشغّلين',
      'تقييمات ذاتية',
      'لوحة أداء لحظية',
    ],
    maxUnits: 3,
    maxUsers: -1,
    highlighted: true,
    sortOrder: 2,
  },
  {
    slug: 'cleaning-professional',
    name: '💎 الاحترافية',
    description: 'حتى 5 وحدات',
    priceMinor: 6900,
    isCustomPrice: false,
    period: 'monthly',
    audience: 'cleaning',
    features: ['كل مزايا النمو', 'API مفتوح', 'تقارير مخصّصة', 'مدير حساب مخصص', 'SLA مضمون'],
    maxUnits: 5,
    maxUsers: -1,
    highlighted: false,
    sortOrder: 3,
  },

  // ── مشغّلي التأجير اليومي (operators) — 3 tiers, 15 SAR/unit overage beyond maxUnits ──
  {
    slug: 'operator-essential',
    name: '🥉 الأساسية',
    description: 'حتى وحدة واحدة',
    priceMinor: 2500,
    isCustomPrice: false,
    period: 'monthly',
    audience: 'operator',
    features: ['تقويم موحّد', 'مزامنة Airbnb / Booking', 'تسعير ديناميكي', 'تنبيهات لحظية'],
    maxUnits: 1,
    maxUsers: -1,
    highlighted: false,
    sortOrder: 1,
  },
  {
    slug: 'operator-growth',
    name: '✦ النمو',
    description: 'حتى 3 وحدات',
    priceMinor: 4900,
    isCustomPrice: false,
    period: 'monthly',
    audience: 'operator',
    features: [
      'كل مزايا الأساسية',
      'قفل ذكي',
      'أتمتة المهام التشغيلية',
      'تقارير مالية شاملة',
    ],
    maxUnits: 3,
    maxUsers: -1,
    highlighted: true,
    sortOrder: 2,
  },
  {
    slug: 'operator-enterprise',
    name: '💎 الاحترافية',
    description: 'حتى 5 وحدات',
    priceMinor: 6900,
    isCustomPrice: false,
    period: 'monthly',
    audience: 'operator',
    features: [
      'كل مزايا النمو',
      'تكامل ERP / محاسبي',
      'مدير نجاح مخصص',
      'دعم على مدار الساعة',
    ],
    maxUnits: 5,
    maxUsers: -1,
    highlighted: false,
    sortOrder: 3,
  },

  // ── شركات الصيانة (maintenance) — 3 tiers, same lineup as cleaning for now ──
  {
    slug: 'maintenance-starter',
    name: '🥉 الأساسية',
    description: 'حتى وحدة واحدة',
    priceMinor: 2500,
    isCustomPrice: false,
    period: 'monthly',
    audience: 'maintenance',
    features: ['جدولة المهام', 'تتبع الحضور', 'تقارير أسبوعية', 'دعم واتساب'],
    maxUnits: 1,
    maxUsers: 5,
    highlighted: false,
    sortOrder: 1,
  },
  {
    slug: 'maintenance-growth',
    name: '✦ النمو',
    description: 'حتى 3 وحدات',
    priceMinor: 4900,
    isCustomPrice: false,
    period: 'monthly',
    audience: 'maintenance',
    features: [
      'كل مزايا الأساسية',
      'فرق غير محدودة',
      'تكامل مع المشغّلين',
      'تقييمات ذاتية',
      'لوحة أداء لحظية',
    ],
    maxUnits: 3,
    maxUsers: -1,
    highlighted: true,
    sortOrder: 2,
  },
  {
    slug: 'maintenance-professional',
    name: '💎 الاحترافية',
    description: 'حتى 5 وحدات',
    priceMinor: 6900,
    isCustomPrice: false,
    period: 'monthly',
    audience: 'maintenance',
    features: ['كل مزايا النمو', 'API مفتوح', 'تقارير مخصّصة', 'مدير حساب مخصص', 'SLA مضمون'],
    maxUnits: 5,
    maxUsers: -1,
    highlighted: false,
    sortOrder: 3,
  },

];

async function main() {
  for (const p of DEFAULT_PLANS) {
    await prisma.plan.upsert({
      where: { slug: p.slug },
      // Only set immutable identity on update so admin edits are preserved.
      update: {},
      create: {
        slug: p.slug,
        name: p.name,
        description: p.description,
        priceMinor: p.priceMinor,
        isCustomPrice: p.isCustomPrice,
        currency: 'SAR',
        period: p.period,
        audience: p.audience,
        features: p.features,
        maxUnits: p.maxUnits,
        maxUsers: p.maxUsers,
        highlighted: p.highlighted,
        visible: true,
        sortOrder: p.sortOrder,
      },
    });
    console.log(`✓ plan upserted: ${p.slug} (${p.name})`);
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
