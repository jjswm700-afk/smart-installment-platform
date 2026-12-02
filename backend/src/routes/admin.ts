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

  router.patch('/staff/:id', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          isActive: z.boolean().optional(),
          newPassword: z.string().min(6, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل').optional(),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات غير صالحة' });
        return;
      }

      if (parsed.data.isActive !== undefined) {
        await db.query('UPDATE staff_accounts SET is_active = $1 WHERE id = $2', [
          parsed.data.isActive,
          req.params.id,
        ]);
      }
      if (parsed.data.newPassword) {
        const hash = await bcrypt.hash(parsed.data.newPassword, 10);
        await db.query('UPDATE staff_accounts SET password_hash = $1 WHERE id = $2', [hash, req.params.id]);
      }

      const row = await db.query(
        'SELECT id, username, full_name, role, is_active, created_at FROM staff_accounts WHERE id = $1',
        [req.params.id],
      );
      if (row.rows.length === 0) {
        res.status(404).json({ error: 'الحساب الإداري غير موجود' });
        return;
      }
      res.json({ staff: row.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
