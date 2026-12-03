import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/client.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createNotification } from '../services/whatsapp.js';
import { formatIqd } from '../services/walletMath.js';
import { rescheduleInstallmentsOnOrderApprove } from '../services/installmentMath.js';

export function createSupplierRouter(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth, requireRole('SUPPLIER'));

  router.get('/orders', async (req, res, next) => {
    try {
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const params: unknown[] = [];
      let where = '';
      if (statusFilter && ['جديد', 'قيد الإجراء', 'تم التجهيز'].includes(statusFilter)) {
        params.push(statusFilter);
        where = `WHERE o.status = $1`;
      }

      const ordersRes = await db.query<{
        id: string;
        user_id: string;
        customer_name: string | null;
        customer_phone: string | null;
        card_number: string;
        status: 'جديد' | 'قيد الإجراء' | 'تم التجهيز';
        review_datetime: string | null;
        final_total: number;
        note: string | null;
        created_at: string;
      }>(
        `SELECT o.id, o.user_id, u.full_name AS customer_name, u.phone AS customer_phone, u.card_number,
                o.status, o.review_datetime, o.final_total, o.note, o.created_at
         FROM orders o
         JOIN users u ON u.user_id = o.user_id
         ${where}
         ORDER BY CASE o.status WHEN 'جديد' THEN 1 WHEN 'قيد الإجراء' THEN 2 ELSE 3 END, o.created_at DESC`,
        params,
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
        purchase_price: number;
        unit_price: number;
      }>(
        `SELECT id, order_id, product_id, title, color, qty, purchase_price, unit_price
         FROM order_items WHERE order_id = ANY($1::text[]) ORDER BY id ASC`,
        [orderIds],
      );

      const itemsByOrder = new Map<string, typeof itemsRes.rows>();
      for (const item of itemsRes.rows) {
        const arr = itemsByOrder.get(item.order_id) || [];
        arr.push(item);
        itemsByOrder.set(item.order_id, arr);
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

  router.patch('/orders/:id/total', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          finalTotal: z.number().int().positive('المبلغ الكلي يجب أن يكون أكبر من صفر'),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'المبلغ غير صالح' });
        return;
      }

      const orderId = req.params.id;
      const updated = await db.withTransaction(async (tx) => {
        const rowRes = await tx.query<{ id: string; status: string }>(
          'SELECT id, status FROM orders WHERE id = $1 FOR UPDATE',
          [orderId],
        );
        const order = rowRes.rows[0];
        if (!order) {
          throw Object.assign(new Error('الطلب غير موجود'), { status: 404 });
        }
        if (order.status === 'تم التجهيز') {
          throw Object.assign(new Error('لا يمكن تعديل مبلغ طلب تم تجهيزه واعتماده مسبقاً'), { status: 409 });
        }
        const upd = await tx.query(
          'UPDATE orders SET final_total = $1 WHERE id = $2 RETURNING id, status, final_total, review_datetime',
          [parsed.data.finalTotal, orderId],
        );
        return upd.rows[0];
      });

      res.json({ order: updated });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/orders/:id/review', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          reviewDatetime: z.string().trim().min(4, 'يرجى تحديد تاريخ ووقت المراجعة'),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'تاريخ المراجعة غير صالح' });
        return;
      }

      const orderId = req.params.id;
      const result = await db.withTransaction(async (tx) => {
        const rowRes = await tx.query<{ id: string; user_id: string; status: string; final_total: number }>(
          'SELECT id, user_id, status, final_total FROM orders WHERE id = $1 FOR UPDATE',
          [orderId],
        );
        const order = rowRes.rows[0];
        if (!order) {
          throw Object.assign(new Error('الطلب غير موجود'), { status: 404 });
        }
        if (order.status === 'تم التجهيز') {
          throw Object.assign(new Error('هذا الطلب معتمد ومجهز مسبقاً'), { status: 409 });
        }

        const upd = await tx.query(
          `UPDATE orders SET status = 'قيد الإجراء', review_datetime = $1 WHERE id = $2
           RETURNING id, user_id, status, review_datetime, final_total`,
          [parsed.data.reviewDatetime, orderId],
        );

        const formattedDt = parsed.data.reviewDatetime.replace('T', ' الساعة ');
        await createNotification(tx, {
          userId: order.user_id,
          title: `تحديث حالة الطلب ${order.id} — قيد الإجراء`,
          message: `تم تحويل طلبك رقم ${order.id} إلى (قيد الإجراء). موعد المراجعة المحدد: ${formattedDt}.`,
          sendWhatsApp: true,
        });

        return upd.rows[0];
      });

      res.json({ order: result });
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/:id/approve', async (req, res, next) => {
    try {
      const orderId = req.params.id;
      const result = await db.withTransaction(async (tx) => {
        const rowRes = await tx.query<{ id: string; user_id: string; status: string; final_total: number }>(
          'SELECT id, user_id, status, final_total FROM orders WHERE id = $1 FOR UPDATE',
          [orderId],
        );
        const order = rowRes.rows[0];
        if (!order) {
          throw Object.assign(new Error('الطلب غير موجود'), { status: 404 });
        }
        if (order.status === 'تم التجهيز') {
          throw Object.assign(new Error('تم اعتماد وتجهيز هذا الطلب مسبقاً'), { status: 409 });
        }

        const upd = await tx.query(
          `UPDATE orders SET status = 'تم التجهيز' WHERE id = $1
           RETURNING id, user_id, status, review_datetime, final_total`,
          [orderId],
        );

        const installmentPlan = await rescheduleInstallmentsOnOrderApprove(tx, order.user_id);

        await createNotification(tx, {
          userId: order.user_id,
          title: `تم اعتماد وتجهيز الطلب ${order.id}`,
          message: `مبارك! تم اعتماد وتجهيز طلبك رقم ${order.id} بقيمة ${formatIqd(Number(order.final_total))} وترحيله إلى محفظة الأقساط الخاصة بك. تم توزيع الرصيد المتبقي (${formatIqd(installmentPlan.remainingBalance)}) على ${installmentPlan.monthsCount} أشهر بقسط شهري ${formatIqd(installmentPlan.monthlyAmount)} (${installmentPlan.monthlyPercent}%) اعتباراً من ${installmentPlan.firstDueDate}.`,
          sendWhatsApp: true,
        });

        return { order: upd.rows[0], installmentPlan };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/sold-items', async (_req, res, next) => {
    try {
      const [itemsRes, totalsRes] = await Promise.all([
        db.query<{
          product_id: string;
          title: string;
          color: string;
          purchase_price: number;
          unit_price: number;
          total_qty: number;
          total_purchase: number;
          total_sell: number;
          net_profit: number;
        }>(
          `SELECT oi.product_id,
                  oi.title,
                  oi.color,
                  oi.purchase_price,
                  oi.unit_price,
                  SUM(oi.qty)::int AS total_qty,
                  SUM(oi.purchase_price * oi.qty)::bigint AS total_purchase,
                  SUM(oi.unit_price * oi.qty)::bigint AS total_sell,
                  SUM((oi.unit_price - oi.purchase_price) * oi.qty)::bigint AS net_profit
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           WHERE o.status = 'تم التجهيز'
           GROUP BY oi.product_id, oi.title, oi.color, oi.purchase_price, oi.unit_price
           ORDER BY total_sell DESC, oi.title ASC`,
        ),
        db.query<{
          total_approved_revenue: number;
        }>(
          `SELECT COALESCE(SUM(final_total), 0)::bigint AS total_approved_revenue
           FROM orders WHERE status = 'تم التجهيز'`,
        ),
      ]);

      const totalUnitsSold = itemsRes.rows.reduce((acc, r) => acc + Number(r.total_qty), 0);
      const totalPurchaseCost = itemsRes.rows.reduce((acc, r) => acc + Number(r.total_purchase), 0);
      const totalCatalogSell = itemsRes.rows.reduce((acc, r) => acc + Number(r.total_sell), 0);
      const totalApprovedRevenue = Number(totalsRes.rows[0]?.total_approved_revenue ?? 0);

      res.json({
        items: itemsRes.rows,
        summary: {
          totalUnitsSold,
          totalPurchaseCost,
          totalCatalogSell,
          totalOrderAdjustments: totalApprovedRevenue - totalCatalogSell,
          totalApprovedRevenue,
          totalNetProfit: totalApprovedRevenue - totalPurchaseCost,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
