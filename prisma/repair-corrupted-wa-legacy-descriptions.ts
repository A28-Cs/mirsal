// VIORA — one-off repair for the `adoptLegacyRows()` bug in
// src/lib/messages/whatsapp-case-templates.ts.
//
// That function used to append " (استُبدلت بـ <targetId>)" onto a legacy
// AutomationRule's `description` on EVERY call, with no check for whether it
// had already done so. Since the legacy row's id never starts with `sys_`,
// it kept matching the same query forever, so the marker piled up on itself
// every time the WhatsApp templates settings page (or anything else calling
// getWhatsAppCaseTemplates) loaded — producing a description hundreds of
// copies of the same marker long. The code path is now idempotent (it skips
// the update once the marker is present), but that fix does nothing for rows
// that are ALREADY corrupted — this script finds and repairs those.
//
// For each corrupted row: strips every marker occurrence out of the
// description, then re-appends exactly ONE marker (using the target id from
// the last occurrence, i.e. the most recently-adopted target). Also makes
// sure the row is disabled, matching what adoptLegacyRows always intended.
//
// Defaults to a DRY RUN (prints what it would change, writes nothing).
// Run with --apply to actually write the changes.
//
// Usage:
//   npx tsx --env-file=.env prisma/repair-corrupted-wa-legacy-descriptions.ts
//   npx tsx --env-file=.env prisma/repair-corrupted-wa-legacy-descriptions.ts --apply
//
// Against production, point DATABASE_URL at the production database (e.g.
// via `--env-file=.env.production` or an inline DATABASE_URL=... prefix)
// instead of the default local .env.

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const MARKER_RE = /\s*\(استُبدلت بـ ([^)]+)\)/g;

async function main() {
  const apply = process.argv.includes('--apply');

  const rows = await prisma.automationRule.findMany({
    where: { description: { contains: 'استُبدلت بـ' } },
  });

  if (rows.length === 0) {
    console.log('No corrupted rows found — nothing to do.');
    await prisma.$disconnect();
    return;
  }

  console.log(`Found ${rows.length} row(s) carrying the corruption marker.\n`);

  for (const row of rows) {
    const desc = row.description ?? '';
    const matches = [...desc.matchAll(MARKER_RE)];
    if (matches.length === 0) continue;

    const target = matches[matches.length - 1][1]; // most recently-adopted target id
    const base = desc.replace(MARKER_RE, '').trim();
    const clean = `${base} (استُبدلت بـ ${target})`.trim();

    console.log(`--- ${row.id} (${row.name}) ---`);
    console.log(`  marker occurrences: ${matches.length}`);
    console.log(`  description length: ${desc.length} -> ${clean.length}`);
    console.log(`  cleaned description: ${clean}`);
    console.log(`  enabled: ${row.enabled} -> false`);

    if (apply) {
      await prisma.automationRule.update({
        where: { id: row.id },
        data: { description: clean, enabled: false },
      });
      console.log('  ✔ updated');
    }
    console.log();
  }

  if (!apply) {
    console.log('Dry run only — no changes written. Re-run with --apply to write changes.');
  } else {
    console.log('Done.');
  }

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
