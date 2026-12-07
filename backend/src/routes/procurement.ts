import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router } from 'express';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import type { DbAdapter, DbClient } from '../db/client.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createUploaders } from '../middleware/upload.js';
import { createNotification } from '../services/whatsapp.js';
import { formatIqd } from '../services/walletMath.js';
import { queryAuditLogs, recordAuditLog } from '../services/auditLog.js';
import { rescheduleInstallmentsOnOrderApprove } from '../services/installmentMath.js';
import {
  buildCatalogWithImagesZip,
  buildShopsExcelBuffer,
  buildShopsTemplateBuffer,
  parseCatalogWithImagesUpload,
  parseColorsInput,
  saveExtractedImageBuffer,
} from '../services/catalogBundle.js';
import { env } from '../config/env.js';

const SHOP_LIST_QUERY = `
  SELECT sh.id, sh.shop_name, sh.phone1, sh.phone2, sh.address, sh.location_url, sh.created_at,
         COUNT(p.id)::int AS products_count
  FROM shops sh
  LEFT JOIN products p ON p.shop_id = sh.id AND COALESCE(p.is_deleted, FALSE) = FALSE
  GROUP BY sh.id
  ORDER BY sh.created_at DESC, sh.id DESC
`;

const shopInputSchema = z.object({
  shopName: z.string().trim().min(2, 'يرجى إدخال اسم المحل (حرفين على الأقل)').max(200),
  phone1: z.string().trim().min(5, 'يرجى إدخال رقم الهاتف 1').max(30),
  phone2: z.string().trim().max(30).optional().nullable().default(''),
  address: z.string().trim().min(3, 'يرجى إدخال عنوان المحل').max(500),
  locationUrl: z.string().trim().max(1000).optional().nullable().default(''),
});

export function createProcurementRouter(
  db: DbAdapter,
  uploadDir = env.uploadDir,
  seedAssetsDir = env.seedAssetsDir,
): Router {
  const router = Router();
  const uploaders = createUploaders(uploadDir);

  router.use(requireAuth, requireRole('PROCUREMENT'));

  async function resolveOptionalShopId(tx: DbClient, rawShopId: unknown): Promise<string | null> {
    const clean = typeof rawShopId === 'string' ? rawShopId.trim() : '';
    if (!clean) return null;
    const found = await tx.query<{ id: string }>('SELECT id FROM shops WHERE id = $1', [clean]);
    if (found.rows.length === 0) {
      throw Object.assign(new Error('المحل المحدد غير موجود في النظام'), { status: 400 });
    }
    return clean;
  }

  async function importShopsFromRows(
    tx: DbClient,
    rawRows: unknown[][],
  ): Promise<{ importedCount: number; skippedCount: number; errors: string[]; shopByName: Map<string, string> }> {
    const existingRes = await tx.query<{ id: string; shop_name: string }>('SELECT id, shop_name FROM shops');
    const shopByName = new Map(existingRes.rows.map((s) => [s.shop_name.trim().toLowerCase(), s.id]));

    if (rawRows.length === 0) {
      return { importedCount: 0, skippedCount: 0, errors: [], shopByName };
    }

    const firstRowStr = rawRows[0].map((v) => String(v ?? '').trim());
    const hasHeader =
      firstRowStr[0].includes('اسم') || firstRowStr[1].includes('هاتف') || firstRowStr[3].includes('عنوان');
    const dataRows = hasHeader ? rawRows.slice(1) : rawRows;

    let importedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    for (let i = 0; i < dataRows.length; i++) {
      const row = dataRows[i];
      if (!Array.isArray(row) || row.every((c) => String(c ?? '').trim() === '')) continue;

      const shopName = String(row[0] ?? '').trim();
      const phone1 = String(row[1] ?? '').trim();
      const phone2 = String(row[2] ?? '').trim() || null;
      const address = String(row[3] ?? '').trim();
      const locationUrl = String(row[4] ?? '').trim() || null;

      const rowNum = i + (hasHeader ? 2 : 1);
      if (!shopName || !phone1 || !address) {
        skippedCount++;
        errors.push(`سطر المحلات ${rowNum}: اسم المحل ورقم الهاتف 1 والعنوان حقول إجبارية`);
        continue;
      }

      const key = shopName.toLowerCase();
      if (shopByName.has(key)) {
        skippedCount++;
        errors.push(`سطر المحلات ${rowNum}: المحل "${shopName}" مسجل مسبقاً`);
        continue;
      }

      const shopId = `SHP-${Date.now().toString().slice(-5)}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
      await tx.query(
        `INSERT INTO shops (id, shop_name, phone1, phone2, address, location_url)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [shopId, shopName, phone1, phone2, address, locationUrl],
      );
      shopByName.set(key, shopId);
      importedCount++;
    }

    return { importedCount, skippedCount, errors, shopByName };
  }

  async function importProductsFromRows(
    tx: DbClient,
    rawRows: unknown[][],
    imageEntriesByName?: Map<string, Buffer>,
    embeddedRowImages?: Map<number, { buffer: Buffer; ext: string }>,
  ): Promise<{ importedCount: number; skippedCount: number; errors: string[] }> {
    const firstRowStr = (rawRows[0] || []).map((v) => String(v ?? '').trim());
    const hasHeader =
      firstRowStr[0]?.includes('التصنيف') ||
      firstRowStr[2]?.includes('اسم') ||
      firstRowStr[3]?.includes('سعر');
    const dataRows = hasHeader ? rawRows.slice(1) : rawRows;

    const findCol = (keywords: string[], fallbackIdx: number) => {
      if (!hasHeader) return fallbackIdx;
      const idx = firstRowStr.findIndex((h) => keywords.some((kw) => h.includes(kw)));
      return idx >= 0 ? idx : fallbackIdx;
    };

    const colCat = findCol(['التصنيف الأول', 'التصنيف الرئيسي'], 0);
    const colSub = findCol(['التصنيف الثاني', 'التصنيف الفرعي'], 1);
    const colTitle = findCol(['اسم المادة', 'المادة'], 2);
    const colBuy = findCol(['سعر الشراء', 'الشراء'], 3);
    const colSell = findCol(['سعر البيع', 'البيع'], 4);
    const colColors = findCol(['الألوان', 'اللون'], 5);
    const colDetails = findCol(['التفاصيل', 'المواصفات'], 6);
    const colShop = hasHeader ? firstRowStr.findIndex((h) => h.includes('المحل')) : -1;
    const colImgFile = hasHeader ? firstRowStr.findIndex((h) => h.includes('ملف الصورة')) : -1;
    const colImgUrl = hasHeader
      ? firstRowStr.findIndex((h) => h.includes('رابط الصورة'))
      : colShop === -1
        ? 7
        : 9;

    const [catsRes, subsRes, sampleImgsRes, shopsRes] = await Promise.all([
      tx.query<{ id: string; name: string }>('SELECT id, name FROM categories'),
      tx.query<{ id: string; category_id: string; name: string }>('SELECT id, category_id, name FROM subcategories'),
      tx.query<{ subcategory_id: string; image_url: string }>(
        'SELECT subcategory_id, MIN(image_url) AS image_url FROM products WHERE COALESCE(is_deleted, FALSE) = FALSE GROUP BY subcategory_id',
      ),
      tx.query<{ id: string; shop_name: string }>('SELECT id, shop_name FROM shops'),
    ]);

    const catByName = new Map(catsRes.rows.map((c) => [c.name.trim(), c.id]));
    const subByKey = new Map(subsRes.rows.map((s) => [`${s.category_id}::${s.name.trim()}`, s.id]));
    const imgBySub = new Map(sampleImgsRes.rows.map((r) => [r.subcategory_id, r.image_url]));
    const shopByName = new Map(shopsRes.rows.map((s) => [s.shop_name.trim().toLowerCase(), s.id]));

    let importedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    for (let i = 0; i < dataRows.length; i++) {
      const row = dataRows[i];
      if (!Array.isArray(row) || row.every((cell) => String(cell ?? '').trim() === '')) {
        continue;
      }

      const catName = String(row[colCat] ?? '').trim();
      const subName = String(row[colSub] ?? '').trim();
      const title = String(row[colTitle] ?? '').trim();
      const purchasePrice = Math.round(Number(String(row[colBuy] ?? '').replace(/,/g, '').trim()));
      const sellPrice = Math.round(Number(String(row[colSell] ?? '').replace(/,/g, '').trim()));
      const colors = parseColorsInput(String(row[colColors] ?? 'أسود'));
      const details = String(row[colDetails] ?? '').trim();
      const shopNameInput = colShop >= 0 ? String(row[colShop] ?? '').trim() : '';
      const imageFileRef = colImgFile >= 0 ? String(row[colImgFile] ?? '').trim() : '';
      const optionalImgUrl = colImgUrl >= 0 ? String(row[colImgUrl] ?? '').trim() : '';

      const rowNum = i + (hasHeader ? 2 : 1);
      if (
        !catName ||
        !subName ||
        !title ||
        !Number.isFinite(purchasePrice) ||
        !Number.isFinite(sellPrice) ||
        purchasePrice < 0 ||
        sellPrice < 0
      ) {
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

      // Resolve bundled zip image -> embedded xlsx row image -> explicit image URL -> subcategory fallback
      let resolvedImageUrl = '';
      const rawRowIndex = i + (hasHeader ? 1 : 0);

      if (imageEntriesByName && imageFileRef) {
        const cleanRef = imageFileRef.replace(/\\/g, '/').toLowerCase();
        const baseRef = cleanRef.split('/').pop() || '';
        const matchedBuf = imageEntriesByName.get(cleanRef) || imageEntriesByName.get(baseRef);
        if (matchedBuf) {
          const extMatch = /\.[a-z0-9]+$/i.exec(baseRef);
          resolvedImageUrl = saveExtractedImageBuffer(uploadDir, matchedBuf, extMatch ? extMatch[0] : '.jpg');
        }
      }

      if (!resolvedImageUrl && embeddedRowImages?.has(rawRowIndex)) {
        const emb = embeddedRowImages.get(rawRowIndex)!;
        resolvedImageUrl = saveExtractedImageBuffer(uploadDir, emb.buffer, emb.ext);
      }

      if (!resolvedImageUrl) {
        resolvedImageUrl = optionalImgUrl || imgBySub.get(subId) || '/uploads/products/prod-001.webp';
      }

      const shopId = shopNameInput ? shopByName.get(shopNameInput.toLowerCase()) ?? null : null;
      const prodId = `PRD-${Date.now().toString().slice(-5)}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`;

      await tx.query(
        `INSERT INTO products (id, category_id, subcategory_id, shop_id, title, purchase_price, sell_price, colors, details, image_url, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, TRUE)`,
        [
          prodId,
          catId,
          subId,
          shopId,
          title,
          purchasePrice,
          sellPrice,
          JSON.stringify(effectiveColors),
          details,
          resolvedImageUrl,
        ],
      );
      importedCount++;
    }

    return { importedCount, skippedCount, errors };
  }

  router.get('/dashboard', async (_req, res, next) => {
    try {
      const [settingsRes, catRes, subRes, colorsRes, shopsRes, missingRes, productsRes, approvedOrdersRes, auditLogs] =
        await Promise.all([
          db.query<{ default_profit_percent: number }>(
            'SELECT default_profit_percent FROM system_settings WHERE id = 1',
          ),
          db.query<{ id: string; name: string }>('SELECT id, name FROM categories ORDER BY id'),
          db.query<{ id: string; category_id: string; name: string }>(
            'SELECT id, category_id, name FROM subcategories ORDER BY category_id, id',
          ),
          db.query<{ name: string; hex_code: string | null }>('SELECT name, hex_code FROM system_colors ORDER BY name'),
          db.query(SHOP_LIST_QUERY),
          db.query(
            `SELECT m.*, u.full_name AS customer_name, u.phone AS customer_phone, u.card_number
             FROM missing_item_requests m
             JOIN users u ON u.user_id = m.user_id
             ORDER BY CASE WHEN m.status = 'بانتظار مسؤول المشتريات' THEN 1 ELSE 2 END, m.created_at DESC`,
          ),
          db.query(
            `SELECT p.*, c.name AS category_name, s.name AS subcategory_name,
                    sh.shop_name, sh.phone1 AS shop_phone1, sh.phone2 AS shop_phone2,
                    sh.address AS shop_address, sh.location_url AS shop_location_url
             FROM products p
             JOIN categories c ON c.id = p.category_id
             JOIN subcategories s ON s.id = p.subcategory_id
             LEFT JOIN shops sh ON sh.id = p.shop_id
             WHERE COALESCE(p.is_deleted, FALSE) = FALSE
             ORDER BY p.created_at DESC, p.id ASC`,
          ),
          db.query<{
            id: string;
            user_id: string;
            customer_name: string | null;
            customer_phone: string | null;
            card_number: string;
            status: string;
            final_total: number;
            note: string | null;
            approved_by: string | null;
            approved_at: string | null;
            procurement_status: string;
            procurement_note: string | null;
            procurement_updated_by: string | null;
            procurement_updated_at: string | null;
            created_at: string;
          }>(
            `SELECT o.id, o.user_id, u.full_name AS customer_name, u.phone AS customer_phone, u.card_number,
                    o.status, o.final_total, o.note, o.approved_by, o.approved_at,
                    COALESCE(o.procurement_status, 'بانتظار التوفير') AS procurement_status,
                    o.procurement_note, o.procurement_updated_by, o.procurement_updated_at, o.created_at
             FROM orders o
             JOIN users u ON u.user_id = o.user_id
             WHERE o.status = 'تم التجهيز'
             ORDER BY CASE WHEN COALESCE(o.procurement_status, 'بانتظار التوفير') = 'بانتظار التوفير' THEN 1 ELSE 2 END,
                      o.approved_at DESC NULLS LAST, o.created_at DESC`,
          ),
          queryAuditLogs(db, { role: 'PROCUREMENT' }),
        ]);

      const approvedOrderIds = approvedOrdersRes.rows.map((o) => o.id);
      const itemsByOrder = new Map<string, unknown[]>();
      if (approvedOrderIds.length > 0) {
        const itemsRes = await db.query<{
          id: number;
          order_id: string;
          product_id: string | null;
          title: string;
          color: string;
          qty: number;
          purchase_price: number;
          unit_price: number;
        }>(
          `SELECT id, order_id, product_id, title, color, qty, purchase_price, unit_price
           FROM order_items
           WHERE order_id = ANY($1::text[])
           ORDER BY id ASC`,
          [approvedOrderIds],
        );
        for (const it of itemsRes.rows) {
          const list = itemsByOrder.get(it.order_id) || [];
          list.push(it);
          itemsByOrder.set(it.order_id, list);
        }
      }

      const approvedOrders = approvedOrdersRes.rows.map((o) => ({
        ...o,
        final_total: Number(o.final_total),
        items: itemsByOrder.get(o.id) || [],
      }));

      res.json({
        defaultProfitPercent: Number(settingsRes.rows[0]?.default_profit_percent ?? 10),
        categories: catRes.rows,
        subcategories: subRes.rows,
        systemColors: colorsRes.rows,
        shops: shopsRes.rows,
        missingRequests: missingRes.rows,
        products: productsRes.rows,
        approvedOrders,
        auditLogs,
      });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // SHOPS MANAGEMENT ENDPOINTS (جدول المحلات المنفصل + الحذف المتسلسل + Excel)
  // =========================================================================

  router.get('/shops', async (_req, res, next) => {
    try {
      const shopsRes = await db.query(SHOP_LIST_QUERY);
      res.json({ shops: shopsRes.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/shops', async (req, res, next) => {
    try {
      const parsed = shopInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات المحل غير صالحة' });
        return;
      }

      const id = `SHP-${Date.now().toString().slice(-6)}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
      const shop = await db.withTransaction(async (tx) => {
        const ins = await tx.query(
          `INSERT INTO shops (id, shop_name, phone1, phone2, address, location_url)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING *, 0::int AS products_count`,
          [
            id,
            parsed.data.shopName,
            parsed.data.phone1,
            parsed.data.phone2 || null,
            parsed.data.address,
            parsed.data.locationUrl || null,
          ],
        );

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'SHOP_CREATED',
          actionLabel: 'إضافة محل جديد',
          entityType: 'SHOP',
          entityId: id,
          details: `${parsed.data.shopName} — ${parsed.data.address}`,
        });
        return ins.rows[0];
      });

      res.status(201).json({ shop });
    } catch (err) {
      next(err);
    }
  });

  router.put('/shops/:id', async (req, res, next) => {
    try {
      const parsed = shopInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات المحل غير صالحة' });
        return;
      }

      const shopId = req.params.id;
      const shop = await db.withTransaction(async (tx) => {
        const upd = await tx.query(
          `UPDATE shops
           SET shop_name = $1, phone1 = $2, phone2 = $3, address = $4, location_url = $5
           WHERE id = $6
           RETURNING *`,
          [
            parsed.data.shopName,
            parsed.data.phone1,
            parsed.data.phone2 || null,
            parsed.data.address,
            parsed.data.locationUrl || null,
            shopId,
          ],
        );
        if (upd.rows.length === 0) {
          throw Object.assign(new Error('المحل غير موجود'), { status: 404 });
        }

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'SHOP_UPDATED',
          actionLabel: 'تعديل بيانات محل',
          entityType: 'SHOP',
          entityId: shopId,
          details: `${parsed.data.shopName} — ${parsed.data.address}`,
        });
        return upd.rows[0];
      });

      res.json({ shop });
    } catch (err) {
      next(err);
    }
  });

  async function executeDeleteShopsCascade(shopIds: string[], reqAuth: Express.Request['auth']) {
    return db.withTransaction(async (tx) => {
      const countRes = await tx.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM products WHERE shop_id = ANY($1::text[]) AND COALESCE(is_deleted, FALSE) = FALSE`,
        [shopIds],
      );
      const cascadeDeletedProductsCount = Number(countRes.rows[0]?.cnt ?? 0);

      // Detach historical order_items references so historical invoices stay preserved while ON DELETE CASCADE removes products
      await tx.query(
        `UPDATE order_items
         SET product_id = NULL
         WHERE product_id IN (SELECT id FROM products WHERE shop_id = ANY($1::text[]))`,
        [shopIds],
      );

      const deletedRes = await tx.query<{ id: string; shop_name: string }>(
        'DELETE FROM shops WHERE id = ANY($1::text[]) RETURNING id, shop_name',
        [shopIds],
      );
      if (deletedRes.rows.length === 0) {
        throw Object.assign(new Error('المحل غير موجود أو تم حذفه مسبقاً'), { status: 404 });
      }

      const names = deletedRes.rows.map((s) => s.shop_name).join('، ');
      await recordAuditLog(tx, {
        auth: reqAuth,
        actionType: deletedRes.rows.length > 1 ? 'SHOPS_BULK_DELETED' : 'SHOP_DELETED',
        actionLabel: deletedRes.rows.length > 1 ? 'حذف محلات متعددة مع موادها' : 'حذف محل مع كافة مواده',
        entityType: 'SHOP',
        entityId: deletedRes.rows[0].id,
        details: `حذف (${names}) مع حذف ${cascadeDeletedProductsCount} مادة مرتبطة تلقائياً`,
      });

      return {
        ok: true,
        deletedShops: deletedRes.rows,
        cascadeDeletedProductsCount,
      };
    });
  }

  router.delete('/shops/:id', async (req, res, next) => {
    try {
      const result = await executeDeleteShopsCascade([req.params.id], req.auth);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/shops/bulk-delete', async (req, res, next) => {
    try {
      const parsed = z
        .object({ ids: z.array(z.string().trim().min(1)).min(1, 'يرجى تحديد محل واحد على الأقل للحذف') })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات غير صالحة' });
        return;
      }
      const result = await executeDeleteShopsCascade(parsed.data.ids, req.auth);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/shops/excel-template', (_req, res) => {
    const buffer = buildShopsTemplateBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="shops-template.xlsx"');
    res.send(buffer);
  });

  router.get('/shops/export-excel', async (_req, res, next) => {
    try {
      const shopsRes = await db.query<{
        shop_name: string;
        phone1: string;
        phone2: string | null;
        address: string;
        location_url: string | null;
      }>('SELECT shop_name, phone1, phone2, address, location_url FROM shops ORDER BY created_at DESC, id DESC');
      const buffer = buildShopsExcelBuffer(shopsRes.rows);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="shops-export.xlsx"');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  });

  router.post('/shops/import-excel', uploaders.excelFile.single('file'), async (req, res, next) => {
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
      if (rawRows.length === 0) {
        res.status(400).json({ error: 'الملف لا يحتوي على صفوف بيانات للاستيراد' });
        return;
      }

      const summary = await db.withTransaction(async (tx) => {
        const resImport = await importShopsFromRows(tx, rawRows);
        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'SHOPS_IMPORTED',
          actionLabel: 'استيراد جدول المحلات من Excel',
          entityType: 'SHOP',
          entityId: null,
          details: `تم استيراد ${resImport.importedCount} محل وتخطي ${resImport.skippedCount}`,
        });
        return {
          importedCount: resImport.importedCount,
          skippedCount: resImport.skippedCount,
          errors: resImport.errors,
        };
      });

      res.status(201).json(summary);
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

        let count = 0;
        if (parsed.data.applyToAll) {
          const factor = 1 + parsed.data.defaultProfitPercent / 100;
          const upd = await tx.query(
            'UPDATE products SET sell_price = ROUND(purchase_price * $1::numeric)::bigint WHERE COALESCE(is_deleted, FALSE) = FALSE',
            [factor],
          );
          count = upd.rowCount ?? 0;
        }
        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'PROFIT_MARGIN_UPDATED',
          actionLabel: 'تحديث هامش الربح الافتراضي',
          entityType: 'SETTINGS',
          entityId: 'system_settings',
          details: `تعيين هامش الربح إلى ${parsed.data.defaultProfitPercent}%${parsed.data.applyToAll ? ` وتطبيقه على ${count} مادة` : ''}`,
        });
        return count;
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
          shopId: z.string().trim().optional().nullable(),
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
        const shopId = await resolveOptionalShopId(tx, parsed.data.shopId);
        for (const c of colors) {
          await tx.query('INSERT INTO system_colors (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [c]);
        }

        const inserted = await tx.query(
          `INSERT INTO products (id, category_id, subcategory_id, shop_id, title, purchase_price, sell_price, colors, details, image_url, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, TRUE)
           RETURNING *`,
          [
            id,
            parsed.data.categoryId,
            parsed.data.subcategoryId,
            shopId,
            parsed.data.title,
            parsed.data.purchasePrice,
            parsed.data.sellPrice,
            JSON.stringify(colors),
            parsed.data.details,
            finalImageUrl,
          ],
        );
        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'PRODUCT_CREATED',
          actionLabel: 'إضافة مادة جديدة للكتالوج',
          entityType: 'PRODUCT',
          entityId: id,
          amount: parsed.data.sellPrice,
          details: `إضافة المادة: ${parsed.data.title} (بيع ${formatIqd(parsed.data.sellPrice)})`,
        });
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
          shopId: z.string().trim().optional().nullable(),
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
        const shopId = await resolveOptionalShopId(tx, parsed.data.shopId);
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
           SET category_id = $1, subcategory_id = $2, shop_id = $3, title = $4, purchase_price = $5, sell_price = $6,
               colors = $7::jsonb, details = $8, image_url = $9, is_active = $10
           WHERE id = $11
           RETURNING *`,
          [
            parsed.data.categoryId,
            parsed.data.subcategoryId,
            shopId,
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
        const row = updated.rows[0] as { id: string; title: string; sell_price: number };
        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'PRODUCT_UPDATED',
          actionLabel: 'تعديل مادة في الكتالوج',
          entityType: 'product',
          entityId: row.id,
          amount: row.sell_price,
          details: `${row.title} — سعر البيع ${formatIqd(row.sell_price)}`,
        });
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

      await recordAuditLog(db, {
        auth: req.auth,
        actionType: 'PRODUCT_DELETED',
        actionLabel: 'حذف مادة من الكتالوج',
        entityType: 'PRODUCT',
        entityId: productId,
        details: `حذف المادة: ${deleted.rows[0].title}`,
      });

      res.json({ ok: true, deletedProduct: deleted.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/products/bulk-delete', async (req, res, next) => {
    try {
      const parsed = z
        .object({ ids: z.array(z.string().trim().min(1)).min(1, 'يرجى تحديد مادة واحدة على الأقل للحذف') })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات غير صالحة' });
        return;
      }

      const deletedProducts = await db.withTransaction(async (tx) => {
        const deleted = await tx.query<{ id: string; title: string }>(
          `UPDATE products
           SET is_deleted = TRUE, is_active = FALSE, deleted_at = CURRENT_TIMESTAMP
           WHERE id = ANY($1::text[]) AND COALESCE(is_deleted, FALSE) = FALSE
           RETURNING id, title`,
          [parsed.data.ids],
        );

        if (deleted.rows.length === 0) {
          throw Object.assign(new Error('لم يتم العثور على مواد فعالة مطابقة للحذف'), { status: 404 });
        }

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'PRODUCTS_BULK_DELETED',
          actionLabel: 'حذف متعدد للمواد من الكتالوج',
          entityType: 'PRODUCT',
          entityId: deleted.rows[0].id,
          details: `حذف ${deleted.rows.length} مادة دفعة واحدة`,
        });

        return deleted.rows;
      });

      res.json({ ok: true, deletedCount: deletedProducts.length, deletedProducts });
    } catch (err) {
      next(err);
    }
  });

  router.post('/products/bulk-update', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          ids: z.array(z.string().trim().min(1)).min(1, 'يرجى تحديد مادة واحدة على الأقل للتعديل'),
          shopAction: z.enum(['keep', 'assign', 'clear']).optional().default('keep'),
          shopId: z.string().trim().optional().nullable(),
          categoryId: z.string().trim().min(1).optional(),
          subcategoryId: z.string().trim().min(1).optional(),
          isActive: z.boolean().optional(),
          profitPercent: z
            .number()
            .min(0, 'نسبة الربح لا يمكن أن تكون سالبة')
            .max(300, 'الحد الأقصى لنسبة الربح هو 300%')
            .optional(),
          colors: z.array(z.string().trim().min(1)).optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات التعديل الجماعي غير صالحة' });
        return;
      }

      const d = parsed.data;
      if ((d.categoryId && !d.subcategoryId) || (!d.categoryId && d.subcategoryId)) {
        res.status(400).json({ error: 'عند تغيير التصنيف يجب تحديد الصنف الأول والصنف الثاني معاً' });
        return;
      }
      if (d.shopAction === 'assign' && (!d.shopId || !d.shopId.trim())) {
        res.status(400).json({ error: 'يرجى اختيار المحل المورّد لإسناد المواد إليه' });
        return;
      }
      if (d.colors !== undefined && d.colors.length === 0) {
        res.status(400).json({ error: 'يرجى اختيار لون واحد على الأقل عند تعديل الألوان' });
        return;
      }

      const hasChange =
        d.shopAction !== 'keep' ||
        (Boolean(d.categoryId) && Boolean(d.subcategoryId)) ||
        d.isActive !== undefined ||
        d.profitPercent !== undefined ||
        d.colors !== undefined;

      if (!hasChange) {
        res.status(400).json({ error: 'يرجى اختيار حقل واحد على الأقل لتطبيق التعديل الجماعي' });
        return;
      }

      const result = await db.withTransaction(async (tx) => {
        const setClauses: string[] = [];
        const params: unknown[] = [];
        const summaryParts: string[] = [];

        if (d.shopAction === 'assign') {
          const resolvedShopId = await resolveOptionalShopId(tx, d.shopId);
          if (!resolvedShopId) {
            throw Object.assign(new Error('يرجى اختيار المحل المورّد'), { status: 400 });
          }
          const shopNameRes = await tx.query<{ shop_name: string }>('SELECT shop_name FROM shops WHERE id = $1', [
            resolvedShopId,
          ]);
          params.push(resolvedShopId);
          setClauses.push(`shop_id = $${params.length}`);
          summaryParts.push(`إسناد للمحل: ${shopNameRes.rows[0]?.shop_name || resolvedShopId}`);
        } else if (d.shopAction === 'clear') {
          setClauses.push('shop_id = NULL');
          summaryParts.push('إرجاع إلى مخزون المنصة الرئيسي');
        }

        if (d.categoryId && d.subcategoryId) {
          const subCheck = await tx.query<{ name: string }>(
            'SELECT s.name FROM subcategories s WHERE s.id = $1 AND s.category_id = $2',
            [d.subcategoryId, d.categoryId],
          );
          if (subCheck.rows.length === 0) {
            throw Object.assign(new Error('الصنف الثاني المختار غير مرتبط بالصنف الأول'), { status: 400 });
          }
          params.push(d.categoryId);
          setClauses.push(`category_id = $${params.length}`);
          params.push(d.subcategoryId);
          setClauses.push(`subcategory_id = $${params.length}`);
          summaryParts.push(`تغيير التصنيف (${subCheck.rows[0].name})`);
        }

        if (d.isActive !== undefined) {
          params.push(d.isActive);
          setClauses.push(`is_active = $${params.length}`);
          summaryParts.push(d.isActive ? 'تفعيل في المتجر' : 'إخفاء من المتجر');
        }

        if (d.profitPercent !== undefined) {
          const factor = 1 + d.profitPercent / 100;
          params.push(factor);
          setClauses.push(
            `sell_price = CASE WHEN COALESCE(purchase_price, 0) > 0 THEN ROUND(purchase_price * $${params.length}::numeric)::bigint ELSE sell_price END`,
          );
          summaryParts.push(`نسبة الربح ${d.profitPercent}%`);
        }

        if (d.colors !== undefined) {
          const uniqueColors = Array.from(new Set(d.colors.map((c) => c.trim()).filter(Boolean)));
          for (const c of uniqueColors) {
            await tx.query('INSERT INTO system_colors (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [c]);
          }
          params.push(JSON.stringify(uniqueColors));
          setClauses.push(`colors = $${params.length}::jsonb`);
          summaryParts.push(`تحديث الألوان (${uniqueColors.join('، ')})`);
        }

        params.push(d.ids);
        const idParamIdx = params.length;

        const updatedRes = await tx.query<{ id: string; title: string }>(
          `UPDATE products
           SET ${setClauses.join(', ')}
           WHERE id = ANY($${idParamIdx}::text[]) AND COALESCE(is_deleted, FALSE) = FALSE
           RETURNING id, title`,
          params,
        );

        if (updatedRes.rows.length === 0) {
          throw Object.assign(new Error('لم يتم العثور على مواد فعالة مطابقة للتعديل'), { status: 404 });
        }

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'PRODUCTS_BULK_UPDATED',
          actionLabel: 'تعديل جماعي للمواد في الكتالوج',
          entityType: 'PRODUCT',
          entityId: updatedRes.rows[0].id,
          details: `تعديل ${updatedRes.rows.length} مادة: ${summaryParts.join(' • ')}`,
        });

        return {
          updatedCount: updatedRes.rows.length,
          updatedProducts: updatedRes.rows,
          summaryParts,
        };
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/:id/procurement-status', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          procurementStatus: z.enum(['تم التجهيز والاستلام', 'لم يتم التجهيز'], {
            errorMap: () => ({ message: 'حالة المعالجة يجب أن تكون تم التجهيز والاستلام أو لم يتم التجهيز' }),
          }),
          reason: z.string().trim().max(1000).optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات المعالجة غير صالحة' });
        return;
      }

      if (
        parsed.data.procurementStatus === 'لم يتم التجهيز' &&
        (!parsed.data.reason || parsed.data.reason.trim().length < 3)
      ) {
        res.status(400).json({ error: 'يرجى إدخال سبب عدم التجهيز (3 أحرف على الأقل)' });
        return;
      }

      const orderId = req.params.id;
      const result = await db.withTransaction(async (tx) => {
        const orderRes = await tx.query<{
          id: string;
          user_id: string;
          status: string;
          final_total: number;
          procurement_status: string | null;
        }>(
          'SELECT id, user_id, status, final_total, procurement_status FROM orders WHERE id = $1 FOR UPDATE',
          [orderId],
        );

        const order = orderRes.rows[0];
        if (!order) {
          throw Object.assign(new Error('السلة غير موجودة'), { status: 404 });
        }
        if (order.status !== 'تم التجهيز') {
          throw Object.assign(new Error('لم يتم الاعتماد النهائي لهذه السلة من الإداري بعد'), { status: 409 });
        }

        const actor = req.auth?.username || 'procurement';
        const noteText =
          parsed.data.procurementStatus === 'لم يتم التجهيز'
            ? parsed.data.reason!.trim()
            : parsed.data.reason?.trim() || null;

        const upd = await tx.query(
          `UPDATE orders
           SET procurement_status = $1,
               procurement_note = $2,
               procurement_updated_by = $3,
               procurement_updated_at = CURRENT_TIMESTAMP
           WHERE id = $4
           RETURNING id, user_id, status, final_total, procurement_status, procurement_note, procurement_updated_by, procurement_updated_at`,
          [parsed.data.procurementStatus, noteText, actor, orderId],
        );

        if (parsed.data.procurementStatus === 'لم يتم التجهيز') {
          await rescheduleInstallmentsOnOrderApprove(tx, order.user_id);
        }

        const isFulfilled = parsed.data.procurementStatus === 'تم التجهيز والاستلام';
        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: isFulfilled ? 'BASKET_PROCUREMENT_RECEIVED' : 'BASKET_PROCUREMENT_REJECTED',
          actionLabel: isFulfilled ? 'تأكيد تجهيز واستلام سلة مشتريات' : 'تعذر تجهيز سلة مشتريات',
          entityType: 'ORDER',
          entityId: orderId,
          targetUserId: order.user_id,
          amount: Number(order.final_total),
          details: isFulfilled
            ? `تم التجهيز والاستلام للسلة ${orderId}${noteText ? ` — ${noteText}` : ''}`
            : `لم يتم تجهيز السلة ${orderId} — السبب: ${noteText}`,
        });

        await createNotification(tx, {
          userId: order.user_id,
          title: isFulfilled ? `اكتمل تجهيز واستلام السلة ${orderId}` : `إشعار بخصوص السلة ${orderId}: لم يتم التجهيز`,
          message: isFulfilled
            ? `تم تأكيد تجهيز واستلام كافة مواد السلة ${orderId} بنجاح.`
            : `نعتذر، لم يتم تجهيز السلة رقم ${orderId}. السبب: ${noteText}. تم تحديث رصيدك المالي تلقائياً.`,
          sendWhatsApp: true,
        });

        return upd.rows[0];
      });

      res.json({ order: result });
    } catch (err) {
      next(err);
    }
  });

  router.get('/audit-logs', async (req, res, next) => {
    try {
      const logs = await queryAuditLogs(db, {
        role: 'PROCUREMENT',
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
        actionType: typeof req.query.actionType === 'string' ? req.query.actionType : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      });
      res.json({ logs });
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
          finalImageUrl = sampleRes.rows[0]?.image_url || '/uploads/products/prod-001.webp';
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

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'MISSING_ITEM_FULFILLED',
          actionLabel: 'توفير مادة مفقودة وإضافتها للمتجر',
          entityType: 'missing_request',
          entityId: reqId,
          targetUserId: miss.user_id,
          amount: parsed.data.sellPrice,
          details: `${finalTitle} (المنتج ${productId})`,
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

      const summary = await db.withTransaction(async (tx) => {
        const resImport = await importProductsFromRows(tx, rawRows);
        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'CATALOG_IMPORTED',
          actionLabel: 'استيراد منتجات من ملف Excel',
          entityType: 'product',
          entityId: null,
          amount: null,
          details: `تم استيراد ${resImport.importedCount} منتج وتخطي ${resImport.skippedCount}`,
        });
        return resImport;
      });

      res.status(201).json(summary);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // EXPORT & IMPORT ALL CATALOG PRODUCTS WITH IMAGES (.ZIP / .XLSX)
  // =========================================================================

  router.get('/export-with-images', async (req, res, next) => {
    try {
      const zipBuffer = await buildCatalogWithImagesZip(db, uploadDir, seedAssetsDir);
      await recordAuditLog(db, {
        auth: req.auth,
        actionType: 'CATALOG_EXPORTED_WITH_IMAGES',
        actionLabel: 'تصدير كافة المواد مع الصور',
        entityType: 'PRODUCT',
        entityId: null,
        details: 'تصدير أرشيف الكتالوج الكامل بالصور والمحلات',
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="catalog-with-images.zip"');
      res.send(zipBuffer);
    } catch (err) {
      next(err);
    }
  });

  router.post('/import-with-images', uploaders.bundleFile.single('file'), async (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'يرجى اختيار ملف الأرشيف (.zip) أو ملف Excel (.xlsx) المتضمن للصور' });
        return;
      }

      const bundle = await parseCatalogWithImagesUpload(req.file.buffer, req.file.originalname);
      if (bundle.productRows.length < 2) {
        res.status(400).json({ error: 'ملف المواد لا يحتوي على صفوف بيانات للاستيراد' });
        return;
      }

      const summary = await db.withTransaction(async (tx) => {
        let shopsImportedCount = 0;
        const allErrors: string[] = [];

        if (bundle.shopRows.length >= 2) {
          const shopRes = await importShopsFromRows(tx, bundle.shopRows);
          shopsImportedCount = shopRes.importedCount;
          allErrors.push(...shopRes.errors);
        }

        const prodRes = await importProductsFromRows(
          tx,
          bundle.productRows,
          bundle.imageEntriesByName,
          bundle.embeddedRowImages,
        );
        allErrors.push(...prodRes.errors);

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'CATALOG_IMPORTED_WITH_IMAGES',
          actionLabel: 'استيراد كافة المواد مع الصور',
          entityType: 'PRODUCT',
          entityId: null,
          details: `تم استيراد ${prodRes.importedCount} مادة و${shopsImportedCount} محل وتخطي ${prodRes.skippedCount}`,
        });

        return {
          importedCount: prodRes.importedCount,
          shopsImportedCount,
          skippedCount: prodRes.skippedCount,
          errors: allErrors,
        };
      });

      res.status(201).json(summary);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
