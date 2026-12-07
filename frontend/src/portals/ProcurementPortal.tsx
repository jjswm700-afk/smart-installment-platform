import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Percent,
  PackagePlus,
  Edit3,
  FileSpreadsheet,
  Download,
  Upload,
  Search,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  ChevronDown,
  Layers,
  X,
  Store,
  Archive,
} from 'lucide-react';
import { PortalLayout } from '../components/layout/PortalLayout';
import { StatusBadge } from '../components/common/StatusBadge';
import { ImagePickerControl } from '../components/common/ImagePickerControl';
import { ReportExportControls } from '../components/common/ReportExportControls';
import { PrintableReportSheet, type PrintReportPayload } from '../components/common/PrintableReportSheet';
import { ShopsManagementSection } from '../components/procurement/ShopsManagementSection';
import { ShopDetailsModal } from '../components/procurement/ShopDetailsModal';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import { exportToExcelXlsx } from '../lib/exportReports';
import { formatDateEn, formatDateTimeEn, formatIqd, formatNumberEn } from '../lib/format';
import type {
  AuditLogItem,
  Category,
  MissingItemRequest,
  Order,
  Principal,
  Product,
  Shop,
  Subcategory,
  SystemColor,
} from '../types';

interface ProcurementPortalProps {
  principal: Principal;
  onLogout: () => void;
}

export const ProcurementPortal: React.FC<ProcurementPortalProps> = ({ principal, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'main' | 'shops' | 'reports'>('main');
  const [refreshing, setRefreshing] = useState(false);
  const [defaultProfitPercent, setDefaultProfitPercent] = useState<number>(10);
  const [marginInput, setMarginInput] = useState<string>('10');
  const [categories, setCategories] = useState<Category[]>([]);
  const [subcategories, setSubcategories] = useState<Subcategory[]>([]);
  const [systemColors, setSystemColors] = useState<SystemColor[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [missingRequests, setMissingRequests] = useState<MissingItemRequest[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [approvedOrders, setApprovedOrders] = useState<Order[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  // Approved baskets procurement fulfillment UI state (Req #9)
  const [basketStatusFilter, setBasketStatusFilter] = useState<string>('');
  const [busyBasketId, setBusyBasketId] = useState<string | null>(null);
  const [rejectBasketOrder, setRejectBasketOrder] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Reports & Audit export state (Req #10)
  const [reportDataset, setReportDataset] = useState<'audit' | 'baskets' | 'catalog'>('audit');
  const [reportSearch, setReportSearch] = useState('');
  const [reportDateFrom, setReportDateFrom] = useState('');
  const [reportDateTo, setReportDateTo] = useState('');
  const [reportActionFilter, setReportActionFilter] = useState('');
  const [printReport, setPrintReport] = useState<PrintReportPayload | null>(null);

  // Missing request fulfillment per-card state
  const [fulfillDrafts, setFulfillDrafts] = useState<
    Record<
      string,
      {
        categoryId: string;
        subcategoryId: string;
        purchasePrice: string;
        sellPrice: string;
        colors: string[];
      }
    >
  >({});

  // Add / Edit product form
  const formRef = useRef<HTMLFormElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [catId, setCatId] = useState('');
  const [subId, setSubId] = useState('');
  const [shopId, setShopId] = useState('');
  const [title, setTitle] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [selectedColors, setSelectedColors] = useState<string[]>(['أسود', 'أبيض']);
  const [colorDropdownOpen, setColorDropdownOpen] = useState(false);
  const [newColorName, setNewColorName] = useState('');
  const [details, setDetails] = useState('');
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [isActive, setIsActive] = useState(true);
  const [savingProduct, setSavingProduct] = useState(false);

  // Excel & ZIP with images import/export
  const excelInputRef = useRef<HTMLInputElement>(null);
  const bundleInputRef = useRef<HTMLInputElement>(null);
  const [importingExcel, setImportingExcel] = useState(false);
  const [importingBundle, setImportingBundle] = useState(false);

  // Catalog search, shop filter, clickable shop details modal & bulk delete
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCatFilter, setCatalogCatFilter] = useState('');
  const [catalogShopFilter, setCatalogShopFilter] = useState('');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeletingProducts, setBulkDeletingProducts] = useState(false);
  const [activeShopModal, setActiveShopModal] = useState<Shop | null>(null);
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [deletingProduct, setDeletingProduct] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  function showToast(type: 'ok' | 'err', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 5000);
  }

  async function loadDashboard(isManualRefresh = false) {
    if (isManualRefresh) setRefreshing(true);
    try {
      const data = await apiRequest<{
        defaultProfitPercent: number;
        categories: Category[];
        subcategories: Subcategory[];
        systemColors: SystemColor[];
        shops: Shop[];
        missingRequests: MissingItemRequest[];
        products: Product[];
        approvedOrders: Order[];
        auditLogs: AuditLogItem[];
      }>('/api/procurement/dashboard');

      setDefaultProfitPercent(data.defaultProfitPercent);
      setMarginInput(String(data.defaultProfitPercent));
      setCategories(data.categories);
      setSubcategories(data.subcategories);
      setSystemColors(data.systemColors);
      setShops(data.shops || []);
      setMissingRequests(data.missingRequests);
      setProducts(data.products);
      setApprovedOrders(data.approvedOrders || []);
      setAuditLogs(data.auditLogs || []);
      setSelectedProductIds((prev) =>
        prev.filter((id) => data.products.some((p) => p.id === id)),
      );

      if (!catId && data.categories.length > 0) {
        const firstCat = data.categories[0].id;
        setCatId(firstCat);
        const firstSub = data.subcategories.find((s) => s.category_id === firstCat);
        if (firstSub) setSubId(firstSub.id);
      }

      // Initialize drafts for pending missing requests
      const firstCatId = data.categories[0]?.id || '';
      const firstSubId = data.subcategories.find((s) => s.category_id === firstCatId)?.id || '';
      setFulfillDrafts((prev) => {
        const next = { ...prev };
        for (const r of data.missingRequests) {
          if (!next[r.id]) {
            next[r.id] = {
              categoryId: firstCatId,
              subcategoryId: firstSubId,
              purchasePrice: '',
              sellPrice: '',
              colors: ['أبيض', 'أسود'],
            };
          }
        }
        return next;
      });
      if (isManualRefresh) {
        showToast('ok', 'تم تحديث بيانات بوابة المشتريات بنجاح');
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تحميل لوحة المشتريات');
    } finally {
      if (isManualRefresh) setRefreshing(false);
    }
  }

  useEffect(() => {
    void loadDashboard();
  }, []);

  const filteredSubcategories = useMemo(
    () => subcategories.filter((s) => s.category_id === catId),
    [catId, subcategories],
  );

  // Readonly Net Profit strictly computed: sellPrice - purchasePrice
  const computedNetProfit = useMemo(() => {
    const buy = Number(purchasePrice || 0);
    const sell = Number(sellPrice || 0);
    if (!Number.isFinite(buy) || !Number.isFinite(sell)) return 0;
    return Math.round(sell - buy);
  }, [purchasePrice, sellPrice]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (catalogCatFilter && p.category_id !== catalogCatFilter) return false;
      if (catalogShopFilter === '__NONE__' && p.shop_id) return false;
      if (catalogShopFilter && catalogShopFilter !== '__NONE__' && p.shop_id !== catalogShopFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.details || '').toLowerCase().includes(q) ||
        p.category_name.toLowerCase().includes(q) ||
        p.subcategory_name.toLowerCase().includes(q) ||
        (p.shop_name || '').toLowerCase().includes(q)
      );
    });
  }, [products, catalogSearch, catalogCatFilter, catalogShopFilter]);

  const allVisibleProductsSelected =
    filteredCatalog.length > 0 && filteredCatalog.every((p) => selectedProductIds.includes(p.id));

  function toggleSelectAllProducts() {
    if (allVisibleProductsSelected) {
      const visibleIds = new Set(filteredCatalog.map((p) => p.id));
      setSelectedProductIds((prev) => prev.filter((id) => !visibleIds.has(id)));
    } else {
      const merged = new Set([...selectedProductIds, ...filteredCatalog.map((p) => p.id)]);
      setSelectedProductIds(Array.from(merged));
    }
  }

  function toggleProductSelection(id: string) {
    setSelectedProductIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function openShopDetailsForProduct(p: Product) {
    if (!p.shop_id && !p.shop_name) return;
    const matched = shops.find((s) => s.id === p.shop_id);
    if (matched) {
      setActiveShopModal(matched);
      return;
    }
    setActiveShopModal({
      id: p.shop_id || '',
      shop_name: p.shop_name || 'محل مورّد',
      phone1: p.shop_phone1 || '—',
      phone2: p.shop_phone2 || null,
      address: p.shop_address || '—',
      location_url: p.shop_location_url || null,
    });
  }

  function handlePurchasePriceChange(val: string) {
    setPurchasePrice(val);
    const num = Number(val);
    if (Number.isFinite(num) && num >= 0 && val !== '') {
      const autoSell = Math.round(num * (1 + defaultProfitPercent / 100));
      setSellPrice(String(autoSell));
    }
  }

  async function handleSaveMargin(applyToAll: boolean) {
    const pct = Number(marginInput);
    if (!Number.isFinite(pct) || pct < 0) {
      showToast('err', 'يرجى إدخال نسبة ربح صحيحة');
      return;
    }
    if (
      applyToAll &&
      !window.confirm(`هل تريد تحديث سعر البيع لكافة المواد (${products.length} مادة) بهامش ربح ${pct}%؟`)
    ) {
      return;
    }
    try {
      const res = await apiRequest<{ defaultProfitPercent: number; updatedProductsCount: number }>(
        '/api/procurement/profit-margin',
        {
          method: 'PUT',
          body: JSON.stringify({ defaultProfitPercent: pct, applyToAll }),
        },
      );
      setDefaultProfitPercent(res.defaultProfitPercent);
      await loadDashboard();
      showToast(
        'ok',
        applyToAll
          ? `تم حفظ هامش الربح (${pct}%) وتحديث أسعار ${res.updatedProductsCount} مادة بنجاح`
          : `تم تحديث نسبة الربح الافتراضية إلى ${pct}%`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر حفظ هامش الربح');
    }
  }

  async function handleAddSystemColor() {
    const name = newColorName.trim();
    if (!name) return;
    try {
      const res = await apiRequest<{ systemColors: SystemColor[] }>('/api/procurement/colors', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setSystemColors(res.systemColors);
      if (!selectedColors.includes(name)) {
        setSelectedColors((prev) => [...prev, name]);
      }
      setNewColorName('');
      showToast('ok', `تمت إضافة اللون "${name}" إلى ألوان النظام`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر إضافة اللون');
    }
  }

  async function handleDeleteSystemColor(name: string) {
    try {
      const res = await apiRequest<{ systemColors: SystemColor[] }>(
        `/api/procurement/colors/${encodeURIComponent(name)}`,
        { method: 'DELETE' },
      );
      setSystemColors(res.systemColors);
      setSelectedColors((prev) => prev.filter((c) => c !== name));
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر حذف اللون');
    }
  }

  function resetProductForm() {
    setEditingId(null);
    setShopId('');
    setTitle('');
    setPurchasePrice('');
    setSellPrice('');
    setSelectedColors(['أسود', 'أبيض']);
    setDetails('');
    setImageUrlInput('');
    setImageFile(null);
    if (imagePreviewUrl && imagePreviewUrl.startsWith('blob:')) URL.revokeObjectURL(imagePreviewUrl);
    setImagePreviewUrl(null);
    setIsActive(true);
  }

  function startEditProduct(p: Product) {
    setEditingId(p.id);
    setCatId(p.category_id);
    setSubId(p.subcategory_id);
    setShopId(p.shop_id || '');
    setTitle(p.title);
    setPurchasePrice(String(p.purchase_price ?? 0));
    setSellPrice(String(p.sell_price));
    setSelectedColors(Array.isArray(p.colors) && p.colors.length > 0 ? p.colors : ['أسود']);
    setDetails(p.details || '');
    setImageUrlInput(p.image_url);
    setImageFile(null);
    setImagePreviewUrl(p.image_url);
    setIsActive(p.is_active ?? true);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleSubmitProduct(e: React.FormEvent) {
    e.preventDefault();
    if (selectedColors.length === 0) {
      showToast('err', 'يرجى اختيار لون واحد متوفر على الأقل');
      return;
    }
    if (!imageFile && !imageUrlInput.trim()) {
      showToast('err', 'يرجى رفع صورة للمادة أو لصق رابط صورة مباشر');
      return;
    }

    setSavingProduct(true);
    try {
      const fd = new FormData();
      fd.append('categoryId', catId);
      fd.append('subcategoryId', subId);
      fd.append('shopId', shopId);
      fd.append('title', title.trim());
      fd.append('purchasePrice', String(Math.round(Number(purchasePrice))));
      fd.append('sellPrice', String(Math.round(Number(sellPrice))));
      fd.append('colors', JSON.stringify(selectedColors));
      fd.append('details', details.trim());
      fd.append('isActive', String(isActive));
      if (imageFile) {
        fd.append('image', imageFile);
      } else {
        fd.append('imageUrl', imageUrlInput.trim());
      }

      if (editingId) {
        await apiRequest(`/api/procurement/products/${editingId}`, { method: 'PUT', body: fd });
        showToast('ok', `تم تعديل المادة "${title}" بنجاح`);
      } else {
        await apiRequest('/api/procurement/products', { method: 'POST', body: fd });
        showToast('ok', `تمت إضافة المادة "${title}" إلى الكتالوج بنجاح`);
      }

      resetProductForm();
      await loadDashboard();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر حفظ المادة');
    } finally {
      setSavingProduct(false);
    }
  }

  async function handleConfirmDeleteProduct() {
    if (!productToDelete) return;
    setDeletingProduct(true);
    try {
      const target = productToDelete;
      await apiRequest(`/api/procurement/products/${target.id}`, { method: 'DELETE' });
      if (editingId === target.id) {
        resetProductForm();
      }
      setProductToDelete(null);
      await loadDashboard();
      showToast('ok', `تم حذف المادة "${target.title}" وإخفاؤها عن المستخدمين بنجاح`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر حذف المادة');
    } finally {
      setDeletingProduct(false);
    }
  }

  async function handleFulfillMissing(reqItem: MissingItemRequest) {
    const draft = fulfillDrafts[reqItem.id];
    if (!draft) return;
    const buy = Math.round(Number(draft.purchasePrice));
    const sell = Math.round(Number(draft.sellPrice));
    if (!Number.isFinite(buy) || buy <= 0 || !Number.isFinite(sell) || sell <= 0) {
      showToast('err', 'يرجى إدخال سعر الشراء وسعر البيع للمادة المطلوبة');
      return;
    }

    try {
      const fd = new FormData();
      fd.append('categoryId', draft.categoryId);
      fd.append('subcategoryId', draft.subcategoryId);
      fd.append('title', reqItem.item_name);
      fd.append('purchasePrice', String(buy));
      fd.append('sellPrice', String(sell));
      fd.append('colors', JSON.stringify(draft.colors));
      fd.append('details', reqItem.specs);

      await apiRequest(`/api/procurement/missing-requests/${reqItem.id}/fulfill`, {
        method: 'POST',
        body: fd,
      });

      await loadDashboard();
      showToast('ok', `تمت إضافة "${reqItem.item_name}" للمتجر وإرسال إشعار توفر للمشتري فوراً!`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر توفير المادة');
    }
  }

  async function handleImportExcel(file: File | undefined) {
    if (!file) return;
    setImportingExcel(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<{ importedCount: number; skippedCount: number; errors: string[] }>(
        '/api/procurement/import-excel',
        { method: 'POST', body: fd },
      );
      await loadDashboard();
      showToast(
        'ok',
        `تم استيراد ${res.importedCount} مادة بنجاح` +
          (res.skippedCount > 0 ? ` (تم تخطي ${res.skippedCount} صفوف غير صالحة)` : ''),
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر استيراد ملف Excel');
    } finally {
      setImportingExcel(false);
    }
  }

  async function handleImportWithImages(file: File | undefined) {
    if (!file) return;
    setImportingBundle(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<{
        importedCount: number;
        shopsImportedCount: number;
        skippedCount: number;
        errors: string[];
      }>('/api/procurement/import-with-images', { method: 'POST', body: fd });
      await loadDashboard();
      showToast(
        'ok',
        `تم استيراد ${res.importedCount} مادة مع صورها` +
          (res.shopsImportedCount > 0 ? ` و${res.shopsImportedCount} محل` : '') +
          (res.skippedCount > 0 ? ` (تخطي ${res.skippedCount})` : ''),
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر استيراد المواد مع الصور');
    } finally {
      setImportingBundle(false);
    }
  }

  async function handleConfirmBulkDeleteProducts() {
    if (selectedProductIds.length === 0) return;
    setBulkDeletingProducts(true);
    try {
      const res = await apiRequest<{ deletedCount: number }>('/api/procurement/products/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedProductIds }),
      });
      if (editingId && selectedProductIds.includes(editingId)) {
        resetProductForm();
      }
      setBulkDeleteOpen(false);
      setSelectedProductIds([]);
      await loadDashboard();
      showToast('ok', `تم حذف ${res.deletedCount} مادة محددة وإخفاؤها عن المستخدمين بنجاح`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر حذف المواد المحددة');
    } finally {
      setBulkDeletingProducts(false);
    }
  }

  async function handleUpdateBasketProcurementStatus(
    orderId: string,
    procurementStatus: 'تم التجهيز والاستلام' | 'لم يتم التجهيز',
    reason?: string,
  ) {
    setBusyBasketId(orderId);
    try {
      await apiRequest(`/api/procurement/orders/${orderId}/procurement-status`, {
        method: 'POST',
        body: JSON.stringify({ procurementStatus, reason: reason?.trim() || undefined }),
      });
      await loadDashboard();
      showToast(
        'ok',
        procurementStatus === 'تم التجهيز والاستلام'
          ? `تم تثبيت حالة السلة ${orderId} إلى (تم التجهيز والاستلام)`
          : `تم تسجيل تعذر تجهيز السلة ${orderId} واستبعادها من الذمم بنجاح`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تحديث حالة السلة');
    } finally {
      setBusyBasketId(null);
    }
  }

  async function handleSubmitRejectBasket(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectBasketOrder) return;
    if (rejectReason.trim().length < 3) {
      showToast('err', 'يرجى إدخال سبب عدم التجهيز (3 أحرف على الأقل)');
      return;
    }
    const targetId = rejectBasketOrder.id;
    await handleUpdateBasketProcurementStatus(targetId, 'لم يتم التجهيز', rejectReason.trim());
    setRejectBasketOrder(null);
    setRejectReason('');
  }

  const filteredBaskets = useMemo(() => {
    if (!basketStatusFilter) return approvedOrders;
    return approvedOrders.filter((o) => (o.procurement_status || 'بانتظار التوفير') === basketStatusFilter);
  }, [approvedOrders, basketStatusFilter]);

  const pendingBasketsCount = useMemo(
    () => approvedOrders.filter((o) => (o.procurement_status || 'بانتظار التوفير') === 'بانتظار التوفير').length,
    [approvedOrders],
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

  const filteredReportBaskets = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return approvedOrders.filter((o) => {
      if (reportActionFilter && (o.procurement_status || 'بانتظار التوفير') !== reportActionFilter) return false;
      const d = (o.approved_at || o.created_at || '').slice(0, 10);
      if (reportDateFrom && d < reportDateFrom) return false;
      if (reportDateTo && d > reportDateTo) return false;
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        o.user_id.toLowerCase().includes(q) ||
        (o.customer_name || '').toLowerCase().includes(q) ||
        (o.procurement_note || '').toLowerCase().includes(q)
      );
    });
  }, [approvedOrders, reportSearch, reportDateFrom, reportDateTo, reportActionFilter]);

  const filteredReportCatalog = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (reportActionFilter && p.category_id !== reportActionFilter) return false;
      if (!q) return true;
      return p.title.toLowerCase().includes(q) || p.category_name.toLowerCase().includes(q);
    });
  }, [products, reportSearch, reportActionFilter]);

  function triggerPrintReport(payload: PrintReportPayload) {
    setPrintReport(payload);
    setTimeout(() => window.print(), 140);
  }

  function handleExportActiveReportPdf() {
    if (reportDataset === 'audit') {
      triggerPrintReport({
        title: 'تقرير سجل عمليات وإجراءات المشتريات',
        printedBy: principal.fullName || principal.username || 'مسؤول المشتريات',
        meta: [
          { label: 'من تاريخ', value: reportDateFrom || 'البداية' },
          { label: 'إلى تاريخ', value: reportDateTo || 'حتى الآن' },
          { label: 'عدد السجلات', value: formatNumberEn(filteredReportAuditLogs.length) },
        ],
        columns: ['التاريخ', 'الإجراء', 'الموظف', 'المرجع', 'المستفيد', 'المبلغ', 'التفاصيل'],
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
    if (reportDataset === 'baskets') {
      triggerPrintReport({
        title: 'تقرير السلات المطلوب توفيرها وحالات الاستلام',
        printedBy: principal.fullName || principal.username || 'مسؤول المشتريات',
        meta: [{ label: 'عدد السلات', value: formatNumberEn(filteredReportBaskets.length) }],
        columns: ['رقم الطلب', 'المشتري', 'حالة المشتريات', 'الإجمالي', 'ملاحظة التوفير / سبب الرفض', 'تاريخ الاعتماد'],
        rows: filteredReportBaskets.map((o) => [
          o.id,
          `${o.customer_name || o.user_id} (${o.user_id})`,
          o.procurement_status || 'بانتظار التوفير',
          formatIqd(o.final_total),
          o.procurement_note || '—',
          formatDateEn(o.approved_at || o.created_at),
        ]),
      });
      return;
    }
    triggerPrintReport({
      title: 'تقرير كتالوج المواد والأسعار والربح',
      printedBy: principal.fullName || principal.username || 'مسؤول المشتريات',
      meta: [{ label: 'عدد المواد', value: formatNumberEn(filteredReportCatalog.length) }],
      columns: ['التصنيف', 'اسم المادة', 'سعر الشراء', 'سعر البيع', 'صافي الربح', 'الحالة'],
      rows: filteredReportCatalog.map((p) => {
        const buy = Number(p.purchase_price ?? 0);
        return [
          `${p.category_name} / ${p.subcategory_name}`,
          p.title,
          formatIqd(buy),
          formatIqd(p.sell_price),
          formatIqd(p.sell_price - buy),
          p.is_active ? 'فعالة' : 'معطلة',
        ];
      }),
    });
  }

  function handleExportActiveReportExcel() {
    if (reportDataset === 'audit') {
      exportToExcelXlsx({
        filename: `تقرير_سجل_المشتريات_${new Date().toISOString().slice(0, 10)}.xlsx`,
        sheetName: 'سجل المشتريات',
        title: 'المنصة الإلكترونية - سجل عمليات المشتريات',
        rows: filteredReportAuditLogs,
        columns: [
          { header: 'التاريخ والوقت', value: (l) => formatDateTimeEn(l.created_at) },
          { header: 'الإجراء', value: (l) => l.action_label },
          { header: 'الموظف', value: (l) => l.actor_name || l.actor_username || '' },
          { header: 'رقم المرجع', value: (l) => l.entity_id || '' },
          { header: 'المستفيد', value: (l) => l.target_user_id || '' },
          { header: 'المبلغ (د.ع)', value: (l) => (l.amount !== null ? l.amount : '') },
          { header: 'التفاصيل', value: (l) => l.details || '' },
        ],
      });
      return;
    }
    if (reportDataset === 'baskets') {
      exportToExcelXlsx({
        filename: `تقرير_السلات_المطلوب_توفيرها_${new Date().toISOString().slice(0, 10)}.xlsx`,
        sheetName: 'السلات المطلوبة',
        title: 'المنصة الإلكترونية - السلات المطلوب توفيرها',
        rows: filteredReportBaskets,
        columns: [
          { header: 'رقم الطلب', value: (o) => o.id },
          { header: 'معرف المشتري', value: (o) => o.user_id },
          { header: 'اسم المشتري', value: (o) => o.customer_name || '' },
          { header: 'حالة التوفير', value: (o) => o.procurement_status || 'بانتظار التوفير' },
          { header: 'الإجمالي (د.ع)', value: (o) => o.final_total },
          { header: 'سبب الرفض / الملاحظة', value: (o) => o.procurement_note || '' },
          { header: 'تاريخ الاعتماد', value: (o) => formatDateEn(o.approved_at || o.created_at) },
        ],
      });
      return;
    }
    exportToExcelXlsx({
      filename: `تقرير_كتالوج_المواد_${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'الكتالوج',
      title: 'المنصة الإلكترونية - تقرير كتالوج المواد',
      rows: filteredReportCatalog,
      columns: [
        { header: 'التصنيف الرئيسي', value: (p) => p.category_name },
        { header: 'التصنيف الفرعي', value: (p) => p.subcategory_name },
        { header: 'اسم المادة', value: (p) => p.title },
        { header: 'سعر الشراء (د.ع)', value: (p) => p.purchase_price ?? 0 },
        { header: 'سعر البيع (د.ع)', value: (p) => p.sell_price },
        { header: 'صافي الربح (د.ع)', value: (p) => p.sell_price - Number(p.purchase_price ?? 0) },
        { header: 'الحالة', value: (p) => (p.is_active ? 'فعالة' : 'معطلة') },
      ],
    });
  }

  const pendingMissing = missingRequests.filter((m) => m.status === 'بانتظار مسؤول المشتريات');

  return (
    <>
    <PortalLayout
      principal={principal}
      roleTitle="مسؤول المشتريات والكتالوج"
      activeTab={activeTab}
      onTabChange={(id) => setActiveTab(id as typeof activeTab)}
      onLogout={onLogout}
      onRefresh={() => loadDashboard(true)}
      refreshing={refreshing}
      tabs={[
        {
          id: 'main',
          label: 'السلات المطلوب توفيرها والكتالوج',
          icon: <Layers className="h-4 w-4" />,
          badge: pendingBasketsCount > 0 ? pendingBasketsCount : products.length,
        },
        {
          id: 'shops',
          label: 'جدول المحلات المورّدة',
          icon: <Store className="h-4 w-4" />,
          badge: shops.length,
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

      {activeTab === 'main' && (
      <div className="space-y-6">
        {/* 0. DEDICATED APPROVED BASKETS SECTION (Req #8 & #9) */}
        <section id="approved-baskets-section" className="rounded-2xl border-2 border-gold-500/60 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-navy-950">السلات المطلوب توفيرها</h2>
                <span className="rounded-full bg-navy-950 px-2.5 py-0.5 text-xs font-black text-gold-400 num-en">
                  {formatNumberEn(pendingBasketsCount)} بانتظار التوفير
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                السلات المعتمدة نهائياً من المجهز — اختر لكل سلة إما (تم التجهيز والاستلام) أو (لم يتم التجهيز) مع إدخال السبب.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                ['', 'الكل'],
                ['بانتظار التوفير', 'بانتظار التوفير'],
                ['تم التجهيز والاستلام', 'تم التجهيز والاستلام'],
                ['لم يتم التجهيز', 'لم يتم التجهيز'],
              ].map(([val, label]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setBasketStatusFilter(val)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    basketStatusFilter === val
                      ? 'bg-navy-950 text-gold-400'
                      : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredBaskets.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-6 text-center text-sm font-bold text-slate-500">
              لا توجد سلات معتمدة مطابقة لهذا التصنيف حالياً.
            </p>
          ) : (
            <div className="space-y-4">
              {filteredBaskets.map((basket) => {
                const pStatus = basket.procurement_status || 'بانتظار التوفير';
                const isBusy = busyBasketId === basket.id;
                const isWaiting = pStatus === 'بانتظار التوفير';
                return (
                  <div
                    key={basket.id}
                    className={`rounded-2xl border p-4 space-y-3 ${
                      isWaiting
                        ? 'border-amber-300 bg-amber-50/30'
                        : pStatus === 'تم التجهيز والاستلام'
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
                          disabled={isBusy || pStatus === 'تم التجهيز والاستلام'}
                          onClick={() => void handleUpdateBasketProcurementStatus(basket.id, 'تم التجهيز والاستلام')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          تم التجهيز والاستلام
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectBasketOrder(basket);
                            setRejectReason(basket.procurement_note || '');
                          }}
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

        {/* 1. MISSING ITEM REQUESTS AT THE VERY TOP */}
        <section className="rounded-2xl border border-gold-400/50 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-black text-navy-950">
                طلبات المواد غير الموجودة الواردة من المستخدمين ({pendingMissing.length} بانتظار التوفير)
              </h2>
              <p className="text-xs text-slate-500">
                أدخل سعر الشراء وسعر البيع واضغط لإضافتها فوراً للمتجر وإرسال إشعار توفر للمشتري.
              </p>
            </div>
          </div>

          {missingRequests.length === 0 ? (
            <p className="text-sm text-slate-500">لا توجد طلبات مواد غير موجودة حالياً.</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {missingRequests.map((req) => {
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
                              setFulfillDrafts((prev) => ({
                                ...prev,
                                [req.id]: { ...draft, categoryId: cid, subcategoryId: firstSub },
                              }));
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
                            onChange={(e) =>
                              setFulfillDrafts((prev) => ({
                                ...prev,
                                [req.id]: { ...draft, subcategoryId: e.target.value },
                              }))
                            }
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
                              setFulfillDrafts((prev) => ({
                                ...prev,
                                [req.id]: { ...draft, purchasePrice: buyStr, sellPrice: autoSell },
                              }));
                            }}
                            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold num-en"
                          />
                          <input
                            type="number"
                            dir="ltr"
                            placeholder="سعر البيع للمستخدم (د.ع)"
                            value={draft.sellPrice}
                            onChange={(e) =>
                              setFulfillDrafts((prev) => ({
                                ...prev,
                                [req.id]: { ...draft, sellPrice: e.target.value },
                              }))
                            }
                            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold num-en"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleFulfillMissing(req)}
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

        {/* 2. DEFAULT PROFIT MARGIN + EXCEL BULK IMPORT */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <Percent className="h-5 w-5 text-gold-500" />
              <h3 className="text-base font-black text-navy-950">إدارة هامش الربح الافتراضي</h3>
            </div>
            <p className="text-xs text-slate-500">
              يُستخدم لحساب سعر البيع تلقائياً عند إدخال سعر الشراء (الحالي:{' '}
              <strong className="num-en text-navy-950">{defaultProfitPercent}%</strong>).
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                dir="ltr"
                step="0.5"
                min={0}
                max={300}
                value={marginInput}
                onChange={(e) => setMarginInput(e.target.value)}
                className="w-28 rounded-xl border border-slate-300 px-3 py-2 text-sm font-black num-en"
              />
              <span className="text-sm font-bold text-slate-600">%</span>
              <button
                type="button"
                onClick={() => void handleSaveMargin(false)}
                className="rounded-xl bg-navy-950 px-4 py-2 text-xs font-bold text-gold-400 hover:bg-navy-900"
              >
                حفظ النسبة
              </button>
              <button
                type="button"
                onClick={() => void handleSaveMargin(true)}
                className="rounded-xl bg-gold-500 px-4 py-2 text-xs font-black text-navy-950 hover:bg-gold-400"
              >
                تطبيق النسبة على كافة المواد
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
              <h3 className="text-base font-black text-navy-950">تصدير واستيراد الكتالوج (Excel ومع الصور)</h3>
            </div>
            <p className="text-xs text-slate-500">
              يمكنك تصدير أو استيراد كافة المواد مع صورها الحقيقية وبيانات المحلات كحزمة ZIP متكاملة أو ملف Excel مباشر.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  void downloadAuthenticatedFile('/api/procurement/export-with-images', 'catalog-with-images.zip')
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-navy-950 px-4 py-2.5 text-xs font-black text-gold-400 hover:bg-navy-900"
              >
                <Archive className="h-4 w-4" />
                تصدير كافة المواد مع الصور
              </button>
              <button
                type="button"
                disabled={importingBundle}
                onClick={() => bundleInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gold-500 px-4 py-2.5 text-xs font-black text-navy-950 hover:bg-gold-400 disabled:opacity-60"
              >
                <Upload className="h-4 w-4" />
                {importingBundle ? 'جاري الاستيراد...' : 'استيراد كافة المواد مع الصور'}
              </button>
              <button
                type="button"
                onClick={() => void downloadAuthenticatedFile('/api/procurement/excel-template', 'catalog-template.xlsx')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-navy-950/20 bg-slate-50 px-3.5 py-2 text-xs font-bold text-navy-950 hover:bg-slate-100"
              >
                <Download className="h-4 w-4 text-gold-600" />
                تحميل قالب Excel
              </button>
              <button
                type="button"
                disabled={importingExcel}
                onClick={() => excelInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <Upload className="h-4 w-4" />
                {importingExcel ? 'جاري الاستيراد...' : 'استيراد Excel سريع'}
              </button>
              <input
                ref={excelInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  void handleImportExcel(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <input
                ref={bundleInputRef}
                type="file"
                accept=".zip,.xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  void handleImportWithImages(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          </div>
        </div>

        {/* 3. ADD / EDIT PRODUCT FORM */}
        <form
          ref={formRef}
          onSubmit={handleSubmitProduct}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <PackagePlus className="h-5 w-5 text-gold-500" />
              <h2 className="text-lg font-black text-navy-950">
                {editingId ? `تعديل المادة (${editingId})` : 'إضافة مادة جديدة إلى الكتالوج'}
              </h2>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetProductForm}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
                إلغاء التعديل
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">الصنف الأول (الرئيسي) *</label>
              <select
                value={catId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setCatId(cid);
                  const first = subcategories.find((s) => s.category_id === cid);
                  setSubId(first?.id || '');
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold"
                required
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">الصنف الثاني (الفرعي) *</label>
              <select
                value={subId}
                onChange={(e) => setSubId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold"
                required
              >
                {filteredSubcategories.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">اسم المادة *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: سبلت LG انفرتر 2 طن"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold"
                required
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-bold text-navy-950">المحل المورّد (اختياري)</label>
                <button
                  type="button"
                  onClick={() => setActiveTab('shops')}
                  className="text-[11px] font-bold text-gold-600 hover:underline"
                >
                  + إدارة المحلات
                </button>
              </div>
              <select
                value={shopId}
                onChange={(e) => setShopId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold"
              >
                <option value="">مخزون المنصة الرئيسي (بدون محل محدد)</option>
                {shops.map((sh) => (
                  <option key={sh.id} value={sh.id}>
                    {sh.shop_name} — {sh.address}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">سعر الشراء (د.ع) *</label>
              <input
                type="number"
                dir="ltr"
                min={0}
                value={purchasePrice}
                onChange={(e) => handlePurchasePriceChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-black num-en"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">سعر البيع للمستخدمين (د.ع) *</label>
              <input
                type="number"
                dir="ltr"
                min={0}
                value={sellPrice}
                onChange={(e) => setSellPrice(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-black num-en"
                required
              />
            </div>

            {/* STRICT READONLY / DISABLED NET PROFIT FIELD */}
            <div>
              <label className="block text-xs font-bold text-emerald-800 mb-1">
                صافي الربح (سعر البيع − سعر الشراء) — للقراءة فقط
              </label>
              <input
                type="text"
                dir="ltr"
                readOnly
                disabled
                value={formatIqd(computedNetProfit)}
                className="w-full cursor-not-allowed rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-black text-emerald-700 num-en"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Interactive Multi-Select Colors Dropdown */}
            <div className="space-y-3">
              <div className="relative">
                <label className="block text-xs font-bold text-navy-950 mb-1">
                  الألوان المتوفرة (اختيار متعدد + إضافة/حذف) *
                </label>
                <button
                  type="button"
                  onClick={() => setColorDropdownOpen(!colorDropdownOpen)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-navy-950"
                >
                  <span>
                    {selectedColors.length > 0 ? selectedColors.join('، ') : 'اختر الألوان المتوفرة...'}
                  </span>
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                </button>

                {colorDropdownOpen && (
                  <div className="absolute z-20 mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 shadow-xl space-y-2.5">
                    <div className="max-h-48 overflow-y-auto grid grid-cols-2 gap-1.5">
                      {systemColors.map((col) => {
                        const checked = selectedColors.includes(col.name);
                        return (
                          <div
                            key={col.name}
                            className="flex items-center justify-between rounded-lg border border-slate-100 px-2.5 py-1.5 hover:bg-slate-50"
                          >
                            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer flex-1">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedColors((prev) => [...prev, col.name]);
                                  } else {
                                    setSelectedColors((prev) => prev.filter((c) => c !== col.name));
                                  }
                                }}
                                className="rounded text-gold-500"
                              />
                              <span>{col.name}</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSystemColor(col.name)}
                              className="text-rose-500 hover:text-rose-700 p-0.5"
                              title={`حذف اللون ${col.name} من النظام`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex gap-2 border-t border-slate-200 pt-2">
                      <input
                        type="text"
                        value={newColorName}
                        onChange={(e) => setNewColorName(e.target.value)}
                        placeholder="أضف لوناً جديداً للنظام..."
                        className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleAddSystemColor()}
                        className="inline-flex items-center gap-1 rounded-lg bg-navy-950 px-3 py-1.5 text-xs font-bold text-gold-400"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        إضافة
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">التفاصيل والمواصفات الكاملة</label>
                <textarea
                  rows={4}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="أدخل المواصفات الكاملة والضمان والأبعاد..."
                  className="w-full rounded-xl border border-slate-300 p-3 text-sm"
                />
              </div>
            </div>

            <div className="space-y-3">
              <ImagePickerControl
                label="صورة المادة (من الهاتف/الحاسوب أو الكاميرا)"
                previewUrl={imagePreviewUrl}
                onSelectFile={(file, objUrl) => {
                  setImageFile(file);
                  setImagePreviewUrl(objUrl);
                }}
                onClear={() => {
                  setImageFile(null);
                  setImageUrlInput('');
                  setImagePreviewUrl(null);
                }}
              />

              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">أو لصق رابط صورة مباشر (اختياري)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={imageUrlInput}
                  onChange={(e) => {
                    setImageUrlInput(e.target.value);
                    if (!imageFile) setImagePreviewUrl(e.target.value || null);
                  }}
                  placeholder="/uploads/products/... أو https://..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              {editingId && (
                <label className="inline-flex items-center gap-2 text-xs font-bold text-navy-950 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded"
                  />
                  المادة ظاهرة ومتوفرة في المتجر للمشترين
                </label>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    const current = products.find((item) => item.id === editingId);
                    if (current) setProductToDelete(current);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-black text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-4 w-4" />
                  حذف هذه المادة
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={savingProduct}
              className="rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 px-8 py-3 text-sm font-black text-navy-950 shadow-md hover:brightness-105 disabled:opacity-60"
            >
              {savingProduct
                ? 'جاري الحفظ...'
                : editingId
                  ? 'حفظ تعديلات المادة'
                  : 'إضافة المادة إلى الكتالوج'}
            </button>
          </div>
        </form>

        {/* 4. FULL CATALOG LIST (>= 200 ITEMS) */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-black text-navy-950">
                كتالوج المواد الكامل (<span className="num-en">{formatNumberEn(filteredCatalog.length)}</span> من{' '}
                <span className="num-en">{formatNumberEn(products.length)}</span> مادة)
              </h2>
              {selectedProductIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBulkDeleteOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-black text-white shadow-sm hover:bg-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  حذف المواد المحددة ({formatNumberEn(selectedProductIds.length)})
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="بحث فوري في الكتالوج أو المحل..."
                  className="rounded-xl border border-slate-300 py-2 pr-9 pl-3 text-xs w-56"
                />
              </div>
              <select
                value={catalogCatFilter}
                onChange={(e) => setCatalogCatFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
              >
                <option value="">كل التصنيفات</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={catalogShopFilter}
                onChange={(e) => setCatalogShopFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
              >
                <option value="">كل المحلات</option>
                <option value="__NONE__">مخزون المنصة الرئيسي</option>
                {shops.map((sh) => (
                  <option key={sh.id} value={sh.id}>
                    {sh.shop_name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  void downloadAuthenticatedFile('/api/procurement/export-with-images', 'catalog-with-images.zip')
                }
                className="inline-flex items-center gap-1 rounded-xl bg-navy-950 px-3 py-2 text-xs font-bold text-gold-400 hover:bg-navy-900"
              >
                <Download className="h-3.5 w-3.5" />
                تصدير مع الصور
              </button>
              <button
                type="button"
                disabled={importingBundle}
                onClick={() => bundleInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <Upload className="h-3.5 w-3.5" />
                استيراد مع الصور
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-navy-950 text-white">
                  <th className="p-2.5 text-right w-10">
                    <input
                      type="checkbox"
                      aria-label="تحديد الكل"
                      checked={allVisibleProductsSelected}
                      onChange={toggleSelectAllProducts}
                      className="rounded text-gold-500"
                    />
                  </th>
                  <th className="p-2.5 text-right font-bold">الصورة</th>
                  <th className="p-2.5 text-right font-bold">المادة والتصنيف</th>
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
                  return (
                    <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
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
                      <td className="p-2.5">
                        <div className="font-bold text-navy-950">{p.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {p.category_name} / {p.subcategory_name}
                        </div>
                      </td>
                      <td className="p-2.5">
                        {p.shop_id && p.shop_name ? (
                          <button
                            type="button"
                            onClick={() => openShopDetailsForProduct(p)}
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
                            onClick={() => startEditProduct(p)}
                            className="inline-flex items-center gap-1 rounded-lg bg-navy-950 px-3 py-1.5 text-xs font-bold text-gold-400 hover:bg-navy-900"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => setProductToDelete(p)}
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
          </div>
        </section>
      </div>
      )}

      {/* TAB 1B: SUPPLIER SHOPS MANAGEMENT (جدول المحلات المنفصل) */}
      {activeTab === 'shops' && (
        <ShopsManagementSection
          shops={shops}
          onReload={() => loadDashboard()}
          onToast={showToast}
        />
      )}

      {/* TAB 2: PROCUREMENT REPORTS & AUDIT LOGS */}
      {activeTab === 'reports' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            {[
              { id: 'audit', label: 'سجل إجراءات المشتريات (التدقيق)' },
              { id: 'baskets', label: 'تقرير السلات المطلوب توفيرها' },
              { id: 'catalog', label: 'تقرير كتالوج المواد' },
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
                ? 'سجل إجراءات مسؤول المشتريات'
                : reportDataset === 'baskets'
                ? 'تقرير السلات المطلوب توفيرها وحالة التسليم'
                : 'تقرير كتالوج المنتجات والأرباح'
            }
            subtitle="تصدير فوري بصيغة PDF أو Excel (.xlsx) باللغة العربية RTL"
            search={reportSearch}
            onSearchChange={setReportSearch}
            dateFrom={reportDataset !== 'catalog' ? reportDateFrom : undefined}
            onDateFromChange={reportDataset !== 'catalog' ? setReportDateFrom : undefined}
            dateTo={reportDataset !== 'catalog' ? reportDateTo : undefined}
            onDateToChange={reportDataset !== 'catalog' ? setReportDateTo : undefined}
            selectFilter={
              reportDataset === 'audit'
                ? {
                    label: 'نوع الإجراء',
                    value: reportActionFilter,
                    options: [{ value: '', label: 'كل الإجراءات' }, ...uniqueAuditActions],
                    onChange: setReportActionFilter,
                  }
                : reportDataset === 'baskets'
                ? {
                    label: 'حالة التوفير',
                    value: reportActionFilter,
                    options: [
                      { value: '', label: 'كل الحالات' },
                      { value: 'بانتظار التوفير', label: 'بانتظار التوفير' },
                      { value: 'تم التجهيز والاستلام', label: 'تم التجهيز والاستلام' },
                      { value: 'لم يتم التجهيز', label: 'لم يتم التجهيز' },
                    ],
                    onChange: setReportActionFilter,
                  }
                : {
                    label: 'التصنيف',
                    value: reportActionFilter,
                    options: [{ value: '', label: 'كل التصنيفات' }, ...categories.map((c) => ({ value: c.id, label: c.name }))],
                    onChange: setReportActionFilter,
                  }
            }
            totalCount={
              reportDataset === 'audit'
                ? filteredReportAuditLogs.length
                : reportDataset === 'baskets'
                ? filteredReportBaskets.length
                : filteredReportCatalog.length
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
                    <th className="p-3 text-right font-bold">المبلغ</th>
                    <th className="p-3 text-right font-bold">التفاصيل</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReportAuditLogs.map((l) => (
                    <tr key={l.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="p-2.5 num-en text-slate-600">{formatDateTimeEn(l.created_at)}</td>
                      <td className="p-2.5 font-bold text-navy-950">{l.action_label}</td>
                      <td className="p-2.5">{l.actor_name || l.actor_username || '—'}</td>
                      <td className="p-2.5 num-en font-bold">{l.entity_id || '—'}</td>
                      <td className="p-2.5 num-en">{l.amount !== null ? formatIqd(l.amount) : '—'}</td>
                      <td className="p-2.5 text-slate-700">{l.details || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {reportDataset === 'baskets' && (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-navy-950 text-white">
                    <th className="p-3 text-right font-bold">رقم السلة</th>
                    <th className="p-3 text-right font-bold">المشتري</th>
                    <th className="p-3 text-right font-bold">حالة التوفير</th>
                    <th className="p-3 text-right font-bold">الإجمالي</th>
                    <th className="p-3 text-right font-bold">الملاحظة / السبب</th>
                    <th className="p-3 text-right font-bold">التاريخ</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReportBaskets.map((o) => (
                    <tr key={o.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="p-2.5 num-en font-bold">{o.id}</td>
                      <td className="p-2.5 font-bold">{o.customer_name || o.user_id}</td>
                      <td className="p-2.5"><StatusBadge status={o.procurement_status || 'بانتظار التوفير'} /></td>
                      <td className="p-2.5 num-en font-bold">{formatIqd(o.final_total)}</td>
                      <td className="p-2.5 text-rose-700">{o.procurement_note || '—'}</td>
                      <td className="p-2.5 num-en text-slate-500">{formatDateEn(o.approved_at || o.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {reportDataset === 'catalog' && (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-navy-950 text-white">
                    <th className="p-3 text-right font-bold">التصنيف</th>
                    <th className="p-3 text-right font-bold">المادة</th>
                    <th className="p-3 text-right font-bold">سعر الشراء</th>
                    <th className="p-3 text-right font-bold">سعر البيع</th>
                    <th className="p-3 text-right font-bold">صافي الربح</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReportCatalog.map((p) => {
                    const buy = Number(p.purchase_price ?? 0);
                    return (
                      <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="p-2.5">{p.category_name}</td>
                        <td className="p-2.5 font-bold">{p.title}</td>
                        <td className="p-2.5 num-en">{formatIqd(buy)}</td>
                        <td className="p-2.5 num-en font-bold">{formatIqd(p.sell_price)}</td>
                        <td className="p-2.5 num-en font-black text-emerald-700">{formatIqd(p.sell_price - buy)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* REJECT BASKET MANDATORY REASON MODAL (Req #9) */}
      {rejectBasketOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmitRejectBasket}
            className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-base font-black text-navy-950">تثبيت عدم تجهيز السلة ({rejectBasketOrder.id})</h4>
                <p className="text-[11px] font-semibold text-rose-700">
                  إدخال سبب عدم التجهيز إجباري، وسيتم حفظه وإشعار المشتري واستبعاد قيمة السلة من المديونية.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectBasketOrder(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">سبب عدم التجهيز / الملاحظة *</label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="مثال: تعذر توفر الموديل المطلوب لدى الوكيل حالياً..."
                className="w-full rounded-xl border border-slate-300 p-3 text-xs focus:border-rose-500 focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectBasketOrder(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busyBasketId === rejectBasketOrder.id}
                className="rounded-xl bg-rose-600 px-5 py-2 text-xs font-black text-white hover:bg-rose-700 disabled:opacity-60"
              >
                حفظ وتثبيت (لم يتم التجهيز)
              </button>
            </div>
          </form>
        </div>
      )}

      {productToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-product-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <h4 id="delete-product-modal-title" className="text-base font-black text-navy-950">
                    تأكيد حذف المادة
                  </h4>
                  <p className="text-[11px] font-semibold text-slate-500">إزالة المادة من الكتالوج الظاهر للمشترين</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !deletingProduct && setProductToDelete(null)}
                disabled={deletingProduct}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <div className="font-black text-navy-950">{productToDelete.title}</div>
              <div className="text-slate-500">
                {productToDelete.category_name} / {productToDelete.subcategory_name} •{' '}
                <span className="num-en font-bold text-navy-900">{formatIqd(productToDelete.sell_price)}</span>
              </div>
            </div>

            <p className="text-xs leading-relaxed font-bold text-rose-700">
              هل أنت متأكد من رغبتك في حذف هذه المادة؟ لا يمكن التراجع عن هذا الإجراء، وسيتم إخفاؤها فوراً من نسخة المستخدمين مع الحفاظ على الطلبات والفواتير السابقة.
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setProductToDelete(null)}
                disabled={deletingProduct}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteProduct()}
                disabled={deletingProduct}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-5 py-2 text-xs font-black text-white shadow-sm hover:bg-rose-700 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deletingProduct ? 'جاري الحذف...' : 'تأكيد الحذف'}
              </button>
            </div>
          </div>
        </div>
      )}
      {bulkDeleteOpen && selectedProductIds.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border-2 border-rose-500 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-rose-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-base font-black text-rose-800">حذف المواد المحددة دفعة واحدة</h4>
                  <p className="text-[11px] font-bold text-slate-500">
                    تم تحديد <span className="num-en">{formatNumberEn(selectedProductIds.length)}</span> مادة
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={bulkDeletingProducts}
                onClick={() => setBulkDeleteOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs font-bold leading-relaxed text-rose-700">
              هل أنت متأكد من حذف جميع المواد المحددة ({formatNumberEn(selectedProductIds.length)} مادة)؟ سيتم إخفاؤها فوراً من المتجر مع الحفاظ على سجل الطلبات والفواتير السابقة.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={bulkDeletingProducts}
                onClick={() => setBulkDeleteOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={bulkDeletingProducts}
                onClick={() => void handleConfirmBulkDeleteProducts()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-5 py-2 text-xs font-black text-white hover:bg-rose-700 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {bulkDeletingProducts ? 'جاري الحذف...' : 'تأكيد حذف المحدد'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ShopDetailsModal shop={activeShopModal} onClose={() => setActiveShopModal(null)} />
    </PortalLayout>
    <PrintableReportSheet report={printReport} />
    </>
  );
};
