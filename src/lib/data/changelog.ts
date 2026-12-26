// VIORA — Changelog source + parser
//
// The developer-maintained CHANGELOG.md (repo root) is the single source of
// truth for "what's new" per version. With every push the developer adds a new
// `## [version] - date` block describing the changes; this module reads and
// parses that file into a structured shape the admin Changelog page and the
// subscriber-notification email both consume.
//
// Format (Keep a Changelog):
//   ## [0.3.1] - 2026-06-30
//   ### Group heading (optional)
//   - a change item
//     continued on the next line (indented)
//   - another item
//
// Parsing is intentionally forgiving: a version block with no `###` groups is
// still parsed (its items land in a default group), and reading is fail-safe —
// any IO/parse error returns an empty list so the admin page never crashes.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface ChangelogChangeGroup {
  /** The `### heading` text, or '' when the version has ungrouped bullets. */
  title: string;
  /** Bullet items (multi-line items are joined into a single string). */
  items: string[];
}

export interface ChangelogVersion {
  /** Version string from `## [x.y.z]`, e.g. "0.3.1". */
  version: string;
  /** ISO-ish date string from the header (`- YYYY-MM-DD`), or null. */
  date: string | null;
  /** Change groups in document order. */
  groups: ChangelogChangeGroup[];
  /** Flat list of every item across groups (handy for emails / counts). */
  allItems: string[];
}

const CHANGELOG_PATH = join(process.cwd(), 'CHANGELOG.md');

// `## [0.3.1] - 2026-06-30`  (date optional)
const VERSION_RE = /^##\s+\[([^\]]+)\]\s*(?:-\s*(.+))?$/;
// `### Some heading`
const GROUP_RE = /^###\s+(.+)$/;
// `- item`  or  `* item`
const BULLET_RE = /^[-*]\s+(.+)$/;

/**
 * Parse raw CHANGELOG.md text into an ordered list of versions (newest first,
 * matching the file order). Exported separately from the file read so it can
 * be unit-tested with arbitrary input.
 */
export function parseChangelog(raw: string): ChangelogVersion[] {
  const lines = raw.split(/\r?\n/);
  const versions: ChangelogVersion[] = [];

  let current: ChangelogVersion | null = null;
  let group: ChangelogChangeGroup | null = null;

  const ensureGroup = (): ChangelogChangeGroup => {
    if (!current) return { title: '', items: [] }; // unreachable in practice
    if (!group) {
      group = { title: '', items: [] };
      current.groups.push(group);
    }
    return group;
  };

  for (const line of lines) {
    const versionMatch = line.match(VERSION_RE);
    if (versionMatch) {
      current = {
        version: versionMatch[1].trim(),
        date: versionMatch[2] ? versionMatch[2].trim() : null,
        groups: [],
        allItems: [],
      };
      versions.push(current);
      group = null;
      continue;
    }

    if (!current) continue; // preamble before the first version — ignore

    const groupMatch = line.match(GROUP_RE);
    if (groupMatch) {
      group = { title: groupMatch[1].trim(), items: [] };
      current.groups.push(group);
      continue;
    }

    const bulletMatch = line.match(BULLET_RE);
    if (bulletMatch) {
      ensureGroup().items.push(bulletMatch[1].trim());
      current.allItems.push(bulletMatch[1].trim());
      continue;
    }

    // A non-blank, non-bullet, indented line continues the previous bullet.
    if (line.trim() && group && group.items.length > 0) {
      const idx = group.items.length - 1;
      group.items[idx] = `${group.items[idx]} ${line.trim()}`;
      // keep allItems in sync (last appended item is this group's last item)
      if (current.allItems.length > 0) {
        const aIdx = current.allItems.length - 1;
        current.allItems[aIdx] = group.items[idx];
      }
    }
  }

  // Drop empty groups (e.g. a heading with no bullets).
  for (const v of versions) {
    v.groups = v.groups.filter((g) => g.items.length > 0);
  }

  return versions;
}

/** Read + parse CHANGELOG.md from the repo root. Fail-safe: [] on any error. */
export async function getChangelogVersions(): Promise<ChangelogVersion[]> {
  try {
    const raw = await readFile(CHANGELOG_PATH, 'utf8');
    return parseChangelog(raw);
  } catch (err) {
    console.error('[changelog] failed to read CHANGELOG.md:', err);
    return [];
  }
}

/** The newest (top-most) version, or null when the changelog is empty. */
export async function getLatestVersion(): Promise<ChangelogVersion | null> {
  const all = await getChangelogVersions();
  return all[0] ?? null;
}

/** Look up a single version by its version string. */
export async function getVersion(version: string): Promise<ChangelogVersion | null> {
  const all = await getChangelogVersions();
  return all.find((v) => v.version === version) ?? null;
}

/**
 * Render a version as an RTL-friendly HTML fragment for the notification
 * email body. Groups become <h3>, items become a <ul>.
 */
export function renderVersionHtml(v: ChangelogVersion): string {
  const groupsHtml = v.groups
    .map((g) => {
      const heading = g.title
        ? `<h3 style="margin:18px 0 8px;font-size:16px;color:#2e2a24;">${escapeHtml(g.title)}</h3>`
        : '';
      const items = g.items
        .map((it) => `<li style="margin:4px 0;line-height:1.7;">${escapeHtml(it)}</li>`)
        .join('');
      return `${heading}<ul style="margin:0;padding-inline-start:20px;color:#444;">${items}</ul>`;
    })
    .join('');
  const dateLine = v.date
    ? `<p style="margin:0 0 4px;color:#8a7248;font-size:13px;">${escapeHtml(v.date)}</p>`
    : '';
  return `${dateLine}<h2 style="margin:0 0 6px;color:#2e2a24;">الإصدار ${escapeHtml(v.version)}</h2>${groupsHtml}`;
}

/** Plain-text version (used as the email's text/* fallback). */
export function renderVersionText(v: ChangelogVersion): string {
  const head = `الإصدار ${v.version}${v.date ? ` — ${v.date}` : ''}`;
  const body = v.groups
    .map((g) => {
      const heading = g.title ? `\n${g.title}\n` : '\n';
      return heading + g.items.map((it) => `- ${it}`).join('\n');
    })
    .join('\n');
  return `${head}\n${body}`.trim();
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
