import React from 'react';
import { formatDateEn, formatIqd } from '../../lib/format';
import type { UserLedgerRow, WalletKpis } from '../../types';

interface PrintWalletReportProps {
  kpis: WalletKpis;
  usersLedger: UserLedgerRow[];
}

export const PrintWalletReport: React.FC<PrintWalletReportProps> = ({ kpis, usersLedger }) => {
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="print-only p-6 font-cairo text-navy-950" dir="rtl">
      <div className="border-b-4 border-navy-950 pb-4 mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black text-navy-950">منصة التقسيط الذكية — التقرير المالي الشامل</h1>
          <p className="text-sm text-slate-600 mt-1">كشف محفظة الأقساط الكلية وأرصدة حاملي البطاقات</p>
        </div>
        <div className="text-left text-xs text-slate-600">
          <div>
            تاريخ التقرير: <strong className="num-en">{formatDateEn(today)}</strong>
          </div>
          <div>العملة المعتمدة: الدينار العراقي (د.ع)</div>
        </div>
      </div>

      {/* 5 Financial KPIs + Available Cash */}
      <div className="grid grid-cols-3 gap-3 mb-6">
        <div className="rounded-xl border border-slate-300 p-3 bg-slate-50">
          <div className="text-xs font-bold text-slate-600">1. مبلغ المحفظة الكلي (رأس المال)</div>
          <div className="text-lg font-black text-navy-950 num-en mt-1">{formatIqd(kpis.totalCapital)}</div>
          <div className="text-[11px] text-slate-600 mt-1">
            الرصيد النقدي المتاح: <strong className="num-en">{formatIqd(kpis.availableCash)}</strong>
          </div>
        </div>
        <div className="rounded-xl border border-slate-300 p-3 bg-slate-50">
          <div className="text-xs font-bold text-slate-600">2. المبلغ المصروف (مشتريات تم التجهيز)</div>
          <div className="text-lg font-black text-navy-950 num-en mt-1">{formatIqd(kpis.totalPurchaseSpent)}</div>
        </div>
        <div className="rounded-xl border border-emerald-300 p-3 bg-emerald-50">
          <div className="text-xs font-bold text-emerald-800">3. المبلغ المسدد (الأقساط المستلمة)</div>
          <div className="text-lg font-black text-emerald-700 num-en mt-1">{formatIqd(kpis.totalCollected)}</div>
        </div>
        <div className="rounded-xl border border-rose-300 p-3 bg-rose-50">
          <div className="text-xs font-bold text-rose-800">4. المبلغ بذمة المستلمين</div>
          <div className="text-lg font-black text-rose-700 num-en mt-1">{formatIqd(kpis.totalReceivables)}</div>
        </div>
        <div className="rounded-xl border border-emerald-400 p-3 bg-emerald-50 col-span-2">
          <div className="text-xs font-bold text-emerald-800">5. إجمالي الأرباح الحالية (المبيعات المعتمدة − المشتريات المعتمدة)</div>
          <div className="text-lg font-black text-emerald-700 num-en mt-1">{formatIqd(kpis.totalCurrentProfit)}</div>
        </div>
      </div>

      {/* Cardholders Balances Table */}
      <h2 className="text-base font-extrabold text-navy-950 mb-3">كشف أرصدة جميع حاملي البطاقات ({usersLedger.length})</h2>
      <table className="w-full border-collapse border border-slate-300 text-xs">
        <thead>
          <tr className="bg-navy-950 text-white">
            <th className="border border-slate-300 px-2 py-2 text-right">المعرف</th>
            <th className="border border-slate-300 px-2 py-2 text-right">الاسم الكامل</th>
            <th className="border border-slate-300 px-2 py-2 text-right">رقم البطاقة</th>
            <th className="border border-slate-300 px-2 py-2 text-right">رقم الهاتف</th>
            <th className="border border-slate-300 px-2 py-2 text-right">المبلغ المدين</th>
            <th className="border border-slate-300 px-2 py-2 text-right">المسدد</th>
            <th className="border border-slate-300 px-2 py-2 text-right">المتبقي بذمته</th>
          </tr>
        </thead>
        <tbody>
          {usersLedger.map((u) => (
            <tr key={u.user_id}>
              <td className="border border-slate-300 px-2 py-1.5 font-bold num-en">{u.user_id}</td>
              <td className="border border-slate-300 px-2 py-1.5">{u.full_name || 'لم يُحدَّث بعد'}</td>
              <td className="border border-slate-300 px-2 py-1.5 num-en">{u.card_number}</td>
              <td className="border border-slate-300 px-2 py-1.5 num-en">{u.phone || '—'}</td>
              <td className="border border-slate-300 px-2 py-1.5 num-en">{formatIqd(u.total_debt)}</td>
              <td className="border border-slate-300 px-2 py-1.5 text-emerald-700 font-bold num-en">{formatIqd(u.total_paid)}</td>
              <td className="border border-slate-300 px-2 py-1.5 text-rose-700 font-bold num-en">{formatIqd(u.remaining_balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
