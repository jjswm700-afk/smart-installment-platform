import crypto from 'node:crypto';
import type { Request } from 'express';
import type { DbAdapter, DbClient } from '../db/client.js';
import type { AuthPrincipal } from '../middleware/auth.js';

export interface AuditLogInput {
  auth?: AuthPrincipal;
  actionType: string;
  actionLabel: string;
  entityType: string;
  entityId?: string | null;
  targetUserId?: string | null;
  amount?: number | null;
  details?: string | null;
}

export interface AuditLogRow {
  id: string;
  actor_id: string | null;
  actor_username: string | null;
  actor_name: string | null;
  actor_role: string;
  action_type: string;
  action_label: string;
  entity_type: string;
  entity_id: string | null;
  target_user_id: string | null;
  amount: number | null;
  details: string | null;
  created_at: string;
}

export async function recordAuditLog(db: DbAdapter | DbClient, input: AuditLogInput): Promise<void> {
  const id = `AUD-${Date.now().toString().slice(-6)}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const actor = input.auth;
  const actorId = actor?.staffId || actor?.userId || actor?.sub || null;
  const actorUsername = actor?.username || actor?.userId || null;
  const actorName = actor?.fullName || actorUsername || 'النظام';
  const actorRole = actor?.role || 'SYSTEM';

  await db.query(
    `INSERT INTO audit_logs (
       id, actor_id, actor_username, actor_name, actor_role,
       action_type, action_label, entity_type, entity_id, target_user_id, amount, details
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      id,
      actorId,
      actorUsername,
      actorName,
      actorRole,
      input.actionType,
      input.actionLabel,
      input.entityType,
      input.entityId ?? null,
      input.targetUserId ?? null,
      input.amount !== undefined && input.amount !== null ? Math.round(Number(input.amount)) : null,
      input.details ?? null,
    ],
  );
}

export async function queryAuditLogs(
  db: DbAdapter | DbClient,
  filters: {
    req?: Request;
    role?: string;
    username?: string;
    staffId?: string;
    from?: string;
    to?: string;
    actionType?: string;
    search?: string;
    limit?: number;
  } = {},
): Promise<AuditLogRow[]> {
  const conditions: string[] = ['1 = 1'];
  const params: unknown[] = [];

  if (filters.role) {
    params.push(filters.role);
    conditions.push(`actor_role = $${params.length}`);
  }
  if (filters.username) {
    params.push(filters.username);
    conditions.push(`LOWER(COALESCE(actor_username, '')) = LOWER($${params.length})`);
  }
  if (filters.staffId) {
    params.push(filters.staffId);
    conditions.push(`actor_id = $${params.length}`);
  }
  if (filters.from && /^\d{4}-\d{2}-\d{2}$/.test(filters.from)) {
    params.push(filters.from);
    conditions.push(`DATE(created_at) >= $${params.length}::date`);
  }
  if (filters.to && /^\d{4}-\d{2}-\d{2}$/.test(filters.to)) {
    params.push(filters.to);
    conditions.push(`DATE(created_at) <= $${params.length}::date`);
  }
  if (filters.actionType) {
    params.push(filters.actionType);
    conditions.push(`action_type = $${params.length}`);
  }
  if (filters.search && filters.search.trim()) {
    params.push(`%${filters.search.trim()}%`);
    const idx = params.length;
    conditions.push(
      `(action_label ILIKE $${idx} OR COALESCE(details, '') ILIKE $${idx} OR COALESCE(entity_id, '') ILIKE $${idx} OR COALESCE(target_user_id, '') ILIKE $${idx} OR COALESCE(actor_name, '') ILIKE $${idx} OR COALESCE(actor_username, '') ILIKE $${idx})`,
    );
  }

  const limit = Math.min(2000, Math.max(1, Number(filters.limit ?? 500)));
  params.push(limit);

  const res = await db.query<AuditLogRow>(
    `SELECT id, actor_id, actor_username, actor_name, actor_role,
            action_type, action_label, entity_type, entity_id, target_user_id, amount, details, created_at
     FROM audit_logs
     WHERE ${conditions.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT $${params.length}`,
    params,
  );

  return res.rows.map((r) => ({
    ...r,
    amount: r.amount !== null && r.amount !== undefined ? Number(r.amount) : null,
  }));
}
