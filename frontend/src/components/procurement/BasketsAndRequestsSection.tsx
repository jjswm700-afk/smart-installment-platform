import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  PackageSearch,
  Search,
  ShoppingBasket,
  X,
} from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge';
import { formatDateTimeEn, formatIqd, formatNumberEn } from '../../lib/format';
import type { Category, MissingItemRequest, Order, Subcategory } from '../../types';

export interface FulfillDraft {
  categoryId: string;
  subcategoryId: string;
  purchasePrice: string;
  sellPrice: string;
  colors: string[];
}

interface BasketsAndRequestsSectionProps {
  approvedOrders: Order[];
  missingRequests: MissingItemRequest[];
  categories: Category[];
  subcategories: Subcategory[];
  defaultProfitPercent: number;
  busyBasketId: string | null;
  fulfillDrafts: Record<string, FulfillDraft>;
  onChangeFulfillDraft: (reqId: string, draft: FulfillDraft) => void;
  onFulfillMissing: (req: MissingItemRequest) => Promise<void>;
  onMarkBasketReceived: (orderId: string) => Promise<void>;
  onOpenRejectBasket: (order: Order) => void;
}

function isWaitingProcurement(status: string | null | undefined): boolean {
  const s = (status || '').trim();
  return !s || s === 'بانتظار التوفير' || s === 'بانتظار التجهيز';
}

function displayBasketStatus(status: string | null | undefined): string {
  if (isWaitingProcurement(status)) return 'بانتظار التجهيز';
  return status || 'بانتظار التجهيز';
}

export const BasketsAndRequestsSection: React.FC<BasketsAndRequestsSectionProps> = ({
  approvedOrders,
  missingRequests,
  categories,
  subcategories,
  defaultProfitPercent,
  busyBasketId,
  fulfillDrafts,
  onChangeFulfillDraft,
  onFulfillMissing,
  onMarkBasketReceived,
  onOpenRejectBasket,
}) => {
  const [basketStatusFilter, setBasketStatusFilter] = useState<string>('');
  const [basketSearch, setBasketSearch] = useState('');
  const [missingStatusFilter, setMissingStatusFilter] = useState<'ALL' | 'PENDING' | 'FULFILLED'>('ALL');
  const [subView, setSubView] = useState<'all' | 'baskets' | 'missing'>('all');

  const counts = useMemo(() => {
    let waiting = 0;
    let received = 0;
    let rejected = 0;
    for (const o of approvedOrders) {
      if (isWaitingProcurement(o.procurement_status)) waiting++;
      else if (o.procurement_status === 'تم التجهيز والاستلام') received++;
      else if (o.procurement_status === 'لم يتم التجهيز') rejected++;
    }
    return {
      total: approvedOrders.length,
      waiting,
      received,
      rejected,
    };
  }, [approvedOrders]);

  const filteredBaskets = useMemo(() => {
    const q = basketSearch.trim().toLowerCase();
    return approvedOrders.filter((o) => {
      if (basketStatusFilter === 'WAITING' && !isWaitingProcurement(o.procurement_status)) return false;
      if (
        basketStatusFilter &&
        basketStatusFilter !== 'WAITING' &&
        o.procurement_status !== basketStatusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        o.user_id.toLowerCase().includes(q) ||
        (o.customer_name || '').toLowerCase().includes(q) ||
        (o.customer_phone || '').toLowerCase().includes(q) ||
        (o.card_number || '').toLowerCase().includes(q) ||
        o.items.some((it) => it.title.toLowerCase().includes(q))
      );
    });
  }, [approvedOrders, basketStatusFilter, basketSearch]);

  const pendingMissingCount = useMemo(
    () => missingRequests.filter((m) => m.status === 'بانتظار مسؤول المشتريات').length,
    [missingRequests],
  );

  const filteredMissing = useMemo(() => {
    return missingRequests.filter((m) => {
      const isPending = m.status === 'بانتظار مسؤول المشتريات';
      if (missingStatusFilter === 'PENDING') return isPending;
      if (missingStatusFilter === 'FULFILLED') return !isPending;
      return true;
    });
  }, [missingRequests, missingStatusFilter]);

  return (
    <div className="space-y-6">
      {/* Executive KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => {
            setSubView('baskets');
            setBasketStatusFilter('');
          }}
          className={`rounded-2xl border p-4 text-right transition shadow-sm ${
            subView !== 'missing' && basketStatusFilter === ''
              ? 'border-navy-950 bg-navy-950 text-white'
              : 'border-slate-200 bg-white hover:border-gold-400'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold opacity-80">إجمالي السلات</span>
            <ShoppingBasket className="h-4 w-4 text-gold-400" />
          </div>
          <div className="mt-2 text-2xl font-black num-en">{formatNumberEn(counts.total)}</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubView('baskets');
            setBasketStatusFilter('WAITING');
          }}
          className={`rounded-2xl border p-4 text-right transition shadow-sm ${
            basketStatusFilter === 'WAITING'
              ? 'border-amber-500 bg-amber-50 text-navy-950 ring-2 ring-amber-400/50'
              : 'border-amber-200 bg-white hover:bg-amber-50/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-700">بانتظار التجهيز</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-black text-amber-800 num-en">{formatNumberEn(counts.waiting)}</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubView('baskets');
            setBasketStatusFilter('تم التجهيز والاستلام');
          }}
          className={`rounded-2xl border p-4 text-right transition shadow-sm ${
            basketStatusFilter === 'تم التجهيز والاستلام'
              ? 'border-emerald-500 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-400/50'
              : 'border-emerald-200 bg-white hover:bg-emerald-50/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-700">تم التجهيز والاستلام</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-black text-emerald-800 num-en">{formatNumberEn(counts.received)}</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubView('baskets');
            setBasketStatusFilter('لم يتم التجهيز');
          }}
          className={`rounded-2xl border p-4 text-right transition shadow-sm ${
            basketStatusFilter === 'لم يتم التجهيز'
              ? 'border-rose-500 bg-rose-50 text-rose-950 ring-2 ring-rose-400/50'
              : 'border-rose-200 bg-white hover:bg-rose-50/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-rose-700">لم يتم التجهيز</span>
            <AlertTriangle className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 text-2xl font-black text-rose-800 num-en">{formatNumberEn(counts.rejected)}</div>
        </button>

        <button
          type="button"
          onClick={() => setSubView('missing')}
          className={`col-span-2 sm:col-span-1 rounded-2xl border p-4 text-right transition shadow-sm ${
            subView === 'missing'
              ? 'border-gold-500 bg-amber-50 text-navy-950 ring-2 ring-gold-400/60'
              : 'border-slate-200 bg-white hover:border-gold-400'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-navy-950">طلبات مواد خاصة</span>
            <PackageSearch className="h-4 w-4 text-gold-600" />
          </div>
          <div className="mt-2 text-2xl font-black text-navy-950 num-en">
            {formatNumberEn(pendingMissingCount)}{' '}
            <span className="text-xs font-bold text-slate-500">معلقة</span>
          </div>
        </button>
      </div>

      {/* Quick Sub-view Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-2 text-xs font-black text-navy-950">
          <ClipboardList className="h-4 w-4 text-gold-600" />
          <span>عرض القسم:</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all' as const, label: 'عرض الجميع (السلات + الطلبات الخاصة)' },
            { id: 'baskets' as const, label: `السلات المطلوب توفيرها (${formatNumberEn(counts.total)})` },
            { id: 'missing' as const, label: `طلبات المواد غير الموجودة (${formatNumberEn(missingRequests.length)})` },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSubView(opt.id)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                subView === opt.id
                  ? 'bg-navy-950 text-gold-400 shadow-sm'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* APPROVED BASKETS SECTION */}
      {subView !== 'missing' && (
        <section
          id="approved-baskets-section"
          className="rounded-2xl border-2 border-gold-500/60 bg-white p-5 shadow-sm space-y-4"
        >
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <ShoppingBasket className="h-5 w-5 text-gold-600" />
                <h2 className="text-lg font-black text-navy-950">السلات المطلوب توفيرها</h2>
                <span className="rounded-full bg-navy-950 px-2.5 py-0.5 text-xs font-black text-gold-400 num-en">
                  {formatNumberEn(counts.waiting)} بانتظار التجهيز
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                السلات المعتمدة من المجهز — اختر حالة التجهيز بدقة مع إمكانية البحث والفلترة الفورية.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute right-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={basketSearch}
                  onChange={(e) => setBasketSearch(e.target.value)}
                  placeholder="بحث برقم السلة، المشتري، الهاتف أو المادة..."
                  className="w-64 rounded-xl border border-slate-300 py-2 pr-8 pl-7 text-xs focus:border-gold-500 focus:outline-none"
                />
                {basketSearch && (
                  <button
                    type="button"
                    onClick={() => setBasketSearch('')}
                    aria-label="مسح البحث"
                    className="absolute left-2 top-2.5 text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 4 Professional Filter Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-2 border border-slate-200">
            <div className="flex flex-wrap gap-1.5">
              {[
                { val: '', label: 'الكل', count: counts.total },
                { val: 'WAITING', label: 'بانتظار التجهيز', count: counts.waiting },
                { val: 'تم التجهيز والاستلام', label: 'تم التجهيز والاستلام', count: counts.received },
                { val: 'لم يتم التجهيز', label: 'لم يتم التجهيز', count: counts.rejected },
              ].map((btn) => {
                const active = basketStatusFilter === btn.val;
                return (
                  <button
                    key={btn.label}
                    type="button"
                    onClick={() => setBasketStatusFilter(btn.val)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition ${
                      active
                        ? 'bg-navy-950 text-gold-400 shadow-sm'
                        : 'bg-white text-slate-700 border border-slate-200 hover:border-gold-400 hover:bg-amber-50/30'
                    }`}
                  >
                    <span>{btn.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-black num-en ${
                        active ? 'bg-gold-500 text-navy-950' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {formatNumberEn(btn.count)}
                    </span>
                  </button>
                );
              })}
            </div>
            {(basketStatusFilter || basketSearch) && (
              <button
                type="button"
                onClick={() => {
                  setBasketStatusFilter('');
                  setBasketSearch('');
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-50"
              >
                <X className="h-3.5 w-3.5" />
                إعادة ضبط الفلتر
              </button>
            )}
          </div>

          {filteredBaskets.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-8 text-center text-sm font-bold text-slate-500">
              لا توجد سلات معتمدة مطابقة لخيارات الفلترة والبحث الحالية.
            </p>
          ) : (
            <div className="space-y-4">
              {filteredBaskets.map((basket) => {
                const rawStatus = basket.procurement_status;
                const pStatus = displayBasketStatus(rawStatus);
                const isBusy = busyBasketId === basket.id;
                const isWaiting = isWaitingProcurement(rawStatus);
                return (
                  <div
                    key={basket.id}
                    className={`rounded-2xl border p-4 space-y-3 transition ${
                      isWaiting
                        ? 'border-amber-300 bg-amber-50/30'
                        : rawStatus === 'تم التجهيز والاستلام'
                          ? 'border-emerald-200 bg-emerald-50/25'
                          : 'border-rose-200 bg-rose-50/25'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="rounded-lg bg-navy-950 px-3 py-1 text-xs font-black text-gold-400 num-en">
                          {basket.id}
                        </span>
                        <StatusBadge status={pStatus} />
                        <span className="text-xs font-bold text-navy-950">
                          المشتري: {basket.customer_name || basket.user_id} (<span className="num-en">{basket.user_id}</span>)
                        </span>
                        <span className="text-xs text-slate-600 num-en">
                          بطاقة: {basket.card_number || '—'} | هاتف: {basket.customer_phone || '—'}
                        </span>
                      </div>
                      <div className="text-sm font-black text-navy-950 num-en">
                        إجمالي السلة: {formatIqd(basket.final_total)}
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                            <th className="p-2 text-right font-bold">المادة</th>
                            <th className="p-2 text-right font-bold">اللون / المواصفة</th>
                            <th className="p-2 text-right font-bold">الكمية</th>
                            <th className="p-2 text-right font-bold">سعر الشراء</th>
                            <th className="p-2 text-right font-bold">سعر البيع</th>
                          </tr>
                        </thead>
                        <tbody>
                          {basket.items.map((it) => (
                            <tr key={it.id} className="border-b border-slate-100 last:border-0">
                              <td className="p-2 font-bold text-navy-950">{it.title}</td>
                              <td className="p-2">{it.color}</td>
                              <td className="p-2 num-en font-bold">{it.qty}</td>
                              <td className="p-2 num-en text-slate-600">{formatIqd(it.purchase_price)}</td>
                              <td className="p-2 num-en font-bold">{formatIqd(it.unit_price)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {basket.procurement_note && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800">
                        سبب عدم التجهيز / الملاحظة: {basket.procurement_note}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="text-[11px] text-slate-500 num-en">
                        اعتمدها المجهز: {basket.approved_by || 'المجهز'}{' '}
                        {basket.approved_at ? `• ${formatDateTimeEn(basket.approved_at)}` : ''}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy || rawStatus === 'تم التجهيز والاستلام'}
                          onClick={() => void onMarkBasketReceived(basket.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          تم التجهيز والاستلام
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onOpenRejectBasket(basket)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-black text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          <AlertTriangle className="h-4 w-4" />
                          لم يتم التجهيز
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* MISSING ITEM REQUESTS SECTION */}
      {subView !== 'baskets' && (
        <section className="rounded-2xl border border-gold-400/50 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-lg font-black text-navy-950">
                طلبات المواد غير الموجودة الواردة من المستخدمين ({formatNumberEn(pendingMissingCount)} بانتظار التوفير)
              </h2>
              <p className="text-xs text-slate-500">
                أدخل سعر الشراء وسعر البيع واضغط لإضافتها فوراً للمتجر وإرسال إشعار توفر للمشتري.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'ALL' as const, label: 'الكل' },
                { id: 'PENDING' as const, label: `بانتظار التوفير (${formatNumberEn(pendingMissingCount)})` },
                {
                  id: 'FULFILLED' as const,
                  label: `تم التوفير (${formatNumberEn(missingRequests.length - pendingMissingCount)})`,
                },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setMissingStatusFilter(pill.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    missingStatusFilter === pill.id
                      ? 'bg-navy-950 text-gold-400'
                      : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {filteredMissing.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-6 text-center text-sm font-bold text-slate-500">
              لا توجد طلبات مواد غير موجودة مطابقة لهذا التصنيف حالياً.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {filteredMissing.map((req) => {
                const isPending = req.status === 'بانتظار مسؤول المشتريات';
                const draft = fulfillDrafts[req.id] || {
                  categoryId: categories[0]?.id || '',
                  subcategoryId: subcategories[0]?.id || '',
                  purchasePrice: '',
                  sellPrice: '',
                  colors: ['أبيض', 'أسود'],
                };
                const draftSubs = subcategories.filter((s) => s.category_id === draft.categoryId);

                return (
                  <div
                    key={req.id}
                    className={`rounded-2xl border p-4 space-y-3 ${
                      isPending ? 'border-amber-300 bg-amber-50/40' : 'border-emerald-200 bg-emerald-50/30'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-black text-navy-950">{req.item_name}</h3>
                        <div className="text-[11px] text-slate-600">
                          العميل: {req.customer_name || req.user_id} (<span className="num-en">{req.user_id}</span>) • العدد:{' '}
                          <strong className="num-en">{req.qty}</strong>
                        </div>
                      </div>
                      <StatusBadge status={req.status} />
                    </div>

                    <p className="rounded-xl bg-white px-3 py-2 text-xs text-slate-700 border border-slate-200">
                      <strong>المواصفات:</strong> {req.specs}
                    </p>

                    {isPending ? (
                      <div className="space-y-2.5 pt-1">
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={draft.categoryId}
                            onChange={(e) => {
                              const cid = e.target.value;
                              const firstSub = subcategories.find((s) => s.category_id === cid)?.id || '';
                              onChangeFulfillDraft(req.id, { ...draft, categoryId: cid, subcategoryId: firstSub });
                            }}
                            className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold"
                          >
                            {categories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>

                          <select
                            value={draft.subcategoryId}
                            onChange={(e) => onChangeFulfillDraft(req.id, { ...draft, subcategoryId: e.target.value })}
                            className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold"
                          >
                            {draftSubs.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            dir="ltr"
                            placeholder="سعر الشراء (د.ع)"
                            value={draft.purchasePrice}
                            onChange={(e) => {
                              const buyStr = e.target.value;
                              const buyNum = Number(buyStr);
                              const autoSell =
                                buyStr && Number.isFinite(buyNum)
                                  ? String(Math.round(buyNum * (1 + defaultProfitPercent / 100)))
                                  : '';
                              onChangeFulfillDraft(req.id, {
                                ...draft,
                                purchasePrice: buyStr,
                                sellPrice: autoSell,
                              });
                            }}
                            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold num-en"
                          />
                          <input
                            type="number"
                            dir="ltr"
                            placeholder="سعر البيع للمستخدم (د.ع)"
                            value={draft.sellPrice}
                            onChange={(e) => onChangeFulfillDraft(req.id, { ...draft, sellPrice: e.target.value })}
                            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold num-en"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => void onFulfillMissing(req)}
                          className="w-full rounded-xl bg-navy-950 py-2.5 text-xs font-black text-gold-400 hover:bg-navy-900"
                        >
                          إضافة المادة للمتجر وإرسال إشعار توفر للمستخدم
                        </button>
                      </div>
                    ) : (
                      <div className="text-xs font-bold text-emerald-700">
                        تمت الإضافة بسعر تقسيط: <span className="num-en">{formatIqd(req.provided_price)}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
