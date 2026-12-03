import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import type { DbAdapter, DbClient } from '../db/client.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createUploaders } from '../middleware/upload.js';
import { queryAuditLogs, recordAuditLog } from '../services/auditLog.js';
import { formatIqd } from '../services/walletMath.js';
import { env } from '../config/env.js';

const STAFF_ROLES = ['SUPPLIER', 'ACCOUNTANT', 'PROCUREMENT', 'SUPER_ADMIN'] as const;
type StaffRole = (typeof STAFF_ROLES)[number];
const STAFF_SELECT_COLUMNS = 'id, username, full_name, role, is_active, created_at';

const staffUsernameSchema = z
  .string()
  .trim()
  .min(3, 'اسم المستخدم يجب أن يكون 3 أحرف على الأقل')
  .max(80, 'اسم المستخدم طويل جداً')
  .regex(/^[a-zA-Z0-9._-]+$/, 'اسم المستخدم يقبل أحرف إنجليزية وأرقام والرموز (. _ -) فقط');

async function isStaffUsernameTaken(db: DbAdapter, username: string, excludeId?: string): Promise<boolean> {
  const existing = excludeId
    ? await db.query<{ id: string }>(
        'SELECT id FROM staff_accounts WHERE LOWER(username) = LOWER($1) AND id <> $2',
        [username, excludeId],
      )
    : await db.query<{ id: string }>('SELECT id FROM staff_accounts WHERE LOWER(username) = LOWER($1)', [
        username,
      ]);
  return existing.rows.length > 0;
}

async function getNextUserId(tx: DbClient): Promise<string> {
  const res = await tx.query<{ user_id: string }>('SELECT user_id FROM users');
  let maxNum = 1000;
  for (const row of res.rows) {
    const match = /^USR-(\d+)$/.exec(row.user_id);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `USR-${maxNum + 1}`;
}

export function createAdminRouter(db: DbAdapter, uploadDir = env.uploadDir): Router {
  const router = Router();
  const uploaders = createUploaders(uploadDir);

  router.use(requireAuth, requireRole('SUPER_ADMIN'));

  router.get('/dashboard', async (_req, res, next) => {
    try {
      const [settingsRes, cardsRes, staffRes, auditLogs] = await Promise.all([
        db.query<{ id: number; card_length: number; default_profit_percent: number; supervisor_whatsapp: string }>(
          'SELECT id, card_length, default_profit_percent, supervisor_whatsapp FROM system_settings WHERE id = 1',
        ),
        db.query<{
          user_id: string;
          card_number: string;
          full_name: string | null;
          phone: string | null;
          is_active: boolean;
          created_at: string;
          total_debt: number;
          total_paid: number;
        }>(
          `SELECT u.user_id, u.card_number, u.full_name, u.phone, u.is_active, u.created_at,
                  COALESCE((SELECT SUM(o.final_total) FROM orders o WHERE o.user_id = u.user_id AND o.status = 'تم التجهيز' AND COALESCE(o.procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز'), 0)::bigint AS total_debt,
                  COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.user_id = u.user_id), 0)::bigint AS total_paid
           FROM users u
           ORDER BY u.created_at DESC, u.user_id DESC`,
        ),
        db.query(
          `SELECT id, username, full_name, role, is_active, created_at
           FROM staff_accounts ORDER BY id ASC`,
        ),
        queryAuditLogs(db, {}),
      ]);

      const settings = settingsRes.rows[0] ?? {
        id: 1,
        card_length: 12,
        default_profit_percent: 10,
        supervisor_whatsapp: '+9647700000000',
      };

      res.json({
        settings: {
          cardLength: Number(settings.card_length),
          defaultProfitPercent: Number(settings.default_profit_percent),
          supervisorWhatsapp: settings.supervisor_whatsapp,
        },
        cards: cardsRes.rows.map((c) => ({
          ...c,
          total_debt: Number(c.total_debt),
          total_paid: Number(c.total_paid),
          remaining_balance: Number(c.total_debt) - Number(c.total_paid),
        })),
        staffAccounts: staffRes.rows,
        auditLogs,
      });
    } catch (err) {
      next(err);
    }
  });

  // Strict: Issue card with cardNumber (mandatory) and optional phone ONLY — NO name field!
  router.post('/cards', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          cardNumber: z.string().trim().min(1, 'رقم البطاقة إجباري'),
          phone: z.string().trim().max(30).optional().nullable(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات البطاقة غير صالحة' });
        return;
      }

      const cardNumber = parsed.data.cardNumber.replace(/\s+/g, '');
      if (!/^\d+$/.test(cardNumber)) {
        res.status(400).json({ error: 'رقم البطاقة يجب أن يحتوي على أرقام إنجليزية فقط' });
        return;
      }

      const created = await db.withTransaction(async (tx) => {
        const settingsRes = await tx.query<{ card_length: number }>(
          'SELECT card_length FROM system_settings WHERE id = 1',
        );
        const cardLength = Number(settingsRes.rows[0]?.card_length ?? 12);

        if (cardNumber.length !== cardLength) {
          throw Object.assign(new Error(`رقم البطاقة يجب أن يتكون من ${cardLength} رقماً حسب إعدادات النظام`), {
            status: 400,
          });
        }

        const existing = await tx.query('SELECT user_id FROM users WHERE card_number = $1', [cardNumber]);
        if (existing.rows.length > 0) {
          throw Object.assign(new Error('رقم البطاقة مسجل مسبقاً في النظام'), { status: 409 });
        }

        const nextUserId = await getNextUserId(tx);
        const phone = parsed.data.phone && parsed.data.phone.trim() ? parsed.data.phone.trim() : null;

        // Explicitly full_name = NULL: customer enters/updates their own name upon login
        const ins = await tx.query(
          `INSERT INTO users (user_id, card_number, full_name, phone, is_active)
           VALUES ($1, $2, NULL, $3, TRUE)
           RETURNING user_id, card_number, full_name, phone, is_active, created_at`,
          [nextUserId, cardNumber, phone],
        );

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'CARD_CREATED',
          actionLabel: 'إنشاء بطاقة مشتري جديدة',
          entityType: 'user',
          entityId: nextUserId,
          targetUserId: nextUserId,
          details: `رقم البطاقة ${cardNumber}${phone ? ` — الهاتف ${phone}` : ''}`,
        });

        return ins.rows[0];
      });

      res.status(201).json({ card: created });
    } catch (err) {
      next(err);
    }
  });

  router.get('/cards/excel-template', async (_req, res, next) => {
    try {
      const settingsRes = await db.query<{ card_length: number }>('SELECT card_length FROM system_settings WHERE id = 1');
      const cardLength = Number(settingsRes.rows[0]?.card_length ?? 12);
      const sampleCard1 = '4100'.padEnd(cardLength, '1');
      const sampleCard2 = '4100'.padEnd(cardLength, '2');

      const rows = [
        ['رقم البطاقة', 'رقم الهاتف اختياري'],
        [sampleCard1, '07701234567'],
        [sampleCard2, ''],
      ];

      const ws = XLSX.utils.aoa_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'البطاقات');
      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="cards-template.xlsx"');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  });

  router.post('/cards/import-excel', uploaders.excelFile.single('file'), async (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'يرجى رفع ملف Excel (.xlsx / .xls / .csv)' });
        return;
      }

      const wb = XLSX.read(req.file.buffer, { type: 'buffer', raw: false });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        res.status(400).json({ error: 'ملف Excel فارغ' });
        return;
      }

      const rawRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[firstSheet], { header: 1, defval: '' });
      if (rawRows.length === 0) {
        res.status(400).json({ error: 'الملف فارغ' });
        return;
      }

      const firstCell = String(rawRows[0]?.[0] ?? '').trim();
      const hasHeader = !/^\d+$/.test(firstCell.replace(/\s+/g, ''));
      const dataRows = hasHeader ? rawRows.slice(1) : rawRows;

      const summary = await db.withTransaction(async (tx) => {
        const settingsRes = await tx.query<{ card_length: number }>(
          'SELECT card_length FROM system_settings WHERE id = 1',
        );
        const cardLength = Number(settingsRes.rows[0]?.card_length ?? 12);

        const existingRes = await tx.query<{ user_id: string; card_number: string }>('SELECT user_id, card_number FROM users');
        const seenCards = new Set(existingRes.rows.map((r) => r.card_number));

        let maxNum = 1000;
        for (const r of existingRes.rows) {
          const m = /^USR-(\d+)$/.exec(r.user_id);
          if (m && parseInt(m[1], 10) > maxNum) maxNum = parseInt(m[1], 10);
        }

        let importedCount = 0;
        let skippedCount = 0;
        const errors: string[] = [];

        for (let i = 0; i < dataRows.length; i++) {
          const row = dataRows[i];
          if (!Array.isArray(row) || row.every((c) => String(c ?? '').trim() === '')) continue;

          const cardNumber = String(row[0] ?? '')
            .replace(/\s+/g, '')
            .trim();
          const phone = String(row[1] ?? '').trim() || null;
          const rowNum = i + (hasHeader ? 2 : 1);

          if (!/^\d+$/.test(cardNumber) || cardNumber.length !== cardLength) {
            skippedCount++;
            errors.push(`سطر ${rowNum}: رقم البطاقة (${cardNumber}) لا يطابق الطول المعتمد (${cardLength} رقماً)`);
            continue;
          }

          if (seenCards.has(cardNumber)) {
            skippedCount++;
            errors.push(`سطر ${rowNum}: البطاقة ${cardNumber} موجودة مسبقاً`);
            continue;
          }

          maxNum++;
          const userId = `USR-${maxNum}`;
          await tx.query(
            `INSERT INTO users (user_id, card_number, full_name, phone, is_active)
             VALUES ($1, $2, NULL, $3, TRUE)`,
            [userId, cardNumber, phone],
          );
          seenCards.add(cardNumber);
          importedCount++;
        }

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'CARDS_IMPORTED',
          actionLabel: 'استيراد بطاقات المشترين من Excel',
          entityType: 'user',
          entityId: null,
          amount: null,
          details: `تم استيراد ${importedCount} بطاقة وتخطي ${skippedCount}`,
        });

        return { importedCount, skippedCount, errors };
      });

      res.status(201).json(summary);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/cards/:userId/status', async (req, res, next) => {
    try {
      const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'قيمة الحالة غير صالحة' });
        return;
      }

      const upd = await db.query(
        `UPDATE users SET is_active = $1 WHERE user_id = $2
         RETURNING user_id, card_number, full_name, phone, is_active, created_at`,
        [parsed.data.isActive, req.params.userId],
      );
      if (upd.rows.length === 0) {
        res.status(404).json({ error: 'البطاقة غير موجودة' });
        return;
      }

      await recordAuditLog(db, {
        auth: req.auth,
        actionType: 'CARD_STATUS_CHANGED',
        actionLabel: parsed.data.isActive ? 'تفعيل بطاقة مشتري' : 'إيقاف بطاقة مشتري',
        entityType: 'USER',
        entityId: req.params.userId,
        targetUserId: req.params.userId,
        details: `${parsed.data.isActive ? 'تفعيل' : 'إيقاف'} حساب المشتري ${req.params.userId} (${upd.rows[0].card_number})`,
      });

      res.json({ card: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/cards/:userId', async (req, res, next) => {
    try {
      const userId = req.params.userId;
      const receiptDir = path.join(uploadDir, 'receipts');

      const deletedSummary = await db.withTransaction(async (tx) => {
        const userRes = await tx.query<{
          user_id: string;
          card_number: string;
          full_name: string | null;
          phone: string | null;
        }>('SELECT user_id, card_number, full_name, phone FROM users WHERE user_id = $1 FOR UPDATE', [userId]);

        const targetUser = userRes.rows[0];
        if (!targetUser) {
          throw Object.assign(new Error('المشتري غير موجود'), { status: 404 });
        }

        const payFilesRes = await tx.query<{ receipt_image_url: string }>(
          'SELECT receipt_image_url FROM payments WHERE user_id = $1',
          [userId],
        );

        const ordDel = await tx.query('SELECT COUNT(*)::int AS cnt FROM orders WHERE user_id = $1', [userId]);
        const payDel = payFilesRes.rows.length;

        await tx.query('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = $1)', [userId]);
        await tx.query('DELETE FROM orders WHERE user_id = $1', [userId]);
        await tx.query('DELETE FROM payments WHERE user_id = $1', [userId]);
        await tx.query('DELETE FROM missing_item_requests WHERE user_id = $1', [userId]);
        await tx.query('DELETE FROM notifications WHERE user_id = $1', [userId]);
        await tx.query('DELETE FROM installment_plans WHERE user_id = $1', [userId]);
        await tx.query('DELETE FROM users WHERE user_id = $1', [userId]);

        await recordAuditLog(tx, {
          auth: req.auth,
          actionType: 'CUSTOMER_DELETED_PERMANENTLY',
          actionLabel: 'حذف مشتري نهائياً من النظام',
          entityType: 'USER',
          entityId: userId,
          targetUserId: userId,
          details: `حذف المشتري ${targetUser.full_name || 'بدون اسم'} (معرّف ${userId} / بطاقة ${targetUser.card_number}) مع ${Number(ordDel.rows[0]?.cnt ?? 0)} طلب و ${payDel} دفعة نهائياً`,
        });

        return {
          deletedUser: targetUser,
          receiptUrls: payFilesRes.rows.map((r) => r.receipt_image_url),
        };
      });

      for (const relUrl of deletedSummary.receiptUrls) {
        if (relUrl.startsWith('/uploads/receipts/') && !relUrl.includes('seed-')) {
          const filePath = path.join(receiptDir, path.basename(relUrl));
          if (fs.existsSync(filePath)) {
            try {
              fs.unlinkSync(filePath);
            } catch {
              // Ignore non-fatal file cleanup errors
            }
          }
        }
      }

      res.json({ ok: true, deletedUser: deletedSummary.deletedUser });
    } catch (err) {
      next(err);
    }
  });

  router.put('/settings', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          cardLength: z.number().int().min(4, 'الحد الأدنى لطول البطاقة 4 أرقام').max(24, 'الحد الأقصى 24 رقماً'),
          supervisorWhatsapp: z.string().trim().min(7, 'يرجى إدخال رقم واتساب صالح').max(30),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات الإعدادات غير صالحة' });
        return;
      }

      const upd = await db.query<{
        card_length: number;
        default_profit_percent: number;
        supervisor_whatsapp: string;
      }>(
        `UPDATE system_settings
         SET card_length = $1, supervisor_whatsapp = $2
         WHERE id = 1
         RETURNING card_length, default_profit_percent, supervisor_whatsapp`,
        [parsed.data.cardLength, parsed.data.supervisorWhatsapp],
      );

      const s = upd.rows[0];
      await recordAuditLog(db, {
        auth: req.auth,
        actionType: 'SETTINGS_UPDATED',
        actionLabel: 'تحديث إعدادات النظام العامة',
        entityType: 'SETTINGS',
        entityId: 'system_settings',
        details: `طول البطاقة: ${parsed.data.cardLength} أرقام، واتساب المشرف: ${parsed.data.supervisorWhatsapp}`,
      });

      res.json({
        settings: {
          cardLength: Number(s.card_length),
          defaultProfitPercent: Number(s.default_profit_percent),
          supervisorWhatsapp: s.supervisor_whatsapp,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/staff', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          username: staffUsernameSchema,
          fullName: z.string().trim().min(2, 'الاسم الكامل إجباري (حرفان على الأقل)').max(150),
          role: z.enum(STAFF_ROLES, { errorMap: () => ({ message: 'الدور الوظيفي غير صالح' }) }),
          password: z.string().min(6, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل').max(128),
          isActive: z.boolean().optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات الموظف غير صالحة' });
        return;
      }

      if (await isStaffUsernameTaken(db, parsed.data.username)) {
        res.status(409).json({ error: 'اسم المستخدم مسجل مسبقاً' });
        return;
      }

      const id = `STF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const hash = await bcrypt.hash(parsed.data.password, 10);
      const isActive = parsed.data.isActive ?? true;

      const inserted = await db.query(
        `INSERT INTO staff_accounts (id, username, password_hash, full_name, role, is_active)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${STAFF_SELECT_COLUMNS}`,
        [id, parsed.data.username, hash, parsed.data.fullName, parsed.data.role, isActive],
      );

      await recordAuditLog(db, {
        auth: req.auth,
        actionType: 'STAFF_CREATED',
        actionLabel: 'إضافة موظف جديد للنظام',
        entityType: 'STAFF',
        entityId: id,
        details: `إضافة ${parsed.data.fullName} (${parsed.data.username}) بصلاحية ${parsed.data.role}`,
      });

      res.status(201).json({ staff: inserted.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/staff/:id', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          username: staffUsernameSchema.optional(),
          fullName: z.string().trim().min(2, 'الاسم الكامل إجباري (حرفان على الأقل)').max(150).optional(),
          role: z.enum(STAFF_ROLES, { errorMap: () => ({ message: 'الدور الوظيفي غير صالح' }) }).optional(),
          isActive: z.boolean().optional(),
          newPassword: z.string().min(6, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل').max(128).optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات غير صالحة' });
        return;
      }

      const existingRes = await db.query<{
        id: string;
        username: string;
        full_name: string;
        role: StaffRole;
        is_active: boolean;
      }>('SELECT id, username, full_name, role, is_active FROM staff_accounts WHERE id = $1', [req.params.id]);

      const existing = existingRes.rows[0];
      if (!existing) {
        res.status(404).json({ error: 'الحساب الإداري غير موجود' });
        return;
      }

      const actorId = req.auth?.staffId || req.auth?.sub;
      const isSelf = actorId === existing.id;
      if (isSelf && parsed.data.isActive === false) {
        res.status(400).json({ error: 'لا يمكنك تعطيل حسابك الحالي أثناء تسجيل الدخول' });
        return;
      }
      if (isSelf && parsed.data.role !== undefined && parsed.data.role !== 'SUPER_ADMIN') {
        res.status(400).json({ error: 'لا يمكنك تغيير صلاحية حسابك الحالي' });
        return;
      }

      if (parsed.data.username !== undefined && (await isStaffUsernameTaken(db, parsed.data.username, existing.id))) {
        res.status(409).json({ error: 'اسم المستخدم مسجل مسبقاً لحساب آخر' });
        return;
      }

      const nextUsername = parsed.data.username ?? existing.username;
      const nextFullName = parsed.data.fullName ?? existing.full_name;
      const nextRole = parsed.data.role ?? existing.role;
      const nextIsActive = parsed.data.isActive ?? existing.is_active;

      const values: unknown[] = [nextUsername, nextFullName, nextRole, nextIsActive];
      let passwordClause = '';
      if (parsed.data.newPassword) {
        values.push(await bcrypt.hash(parsed.data.newPassword, 10));
        passwordClause = `, password_hash = $${values.length}`;
      }
      values.push(existing.id);

      const updated = await db.query(
        `UPDATE staff_accounts
         SET username = $1, full_name = $2, role = $3, is_active = $4${passwordClause}
         WHERE id = $${values.length}
         RETURNING ${STAFF_SELECT_COLUMNS}`,
        values,
      );

      await recordAuditLog(db, {
        auth: req.auth,
        actionType: 'STAFF_UPDATED',
        actionLabel: 'تعديل بيانات أو حالة موظف',
        entityType: 'STAFF',
        entityId: existing.id,
        details: `تحديث الموظف ${nextFullName} (${nextUsername} — ${nextRole} — ${nextIsActive ? 'مفعل' : 'معطل'})`,
      });

      res.json({ staff: updated.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.get('/audit-logs', async (req, res, next) => {
    try {
      const logs = await queryAuditLogs(db, {
        role: typeof req.query.role === 'string' && req.query.role ? req.query.role : undefined,
        username: typeof req.query.username === 'string' && req.query.username ? req.query.username : undefined,
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
        actionType: typeof req.query.actionType === 'string' ? req.query.actionType : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        limit: 1500,
      });
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  router.get('/staff-performance', async (req, res, next) => {
    try {
      const staffId = typeof req.query.staffId === 'string' ? req.query.staffId.trim() : '';
      const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
      const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';

      if (!staffId) {
        res.status(400).json({ error: 'يرجى اختيار الموظف المطلوب استخراج تقرير أدائه' });
        return;
      }

      const staffRes = await db.query<{
        id: string;
        username: string;
        full_name: string;
        role: StaffRole;
        is_active: boolean;
        created_at: string;
      }>(`SELECT ${STAFF_SELECT_COLUMNS} FROM staff_accounts WHERE id = $1`, [staffId]);

      const staff = staffRes.rows[0];
      if (!staff) {
        res.status(404).json({ error: 'الموظف غير موجود' });
        return;
      }

      const logs = await queryAuditLogs(db, {
        staffId: staff.id,
        from: from || undefined,
        to: to || undefined,
        limit: 1500,
      });

      const actionBreakdownMap = new Map<string, { actionLabel: string; count: number; totalAmount: number }>();
      let totalHandledAmount = 0;

      for (const l of logs) {
        if (l.amount && Number.isFinite(l.amount)) {
          totalHandledAmount += Number(l.amount);
        }
        const cur = actionBreakdownMap.get(l.action_label) || {
          actionLabel: l.action_label,
          count: 0,
          totalAmount: 0,
        };
        cur.count += 1;
        cur.totalAmount += Number(l.amount ?? 0);
        actionBreakdownMap.set(l.action_label, cur);
      }

      const totalActions = logs.length;
      const rating =
        totalActions >= 15
          ? 'ممتاز (إنجاز عالٍ جداً)'
          : totalActions >= 6
            ? 'جيد جداً (أداء منتظم ومتميز)'
            : totalActions >= 1
              ? 'جيد (مهام مسجلة ضمن الفترة)'
              : 'لا توجد حركات مسجلة ضمن الفترة المحددة';

      res.json({
        staff,
        period: { from: from || null, to: to || null },
        summary: {
          totalActions,
          totalHandledAmount,
          rating,
          breakdown: Array.from(actionBreakdownMap.values()).sort((a, b) => b.count - a.count),
        },
        logs,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
