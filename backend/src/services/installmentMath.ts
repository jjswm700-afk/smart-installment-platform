import type { DbAdapter, DbClient } from '../db/client.js';

export type InstallmentStatus = 'مسدد' | 'مدفوع جزئياً' | 'متأخر' | 'مستحق';

export interface InstallmentRow {
  index: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  status: InstallmentStatus;
}

export interface InstallmentPlanSummary {
  planSeq: number;
  monthsCount: number;
  monthlyPercent: number;
  monthlyAmount: number;
  nextDueAmount: number;
  nextDueDate: string | null;
  scheduledTotal: number;
  paidAtScheduleStart: number;
  paidSinceScheduleStart: number;
  remainingBalance: number;
  startDate: string;
  firstDueDate: string;
  isCustomOverride: boolean;
  note: string | null;
  schedule: InstallmentRow[];
}

export interface InstallmentPlanDbRow {
  user_id: string;
  plan_seq: number | string;
  months_count: number;
  monthly_percent: number | string;
  custom_monthly_amount: number | string | null;
  scheduled_total: number | string;
  paid_at_schedule_start: number | string;
  start_date: string | Date;
  first_due_date: string | Date;
  note: string | null;
}

export const DEFAULT_INSTALLMENT_MONTHS = 10;
export const DEFAULT_MONTHLY_PERCENT = 10;

export function toYmdDate(val: string | Date | null | undefined, fallback?: string): string {
  if (!val) return fallback ?? new Date().toISOString().slice(0, 10);
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(str);
  return match ? match[1] : fallback ?? new Date().toISOString().slice(0, 10);
}

/**
 * Adds calendar months cleanly while clamping day-of-month (e.g., Jan 31 + 1 month => Feb 28/29).
 */
export function addMonthsYmd(ymd: string, monthsToAdd: number): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!parts) return ymd;
  const year = Number(parts[1]);
  const monthIdx = Number(parts[2]) - 1;
  const day = Number(parts[3]);

  const targetMonthTotal = year * 12 + monthIdx + monthsToAdd;
  const targetYear = Math.floor(targetMonthTotal / 12);
  const targetMonth = ((targetMonthTotal % 12) + 12) % 12;
  const maxDayInMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, maxDayInMonth);

  const mm = String(targetMonth + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

export function splitInstallmentAmounts(params: {
  total: number;
  monthsCount?: number;
  customMonthlyAmount?: number | null;
}): number[] {
  const total = Math.max(0, Math.round(params.total));
  if (total === 0) return [];

  if (params.customMonthlyAmount && params.customMonthlyAmount > 0) {
    const fixed = Math.min(total, Math.round(params.customMonthlyAmount));
    const amounts: number[] = [];
    let left = total;
    while (left > 0 && amounts.length < 120) {
      if (left <= fixed || amounts.length === 119) {
        amounts.push(left);
        left = 0;
      } else {
        amounts.push(fixed);
        left -= fixed;
      }
    }
    return amounts;
  }

  const months = Math.max(1, Math.min(120, Math.round(params.monthsCount || DEFAULT_INSTALLMENT_MONTHS)));
  const base = Math.floor(total / months);
  const remainder = total - base * months;
  const amounts: number[] = [];
  for (let i = 0; i < months; i++) {
    const amt = i === months - 1 ? base + remainder : base;
    if (amt > 0) amounts.push(amt);
  }
  return amounts;
}

export function buildInstallmentPlanSummary(input: {
  totalDebt: number;
  totalPaid: number;
  plan?: InstallmentPlanDbRow | null;
  paidInCurrentPlan?: number;
  latestApprovedOrderDate?: string | Date | null;
  todayYmd?: string;
}): InstallmentPlanSummary {
  const todayYmd = input.todayYmd ?? new Date().toISOString().slice(0, 10);
  const totalDebt = Math.max(0, Math.round(Number(input.totalDebt) || 0));
  const totalPaid = Math.max(0, Math.round(Number(input.totalPaid) || 0));
  const remainingBalance = Math.max(0, totalDebt - totalPaid);

  const plan = input.plan ?? null;
  const planSeq = plan ? Number(plan.plan_seq) : 1;
  const monthsCount = plan ? Math.max(1, Number(plan.months_count) || DEFAULT_INSTALLMENT_MONTHS) : DEFAULT_INSTALLMENT_MONTHS;
  const monthlyPercent = plan
    ? Number(plan.monthly_percent) || Number((100 / monthsCount).toFixed(2))
    : DEFAULT_MONTHLY_PERCENT;
  const customMonthlyAmount =
    plan?.custom_monthly_amount !== null && plan?.custom_monthly_amount !== undefined
      ? Number(plan.custom_monthly_amount)
      : null;

  const fallbackStartDate = toYmdDate(input.latestApprovedOrderDate, todayYmd);
  const startDate = plan ? toYmdDate(plan.start_date, fallbackStartDate) : fallbackStartDate;
  const firstDueDate = plan ? toYmdDate(plan.first_due_date, addMonthsYmd(startDate, 1)) : addMonthsYmd(startDate, 1);

  const scheduledTotal = plan ? Math.max(0, Math.round(Number(plan.scheduled_total) || 0)) : totalDebt;
  const paidAtScheduleStart = plan ? Math.max(0, Math.round(Number(plan.paid_at_schedule_start) || 0)) : 0;

  // Keep schedule coherent even if payments were entered directly or prior to plan creation
  const rawPaidSinceStart =
    input.paidInCurrentPlan !== undefined
      ? Math.max(0, Math.round(input.paidInCurrentPlan))
      : Math.max(0, totalPaid - paidAtScheduleStart);
  const paidSinceScheduleStart = Math.min(scheduledTotal, rawPaidSinceStart);

  const amounts = splitInstallmentAmounts({
    total: scheduledTotal,
    monthsCount,
    customMonthlyAmount,
  });

  let remainingPaidPool = paidSinceScheduleStart;
  const schedule: InstallmentRow[] = amounts.map((amount, idx) => {
    const dueDate = addMonthsYmd(firstDueDate, idx);
    const paidAmount = Math.min(amount, remainingPaidPool);
    remainingPaidPool -= paidAmount;
    const rem = amount - paidAmount;

    let status: InstallmentStatus;
    if (rem <= 0) {
      status = 'مسدد';
    } else if (paidAmount > 0) {
      status = dueDate < todayYmd ? 'متأخر' : 'مدفوع جزئياً';
    } else {
      status = dueDate < todayYmd ? 'متأخر' : 'مستحق';
    }

    return {
      index: idx + 1,
      dueDate,
      amount,
      paidAmount,
      remainingAmount: rem,
      status,
    };
  });

  const nextUnpaid = schedule.find((row) => row.remainingAmount > 0) ?? null;
  const effectiveMonthsCount = schedule.length > 0 ? schedule.length : monthsCount;
  const computedStandardMonthly =
    remainingBalance <= 0
      ? 0
      : customMonthlyAmount && customMonthlyAmount > 0
        ? Math.min(remainingBalance, customMonthlyAmount)
        : amounts[0] ?? Math.round(remainingBalance / monthsCount);

  return {
    planSeq,
    monthsCount: effectiveMonthsCount,
    monthlyPercent: customMonthlyAmount ? Number(((computedStandardMonthly / Math.max(1, scheduledTotal)) * 100).toFixed(2)) : monthlyPercent,
    monthlyAmount: computedStandardMonthly,
    nextDueAmount: nextUnpaid ? Math.min(remainingBalance, nextUnpaid.remainingAmount) : 0,
    nextDueDate: nextUnpaid ? nextUnpaid.dueDate : null,
    scheduledTotal,
    paidAtScheduleStart,
    paidSinceScheduleStart,
    remainingBalance,
    startDate,
    firstDueDate,
    isCustomOverride: Boolean(
      plan &&
        (Number(plan.months_count) !== DEFAULT_INSTALLMENT_MONTHS ||
          customMonthlyAmount !== null ||
          Boolean(plan.note)),
    ),
    note: plan?.note ?? null,
    schedule,
  };
}

export async function getUserInstallmentSummary(
  db: DbAdapter | DbClient,
  userId: string,
): Promise<{
  totalDebt: number;
  totalPaid: number;
  remainingBalance: number;
  installmentPlan: InstallmentPlanSummary;
}> {
  const [debtRes, paidRes, planRes] = await Promise.all([
    db.query<{ total_debt: number; latest_order_date: string | null }>(
      `SELECT COALESCE(SUM(final_total), 0)::bigint AS total_debt,
              MAX(created_at)::text AS latest_order_date
       FROM orders
       WHERE user_id = $1
         AND status = 'تم التجهيز'
         AND COALESCE(procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز'`,
      [userId],
    ),
    db.query<{ total_paid: number }>(
      `SELECT COALESCE(SUM(amount), 0)::bigint AS total_paid
       FROM payments WHERE user_id = $1`,
      [userId],
    ),
    db.query<InstallmentPlanDbRow>('SELECT * FROM installment_plans WHERE user_id = $1', [userId]),
  ]);

  const totalDebt = Number(debtRes.rows[0]?.total_debt ?? 0);
  const totalPaid = Number(paidRes.rows[0]?.total_paid ?? 0);
  const plan = planRes.rows[0] ?? null;

  let paidInCurrentPlan: number | undefined;
  if (plan) {
    const seqPaidRes = await db.query<{ paid_seq: number }>(
      `SELECT COALESCE(SUM(amount), 0)::bigint AS paid_seq
       FROM payments
       WHERE user_id = $1 AND (plan_seq = $2 OR ($2 = 1 AND plan_seq IS NULL))`,
      [userId, Number(plan.plan_seq)],
    );
    paidInCurrentPlan = Number(seqPaidRes.rows[0]?.paid_seq ?? 0);
  }

  const installmentPlan = buildInstallmentPlanSummary({
    totalDebt,
    totalPaid,
    plan,
    paidInCurrentPlan,
    latestApprovedOrderDate: debtRes.rows[0]?.latest_order_date ?? null,
  });

  return {
    totalDebt,
    totalPaid,
    remainingBalance: Math.max(0, totalDebt - totalPaid),
    installmentPlan,
  };
}

/**
 * Called in an ACID transaction whenever a customer's new cart/order is approved ('تم التجهيز'),
 * or when remaining debt must be rebalanced after procurement non-fulfillment.
 */
export async function rescheduleInstallmentsOnOrderApprove(
  tx: DbClient,
  userId: string,
  approvalDateYmd = new Date().toISOString().slice(0, 10),
): Promise<InstallmentPlanSummary> {
  const [debtRes, paidRes, existingPlanRes, maxPaySeqRes] = await Promise.all([
    tx.query<{ total_debt: number }>(
      `SELECT COALESCE(SUM(final_total), 0)::bigint AS total_debt
       FROM orders
       WHERE user_id = $1
         AND status = 'تم التجهيز'
         AND COALESCE(procurement_status, 'بانتظار التوفير') <> 'لم يتم التجهيز'`,
      [userId],
    ),
    tx.query<{ total_paid: number }>(
      `SELECT COALESCE(SUM(amount), 0)::bigint AS total_paid
       FROM payments WHERE user_id = $1`,
      [userId],
    ),
    tx.query<InstallmentPlanDbRow>('SELECT * FROM installment_plans WHERE user_id = $1 FOR UPDATE', [userId]),
    tx.query<{ max_seq: number }>(
      'SELECT COALESCE(MAX(plan_seq), 0)::bigint AS max_seq FROM payments WHERE user_id = $1',
      [userId],
    ),
  ]);

  const totalDebt = Number(debtRes.rows[0]?.total_debt ?? 0);
  const totalPaid = Number(paidRes.rows[0]?.total_paid ?? 0);
  const remainingTotal = Math.max(0, totalDebt - totalPaid);
  const prevSeq = Math.max(
    existingPlanRes.rows[0] ? Number(existingPlanRes.rows[0].plan_seq) : 0,
    Number(maxPaySeqRes.rows[0]?.max_seq ?? 0),
  );
  const nextSeq = prevSeq + 1;
  const firstDueDate = addMonthsYmd(approvalDateYmd, 1);

  const upserted = await tx.query<InstallmentPlanDbRow>(
    `INSERT INTO installment_plans (
       user_id, plan_seq, months_count, monthly_percent, custom_monthly_amount,
       scheduled_total, paid_at_schedule_start, start_date, first_due_date, note, updated_by, updated_at
     )
     VALUES ($1, $2, 10, 10.00, NULL, $3, $4, $5, $6, NULL, 'SYSTEM_ORDER_APPROVAL', CURRENT_TIMESTAMP)
     ON CONFLICT (user_id) DO UPDATE SET
       plan_seq = EXCLUDED.plan_seq,
       months_count = 10,
       monthly_percent = 10.00,
       custom_monthly_amount = NULL,
       scheduled_total = EXCLUDED.scheduled_total,
       paid_at_schedule_start = EXCLUDED.paid_at_schedule_start,
       start_date = EXCLUDED.start_date,
       first_due_date = EXCLUDED.first_due_date,
       note = NULL,
       updated_by = 'SYSTEM_ORDER_APPROVAL',
       updated_at = CURRENT_TIMESTAMP
     RETURNING *`,
    [userId, nextSeq, remainingTotal, totalPaid, approvalDateYmd, firstDueDate],
  );

  return buildInstallmentPlanSummary({
    totalDebt,
    totalPaid,
    plan: upserted.rows[0],
    paidInCurrentPlan: 0,
    latestApprovedOrderDate: approvalDateYmd,
    todayYmd: approvalDateYmd,
  });
}
