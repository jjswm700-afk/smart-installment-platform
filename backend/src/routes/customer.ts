import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/client.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createCustomerRouter(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth, requireRole('CUSTOMER'));

  router.put('/profile', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          fullName: z.string().trim().min(2, 'يرجى إدخال الاسم الكامل (حرفين على الأقل)').max(150),
          phone: z
            .string()
            .trim()
            .min(7, 'يرجى إدخال رقم هاتف واتساب صالح')
            .max(30)
            .regex(/^[+\d\s-]+$/, 'رقم الهاتف يجب أن يحتوي على أرقام إنجليزية صالحة'),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات غير صالحة' });
        return;
      }

      const userId = req.auth!.userId!;
      const updated = await db.query<{
        user_id: string;
        card_number: string;
        full_name: string | null;
        phone: string | null;
      }>(
        `UPDATE users SET full_name = $1, phone = $2 WHERE user_id = $3
         RETURNING user_id, card_number, full_name, phone`,
        [parsed.data.fullName, parsed.data.phone, userId],
      );

      res.json({ user: updated.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.get('/catalog', async (req, res, next) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';
      const subcategoryId = typeof req.query.subcategoryId === 'string' ? req.query.subcategoryId.trim() : '';
      const color = typeof req.query.color === 'string' ? req.query.color.trim() : '';
      const minPriceRaw = typeof req.query.minPrice === 'string' && req.query.minPrice !== '' ? Number(req.query.minPrice) : null;
      const maxPriceRaw = typeof req.query.maxPrice === 'string' && req.query.maxPrice !== '' ? Number(req.query.maxPrice) : null;

      const conditions: string[] = ['p.is_active = TRUE', 'COALESCE(p.is_deleted, FALSE) = FALSE'];
      const params: unknown[] = [];

      if (search) {
        params.push(`%${search}%`);
        const idx = params.length;
        conditions.push(`(p.title ILIKE $${idx} OR COALESCE(p.details, '') ILIKE $${idx})`);
      }
      if (categoryId) {
        params.push(categoryId);
        conditions.push(`p.category_id = $${params.length}`);
      }
      if (subcategoryId) {
        params.push(subcategoryId);
        conditions.push(`p.subcategory_id = $${params.length}`);
      }
      if (color) {
        params.push(JSON.stringify([color]));
        conditions.push(`p.colors @> $${params.length}::jsonb`);
      }
      if (minPriceRaw !== null && Number.isFinite(minPriceRaw)) {
        params.push(Math.max(0, Math.floor(minPriceRaw)));
        conditions.push(`p.sell_price >= $${params.length}`);
      }
      if (maxPriceRaw !== null && Number.isFinite(maxPriceRaw)) {
        params.push(Math.max(0, Math.floor(maxPriceRaw)));
        conditions.push(`p.sell_price <= $${params.length}`);
      }

      const whereClause = conditions.join(' AND ');

      const [catRes, subRes, colorsRes, prodRes] = await Promise.all([
        db.query<{ id: string; name: string }>('SELECT id, name FROM categories ORDER BY id'),
        db.query<{ id: string; category_id: string; name: string }>(
          'SELECT id, category_id, name FROM subcategories ORDER BY category_id, id',
        ),
        db.query<{ name: string; hex_code: string | null }>('SELECT name, hex_code FROM system_colors ORDER BY name'),
        db.query<{
          id: string;
          category_id: string;
          subcategory_id: string;
          category_name: string;
          subcategory_name: string;
          title: string;
          sell_price: number;
          colors: string[];
          details: string | null;
          image_url: string;
        }>(
          `SELECT p.id, p.category_id, p.subcategory_id, c.name AS category_name, s.name AS subcategory_name,
                  p.title, p.sell_price, p.colors, p.details, p.image_url
           FROM products p
           JOIN categories c ON c.id = p.category_id
           JOIN subcategories s ON s.id = p.subcategory_id
           WHERE ${whereClause}
           ORDER BY p.created_at DESC, p.id ASC`,
          params,
        ),
      ]);

      // Extract all unique colors across active products + system_colors
      const colorSet = new Set<string>(colorsRes.rows.map((c) => c.name));
      for (const p of prodRes.rows) {
        if (Array.isArray(p.colors)) {
          for (const col of p.colors) colorSet.add(col);
        }
      }

      res.json({
        categories: catRes.rows,
        subcategories: subRes.rows,
        colors: Array.from(colorSet),
        products: prodRes.rows,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/orders', async (req, res, next) => {
    try {
      const userId = req.auth!.userId!;
      const ordersRes = await db.query<{
        id: string;
        status: 'جديد' | 'قيد الإجراء' | 'تم التجهيز';
        review_datetime: string | null;
        final_total: number;
        note: string | null;
        created_at: string;
      }>(
        `SELECT id, status, review_datetime, final_total, note, created_at
         FROM orders WHERE user_id = $1 ORDER BY created_at DESC`,
        [userId],
      );

      if (ordersRes.rows.length === 0) {
        res.json({ orders: [] });
        return;
      }

      const orderIds = ordersRes.rows.map((o) => o.id);
      const itemsRes = await db.query<{
        id: number;
        order_id: string;
        product_id: string;
        title: string;
        color: string;
        qty: number;
        unit_price: number;
      }>(
        `SELECT id, order_id, product_id, title, color, qty, unit_price
         FROM order_items WHERE order_id = ANY($1::text[]) ORDER BY id ASC`,
        [orderIds],
      );

      const itemsByOrder = new Map<string, typeof itemsRes.rows>();
      for (const item of itemsRes.rows) {
        const list = itemsByOrder.get(item.order_id) || [];
        list.push(item);
        itemsByOrder.set(item.order_id, list);
      }

      res.json({
        orders: ordersRes.rows.map((o) => ({
          ...o,
          items: itemsByOrder.get(o.id) || [],
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          items: z
            .array(
              z.object({
                productId: z.string().min(1),
                color: z.string().trim().min(1, 'يرجى تحديد اللون لكل مادة'),
                qty: z.number().int().min(1, 'الكمية يجب أن تكون 1 أو أكثر').max(100),
              }),
            )
            .min(1, 'السلة فارغة، أضف مادة واحدة على الأقل'),
          note: z.string().trim().max(500).optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات الطلب غير صالحة' });
        return;
      }

      const userId = req.auth!.userId!;

      const created = await db.withTransaction(async (tx) => {
        const userRes = await tx.query<{ is_active: boolean }>(
          'SELECT is_active FROM users WHERE user_id = $1',
          [userId],
        );
        if (!userRes.rows[0]?.is_active) {
          throw Object.assign(new Error('البطاقة موقوفة ولا يمكن إرسال طلبات'), { status: 403 });
        }

        const productIds = Array.from(new Set(parsed.data.items.map((i) => i.productId)));
        const prodRes = await tx.query<{
          id: string;
          title: string;
          purchase_price: number;
          sell_price: number;
          colors: string[];
          is_active: boolean;
          is_deleted: boolean;
        }>(
          'SELECT id, title, purchase_price, sell_price, colors, is_active, COALESCE(is_deleted, FALSE) AS is_deleted FROM products WHERE id = ANY($1::text[])',
          [productIds],
        );

        const prodMap = new Map(prodRes.rows.map((p) => [p.id, p]));
        let finalTotal = 0;

        const preparedItems: Array<{
          productId: string;
          title: string;
          color: string;
          qty: number;
          purchasePrice: number;
          unitPrice: number;
        }> = [];

        for (const reqItem of parsed.data.items) {
          const prod = prodMap.get(reqItem.productId);
          if (!prod || !prod.is_active || prod.is_deleted) {
            throw Object.assign(new Error('إحدى المواد المختارة غير متوفرة حالياً'), { status: 400 });
          }
          const availableColors = Array.isArray(prod.colors) ? prod.colors : [];
          if (availableColors.length > 0 && !availableColors.includes(reqItem.color)) {
            throw Object.assign(new Error(`اللون (${reqItem.color}) غير متوفر للمادة ${prod.title}`), { status: 400 });
          }

          // Zero automatic taxes: strictly sell_price * qty
          const lineTotal = Number(prod.sell_price) * reqItem.qty;
          finalTotal += lineTotal;
          preparedItems.push({
            productId: prod.id,
            title: prod.title,
            color: reqItem.color,
            qty: reqItem.qty,
            purchasePrice: Number(prod.purchase_price),
            unitPrice: Number(prod.sell_price),
          });
        }

        const orderId = `ORD-${Date.now().toString().slice(-6)}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
        await tx.query(
          `INSERT INTO orders (id, user_id, status, review_datetime, final_total, note)
           VALUES ($1, $2, 'جديد', NULL, $3, $4)`,
          [orderId, userId, finalTotal, parsed.data.note || null],
        );

        for (const item of preparedItems) {
          await tx.query(
            `INSERT INTO order_items (order_id, product_id, title, color, qty, purchase_price, unit_price)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [orderId, item.productId, item.title, item.color, item.qty, item.purchasePrice, item.unitPrice],
          );
        }

        return { id: orderId, status: 'جديد', final_total: finalTotal, items: preparedItems };
      });

      res.status(201).json({ order: created });
    } catch (err) {
      next(err);
    }
  });

  router.get('/missing-requests', async (req, res, next) => {
    try {
      const userId = req.auth!.userId!;
      const rows = await db.query(
        `SELECT m.id, m.item_name, m.qty, m.specs, m.status, m.provided_product_id, m.provided_price, m.created_at,
                p.title AS provided_product_title, p.image_url AS provided_product_image
         FROM missing_item_requests m
         LEFT JOIN products p ON p.id = m.provided_product_id
         WHERE m.user_id = $1
         ORDER BY m.created_at DESC`,
        [userId],
      );
      res.json({ requests: rows.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/missing-requests', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          itemName: z.string().trim().min(2, 'يرجى كتابة اسم المادة المطلوبة').max(255),
          qty: z.number().int().min(1).max(100).default(1),
          specs: z.string().trim().min(2, 'يرجى كتابة المواصفات واللون المطلوب').max(1000),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات الطلب غير صالحة' });
        return;
      }

      const id = `REQ-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const userId = req.auth!.userId!;
      const inserted = await db.query(
        `INSERT INTO missing_item_requests (id, user_id, item_name, qty, specs, status)
         VALUES ($1, $2, $3, $4, $5, 'بانتظار مسؤول المشتريات')
         RETURNING *`,
        [id, userId, parsed.data.itemName, parsed.data.qty, parsed.data.specs],
      );

      res.status(201).json({ request: inserted.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.get('/wallet', async (req, res, next) => {
    try {
      const userId = req.auth!.userId!;
      const [debtRes, paidRes, paymentsRes] = await Promise.all([
        db.query<{ total_debt: number }>(
          `SELECT COALESCE(SUM(final_total), 0)::bigint AS total_debt
           FROM orders WHERE user_id = $1 AND status = 'تم التجهيز'`,
          [userId],
        ),
        db.query<{ total_paid: number }>(
          `SELECT COALESCE(SUM(amount), 0)::bigint AS total_paid
           FROM payments WHERE user_id = $1`,
          [userId],
        ),
        db.query<{
          id: string;
          amount: number;
          payment_date: string;
          method: string;
          receipt_image_url: string;
          note: string | null;
          created_at: string;
        }>(
          `SELECT id, amount, payment_date, method, receipt_image_url, note, created_at
           FROM payments WHERE user_id = $1 ORDER BY payment_date DESC, created_at DESC`,
          [userId],
        ),
      ]);

      const totalDebt = Number(debtRes.rows[0]?.total_debt ?? 0);
      const totalPaid = Number(paidRes.rows[0]?.total_paid ?? 0);

      res.json({
        totalDebt,
        totalPaid,
        remainingBalance: totalDebt - totalPaid,
        payments: paymentsRes.rows,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/notifications', async (req, res, next) => {
    try {
      const userId = req.auth!.userId!;
      const rows = await db.query(
        `SELECT id, title, message, sent_via_whatsapp, is_read, created_at
         FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [userId],
      );
      res.json({ notifications: rows.rows });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/notifications/read-all', async (req, res, next) => {
    try {
      const userId = req.auth!.userId!;
      await db.query('UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE', [userId]);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
