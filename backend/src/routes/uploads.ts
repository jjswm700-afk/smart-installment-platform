import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { DbAdapter } from '../db/client.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';

export function createUploadsRouter(db: DbAdapter, uploadDir = env.uploadDir, seedAssetsDir = env.seedAssetsDir): Router {
  const router = Router();

  // Serve product catalog images (both uploaded and seeded catalog assets)
  router.get('/products/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename);
    if (!safeName || safeName !== req.params.filename) {
      res.status(400).json({ error: 'اسم ملف غير صالح' });
      return;
    }

    const uploadedPath = path.join(uploadDir, 'products', safeName);
    const seedPath = path.join(seedAssetsDir, 'products', safeName);
    const targetPath = fs.existsSync(uploadedPath) ? uploadedPath : fs.existsSync(seedPath) ? seedPath : null;

    if (!targetPath) {
      res.status(404).json({ error: 'الصورة غير موجودة' });
      return;
    }

    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.sendFile(path.resolve(targetPath));
  });

  // Protected receipts endpoint: RBAC strictly enforces Accountant/Supplier/SuperAdmin OR the owning Customer!
  router.get('/receipts/:filename', requireAuth, async (req, res, next) => {
    try {
      const safeName = path.basename(req.params.filename);
      if (!safeName || safeName !== req.params.filename) {
        res.status(400).json({ error: 'اسم ملف غير صالح' });
        return;
      }

      const auth = req.auth!;
      const isPrivilegedStaff = auth.role === 'ACCOUNTANT' || auth.role === 'SUPER_ADMIN' || auth.role === 'SUPPLIER';

      if (!isPrivilegedStaff) {
        if (auth.role !== 'CUSTOMER' || !auth.userId) {
          res.status(403).json({ error: 'غير مصرح لك بعرض وصولات الأقساط' });
          return;
        }
        const expectedUrl = `/uploads/receipts/${safeName}`;
        const paymentRes = await db.query<{ user_id: string }>(
          'SELECT user_id FROM payments WHERE receipt_image_url = $1 LIMIT 1',
          [expectedUrl],
        );
        const payment = paymentRes.rows[0];
        if (!payment || payment.user_id !== auth.userId) {
          res.status(403).json({ error: 'غير مصرح لك بعرض وصل مستفيد آخر' });
          return;
        }
      }

      const receiptPath = path.join(uploadDir, 'receipts', safeName);
      if (!fs.existsSync(receiptPath)) {
        res.status(404).json({ error: 'صورة الوصل غير موجودة' });
        return;
      }

      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.sendFile(path.resolve(receiptPath));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
