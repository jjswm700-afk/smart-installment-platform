import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router } from 'express';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import type { DbAdapter } from '../db/client.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createUploaders } from '../middleware/upload.js';
import { createNotification } from '../services/whatsapp.js';
import { formatIqd } from '../services/walletMath.js';
import { env } from '../config/env.js';

function parseColorsInput(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((c) => String(c).trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed.map((c) => String(c).trim()).filter(Boolean);
      } catch {
        // Fallback to delimiter split
      }
    }
    return trimmed
      .split(/[،,|/]/)
      .map((c) => c.trim())
      .filter(Boolean);
  }
  return [];
}

export function createProcurementRouter(db: DbAdapter, uploadDir = env.uploadDir): Router {
  const router = Router();
  const uploaders = createUploaders(uploadDir);

  router.use(requireAuth, requireRole('PROCUREMENT'));

  router.get('/dashboard', async (_req, res, next) => {
    try {
      const [settingsRes, catRes, subRes, colorsRes, missingRes, productsRes] = await Promise.all([
        db.query<{ default_profit_percent: number }>(
          'SELECT default_profit_percent FROM system_settings WHERE id = 1',
        ),
        db.query<{ id: string; name: string }>('SELECT id, name FROM categories ORDER BY id'),
        db.query<{ id: string; category_id: string; name: string }>(
          'SELECT id, category_id, name FROM subcategories ORDER BY category_id, id',
        ),
        db.query<{ name: string; hex_code: string | null }>('SELECT name, hex_code FROM system_colors ORDER BY name'),
        db.query(
          `SELECT m.*, u.full_name AS customer_name, u.phone AS customer_phone, u.card_number
           FROM missing_item_requests m
           JOIN users u ON u.user_id = m.user_id
           ORDER BY CASE WHEN m.status = 'بانتظار مسؤول المشتريات' THEN 1 ELSE 2 END, m.created_at DESC`,
        ),
        db.query(
          `SELECT p.*, c.name AS category_name, s.name AS subcategory_name
           FROM products p
           JOIN categories c ON c.id = p.category_id
           JOIN subcategories s ON s.id = p.subcategory_id
           WHERE COALESCE(p.is_deleted, FALSE) = FALSE
           ORDER BY p.created_at DESC, p.id ASC`,
        ),
      ]);

      res.json({
        defaultProfitPercent: Number(settingsRes.rows[0]?.default_profit_percent ?? 10),
        categories: catRes.rows,
        subcategories: subRes.rows,
        systemColors: colorsRes.rows,
        missingRequests: missingRes.rows,
        products: productsRes.rows,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/profit-margin', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          defaultProfitPercent: z.number().min(0, 'نسبة الربح لا يمكن أن تكون سالبة').max(300),
          applyToAll: z.boolean().optional().default(false),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'نسبة الربح غير صالحة' });
        return;
      }

      const updatedCount = await db.withTransaction(async (tx) => {
        await tx.query('UPDATE system_settings SET default_profit_percent = $1 WHERE id = 1', [
          parsed.data.defaultProfitPercent,
        ]);

        if (parsed.data.applyToAll) {
          const factor = 1 + parsed.data.defaultProfitPercent / 100;
          const upd = await tx.query(
            'UPDATE products SET sell_price = ROUND(purchase_price * $1::numeric)::bigint WHERE COALESCE(is_deleted, FALSE) = FALSE',
            [factor],
          );
          return upd.rowCount ?? 0;
        }
        return 0;
      });

      res.json({
        defaultProfitPercent: parsed.data.defaultProfitPercent,
        updatedProductsCount: updatedCount,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/colors', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          name: z.string().trim().min(1, 'يرجى إدخال اسم اللون').max(60),
          hexCode: z.string().trim().max(20).optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات اللون غير صالحة' });
        return;
      }

      await db.query(
        `INSERT INTO system_colors (name, hex_code) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET hex_code = COALESCE(EXCLUDED.hex_code, system_colors.hex_code)`,
        [parsed.data.name, parsed.data.hexCode || null],
      );

      const all = await db.query('SELECT name, hex_code FROM system_colors ORDER BY name');
      res.status(201).json({ systemColors: all.rows });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/colors/:name', async (req, res, next) => {
    try {
      const colorName = decodeURIComponent(req.params.name).trim();
      await db.query('DELETE FROM system_colors WHERE name = $1', [colorName]);
      const all = await db.query('SELECT name, hex_code FROM system_colors ORDER BY name');
      res.json({ systemColors: all.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/products', uploaders.productImage.single('image'), async (req, res, next) => {
    const uploadedFile = req.file;
    const cleanup = () => {
      if (uploadedFile && fs.existsSync(uploadedFile.path)) fs.unlinkSync(uploadedFile.path);
    };

    try {
      const colors = parseColorsInput(req.body.colors);
      const parsed = z
        .object({
          categoryId: z.string().trim().min(1, 'يرجى اختيار الصنف الأول'),
          subcategoryId: z.string().trim().min(1, 'يرجى اختيار الصنف الثاني'),
          title: z.string().trim().min(2, 'يرجى إدخال اسم المادة').max(255),
          purchasePrice: z.coerce.number().int().min(0, 'سعر الشراء يجب أن يكون رقماً صحيحاً غير سالب'),
          sellPrice: z.coerce.number().int().min(0, 'سعر البيع يجب أن يكون رقماً صحيحاً غير سالب'),
          details: z.string().trim().max(3000).optional().default(''),
          imageUrl: z.string().trim().optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        cleanup();
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات المادة غير صالحة' });
        return;
      }

      if (colors.length === 0) {
        cleanup();
        res.status(400).json({ error: 'يرجى اختيار لون واحد متوفر على الأقل' });
        return;
      }

      const finalImageUrl = uploadedFile
        ? `/uploads/products/${uploadedFile.filename}`
        : parsed.data.imageUrl || '';

      if (!finalImageUrl) {
        cleanup();
        res.status(400).json({ error: 'يرجى رفع صورة للمادة أو لصق رابط صورة مباشر' });
        return;
      }

      const id = `PRD-${Date.now().toString().slice(-6)}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;

      const product = await db.withTransaction(async (tx) => {
        for (const c of colors) {
          await tx.query('INSERT INTO system_colors (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [c]);
        }

        const inserted = await tx.query(
          `INSERT INTO products (id, category_id, subcategory_id, title, purchase_price, sell_price, colors, details, image_url, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, TRUE)
           RETURNING *`,
          [
            id,
            parsed.data.categoryId,
            parsed.data.subcategoryId,
            parsed.data.title,
            parsed.data.purchasePrice,
            parsed.data.sellPrice,
            JSON.stringify(colors),
            parsed.data.details,
            finalImageUrl,
          ],
        );
        return inserted.rows[0];
      });

      res.status(201).json({ product });
    } catch (err) {
      cleanup();
      next(err);
    }
  });

  router.put('/products/:id', uploaders.productImage.single('image'), async (req, res, next) => {
    const uploadedFile = req.file;
    const cleanup = () => {
      if (uploadedFile && fs.existsSync(uploadedFile.path)) fs.unlinkSync(uploadedFile.path);
    };

    try {
      const productId = req.params.id;
      const colors = parseColorsInput(req.body.colors);
      const parsed = z
        .object({
          categoryId: z.string().trim().min(1),
          subcategoryId: z.string().trim().min(1),
          title: z.string().trim().min(2).max(255),
          purchasePrice: z.coerce.number().int().min(0),
          sellPrice: z.coerce.number().int().min(0),
          details: z.string().trim().max(3000).optional().default(''),
          imageUrl: z.string().trim().optional(),
          isActive: z
            .union([z.boolean(), z.string()])
            .optional()
            .transform((val) => {
              if (val === undefined) return true;
              if (typeof val === 'boolean') return val;
              return val !== 'false' && val !== '0';
            }),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        cleanup();
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات التعديل غير صالحة' });
        return;
      }

      if (colors.length === 0) {
        cleanup();
        res.status(400).json({ error: 'يرجى تحديد لون واحد على الأقل' });
        return;
      }

      const product = await db.withTransaction(async (tx) => {
        const existingRes = await tx.query<{ image_url: string }>(
          'SELECT image_url FROM products WHERE id = $1 AND COALESCE(is_deleted, FALSE) = FALSE',
          [productId],
        );
        if (existingRes.rows.length === 0) {
          throw Object.assign(new Error('المادة غير موجودة'), { status: 404 });
        }

        const finalImageUrl = uploadedFile
          ? `/uploads/products/${uploadedFile.filename}`
          : parsed.data.imageUrl || existingRes.rows[0].image_url;

        for (const c of colors) {
          await tx.query('INSERT INTO system_colors (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [c]);
        }

        const updated = await tx.query(
          `UPDATE products
           SET category_id = $1, subcategory_id = $2, title = $3, purchase_price = $4, sell_price = $5,
               colors = $6::jsonb, details = $7, image_url = $8, is_active = $9
           WHERE id = $10
           RETURNING *`,
          [
            parsed.data.categoryId,
            parsed.data.subcategoryId,
            parsed.data.title,
            parsed.data.purchasePrice,
            parsed.data.sellPrice,
            JSON.stringify(colors),
            parsed.data.details,
            finalImageUrl,
            parsed.data.isActive,
            productId,
          ],
        );
        return updated.rows[0];
      });

      res.json({ product });
    } catch (err) {
      cleanup();
      next(err);
    }
  });

  router.delete('/products/:id', async (req, res, next) => {
    try {
      const productId = req.params.id;
      const deleted = await db.query<{ id: string; title: string }>(
        `UPDATE products
         SET is_deleted = TRUE, is_active = FALSE, deleted_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND COALESCE(is_deleted, FALSE) = FALSE
         RETURNING id, title`,
        [productId],
      );

      if (deleted.rows.length === 0) {
        res.status(404).json({ error: 'المادة غير موجودة أو تم حذفها مسبقاً' });
        return;
      }

      res.json({ ok: true, deletedProduct: deleted.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/missing-requests/:id/fulfill', uploaders.productImage.single('image'), async (req, res, next) => {
    const uploadedFile = req.file;
    const cleanup = () => {
      if (uploadedFile && fs.existsSync(uploadedFile.path)) fs.unlinkSync(uploadedFile.path);
    };

    try {
      const reqId = req.params.id;
      const colors = parseColorsInput(req.body.colors);
      const parsed = z
        .object({
          categoryId: z.string().trim().min(1, 'يرجى اختيار الصنف الأول'),
          subcategoryId: z.string().trim().min(1, 'يرجى اختيار الصنف الثاني'),
          title: z.string().trim().min(2).max(255).optional(),
          purchasePrice: z.coerce.number().int().positive('سعر الشراء يجب أن يكون أكبر من صفر'),
          sellPrice: z.coerce.number().int().positive('سعر البيع يجب أن يكون أكبر من صفر'),
          details: z.string().trim().max(3000).optional(),
          imageUrl: z.string().trim().optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        cleanup();
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات توفير المادة غير صالحة' });
        return;
      }

      const result = await db.withTransaction(async (tx) => {
        const missRes = await tx.query<{
          id: string;
          user_id: string;
          item_name: string;
          specs: string;
          status: string;
        }>('SELECT id, user_id, item_name, specs, status FROM missing_item_requests WHERE id = $1 FOR UPDATE', [reqId]);

        const miss = missRes.rows[0];
        if (!miss) {
          throw Object.assign(new Error('طلب المادة غير موجود'), { status: 404 });
        }
        if (miss.status !== 'بانتظار مسؤول المشتريات') {
          throw Object.assign(new Error('تمت معالجة هذا الطلب مسبقاً'), { status: 409 });
        }

        // Fallback image from a real matching product in the same subcategory if user didn't upload one
        let finalImageUrl = uploadedFile
          ? `/uploads/products/${uploadedFile.filename}`
          : parsed.data.imageUrl || '';

        if (!finalImageUrl) {
          const sampleRes = await tx.query<{ image_url: string }>(
            'SELECT image_url FROM products WHERE subcategory_id = $1 LIMIT 1',
            [parsed.data.subcategoryId],
          );
          finalImageUrl = sampleRes.rows[0]?.image_url || '/uploads/products/prod-001.jpg';
        }

        const effectiveColors = colors.length > 0 ? colors : ['أسود', 'فضي'];
        for (const c of effectiveColors) {
          await tx.query('INSERT INTO system_colors (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [c]);
        }

        const productId = `PRD-${Date.now().toString().slice(-6)}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
        const finalTitle = parsed.data.title || miss.item_name;
        const finalDetails = parsed.data.details || miss.specs;

        const prodInsert = await tx.query(
          `INSERT INTO products (id, category_id, subcategory_id, title, purchase_price, sell_price, colors, details, image_url, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, TRUE)
           RETURNING *`,
          [
            productId,
            parsed.data.categoryId,
            parsed.data.subcategoryId,
            finalTitle,
            parsed.data.purchasePrice,
            parsed.data.sellPrice,
            JSON.stringify(effectiveColors),
            finalDetails,
            finalImageUrl,
          ],
        );

        const missUpdate = await tx.query(
          `UPDATE missing_item_requests
           SET status = 'تم التوفير وإضافة المادة للمتجر',
               provided_product_id = $1,
               provided_price = $2
           WHERE id = $3
           RETURNING *`,
          [productId, parsed.data.sellPrice, reqId],
        );

        await createNotification(tx, {
          userId: miss.user_id,
          title: `توفرت المادة المطلوبة: ${finalTitle}`,
          message: `يسرنا إعلامك بتوفر المادة التي طلبتها (${finalTitle}) وإضافتها إلى المتجر بسعر تقسيط ${formatIqd(parsed.data.sellPrice)}. يمكنك الآن إضافتها للسلة وإتمام الطلب.`,
          sendWhatsApp: true,
        });

        return { product: prodInsert.rows[0], missingRequest: missUpdate.rows[0] };
      });

      res.status(201).json(result);
    } catch (err) {
      cleanup();
      next(err);
    }
  });

  router.get('/excel-template', (_req, res) => {
    const rows = [
      ['التصنيف الأول', 'التصنيف الثاني', 'اسم المادة', 'سعر الشراء', 'سعر البيع', 'الألوان المتوفرة', 'التفاصيل'],
      [
        'الأجهزة الكهربائية',
        'أجهزة تكييف',
        'سبلت جداري LG انفرتر 2 طن',
        750000,
        850000,
        'أبيض، فضي',
        'ضاغط مزدوج موفر للطاقة مع ضمان حقيقي 5 سنوات',
      ],
      [
        'الشاشات والإلكترونيات',
        'شاشات سمارت',
        'شاشة سامسونج سمارت 55 بوصة 4K',
        620000,
        700000,
        'أسود',
        'دقة UHD 4K مع نظام ذكي وريموت تحكم صوتي',
      ],
    ];

    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'الكتالوج');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="catalog-template.xlsx"');
    res.send(buffer);
  });

  router.post('/import-excel', uploaders.excelFile.single('file'), async (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'يرجى اختيار ملف Excel (.xlsx / .xls / .csv)' });
        return;
      }

      const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        res.status(400).json({ error: 'ملف Excel فارغ' });
        return;
      }

      const rawRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[firstSheet], { header: 1, defval: '' });
      if (rawRows.length < 2) {
        res.status(400).json({ error: 'الملف لا يحتوي على صفوف بيانات للاستيراد' });
        return;
      }

      // Check whether row 0 is header row
      const firstRowStr = rawRows[0].map((v) => String(v ?? '').trim());
      const hasHeader =
        firstRowStr[0].includes('التصنيف') ||
        firstRowStr[2].includes('اسم') ||
        firstRowStr[3].includes('سعر');
      const dataRows = hasHeader ? rawRows.slice(1) : rawRows;

      const summary = await db.withTransaction(async (tx) => {
        const [catsRes, subsRes, sampleImgsRes] = await Promise.all([
          tx.query<{ id: string; name: string }>('SELECT id, name FROM categories'),
          tx.query<{ id: string; category_id: string; name: string }>('SELECT id, category_id, name FROM subcategories'),
          tx.query<{ subcategory_id: string; image_url: string }>(
            'SELECT subcategory_id, MIN(image_url) AS image_url FROM products GROUP BY subcategory_id',
          ),
        ]);

        const catByName = new Map(catsRes.rows.map((c) => [c.name.trim(), c.id]));
        const subByKey = new Map(subsRes.rows.map((s) => [`${s.category_id}::${s.name.trim()}`, s.id]));
        const imgBySub = new Map(sampleImgsRes.rows.map((r) => [r.subcategory_id, r.image_url]));

        let importedCount = 0;
        let skippedCount = 0;
        const errors: string[] = [];

        for (let i = 0; i < dataRows.length; i++) {
          const row = dataRows[i];
          if (!Array.isArray(row) || row.every((cell) => String(cell ?? '').trim() === '')) {
            continue;
          }

          const catName = String(row[0] ?? '').trim();
          const subName = String(row[1] ?? '').trim();
          const title = String(row[2] ?? '').trim();
          const purchasePrice = Math.round(Number(String(row[3] ?? '').replace(/,/g, '').trim()));
          const sellPrice = Math.round(Number(String(row[4] ?? '').replace(/,/g, '').trim()));
          const colors = parseColorsInput(String(row[5] ?? 'أسود'));
          const details = String(row[6] ?? '').trim();
          const optionalImg = String(row[7] ?? '').trim();

          const rowNum = i + (hasHeader ? 2 : 1);
          if (!catName || !subName || !title || !Number.isFinite(purchasePrice) || !Number.isFinite(sellPrice) || purchasePrice < 0 || sellPrice < 0) {
            skippedCount++;
            errors.push(`سطر ${rowNum}: بيانات ناقصة أو أسعار غير صالحة`);
            continue;
          }

          let catId = catByName.get(catName);
          if (!catId) {
            catId = `CAT-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
            await tx.query('INSERT INTO categories (id, name) VALUES ($1, $2)', [catId, catName]);
            catByName.set(catName, catId);
          }

          const subKey = `${catId}::${subName}`;
          let subId = subByKey.get(subKey);
          if (!subId) {
            subId = `SUB-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
            await tx.query('INSERT INTO subcategories (id, category_id, name) VALUES ($1, $2, $3)', [
              subId,
              catId,
              subName,
            ]);
            subByKey.set(subKey, subId);
          }

          const effectiveColors = colors.length > 0 ? colors : ['أسود'];
          for (const c of effectiveColors) {
            await tx.query('INSERT INTO system_colors (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [c]);
          }

          const imageUrl = optionalImg || imgBySub.get(subId) || '/uploads/products/prod-001.jpg';
          const prodId = `PRD-${Date.now().toString().slice(-5)}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`;

          await tx.query(
            `INSERT INTO products (id, category_id, subcategory_id, title, purchase_price, sell_price, colors, details, image_url, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, TRUE)`,
            [prodId, catId, subId, title, purchasePrice, sellPrice, JSON.stringify(effectiveColors), details, imageUrl],
          );
          importedCount++;
        }

        return { importedCount, skippedCount, errors };
      });

      res.status(201).json(summary);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
