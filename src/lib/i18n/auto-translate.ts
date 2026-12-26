// VIORA — runtime Arabic→English translation for the dashboard content.
//
// The dashboard's ~60 pages are authored in Arabic. Rather than rewrite every
// JSX text node (and risk breaking data comparisons), the English experience
// is produced at the DOM level: `AutoTranslator` walks rendered text nodes and
// a handful of text attributes, looks each string up in the dictionary, and
// swaps it in before paint. React state, sorting, filtering and API payloads
// keep operating on the original Arabic values.
//
// Two lookup passes per string:
//   1. exact match on the trimmed text;
//   2. pattern match — runs of digits (Western or Arabic-Indic, with the
//      punctuation that rides along: `:` `.` `,` `/` `-` `%`) are collapsed to
//      `#`, so a dictionary entry like `# وحدة` → `# units` covers
//      "19 وحدة", "3 وحدات" rendered from template literals.
//
// Anything not found stays Arabic — user-entered data (names, notes) is never
// touched because it simply isn't in the dictionary.

import { AR_EN_A } from './ar-en-a';
import { AR_EN_B } from './ar-en-b';
import { AR_EN_C } from './ar-en-c';

const AR_RE = /[؀-ۿ]/;
const RUN_RE = /[0-9٠-٩][0-9٠-٩:.,٫٬/\-%+٪]*/g;

let DICT: Map<string, string> | null = null;
let PATTERNS: Map<string, string> | null = null;

function build(): void {
  DICT = new Map();
  PATTERNS = new Map();
  for (const source of [AR_EN_A, AR_EN_B, AR_EN_C]) {
    for (const [ar, en] of Object.entries(source)) {
      if (ar.includes('#')) PATTERNS.set(ar, en);
      else DICT.set(ar, en);
    }
  }
}

/** ٠١٢٣٤٥٦٧٨٩ → 0123456789 (numbers shown in English UI use Western digits). */
function toWesternDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/**
 * Translate one rendered string. Returns null when the string has no Arabic
 * or no dictionary entry — callers leave the DOM untouched in that case.
 */
export function translateString(raw: string): string | null {
  const text = raw.trim();
  if (!text || !AR_RE.test(text)) return null;
  if (!DICT || !PATTERNS) build();

  const exact = DICT!.get(text);
  if (exact !== undefined) return exact;

  const runs: string[] = [];
  const key = text.replace(RUN_RE, (m) => {
    runs.push(m);
    return '#';
  });
  const pattern = PATTERNS!.get(key);
  if (pattern === undefined) return null;

  let i = 0;
  return pattern.replace(/#/g, () => toWesternDigits(runs[i++] ?? '#'));
}

/** Text-bearing attributes the walker also translates. */
export const TRANSLATED_ATTRS = ['placeholder', 'title', 'aria-label', 'alt'] as const;

function fixTextNode(node: Text): void {
  const raw = node.data;
  const translated = translateString(raw);
  if (translated === null) return;
  // Preserve surrounding whitespace so inline spacing survives.
  const lead = raw.match(/^\s*/)![0];
  const trail = raw.match(/\s*$/)![0];
  const next = lead + translated + trail;
  if (next !== raw) node.data = next;
}

function fixElement(el: Element): void {
  for (const attr of TRANSLATED_ATTRS) {
    const value = el.getAttribute(attr);
    if (!value) continue;
    const translated = translateString(value);
    if (translated !== null && translated !== value) el.setAttribute(attr, translated);
  }
}

function skip(node: Node): boolean {
  const el = node.nodeType === Node.ELEMENT_NODE
    ? (node as Element)
    : node.parentElement;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA') return true;
  return el.closest('[data-no-i18n]') !== null;
}

/** Translate everything under `root` (elements' attributes + text nodes). */
export function translateTree(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    if (!skip(root)) fixTextNode(root as Text);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE && !skip(root)) fixElement(root as Element);
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  );
  let current = walker.nextNode();
  while (current) {
    if (!skip(current)) {
      if (current.nodeType === Node.TEXT_NODE) fixTextNode(current as Text);
      else fixElement(current as Element);
    }
    current = walker.nextNode();
  }
}

/**
 * Keep `root` translated as React re-renders. MutationObserver callbacks run
 * as microtasks — i.e. before the browser paints — so updates land already
 * in English. Returns a disposer.
 */
export function observeAndTranslate(root: Node): () => void {
  translateTree(root);
  const observer = new MutationObserver((mutations) => {
    // Our own node.data writes re-trigger characterData mutations; translating
    // them again is a no-op (translateString returns null on English), so no
    // re-entrancy guard is needed — but batch-walk only what changed.
    for (const m of mutations) {
      if (m.type === 'characterData') {
        if (!skip(m.target)) fixTextNode(m.target as Text);
      } else if (m.type === 'attributes') {
        if (!skip(m.target)) fixElement(m.target as Element);
      } else {
        m.addedNodes.forEach((n) => translateTree(n));
      }
    }
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [...TRANSLATED_ATTRS],
  });
  return () => observer.disconnect();
}
