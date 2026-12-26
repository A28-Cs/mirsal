/**
 * VIORA — physical directional-class report.
 *
 * The app was authored right-to-left, so spacing and positioning were written
 * with physical Tailwind utilities (`mr-`, `pl-`, `left-`, `border-r`). Those
 * do not mirror: in English the page flips to LTR and every one of them lands
 * on the wrong side. The logical equivalents (`me-`, `ps-`, `end-`,
 * `border-e`) follow `<html dir>` and are correct in both.
 *
 * Report-only — it never fails a build. Some physical uses are deliberate
 * (decorative art, chart internals, anything symmetric), which is exactly why
 * the conversion is reviewed per file rather than applied blindly.
 *
 * Run: npx tsx scripts/audit-directional-classes.ts [--by-file]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'src');

/**
 * Physical → logical. In an RTL-authored layout the physical RIGHT is the
 * inline START, so `mr-` becomes `ms-`, not `me-`.
 */
const MAP: Array<[RegExp, string]> = [
  [/\bmr-([\w.[\]/-]+)/g, 'ms-$1'],
  [/\bml-([\w.[\]/-]+)/g, 'me-$1'],
  [/\bpr-([\w.[\]/-]+)/g, 'ps-$1'],
  [/\bpl-([\w.[\]/-]+)/g, 'pe-$1'],
  [/\bright-([\w.[\]/-]+)/g, 'start-$1'],
  [/\bleft-([\w.[\]/-]+)/g, 'end-$1'],
  [/\bborder-r\b/g, 'border-s'],
  [/\bborder-l\b/g, 'border-e'],
  [/\btext-right\b/g, 'text-start'],
  [/\btext-left\b/g, 'text-end'],
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next') continue;
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(entry)) out.push(p);
  }
  return out;
}

interface Hit { file: string; line: number; from: string; to: string; text: string }

const hits: Hit[] = [];

for (const abs of walk(SRC)) {
  const rel = relative(ROOT, abs).replace(/\\/g, '/');
  readFileSync(abs, 'utf8').split('\n').forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
    for (const [re, to] of MAP) {
      re.lastIndex = 0;
      const m = re.exec(line);
      if (!m) continue;
      hits.push({
        file: rel, line: i + 1, from: m[0],
        to: m[0].replace(re, to),
        text: trimmed.slice(0, 110),
      });
    }
  });
}

const byFile = new Map<string, number>();
for (const h of hits) byFile.set(h.file, (byFile.get(h.file) ?? 0) + 1);

console.log(`${hits.length} physical directional class(es) in ${byFile.size} file(s)\n`);

if (process.argv.includes('--by-file')) {
  for (const [file, n] of [...byFile.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(n).padStart(3)}  ${file}`);
  }
} else {
  for (const h of hits) {
    console.log(`  ${h.file}:${h.line}  ${h.from} → ${h.to}`);
  }
}
