/**
 * VIORA — i18n coverage extraction core.
 *
 * The dashboard is authored in Arabic and the English experience is produced at
 * the DOM level by `src/lib/i18n/auto-translate.ts`, which looks each rendered
 * string up in the AR→EN dictionary. That makes the dictionary keys *the Arabic
 * source strings themselves*: rewording a label — even adding a period — orphans
 * its translation, and English silently falls back to Arabic with no build error.
 *
 * This module finds every user-visible Arabic literal in the source and reports
 * the ones the dictionary cannot serve. `check-i18n-coverage.ts` is the CLI and
 * `tests/unit/i18n-coverage.test.ts` is the CI gate.
 *
 * Membership is decided by calling the runtime's own `translateString`, so the
 * normalization (trim, digit runs → `#`) can never drift from what ships.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { translateString, TRANSLATED_ATTRS } from '../src/lib/i18n/auto-translate';

/**
 * Arabic *letters* only. The runtime's own test spans the whole Arabic block,
 * which includes ٠-٩ — so a bare "١٢" reads as Arabic there. It has no words to
 * translate, and its digits are a formatting concern, not a dictionary one.
 */
export const AR_RE = /[ء-ي]/;

export type Tier =
  | 'jsx-text'    // literal text between JSX tags
  | 'jsx-expr'    // {'…'} / {`…`} rendered as a child
  | 'jsx-attr'    // placeholder / title / aria-label / alt, or a copy prop on a component
  | 'dialog-arg'  // toast.*() / confirmDialog({…}) / alert() / confirm()
  | 'state-msg'   // setError('…') and friends — rendered as {error}
  | 'label-prop'; // label/title/description/… in a data record (warn-only)

/** Tiers that fail the build. `label-prop` is advisory — it over-matches data. */
export const HARD_TIERS: readonly Tier[] = [
  'jsx-text', 'jsx-expr', 'jsx-attr', 'dialog-arg', 'state-msg',
];

export interface I18nFinding {
  /** Repo-relative, forward slashes (so the baseline is identical on Windows and CI). */
  file: string;
  line: number;
  tier: Tier;
  /** The dictionary key this string needs — `${…}` holes rendered as `#`. */
  key: string;
  /** The literal as authored, for the report. */
  raw: string;
  /** Came from a template literal: the `#` pattern only matches digits at runtime. */
  dynamic: boolean;
}

export interface ScanResult {
  files: number;
  findings: I18nFinding[];
  missing: I18nFinding[];
  covered: number;
}

/**
 * Not scanned, and why.
 *
 * `lib/i18n` is the dictionary itself. Marketing is localized by a different,
 * genuinely bilingual mechanism (`MARKETING[locale]` in components/marketing) —
 * AutoTranslator is not mounted on those routes at all, so dictionary coverage
 * is the wrong question there.
 */
const EXCLUDED_PREFIXES = [
  'src/lib/i18n/',
  'src/components/marketing/',
  // Marketing routes (bilingual content bundles, no AutoTranslator).
  'src/app/about/', 'src/app/app/', 'src/app/contact/', 'src/app/faq/',
  'src/app/features/', 'src/app/hosts-library/', 'src/app/how-it-works/',
  'src/app/integrations/', 'src/app/packages/', 'src/app/privacy/',
  'src/app/services/', 'src/app/shop/', 'src/app/terms/', 'src/app/tutorials/',
];

/** Root-level marketing/SEO files, excluded for the same reason. */
const EXCLUDED_FILES = [
  // Landing page: carries its ar/en copy inline as `Bilingual` pairs.
  'src/components/LandingClient.tsx',
  'src/app/page.tsx',
  'src/app/not-found.tsx',
  'src/app/layout.tsx',
  'src/app/robots.ts',
  'src/app/sitemap.ts',
];

/** Object keys whose string values are usually rendered as labels (Tier 2). */
const LABEL_KEYS = new Set([
  'label', 'title', 'description', 'hint', 'placeholder', 'subtitle',
  'tooltip', 'message', 'empty', 'header', 'confirmLabel', 'cancelLabel',
]);

/**
 * Copy props on a CUSTOM component — `<StatCard label="…" />`,
 * `<SectionCard title="…" description="…" />`. React renders these as text,
 * not as DOM attributes, so they are as visible as anything between tags and
 * belong in the hard tier. On a plain DOM element the same names mean nothing,
 * which is why this only applies to capitalized tags.
 */
const COMPONENT_COPY_PROPS = new Set([
  'label', 'title', 'description', 'subtitle', 'hint', 'badge', 'message',
  'emptyText', 'confirmLabel', 'cancelLabel', 'placeholder', 'helper',
]);

/** Call targets whose text argument ends up on screen. */
const DIALOG_CALLEES = new Set(['alert', 'confirm', 'confirmDialog']);
const TOAST_METHODS = new Set(['success', 'error', 'info']);

/**
 * Setters that park a message in state for JSX to render. Validation copy lives
 * almost entirely behind these in this codebase, and it is user-visible text
 * even though the literal is nowhere near a JSX tag.
 */
const MESSAGE_SETTER_RE = /^set(Error|Err|Message|Msg|Notice|Status|Warning|Info|Success|FormError)$/;

/** Elements the runtime walker never translates. */
const SKIPPED_TAGS = new Set(['script', 'style', 'textarea']);

const ATTRS = new Set<string>(TRANSLATED_ATTRS);

export function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next') continue;
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(entry)) out.push(p);
  }
  return out;
}

export function isScanned(relPath: string): boolean {
  if (EXCLUDED_FILES.includes(relPath)) return false;
  return !EXCLUDED_PREFIXES.some((p) => relPath.startsWith(p));
}

/**
 * JSX text → the string React actually puts in the DOM: whitespace-only lines
 * are dropped and interior line breaks collapse to a single space. Sibling text
 * nodes are NOT joined — `<p>مرحباً {name} بك</p>` renders two separate text
 * nodes, each translated on its own, so each is its own dictionary key.
 */
export function jsxTextToRuntime(raw: string): string {
  const lines = raw.replace(/\r/g, '').split('\n');
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (i !== 0) line = line.replace(/^[ \t]+/, '');
    if (i !== lines.length - 1) line = line.replace(/[ \t]+$/, '');
    if (line === '') continue;
    kept.push(line);
  }
  return kept.join(' ');
}

interface Stringy {
  key: string;
  raw: string;
  dynamic: boolean;
  node: ts.Node;
}

/**
 * Pull every string an expression can evaluate to. Descends conditionals and
 * `&&`/`||`/`??` so `cond ? 'أ' : 'ب'` yields both branches.
 *
 * Template holes become `'0'`: the runtime collapses digit runs to `#`, so this
 * produces exactly the pattern key the dictionary would need.
 */
function collectStringy(node: ts.Node | undefined, out: Stringy[] = []): Stringy[] {
  if (!node) return out;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    out.push({ key: node.text, raw: node.text, dynamic: false, node });
  } else if (ts.isTemplateExpression(node)) {
    let text = node.head.text;
    let raw = node.head.text;
    for (const span of node.templateSpans) {
      text += '0' + span.literal.text;
      raw += '${…}' + span.literal.text;
    }
    out.push({ key: text, raw, dynamic: true, node });
  } else if (ts.isParenthesizedExpression(node)) {
    collectStringy(node.expression, out);
  } else if (ts.isConditionalExpression(node)) {
    collectStringy(node.whenTrue, out);
    collectStringy(node.whenFalse, out);
  } else if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (
      op === ts.SyntaxKind.AmpersandAmpersandToken ||
      op === ts.SyntaxKind.BarBarToken ||
      op === ts.SyntaxKind.QuestionQuestionToken
    ) {
      collectStringy(node.left, out);
      collectStringy(node.right, out);
    }
  } else if (ts.isJsxExpression(node)) {
    collectStringy(node.expression, out);
  }
  return out;
}

function attributeName(name: ts.JsxAttributeName): string {
  return ts.isIdentifier(name) ? name.text : name.getText();
}

function tagNameOf(node: ts.JsxElement | ts.JsxSelfClosingElement): string {
  const tag = ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName;
  return tag.getText().toLowerCase();
}

/**
 * True when this attribute's value reaches the screen: one of the four
 * attributes the runtime walker translates, or a copy prop on a custom
 * component (whose tag name is capitalized).
 */
function isCopyAttribute(node: ts.JsxAttribute): boolean {
  const name = attributeName(node.name);
  if (ATTRS.has(name)) return true;
  if (!COMPONENT_COPY_PROPS.has(name)) return false;
  const owner = node.parent?.parent;
  if (!owner || (!ts.isJsxSelfClosingElement(owner) && !ts.isJsxOpeningElement(owner))) return false;
  const tag = owner.tagName.getText();
  return /^[A-Z]/.test(tag);
}

function hasNoI18nAttr(attrs: ts.JsxAttributes): boolean {
  return attrs.properties.some(
    (p) => ts.isJsxAttribute(p) && attributeName(p.name) === 'data-no-i18n',
  );
}

/** Lines carrying `i18n-ignore`, plus the line after (comment-above form). */
function ignoredLines(src: string): Set<number> {
  const out = new Set<number>();
  src.split('\n').forEach((line, i) => {
    if (line.includes('i18n-ignore')) {
      out.add(i + 1);
      out.add(i + 2);
    }
  });
  return out;
}

export function extractFromSource(relPath: string, src: string): I18nFinding[] {
  const head = src.split('\n', 5).join('\n');
  if (head.includes('i18n-ignore-file')) return [];

  const sourceFile = ts.createSourceFile(
    relPath,
    src,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    relPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const skipLines = ignoredLines(src);
  const findings: I18nFinding[] = [];

  const lineOf = (node: ts.Node): number =>
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;

  const add = (tier: Tier, s: Stringy): void => {
    if (!AR_RE.test(s.key)) return;
    const line = lineOf(s.node);
    if (skipLines.has(line)) return;
    findings.push({
      file: relPath,
      line,
      tier,
      // Trimmed, because `translateString` trims before it looks a string up —
      // a dictionary key with surrounding whitespace can never be found. The
      // runtime re-attaches the original whitespace after translating.
      key: s.key.trim(),
      raw: s.raw,
      dynamic: s.dynamic,
    });
  };

  const visit = (node: ts.Node, suppressed: boolean): void => {
    let childrenSuppressed = suppressed;

    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attrs = ts.isJsxElement(node) ? node.openingElement.attributes : node.attributes;
      if (hasNoI18nAttr(attrs) || SKIPPED_TAGS.has(tagNameOf(node))) childrenSuppressed = true;
    }

    if (!childrenSuppressed) {
      if (ts.isJsxText(node)) {
        const key = jsxTextToRuntime(node.text);
        if (key) add('jsx-text', { key, raw: key, dynamic: false, node });
      } else if (
        ts.isJsxExpression(node) &&
        node.parent &&
        (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
      ) {
        for (const s of collectStringy(node.expression)) add('jsx-expr', s);
      } else if (ts.isJsxAttribute(node) && isCopyAttribute(node)) {
        for (const s of collectStringy(node.initializer)) add('jsx-attr', s);
      } else if (ts.isCallExpression(node)) {
        for (const s of dialogStrings(node)) add('dialog-arg', s);
        for (const s of messageSetterStrings(node)) add('state-msg', s);
      } else if (ts.isObjectLiteralExpression(node) && isConfirmRequestShape(node)) {
        for (const s of confirmRequestStrings(node)) add('dialog-arg', s);
      } else if (
        ts.isPropertyAssignment(node) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
        LABEL_KEYS.has(node.name.text)
      ) {
        for (const s of collectStringy(node.initializer)) add('label-prop', s);
      }
    }

    ts.forEachChild(node, (child) => visit(child, childrenSuppressed));
  };

  visit(sourceFile, false);
  return findings;
}

/** Copy fields of a ConfirmRequest. `subject` is deliberately absent: it holds
 *  the name of the record being acted on, which is user data, not UI copy. */
const CONFIRM_COPY_KEYS = new Set(['title', 'message', 'confirmLabel', 'cancelLabel']);

/**
 * A `{ title, …, confirmLabel }` object literal is a ConfirmRequest. Matching
 * the shape rather than the `confirmDialog(...)` call catches the prompts that
 * are handed to an intermediate helper — `act(row, 'reject', { … })` — which a
 * callee-name check would miss entirely.
 */
function isConfirmRequestShape(node: ts.ObjectLiteralExpression): boolean {
  const names = new Set(
    node.properties
      .filter(ts.isPropertyAssignment)
      .map((p) => (ts.isIdentifier(p.name) ? p.name.text : '')),
  );
  return names.has('title') && names.has('confirmLabel');
}

function confirmRequestStrings(node: ts.ObjectLiteralExpression): Stringy[] {
  const out: Stringy[] = [];
  for (const prop of node.properties) {
    if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
    if (!CONFIRM_COPY_KEYS.has(prop.name.text)) continue;
    collectStringy(prop.initializer, out);
  }
  return out;
}

/** Text arguments of alert/confirm/confirmDialog/toast.* that reach the screen. */
function dialogStrings(node: ts.CallExpression): Stringy[] {
  const callee = node.expression;
  let name: string | null = null;
  let isToast = false;

  if (ts.isIdentifier(callee)) {
    name = callee.text;
  } else if (ts.isPropertyAccessExpression(callee)) {
    const obj = callee.expression;
    const prop = callee.name.text;
    if (ts.isIdentifier(obj) && obj.text === 'toast' && TOAST_METHODS.has(prop)) isToast = true;
    else name = prop; // window.confirm(…)
  }

  if (!isToast && (name === null || !DIALOG_CALLEES.has(name))) return [];

  const arg = node.arguments[0];
  if (!arg) return [];

  // confirmDialog({ title, message, confirmLabel, cancelLabel })
  if (ts.isObjectLiteralExpression(arg)) {
    const out: Stringy[] = [];
    for (const prop of arg.properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      if (!ts.isIdentifier(prop.name)) continue;
      if (!LABEL_KEYS.has(prop.name.text)) continue;
      collectStringy(prop.initializer, out);
    }
    return out;
  }
  return collectStringy(arg);
}

/** `setError('…')` — the message is state now, but it renders as text later. */
function messageSetterStrings(node: ts.CallExpression): Stringy[] {
  const callee = node.expression;
  if (!ts.isIdentifier(callee) || !MESSAGE_SETTER_RE.test(callee.text)) return [];
  return collectStringy(node.arguments[0]);
}

export function scanProject(root: string): ScanResult {
  const files = walk(join(root, 'src'));
  const findings: I18nFinding[] = [];
  let scanned = 0;

  for (const abs of files) {
    const rel = relative(root, abs).replace(/\\/g, '/');
    if (!isScanned(rel)) continue;
    scanned++;
    findings.push(...extractFromSource(rel, readFileSync(abs, 'utf8')));
  }

  const missing = findings.filter((f) => translateString(f.key) === null);
  return { files: scanned, findings, missing, covered: findings.length - missing.length };
}

/** Stable identity of a finding in the baseline file. */
export function findingId(f: I18nFinding): string {
  return `${f.file} :: ${f.key}`;
}
