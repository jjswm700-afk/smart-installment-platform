import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..', '..');

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  dbDriver: (process.env.DB_DRIVER || (process.env.DATABASE_URL ? 'postgres' : 'pglite')) as 'postgres' | 'pglite',
  databaseUrl: process.env.DATABASE_URL || 'postgresql://installment_user:ChangeMe_Strong_Pg_Pass_2026!@localhost:5432/smart_installment',
  pgliteDataDir: process.env.PGLITE_DATA_DIR || path.join(backendRoot, '.pglite-data'),
  jwtSecret: process.env.JWT_SECRET || 'dev-smart-installment-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  uploadDir: process.env.UPLOAD_DIR || path.join(backendRoot, 'uploads'),
  seedAssetsDir: process.env.SEED_ASSETS_DIR || path.join(backendRoot, 'seed-assets'),
  serveStaticDir: process.env.SERVE_STATIC_DIR || '',
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 10),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:3080',
  whatsappWebhookUrl: process.env.WHATSAPP_WEBHOOK_URL || '',
  whatsappWebhookToken: process.env.WHATSAPP_WEBHOOK_TOKEN || '',
  autoSeed: (process.env.AUTO_SEED || 'true').toLowerCase() === 'true',
  backendRoot,
};
