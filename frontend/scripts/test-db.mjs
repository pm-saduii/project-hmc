#!/usr/bin/env node
// Runs the SQL tests in ../tests/sql (or the files given) against DATABASE_URL, each inside a
// transaction that is ALWAYS rolled back, so nothing is written. Exit code 1 on the first FAIL.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
// TEST_DATABASE_URL (if set) wins over DATABASE_URL; both may come from .env.local.
const readEnv = (key) => {
  for (const envFile of [path.join(root, '.env.local'), path.join(root, 'frontend', '.env.local')]) {
    if (!fs.existsSync(envFile)) continue;
    const line = fs.readFileSync(envFile, 'utf8').split('\n').find((l) => l.startsWith(`${key}=`));
    if (line) return line.slice(key.length + 1).trim().replace(/^["']|["']$/g, '');
  }
  return '';
};
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || readEnv('TEST_DATABASE_URL') || process.env.DATABASE_URL || readEnv('DATABASE_URL');
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set (.env.local)'); process.exit(2); }

const dir = path.join(root, 'tests', 'sql');
const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => path.join(dir, f));
let failed = false;
for (const file of files) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  let passes = 0;
  client.on('notice', (n) => { if (/^PASS/.test(n.message)) { passes++; console.log(`  ✓ ${n.message.slice(6)}`); } });
  await client.connect();
  console.log(`▶ ${path.relative(root, file)}`);
  try {
    await client.query('BEGIN');
    await client.query(fs.readFileSync(file, 'utf8'));
    console.log(`  ${passes} passed`);
  } catch (e) {
    failed = true;
    console.log(`  ✗ ${e.message}${e.where ? `\n    at ${e.where.split('\n')[0]}` : ''}`);
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    await client.end();
  }
}
process.exit(failed ? 1 : 0);
