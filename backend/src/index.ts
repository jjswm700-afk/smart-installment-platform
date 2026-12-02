import { env } from './config/env.js';
import { createDbAdapter } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { createApp } from './app.js';

async function main() {
  console.log(`[Startup] Initializing Smart Installment API (${env.dbDriver})...`);
  const db = await createDbAdapter();
  await runMigrations(db);

  if (env.autoSeed) {
    await seedDatabase(db);
  }

  const app = createApp(db);
  const server = app.listen(env.port, '0.0.0.0', () => {
    console.log(`[Ready] Smart Installment API running on http://0.0.0.0:${env.port}`);
  });

  const shutdown = async () => {
    console.log('[Shutdown] Closing HTTP server and database connections...');
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[Fatal] Failed to start API server:', err);
  process.exit(1);
});
