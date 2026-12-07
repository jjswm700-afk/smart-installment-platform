import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckSquare,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Filter,
  PackagePlus,
  Search,
  SlidersHorizontal,
  Store,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatIqd, formatNumberEn } from '../../lib/format';
import type { Category, Product, Shop, Subcategory } from '../../types';

interface CatalogSectionProps {
  products: Product[];
  categories: Category[];
  subcategories: Subcategory[];
  shops: Shop[];
  selectedProductIds: string[];
  onChangeSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  importingExcel: boolean;
  importingBundle: boolean;
  onImportExcel: (file: File | undefined) => Promise<void>;
  onImportWithImages: (file: File | undefined) => Promise<void>;
  onDownloadBundle: () => Promise<void>;
  onDownloadTemplate: () => Promise<void>;
  onStartAddProduct: () => void;
  onStartEditProduct: (p: Product) => void;
  onRequestDeleteProduct: (p: Product) => void;
  onOpenShopDetails: (p: Product) => void;
  onOpenBulkEdit: () => void;
  onOpenBulkDelete: () => void;
}

type SortKey = 'latest' | 'price_asc' | 'price_desc' | 'profit_desc' | 'title_asc';

export const CatalogSection: React.FC<CatalogSectionProps> = ({
  products,
  categories,
  subcategories,
  shops,
  selectedProductIds,
  onChangeSelectedIds,
  importingExcel,
  importingBundle,
  onImportExcel,
  onImportWithImages,
  onDownloadBundle,
  onDownloadTemplate,
  onStartAddProduct,
  onStartEditProduct,
  onRequestDeleteProduct,
  onOpenShopDetails,
  onOpenBulkEdit,
  onOpenBulkDelete,
}) => {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [subcatFilter, setSubcatFilter] = useState('');
  const [shopFilter, setShopFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'active' | 'hidden'>('');
  const [sortBy, setSortBy] = useState<SortKey>('latest');

  const excelInputRef = useRef<HTMLInputElement>(null);
  const bundleInputRef = useRef<HTMLInputElement>(null);

  const availableSubcategories = useMemo(() => {
    if (catFilter) {
      return subcategories.filter((s) => s.category_id === catFilter);
    }
    return subcategories;
  }, [subcategories, catFilter]);

  const catNameMap = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (catFilter && p.category_id !== catFilter) return false;
      if (subcatFilter && p.subcategory_id !== subcatFilter) return false;
      if (shopFilter === '__NONE__' && p.shop_id) return false;
      if (shopFilter && shopFilter !== '__NONE__' && p.shop_id !== shopFilter) return false;
      if (statusFilter === 'active' && p.is_active === false) return false;
      if (statusFilter === 'hidden' && p.is_active !== false) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.details || '').toLowerCase().includes(q) ||
        p.category_name.toLowerCase().includes(q) ||
        p.subcategory_name.toLowerCase().includes(q) ||
        (p.shop_name || '').toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });

    if (sortBy === 'latest') return list;
    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return a.sell_price - b.sell_price;
      if (sortBy === 'price_desc') return b.sell_price - a.sell_price;
      if (sortBy === 'profit_desc') {
        const pA = a.sell_price - (a.purchase_price ?? 0);
        const pB = b.sell_price - (b.purchase_price ?? 0);
        return pB - pA;
      }
      return a.title.localeCompare(b.title, 'ar');
    });
  }, [products, search, catFilter, subcatFilter, shopFilter, statusFilter, sortBy]);

  const activeFiltersCount =
    (search.trim() ? 1 : 0) +
    (catFilter ? 1 : 0) +
    (subcatFilter ? 1 : 0) +
    (shopFilter ? 1 : 0) +
    (statusFilter ? 1 : 0) +
    (sortBy !== 'latest' ? 1 : 0);

  const allVisibleSelected =
    filteredCatalog.length > 0 && filteredCatalog.every((p) => selectedProductIds.includes(p.id));

  function toggleSelectAllVisible() {
    if (allVisibleSelected) {
      const visibleIds = new Set(filteredCatalog.map((p) => p.id));
      onChangeSelectedIds((prev) => prev.filter((id) => !visibleIds.has(id)));
    } else {
      const merged = new Set([...selectedProductIds, ...filteredCatalog.map((p) => p.id)]);
      onChangeSelectedIds(Array.from(merged));
    }
  }

  function selectAllFilteredOnly() {
    onChangeSelectedIds(filteredCatalog.map((p) => p.id));
  }

  function toggleProductSelection(id: string) {
    onChangeSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function resetAllFilters() {
    setSearch('');
    setCatFilter('');
    setSubcatFilter('');
    setShopFilter('');
    setStatusFilter('');
    setSortBy('latest');
  }

  return (
    <div className="space-y-4">
      {/* Top Action & Excel/ZIP Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-black text-navy-950">كتالوج المواد الكامل</h2>
            <span className="rounded-full bg-navy-950 px-3 py-0.5 text-xs font-black text-gold-400 num-en">
              {formatNumberEn(filteredCatalog.length)} من {formatNumberEn(products.length)} مادة
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            فلترة متقدمة حسب التصنيف الأول والثاني والمحل والتوفر، مع إمكانية التعديل الجماعي بضغطة واحدة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onStartAddProduct}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 px-4 py-2 text-xs font-black text-navy-950 shadow-sm hover:brightness-105"
          >
            <PackagePlus className="h-4 w-4" />
            إضافة مادة جديدة
          </button>

          <button
            type="button"
            onClick={() => void onDownloadBundle()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-950 px-3.5 py-2 text-xs font-bold text-gold-400 hover:bg-navy-900"
          >
            <Archive className="h-3.5 w-3.5" />
            تصدير مع الصور
          </button>

          <button
            type="button"
            disabled={importingBundle}
            onClick={() => bundleInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            <Upload className="h-3.5 w-3.5" />
            {importingBundle ? 'جاري الاستيراد...' : 'استيراد مع الصور'}
          </button>

          <button
            type="button"
            onClick={() => void onDownloadTemplate()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-navy-950 hover:bg-slate-100"
            title="تحميل نموذج Excel الجاهز"
          >
            <Download className="h-3.5 w-3.5 text-gold-600" />
            قالب Excel
          </button>

          <button
            type="button"
            disabled={importingExcel}
            onClick={() => excelInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {importingExcel ? 'استيراد...' : 'استيراد Excel'}
          </button>

          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              void onImportExcel(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <input
            ref={bundleInputRef}
            type="file"
            accept=".zip,.xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              void onImportWithImages(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Executive Filter Toolbar */}
      <div className="rounded-2xl border border-gold-400/50 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-black text-navy-950">
            <Filter className="h-4 w-4 text-gold-600" />
            <span>شريط الفلترة والبحث المتقدم</span>
            {activeFiltersCount > 0 && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-800 num-en">
                {formatNumberEn(activeFiltersCount)} فلاتر مفعّلة
              </span>
            )}
          </div>
          {activeFiltersCount > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
            >
              <X className="h-3.5 w-3.5" />
              مسح الفلاتر
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          {/* 1. Search */}
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="absolute right-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث اسم / محل / رقم..."
              className="w-full rounded-xl border border-slate-300 py-2 pr-8 pl-7 text-xs focus:border-gold-500 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="مسح البحث"
                className="absolute left-2 top-2.5 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* 2. Category 1 */}
          <select
            aria-label="فلترة حسب الصنف الأول"
            value={catFilter}
            onChange={(e) => {
              setCatFilter(e.target.value);
              setSubcatFilter('');
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-navy-950"
          >
            <option value="">كل الأصناف (الأول)</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {/* 3. Category 2 (Cascading Subcategory) */}
          <select
            aria-label="فلترة حسب الصنف الثاني"
            value={subcatFilter}
            onChange={(e) => setSubcatFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-navy-950"
          >
            <option value="">كل الأصناف الفرعية (الثاني)</option>
            {availableSubcategories.map((s) => (
              <option key={s.id} value={s.id}>
                {catFilter ? s.name : `${catNameMap.get(s.category_id) || ''} / ${s.name}`}
              </option>
            ))}
          </select>

          {/* 4. Shop */}
          <select
            aria-label="فلترة حسب المحل"
            value={shopFilter}
            onChange={(e) => setShopFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-navy-950"
          >
            <option value="">كل المحلات</option>
            <option value="__NONE__">مخزون المنصة الرئيسي</option>
            {shops.map((sh) => (
              <option key={sh.id} value={sh.id}>
                {sh.shop_name}
              </option>
            ))}
          </select>

          {/* 5. Availability */}
          <select
            aria-label="فلترة حسب التوفر"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-navy-950"
          >
            <option value="">كل الحالات (متوفر / مخفي)</option>
            <option value="active">متوفرة بالمتجر فقط</option>
            <option value="hidden">مخفية عن المتجر فقط</option>
          </select>

          {/* 6. Sort */}
          <select
            aria-label="ترتيب المواد"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-navy-950"
          >
            <option value="latest">الترتيب: الأحدث إضافة</option>
            <option value="price_asc">السعر: الأقل أولاً</option>
            <option value="price_desc">السعر: الأعلى أولاً</option>
            <option value="profit_desc">صافي الربح: الأعلى أولاً</option>
            <option value="title_asc">الاسم: أبجدي أ-ي</option>
          </select>
        </div>
      </div>

      {/* Prominent Multi-Select Bulk Action Bar */}
      {selectedProductIds.length > 0 ? (
        <div className="sticky top-[76px] z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-gold-400 bg-navy-950 px-4 py-3 text-white shadow-xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-gold-500 px-3 py-1.5 text-xs font-black text-navy-950 num-en">
              <CheckSquare className="h-4 w-4" />
              تم تحديد {formatNumberEn(selectedProductIds.length)} مادة
            </span>
            {filteredCatalog.length > selectedProductIds.length && (
              <button
                type="button"
                onClick={selectAllFilteredOnly}
                className="rounded-lg border border-white/20 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-navy-800"
              >
                تحديد جميع نتائج البحث ({formatNumberEn(filteredCatalog.length)})
              </button>
            )}
            <button
              type="button"
              onClick={() => onChangeSelectedIds([])}
              className="rounded-lg border border-white/20 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-navy-800"
            >
              إلغاء التحديد
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenBulkEdit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 px-4 py-2 text-xs font-black text-navy-950 shadow-md hover:brightness-105"
            >
              <SlidersHorizontal className="h-4 w-4" />
              تعديل جماعي بضغطة واحدة
            </button>
            <button
              type="button"
              onClick={onOpenBulkDelete}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-black text-white hover:bg-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              حذف المحدد
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-[11px] font-bold text-slate-600">
          <span>
            تلميح: حدد مادة أو عدة مواد من مربعات الاختيار في الجدول لتعديل المحل أو الصنف الأول/الثاني أو السعر بضغطة واحدة.
          </span>
          {filteredCatalog.length > 0 && (
            <button
              type="button"
              onClick={selectAllFilteredOnly}
              className="text-navy-950 font-black hover:text-gold-600 transition"
            >
              تحديد جميع النتائج الظاهرة ({formatNumberEn(filteredCatalog.length)})
            </button>
          )}
        </div>
      )}

      {/* Full Catalog Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm overflow-x-auto">
        {filteredCatalog.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <p className="text-sm font-bold text-slate-500">لا توجد مواد مطابقة لمعايير الفلترة الحالية.</p>
            {activeFiltersCount > 0 && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="rounded-xl bg-navy-950 px-4 py-2 text-xs font-bold text-gold-400"
              >
                عرض كافة المواد
              </button>
            )}
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-navy-950 text-white">
                <th className="p-2.5 text-right w-10">
                  <input
                    type="checkbox"
                    aria-label="تحديد الكل"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="rounded text-gold-500"
                  />
                </th>
                <th className="p-2.5 text-right font-bold">الصورة</th>
                <th className="p-2.5 text-right font-bold">المادة والتصنيف والحالة</th>
                <th className="p-2.5 text-right font-bold">اسم المحل</th>
                <th className="p-2.5 text-right font-bold">سعر الشراء</th>
                <th className="p-2.5 text-right font-bold">سعر البيع</th>
                <th className="p-2.5 text-right font-bold">صافي الربح</th>
                <th className="p-2.5 text-right font-bold">الألوان</th>
                <th className="p-2.5 text-right font-bold">إجراء</th>
              </tr>
            </thead>
            <tbody>
              {filteredCatalog.map((p) => {
                const profit = p.sell_price - (p.purchase_price ?? 0);
                const isChecked = selectedProductIds.includes(p.id);
                const isVisibleInStore = p.is_active !== false;
                return (
                  <tr
                    key={p.id}
                    className={`border-b border-slate-100 transition ${
                      isChecked ? 'bg-amber-50/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="p-2.5">
                      <input
                        type="checkbox"
                        aria-label={`تحديد ${p.title}`}
                        checked={isChecked}
                        onChange={() => toggleProductSelection(p.id)}
                        className="rounded text-gold-500"
                      />
                    </td>
                    <td className="p-2.5">
                      <img
                        src={p.image_url}
                        alt={p.title}
                        loading="lazy"
                        className="h-12 w-12 rounded-lg object-cover border border-slate-200"
                      />
                    </td>
                    <td className="p-2.5 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-navy-950">{p.title}</span>
                        {isVisibleInStore ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">
                            <Eye className="h-2.5 w-2.5" />
                            متوفرة
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200">
                            <EyeOff className="h-2.5 w-2.5" />
                            مخفية
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {p.category_name} / {p.subcategory_name}
                      </div>
                    </td>
                    <td className="p-2.5">
                      {p.shop_id && p.shop_name ? (
                        <button
                          type="button"
                          onClick={() => onOpenShopDetails(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-gold-400/60 bg-amber-50 px-2.5 py-1 text-[11px] font-black text-navy-950 hover:bg-gold-100 transition"
                          title="انقر لعرض كافة تفاصيل المحل وموقعه"
                        >
                          <Store className="h-3 w-3 text-gold-600" />
                          <span>{p.shop_name}</span>
                        </button>
                      ) : (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                          مخزون المنصة الرئيسي
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 num-en font-semibold">{formatIqd(p.purchase_price)}</td>
                    <td className="p-2.5 num-en font-black text-navy-950">{formatIqd(p.sell_price)}</td>
                    <td className="p-2.5 num-en font-black text-emerald-700">{formatIqd(profit)}</td>
                    <td className="p-2.5">{Array.isArray(p.colors) ? p.colors.join('، ') : ''}</td>
                    <td className="p-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onStartEditProduct(p)}
                          className="inline-flex items-center gap-1 rounded-lg bg-navy-950 px-3 py-1.5 text-xs font-bold text-gold-400 hover:bg-navy-900"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          تعديل
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestDeleteProduct(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          title="حذف المادة من الكتالوج"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          حذف
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
};
