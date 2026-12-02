import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import type { DbAdapter, DbClient } from '../db/client.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createUploaders } from '../middleware/upload.js';
import { env } from '../config/env.js';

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
      const [settingsRes, cardsRes, staffRes] = await Promise.all([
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
                  COALESCE((SELECT SUM(o.final_total) FROM orders o WHERE o.user_id = u.user_id AND o.status = 'تم التجهيز'), 0)::bigint AS total_debt,
                  COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.user_id = u.user_id), 0)::bigint AS total_paid
           FROM users u
           ORDER BY u.created_at DESC, u.user_id DESC`,
        ),
        db.query(
          `SELECT id, username, full_name, role, is_active, created_at
           FROM staff_accounts ORDER BY id ASC`,
        ),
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
      res.json({ card: upd.rows[0] });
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

  const STAFF_ROLES = ['SUPPLIER', 'ACCOUNTANT', 'PROCUREMENT', 'SUPER_ADMIN'] as const;

  const staffUsernameSchema = z
    .string()
    .trim()
    .min(3, 'اسم المستخدم يجب أن يكون 3 أحرف على الأقل')
    .max(80, 'اسم المستخدم طويل جداً')
    .regex(/^[a-zA-Z0-9._-]+$/, 'اسم المستخدم يقبل أحرفاً إنجليزية وأرقاماً و(._-) بدون مسافات');

  const staffFullNameSchema = z
    .string()
    .trim()
    .min(2, 'الاسم الكامل يجب أن يكون حرفين على الأقل')
    .max(150, 'الاسم الكامل طويل جداً');

  const staffPasswordSchema = z
    .string()
    .min(6, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل')
    .max(100, 'كلمة المرور طويلة جداً');

  router.post('/staff', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          username: staffUsernameSchema,
          fullName: staffFullNameSchema,
          role: z.enum(STAFF_ROLES, { message: 'يرجى اختيار دور وظيفي صحيح' }),
          password: staffPasswordSchema,
          isActive: z.boolean().optional().default(true),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات الموظف غير صالحة' });
        return;
      }

      const { username, fullName, role, password, isActive } = parsed.data;

      const existing = await db.query<{ id: string }>(
        'SELECT id FROM staff_accounts WHERE LOWER(username) = LOWER($1)',
        [username],
      );
      if (existing.rows.length > 0) {
        res.status(409).json({ error: 'اسم المستخدم مستخدم مسبقاً' });
        return;
      }

      const id = `STF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const passwordHash = await bcrypt.hash(password, 10);

      await db.query(
        `INSERT INTO staff_accounts (id, username, password_hash, full_name, role, is_active)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, username, passwordHash, fullName, role, isActive],
      );

      const created = await db.query(
        'SELECT id, username, full_name, role, is_active, created_at FROM staff_accounts WHERE id = $1',
        [id],
      );
      res.status(201).json({ staff: created.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/staff/:id', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          username: staffUsernameSchema.optional(),
          fullName: staffFullNameSchema.optional(),
          role: z.enum(STAFF_ROLES, { message: 'يرجى اختيار دور وظيفي صحيح' }).optional(),
          isActive: z.boolean().optional(),
          newPassword: z.preprocess(
            (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
            staffPasswordSchema.optional(),
          ),
        })
        .refine((data) => Object.values(data).some((v) => v !== undefined), {
          message: 'يرجى تحديد حقل واحد على الأقل للتحديث',
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات غير صالحة' });
        return;
      }

      const targetId = req.params.id;
      const currentRes = await db.query<{
        id: string;
        username: string;
        full_name: string;
        role: (typeof STAFF_ROLES)[number];
        is_active: boolean;
      }>('SELECT id, username, full_name, role, is_active FROM staff_accounts WHERE id = $1', [targetId]);

      const currentStaff = currentRes.rows[0];
      if (!currentStaff) {
        res.status(404).json({ error: 'الحساب الإداري غير موجود' });
        return;
      }

      const { username, fullName, role, isActive, newPassword } = parsed.data;
      const isSelf = req.auth?.staffId === targetId || req.auth?.sub === targetId;

      if (isSelf && isActive === false) {
        res.status(400).json({ error: 'لا يمكنك تعطيل حسابك الحالي أثناء تسجيل الدخول' });
        return;
      }
      if (isSelf && role && role !== 'SUPER_ADMIN') {
        res.status(400).json({ error: 'لا يمكنك تغيير صلاحية حسابك الحالي من مشرف نظام' });
        return;
      }

      const removingSuperAdmin =
        currentStaff.role === 'SUPER_ADMIN' &&
        currentStaff.is_active &&
        (isActive === false || (role !== undefined && role !== 'SUPER_ADMIN'));
      if (removingSuperAdmin) {
        const activeAdminsRes = await db.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM staff_accounts WHERE role = 'SUPER_ADMIN' AND is_active = TRUE`,
        );
        if (Number(activeAdminsRes.rows[0]?.cnt ?? 0) <= 1) {
          res.status(400).json({ error: 'يجب الإبقاء على حساب مشرف نظام فعال واحد على الأقل' });
          return;
        }
      }

      if (username !== undefined) {
        const dup = await db.query<{ id: string }>(
          'SELECT id FROM staff_accounts WHERE LOWER(username) = LOWER($1) AND id <> $2',
          [username, targetId],
        );
        if (dup.rows.length > 0) {
          res.status(409).json({ error: 'اسم المستخدم مستخدم مسبقاً لحساب آخر' });
          return;
        }
      }

      const setClauses: string[] = [];
      const values: unknown[] = [];

      if (username !== undefined) {
        values.push(username);
        setClauses.push(`username = $${values.length}`);
      }
      if (fullName !== undefined) {
        values.push(fullName);
        setClauses.push(`full_name = $${values.length}`);
      }
      if (role !== undefined) {
        values.push(role);
        setClauses.push(`role = $${values.length}`);
      }
      if (isActive !== undefined) {
        values.push(isActive);
        setClauses.push(`is_active = $${values.length}`);
      }
      if (newPassword !== undefined) {
        const hash = await bcrypt.hash(newPassword, 10);
        values.push(hash);
        setClauses.push(`password_hash = $${values.length}`);
      }

      values.push(targetId);
      await db.query(
        `UPDATE staff_accounts SET ${setClauses.join(', ')} WHERE id = $${values.length}`,
        values,
      );

      const updated = await db.query(
        'SELECT id, username, full_name, role, is_active, created_at FROM staff_accounts WHERE id = $1',
        [targetId],
      );
      res.json({ staff: updated.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
