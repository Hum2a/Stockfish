// Applies schema.sql to the Neon database in DATABASE_URL.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, neonConfig } from '@neondatabase/serverless';

const here = path.dirname(fileURLToPath(import.meta.url));
const databaseUrl = String(process.env.DATABASE_URL || '').trim();

if (!databaseUrl) {
  console.error('Set DATABASE_URL first. For example, in PowerShell:');
  console.error('  $env:DATABASE_URL="postgresql://..."; npm run migrate');
  process.exit(1);
}

if (typeof globalThis.WebSocket === 'function') {
  neonConfig.webSocketConstructor = globalThis.WebSocket;
}

function splitSqlStatements(sql) {
  const withoutLineComments = sql
    .split(/\r?\n/)
    .map((line) => {
      const comment = line.indexOf('--');
      return comment === -1 ? line : line.slice(0, comment);
    })
    .join('\n');

  return withoutLineComments
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
}

const schema = await fs.readFile(path.join(here, '..', 'schema.sql'), 'utf8');
const statements = splitSqlStatements(schema);
const client = new Client({ connectionString: databaseUrl });

try {
  await client.connect();
  for (const statement of statements) await client.query(statement);
  console.log(`Applied ${statements.length} schema statements.`);
} finally {
  await client.end().catch(() => {});
}
