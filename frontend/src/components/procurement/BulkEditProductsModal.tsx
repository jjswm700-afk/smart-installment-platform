import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FolderTree,
  Palette,
  Percent,
  SlidersHorizontal,
  Store,
  X,
} from 'lucide-react';
import { formatNumberEn } from '../../lib/format';
import type { Category, Product, Shop, Subcategory, SystemColor } from '../../types';

export interface BulkUpdateProductsPayload {
  ids: string[];
  shopAction: 'keep' | 'assign' | 'clear';
  shopId?: string;
  categoryId?: string;
  subcategoryId?: string;
  isActive?: boolean;
  profitPercent?: number;
  colors?: string[];
}

interface BulkEditProductsModalProps {
  open: boolean;
  selectedProducts: Product[];
  categories: Category[];
  subcategories: Subcategory[];
  shops: Shop[];
  systemColors: SystemColor[];
  defaultProfitPercent: number;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (payload: BulkUpdateProductsPayload) => Promise<void>;
}

export const BulkEditProductsModal: React.FC<BulkEditProductsModalProps> = ({
  open,
  selectedProducts,
  categories,
  subcategories,
  shops,
  systemColors,
  defaultProfitPercent,
  submitting,
  onClose,
  onSubmit,
}) => {
  const [shopAction, setShopAction] = useState<'keep' | 'assign' | 'clear'>('keep');
  const [shopId, setShopId] = useState('');

  const [changeCategory, setChangeCategory] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');

  const [visibilityMode, setVisibilityMode] = useState<'keep' | 'active' | 'hidden'>('keep');

  const [changeMargin, setChangeMargin] = useState(false);
  const [profitInput, setProfitInput] = useState(String(defaultProfitPercent));

  const [changeColors, setChangeColors] = useState(false);
  const [chosenColors, setChosenColors] = useState<string[]>([]);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) return;
    setShopAction('keep');
    setShopId(shops[0]?.id || '');
    setChangeCategory(false);
    const firstCat = categories[0]?.id || '';
    setCategoryId(firstCat);
    setSubcategoryId(subcategories.find((s) => s.category_id === firstCat)?.id || '');
    setVisibilityMode('keep');
    setChangeMargin(false);
    setProfitInput(String(defaultProfitPercent));
    setChangeColors(false);
    setChosenColors(systemColors.length > 0 ? [systemColors[0].name] : ['أسود']);
    setFormError('');
  }, [open, categories, subcategories, shops, systemColors, defaultProfitPercent]);

  const filteredSubs = useMemo(
    () => subcategories.filter((s) => s.category_id === categoryId),
    [subcategories, categoryId],
  );

  if (!open || selectedProducts.length === 0) return null;

  const activeChangesCount =
    (shopAction !== 'keep' ? 1 : 0) +
    (changeCategory ? 1 : 0) +
    (visibilityMode !== 'keep' ? 1 : 0) +
    (changeMargin ? 1 : 0) +
    (changeColors ? 1 : 0);

  function toggleColor(name: string) {
    setChosenColors((prev) => (prev.includes(name) ? prev.filter((c) => c !== name) : [...prev, name]));
  }

  async function handleApply(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');

    if (activeChangesCount === 0) {
      setFormError('يرجى تفعيل حقل واحد على الأقل لتطبيق التعديل الجماعي');
      return;
    }

    if (shopAction === 'assign' && !shopId) {
      setFormError('يرجى اختيار المحل المورّد المطلوب إسناد المواد إليه');
      return;
    }

    if (changeCategory && (!categoryId || !subcategoryId)) {
      setFormError('يرجى تحديد الصنف الأول والصنف الثاني معاً');
      return;
    }

    let parsedProfit: number | undefined;
    if (changeMargin) {
      const n = Number(profitInput);
      if (!Number.isFinite(n) || n < 0 || n > 300) {
        setFormError('يرجى إدخال نسبة ربح صحيحة بين 0% و 300%');
        return;
      }
      parsedProfit = n;
    }

    if (changeColors && chosenColors.length === 0) {
      setFormError('يرجى اختيار لون واحد على الأقل');
      return;
    }

    await onSubmit({
      ids: selectedProducts.map((p) => p.id),
      shopAction,
      shopId: shopAction === 'assign' ? shopId : undefined,
      categoryId: changeCategory ? categoryId : undefined,
      subcategoryId: changeCategory ? subcategoryId : undefined,
      isActive: visibilityMode === 'keep' ? undefined : visibilityMode === 'active',
      profitPercent: parsedProfit,
      colors: changeColors ? chosenColors : undefined,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-edit-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden rounded-2xl border-2 border-gold-500/60 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-navy-950 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold-500/20 text-gold-400 border border-gold-400/30">
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <h3 id="bulk-edit-modal-title" className="text-base font-black text-white">
                تعديل جماعي بضغطة واحدة (<span className="num-en text-gold-400">{formatNumberEn(selectedProducts.length)}</span> مادة)
              </h3>
              <p className="text-[11px] text-slate-300">
                اختر التعديلات المطلوبة أدناه؛ الحقول المحددة على &quot;بدون تغيير&quot; ستبقى كما هي في كل مادة.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-navy-800 hover:text-white transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleApply} className="overflow-y-auto p-5 space-y-4">
          {/* Selected items chips preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-bold text-slate-500 mb-1.5">المواد المختارة للتعديل:</div>
            <div className="flex flex-wrap gap-1.5">
              {selectedProducts.slice(0, 6).map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-navy-950"
                >
                  {p.title}
                </span>
              ))}
              {selectedProducts.length > 6 && (
                <span className="inline-flex items-center rounded-lg bg-navy-950 px-2.5 py-1 text-[11px] font-black text-gold-400 num-en">
                  +{formatNumberEn(selectedProducts.length - 6)} أخرى
                </span>
              )}
            </div>
          </div>

          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700">
              {formError}
            </div>
          )}

          {/* 1. Shop Assignment */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-black text-navy-950">
              <Store className="h-4 w-4 text-gold-600" />
              <span>1. إسناد أو تغيير المحل المورّد</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                { val: 'keep' as const, label: 'بدون تغيير' },
                { val: 'assign' as const, label: 'إضافة إلى محل محدد' },
                { val: 'clear' as const, label: 'مخزون المنصة الرئيسي' },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setShopAction(opt.val)}
                  className={`rounded-xl px-3 py-2 text-xs font-bold transition border ${
                    shopAction === opt.val
                      ? 'border-navy-950 bg-navy-950 text-gold-400 shadow-sm'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {shopAction === 'assign' && (
              <select
                value={shopId}
                onChange={(e) => setShopId(e.target.value)}
                className="w-full rounded-xl border border-gold-400 bg-amber-50/40 px-3 py-2.5 text-xs font-bold text-navy-950"
              >
                {shops.length === 0 ? (
                  <option value="">لا توجد محلات مسجلة بعد</option>
                ) : (
                  shops.map((sh) => (
                    <option key={sh.id} value={sh.id}>
                      {sh.shop_name} — {sh.address}
                    </option>
                  ))
                )}
              </select>
            )}
          </div>

          {/* 2. Categories 1 & 2 */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-navy-950">
                <FolderTree className="h-4 w-4 text-gold-600" />
                <span>2. تغيير التصنيف (الصنف الأول والصنف الثاني)</span>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={changeCategory}
                  onChange={(e) => setChangeCategory(e.target.checked)}
                  className="rounded text-gold-500"
                />
                <span>تفعيل التغيير</span>
              </label>
            </div>
            {changeCategory && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">الصنف الأول (الرئيسي)</label>
                  <select
                    value={categoryId}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setCategoryId(cid);
                      setSubcategoryId(subcategories.find((s) => s.category_id === cid)?.id || '');
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-navy-950"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">الصنف الثاني (الفرعي)</label>
                  <select
                    value={subcategoryId}
                    onChange={(e) => setSubcategoryId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-navy-950"
                  >
                    {filteredSubs.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* 3. Availability / Visibility Status */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-black text-navy-950">
              {visibilityMode === 'hidden' ? (
                <EyeOff className="h-4 w-4 text-rose-600" />
              ) : (
                <Eye className="h-4 w-4 text-emerald-600" />
              )}
              <span>3. حالة التوفر والظهور للمشترين</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                { val: 'keep' as const, label: 'بدون تغيير' },
                { val: 'active' as const, label: 'تفعيل وظهور بالمتجر' },
                { val: 'hidden' as const, label: 'إخفاء عن المشترين' },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setVisibilityMode(opt.val)}
                  className={`rounded-xl px-3 py-2 text-xs font-bold transition border ${
                    visibilityMode === opt.val
                      ? opt.val === 'hidden'
                        ? 'border-rose-600 bg-rose-600 text-white'
                        : opt.val === 'active'
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-navy-950 bg-navy-950 text-gold-400'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 4. Profit Margin % Recalculation */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-navy-950">
                <Percent className="h-4 w-4 text-gold-600" />
                <span>4. إعادة تسعير المواد المحددة حسب هامش ربح (%)</span>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={changeMargin}
                  onChange={(e) => setChangeMargin(e.target.checked)}
                  className="rounded text-gold-500"
                />
                <span>تفعيل التغيير</span>
              </label>
            </div>
            {changeMargin && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    dir="ltr"
                    min={0}
                    max={300}
                    step="0.5"
                    value={profitInput}
                    onChange={(e) => setProfitInput(e.target.value)}
                    className="w-28 rounded-xl border border-slate-300 px-3 py-2 text-xs font-black num-en"
                  />
                  <span className="text-xs font-black text-slate-600">%</span>
                  {[10, 15, 20, 25, 30].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setProfitInput(String(preset))}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-black num-en transition ${
                        Number(profitInput) === preset
                          ? 'border-gold-500 bg-amber-50 text-navy-950'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500">
                  يُحسب سعر البيع الجديد تلقائياً لكل مادة محددة من سعر شرائها (`سعر الشراء × (1 + النسبة)`).
                </p>
              </div>
            )}
          </div>

          {/* 5. Colors Override */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-navy-950">
                <Palette className="h-4 w-4 text-gold-600" />
                <span>5. توحيد الألوان المتوفرة للمواد المحددة</span>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={changeColors}
                  onChange={(e) => setChangeColors(e.target.checked)}
                  className="rounded text-gold-500"
                />
                <span>تفعيل التغيير</span>
              </label>
            </div>
            {changeColors && (
              <div className="flex flex-wrap gap-1.5">
                {systemColors.map((col) => {
                  const active = chosenColors.includes(col.name);
                  return (
                    <button
                      key={col.name}
                      type="button"
                      onClick={() => toggleColor(col.name)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                        active
                          ? 'border-navy-950 bg-navy-950 text-gold-400'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {col.hex_code && (
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-white/40"
                          style={{ backgroundColor: col.hex_code }}
                        />
                      )}
                      <span>{col.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Modal Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div className="text-xs font-bold text-slate-600">
              {activeChangesCount > 0 ? (
                <span className="text-emerald-700">
                  سيتم تطبيق <span className="num-en font-black">{activeChangesCount}</span> تعديل على{' '}
                  <span className="num-en font-black">{formatNumberEn(selectedProducts.length)}</span> مادة
                </span>
              ) : (
                <span>اختر حقلاً واحداً على الأقل للتطبيق</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting || activeChangesCount === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 px-5 py-2.5 text-xs font-black text-navy-950 shadow-md hover:brightness-105 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting
                  ? 'جاري التطبيق...'
                  : `تطبيق التعديلات بضغطة واحدة (${formatNumberEn(selectedProducts.length)})`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
