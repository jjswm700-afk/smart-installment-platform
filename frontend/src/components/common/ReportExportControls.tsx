import React from 'react';
import { FileSpreadsheet, Printer, RotateCcw, Search } from 'lucide-react';
import { formatNumberEn } from '../../lib/format';

export interface SelectFilterConfig {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}

interface ReportExportControlsProps {
  title: string;
  subtitle?: string;
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  dateFrom?: string;
  onDateFromChange?: (value: string) => void;
  dateTo?: string;
  onDateToChange?: (value: string) => void;
  selectFilter?: SelectFilterConfig;
  secondSelectFilter?: SelectFilterConfig;
  totalCount: number;
  onExportPdf: () => void;
  onExportExcel: () => void;
  onResetFilters?: () => void;
  disabled?: boolean;
}

export const ReportExportControls: React.FC<ReportExportControlsProps> = ({
  title,
  subtitle,
  search,
  onSearchChange,
  searchPlaceholder = 'بحث في السجل أو الملاحظات...',
  dateFrom,
  onDateFromChange,
  dateTo,
  onDateToChange,
  selectFilter,
  secondSelectFilter,
  totalCount,
  onExportPdf,
  onExportExcel,
  onResetFilters,
  disabled = false,
}) => {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-black text-navy-950">{title}</h3>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700 num-en">
              {formatNumberEn(totalCount)} سجل
            </span>
          </div>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={onExportPdf}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-950 px-3.5 py-2 text-xs font-black text-gold-400 shadow-sm hover:bg-navy-900 disabled:opacity-50"
          >
            <Printer className="h-4 w-4" />
            تصدير PDF
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={onExportExcel}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-black text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            تصدير Excel (.xlsx)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {onSearchChange && (
          <div className="relative lg:col-span-2">
            <Search className="absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search ?? ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full rounded-xl border border-slate-300 py-2 pr-9 pl-3 text-xs focus:border-gold-500 focus:outline-none"
            />
          </div>
        )}

        {onDateFromChange && (
          <div>
            <input
              type="date"
              aria-label="من تاريخ"
              value={dateFrom ?? ''}
              onChange={(e) => onDateFromChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs num-en focus:border-gold-500 focus:outline-none"
              title="من تاريخ"
            />
          </div>
        )}

        {onDateToChange && (
          <div>
            <input
              type="date"
              aria-label="إلى تاريخ"
              value={dateTo ?? ''}
              onChange={(e) => onDateToChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs num-en focus:border-gold-500 focus:outline-none"
              title="إلى تاريخ"
            />
          </div>
        )}

        {selectFilter && (
          <div>
            <select
              aria-label={selectFilter.label}
              value={selectFilter.value}
              onChange={(e) => selectFilter.onChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold focus:border-gold-500 focus:outline-none"
            >
              {selectFilter.options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {secondSelectFilter && (
          <div>
            <select
              aria-label={secondSelectFilter.label}
              value={secondSelectFilter.value}
              onChange={(e) => secondSelectFilter.onChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold focus:border-gold-500 focus:outline-none"
            >
              {secondSelectFilter.options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {onResetFilters && (
          <div className="flex items-center">
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              إعادة ضبط الفلاتر
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
