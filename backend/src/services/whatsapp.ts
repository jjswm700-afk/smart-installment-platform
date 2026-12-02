import crypto from 'node:crypto';
import type { DbClient } from '../db/client.js';
import { env } from '../config/env.js';

export interface NotificationPayload {
  userId: string;
  title: string;
  message: string;
  phone?: string | null;
  sendWhatsApp?: boolean;
}

export function buildWaMeUrl(phone: string | null | undefined, message: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d]/g, '');
  if (!digits) return null;
  const normalized = digits.startsWith('07') ? `964${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

async function dispatchWhatsAppWebhook(payload: {
  phone: string | null | undefined;
  title: string;
  message: string;
}): Promise<boolean> {
  if (!payload.phone) return false;
  if (!env.whatsappWebhookUrl) {
    // Recorded cleanly for in-app notification & wa.me dispatch when no external WhatsApp gateway URL is configured
    return true;
  }
  try {
    const res = await fetch(env.whatsappWebhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(env.whatsappWebhookToken ? { Authorization: `Bearer ${env.whatsappWebhookToken}` } : {}),
      },
      body: JSON.stringify({
        to: payload.phone,
        title: payload.title,
        message: payload.message,
      }),
      signal: AbortSignal.timeout(4000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function createNotification(
  db: DbClient,
  payload: NotificationPayload,
): Promise<{ id: string; waMeUrl: string | null }> {
  const id = `NTF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const sendWa = payload.sendWhatsApp ?? true;
  let phone = payload.phone;

  if (phone === undefined) {
    const userRes = await db.query<{ phone: string | null }>('SELECT phone FROM users WHERE user_id = $1', [
      payload.userId,
    ]);
    phone = userRes.rows[0]?.phone ?? null;
  }

  await db.query(
    `INSERT INTO notifications (id, user_id, title, message, sent_via_whatsapp, is_read)
     VALUES ($1, $2, $3, $4, $5, FALSE)`,
    [id, payload.userId, payload.title, payload.message, sendWa],
  );

  if (sendWa && phone) {
    void dispatchWhatsAppWebhook({ phone, title: payload.title, message: payload.message });
  }

  return { id, waMeUrl: buildWaMeUrl(phone, `${payload.title}\n${payload.message}`) };
}
