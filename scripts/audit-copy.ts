/**
 * VIORA — UI copy auditor.
 *
 * Enforces the wording rules in docs/UX_WRITING.md mechanically, so a review
 * never has to hunt for the same six mistakes again:
 *
 *   1. banned Arabic — spelling variants, filler, and words the glossary
 *      retired (تعذر without the shadda, جاري, داشبورد, موافق as a confirm
 *      button, تقرير الصيانة for a maintenance request …)
 *   2. banned English — translationese and terms the glossary locked out
 *      (Reservation, Kindly, "successfully", Package …)
 *   3. duplicate keys across ar-en-a/b/c — the maps merge in order, so a
 *      repeated key silently overrides the earlier translation
 *   4. unbalanced brackets inside a key or value — the signature of a
 *      sentence that was split across two dictionary entries
 *
 * Run: npm run audit:copy   (add --strict to fail on warnings too)
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { AR_EN_A } from '../src/lib/i18n/ar-en-a';
import { AR_EN_B } from '../src/lib/i18n/ar-en-b';
import { AR_EN_C } from '../src/lib/i18n/ar-en-c';

const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'src');
const strict = process.argv.includes('--strict');

interface Rule {
  /** Pattern to flag. */
  re: RegExp;
  /** What to write instead. */
  fix: string;
  /** Paths this rule does not apply to. */
  allow?: string[];
  /** Advisory only — reported, never fails the build. */
  warn?: boolean;
}

const ARABIC_RULES: Rule[] = [
  { re: /تعذر(?!ّ)/g, fix: 'تعذّر (with the shadda) — the app spells it one way' },
  // Guarded on both sides so التجاري and الجارية are not mistaken for it.
  { re: /(^|[^ء-ي])جار[يِ](?=[\s.…"'`])/g, fix: 'جارٍ — one spelling for "loading"' },
  // Anchored on an Arabic letter or diacritic so the spread operator is not
  // mistaken for an ellipsis.
  { re: /[ء-يً-ْ]\s*\.\.\./g, fix: '… (U+2026) — one ellipsis character' },
  { re: /داشبورد/g, fix: 'لوحة التحكم — no transliterations' },
  { re: /قم ب/g, fix: 'the masdar alone: «إضافة عقار», not «قم بإضافة عقار»' },
  {
    re: /الرجاء|يرجى/g,
    fix: 'a direct imperative: «أدخل اسم العقار»',
    // Outbound guest correspondence keeps the formal register.
    allow: ['src/lib/messages/', 'src/lib/auth/email.ts'],
  },
  { re: /غير صحيح/g, fix: 'غير صالح — one phrase for "invalid"' },
  { re: /هل أنت متأكد/g, fix: 'the short question: «حذف الحجز؟»' },
  { re: /تقرير الصيانة|تذكرة صيانة|تذاكر الصيانة/g, fix: 'بلاغ صيانة — تذكرة is for support only' },
  { re: /الفني\b/g, fix: 'العامل — one word for the role', warn: true },
  { re: /تصفية/g, fix: 'فلتر / الفلاتر', warn: true },
  { re: /الغاء|انشاء|اضافة|ادخل|اسناد|اغلاق/g, fix: 'the hamza form: إلغاء، إنشاء، إضافة، أدخل، إسناد، إغلاق' },
];

const ENGLISH_RULES: Rule[] = [
  { re: /\bReservations?\b/g, fix: 'Booking(s)' },
  { re: /\bKindly\b/gi, fix: 'drop it — say the action directly' },
  { re: /\bPlease note\b/gi, fix: 'drop it — state the fact' },
  { re: /\bsuccessfully\b/gi, fix: 'drop it — «Changes saved», not «saved successfully»' },
  // Anchored on a preceding letter so an `(s) => …` arrow parameter is safe.
  { re: /[a-z]\(s\)/g, fix: 'restructure so the count renders separately' },
  { re: /\bDear user\b/gi, fix: "address them by name, or don't address them" },
];

interface Finding {
  file: string;
  line: number;
  text: string;
  fix: string;
  warn: boolean;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next') continue;
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(entry)) out.push(p);
  }
  return out;
}

/** Comment lines are prose for developers, not UI copy. */
function isComment(line: string): boolean {
  const t = line.trim();
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
}

function scanSources(): Finding[] {
  const findings: Finding[] = [];
  for (const abs of walk(SRC)) {
    const rel = relative(ROOT, abs).replace(/\\/g, '/');
    const lines = readFileSync(abs, 'utf8').split('\n');
    const isDictionary = rel.startsWith('src/lib/i18n/');

    lines.forEach((line, i) => {
      if (isComment(line)) return;
      const rules = isDictionary ? [...ARABIC_RULES, ...ENGLISH_RULES] : ARABIC_RULES;
      for (const rule of rules) {
        if (rule.allow?.some((p) => rel.startsWith(p))) continue;
        rule.re.lastIndex = 0;
        const m = rule.re.exec(line);
        if (!m) continue;
        findings.push({
          file: rel, line: i + 1, text: m[0], fix: rule.fix, warn: rule.warn ?? false,
        });
      }
    });
  }
  return findings;
}

/** English values live only in the dictionaries; scan those separately. */
function scanEnglishValues(): Finding[] {
  const findings: Finding[] = [];
  const files: Array<[string, Record<string, string>]> = [
    ['src/lib/i18n/ar-en-a.ts', AR_EN_A],
    ['src/lib/i18n/ar-en-b.ts', AR_EN_B],
    ['src/lib/i18n/ar-en-c.ts', AR_EN_C],
  ];
  for (const [file, map] of files) {
    for (const value of Object.values(map)) {
      for (const rule of ENGLISH_RULES) {
        rule.re.lastIndex = 0;
        const m = rule.re.exec(value);
        if (m) {
          findings.push({ file, line: 0, text: `"${value}" → ${m[0]}`, fix: rule.fix, warn: false });
        }
      }
    }
  }
  return findings;
}

/**
 * The three maps merge in order, so a key repeated in a later file silently
 * replaces the earlier translation — a bug nothing else surfaces.
 */
function scanDuplicateKeys(): string[] {
  const seen = new Map<string, string>();
  const clashes: string[] = [];
  const files: Array<[string, Record<string, string>]> = [
    ['ar-en-a.ts', AR_EN_A],
    ['ar-en-b.ts', AR_EN_B],
    ['ar-en-c.ts', AR_EN_C],
  ];
  for (const [file, map] of files) {
    for (const [key, value] of Object.entries(map)) {
      const prior = seen.get(key);
      if (prior !== undefined && prior !== value) {
        clashes.push(`"${key}"  —  "${prior}" then "${value}" (${file} wins)`);
      }
      seen.set(key, value);
    }
  }
  return clashes;
}

/**
 * `translateString` trims a string before looking it up, so a key stored with
 * surrounding whitespace is unreachable — it renders in Arabic forever, and
 * nothing else reports it.
 */
function scanPaddedKeys(): string[] {
  const out: string[] = [];
  const files: Array<[string, Record<string, string>]> = [
    ['ar-en-a.ts', AR_EN_A],
    ['ar-en-b.ts', AR_EN_B],
    ['ar-en-c.ts', AR_EN_C],
  ];
  for (const [file, map] of files) {
    for (const key of Object.keys(map)) {
      if (key.trim() && key !== key.trim()) {
        out.push(`${file}: "${key}" — trim it, or it can never match`);
      }
    }
  }
  return out;
}

/** A stray bracket means the sentence was split across two entries. */
function scanUnbalanced(): string[] {
  const out: string[] = [];
  const pairs: Array<[string, string]> = [['(', ')'], ['«', '»'], ['[', ']']];
  for (const map of [AR_EN_A, AR_EN_B, AR_EN_C]) {
    for (const [key, value] of Object.entries(map)) {
      for (const [open, close] of pairs) {
        const balanced = (s: string) =>
          s.split(open).length === s.split(close).length;
        if (!balanced(key)) out.push(`key "${key}" has an unmatched ${open}`);
        else if (!balanced(value)) out.push(`value "${value}" has an unmatched ${open}`);
      }
    }
  }
  return out;
}

function main(): void {
  const findings = [...scanSources(), ...scanEnglishValues()];
  const errors = findings.filter((f) => !f.warn);
  const warnings = findings.filter((f) => f.warn);
  const duplicates = scanDuplicateKeys();
  const unbalanced = scanUnbalanced();
  const padded = scanPaddedKeys();

  if (warnings.length > 0) {
    console.log(`\n⚠️  ${warnings.length} advisory:\n`);
    for (const f of warnings.slice(0, 30)) {
      console.log(`  ${f.file}:${f.line}  «${f.text}» → ${f.fix}`);
    }
    if (warnings.length > 30) console.log(`  … ${warnings.length - 30} more`);
  }

  if (unbalanced.length > 0) {
    console.log(`\n⚠️  ${unbalanced.length} split-sentence dictionary entr(y/ies):\n`);
    for (const u of unbalanced.slice(0, 20)) console.log(`  ${u}`);
    if (unbalanced.length > 20) console.log(`  … ${unbalanced.length - 20} more`);
  }

  let failed = false;

  if (padded.length > 0) {
    failed = true;
    console.log(`\n❌ ${padded.length} dictionary key(s) with surrounding whitespace — unreachable at runtime:\n`);
    for (const p of padded) console.log(`  ${p}`);
  }

  if (duplicates.length > 0) {
    failed = true;
    console.log(`\n❌ ${duplicates.length} duplicate dictionary key(s) — the later file silently wins:\n`);
    for (const d of duplicates) console.log(`  ${d}`);
  }

  if (errors.length > 0) {
    failed = true;
    console.log(`\n❌ ${errors.length} copy violation(s):\n`);
    for (const f of errors.slice(0, 60)) {
      console.log(`  ${f.file}:${f.line}  «${f.text}» → ${f.fix}`);
    }
    if (errors.length > 60) console.log(`  … ${errors.length - 60} more`);
  }

  if (strict && warnings.length > 0) failed = true;

  if (!failed) {
    console.log('\n✅ COPY CLEAN — no banned wording, no duplicate keys.');
    process.exit(0);
  }
  console.log('\nSee docs/UX_WRITING.md for the rule behind each of these.');
  process.exit(1);
}

main();
