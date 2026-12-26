// VIORA — Scheduled automation runner (cron)
//   GET/POST /api/automations/cron  -> evaluate time-based rules
//
// Time-based triggers (before_checkin / before_checkout) can't fire from a user
// action — they need a scheduler to poll. This endpoint is meant to be hit on a
// schedule (e.g. Cloudflare Cron Trigger every 15 min, or an external cron).
//
// For each enabled scheduled rule it finds bookings whose check-in/out falls
// inside the rule's "fire window" right now, and runs the rule once per booking
// (idempotency guarded by an AutomationLog existence check for that rule+booking
// within the window).
//
// Authorization: set CRON_SECRET, then pass it either as `?secret=...` or as
// `Authorization: Bearer <secret>` — the latter is the header Vercel Cron
// sends, so the scheduled entry in vercel.json authenticates without putting
// the secret in a URL (and therefore in access logs).

import { prisma } from '@/lib/prisma';
import { mapBooking } from '@/lib/data/mappers';
import { ok, fail, handle } from '@/lib/data/api-helpers';
import { runAutomation } from '@/lib/automation/engine';
import { isProductionRuntime } from '@/lib/settings/app-settings';

export const dynamic = 'force-dynamic';

const HOUR_MS = 3_600_000;

async function handler(req: Request) {
  return handle(async () => {
    const url = new URL(req.url);
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      // Fail closed in production: this endpoint is `machine: 'cron'`, so the
      // proxy skips auth entirely and a deployment that simply forgot the env
      // var would let anyone drive the automation engine — including any
      // enabled send_payment_link rule. Dev without a secret keeps working.
      if (isProductionRuntime()) return fail('cron_secret_not_configured', 503);
    } else {
      const bearer = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
      if (url.searchParams.get('secret') !== secret && bearer !== secret) {
        return fail('unauthorized', 401);
      }
    }

    // Window tolerance: how wide a slice of time counts as "now" (default 30m).
    const windowMin = Number(url.searchParams.get('windowMin') || '30');
    const windowMs = windowMin * 60_000;
    const now = Date.now();

    const rules = await prisma.automationRule.findMany({
      where: {
        enabled: true,
        trigger: { in: ['before_checkin', 'before_checkout'] },
      },
    });

    let fired = 0;
    const ranRules: { rule: string; bookings: number }[] = [];

    for (const rule of rules) {
      const offsetH = rule.offsetHours ?? 0;
      // The target instant we want to fire at = event time - offset.
      // So we look for events whose (eventTime - offset) is within [now-w, now+w].
      const lo = new Date(now - windowMs + offsetH * HOUR_MS);
      const hi = new Date(now + windowMs + offsetH * HOUR_MS);

      const dateField = rule.trigger === 'before_checkin' ? 'checkIn' : 'checkOut';
      const bookings = await prisma.booking.findMany({
        where: {
          status: { in: ['confirmed', 'checked_in'] },
          [dateField]: { gte: lo, lte: hi },
        },
      });

      let ruleFired = 0;
      for (const b of bookings) {
        // Idempotency: skip if this rule already ran for this booking recently.
        const already = await prisma.automationLog.findFirst({
          where: {
            ruleId: rule.id,
            bookingId: b.id,
            createdAt: { gte: new Date(now - 24 * HOUR_MS) },
          },
        });
        if (already) continue;

        const n = await runAutomation(rule.trigger, mapBooking(b), { ruleId: rule.id });
        if (n > 0) {
          ruleFired++;
          fired++;
        }
      }
      if (ruleFired > 0) ranRules.push({ rule: rule.name, bookings: ruleFired });
    }

    return ok({ fired, rules: ranRules, checkedRules: rules.length });
  });
}

export const GET = handler;
export const POST = handler;
