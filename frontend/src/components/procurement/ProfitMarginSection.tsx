import React, { useState } from 'react';
import { Calculator, CheckCircle2, Layers, Percent, Sparkles } from 'lucide-react';
import { formatIqd, formatNumberEn } from '../../lib/format';

interface ProfitMarginSectionProps {
  defaultProfitPercent: number;
  marginInput: string;
  onChangeMarginInput: (val: string) => void;
  totalProductsCount: number;
  activeProductsCount: number;
  onSaveMargin: (applyToAll: boolean) => Promise<void>;
  onJumpToCatalog: () => void;
}

export const ProfitMarginSection: React.FC<ProfitMarginSectionProps> = ({
  defaultProfitPercent,
  marginInput,
  onChangeMarginInput,
  totalProductsCount,
  activeProductsCount,
  onSaveMargin,
  onJumpToCatalog,
}) => {
  const [sampleBuyPrice, setSampleBuyPrice] = useState('100000');
  const [saving, setSaving] = useState(false);

  const pct = Number(marginInput);
  const safePct = Number.isFinite(pct) && pct >= 0 ? pct : 0;
  const buyNum = Number(sampleBuyPrice);
  const safeBuy = Number.isFinite(buyNum) && buyNum >= 0 ? buyNum : 0;
  const previewSell = Math.round(safeBuy * (1 + safePct / 100));
  const previewProfit = previewSell - Math.round(safeBuy);

  async function triggerSave(applyToAll: boolean) {
    setSaving(true);
    try {
      await onSaveMargin(applyToAll);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Executive Stats Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border-2 border-gold-500/60 bg-navy-950 p-5 text-white shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-300">النسبة الافتراضية المعتمدة حالياً</span>
            <Percent className="h-5 w-5 text-gold-400" />
          </div>
          <div className="mt-2 text-3xl font-black text-gold-400 num-en">{defaultProfitPercent}%</div>
          <p className="mt-1 text-[11px] text-slate-300">تُطبق تلقائياً عند إضافة أي مادة جديدة للكتالوج</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">إجمالي المواد بالكتالوج</span>
            <Layers className="h-5 w-5 text-navy-900" />
          </div>
          <div className="mt-2 text-3xl font-black text-navy-950 num-en">{formatNumberEn(totalProductsCount)}</div>
          <p className="mt-1 text-[11px] text-emerald-700 font-bold num-en">
            {formatNumberEn(activeProductsCount)} مادة متوفرة بالمتجر
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">تعديل هامش لمواد محددة؟</span>
            <Sparkles className="h-5 w-5 text-gold-600" />
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 font-semibold">
            يمكنك اختيار مجموعة مواد معينة فقط وتطبيق هامش ربح مخصص لها عبر التعديل الجماعي في الكتالوج.
          </p>
          <button
            type="button"
            onClick={onJumpToCatalog}
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-navy-950 px-3 py-1.5 text-[11px] font-black text-gold-400 hover:bg-navy-900"
          >
            فتح كتالوج المواد للتحديد الجماعي
          </button>
        </div>
      </div>

      {/* Main Control + Calculator Card */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy-950 text-gold-400">
              <Percent className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-navy-950">تعديل وضبط نسبة هامش الربح</h2>
              <p className="text-xs text-slate-500">تحديث النسبة الافتراضية أو تعميمها على جميع مواد الكتالوج</p>
            </div>
          </div>

          <div className="space-y-3">
            <label className="block text-xs font-black text-navy-950">نسبة الربح المطلوبة (%)</label>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="number"
                dir="ltr"
                step="0.5"
                min={0}
                max={300}
                value={marginInput}
                onChange={(e) => onChangeMarginInput(e.target.value)}
                className="w-32 rounded-xl border-2 border-slate-300 px-3.5 py-2.5 text-base font-black text-navy-950 num-en focus:border-gold-500 focus:outline-none"
              />
              <span className="text-base font-black text-slate-600">%</span>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {[5, 10, 12, 15, 20, 25, 30].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeMarginInput(String(preset))}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-black num-en transition ${
                    Number(marginInput) === preset
                      ? 'border-navy-950 bg-navy-950 text-gold-400'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-gold-400 hover:bg-amber-50/40'
                  }`}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={saving}
              onClick={() => void triggerSave(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-navy-950 px-5 py-2.5 text-xs font-black text-gold-400 hover:bg-navy-900 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              حفظ النسبة الافتراضية فقط
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void triggerSave(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 px-5 py-2.5 text-xs font-black text-navy-950 shadow-sm hover:brightness-105 disabled:opacity-60"
            >
              تطبيق النسبة على كافة المواد ({formatNumberEn(totalProductsCount)})
            </button>
          </div>
        </div>

        {/* Live Margin Calculator Preview */}
        <div className="rounded-2xl border border-gold-400/50 bg-amber-50/30 p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 border-b border-gold-200 pb-3">
            <Calculator className="h-5 w-5 text-gold-600" />
            <div>
              <h3 className="text-base font-black text-navy-950">حاسبة المعاينة الفورية للسعر</h3>
              <p className="text-xs text-slate-600">اختبر تأثير نسبة الربح ({safePct}%) على أي سعر شراء</p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-navy-950 mb-1">سعر شراء افتراضي (د.ع)</label>
            <input
              type="number"
              dir="ltr"
              min={0}
              value={sampleBuyPrice}
              onChange={(e) => setSampleBuyPrice(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-black num-en"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-[11px] font-bold text-slate-500">سعر البيع للمشتري</div>
              <div className="mt-1 text-base font-black text-navy-950 num-en">{formatIqd(previewSell)}</div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
              <div className="text-[11px] font-bold text-emerald-700">صافي الربح الصافي</div>
              <div className="mt-1 text-base font-black text-emerald-800 num-en">{formatIqd(previewProfit)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
