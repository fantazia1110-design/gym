import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const drizzleInitial = path.join(root, 'migrations/drizzle/0000_initial_schema.sql');
const outDir = path.join(root, 'migrations');
const initialOut = path.join(outDir, '0001_initial_schema.sql');
const manifestPath = path.join(outDir, 'manifest.json');
const checkOnly = process.argv.includes('--check');

if (!fs.existsSync(drizzleInitial)) {
  console.error('Missing migrations/drizzle/0000_initial_schema.sql. Run drizzle-kit generate first.');
  process.exit(1);
}

const raw = fs.readFileSync(drizzleInitial, 'utf8');
const statements = raw
  .split(/-->\s*statement-breakpoint/g)
  .map((s) => s.trim().replace(/;\s*$/, ''))
  .filter(Boolean);

let tableCount = 0;
let indexCount = 0;
const convertedBody = statements
  .map((stmt) => {
    if (/^CREATE TABLE /i.test(stmt)) {
      tableCount += 1;
      return `${stmt} STRICT;`;
    }
    if (/^CREATE (?:UNIQUE )?INDEX /i.test(stmt)) indexCount += 1;
    return `${stmt};`;
  })
  .join('\n\n');

const header = [
  '-- 0001_initial_schema.sql',
  '-- GENERATED from src/db/schema/index.ts via drizzle-kit + scripts/prepare-migrations.ts.',
  '-- All domain tables are STRICT: money columns are INTEGER minor units; quantities are milli-units.',
  `-- Tables: ${tableCount}; Secondary indexes: ${indexCount}. Do not hand-edit; create a new numbered migration for changes after release.`,
  '',
].join('\n');

const initialContent = `${header}\n${convertedBody}\n`;

if (!checkOnly) {
  const existingManifest = fs.existsSync(manifestPath)
    ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { entries: Array<{ file: string; sha256: string }> })
    : undefined;
  if (fs.existsSync(initialOut) && existingManifest && !process.argv.includes('--rebuild-initial')) {
    const oldEntry = existingManifest.entries.find((e) => e.file === '0001_initial_schema.sql');
    const currentHash = crypto.createHash('sha256').update(fs.readFileSync(initialOut)).digest('hex');
    if (oldEntry && oldEntry.sha256 !== currentHash) {
      console.error('0001_initial_schema.sql no longer matches manifest.json; refusing to overwrite.');
      process.exit(1);
    }
    if (initialContent !== fs.readFileSync(initialOut, 'utf8')) {
      console.error(
        'Drizzle schema diverged from released 0001_initial_schema.sql. Generate a new drizzle-kit delta migration and add it as 0004_*.sql instead of mutating 0001.',
      );
      process.exit(1);
    }
  } else {
    fs.writeFileSync(initialOut, initialContent, 'utf8');
  }
}

const files = fs
  .readdirSync(outDir)
  .filter((f) => /^\d{4}_.+\.sql$/.test(f))
  .sort();

const entries = files.map((file, i) => {
  const version = Number(file.slice(0, 4));
  if (version !== i + 1) {
    console.error(`Non-contiguous migration numbering at ${file}; expected ${String(i + 1).padStart(4, '0')}.`);
    process.exit(1);
  }
  const buf = fs.readFileSync(path.join(outDir, file));
  if (/\b(BEGIN|COMMIT|ROLLBACK)\b\s*(TRANSACTION)?\s*;/i.test(buf.toString('utf8').replace(/--.*$/gm, ''))) {
    console.error(`${file} must not contain explicit BEGIN/COMMIT/ROLLBACK; the migrator wraps each file atomically.`);
    process.exit(1);
  }
  return {
    version,
    name: file.replace(/\.sql$/, ''),
    file,
    bytes: buf.byteLength,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  };
});

const manifest = {
  format: 'gym-sqlite-migrations',
  manifestVersion: 1,
  generatedFrom: 'drizzle-kit + manual FTS/trigger migrations',
  latestVersion: entries.length,
  entries,
};

if (checkOnly && fs.existsSync(manifestPath)) {
  const existing = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as typeof manifest;
  if (JSON.stringify(existing.entries) !== JSON.stringify(entries)) {
    console.error('Migration checksums drifted from manifest.json.');
    process.exit(1);
  }
} else if (!checkOnly) {
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

console.log(
  `${checkOnly ? 'Verified' : 'Prepared'} ${entries.length} migrations (${tableCount} STRICT tables, ${indexCount} indexes in 0001).`,
);
