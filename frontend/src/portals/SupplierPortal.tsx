import React, { useEffect, useState } from 'react';
import {
  ClipboardCheck,
  TrendingUp,
  CheckCircle2,
  CalendarClock,
  Save,
  AlertTriangle,
  PackageCheck,
} from 'lucide-react';
import { PortalLayout } from '../components/layout/PortalLayout';
import { StatusBadge } from '../components/common/StatusBadge';
import { apiRequest } from '../lib/api';
import { formatDateEn, formatIqd, formatNumberEn, formatReviewDateTime } from '../lib/format';
import type { Order, Principal } from '../types';

interface SupplierPortalProps {
  principal: Principal;
  onLogout: () => void;
}

interface SoldItemRow {
  product_id: string;
  title: string;
  color: string;
  purchase_price: number;
  unit_price: number;
  total_qty: number;
  total_purchase: number;
  total_sell: number;
  net_profit: number;
}

interface SoldSummary {
  totalUnitsSold: number;
  totalPurchaseCost: number;
  totalCatalogSell: number;
  totalOrderAdjustments: number;
  totalApprovedRevenue: number;
  totalNetProfit: number;
}

export const SupplierPortal: React.FC<SupplierPortalProps> = ({ principal, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'orders' | 'sold'>('orders');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [soldItems, setSoldItems] = useState<SoldItemRow[]>([]);
  const [soldSummary, setSoldSummary] = useState<SoldSummary>({
    totalUnitsSold: 0,
    totalPurchaseCost: 0,
    totalCatalogSell: 0,
    totalOrderAdjustments: 0,
    totalApprovedRevenue: 0,
    totalNetProfit: 0,
  });

  // Per-order inline edit state
  const [editedTotals, setEditedTotals] = useState<Record<string, string>>({});
  const [reviewDates, setReviewDates] = useState<Record<string, string>>({});
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  function showToast(type: 'ok' | 'err', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  }

  async function loadAll(filter = statusFilter) {
    try {
      const qs = filter ? `?status=${encodeURIComponent(filter)}` : '';
      const [ordRes, soldRes] = await Promise.all([
        apiRequest<{ orders: Order[] }>(`/api/supplier/orders${qs}`),
        apiRequest<{ items: SoldItemRow[]; summary: SoldSummary }>('/api/supplier/sold-items'),
      ]);
      setOrders(ordRes.orders);
      setSoldItems(soldRes.items);
      setSoldSummary(soldRes.summary);

      const nextTotals: Record<string, string> = {};
      const nextDates: Record<string, string> = {};
      for (const o of ordRes.orders) {
        nextTotals[o.id] = String(o.final_total);
        nextDates[o.id] = o.review_datetime || '';
      }
      setEditedTotals(nextTotals);
      setReviewDates(nextDates);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تحميل البيانات');
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleSaveTotal(orderId: string) {
    const val = Math.round(Number(editedTotals[orderId] || 0));
    if (!Number.isFinite(val) || val <= 0) {
      showToast('err', 'يرجى إدخال مبلغ كلي صحيح أكبر من صفر');
      return;
    }
    setBusyOrderId(orderId);
    try {
      await apiRequest(`/api/supplier/orders/${orderId}/total`, {
        method: 'PATCH',
        body: JSON.stringify({ finalTotal: val }),
      });
      await loadAll();
      showToast('ok', `تم تحديث المبلغ الكلي للطلب ${orderId}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تعديل المبلغ');
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleSetReview(orderId: string) {
    const dt = reviewDates[orderId]?.trim();
    if (!dt) {
      showToast('err', 'يرجى تحديد تاريخ ووقت المراجعة أولاً');
      return;
    }
    setBusyOrderId(orderId);
    try {
      await apiRequest(`/api/supplier/orders/${orderId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ reviewDatetime: dt }),
      });
      await loadAll();
      showToast('ok', `تم تحويل الطلب ${orderId} إلى (قيد الإجراء) وإرسال موعد المراجعة للمشتري`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تحويل الطلب');
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleApproveOrder(orderId: string) {
    if (!window.confirm(`هل أنت متأكد من اعتماد وتجهيز الطلب ${orderId} نهائياً وترحيل قيمته المالية؟`)) {
      return;
    }
    setBusyOrderId(orderId);
    try {
      await apiRequest(`/api/supplier/orders/${orderId}/approve`, { method: 'POST' });
      await loadAll();
      showToast('ok', `تم اعتماد وتجهيز الطلب ${orderId} وترحيله لمحفظة المشتري والمحاسب بنجاح`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر اعتماد الطلب');
    } finally {
      setBusyOrderId(null);
    }
  }

  const pendingOrdersCount = orders.filter((o) => o.status !== 'تم التجهيز').length;

  return (
    <PortalLayout
      principal={principal}
      roleTitle="المجهز / الإداري"
      activeTab={activeTab}
      onTabChange={(id) => setActiveTab(id as typeof activeTab)}
      onLogout={onLogout}
      tabs={[
        {
          id: 'orders',
          label: 'إدارة طلبات الشراء الواردة',
          icon: <ClipboardCheck className="h-4 w-4" />,
          badge: pendingOrdersCount,
        },
        {
          id: 'sold',
          label: 'جدول المواد التي تم بيعها',
          icon: <TrendingUp className="h-4 w-4" />,
          badge: soldItems.length,
        },
      ]}
    >
      {toast && (
        <div
          className={`mb-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold ${
            toast.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {toast.type === 'ok' ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <AlertTriangle className="h-5 w-5 text-rose-600" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* TAB 1: INCOMING PURCHASE ORDERS */}
      {activeTab === 'orders' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <h2 className="text-lg font-black text-navy-950">طلبات الشراء الواردة من المشترين</h2>
              <p className="text-xs text-slate-500">
                يمكنك تعديل المبلغ الكلي، تحديد موعد المراجعة، أو الاعتماد النهائي (تم التجهيز).
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                ['', 'الكل'],
                ['جديد', 'جديد'],
                ['قيد الإجراء', 'قيد الإجراء'],
                ['تم التجهيز', 'تم التجهيز'],
              ].map(([val, label]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setStatusFilter(val);
                    void loadAll(val);
                  }}
                  className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                    statusFilter === val
                      ? 'bg-navy-950 text-gold-400'
                      : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {orders.length === 0 ? (
            <div className="rounded-2xl bg-white p-12 text-center text-sm font-bold text-slate-500 border border-slate-200">
              لا توجد طلبات شراء مطابقة لهذا التصنيف.
            </div>
          ) : (
            orders.map((order) => {
              const isApproved = order.status === 'تم التجهيز';
              const isBusy = busyOrderId === order.id;

              return (
                <div
                  key={order.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                >
                  {/* Order Header */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="rounded-lg bg-navy-950 px-3 py-1 text-xs font-black text-gold-400 num-en">
                        {order.id}
                      </span>
                      <StatusBadge status={order.status} />
                      <span className="text-xs font-bold text-navy-900">
                        المشتري: {order.customer_name || 'بدون اسم بعد'} (<span className="num-en">{order.user_id}</span>)
                      </span>
                      <span className="text-xs text-slate-600 num-en">
                        بطاقة: {order.card_number} | هاتف: {order.customer_phone || '—'}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-500 num-en">
                      {formatDateEn(order.created_at)}
                    </div>
                  </div>

                  {/* Items Table */}
                  <div className="p-5 space-y-4">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 text-right font-bold">المادة</th>
                            <th className="py-2 text-right font-bold">اللون</th>
                            <th className="py-2 text-right font-bold">الكمية</th>
                            <th className="py-2 text-right font-bold">سعر الشراء</th>
                            <th className="py-2 text-right font-bold">سعر البيع للوحدة</th>
                            <th className="py-2 text-right font-bold">إجمالي البيع</th>
                          </tr>
                        </thead>
                        <tbody>
                          {order.items.map((item) => (
                            <tr key={item.id} className="border-b border-slate-100">
                              <td className="py-2 font-bold text-navy-950">{item.title}</td>
                              <td className="py-2">{item.color}</td>
                              <td className="py-2 num-en font-bold">{item.qty}</td>
                              <td className="py-2 num-en text-slate-600">{formatIqd(item.purchase_price)}</td>
                              <td className="py-2 num-en">{formatIqd(item.unit_price)}</td>
                              <td className="py-2 num-en font-bold text-navy-950">
                                {formatIqd(item.unit_price * item.qty)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {order.note && (
                      <div className="rounded-xl bg-amber-50/70 border border-amber-200 px-3.5 py-2 text-xs text-amber-900">
                        <strong>ملاحظة المشتري:</strong> {order.note}
                      </div>
                    )}

                    {/* Actions Grid */}
                    <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 lg:grid-cols-3">
                      {/* 1. Edit Total */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                        <label className="block text-xs font-bold text-navy-950">المبلغ الكلي النهائي (د.ع)</label>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            dir="ltr"
                            disabled={isApproved || isBusy}
                            value={editedTotals[order.id] ?? ''}
                            onChange={(e) =>
                              setEditedTotals((prev) => ({ ...prev, [order.id]: e.target.value }))
                            }
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-black text-navy-950 num-en disabled:bg-slate-100"
                          />
                          {!isApproved && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSaveTotal(order.id)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-navy-950 px-3.5 py-2 text-xs font-bold text-gold-400 hover:bg-navy-900"
                            >
                              <Save className="h-3.5 w-3.5" />
                              حفظ
                            </button>
                          )}
                        </div>
                      </div>

                      {/* 2. Move to قيد الإجراء with datetime-local */}
                      <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 space-y-2">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-sky-900">
                          <CalendarClock className="h-4 w-4 text-sky-600" />
                          تاريخ ووقت المراجعة (للتحويل إلى قيد الإجراء)
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="datetime-local"
                            dir="ltr"
                            disabled={isApproved || isBusy}
                            value={reviewDates[order.id] ?? ''}
                            onChange={(e) =>
                              setReviewDates((prev) => ({ ...prev, [order.id]: e.target.value }))
                            }
                            className="flex-1 rounded-xl border border-sky-300 bg-white px-2.5 py-2 text-xs font-bold text-navy-950 num-en disabled:bg-slate-100"
                          />
                          {!isApproved && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSetReview(order.id)}
                              className="rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-800"
                            >
                              قيد الإجراء وإشعار
                            </button>
                          )}
                        </div>
                        {order.review_datetime && (
                          <div className="text-[11px] font-bold text-sky-800 num-en">
                            الموعد المعتمد: {formatReviewDateTime(order.review_datetime)}
                          </div>
                        )}
                      </div>

                      {/* 3. Final Approval تم التجهيز */}
                      <div className="flex flex-col justify-between rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
                        <div className="text-xs font-bold text-emerald-900">
                          الاعتماد المالي النهائي والترحيل
                          <p className="mt-0.5 text-[11px] font-normal text-emerald-700">
                            يرحّل قيمة البيع لذمة المشتري وكلفة الشراء للمبلغ المصروف لدى المحاسب.
                          </p>
                        </div>
                        {isApproved ? (
                          <div className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-black text-white">
                            <PackageCheck className="h-4 w-4" />
                            تم الاعتماد والتجهيز نهائياً
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleApproveOrder(order.id)}
                            className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-black text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            اعتماد نهائي (تم التجهيز)
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: AGGREGATED SOLD ITEMS TABLE (STRICTLY FROM تم التجهيز ORDERS) */}
      {activeTab === 'sold' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl bg-navy-950 p-5 text-white shadow-sm">
              <div className="text-xs font-bold text-slate-300">إجمالي القطع المباعة (تم التجهيز)</div>
              <div className="mt-2 text-2xl font-black text-gold-400 num-en">
                {formatNumberEn(soldSummary.totalUnitsSold)}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="text-xs font-bold text-slate-500">إجمالي كلفة الشراء</div>
              <div className="mt-2 text-2xl font-black text-navy-950 num-en">
                {formatIqd(soldSummary.totalPurchaseCost)}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="text-xs font-bold text-slate-500">إجمالي المبيعات المعتمدة</div>
              <div className="mt-2 text-2xl font-black text-navy-950 num-en">
                {formatIqd(soldSummary.totalApprovedRevenue)}
              </div>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
              <div className="text-xs font-bold text-emerald-800">صافي الربح الإجمالي</div>
              <div className="mt-2 text-2xl font-black text-emerald-700 num-en">
                {formatIqd(soldSummary.totalNetProfit)}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 text-lg font-black text-navy-950">جدول المواد التي تم بيعها وتجهيزها فعلياً</h2>
            {soldItems.length === 0 ? (
              <p className="text-sm text-slate-500">لا توجد مواد مباعة معتمدة بحالة (تم التجهيز) حتى الآن.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-navy-950 text-white">
                      <th className="p-3 text-right font-bold">اسم المادة</th>
                      <th className="p-3 text-right font-bold">اللون</th>
                      <th className="p-3 text-right font-bold">العدد المباع</th>
                      <th className="p-3 text-right font-bold">سعر شراء الوحدة</th>
                      <th className="p-3 text-right font-bold">إجمالي الشراء</th>
                      <th className="p-3 text-right font-bold">سعر بيع الوحدة</th>
                      <th className="p-3 text-right font-bold">إجمالي البيع</th>
                      <th className="p-3 text-right font-bold">صافي الربح</th>
                    </tr>
                  </thead>
                  <tbody>
                    {soldItems.map((row, idx) => (
                      <tr key={`${row.product_id}-${row.color}-${idx}`} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="p-3 font-bold text-navy-950">{row.title}</td>
                        <td className="p-3">{row.color}</td>
                        <td className="p-3 font-black num-en">{formatNumberEn(row.total_qty)}</td>
                        <td className="p-3 num-en text-slate-600">{formatIqd(row.purchase_price)}</td>
                        <td className="p-3 num-en font-bold">{formatIqd(row.total_purchase)}</td>
                        <td className="p-3 num-en">{formatIqd(row.unit_price)}</td>
                        <td className="p-3 num-en font-bold text-navy-950">{formatIqd(row.total_sell)}</td>
                        <td className="p-3 num-en font-black text-emerald-700">{formatIqd(row.net_profit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {soldSummary.totalOrderAdjustments !== 0 && (
                  <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-900">
                    تسوية تعديلات الأسعار الإدارية على الطلبات المعتمدة:{' '}
                    <span className="num-en">{formatIqd(soldSummary.totalOrderAdjustments)}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </PortalLayout>
  );
};
