import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/client.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createNotification } from '../services/whatsapp.js';
import { formatIqd } from '../services/walletMath.js';
import { rescheduleInstallmentsOnOrderApprove } from '../services/installmentMath.js';
import { queryAuditLogs, recordAuditLog } from '../services/auditLog.js';

export function createSupplierRouter(db: DbAdapter): Router {
  const router = Router();
  router.use(requireAuth, requireRole('SUPPLIER'));

  router.get('/catalog-options', async (_req, res, next) => {
    try {
      const prodRes = await db.query<{
        id: string;
        title: string;
        purchase_price: number;
        sell_price: number;
        colors: string[];
      }>(
        `SELECT id, title, purchase_price, sell_price, colors
         FROM products
         WHERE is_active = TRUE AND COALESCE(is_deleted, FALSE) = FALSE
         ORDER BY title ASC`,
      );
      res.json({ products: prodRes.rows });
    } catch (err) {
      next(err);
    }
  });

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
        approved_by: string | null;
        approved_at: string | null;
        procurement_status: string | null;
        procurement_note: string | null;
        procurement_updated_by: string | null;
        procurement_updated_at: string | null;
        created_at: string;
      }>(
        `SELECT o.id, o.user_id, u.full_name AS customer_name, u.phone AS customer_phone, u.card_number,
                o.status, o.review_datetime, o.final_total, o.note,
                o.approved_by, o.approved_at, o.procurement_status, o.procurement_note,
                o.procurement_updated_by, o.procurement_updated_at, o.created_at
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
        const rowRes = await tx.query<{ id: string; user_id: string; status: string; final_total: number }>(
          'SELECT id, user_id, status, final_total FROM orders WHERE id = $1 FOR UPDATE',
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
        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'ORDER_TOTAL_UPDATED',
          actionLabel: 'تعديل المبلغ الكلي لطلب الشراء',
          entityType: 'ORDER',
          entityId: orderId,
          targetUserId: order.user_id,
          amount: parsed.data.finalTotal,
          details: `تعديل إجمالي السلة ${orderId} من ${formatIqd(Number(order.final_total))} إلى ${formatIqd(parsed.data.finalTotal)}`,
        });
        return upd.rows[0];
      });

      res.json({ order: updated });
    } catch (err) {
      next(err);
    }
  });

  router.put('/orders/:id/items', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          items: z
            .array(
              z.object({
                productId: z.string().trim().optional().nullable(),
                title: z.string().trim().min(1, 'اسم المادة إجباري').max(255).optional(),
                color: z.string().trim().min(1, 'اللون/المواصفات إجباري').max(60),
                qty: z.coerce.number().int().min(1, 'الكمية لا تقل عن 1').max(500),
                unitPrice: z.coerce.number().int().min(0, 'سعر الوحدة غير صالح').optional(),
                purchasePrice: z.coerce.number().int().min(0).optional(),
              }),
            )
            .min(1, 'يجب أن تحتوي السلة على مادة واحدة على الأقل'),
          note: z.string().trim().max(500).optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات تعديل السلة غير صالحة' });
        return;
      }

      const orderId = req.params.id;
      const result = await db.withTransaction(async (tx) => {
        const orderRes = await tx.query<{
          id: string;
          user_id: string;
          status: string;
          final_total: number;
        }>('SELECT id, user_id, status, final_total FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
        const order = orderRes.rows[0];
        if (!order) {
          throw Object.assign(new Error('الطلب غير موجود'), { status: 404 });
        }
        if (order.status === 'تم التجهيز') {
          throw Object.assign(new Error('لا يمكن تعديل سلة بعد اعتمادها نهائياً'), { status: 409 });
        }

        const oldItemsRes = await tx.query<{ id: number; title: string; qty: number }>(
          'SELECT id, title, qty FROM order_items WHERE order_id = $1',
          [orderId],
        );

        const productIds = Array.from(
          new Set(parsed.data.items.map((i) => i.productId).filter((v): v is string => Boolean(v))),
        );
        const prodMap = new Map<
          string,
          { id: string; title: string; purchase_price: number; sell_price: number }
        >();
        if (productIds.length > 0) {
          const prodRes = await tx.query<{
            id: string;
            title: string;
            purchase_price: number;
            sell_price: number;
          }>('SELECT id, title, purchase_price, sell_price FROM products WHERE id = ANY($1::text[])', [productIds]);
          for (const p of prodRes.rows) {
            prodMap.set(p.id, p);
          }
        }

        let newFinalTotal = 0;
        const nextItems: Array<{
          productId: string | null;
          title: string;
          color: string;
          qty: number;
          purchasePrice: number;
          unitPrice: number;
        }> = [];

        for (const item of parsed.data.items) {
          const catalogProd = item.productId ? prodMap.get(item.productId) : undefined;
          const resolvedTitle = (item.title || catalogProd?.title || '').trim();
          if (!resolvedTitle) {
            throw Object.assign(new Error('يرجى تحديد اسم المادة أو اختيارها من الكتالوج'), { status: 400 });
          }
          const resolvedPurchase =
            item.purchasePrice !== undefined
              ? item.purchasePrice
              : catalogProd
                ? Number(catalogProd.purchase_price)
                : 0;
          const resolvedUnitPrice =
            item.unitPrice !== undefined
              ? item.unitPrice
              : catalogProd
                ? Number(catalogProd.sell_price)
                : 0;

          if (resolvedUnitPrice <= 0) {
            throw Object.assign(new Error(`سعر بيع المادة (${resolvedTitle}) يجب أن يكون أكبر من صفر`), { status: 400 });
          }

          newFinalTotal += resolvedUnitPrice * item.qty;
          nextItems.push({
            productId: catalogProd ? catalogProd.id : null,
            title: resolvedTitle,
            color: item.color,
            qty: item.qty,
            purchasePrice: resolvedPurchase,
            unitPrice: resolvedUnitPrice,
          });
        }

        await tx.query('DELETE FROM order_items WHERE order_id = $1', [orderId]);
        const insertedItems = [];
        for (const item of nextItems) {
          const ins = await tx.query(
            `INSERT INTO order_items (order_id, product_id, title, color, qty, purchase_price, unit_price)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING id, order_id, product_id, title, color, qty, purchase_price, unit_price`,
            [orderId, item.productId, item.title, item.color, item.qty, item.purchasePrice, item.unitPrice],
          );
          insertedItems.push(ins.rows[0]);
        }

        const upd = await tx.query(
          `UPDATE orders SET final_total = $1 WHERE id = $2
           RETURNING id, user_id, status, review_datetime, final_total`,
          [newFinalTotal, orderId],
        );

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'ORDER_ITEMS_UPDATED',
          actionLabel: 'تعديل محتويات سلة المشتريات',
          entityType: 'ORDER',
          entityId: orderId,
          targetUserId: order.user_id,
          amount: newFinalTotal,
          details: `تعديل السلة ${orderId}: من ${oldItemsRes.rows.length} بنود (${formatIqd(Number(order.final_total))}) إلى ${nextItems.length} بنود (${formatIqd(newFinalTotal)})${parsed.data.note ? ` — ${parsed.data.note}` : ''}`,
        });

        await createNotification(tx, {
          userId: order.user_id,
          title: `تحديث محتويات الطلب ${orderId}`,
          message: `قام المجهز بتحديث مواد/كميات سلة الطلب ${orderId} ليصبح الإجمالي الجديد ${formatIqd(newFinalTotal)}.`,
          sendWhatsApp: true,
        });

        return { order: upd.rows[0], items: insertedItems };
      });

      res.json(result);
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

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'ORDER_REVIEW_SCHEDULED',
          actionLabel: 'تحويل طلب لقيد الإجراء وتحديد موعد المراجعة',
          entityType: 'ORDER',
          entityId: order.id,
          targetUserId: order.user_id,
          amount: Number(order.final_total),
          details: `تحديد موعد مراجعة الطلب ${order.id}: ${formattedDt}`,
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

        const approver = req.auth?.username || 'supplier';
        const upd = await tx.query(
          `UPDATE orders
           SET status = 'تم التجهيز',
               procurement_status = 'بانتظار التوفير',
               approved_by = $1,
               approved_at = CURRENT_TIMESTAMP
           WHERE id = $2
           RETURNING id, user_id, status, review_datetime, final_total, approved_by, approved_at, procurement_status`,
          [approver, orderId],
        );

        const installmentPlan = await rescheduleInstallmentsOnOrderApprove(tx, order.user_id);

        await createNotification(tx, {
          userId: order.user_id,
          title: `تم اعتماد الطلب ${order.id}`,
          message: `مبارك! تم اعتماد طلبك رقم ${order.id} بقيمة ${formatIqd(Number(order.final_total))} وتحويله لمسؤول المشتريات للتوفير والتسليم.`,
          sendWhatsApp: true,
        });

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'ORDER_FINAL_APPROVED',
          actionLabel: 'اعتماد نهائي لطلب الشراء وتحويله للمشتريات',
          entityType: 'ORDER',
          entityId: order.id,
          targetUserId: order.user_id,
          amount: Number(order.final_total),
          details: `اعتماد السلة ${order.id} بقيمة ${formatIqd(Number(order.final_total))} وإرسالها لقائمة السلات المطلوب توفيرها`,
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
          `SELECT COALESCE(oi.product_id, oi.title) AS product_id,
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
             AND COALESCE(o.procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز'
           GROUP BY COALESCE(oi.product_id, oi.title), oi.title, oi.color, oi.purchase_price, oi.unit_price
           ORDER BY total_sell DESC, oi.title ASC`,
        ),
        db.query<{
          total_approved_revenue: number;
        }>(
          `SELECT COALESCE(SUM(final_total), 0)::bigint AS total_approved_revenue
           FROM orders
           WHERE status = 'تم التجهيز'
             AND COALESCE(procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز'`,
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

  router.get('/audit-logs', async (req, res, next) => {
    try {
      const logs = await queryAuditLogs(db, {
        role: 'SUPPLIER',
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

  return router;
}
