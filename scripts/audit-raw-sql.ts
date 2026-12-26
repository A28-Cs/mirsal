/**
 * VIORA — raw-SQL schema auditor.
 *
 * Extracts every table and column identifier referenced from raw SQL strings in
 * the codebase and checks them against the LIVE database schema
 * (information_schema), reporting anything that does not exist.
 *
 * WHY THIS EXISTS: the physical columns are camelCase (Prisma created them with
 * no @map), so an unquoted `unit_id` in raw SQL folds to lowercase and resolves
 * to nothing — throwing "column does not exist" only at runtime, on a code path
 * unit tests never touch. This turns that class of bug into a build-time check.
 *
 * Run: npx tsx --env-file=.env scripts/audit-raw-sql.ts
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { query } from '../src/lib/db';

const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'src');

/** Reserved words / expressions that look like identifiers but are not columns. */
const NOT_COLUMNS = new Set([
  'select', 'from', 'where', 'and', 'or', 'not', 'null', 'is', 'in', 'as', 'on',
  'insert', 'into', 'values', 'update', 'set', 'delete', 'returning', 'conflict',
  'do', 'nothing', 'order', 'by', 'asc', 'desc', 'limit', 'offset', 'join', 'left',
  'right', 'inner', 'outer', 'exists', 'true', 'false', 'now', 'count', 'group',
  'distinct', 'case', 'when', 'then', 'else', 'end', 'union', 'all', 'having',
  'coalesce', 'text', 'int', 'integer', 'boolean', 'timestamp', 'date', 'confirmed',
]);

interface Finding {
  file: string;
  line: number;
  kind: 'table' | 'column' | 'unquoted';
  ident: string;
  table?: string;
  detail: string;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e === '.next') continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(e)) out.push(p);
  }
  return out;
}

/** Pull out template literals that look like SQL. */
function extractSql(src: string): Array<{ sql: string; line: number }> {
  const out: Array<{ sql: string; line: number }> = [];
  const re = /`([^`]*?(?:SELECT|INSERT|UPDATE|DELETE)[^`]*?)`/gis;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    out.push({ sql: m[1], line: src.slice(0, m.index).split('\n').length });
  }
  return out;
}

async function main() {
  // ---- 1) Load the real schema ----
  const cols = await query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public'`,
  );
  const schema = new Map<string, Set<string>>();
  for (const c of cols) {
    if (!schema.has(c.table_name)) schema.set(c.table_name, new Set());
    schema.get(c.table_name)!.add(c.column_name);
  }
  console.log(`schema loaded: ${schema.size} tables, ${cols.length} columns\n`);

  // ---- 2) Scan raw SQL ----
  const files = walk(SRC).filter((f) => {
    const s = readFileSync(f, 'utf8');
    return /from '@\/lib\/db'/.test(s) && /query(One)?[<(]/.test(s);
  });

  const findings: Finding[] = [];
  let sqlCount = 0;

  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    const rel = relative(ROOT, file).replace(/\\/g, '/');

    for (const { sql, line } of extractSql(src)) {
      sqlCount++;

      // Tables referenced: FROM x / JOIN x / INTO x / UPDATE x
      const tables = new Set<string>();
      for (const m of sql.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+"?([a-z_][a-z0-9_]*)"?/gi)) {
        tables.add(m[1].toLowerCase());
      }
      for (const t of tables) {
        if (!schema.has(t)) {
          findings.push({ file: rel, line, kind: 'table', ident: t,
            detail: `table "${t}" does not exist` });
        }
      }

      const known = [...tables].filter((t) => schema.has(t));
      const allCols = new Set<string>();
      for (const t of known) for (const c of schema.get(t)!) allCols.add(c);

      // 2a) Double-quoted identifiers must exist in one of the tables used.
      for (const m of sql.matchAll(/"([A-Za-z_][A-Za-z0-9_]*)"/g)) {
        const ident = m[1];
        if (schema.has(ident.toLowerCase())) continue; // quoted table name
        if (known.length === 0) continue;
        if (!allCols.has(ident)) {
          findings.push({ file: rel, line, kind: 'column', ident,
            table: known.join('|'), detail: `column "${ident}" not in ${known.join(', ')}` });
        }
      }

      // 2b) THE ACTUAL TRAP: an UNQUOTED snake_case word that is not a real
      // lowercase column, but whose camelCase form IS a real column.
      for (const m of sql.matchAll(/(?<!["\w.])([a-z][a-z0-9]*_[a-z0-9_]+)(?![\w"])/g)) {
        const ident = m[1];
        if (NOT_COLUMNS.has(ident)) continue;
        if (schema.has(ident)) continue;        // it's a table (channel_links)
        if (allCols.has(ident)) continue;       // genuinely a snake_case column
        const camel = ident.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
        if (allCols.has(camel)) {
          findings.push({ file: rel, line, kind: 'unquoted', ident,
            table: known.join('|'),
            detail: `unquoted "${ident}" — real column is "${camel}" (must be double-quoted)` });
        }
      }
    }
  }

  // ---- 3) Report ----
  console.log(`scanned ${files.length} file(s), ${sqlCount} SQL statement(s)\n`);
  if (findings.length === 0) {
    console.log('✅ NO SCHEMA MISMATCHES — every table/column in raw SQL exists.');
    process.exit(0);
  }
  console.log(`❌ ${findings.length} finding(s):\n`);
  for (const f of findings) {
    console.log(`  ${f.file}:${f.line}  [${f.kind}]  ${f.detail}`);
  }
  process.exit(1);
}

main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
