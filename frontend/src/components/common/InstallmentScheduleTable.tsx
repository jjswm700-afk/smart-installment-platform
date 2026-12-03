import React from 'react';
import { CalendarClock } from 'lucide-react';
import { formatDateEn, formatIqd, formatNumberEn } from '../../lib/format';
import type { InstallmentPlanSummary, InstallmentStatus } from '../../types';

interface InstallmentScheduleTableProps {
  plan: InstallmentPlanSummary;
  compact?: boolean;
}

const STATUS_BADGE_MAP: Record<InstallmentStatus, string> = {
  'مسدد': 'border-emerald-200 bg-emerald-50 text-emerald-700',
  'مدفوع جزئياً': 'border-amber-200 bg-amber-50 text-amber-800',
  'متأخر': 'border-rose-200 bg-rose-50 text-rose-700',
  'مستحق': 'border-slate-200 bg-slate-100 text-slate-700',
};

export const InstallmentScheduleTable: React.FC<InstallmentScheduleTableProps> = ({ plan, compact = false }) => {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-navy-900/10 bg-navy-950 p-3 text-white">
          <div className="text-[11px] font-bold text-slate-300">القسط الشهري ({plan.monthlyPercent}%)</div>
          <div className="mt-1 text-base font-black text-gold-400 num-en">{formatIqd(plan.monthlyAmount)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-[11px] font-bold text-slate-500">مدة التقسيط</div>
          <div className="mt-1 text-base font-black text-navy-950">
            <span className="num-en">{formatNumberEn(plan.monthsCount)}</span> أشهر
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-[11px] font-bold text-slate-500">بداية الاستحقاق</div>
          <div className="mt-1 text-sm font-black text-navy-950 num-en">{formatDateEn(plan.firstDueDate)}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="text-[11px] font-bold text-amber-800">القسط القادم المستحق</div>
          <div className="mt-1 text-sm font-black text-amber-950 num-en">
            {plan.nextDueDate ? `${formatIqd(plan.nextDueAmount)} (${formatDateEn(plan.nextDueDate)})` : 'مكتمل السداد'}
          </div>
        </div>
      </div>

      {plan.note && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-900">
          ملاحظة خطة الأقساط: {plan.note}
        </div>
      )}

      {plan.schedule.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs font-bold text-slate-500">
          لا توجد أقساط مجدولة حالياً (الرصيد المتبقي صفر).
        </div>
      ) : (
        <div className={`overflow-x-auto rounded-xl border border-slate-200 ${compact ? 'max-h-72 overflow-y-auto' : ''}`}>
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-navy-950 text-white">
              <tr>
                <th className="p-2.5 text-right font-bold">رقم القسط</th>
                <th className="p-2.5 text-right font-bold">تاريخ الاستحقاق</th>
                <th className="p-2.5 text-right font-bold">مبلغ القسط</th>
                <th className="p-2.5 text-right font-bold">المسدد منه</th>
                <th className="p-2.5 text-right font-bold">المتبقي</th>
                <th className="p-2.5 text-right font-bold">الحالة</th>
              </tr>
            </thead>
            <tbody>
              {plan.schedule.map((row) => (
                <tr key={row.index} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="p-2.5 font-black text-navy-950">
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="h-3.5 w-3.5 text-gold-500" />
                      الشهر <span className="num-en">{row.index}</span>
                    </span>
                  </td>
                  <td className="p-2.5 font-bold num-en text-slate-700">{formatDateEn(row.dueDate)}</td>
                  <td className="p-2.5 font-black text-navy-950 num-en">{formatIqd(row.amount)}</td>
                  <td className="p-2.5 font-bold text-emerald-700 num-en">{formatIqd(row.paidAmount)}</td>
                  <td className="p-2.5 font-bold text-rose-700 num-en">{formatIqd(row.remainingAmount)}</td>
                  <td className="p-2.5">
                    <span
                      className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-bold ${STATUS_BADGE_MAP[row.status]}`}
                    >
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
