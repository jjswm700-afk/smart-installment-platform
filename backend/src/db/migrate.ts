import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import type { DbAdapter } from './client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations(db: DbAdapter): Promise<void> {
  const localSchema = path.join(__dirname, 'schema.sql');
  const srcSchema = path.join(env.backendRoot, 'src', 'db', 'schema.sql');
  const schemaPath = fs.existsSync(localSchema) ? localSchema : srcSchema;
  const sql = fs.readFileSync(schemaPath, 'utf-8');
  await db.exec(sql);
}
