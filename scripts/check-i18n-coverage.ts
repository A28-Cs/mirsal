/**
 * VIORA — i18n coverage checker.
 *
 * Fails when a user-visible Arabic string has no entry in the AR→EN dictionary,
 * i.e. when it would render in Arabic for a user who chose English. See
 * `i18n-coverage-core.ts` for why the dictionary keys are the Arabic strings.
 *
 * Run:  npm run audit:i18n              — fail only on regressions (baseline)
 *       npm run audit:i18n -- --strict  — full worklist, baseline ignored
 *       npm run audit:i18n -- --update-baseline
 *       npm run audit:i18n -- --json <path>   — write every gap for tooling
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  scanProject, findingId, HARD_TIERS, type I18nFinding, type Tier,
} from './i18n-coverage-core';

const ROOT = join(__dirname, '..');
const BASELINE = join(ROOT, 'scripts', 'i18n-coverage-baseline.json');

const args = process.argv.slice(2);
const strict = args.includes('--strict');
const updateBaseline = args.includes('--update-baseline');
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;

function loadBaseline(): Set<string> {
  if (!existsSync(BASELINE)) return new Set();
  return new Set(JSON.parse(readFileSync(BASELINE, 'utf8')) as string[]);
}

function report(title: string, items: I18nFinding[], limit = 60): void {
  if (items.length === 0) return;
  console.log(`\n${title} (${items.length}):\n`);
  for (const f of items.slice(0, limit)) {
    const flag = f.dynamic ? ' [dynamic]' : '';
    console.log(`  ${f.file}:${f.line}  [${f.tier}]${flag}  ${f.key}`);
  }
  if (items.length > limit) console.log(`  … ${items.length - limit} more`);
}

function main(): void {
  const { files, findings, missing, covered } = scanProject(ROOT);
  const hard = (f: I18nFinding): boolean => HARD_TIERS.includes(f.tier);

  const byTier = new Map<Tier, number>();
  for (const f of findings) byTier.set(f.tier, (byTier.get(f.tier) ?? 0) + 1);

  console.log(`scanned ${files} file(s) — ${findings.length} Arabic UI string(s), ${covered} covered`);
  console.log(
    '  by tier: ' +
      [...byTier.entries()].map(([t, n]) => `${t}=${n}`).join(', '),
  );

  const missingHard = missing.filter(hard);
  const missingSoft = missing.filter((f) => !hard(f));

  if (jsonOut) {
    writeFileSync(jsonOut, JSON.stringify(missing, null, 2) + '\n', 'utf8');
    console.log(`\n📄 ${missing.length} gap(s) written to ${jsonOut}`);
  }

  if (updateBaseline) {
    const ids = [...new Set(missingHard.map(findingId))].sort();
    writeFileSync(BASELINE, JSON.stringify(ids, null, 2) + '\n', 'utf8');
    console.log(`\n✅ baseline written: ${ids.length} known gap(s) — ${BASELINE}`);
    process.exit(0);
  }

  const baseline = strict ? new Set<string>() : loadBaseline();
  const fresh = missingHard.filter((f) => !baseline.has(findingId(f)));

  report('⚠️  advisory — label/description strings with no translation', missingSoft, 25);

  const dynamic = fresh.filter((f) => f.dynamic);
  if (dynamic.length > 0) {
    console.log(
      '\nNote: [dynamic] strings come from template literals. A `#` pattern entry\n' +
      'only matches at runtime when the interpolated value is digits — for names\n' +
      'and other text, split the sentence in JSX so the static parts become their\n' +
      'own text nodes.',
    );
  }

  if (fresh.length === 0) {
    const known = missingHard.length - fresh.length;
    console.log(
      `\n✅ NO NEW i18n GAPS — every user-visible Arabic string is translatable` +
        (known > 0 ? ` (${known} pre-existing gap(s) in the baseline).` : '.'),
    );
    process.exit(0);
  }

  report(
    strict
      ? '❌ Arabic UI strings with no English translation'
      : '❌ NEW Arabic UI strings with no English translation',
    fresh,
  );
  console.log(
    '\nFix: add the Arabic string as a key in src/lib/i18n/ar-en-c.ts with its\n' +
    'English value — or annotate the line with `// i18n-ignore` if it never renders.',
  );
  process.exit(1);
}

main();
