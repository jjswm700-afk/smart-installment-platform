import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/client.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createUploaders } from '../middleware/upload.js';
import { computeWalletKpis, formatIqd } from '../services/walletMath.js';
import { createNotification } from '../services/whatsapp.js';
import { env } from '../config/env.js';

const ALLOWED_PAYMENT_METHODS = ['دفع مباشر (نقداً)', 'الدفع بواسطة كي كارد (Qi Card)'] as const;

export function createAccountantRouter(db: DbAdapter, uploadDir = env.uploadDir): Router {
  const router = Router();
  const uploaders = createUploaders(uploadDir);

  router.use(requireAuth, requireRole('ACCOUNTANT'));

  async function getWalletSnapshot() {
    const [capRes, spentAndSalesRes, collectedRes] = await Promise.all([
      db.query<{ total_capital: number }>('SELECT COALESCE(SUM(amount), 0)::bigint AS total_capital FROM wallet_funding'),
      db.query<{ total_purchase_spent: number; total_approved_sales: number }>(
        `SELECT
           COALESCE((
             SELECT SUM(oi.purchase_price * oi.qty)::bigint
             FROM order_items oi
             JOIN orders o ON o.id = oi.order_id
             WHERE o.status = 'تم التجهيز'
           ), 0)::bigint AS total_purchase_spent,
           COALESCE((
             SELECT SUM(o.final_total)::bigint
             FROM orders o
             WHERE o.status = 'تم التجهيز'
           ), 0)::bigint AS total_approved_sales`,
      ),
      db.query<{ total_collected: number }>('SELECT COALESCE(SUM(amount), 0)::bigint AS total_collected FROM payments'),
    ]);

    return computeWalletKpis({
      totalCapital: Number(capRes.rows[0]?.total_capital ?? 0),
      totalPurchaseSpent: Number(spentAndSalesRes.rows[0]?.total_purchase_spent ?? 0),
      totalApprovedSales: Number(spentAndSalesRes.rows[0]?.total_approved_sales ?? 0),
      totalCollected: Number(collectedRes.rows[0]?.total_collected ?? 0),
    });
  }

  router.get('/dashboard', async (_req, res, next) => {
    try {
      const [kpis, fundingRes, ledgerRes, paymentsRes, notificationsRes] = await Promise.all([
        getWalletSnapshot(),
        db.query(
          'SELECT id, amount, funding_date, note, created_at FROM wallet_funding ORDER BY funding_date DESC, created_at DESC',
        ),
        db.query<{
          user_id: string;
          card_number: string;
          full_name: string | null;
          phone: string | null;
          is_active: boolean;
          total_debt: number;
          total_paid: number;
          approved_orders_count: number;
          payments_count: number;
        }>(
          `SELECT u.user_id,
                  u.card_number,
                  u.full_name,
                  u.phone,
                  u.is_active,
                  COALESCE((SELECT SUM(o.final_total) FROM orders o WHERE o.user_id = u.user_id AND o.status = 'تم التجهيز'), 0)::bigint AS total_debt,
                  COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.user_id = u.user_id), 0)::bigint AS total_paid,
                  (SELECT COUNT(*)::int FROM orders o WHERE o.user_id = u.user_id AND o.status = 'تم التجهيز') AS approved_orders_count,
                  (SELECT COUNT(*)::int FROM payments p WHERE p.user_id = u.user_id) AS payments_count
           FROM users u
           ORDER BY (
             COALESCE((SELECT SUM(o.final_total) FROM orders o WHERE o.user_id = u.user_id AND o.status = 'تم التجهيز'), 0) -
             COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.user_id = u.user_id), 0)
           ) DESC, u.user_id ASC`,
        ),
        db.query(
          `SELECT p.id, p.user_id, u.full_name AS customer_name, u.card_number, u.phone,
                  p.amount, p.payment_date, p.method, p.receipt_image_url, p.note, p.created_at
           FROM payments p
           JOIN users u ON u.user_id = p.user_id
           ORDER BY p.payment_date DESC, p.created_at DESC
           LIMIT 100`,
        ),
        db.query(
          `SELECT n.id, n.user_id, u.full_name AS customer_name, u.phone, n.title, n.message, n.sent_via_whatsapp, n.created_at
           FROM notifications n
           JOIN users u ON u.user_id = n.user_id
           ORDER BY n.created_at DESC
           LIMIT 50`,
        ),
      ]);

      const usersLedger = ledgerRes.rows.map((u) => {
        const totalDebt = Number(u.total_debt);
        const totalPaid = Number(u.total_paid);
        return {
          ...u,
          total_debt: totalDebt,
          total_paid: totalPaid,
          remaining_balance: totalDebt - totalPaid,
        };
      });

      res.json({
        kpis,
        fundingHistory: fundingRes.rows,
        usersLedger,
        recentPayments: paymentsRes.rows,
        recentNotifications: notificationsRes.rows,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/funding', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          amount: z.number().int().positive('مبلغ التغذية يجب أن يكون أكبر من صفر'),
          fundingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ التغذية غير صالح'),
          note: z.string().trim().max(500).optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات تغذية المحفظة غير صالحة' });
        return;
      }

      const id = `FND-${Date.now().toString().slice(-6)}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
      const inserted = await db.withTransaction(async (tx) => {
        const row = await tx.query(
          `INSERT INTO wallet_funding (id, amount, funding_date, note)
           VALUES ($1, $2, $3, $4)
           RETURNING id, amount, funding_date, note, created_at`,
          [id, parsed.data.amount, parsed.data.fundingDate, parsed.data.note || null],
        );
        return row.rows[0];
      });

      const kpis = await getWalletSnapshot();
      res.status(201).json({ funding: inserted, kpis });
    } catch (err) {
      next(err);
    }
  });

  router.post('/payments', uploaders.receiptImage.single('receipt'), async (req, res, next) => {
    const uploadedFile = req.file;
    const cleanupUploadedFile = () => {
      if (uploadedFile && fs.existsSync(uploadedFile.path)) {
        fs.unlinkSync(uploadedFile.path);
      }
    };

    try {
      if (!uploadedFile) {
        res.status(400).json({ error: 'إرفاق صورة وصل التقسيط إجباري 100% ولا يمكن اعتماد الدفعة بدون صورة الوصل' });
        return;
      }

      const parsed = z
        .object({
          userId: z.string().trim().min(1, 'يرجى اختيار المستفيد'),
          amount: z.coerce.number().int().positive('مبلغ القسط يجب أن يكون أكبر من صفر'),
          paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ التسديد غير صالح'),
          method: z.enum(ALLOWED_PAYMENT_METHODS, {
            errorMap: () => ({ message: 'طريقة التسديد يجب أن تكون دفع مباشر (نقداً) أو الدفع بواسطة كي كارد (Qi Card)' }),
          }),
          note: z.string().trim().max(500).optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        cleanupUploadedFile();
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات الدفعة غير صالحة' });
        return;
      }

      const receiptUrl = `/uploads/receipts/${uploadedFile.filename}`;
      const paymentId = `PAY-${Date.now().toString().slice(-6)}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;

      const result = await db.withTransaction(async (tx) => {
        const userRes = await tx.query<{ user_id: string; full_name: string | null; phone: string | null }>(
          'SELECT user_id, full_name, phone FROM users WHERE user_id = $1 FOR UPDATE',
          [parsed.data.userId],
        );
        const user = userRes.rows[0];
        if (!user) {
          throw Object.assign(new Error('المستفيد المحدد غير موجود'), { status: 404 });
        }

        const [debtRes, paidRes] = await Promise.all([
          tx.query<{ total_debt: number }>(
            `SELECT COALESCE(SUM(final_total), 0)::bigint AS total_debt
             FROM orders WHERE user_id = $1 AND status = 'تم التجهيز'`,
            [user.user_id],
          ),
          tx.query<{ total_paid: number }>(
            `SELECT COALESCE(SUM(amount), 0)::bigint AS total_paid
             FROM payments WHERE user_id = $1`,
            [user.user_id],
          ),
        ]);

        const totalDebt = Number(debtRes.rows[0]?.total_debt ?? 0);
        const totalPaid = Number(paidRes.rows[0]?.total_paid ?? 0);
        const remainingDebt = totalDebt - totalPaid;

        if (remainingDebt <= 0) {
          throw Object.assign(new Error('لا توجد ذمة مالية متبقية على هذا المستفيد حالياً'), { status: 400 });
        }

        if (parsed.data.amount > remainingDebt) {
          throw Object.assign(
            new Error(`المبلغ المسدد يتجاوز المتبقي بذمة المستفيد (${formatIqd(remainingDebt)})`),
            { status: 400 },
          );
        }

        const payInsert = await tx.query(
          `INSERT INTO payments (id, user_id, amount, payment_date, method, receipt_image_url, note)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *`,
          [
            paymentId,
            user.user_id,
            parsed.data.amount,
            parsed.data.paymentDate,
            parsed.data.method,
            receiptUrl,
            parsed.data.note || null,
          ],
        );

        const newRemaining = remainingDebt - parsed.data.amount;
        const ntf = await createNotification(tx, {
          userId: user.user_id,
          phone: user.phone,
          title: `إيصال تسديد قسط (${paymentId})`,
          message: `عزيزي ${user.full_name || user.user_id}، تم استلام دفعة قسط بقيمة ${formatIqd(parsed.data.amount)} (${parsed.data.method}) بتاريخ ${parsed.data.paymentDate}. المتبقي بذمتك: ${formatIqd(newRemaining)}.`,
          sendWhatsApp: true,
        });

        return {
          payment: payInsert.rows[0],
          waMeUrl: ntf.waMeUrl,
          remainingBalance: newRemaining,
        };
      });

      res.status(201).json(result);
    } catch (err) {
      cleanupUploadedFile();
      next(err);
    }
  });

  router.post('/whatsapp-notify', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          target: z.enum(['SINGLE', 'ALL']),
          userId: z.string().trim().optional(),
          title: z.string().trim().min(2, 'يرجى كتابة عنوان الإشعار').max(255),
          message: z.string().trim().min(3, 'يرجى كتابة نص الرسالة').max(2000),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات الإشعار غير صالحة' });
        return;
      }

      if (parsed.data.target === 'SINGLE' && !parsed.data.userId) {
        res.status(400).json({ error: 'يرجى اختيار المستفيد للإرسال الفردي' });
        return;
      }

      const result = await db.withTransaction(async (tx) => {
        const users =
          parsed.data.target === 'SINGLE'
            ? (
                await tx.query<{ user_id: string; full_name: string | null; phone: string | null }>(
                  'SELECT user_id, full_name, phone FROM users WHERE user_id = $1',
                  [parsed.data.userId],
                )
              ).rows
            : (
                await tx.query<{ user_id: string; full_name: string | null; phone: string | null }>(
                  'SELECT user_id, full_name, phone FROM users WHERE is_active = TRUE ORDER BY user_id ASC',
                )
              ).rows;

        if (users.length === 0) {
          throw Object.assign(new Error('لم يتم العثور على مستخدمين مستهدفين'), { status: 404 });
        }

        const dispatches: Array<{ userId: string; fullName: string | null; phone: string | null; waMeUrl: string | null }> = [];
        for (const u of users) {
          const sent = await createNotification(tx, {
            userId: u.user_id,
            phone: u.phone,
            title: parsed.data.title,
            message: parsed.data.message,
            sendWhatsApp: true,
          });
          dispatches.push({
            userId: u.user_id,
            fullName: u.full_name,
            phone: u.phone,
            waMeUrl: sent.waMeUrl,
          });
        }

        return { sentCount: dispatches.length, dispatches };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
