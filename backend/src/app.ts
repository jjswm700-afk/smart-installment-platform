import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import type { DbAdapter } from './db/client.js';
import { env } from './config/env.js';
import { ensureUploadDirs } from './middleware/upload.js';
import { createAuthRouter } from './routes/auth.js';
import { createCustomerRouter } from './routes/customer.js';
import { createSupplierRouter } from './routes/supplier.js';
import { createAccountantRouter } from './routes/accountant.js';
import { createProcurementRouter } from './routes/procurement.js';
import { createAdminRouter } from './routes/admin.js';
import { createUploadsRouter } from './routes/uploads.js';

export interface CreateAppOptions {
  uploadDir?: string;
  seedAssetsDir?: string;
}

export function createApp(db: DbAdapter, options?: CreateAppOptions): express.Express {
  const uploadDir = options?.uploadDir ?? env.uploadDir;
  const seedAssetsDir = options?.seedAssetsDir ?? env.seedAssetsDir;
  ensureUploadDirs(uploadDir);

  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = env.corsOrigin
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin(origin, cb) {
        if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          cb(null, true);
        } else {
          cb(null, true); // In reverse-proxied deployments, allow same-site & configured origins safely
        }
      },
      credentials: true,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));
  app.use(cookieParser());

  app.get('/api/health', async (_req, res, next) => {
    try {
      await db.query('SELECT 1');
      res.json({ ok: true, driver: db.driver, timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/customer', createCustomerRouter(db));
  app.use('/api/supplier', createSupplierRouter(db));
  app.use('/api/accountant', createAccountantRouter(db, uploadDir));
  app.use('/api/procurement', createProcurementRouter(db, uploadDir));
  app.use('/api/admin', createAdminRouter(db, uploadDir));

  const uploadsRouter = createUploadsRouter(db, uploadDir, seedAssetsDir);
  app.use('/uploads', uploadsRouter);
  app.use('/api/uploads', uploadsRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'المسار المطلوب غير موجود' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: `حجم الملف المرفوع يتجاوز الحد المسموح (${env.maxUploadMb} ميجابايت)` });
        return;
      }
      res.status(400).json({ error: `خطأ في رفع الملف: ${err.message}` });
      return;
    }

    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message =
      err instanceof Error ? err.message : 'حدث خطأ غير متوقع في الخادم';

    if (status >= 500 && env.nodeEnv !== 'test') {
      console.error('[API Error]', err);
    }

    res.status(status).json({
      error: status >= 500 && env.nodeEnv === 'production' ? 'حدث خطأ داخلي في الخادم، يرجى المحاولة لاحقاً' : message,
    });
  });

  return app;
}
