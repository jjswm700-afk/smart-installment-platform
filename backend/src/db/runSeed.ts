import { createDbAdapter } from './client.js';
import { runMigrations } from './migrate.js';
import { seedDatabase } from './seed.js';

async function main() {
  const db = await createDbAdapter();
  try {
    await runMigrations(db);
    await seedDatabase(db);
    const res = await db.query<{ cnt: number }>('SELECT COUNT(*)::int AS cnt FROM products');
    console.log(`[Seeder] Complete! Products in database: ${res.rows[0]?.cnt ?? 0}`);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('[Seeder] Failed:', err);
  process.exit(1);
});
