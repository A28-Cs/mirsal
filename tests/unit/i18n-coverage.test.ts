/**
 * VIORA — i18n coverage gate.
 *
 * The English UI is produced by swapping rendered Arabic strings against the
 * AR→EN dictionary (src/lib/i18n/auto-translate.ts), so a new Arabic literal
 * with no dictionary entry renders in Arabic for English users — silently, with
 * no build error. This test is the gate: it fails on gaps that are not in
 * `scripts/i18n-coverage-baseline.json`.
 *
 * The baseline that held the pre-existing gaps is gone — the copy pass closed
 * every one of them — so this is now absolute: any user-visible Arabic string
 * without an English translation fails the build.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { scanProject, findingId, HARD_TIERS } from '../../scripts/i18n-coverage-core';

const ROOT = join(__dirname, '..', '..');
const BASELINE = join(ROOT, 'scripts', 'i18n-coverage-baseline.json');

describe('i18n coverage', () => {
  it('every new user-visible Arabic string has an English translation', () => {
    const baseline: Set<string> = existsSync(BASELINE)
      ? new Set(JSON.parse(readFileSync(BASELINE, 'utf8')) as string[])
      : new Set();

    const { missing } = scanProject(ROOT);
    const fresh = missing
      .filter((f) => HARD_TIERS.includes(f.tier))
      .filter((f) => !baseline.has(findingId(f)))
      .map((f) => `${f.file}:${f.line}  ${f.key}`);

    expect(
      fresh,
      'Arabic UI strings with no entry in src/lib/i18n/ar-en-*.ts.\n' +
        'Add the string as a dictionary key with its English value, or mark the\n' +
        'line `// i18n-ignore` when it never renders. Run: npm run audit:i18n',
    ).toEqual([]);
  }, 60_000);

  it('the baseline only lists gaps that still exist', () => {
    if (!existsSync(BASELINE)) return;
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as string[];
    const { missing } = scanProject(ROOT);
    const live = new Set(missing.map(findingId));
    const stale = baseline.filter((id) => !live.has(id));

    expect(
      stale,
      'These baseline entries are fixed or gone. Run: npm run audit:i18n -- --update-baseline',
    ).toEqual([]);
  }, 60_000);
});
