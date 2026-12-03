import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardCheck,
  TrendingUp,
  CheckCircle2,
  CalendarClock,
  Save,
  AlertTriangle,
  PackageCheck,
  Edit3,
  Plus,
  Trash2,
  X,
  FileSpreadsheet,
} from 'lucide-react';
import { PortalLayout } from '../components/layout/PortalLayout';
import { StatusBadge } from '../components/common/StatusBadge';
import { ReportExportControls } from '../components/common/ReportExportControls';
import { PrintableReportSheet, type PrintReportPayload } from '../components/common/PrintableReportSheet';
import { apiRequest } from '../lib/api';
import { exportToExcelXlsx } from '../lib/exportReports';
import { formatDateEn, formatDateTimeEn, formatIqd, formatNumberEn, formatReviewDateTime } from '../lib/format';
import type { AuditLogItem, Order, Principal } from '../types';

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

interface CatalogOption {
  id: string;
  title: string;
  purchase_price: number;
  sell_price: number;
  colors: string[];
}

interface DraftBasketItem {
  productId: string | null;
  title: string;
  color: string;
  qty: number;
  purchasePrice: number;
  unitPrice: number;
}

export const SupplierPortal: React.FC<SupplierPortalProps> = ({ principal, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'orders' | 'sold' | 'reports'>('orders');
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
  const [catalogOptions, setCatalogOptions] = useState<CatalogOption[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  // Per-order inline edit state
  const [editedTotals, setEditedTotals] = useState<Record<string, string>>({});
  const [reviewDates, setReviewDates] = useState<Record<string, string>>({});
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Edit basket modal state (Req #3)
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [draftItems, setDraftItems] = useState<DraftBasketItem[]>([]);
  const [editNote, setEditNote] = useState('');
  const [savingBasket, setSavingBasket] = useState(false);
  const [addCatalogId, setAddCatalogId] = useState('');
  const [addTitle, setAddTitle] = useState('');
  const [addColor, setAddColor] = useState('أسود');
  const [addQty, setAddQty] = useState('1');
  const [addPurchasePrice, setAddPurchasePrice] = useState('0');
  const [addUnitPrice, setAddUnitPrice] = useState('0');

  // Reports & Audit export state (Req #10)
  const [reportDataset, setReportDataset] = useState<'audit' | 'orders' | 'sold'>('audit');
  const [reportSearch, setReportSearch] = useState('');
  const [reportDateFrom, setReportDateFrom] = useState('');
  const [reportDateTo, setReportDateTo] = useState('');
  const [reportActionFilter, setReportActionFilter] = useState('');
  const [printReport, setPrintReport] = useState<PrintReportPayload | null>(null);

  function showToast(type: 'ok' | 'err', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  }

  async function loadAll(filter = statusFilter, isManualRefresh = false) {
    if (isManualRefresh) setRefreshing(true);
    try {
      const qs = filter ? `?status=${encodeURIComponent(filter)}` : '';
      const [ordRes, soldRes, catRes, logRes] = await Promise.all([
        apiRequest<{ orders: Order[] }>(`/api/supplier/orders${qs}`),
        apiRequest<{ items: SoldItemRow[]; summary: SoldSummary }>('/api/supplier/sold-items'),
        apiRequest<{ products: CatalogOption[] }>('/api/supplier/catalog-options'),
        apiRequest<{ logs: AuditLogItem[] }>('/api/supplier/audit-logs'),
      ]);
      setOrders(ordRes.orders);
      setSoldItems(soldRes.items);
      setSoldSummary(soldRes.summary);
      setCatalogOptions(catRes.products);
      setAuditLogs(logRes.logs);

      const nextTotals: Record<string, string> = {};
      const nextDates: Record<string, string> = {};
      for (const o of ordRes.orders) {
        nextTotals[o.id] = String(o.final_total);
        nextDates[o.id] = o.review_datetime || '';
      }
      setEditedTotals(nextTotals);
      setReviewDates(nextDates);
      if (isManualRefresh) {
        showToast('ok', 'تم تحديث بيانات بوابة المجهز بنجاح');
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تحميل البيانات');
    } finally {
      if (isManualRefresh) setRefreshing(false);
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

  function openEditBasket(order: Order) {
    setEditingOrder(order);
    setDraftItems(
      order.items.map((it) => ({
        productId: it.product_id || null,
        title: it.title,
        color: it.color || 'افتراضي',
        qty: Number(it.qty) || 1,
        purchasePrice: Number(it.purchase_price || 0),
        unitPrice: Number(it.unit_price || 0),
      })),
    );
    setEditNote(order.note || '');
    setAddCatalogId('');
    setAddTitle('');
    setAddColor('أسود');
    setAddQty('1');
    setAddPurchasePrice('0');
    setAddUnitPrice('0');
  }

  function handleSelectCatalogProduct(prodId: string) {
    setAddCatalogId(prodId);
    const prod = catalogOptions.find((p) => p.id === prodId);
    if (prod) {
      setAddTitle(prod.title);
      setAddColor(Array.isArray(prod.colors) && prod.colors.length > 0 ? prod.colors[0] : 'أسود');
      setAddPurchasePrice(String(prod.purchase_price ?? 0));
      setAddUnitPrice(String(prod.sell_price ?? 0));
    } else {
      setAddTitle('');
      setAddPurchasePrice('0');
      setAddUnitPrice('0');
    }
  }

  function handleAddDraftItem() {
    const cleanTitle = addTitle.trim();
    if (!cleanTitle) {
      showToast('err', 'يرجى اختيار مادة من الكتالوج أو إدخال اسم المادة المخصصة');
      return;
    }
    const qty = Math.max(1, Math.round(Number(addQty) || 1));
    const purchasePrice = Math.max(0, Math.round(Number(addPurchasePrice) || 0));
    const unitPrice = Math.max(0, Math.round(Number(addUnitPrice) || 0));
    setDraftItems((prev) => [
      ...prev,
      {
        productId: addCatalogId || null,
        title: cleanTitle,
        color: addColor.trim() || 'افتراضي',
        qty,
        purchasePrice,
        unitPrice,
      },
    ]);
    setAddCatalogId('');
    setAddTitle('');
    setAddQty('1');
    setAddPurchasePrice('0');
    setAddUnitPrice('0');
  }

  async function handleSaveBasket(e: React.FormEvent) {
    e.preventDefault();
    if (!editingOrder || draftItems.length === 0) {
      showToast('err', 'يجب أن تحتوي السلة على عنصر واحد على الأقل');
      return;
    }
    setSavingBasket(true);
    try {
      await apiRequest(`/api/supplier/orders/${editingOrder.id}/items`, {
        method: 'PUT',
        body: JSON.stringify({
          items: draftItems,
          note: editNote.trim() || undefined,
        }),
      });
      const updatedId = editingOrder.id;
      setEditingOrder(null);
      await loadAll();
      showToast('ok', `تم حفظ تعديلات محتويات السلة للطلب ${updatedId} وإعادة احتساب الإجمالي`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تعديل محتويات السلة');
    } finally {
      setSavingBasket(false);
    }
  }

  const draftTotal = useMemo(
    () => draftItems.reduce((sum, it) => sum + Math.max(0, it.unitPrice) * Math.max(1, it.qty), 0),
    [draftItems],
  );

  const uniqueAuditActions = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of auditLogs) {
      if (!map.has(l.action_type)) map.set(l.action_type, l.action_label);
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [auditLogs]);

  const filteredReportAuditLogs = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (reportActionFilter && l.action_type !== reportActionFilter) return false;
      const d = (l.created_at || '').slice(0, 10);
      if (reportDateFrom && d < reportDateFrom) return false;
      if (reportDateTo && d > reportDateTo) return false;
      if (!q) return true;
      return (
        l.action_label.toLowerCase().includes(q) ||
        (l.details || '').toLowerCase().includes(q) ||
        (l.entity_id || '').toLowerCase().includes(q) ||
        (l.target_user_id || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, reportSearch, reportDateFrom, reportDateTo, reportActionFilter]);

  const filteredReportOrders = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (reportActionFilter && o.status !== reportActionFilter) return false;
      const d = (o.created_at || '').slice(0, 10);
      if (reportDateFrom && d < reportDateFrom) return false;
      if (reportDateTo && d > reportDateTo) return false;
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        o.user_id.toLowerCase().includes(q) ||
        (o.customer_name || '').toLowerCase().includes(q)
      );
    });
  }, [orders, reportSearch, reportDateFrom, reportDateTo, reportActionFilter]);

  const filteredReportSold = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    if (!q) return soldItems;
    return soldItems.filter(
      (s) => s.title.toLowerCase().includes(q) || s.color.toLowerCase().includes(q),
    );
  }, [soldItems, reportSearch]);

  function triggerPrintReport(payload: PrintReportPayload) {
    setPrintReport(payload);
    setTimeout(() => window.print(), 140);
  }

  function handleExportActiveReportPdf() {
    if (reportDataset === 'audit') {
      triggerPrintReport({
        title: 'تقرير سجل عمليات وإجراءات المجهز / الإداري',
        subtitle: 'كشف التدقيق الشامل لكافة الحركات الموثقة في بوابة المجهز',
        printedBy: principal.fullName || principal.username || 'المجهز',
        meta: [
          { label: 'من تاريخ', value: reportDateFrom || 'البداية' },
          { label: 'إلى تاريخ', value: reportDateTo || 'حتى الآن' },
          { label: 'عدد السجلات', value: formatNumberEn(filteredReportAuditLogs.length) },
        ],
        columns: ['التاريخ', 'الإجراء', 'الموظف', 'المرجع / الطلب', 'المستفيد', 'المبلغ', 'التفاصيل'],
        rows: filteredReportAuditLogs.map((l) => [
          formatDateTimeEn(l.created_at),
          l.action_label,
          l.actor_name || l.actor_username || '—',
          l.entity_id || '—',
          l.target_user_id || '—',
          l.amount !== null ? formatIqd(l.amount) : '—',
          l.details || '—',
        ]),
      });
      return;
    }
    if (reportDataset === 'orders') {
      triggerPrintReport({
        title: 'تقرير طلبات وسلات الشراء - بوابة المجهز',
        subtitle: 'تفاصيل حالة الطلبات والاعتماد المالي وتجهيز المشتريات',
        printedBy: principal.fullName || principal.username || 'المجهز',
        meta: [
          { label: 'من تاريخ', value: reportDateFrom || 'البداية' },
          { label: 'إلى تاريخ', value: reportDateTo || 'حتى الآن' },
          { label: 'عدد الطلبات', value: formatNumberEn(filteredReportOrders.length) },
        ],
        columns: ['رقم الطلب', 'المشتري', 'رقم البطاقة', 'الحالة الإدارية', 'حالة المشتريات', 'الإجمالي', 'التاريخ'],
        rows: filteredReportOrders.map((o) => [
          o.id,
          `${o.customer_name || 'بدون اسم'} (${o.user_id})`,
          o.card_number || '—',
          o.status === 'تم التجهيز' ? 'تم الاعتماد' : o.status,
          o.procurement_status || '—',
          formatIqd(o.final_total),
          formatDateEn(o.created_at),
        ]),
      });
      return;
    }
    triggerPrintReport({
      title: 'تقرير المواد المباعة والأرباح - بوابة المجهز',
      printedBy: principal.fullName || principal.username || 'المجهز',
      kpis: [
        { label: 'إجمالي القطع', value: formatNumberEn(soldSummary.totalUnitsSold) },
        { label: 'إجمالي الشراء', value: formatIqd(soldSummary.totalPurchaseCost) },
        { label: 'إجمالي المبيعات', value: formatIqd(soldSummary.totalApprovedRevenue) },
        { label: 'صافي الربح', value: formatIqd(soldSummary.totalNetProfit) },
      ],
      columns: ['المادة', 'اللون', 'الكمية', 'شراء الوحدة', 'إجمالي الشراء', 'بيع الوحدة', 'إجمالي البيع', 'صافي الربح'],
      rows: filteredReportSold.map((r) => [
        r.title,
        r.color,
        formatNumberEn(r.total_qty),
        formatIqd(r.purchase_price),
        formatIqd(r.total_purchase),
        formatIqd(r.unit_price),
        formatIqd(r.total_sell),
        formatIqd(r.net_profit),
      ]),
    });
  }

  function handleExportActiveReportExcel() {
    if (reportDataset === 'audit') {
      exportToExcelXlsx({
        filename: `تقرير_سجل_المجهز_${new Date().toISOString().slice(0, 10)}.xlsx`,
        sheetName: 'سجل المجهز',
        title: 'المنصة الإلكترونية - سجل عمليات المجهز / الإداري',
        metaLines: [`تاريخ التصدير: ${formatDateTimeEn(new Date())}`],
        rows: filteredReportAuditLogs,
        columns: [
          { header: 'التاريخ والوقت', value: (l) => formatDateTimeEn(l.created_at) },
          { header: 'نوع الإجراء', value: (l) => l.action_label },
          { header: 'الموظف', value: (l) => l.actor_name || l.actor_username || '' },
          { header: 'رقم المرجع', value: (l) => l.entity_id || '' },
          { header: 'معرف المشتري', value: (l) => l.target_user_id || '' },
          { header: 'المبلغ (د.ع)', value: (l) => (l.amount !== null ? l.amount : '') },
          { header: 'التفاصيل', value: (l) => l.details || '' },
        ],
      });
      return;
    }
    if (reportDataset === 'orders') {
      exportToExcelXlsx({
        filename: `تقرير_طلبات_المجهز_${new Date().toISOString().slice(0, 10)}.xlsx`,
        sheetName: 'طلبات الشراء',
        title: 'المنصة الإلكترونية - تقرير طلبات الشراء (المجهز)',
        rows: filteredReportOrders,
        columns: [
          { header: 'رقم الطلب', value: (o) => o.id },
          { header: 'معرف المشتري', value: (o) => o.user_id },
          { header: 'اسم المشتري', value: (o) => o.customer_name || '' },
          { header: 'رقم البطاقة', value: (o) => o.card_number || '' },
          { header: 'الحالة الإدارية', value: (o) => (o.status === 'تم التجهيز' ? 'تم الاعتماد' : o.status) },
          { header: 'حالة المشتريات', value: (o) => o.procurement_status || '' },
          { header: 'المبلغ الكلي (د.ع)', value: (o) => o.final_total },
          { header: 'تاريخ الطلب', value: (o) => formatDateEn(o.created_at) },
          { header: 'الملاحظات', value: (o) => o.note || '' },
        ],
      });
      return;
    }
    exportToExcelXlsx({
      filename: `تقرير_المواد_المباعة_${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'المواد المباعة',
      title: 'المنصة الإلكترونية - تقرير المواد المباعة والأرباح',
      rows: filteredReportSold,
      columns: [
        { header: 'اسم المادة', value: (r) => r.title },
        { header: 'اللون', value: (r) => r.color },
        { header: 'العدد المباع', value: (r) => r.total_qty },
        { header: 'سعر شراء الوحدة', value: (r) => r.purchase_price },
        { header: 'إجمالي الشراء', value: (r) => r.total_purchase },
        { header: 'سعر بيع الوحدة', value: (r) => r.unit_price },
        { header: 'إجمالي البيع', value: (r) => r.total_sell },
        { header: 'صافي الربح', value: (r) => r.net_profit },
      ],
    });
  }

  const pendingOrdersCount = orders.filter((o) => o.status !== 'تم التجهيز').length;

  return (
    <>
    <PortalLayout
      principal={principal}
      roleTitle="المجهز / الإداري"
      activeTab={activeTab}
      onTabChange={(id) => setActiveTab(id as typeof activeTab)}
      onLogout={onLogout}
      onRefresh={() => loadAll(statusFilter, true)}
      refreshing={refreshing}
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
        {
          id: 'reports',
          label: 'التقارير وسجل الإجراءات',
          icon: <FileSpreadsheet className="h-4 w-4" />,
          badge: auditLogs.length,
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
                ['تم التجهيز', 'تم الاعتماد'],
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
                      <StatusBadge status={isApproved ? 'تم الاعتماد' : order.status} />
                      {isApproved && order.procurement_status && (
                        <StatusBadge status={order.procurement_status} />
                      )}
                      <span className="text-xs font-bold text-navy-900">
                        المشتري: {order.customer_name || 'بدون اسم بعد'} (<span className="num-en">{order.user_id}</span>)
                      </span>
                      <span className="text-xs text-slate-600 num-en">
                        بطاقة: {order.card_number} | هاتف: {order.customer_phone || '—'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {!isApproved && (
                        <button
                          type="button"
                          onClick={() => openEditBasket(order)}
                          className="inline-flex items-center gap-1 rounded-xl border border-gold-500/60 bg-gold-50 px-3 py-1.5 text-xs font-black text-navy-950 hover:bg-gold-100"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-gold-700" />
                          تعديل محتويات السلة
                        </button>
                      )}
                      <div className="text-xs font-semibold text-slate-500 num-en">
                        {formatDateEn(order.created_at)}
                      </div>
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
                          <div className="mt-2 space-y-1 text-center">
                            <div className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-black text-white">
                              <PackageCheck className="h-4 w-4" />
                              تم الاعتماد
                            </div>
                            <div className="text-[11px] font-bold text-emerald-800">
                              المشتريات: {order.procurement_status || 'بانتظار التوفير'}
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleApproveOrder(order.id)}
                            className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-black text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            اعتماد نهائي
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

      {/* TAB 3: REPORTS & AUDIT LOGS EXPORT (PDF / EXCEL) */}
      {activeTab === 'reports' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            {[
              { id: 'audit', label: 'سجل إجراءات المجهز (التدقيق)' },
              { id: 'orders', label: 'سجل الطلبات والسلات' },
              { id: 'sold', label: 'تقرير المواد المباعة' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setReportDataset(item.id as typeof reportDataset);
                  setReportActionFilter('');
                }}
                className={`rounded-xl px-4 py-2 text-xs font-black transition ${
                  reportDataset === item.id
                    ? 'bg-navy-950 text-gold-400'
                    : 'border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <ReportExportControls
            title={
              reportDataset === 'audit'
                ? 'تقارير وسجل إجراءات المجهز'
                : reportDataset === 'orders'
                ? 'تقرير طلبات الشراء'
                : 'تقرير المواد المباعة'
            }
            subtitle="تصدير فوري بصيغة PDF للطباعة أو Excel (.xlsx) بالترميز العربي الكامل RTL"
            search={reportSearch}
            onSearchChange={setReportSearch}
            dateFrom={reportDataset !== 'sold' ? reportDateFrom : undefined}
            onDateFromChange={reportDataset !== 'sold' ? setReportDateFrom : undefined}
            dateTo={reportDataset !== 'sold' ? reportDateTo : undefined}
            onDateToChange={reportDataset !== 'sold' ? setReportDateTo : undefined}
            selectFilter={
              reportDataset === 'audit'
                ? {
                    label: 'نوع الإجراء',
                    value: reportActionFilter,
                    options: [{ value: '', label: 'كل الإجراءات' }, ...uniqueAuditActions],
                    onChange: setReportActionFilter,
                  }
                : reportDataset === 'orders'
                ? {
                    label: 'حالة الطلب',
                    value: reportActionFilter,
                    options: [
                      { value: '', label: 'كل الحالات' },
                      { value: 'جديد', label: 'جديد' },
                      { value: 'قيد الإجراء', label: 'قيد الإجراء' },
                      { value: 'تم التجهيز', label: 'تم الاعتماد' },
                    ],
                    onChange: setReportActionFilter,
                  }
                : undefined
            }
            totalCount={
              reportDataset === 'audit'
                ? filteredReportAuditLogs.length
                : reportDataset === 'orders'
                ? filteredReportOrders.length
                : filteredReportSold.length
            }
            onExportPdf={handleExportActiveReportPdf}
            onExportExcel={handleExportActiveReportExcel}
            onResetFilters={() => {
              setReportSearch('');
              setReportDateFrom('');
              setReportDateTo('');
              setReportActionFilter('');
            }}
          />

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm overflow-x-auto">
            {reportDataset === 'audit' && (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-navy-950 text-white">
                    <th className="p-3 text-right font-bold">التاريخ</th>
                    <th className="p-3 text-right font-bold">الإجراء</th>
                    <th className="p-3 text-right font-bold">الموظف</th>
                    <th className="p-3 text-right font-bold">المرجع</th>
                    <th className="p-3 text-right font-bold">المستفيد</th>
                    <th className="p-3 text-right font-bold">المبلغ</th>
                    <th className="p-3 text-right font-bold">التفاصيل</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReportAuditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        لا توجد حركات موثقة مطابقة للفلاتر الحالية.
                      </td>
                    </tr>
                  ) : (
                    filteredReportAuditLogs.map((l) => (
                      <tr key={l.id} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="p-2.5 num-en text-slate-600">{formatDateTimeEn(l.created_at)}</td>
                        <td className="p-2.5 font-bold text-navy-950">{l.action_label}</td>
                        <td className="p-2.5">{l.actor_name || l.actor_username || '—'}</td>
                        <td className="p-2.5 num-en font-bold">{l.entity_id || '—'}</td>
                        <td className="p-2.5 num-en">{l.target_user_id || '—'}</td>
                        <td className="p-2.5 num-en font-bold">{l.amount !== null ? formatIqd(l.amount) : '—'}</td>
                        <td className="p-2.5 text-slate-700">{l.details || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {reportDataset === 'orders' && (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-navy-950 text-white">
                    <th className="p-3 text-right font-bold">رقم الطلب</th>
                    <th className="p-3 text-right font-bold">المشتري</th>
                    <th className="p-3 text-right font-bold">الحالة الإدارية</th>
                    <th className="p-3 text-right font-bold">حالة المشتريات</th>
                    <th className="p-3 text-right font-bold">الإجمالي</th>
                    <th className="p-3 text-right font-bold">التاريخ</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReportOrders.map((o) => (
                    <tr key={o.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="p-2.5 num-en font-bold">{o.id}</td>
                      <td className="p-2.5 font-bold">{o.customer_name || o.user_id}</td>
                      <td className="p-2.5">
                        <StatusBadge status={o.status === 'تم التجهيز' ? 'تم الاعتماد' : o.status} />
                      </td>
                      <td className="p-2.5">{o.procurement_status ? <StatusBadge status={o.procurement_status} /> : '—'}</td>
                      <td className="p-2.5 num-en font-bold">{formatIqd(o.final_total)}</td>
                      <td className="p-2.5 num-en text-slate-500">{formatDateEn(o.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {reportDataset === 'sold' && (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-navy-950 text-white">
                    <th className="p-3 text-right font-bold">اسم المادة</th>
                    <th className="p-3 text-right font-bold">اللون</th>
                    <th className="p-3 text-right font-bold">الكمية</th>
                    <th className="p-3 text-right font-bold">إجمالي الشراء</th>
                    <th className="p-3 text-right font-bold">إجمالي البيع</th>
                    <th className="p-3 text-right font-bold">صافي الربح</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReportSold.map((r, i) => (
                    <tr key={i} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="p-2.5 font-bold">{r.title}</td>
                      <td className="p-2.5">{r.color}</td>
                      <td className="p-2.5 num-en font-bold">{formatNumberEn(r.total_qty)}</td>
                      <td className="p-2.5 num-en">{formatIqd(r.total_purchase)}</td>
                      <td className="p-2.5 num-en font-bold">{formatIqd(r.total_sell)}</td>
                      <td className="p-2.5 num-en font-black text-emerald-700">{formatIqd(r.net_profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* EDIT BASKET MODAL (Req #3) */}
      {editingOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveBasket}
            className="my-6 w-full max-w-4xl rounded-2xl border border-gold-400/50 bg-white p-6 shadow-2xl space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-lg font-black text-navy-950">
                  تعديل محتويات السلة للطلب <span className="num-en text-gold-700">{editingOrder.id}</span>
                </h3>
                <p className="text-xs text-slate-500">
                  المشتري: {editingOrder.customer_name || editingOrder.user_id} — يمكنك حذف مادة، تعديل الكمية/السعر/المواصفات، أو إضافة بديل وإعادة الاحتساب تلقائياً.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {draftItems.map((it, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 md:grid-cols-12 items-end"
                >
                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">اسم المادة</label>
                    <input
                      type="text"
                      required
                      value={it.title}
                      onChange={(e) =>
                        setDraftItems((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, title: e.target.value } : row)),
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">اللون / المواصفة</label>
                    <input
                      type="text"
                      required
                      value={it.color}
                      onChange={(e) =>
                        setDraftItems((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, color: e.target.value } : row)),
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="md:col-span-1">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">الكمية</label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      dir="ltr"
                      value={it.qty}
                      onChange={(e) =>
                        setDraftItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, qty: Math.max(1, Number(e.target.value) || 1) } : row,
                          ),
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-black num-en"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">سعر البيع</label>
                    <input
                      type="number"
                      min={0}
                      dir="ltr"
                      value={it.unitPrice}
                      onChange={(e) =>
                        setDraftItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, unitPrice: Math.max(0, Number(e.target.value) || 0) } : row,
                          ),
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-black num-en"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <div className="text-[11px] font-bold text-slate-500 mb-1">المجموع</div>
                    <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 text-xs font-black text-navy-950 num-en">
                      {formatIqd(it.unitPrice * it.qty)}
                    </div>
                  </div>
                  <div className="md:col-span-1 flex justify-end">
                    <button
                      type="button"
                      disabled={draftItems.length <= 1}
                      onClick={() => setDraftItems((prev) => prev.filter((_, i) => i !== idx))}
                      title={draftItems.length <= 1 ? 'يجب بقاء عنصر واحد على الأقل' : 'حذف العنصر'}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Add New / Replacement Item */}
            <div className="rounded-xl border border-gold-400/50 bg-amber-50/40 p-4 space-y-3">
              <div className="text-xs font-black text-navy-950">إضافة عنصر جديد أو بديل للسلة</div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-6 items-end">
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">اختر من الكتالوج (اختياري)</label>
                  <select
                    value={addCatalogId}
                    onChange={(e) => handleSelectCatalogProduct(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                  >
                    <option value="">-- عنصر مخصص / يدوي --</option>
                    {catalogOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({formatIqd(p.sell_price)})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">اسم العنصر</label>
                  <input
                    type="text"
                    value={addTitle}
                    onChange={(e) => setAddTitle(e.target.value)}
                    placeholder="اكتب اسم المادة..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">اللون</label>
                  <input
                    type="text"
                    value={addColor}
                    onChange={(e) => setAddColor(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">سعر البيع</label>
                  <input
                    type="number"
                    min={0}
                    dir="ltr"
                    value={addUnitPrice}
                    onChange={(e) => setAddUnitPrice(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-black num-en"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-bold text-slate-600">الكمية:</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    dir="ltr"
                    value={addQty}
                    onChange={(e) => setAddQty(e.target.value)}
                    className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-black num-en"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddDraftItem}
                  className="inline-flex items-center gap-1 rounded-xl bg-navy-950 px-4 py-2 text-xs font-black text-gold-400 hover:bg-navy-900"
                >
                  <Plus className="h-3.5 w-3.5" />
                  إضافة للسلة
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 items-center border-t border-slate-200 pt-3">
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="ملاحظة للمشتري أو سبب التعديل (اختياري)..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <div className="flex flex-wrap items-center justify-end gap-3">
                <div className="text-sm font-black text-navy-950">
                  الإجمالي الجديد: <span className="num-en text-emerald-700">{formatIqd(draftTotal)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingOrder(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingBasket}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-black text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <Save className="h-4 w-4" />
                  {savingBasket ? 'جاري الحفظ...' : 'حفظ محتويات السلة'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </PortalLayout>
    <PrintableReportSheet report={printReport} />
    </>
  );
};
