import React from 'react';
import { formatDateTimeEn } from '../../lib/format';

export interface PrintReportPayload {
  title: string;
  subtitle?: string;
  printedBy?: string;
  meta?: Array<{ label: string; value: string }>;
  kpis?: Array<{ label: string; value: string }>;
  columns: string[];
  rows: Array<Array<string | number>>;
  emptyText?: string;
  footerNote?: string;
}

interface PrintableReportSheetProps {
  report: PrintReportPayload | null;
}

/**
 * Universal A4 Arabic RTL printable report sheet (rendered outside PortalLayout/.no-print).
 */
export const PrintableReportSheet: React.FC<PrintableReportSheetProps> = ({ report }) => {
  if (!report) return null;

  return (
    <div dir="rtl" className="print-only hidden p-6 text-slate-900 bg-white">
      <div className="border-b-2 border-navy-950 pb-4 mb-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <img
            src={`${import.meta.env.BASE_URL}logo.png`}
            alt="المنصة الإلكترونية"
            className="h-14 w-14 rounded-full border border-gold-500 p-0.5 object-contain bg-white"
          />
          <div>
            <h1 className="text-xl font-black text-navy-950">المنصة الإلكترونية</h1>
            <p className="text-sm font-extrabold text-gold-700 mt-0.5">{report.title}</p>
            {report.subtitle && <p className="text-xs text-slate-600 mt-0.5">{report.subtitle}</p>}
          </div>
        </div>

        <div className="text-left text-xs text-slate-600 space-y-1">
          <p className="num-en font-bold">تاريخ الطباعة: {formatDateTimeEn(new Date())}</p>
          {report.printedBy && <p>المستخدم: {report.printedBy}</p>}
        </div>
      </div>

      {report.meta && report.meta.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mb-4 rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs">
          {report.meta.map((m, idx) => (
            <div key={idx}>
              <span className="text-slate-500">{m.label}: </span>
              <strong className="text-navy-950 num-en">{m.value}</strong>
            </div>
          ))}
        </div>
      )}

      {report.kpis && report.kpis.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-5">
          {report.kpis.map((k, idx) => (
            <div key={idx} className="rounded-lg border border-slate-300 p-2.5 bg-white">
              <div className="text-[11px] font-bold text-slate-500">{k.label}</div>
              <div className="text-sm font-black text-navy-950 num-en mt-1">{k.value}</div>
            </div>
          ))}
        </div>
      )}

      <table className="w-full text-xs border-collapse border border-slate-400">
        <thead>
          <tr className="bg-navy-950 text-white">
            {report.columns.map((col, idx) => (
              <th key={idx} className="border border-slate-400 px-2.5 py-2 text-right font-extrabold">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.rows.length === 0 ? (
            <tr>
              <td colSpan={report.columns.length} className="border border-slate-300 p-4 text-center text-slate-500">
                {report.emptyText || 'لا توجد سجلات مطابقة للفلاتر المحددة.'}
              </td>
            </tr>
          ) : (
            report.rows.map((row, rIdx) => (
              <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                {row.map((cell, cIdx) => (
                  <td key={cIdx} className="border border-slate-300 px-2.5 py-1.5 text-right num-en align-top">
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>

      <div className="mt-6 pt-3 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>{report.footerNote || 'مستند صادر رسمياً من نظام المنصة الإلكترونية للتقسيط الذكي'}</span>
        <span>الختم / الاعتماد: _______________________</span>
      </div>
    </div>
  );
};
