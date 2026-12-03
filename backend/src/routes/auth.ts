import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { DbAdapter } from '../db/client.js';
import { AUTH_COOKIE_NAME, requireAuth, signAuthToken } from '../middleware/auth.js';
import { env } from '../config/env.js';

function setAuthCookie(res: import('express').Response, token: string): void {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.nodeEnv === 'production' && process.env.COOKIE_SECURE === 'true',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function createAuthRouter(db: DbAdapter): Router {
  const router = Router();

  router.get('/public-config', async (_req, res, next) => {
    try {
      const settingsRes = await db.query<{
        card_length: number;
        default_profit_percent: number;
        supervisor_whatsapp: string;
      }>('SELECT card_length, default_profit_percent, supervisor_whatsapp FROM system_settings WHERE id = 1');

      const settings = settingsRes.rows[0] ?? {
        card_length: 12,
        default_profit_percent: 10,
        supervisor_whatsapp: '+9647700000000',
      };

      res.json({
        cardLength: Number(settings.card_length),
        defaultProfitPercent: Number(settings.default_profit_percent),
        supervisorWhatsapp: settings.supervisor_whatsapp,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/customer-login', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          cardNumber: z.string().trim().min(1, 'يرجى إدخال رقم البطاقة'),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات الدخول غير صالحة' });
        return;
      }

      const cardNumber = parsed.data.cardNumber.replace(/\s+/g, '');
      if (!/^\d+$/.test(cardNumber)) {
        res.status(400).json({ error: 'رقم البطاقة يجب أن يحتوي على أرقام إنجليزية فقط' });
        return;
      }

      const settingsRes = await db.query<{ card_length: number }>(
        'SELECT card_length FROM system_settings WHERE id = 1',
      );
      const cardLength = Number(settingsRes.rows[0]?.card_length ?? 12);

      if (cardNumber.length !== cardLength) {
        res.status(400).json({ error: `رقم البطاقة يجب أن يتكون من ${cardLength} رقماً بالضبط` });
        return;
      }

      const userRes = await db.query<{
        user_id: string;
        card_number: string;
        full_name: string | null;
        phone: string | null;
        is_active: boolean;
      }>('SELECT user_id, card_number, full_name, phone, is_active FROM users WHERE card_number = $1', [cardNumber]);

      const user = userRes.rows[0];
      if (!user) {
        res.status(401).json({ error: 'رقم البطاقة غير مسجل في النظام' });
        return;
      }

      if (!user.is_active) {
        res.status(403).json({ error: 'تم إيقاف هذه البطاقة من قبل مشرف النظام' });
        return;
      }

      const token = signAuthToken({
        sub: user.user_id,
        role: 'CUSTOMER',
        userId: user.user_id,
        cardNumber: user.card_number,
        fullName: user.full_name,
      });

      setAuthCookie(res, token);

      res.json({
        token,
        principal: {
          role: 'CUSTOMER',
          userId: user.user_id,
          cardNumber: user.card_number,
          fullName: user.full_name,
          phone: user.phone,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/staff-login', async (req, res, next) => {
    try {
      const parsed = z
        .object({
          username: z.string().trim().min(1, 'يرجى إدخال اسم المستخدم'),
          password: z.string().min(1, 'يرجى إدخال كلمة المرور'),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.errors[0]?.message || 'بيانات الدخول غير صالحة' });
        return;
      }

      const staffRes = await db.query<{
        id: string;
        username: string;
        password_hash: string;
        full_name: string;
        role: 'SUPPLIER' | 'ACCOUNTANT' | 'PROCUREMENT' | 'SUPER_ADMIN';
        is_active: boolean;
      }>('SELECT id, username, password_hash, full_name, role, is_active FROM staff_accounts WHERE LOWER(username) = LOWER($1)', [
        parsed.data.username,
      ]);

      const staff = staffRes.rows[0];
      if (!staff) {
        res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
        return;
      }

      const ok = await bcrypt.compare(parsed.data.password, staff.password_hash);
      if (!ok) {
        res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
        return;
      }

      if (!staff.is_active) {
        res.status(403).json({ error: 'تم تعطيل هذا الحساب الإداري' });
        return;
      }

      const token = signAuthToken({
        sub: staff.id,
        role: staff.role,
        staffId: staff.id,
        username: staff.username,
        fullName: staff.full_name,
      });

      setAuthCookie(res, token);

      res.json({
        token,
        principal: {
          role: staff.role,
          staffId: staff.id,
          username: staff.username,
          fullName: staff.full_name,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', (_req, res) => {
    res.clearCookie(AUTH_COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (auth.role === 'CUSTOMER' && auth.userId) {
        const userRes = await db.query<{
          user_id: string;
          card_number: string;
          full_name: string | null;
          phone: string | null;
          is_active: boolean;
        }>('SELECT user_id, card_number, full_name, phone, is_active FROM users WHERE user_id = $1', [auth.userId]);
        const user = userRes.rows[0];
        if (!user || !user.is_active) {
          res.status(401).json({ error: 'البطاقة غير فعالة أو غير موجودة' });
          return;
        }
        res.json({
          principal: {
            role: 'CUSTOMER',
            userId: user.user_id,
            cardNumber: user.card_number,
            fullName: user.full_name,
            phone: user.phone,
          },
        });
        return;
      }

      const staffRes = await db.query<{
        id: string;
        username: string;
        full_name: string;
        role: 'SUPPLIER' | 'ACCOUNTANT' | 'PROCUREMENT' | 'SUPER_ADMIN';
        is_active: boolean;
      }>('SELECT id, username, full_name, role, is_active FROM staff_accounts WHERE id = $1', [auth.staffId || auth.sub]);
      const staff = staffRes.rows[0];
      if (!staff || !staff.is_active) {
        res.status(401).json({ error: 'الحساب الإداري غير فعال' });
        return;
      }
      res.json({
        principal: {
          role: staff.role,
          staffId: staff.id,
          username: staff.username,
          fullName: staff.full_name,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
