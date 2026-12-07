import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  MapPin,
  Plus,
  Search,
  Store,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../../lib/api';
import { formatNumberEn } from '../../lib/format';
import type { Shop } from '../../types';
import { ShopDetailsModal, buildShopMapHref } from './ShopDetailsModal';
import { MapLocationPickerModal } from './MapLocationPickerModal';

interface ShopsManagementSectionProps {
  shops: Shop[];
  onReload: () => Promise<void>;
  onToast: (type: 'ok' | 'err', text: string) => void;
}

export const ShopsManagementSection: React.FC<ShopsManagementSectionProps> = ({
  shops,
  onReload,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [editingShopId, setEditingShopId] = useState<string | null>(null);
  const [shopName, setShopName] = useState('');
  const [phone1, setPhone1] = useState('');
  const [phone2, setPhone2] = useState('');
  const [address, setAddress] = useState('');
  const [locationUrl, setLocationUrl] = useState('');
  const [savingShop, setSavingShop] = useState(false);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [previewShop, setPreviewShop] = useState<Shop | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [shopsToDelete, setShopsToDelete] = useState<Shop[]>([]);
  const [deletingShops, setDeletingShops] = useState(false);

  const excelInputRef = useRef<HTMLInputElement>(null);
  const [importingExcel, setImportingExcel] = useState(false);

  const filteredShops = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return shops;
    return shops.filter(
      (s) =>
        s.shop_name.toLowerCase().includes(q) ||
        s.phone1.includes(q) ||
        (s.phone2 || '').includes(q) ||
        s.address.toLowerCase().includes(q),
    );
  }, [shops, search]);

  const allVisibleSelected =
    filteredShops.length > 0 && filteredShops.every((s) => selectedIds.includes(s.id));

  function toggleSelectAll() {
    if (allVisibleSelected) {
      const visibleSet = new Set(filteredShops.map((s) => s.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filteredShops.map((s) => s.id)]);
      setSelectedIds(Array.from(merged));
    }
  }

  function toggleShopSelection(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function resetForm() {
    setEditingShopId(null);
    setShopName('');
    setPhone1('');
    setPhone2('');
    setAddress('');
    setLocationUrl('');
  }

  function startEditShop(sh: Shop) {
    setEditingShopId(sh.id);
    setShopName(sh.shop_name);
    setPhone1(sh.phone1);
    setPhone2(sh.phone2 || '');
    setAddress(sh.address);
    setLocationUrl(sh.location_url || '');
  }

  async function handleSubmitShop(e: React.FormEvent) {
    e.preventDefault();
    setSavingShop(true);
    try {
      const payload = {
        shopName: shopName.trim(),
        phone1: phone1.trim(),
        phone2: phone2.trim() || null,
        address: address.trim(),
        locationUrl: locationUrl.trim() || null,
      };
      if (editingShopId) {
        await apiRequest(`/api/procurement/shops/${editingShopId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('ok', `تم تعديل بيانات المحل "${payload.shopName}" بنجاح`);
      } else {
        await apiRequest('/api/procurement/shops', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('ok', `تمت إضافة المحل "${payload.shopName}" بنجاح`);
      }
      resetForm();
      await onReload();
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : 'تعذر حفظ بيانات المحل');
    } finally {
      setSavingShop(false);
    }
  }

  async function handleConfirmDeleteShops() {
    if (shopsToDelete.length === 0) return;
    setDeletingShops(true);
    try {
      const ids = shopsToDelete.map((s) => s.id);
      const res =
        ids.length === 1
          ? await apiRequest<{ cascadeDeletedProductsCount: number }>(`/api/procurement/shops/${ids[0]}`, {
              method: 'DELETE',
            })
          : await apiRequest<{ cascadeDeletedProductsCount: number }>('/api/procurement/shops/bulk-delete', {
              method: 'POST',
              body: JSON.stringify({ ids }),
            });

      setShopsToDelete([]);
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      if (editingShopId && ids.includes(editingShopId)) {
        resetForm();
      }
      await onReload();
      onToast(
        'ok',
        `تم حذف ${ids.length} محل، وحُذفت ${res.cascadeDeletedProductsCount} مادة مرتبطة به تلقائياً`,
      );
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : 'تعذر حذف المحل');
    } finally {
      setDeletingShops(false);
    }
  }

  async function handleImportShopsExcel(file: File | undefined) {
    if (!file) return;
    setImportingExcel(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<{ importedCount: number; skippedCount: number; errors: string[] }>(
        '/api/procurement/shops/import-excel',
        { method: 'POST', body: fd },
      );
      await onReload();
      onToast(
        'ok',
        `تم استيراد ${res.importedCount} محل بنجاح` +
          (res.skippedCount > 0 ? ` (تم تخطي ${res.skippedCount} صفوف)` : ''),
      );
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : 'تعذر استيراد جدول المحلات');
    } finally {
      setImportingExcel(false);
    }
  }

  const cascadeCountForModal = shopsToDelete.reduce(
    (sum, s) => sum + Number(s.products_count ?? 0),
    0,
  );

  return (
    <div className="space-y-6">
      {/* Add / Edit Shop Form + Excel Tools */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <form
          onSubmit={handleSubmitShop}
          className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Store className="h-5 w-5 text-gold-500" />
              <h2 className="text-base font-black text-navy-950">
                {editingShopId ? `تعديل بيانات المحل (${editingShopId})` : 'إضافة محل مورّد جديد'}
              </h2>
            </div>
            {editingShopId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
                إلغاء التعديل
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-navy-950 mb-1">اسم المحل *</label>
              <input
                type="text"
                required
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="مثال: معرض النخيل للأجهزة الكهربائية"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">رقم الهاتف 1 *</label>
              <input
                type="text"
                dir="ltr"
                required
                value={phone1}
                onChange={(e) => setPhone1(e.target.value)}
                placeholder="07701234567"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold num-en"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">رقم الهاتف 2 (اختياري)</label>
              <input
                type="text"
                dir="ltr"
                value={phone2}
                onChange={(e) => setPhone2(e.target.value)}
                placeholder="07801234567"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold num-en"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">العنوان *</label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="بغداد - الكرادة داخل - قرب ساحة كهرمانة"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">الموقع (من الخرائط أو رابط Google Maps)</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  dir="ltr"
                  value={locationUrl}
                  onChange={(e) => setLocationUrl(e.target.value)}
                  placeholder="https://maps.google.com/?q=33.3152,44.4361"
                  className="flex-1 min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-xs num-en focus:border-gold-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setMapPickerOpen(true)}
                  title={locationUrl.trim() ? 'رؤية الموقع أو تعديله من الخرائط' : 'إضافة الموقع من الخرائط'}
                  aria-label="إضافة أو رؤية الموقع من الخرائط"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-navy-950 px-3 py-2.5 text-xs font-black text-gold-400 shadow-sm hover:bg-navy-900 shrink-0 transition"
                >
                  <MapPin className="h-4 w-4" />
                  <span>{locationUrl.trim() ? 'الخريطة' : 'من الخرائط'}</span>
                </button>
                {buildShopMapHref(locationUrl) && (
                  <a
                    href={buildShopMapHref(locationUrl)!}
                    target="_blank"
                    rel="noreferrer"
                    title="رؤية الموقع في خرائط جوجل"
                    aria-label="فتح الموقع في خرائط جوجل"
                    className="inline-flex items-center justify-center rounded-xl border border-sky-200 bg-sky-50 p-2.5 text-sky-700 hover:bg-sky-100 shrink-0"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={savingShop}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 px-6 py-2.5 text-xs font-black text-navy-950 shadow-sm hover:brightness-105 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {savingShop ? 'جاري الحفظ...' : editingShopId ? 'حفظ تعديلات المحل' : 'إضافة المحل للجدول'}
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
              <h3 className="text-base font-black text-navy-950">تصدير واستيراد جدول المحلات</h3>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              الأعمدة الخمسة المعتمدة: <strong>اسم المحل | رقم الهاتف 1 | رقم الهاتف 2 | العنوان | الموقع</strong>.
            </p>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => void downloadAuthenticatedFile('/api/procurement/shops/export-excel', 'shops-export.xlsx')}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-navy-950 px-4 py-2.5 text-xs font-black text-gold-400 hover:bg-navy-900"
            >
              <Download className="h-4 w-4" />
              تصدير جدول المحلات (Excel)
            </button>
            <button
              type="button"
              onClick={() => void downloadAuthenticatedFile('/api/procurement/shops/excel-template', 'shops-template.xlsx')}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-bold text-navy-950 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5 text-gold-600" />
              تحميل قالب Excel فارغ
            </button>
            <button
              type="button"
              disabled={importingExcel}
              onClick={() => excelInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-black text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <Upload className="h-4 w-4" />
              {importingExcel ? 'جاري الاستيراد...' : 'استيراد جدول المحلات (Excel)'}
            </button>
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                void handleImportShopsExcel(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
        </div>
      </div>

      {/* Shops Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-black text-navy-950">
              جدول المحلات المسجلة (<span className="num-en">{formatNumberEn(shops.length)}</span>)
            </h2>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setShopsToDelete(shops.filter((s) => selectedIds.includes(s.id)))}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-black text-white shadow-sm hover:bg-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                حذف المحلات المحددة ({formatNumberEn(selectedIds.length)})
              </button>
            )}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم المحل، الهاتف، العنوان..."
              className="w-full rounded-xl border border-slate-300 py-2 pr-9 pl-3 text-xs"
            />
          </div>
        </div>

        {filteredShops.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-8 text-center text-sm font-bold text-slate-500">
            لا توجد محلات مسجلة بعد. يمكنك إضافة محل جديد أو استيراد جدول المحلات من Excel.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-navy-950 text-white">
                  <th className="p-3 text-right w-10">
                    <input
                      type="checkbox"
                      aria-label="تحديد الكل"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      className="rounded text-gold-500"
                    />
                  </th>
                  <th className="p-3 text-right font-bold">اسم المحل</th>
                  <th className="p-3 text-right font-bold">رقم الهاتف 1</th>
                  <th className="p-3 text-right font-bold">رقم الهاتف 2</th>
                  <th className="p-3 text-right font-bold">العنوان</th>
                  <th className="p-3 text-right font-bold">الموقع</th>
                  <th className="p-3 text-right font-bold">المواد</th>
                  <th className="p-3 text-right font-bold">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {filteredShops.map((sh) => {
                  const mapHref = buildShopMapHref(sh.location_url);
                  const checked = selectedIds.includes(sh.id);
                  return (
                    <tr key={sh.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={`تحديد ${sh.shop_name}`}
                          checked={checked}
                          onChange={() => toggleShopSelection(sh.id)}
                          className="rounded text-gold-500"
                        />
                      </td>
                      <td className="p-3 font-black text-navy-950">{sh.shop_name}</td>
                      <td className="p-3 num-en font-bold">{sh.phone1}</td>
                      <td className="p-3 num-en text-slate-600">{sh.phone2 || '—'}</td>
                      <td className="p-3 text-slate-700">{sh.address}</td>
                      <td className="p-3">
                        {mapHref ? (
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewShop(sh)}
                              className="inline-flex items-center gap-1 rounded-lg bg-navy-950 px-2.5 py-1 text-[11px] font-bold text-gold-400 hover:bg-navy-900"
                              title="معاينة موقع المحل على الخريطة داخل المنصة"
                            >
                              <Eye className="h-3 w-3" />
                              رؤية الخريطة
                            </button>
                            <a
                              href={mapHref}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-sky-50 border border-sky-200 px-2 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-100"
                              title="فتح في خرائط جوجل"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEditShop(sh)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-500 hover:text-navy-950"
                          >
                            <MapPin className="h-3 w-3" />
                            تحديد موقع
                          </button>
                        )}
                      </td>
                      <td className="p-3">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-black text-navy-950 num-en">
                          {formatNumberEn(sh.products_count ?? 0)}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditShop(sh)}
                            className="inline-flex items-center gap-1 rounded-lg bg-navy-950 px-2.5 py-1.5 text-xs font-bold text-gold-400 hover:bg-navy-900"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => setShopsToDelete([sh])}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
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
          </div>
        )}
      </section>

      {/* Cascade Delete Confirmation Modal */}
      {shopsToDelete.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border-2 border-rose-500 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-rose-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-base font-black text-rose-800">تأكيد حذف المحل والمواد المرتبطة</h4>
                  <p className="text-[11px] font-bold text-slate-500">حذف متسلسل (ON DELETE CASCADE)</p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingShops}
                onClick={() => setShopsToDelete([])}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1 max-h-32 overflow-y-auto">
              {shopsToDelete.map((s) => (
                <div key={s.id} className="font-bold text-navy-950">
                  • {s.shop_name} (<span className="num-en text-rose-700">{s.products_count ?? 0} مادة</span>)
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-bold leading-relaxed text-rose-800">
              تنبيه: عند حذف {shopsToDelete.length > 1 ? 'هذه المحلات' : 'هذا المحل'}، سيتم حذف{' '}
              <span className="num-en font-black underline">{formatNumberEn(cascadeCountForModal)}</span> مادة مرتبطة{' '}
              {shopsToDelete.length > 1 ? 'بها' : 'به'} تلقائياً من الكتالوج! (تبقى الطلبات والفواتير السابقة محفوظة بأمان).
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingShops}
                onClick={() => setShopsToDelete([])}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={deletingShops}
                onClick={() => void handleConfirmDeleteShops()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-5 py-2 text-xs font-black text-white hover:bg-rose-700 disabled:opacity-60"
              >
                <Trash2 className="h-4 w-4" />
                {deletingShops ? 'جاري الحذف المتسلسل...' : 'تأكيد الحذف النهائي'}
              </button>
            </div>
          </div>
        </div>
      )}

      <MapLocationPickerModal
        open={mapPickerOpen}
        initialLocation={locationUrl}
        shopName={shopName.trim()}
        onClose={() => setMapPickerOpen(false)}
        onSelectLocation={(mapsUrl) => setLocationUrl(mapsUrl)}
      />

      <ShopDetailsModal shop={previewShop} onClose={() => setPreviewShop(null)} />
    </div>
  );
};
