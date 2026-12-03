import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../db/client.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createUploaders } from '../middleware/upload.js';
import { computeWalletKpis, formatIqd } from '../services/walletMath.js';
import {
  buildInstallmentPlanSummary,
  getUserInstallmentSummary,
  toYmdDate,
  type InstallmentPlanDbRow,
} from '../services/installmentMath.js';
import { createNotification } from '../services/whatsapp.js';
import { queryAuditLogs, recordAuditLog } from '../services/auditLog.js';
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
               AND COALESCE(o.procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز'
           ), 0)::bigint AS total_purchase_spent,
           COALESCE((
             SELECT SUM(o.final_total)::bigint
             FROM orders o
             WHERE o.status = 'تم التجهيز'
               AND COALESCE(o.procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز'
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

  async function getUserDebtSnapshot(tx: import('../db/client.js').DbClient, userId: string) {
    const userRes = await tx.query<{ user_id: string; full_name: string | null; phone: string | null }>(
      'SELECT user_id, full_name, phone FROM users WHERE user_id = $1 FOR UPDATE',
      [userId],
    );
    const user = userRes.rows[0];
    if (!user) {
      throw Object.assign(new Error('المستفيد المحدد غير موجود'), { status: 404 });
    }

    const [debtRes, paidRes, planRes] = await Promise.all([
      tx.query<{ total_debt: number }>(
        `SELECT COALESCE(SUM(final_total), 0)::bigint AS total_debt
         FROM orders
         WHERE user_id = $1
           AND status = 'تم التجهيز'
           AND COALESCE(procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز'`,
        [user.user_id],
      ),
      tx.query<{ total_paid: number }>(
        `SELECT COALESCE(SUM(amount), 0)::bigint AS total_paid
         FROM payments WHERE user_id = $1`,
        [user.user_id],
      ),
      tx.query<InstallmentPlanDbRow>('SELECT * FROM installment_plans WHERE user_id = $1 FOR UPDATE', [user.user_id]),
    ]);

    const totalDebt = Number(debtRes.rows[0]?.total_debt ?? 0);
    const totalPaid = Number(paidRes.rows[0]?.total_paid ?? 0);
    const currentPlan = planRes.rows[0] ?? null;
    const currentSeq = currentPlan ? Number(currentPlan.plan_seq) : 1;

    return {
      user,
      totalDebt,
      totalPaid,
      remainingDebt: totalDebt - totalPaid,
      currentPlan,
      currentSeq,
    };
  }

  router.get('/dashboard', async (_req, res, next) => {
    try {
      const [kpis, fundingRes, ledgerRes, plansRes, seqPaymentsRes, paymentsRes, notificationsRes, auditLogs] =
        await Promise.all([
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
            latest_order_date: string | null;
          }>(
            `SELECT u.user_id,
                    u.card_number,
                    u.full_name,
                    u.phone,
                    u.is_active,
                    COALESCE((SELECT SUM(o.final_total) FROM orders o WHERE o.user_id = u.user_id AND o.status = 'تم التجهيز' AND COALESCE(o.procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز'), 0)::bigint AS total_debt,
                    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.user_id = u.user_id), 0)::bigint AS total_paid,
                    (SELECT COUNT(*)::int FROM orders o WHERE o.user_id = u.user_id AND o.status = 'تم التجهيز' AND COALESCE(o.procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز') AS approved_orders_count,
                    (SELECT COUNT(*)::int FROM payments p WHERE p.user_id = u.user_id) AS payments_count,
                    (SELECT MAX(o.created_at)::text FROM orders o WHERE o.user_id = u.user_id AND o.status = 'تم التجهيز' AND COALESCE(o.procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز') AS latest_order_date
             FROM users u
             ORDER BY (
               COALESCE((SELECT SUM(o.final_total) FROM orders o WHERE o.user_id = u.user_id AND o.status = 'تم التجهيز' AND COALESCE(o.procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز'), 0) -
               COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.user_id = u.user_id), 0)
             ) DESC, u.user_id ASC`,
          ),
          db.query<InstallmentPlanDbRow>('SELECT * FROM installment_plans'),
          db.query<{ user_id: string; plan_seq: number | null; total_seq_paid: number }>(
            `SELECT user_id, plan_seq, COALESCE(SUM(amount), 0)::bigint AS total_seq_paid
             FROM payments
             GROUP BY user_id, plan_seq`,
          ),
          db.query(
            `SELECT p.id, p.user_id, u.full_name AS customer_name, u.card_number, u.phone,
                    p.amount, p.payment_date, p.method, p.receipt_image_url, p.note, p.plan_seq, p.created_at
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
          queryAuditLogs(db, { role: 'ACCOUNTANT' }),
        ]);

      const planByUser = new Map<string, InstallmentPlanDbRow>(plansRes.rows.map((r) => [r.user_id, r]));
      const seqPaidMap = new Map<string, number>();
      for (const row of seqPaymentsRes.rows) {
        const key = `${row.user_id}::${row.plan_seq ?? 1}`;
        seqPaidMap.set(key, (seqPaidMap.get(key) ?? 0) + Number(row.total_seq_paid ?? 0));
      }

      const usersLedger = ledgerRes.rows.map((u) => {
        const totalDebt = Number(u.total_debt);
        const totalPaid = Number(u.total_paid);
        const plan = planByUser.get(u.user_id) ?? null;
        const planSeq = plan ? Number(plan.plan_seq) : 1;
        const paidInCurrentPlan = plan ? seqPaidMap.get(`${u.user_id}::${planSeq}`) ?? 0 : undefined;

        const installmentPlan = buildInstallmentPlanSummary({
          totalDebt,
          totalPaid,
          plan,
          paidInCurrentPlan,
          latestApprovedOrderDate: u.latest_order_date,
        });

        return {
          ...u,
          total_debt: totalDebt,
          total_paid: totalPaid,
          remaining_balance: totalDebt - totalPaid,
          installmentPlan,
        };
      });

      res.json({
        kpis,
        fundingHistory: fundingRes.rows,
        usersLedger,
        recentPayments: paymentsRes.rows,
        recentNotifications: notificationsRes.rows,
        auditLogs,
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
        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'CAPITAL_FUNDED',
          actionLabel: 'تغذية رأس مال المحفظة الكلية',
          entityType: 'FUNDING',
          entityId: id,
          amount: parsed.data.amount,
          details: `تغذية المحفظة بمبلغ ${formatIqd(parsed.data.amount)} بتاريخ ${parsed.data.fundingDate}${parsed.data.note ? ` — ${parsed.data.note}` : ''}`,
        });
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
        const snap = await getUserDebtSnapshot(tx, parsed.data.userId);
        const { user, remainingDebt, currentSeq } = snap;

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
          `INSERT INTO payments (id, user_id, amount, payment_date, method, receipt_image_url, note, plan_seq)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING *`,
          [
            paymentId,
            user.user_id,
            parsed.data.amount,
            parsed.data.paymentDate,
            parsed.data.method,
            receiptUrl,
            parsed.data.note || null,
            currentSeq,
          ],
        );

        const newRemaining = remainingDebt - parsed.data.amount;
        const summary = await getUserInstallmentSummary(tx, user.user_id);
        const ntf = await createNotification(tx, {
          userId: user.user_id,
          phone: user.phone,
          title: `إيصال تسديد قسط (${paymentId})`,
          message: `عزيزي ${user.full_name || user.user_id}، تم استلام دفعة قسط بقيمة ${formatIqd(parsed.data.amount)} (${parsed.data.method}) بتاريخ ${parsed.data.paymentDate}. المتبقي بذمتك: ${formatIqd(newRemaining)}.`,
          sendWhatsApp: true,
        });

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'PAYMENT_RECORDED',
          actionLabel: 'تسجيل دفعة قسط جديدة',
          entityType: 'PAYMENT',
          entityId: paymentId,
          targetUserId: user.user_id,
          amount: parsed.data.amount,
          details: `تسديد قسط ${formatIqd(parsed.data.amount)} (${parsed.data.method}) للمشتري ${user.full_name || user.user_id} بتاريخ ${parsed.data.paymentDate}`,
        });

        return {
          payment: payInsert.rows[0],
          waMeUrl: ntf.waMeUrl,
          remainingBalance: newRemaining,
          installmentPlan: summary.installmentPlan,
        };
      });

      res.status(201).json(result);
    } catch (err) {
      cleanupUploadedFile();
      next(err);
    }
  });

  router.patch('/payments/:id', uploaders.receiptImage.single('receipt'), async (req, res, next) => {
    const uploadedFile = req.file;
    const cleanupUploadedFile = () => {
      if (uploadedFile && fs.existsSync(uploadedFile.path)) {
        fs.unlinkSync(uploadedFile.path);
      }
    };

    try {
      const parsed = z
        .object({
          amount: z.coerce.number().int().positive('مبلغ القسط يجب أن يكون أكبر من صفر'),
          paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ التسديد غير صالح'),
          method: z.enum(ALLOWED_PAYMENT_METHODS, {
            errorMap: () => ({ message: 'طريقة التسديد يجب أن تكون دفع مباشر (نقداً) أو الدفع بواسطة كي كارد (Qi Card)' }),
          }),
          note: z.string().trim().max(500).optional().nullable(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        cleanupUploadedFile();
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات تعديل الدفعة غير صالحة' });
        return;
      }

      const result = await db.withTransaction(async (tx) => {
        const payRes = await tx.query<{
          id: string;
          user_id: string;
          amount: number;
          receipt_image_url: string;
          plan_seq: number | null;
        }>('SELECT id, user_id, amount, receipt_image_url, plan_seq FROM payments WHERE id = $1 FOR UPDATE', [
          req.params.id,
        ]);
        const existingPay = payRes.rows[0];
        if (!existingPay) {
          throw Object.assign(new Error('القيد أو الدفعة غير موجودة'), { status: 404 });
        }

        const snap = await getUserDebtSnapshot(tx, existingPay.user_id);
        const oldAmount = Number(existingPay.amount);
        const remainingWithoutThis = snap.totalDebt - (snap.totalPaid - oldAmount);

        if (parsed.data.amount > remainingWithoutThis) {
          throw Object.assign(
            new Error(`المبلغ المعدّل يتجاوز إجمالي المتبقي المسموح به (${formatIqd(remainingWithoutThis)})`),
            { status: 400 },
          );
        }

        const newReceiptUrl = uploadedFile ? `/uploads/receipts/${uploadedFile.filename}` : existingPay.receipt_image_url;
        const delta = parsed.data.amount - oldAmount;

        if (snap.currentPlan && delta !== 0 && Number(existingPay.plan_seq ?? 1) < snap.currentSeq) {
          await tx.query(
            `UPDATE installment_plans
             SET paid_at_schedule_start = GREATEST(0, paid_at_schedule_start + $1),
                 scheduled_total = GREATEST(0, scheduled_total - $1),
                 updated_at = CURRENT_TIMESTAMP
             WHERE user_id = $2`,
            [delta, existingPay.user_id],
          );
        }

        const updatedPay = await tx.query(
          `UPDATE payments
           SET amount = $1, payment_date = $2, method = $3, receipt_image_url = $4, note = $5
           WHERE id = $6
           RETURNING *`,
          [
            parsed.data.amount,
            parsed.data.paymentDate,
            parsed.data.method,
            newReceiptUrl,
            parsed.data.note?.trim() || null,
            existingPay.id,
          ],
        );

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'PAYMENT_UPDATED',
          actionLabel: 'تعديل دفعة قسط مسجلة',
          entityType: 'PAYMENT',
          entityId: existingPay.id,
          targetUserId: existingPay.user_id,
          amount: parsed.data.amount,
          details: `تعديل الدفعة ${existingPay.id} من ${formatIqd(oldAmount)} إلى ${formatIqd(parsed.data.amount)} (${parsed.data.method})`,
        });

        const summary = await getUserInstallmentSummary(tx, existingPay.user_id);
        return {
          payment: updatedPay.rows[0],
          remainingBalance: summary.remainingBalance,
          installmentPlan: summary.installmentPlan,
        };
      });

      res.json(result);
    } catch (err) {
      cleanupUploadedFile();
      next(err);
    }
  });

  router.get('/installment-plans/:userId', async (req, res, next) => {
    try {
      const summary = await getUserInstallmentSummary(db, req.params.userId);
      res.json(summary);
    } catch (err) {
      next(err);
    }
  });

  router.put('/installment-plans/:userId', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          editMode: z.enum(['months', 'percent', 'amount']).default('months'),
          monthsCount: z.coerce.number().int().min(1, 'عدد الأشهر يجب أن يكون بين 1 و 120').max(120).optional(),
          monthlyPercent: z.coerce.number().positive('نسبة القسط يجب أن تكون أكبر من صفر').max(100, 'النسبة لا تتجاوز 100%').optional(),
          customMonthlyAmount: z.coerce.number().int().positive('مبلغ القسط الشهري يجب أن يكون أكبر من صفر').optional(),
          firstDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ أول قسط غير صالح'),
          rebaselineRemaining: z.boolean().optional().default(true),
          note: z.string().trim().max(500).optional().nullable(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات تعديل خطة الأقساط غير صالحة' });
        return;
      }

      const result = await db.withTransaction(async (tx) => {
        const snap = await getUserDebtSnapshot(tx, req.params.userId);
        const { user, totalDebt, totalPaid, currentPlan, currentSeq } = snap;
        const remainingBalance = Math.max(0, totalDebt - totalPaid);
        const todayYmd = new Date().toISOString().slice(0, 10);

        const maxPaySeqRes = await tx.query<{ max_seq: number }>(
          'SELECT COALESCE(MAX(plan_seq), 0)::bigint AS max_seq FROM payments WHERE user_id = $1',
          [user.user_id],
        );
        const maxSeq = Math.max(currentPlan ? currentSeq : 0, Number(maxPaySeqRes.rows[0]?.max_seq ?? 0));

        const useRebaseline = parsed.data.rebaselineRemaining || !currentPlan;
        const nextSeq = useRebaseline ? maxSeq + 1 : currentSeq;
        const targetTotal = useRebaseline ? remainingBalance : Number(currentPlan!.scheduled_total);
        const paidAtStart = useRebaseline ? totalPaid : Number(currentPlan!.paid_at_schedule_start);
        const startDate = useRebaseline ? todayYmd : toYmdDate(currentPlan!.start_date, todayYmd);

        let monthsCount = 10;
        let monthlyPercent = 10;
        let customMonthlyAmount: number | null = null;

        if (parsed.data.editMode === 'months') {
          monthsCount = parsed.data.monthsCount ?? 10;
          monthlyPercent = Number((100 / monthsCount).toFixed(2));
          customMonthlyAmount = null;
        } else if (parsed.data.editMode === 'percent') {
          monthlyPercent = parsed.data.monthlyPercent ?? 10;
          customMonthlyAmount = targetTotal > 0 ? Math.max(1, Math.round((targetTotal * monthlyPercent) / 100)) : null;
          monthsCount =
            customMonthlyAmount && targetTotal > 0
              ? Math.ceil(targetTotal / customMonthlyAmount)
              : Math.max(1, Math.round(100 / monthlyPercent));
        } else {
          const amt = parsed.data.customMonthlyAmount ?? Math.max(1, Math.round(targetTotal / 10));
          customMonthlyAmount = amt;
          monthsCount = targetTotal > 0 ? Math.ceil(targetTotal / amt) : 1;
          monthlyPercent = targetTotal > 0 ? Number(Math.min(100, (amt / targetTotal) * 100).toFixed(2)) : 100;
        }

        const actor = req.auth?.username || 'accountant';
        await tx.query(
          `INSERT INTO installment_plans (
             user_id, plan_seq, months_count, monthly_percent, custom_monthly_amount,
             scheduled_total, paid_at_schedule_start, start_date, first_due_date, note, updated_by, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CURRENT_TIMESTAMP)
           ON CONFLICT (user_id) DO UPDATE SET
             plan_seq = EXCLUDED.plan_seq,
             months_count = EXCLUDED.months_count,
             monthly_percent = EXCLUDED.monthly_percent,
             custom_monthly_amount = EXCLUDED.custom_monthly_amount,
             scheduled_total = EXCLUDED.scheduled_total,
             paid_at_schedule_start = EXCLUDED.paid_at_schedule_start,
             start_date = EXCLUDED.start_date,
             first_due_date = EXCLUDED.first_due_date,
             note = EXCLUDED.note,
             updated_by = EXCLUDED.updated_by,
             updated_at = CURRENT_TIMESTAMP`,
          [
            user.user_id,
            nextSeq,
            monthsCount,
            monthlyPercent,
            customMonthlyAmount,
            targetTotal,
            paidAtStart,
            startDate,
            parsed.data.firstDueDate,
            parsed.data.note?.trim() || null,
            actor,
          ],
        );

        const summary = await getUserInstallmentSummary(tx, user.user_id);

        if (summary.remainingBalance > 0) {
          await createNotification(tx, {
            userId: user.user_id,
            phone: user.phone,
            title: 'تحديث خطة وجدولة الأقساط الشهرية',
            message: `عزيزي ${user.full_name || user.user_id}، تم تحديث خطة أقساطك لتصبح ${formatIqd(summary.installmentPlan.monthlyAmount)} شهرياً (${summary.installmentPlan.monthlyPercent}%) لمدة ${summary.installmentPlan.monthsCount} أشهر اعتباراً من ${summary.installmentPlan.firstDueDate}.`,
            sendWhatsApp: true,
          });
        }

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'INSTALLMENT_PLAN_UPDATED',
          actionLabel: 'تعديل خطة الأقساط للمشتري',
          entityType: 'installment_plan',
          entityId: user.user_id,
          targetUserId: user.user_id,
          amount: summary.installmentPlan.monthlyAmount,
          details: `القسط الشهري ${formatIqd(summary.installmentPlan.monthlyAmount)} (${summary.installmentPlan.monthlyPercent}%) لمدة ${summary.installmentPlan.monthsCount} أشهر`,
        });

        return summary;
      });

      res.json(result);
    } catch (err) {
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

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'WHATSAPP_SENT',
          actionLabel: parsed.data.target === 'ALL' ? 'إرسال تنبيه جماعي عبر واتساب' : 'إرسال تنبيه لمشتري عبر واتساب',
          entityType: 'notification',
          entityId: null,
          targetUserId: parsed.data.target === 'SINGLE' ? parsed.data.userId ?? null : null,
          details: `${parsed.data.title} (المستلمون: ${dispatches.length})`,
        });

        return { sentCount: dispatches.length, dispatches };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/audit-logs', async (req, res, next) => {
    try {
      const logs = await queryAuditLogs(db, {
        role: 'ACCOUNTANT',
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
