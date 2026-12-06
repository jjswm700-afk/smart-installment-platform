import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Store,
  ShoppingCart,
  ClipboardList,
  FilePlus2,
  Wallet,
  Search,
  SlidersHorizontal,
  RotateCcw,
  Plus,
  Minus,
  Trash2,
  CalendarClock,
  Receipt,
  CheckCircle2,
  X,
  Bell,
  AlertTriangle,
} from 'lucide-react';
import { CustomerLayout } from '../components/layout/CustomerLayout';
import { StatusBadge } from '../components/common/StatusBadge';
import { ReceiptModal } from '../components/common/ReceiptModal';
import { apiRequest } from '../lib/api';
import { formatDateEn, formatIqd, formatNumberEn, formatReviewDateTime } from '../lib/format';
import type {
  CartItem,
  Category,
  MissingItemRequest,
  NotificationItem,
  Order,
  PaymentRecord,
  Principal,
  Product,
  Subcategory,
} from '../types';

interface CustomerPortalProps {
  principal: Principal;
  onPrincipalUpdate: (updated: Principal) => void;
  onLogout: () => void;
}

export const CustomerPortal: React.FC<CustomerPortalProps> = ({
  principal,
  onPrincipalUpdate,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<'store' | 'cart' | 'orders' | 'missing' | 'wallet'>('store');

  // Catalog state
  const [categories, setCategories] = useState<Category[]>([]);
  const [subcategories, setSubcategories] = useState<Subcategory[]>([]);
  const [availableColors, setAvailableColors] = useState<string[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [colorFilter, setColorFilter] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Selected color per product card
  const [cardColors, setCardColors] = useState<Record<string, string>>({});
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [detailColor, setDetailColor] = useState<string>('');
  const [detailQty, setDetailQty] = useState<number>(1);

  // Multi-item cart
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orderNote, setOrderNote] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Orders, missing requests, wallet, notifications
  const [orders, setOrders] = useState<Order[]>([]);
  const [missingRequests, setMissingRequests] = useState<MissingItemRequest[]>([]);
  const [wallet, setWallet] = useState<{
    totalDebt: number;
    totalPaid: number;
    remainingBalance: number;
    payments: PaymentRecord[];
  }>({ totalDebt: 0, totalPaid: 0, remainingBalance: 0, payments: [] });
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [receiptPreview, setReceiptPreview] = useState<PaymentRecord | null>(null);

  // Missing item request form (strictly routed to Procurement)
  const [missingName, setMissingName] = useState('');
  const [missingQty, setMissingQty] = useState(1);
  const [missingSpecs, setMissingSpecs] = useState('');
  const [submittingMissing, setSubmittingMissing] = useState(false);

  // Profile modal
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState(principal.fullName || '');
  const [profilePhone, setProfilePhone] = useState(principal.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Feedback toast
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  function showToast(type: 'ok' | 'err', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  }

  async function loadCatalog(paramsOverride?: {
    search?: string;
    categoryId?: string;
    subcategoryId?: string;
    color?: string;
    minPrice?: string;
    maxPrice?: string;
  }) {
    setLoadingCatalog(true);
    try {
      const p = paramsOverride ?? {
        search,
        categoryId,
        subcategoryId,
        color: colorFilter,
        minPrice,
        maxPrice,
      };
      const qs = new URLSearchParams();
      if (p.search?.trim()) qs.set('search', p.search.trim());
      if (p.categoryId) qs.set('categoryId', p.categoryId);
      if (p.subcategoryId) qs.set('subcategoryId', p.subcategoryId);
      if (p.color) qs.set('color', p.color);
      if (p.minPrice) qs.set('minPrice', p.minPrice);
      if (p.maxPrice) qs.set('maxPrice', p.maxPrice);

      const data = await apiRequest<{
        categories: Category[];
        subcategories: Subcategory[];
        colors: string[];
        products: Product[];
      }>(`/api/customer/catalog?${qs.toString()}`);

      setCategories(data.categories);
      setSubcategories(data.subcategories);
      setAvailableColors(data.colors);
      setProducts(data.products);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تحميل الكتالوج');
    } finally {
      setLoadingCatalog(false);
    }
  }

  async function loadAccountData() {
    try {
      const [ordRes, missRes, walRes, ntfRes] = await Promise.all([
        apiRequest<{ orders: Order[] }>('/api/customer/orders'),
        apiRequest<{ requests: MissingItemRequest[] }>('/api/customer/missing-requests'),
        apiRequest<{
          totalDebt: number;
          totalPaid: number;
          remainingBalance: number;
          payments: PaymentRecord[];
        }>('/api/customer/wallet'),
        apiRequest<{ notifications: NotificationItem[] }>('/api/customer/notifications'),
      ]);
      setOrders(ordRes.orders);
      setMissingRequests(missRes.requests);
      setWallet(walRes);
      setNotifications(ntfRes.notifications);
    } catch {
      // Errors handled gracefully
    }
  }

  useEffect(() => {
    void loadCatalog();
    void loadAccountData();
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  const linkedSubcategories = useMemo(() => {
    if (!categoryId) return subcategories;
    return subcategories.filter((s) => s.category_id === categoryId);
  }, [categoryId, subcategories]);

  const cartCount = useMemo(() => cart.reduce((sum, item) => sum + item.qty, 0), [cart]);
  const cartTotal = useMemo(() => cart.reduce((sum, item) => sum + item.product.sell_price * item.qty, 0), [cart]);
  const unreadCount = useMemo(() => notifications.filter((n) => !n.is_read).length, [notifications]);

  function addToCart(product: Product, chosenColor: string, qty = 1) {
    const effectiveColor = chosenColor || product.colors[0] || 'افتراضي';
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.product.id === product.id && c.color === effectiveColor);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + qty };
        return next;
      }
      return [...prev, { product, color: effectiveColor, qty }];
    });
    showToast('ok', `تمت إضافة "${product.title}" (${effectiveColor}) إلى السلة`);
  }

  function updateCartQty(productId: string, color: string, delta: number) {
    setCart((prev) =>
      prev
        .map((c) =>
          c.product.id === productId && c.color === color ? { ...c, qty: Math.max(0, c.qty + delta) } : c,
        )
        .filter((c) => c.qty > 0),
    );
  }

  function removeFromCart(productId: string, color: string) {
    setCart((prev) => prev.filter((c) => !(c.product.id === productId && c.color === color)));
  }

  async function handleSubmitOrder() {
    if (cart.length === 0) return;
    setSubmittingOrder(true);
    try {
      await apiRequest('/api/customer/orders', {
        method: 'POST',
        body: JSON.stringify({
          items: cart.map((c) => ({
            productId: c.product.id,
            color: c.color,
            qty: c.qty,
          })),
          note: orderNote.trim() || undefined,
        }),
      });
      setCart([]);
      setOrderNote('');
      await loadAccountData();
      setActiveTab('orders');
      showToast('ok', 'تم إرسال طلبك بنجاح إلى المجهز (الإداري) بدون أي ضرائب إضافية');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر إرسال الطلب');
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleSubmitMissing(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingMissing(true);
    try {
      await apiRequest('/api/customer/missing-requests', {
        method: 'POST',
        body: JSON.stringify({
          itemName: missingName.trim(),
          qty: missingQty,
          specs: missingSpecs.trim(),
        }),
      });
      setMissingName('');
      setMissingQty(1);
      setMissingSpecs('');
      await loadAccountData();
      showToast('ok', 'تم توجيه طلب المادة مباشرة إلى مسؤول المشتريات، وسيصلك إشعار فور توفيرها.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر إرسال الطلب');
    } finally {
      setSubmittingMissing(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ user: { full_name: string; phone: string } }>('/api/customer/profile', {
        method: 'PUT',
        body: JSON.stringify({ fullName: profileName.trim(), phone: profilePhone.trim() }),
      });
      onPrincipalUpdate({
        ...principal,
        fullName: res.user.full_name,
        phone: res.user.phone,
      });
      setProfileOpen(false);
      showToast('ok', 'تم تحديث الاسم ورقم الهاتف بنجاح');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تحديث البيانات');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleOpenNotifications() {
    setNotifOpen(true);
    if (unreadCount > 0) {
      try {
        await apiRequest('/api/customer/notifications/read-all', { method: 'PATCH' });
        setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      } catch {
        // Ignore
      }
    }
  }

  function handleSearchChange(val: string) {
    setSearch(val);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      void loadCatalog({
        search: val,
        categoryId,
        subcategoryId,
        color: colorFilter,
        minPrice,
        maxPrice,
      });
    }, 260);
  }

  function handleCategoryPillClick(nextCatId: string) {
    setCategoryId(nextCatId);
    setSubcategoryId('');
    void loadCatalog({
      search,
      categoryId: nextCatId,
      subcategoryId: '',
      color: colorFilter,
      minPrice,
      maxPrice,
    });
  }

  function resetFilters() {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    setSearch('');
    setCategoryId('');
    setSubcategoryId('');
    setColorFilter('');
    setMinPrice('');
    setMaxPrice('');
    void loadCatalog({ search: '', categoryId: '', subcategoryId: '', color: '', minPrice: '', maxPrice: '' });
  }

  const hasAdvancedFilters = Boolean(subcategoryId || colorFilter || minPrice || maxPrice);

  const storeStickyFilterBar = (
    <section className="sticky top-14 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 py-2.5 shadow-sm">
      <div className="mx-auto max-w-7xl space-y-2">
        {/* Row 1: Search Input + Compact Filter Drawer Toggle */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
                  void loadCatalog();
                }
              }}
              placeholder="ابحث باسم المادة أو المواصفات..."
              className="w-full pr-8 pl-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold text-navy-950 outline-none focus:bg-white focus:border-gold-500"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowAdvancedFilters((prev) => !prev)}
            className="relative px-3 py-2 rounded-xl bg-navy-950 text-gold-400 text-xs font-black flex items-center gap-1.5 shrink-0 shadow hover:bg-navy-900"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>فلترة</span>
            {hasAdvancedFilters && <span className="w-2 h-2 rounded-full bg-gold-400" />}
          </button>
        </div>

        {/* Row 2: Horizontal Scrollable Category Pills (No Count Badges) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => handleCategoryPillClick('')}
            className={`px-3 py-1 rounded-full text-[11px] whitespace-nowrap transition ${
              categoryId === ''
                ? 'bg-navy-950 text-gold-400 font-black shadow-sm'
                : 'bg-slate-100 text-slate-700 font-bold hover:bg-slate-200'
            }`}
          >
            الكل
          </button>
          {categories.map((c) => {
            const active = categoryId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => handleCategoryPillClick(c.id)}
                className={`px-3 py-1 rounded-full text-[11px] whitespace-nowrap transition ${
                  active
                    ? 'bg-navy-950 text-gold-400 font-black shadow-sm'
                    : 'bg-slate-100 text-slate-700 font-bold hover:bg-slate-200'
                }`}
              >
                {c.name}
              </button>
            );
          })}
        </div>

        {/* Collapsible Advanced Filters Panel */}
        {showAdvancedFilters && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 animate-fade">
            <select
              aria-label="الصنف الفرعي"
              value={subcategoryId}
              onChange={(e) => {
                const nextSub = e.target.value;
                setSubcategoryId(nextSub);
                void loadCatalog({
                  search,
                  categoryId,
                  subcategoryId: nextSub,
                  color: colorFilter,
                  minPrice,
                  maxPrice,
                });
              }}
              className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50 text-navy-950 focus:border-gold-500 focus:outline-none"
            >
              <option value="">كل الأصناف الفرعية</option>
              {linkedSubcategories.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              aria-label="اللون المتوفر"
              value={colorFilter}
              onChange={(e) => {
                const nextColor = e.target.value;
                setColorFilter(nextColor);
                void loadCatalog({
                  search,
                  categoryId,
                  subcategoryId,
                  color: nextColor,
                  minPrice,
                  maxPrice,
                });
              }}
              className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50 text-navy-950 focus:border-gold-500 focus:outline-none"
            >
              <option value="">كل الألوان المتوفرة</option>
              {availableColors.map((col) => (
                <option key={col} value={col}>
                  {col}
                </option>
              ))}
            </select>

            <input
              type="number"
              dir="ltr"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              placeholder="السعر من (د.ع)"
              className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold num-en bg-slate-50 focus:border-gold-500 focus:outline-none"
            />
            <input
              type="number"
              dir="ltr"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="السعر إلى (د.ع)"
              className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold num-en bg-slate-50 focus:border-gold-500 focus:outline-none"
            />

            <div className="col-span-2 sm:col-span-4 flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
              >
                <RotateCcw className="h-3 w-3" />
                إعادة ضبط
              </button>
              <button
                type="button"
                onClick={() => {
                  void loadCatalog();
                  setShowAdvancedFilters(false);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-navy-950 px-4 py-1.5 text-[11px] font-black text-gold-400 hover:bg-navy-900"
              >
                <Search className="h-3 w-3" />
                تطبيق
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );

  return (
    <CustomerLayout
      principal={principal}
      activeTab={activeTab}
      onTabChange={(id) => setActiveTab(id as typeof activeTab)}
      onLogout={onLogout}
      unreadNotifications={unreadCount}
      onOpenNotifications={handleOpenNotifications}
      onOpenProfile={() => {
        setProfileName(principal.fullName || '');
        setProfilePhone(principal.phone || '');
        setProfileOpen(true);
      }}
      showProfileBanner={(!principal.fullName || !principal.phone) && !bannerDismissed}
      onDismissProfileBanner={() => setBannerDismissed(true)}
      stickyTopContent={activeTab === 'store' ? storeStickyFilterBar : undefined}
      tabs={[
        { id: 'store', label: 'الكتالوج', icon: <Store className="w-5 h-5" /> },
        { id: 'cart', label: 'السلة', icon: <ShoppingCart className="w-5 h-5" />, badge: cartCount },
        { id: 'orders', label: 'طلباتي', icon: <ClipboardList className="w-5 h-5" />, badge: orders.length },
        { id: 'missing', label: 'اطلب مادة', icon: <FilePlus2 className="w-5 h-5" /> },
        { id: 'wallet', label: 'المحفظة', icon: <Wallet className="w-5 h-5" /> },
      ]}
    >
      {/* Toast Notification */}
      {toast && (
        <div
          className={`mb-3 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold shadow-sm ${
            toast.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {toast.type === 'ok' ? <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" /> : <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* TAB 1: COMPACT MOBILE-FIRST STORE CATALOG GRID */}
      {activeTab === 'store' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[11px] px-0.5">
            <span className="font-black text-navy-950">المواد المتاحة للتقسيط</span>
            <span className="text-slate-500 font-bold">اضغط على الصورة للتفاصيل</span>
          </div>

          {loadingCatalog ? (
            <div className="rounded-2xl bg-white p-10 text-center text-sm font-bold text-slate-500">
              جاري تحميل مواد الكتالوج...
            </div>
          ) : products.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
              <p className="text-sm font-bold text-slate-700">لم يتم العثور على مواد تطابق بحثك</p>
              <button
                type="button"
                onClick={() => setActiveTab('missing')}
                className="rounded-xl bg-gold-500 px-5 py-2 text-xs font-black text-navy-950"
              >
                اطلب توفير مادة غير موجودة من مسؤول المشتريات
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 sm:gap-3.5">
              {products.map((product) => {
                const selectedColor = cardColors[product.id] || product.colors[0] || 'افتراضي';
                return (
                  <div
                    key={product.id}
                    className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-gold-400 hover:shadow-md"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setDetailProduct(product);
                          setDetailColor(selectedColor);
                          setDetailQty(1);
                        }}
                        className="relative h-28 sm:h-40 w-full overflow-hidden bg-slate-100 focus:outline-none block"
                        title="انقر لعرض التفاصيل والمواصفات الكاملة"
                      >
                        <img
                          src={product.image_url}
                          alt={product.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                        <span className="absolute top-1.5 right-1.5 rounded-lg bg-navy-950/85 px-2 py-0.5 text-[9px] font-bold text-gold-400 backdrop-blur">
                          {product.subcategory_name || product.category_name}
                        </span>
                      </button>

                      <div className="p-2.5 space-y-1.5">
                        <h3 className="line-clamp-2 text-[11px] sm:text-xs font-black text-navy-950 leading-snug">
                          {product.title}
                        </h3>
                        <select
                          aria-label={`اللون لـ ${product.title}`}
                          value={selectedColor}
                          onChange={(e) => setCardColors((prev) => ({ ...prev, [product.id]: e.target.value }))}
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-bold text-navy-950 focus:border-gold-500 focus:outline-none"
                        >
                          {(product.colors.length > 0 ? product.colors : ['افتراضي']).map((col) => (
                            <option key={col} value={col}>
                              اللون: {col}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 px-2.5 pb-2.5 pt-1.5 border-t border-slate-100">
                      <span className="text-[11px] sm:text-xs font-black text-navy-950 num-en">
                        {formatIqd(product.sell_price)}
                      </span>
                      <button
                        type="button"
                        onClick={() => addToCart(product, selectedColor, 1)}
                        title="أضف للسلة"
                        aria-label={`إضافة ${product.title} إلى السلة`}
                        className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-navy-950 text-gold-400 flex items-center justify-center shadow hover:bg-navy-900 shrink-0 transition active:scale-95"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MULTI-ITEM CART (NO TAXES) */}
      {activeTab === 'cart' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 text-lg font-black text-navy-950">سلة الشراء المتعددة</h2>
            {cart.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center space-y-3">
                <p className="text-sm font-bold text-slate-600">سلة الشراء فارغة حالياً</p>
                <button
                  type="button"
                  onClick={() => setActiveTab('store')}
                  className="rounded-xl bg-navy-950 px-5 py-2.5 text-xs font-bold text-gold-400"
                >
                  تصفح المتجر وإضافة مواد
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {cart.map((item) => (
                  <div
                    key={`${item.product.id}::${item.color}`}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 p-3.5"
                  >
                    <div className="flex items-center gap-3">
                      <img
                        src={item.product.image_url}
                        alt={item.product.title}
                        className="h-16 w-16 rounded-xl object-cover border border-slate-200"
                      />
                      <div>
                        <h4 className="text-sm font-extrabold text-navy-950">{item.product.title}</h4>
                        <div className="mt-1 flex items-center gap-2 text-xs text-slate-600">
                          <span className="rounded-md bg-amber-50 px-2 py-0.5 font-bold text-amber-800 border border-amber-200">
                            اللون: {item.color}
                          </span>
                          <span className="num-en font-bold text-emerald-700">{formatIqd(item.product.sell_price)} / للقطعة</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex items-center rounded-xl border border-slate-300 bg-slate-50">
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.product.id, item.color, -1)}
                          className="p-2 text-navy-950 hover:bg-slate-200 rounded-r-xl"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="px-3 text-sm font-black num-en">{item.qty}</span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.product.id, item.color, 1)}
                          className="p-2 text-navy-950 hover:bg-slate-200 rounded-l-xl"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="min-w-[110px] text-left text-sm font-black text-navy-950 num-en">
                        {formatIqd(item.product.sell_price * item.qty)}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFromCart(item.product.id, item.color)}
                        className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"
                        title="حذف من السلة"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-navy-900/15 bg-navy-950 p-5 text-white shadow-lg h-fit space-y-4">
            <h3 className="text-base font-black text-gold-400">ملخص وإرسال الطلب</h3>
            <div className="space-y-2 border-b border-white/10 pb-4 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-300">عدد المواد:</span>
                <span className="font-bold num-en">{formatNumberEn(cartCount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-300">الضرائب المضافة:</span>
                <span className="font-bold text-emerald-400 num-en">0 د.ع (معفي)</span>
              </div>
              <div className="flex justify-between pt-2 text-base font-black">
                <span>المجموع الكلي للتقسيط:</span>
                <span className="text-gold-400 num-en">{formatIqd(cartTotal)}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">ملاحظات للمجهز الإداري (اختياري)</label>
              <textarea
                rows={3}
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="مثال: عنوان التوصيل أو أوقات التواجد..."
                className="w-full rounded-xl border border-navy-700 bg-navy-900 p-3 text-xs text-white placeholder:text-slate-400 focus:border-gold-400 focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={cart.length === 0 || submittingOrder}
              onClick={() => void handleSubmitOrder()}
              className="w-full rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 py-3 text-sm font-black text-navy-950 shadow-md transition hover:brightness-105 disabled:opacity-50"
            >
              {submittingOrder ? 'جاري إرسال الطلب...' : 'إرسال الطلب إلى المجهز (الإداري)'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: MY ORDERS & REVIEW APPOINTMENTS */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-black text-navy-950">طلباتي ومواعيد المراجعة المحددة</h2>
          </div>

          {orders.length === 0 ? (
            <div className="rounded-2xl bg-white p-10 text-center text-sm font-bold text-slate-500 border border-slate-200">
              لم تقم بإرسال أي طلب شراء حتى الآن.
            </div>
          ) : (
            orders.map((order) => (
              <div key={order.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-lg bg-navy-950 px-3 py-1 text-xs font-black text-gold-400 num-en">
                      {order.id}
                    </span>
                    <StatusBadge status={order.status} />
                    {(order.procurement_status === 'تم التجهيز والاستلام' ||
                      order.procurement_status === 'لم يتم التجهيز') && (
                      <StatusBadge status={order.procurement_status} />
                    )}
                    <span className="text-xs text-slate-500 num-en">تاريخ الطلب: {formatDateEn(order.created_at)}</span>
                  </div>
                  <div className="text-base font-black text-navy-950 num-en">
                    الإجمالي: {formatIqd(order.final_total)}
                  </div>
                </div>

                {order.procurement_status === 'لم يتم التجهيز' && (
                  <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-900">
                    <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                    <div className="text-xs font-bold leading-relaxed">
                      تعذر توفير هذه السلة من المشتريات
                      {order.procurement_note ? `: ${order.procurement_note}` : '.'} وتم استبعاد قيمتها من ذمتك المالية.
                    </div>
                  </div>
                )}

                {order.status === 'قيد الإجراء' && order.review_datetime && (
                  <div className="flex items-center gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sky-900">
                    <CalendarClock className="h-5 w-5 text-sky-600 shrink-0" />
                    <div className="text-sm font-bold">
                      موعد المراجعة المحدد من الإداري:{' '}
                      <span className="font-black text-navy-950 num-en">{formatReviewDateTime(order.review_datetime)}</span>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 text-right font-bold">المادة</th>
                        <th className="py-2 text-right font-bold">اللون</th>
                        <th className="py-2 text-right font-bold">الكمية</th>
                        <th className="py-2 text-right font-bold">سعر الوحدة</th>
                        <th className="py-2 text-right font-bold">المجموع</th>
                      </tr>
                    </thead>
                    <tbody>
                      {order.items.map((it) => (
                        <tr key={it.id} className="border-b border-slate-100">
                          <td className="py-2 font-bold text-navy-950">{it.title}</td>
                          <td className="py-2">{it.color}</td>
                          <td className="py-2 num-en font-bold">{it.qty}</td>
                          <td className="py-2 num-en">{formatIqd(it.unit_price)}</td>
                          <td className="py-2 num-en font-bold">{formatIqd(it.unit_price * it.qty)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 4: REQUEST MISSING ITEM -> DIRECTLY TO PROCUREMENT */}
      {activeTab === 'missing' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form onSubmit={handleSubmitMissing} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div>
              <h2 className="text-lg font-black text-navy-950">طلب مادة غير موجودة في المتجر</h2>
              <p className="mt-1 text-xs text-slate-500">
                يُرسل هذا الطلب مباشرةً إلى <strong className="text-navy-900">مسؤول المشتريات</strong>، وسيصلك إشعار فوري بتوفرها وسعرها.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">اسم المادة المطلوبة *</label>
              <input
                type="text"
                value={missingName}
                onChange={(e) => setMissingName(e.target.value)}
                placeholder="مثال: منظومة طاقة شمسية متكاملة أو سبلت 3 طن ماركة محددة"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-gold-500 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">العدد المطلوب *</label>
              <input
                type="number"
                dir="ltr"
                min={1}
                max={100}
                value={missingQty}
                onChange={(e) => setMissingQty(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold num-en focus:border-gold-500 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">المواصفات واللون المطلوب *</label>
              <textarea
                rows={4}
                value={missingSpecs}
                onChange={(e) => setMissingSpecs(e.target.value)}
                placeholder="اذكر الحجم، الموديل، اللون المطلوب، وأي مواصفات مهمة..."
                className="w-full rounded-xl border border-slate-300 p-3.5 text-sm focus:border-gold-500 focus:outline-none"
                required
              />
            </div>

            <button
              type="submit"
              disabled={submittingMissing}
              className="w-full rounded-xl bg-navy-950 py-3 text-sm font-black text-gold-400 hover:bg-navy-900 disabled:opacity-60"
            >
              {submittingMissing ? 'جاري الإرسال...' : 'إرسال الطلب إلى مسؤول المشتريات'}
            </button>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <h3 className="text-base font-black text-navy-950">سجل طلبات المواد غير الموجودة</h3>
            {missingRequests.length === 0 ? (
              <p className="text-sm text-slate-500">لا توجد طلبات مسجلة حالياً.</p>
            ) : (
              <div className="space-y-3">
                {missingRequests.map((req) => (
                  <div key={req.id} className="rounded-xl border border-slate-200 p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-navy-950">{req.item_name}</span>
                      <StatusBadge status={req.status} />
                    </div>
                    <div className="text-xs text-slate-600">
                      العدد: <strong className="num-en">{req.qty}</strong> — المواصفات: {req.specs}
                    </div>
                    {req.provided_price !== null && req.provided_price !== undefined && (
                      <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-800">
                        تم توفير المادة في المتجر بسعر: <span className="num-en">{formatIqd(req.provided_price)}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: INSTALLMENT WALLET (STRICTLY READ-ONLY) */}
      {activeTab === 'wallet' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-900">
            هذه المحفظة مخصصة للعرض فقط. تسجيل دفعات الأقساط يتم حصراً من قِبل المحاسب المالي مع إرفاق وصل التسديد.
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-2xl bg-navy-950 p-5 text-white shadow-md">
              <div className="text-xs font-bold text-slate-300">إجمالي المبلغ المدين (الطلبات المعتمدة بـ تم التجهيز)</div>
              <div className="mt-2 text-2xl font-black text-gold-400 num-en">{formatIqd(wallet.totalDebt)}</div>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
              <div className="text-xs font-bold text-emerald-800">إجمالي المبلغ المسدد</div>
              <div className="mt-2 text-2xl font-black text-emerald-700 num-en">{formatIqd(wallet.totalPaid)}</div>
            </div>
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 shadow-sm">
              <div className="text-xs font-bold text-rose-800">المبلغ المتبقي بذمتك</div>
              <div className="mt-2 text-2xl font-black text-rose-700 num-en">{formatIqd(wallet.remainingBalance)}</div>
            </div>
          </div>

          {/* Monthly installment schedule hidden from customer view per Patch v2.0 */}

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="mb-4 text-base font-black text-navy-950">سجل الدفعات السابقة ووصولات التقسيط</h3>
            {wallet.payments.length === 0 ? (
              <p className="text-sm text-slate-500">لا توجد دفعات أقساط مسجلة حتى الآن.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="p-3 text-right font-bold">رقم القيد</th>
                      <th className="p-3 text-right font-bold">تاريخ التسديد</th>
                      <th className="p-3 text-right font-bold">المبلغ المسدد</th>
                      <th className="p-3 text-right font-bold">طريقة التسديد</th>
                      <th className="p-3 text-right font-bold">الملاحظات</th>
                      <th className="p-3 text-right font-bold">الوصل</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wallet.payments.map((pay) => (
                      <tr key={pay.id} className="border-b border-slate-100">
                        <td className="p-3 font-bold num-en">{pay.id}</td>
                        <td className="p-3 num-en">{formatDateEn(pay.payment_date)}</td>
                        <td className="p-3 font-black text-emerald-700 num-en">{formatIqd(pay.amount)}</td>
                        <td className="p-3 font-semibold">{pay.method}</td>
                        <td className="p-3 text-slate-600">{pay.note || '—'}</td>
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() => setReceiptPreview(pay)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-navy-950 px-3 py-1.5 text-xs font-bold text-gold-400 hover:bg-navy-900"
                          >
                            <Receipt className="h-3.5 w-3.5" />
                            عرض الوصل
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* PRODUCT FULL DETAILS MODAL (Opened on clicking product image) */}
      {detailProduct && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-navy-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-navy-950 px-5 py-4 text-white">
              <h3 className="text-base font-black">{detailProduct.title}</h3>
              <button
                type="button"
                onClick={() => setDetailProduct(null)}
                className="rounded-lg p-1 text-slate-300 hover:bg-navy-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-5 p-6 md:grid-cols-2">
              <img
                src={detailProduct.image_url}
                alt={detailProduct.title}
                className="h-64 w-full rounded-xl border border-slate-200 object-cover"
              />
              <div className="flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-bold text-gold-600">
                    {detailProduct.category_name} — {detailProduct.subcategory_name}
                  </div>
                  <div className="text-2xl font-black text-emerald-700 num-en">
                    {formatIqd(detailProduct.sell_price)}
                  </div>
                  <p className="text-sm leading-relaxed text-slate-700">
                    {detailProduct.details || 'لا توجد تفاصيل إضافية مسجلة.'}
                  </p>
                </div>

                <div className="space-y-3 border-t border-slate-200 pt-3">
                  <div>
                    <label className="block text-xs font-bold text-navy-950 mb-1">اختر اللون المطلوب:</label>
                    <select
                      value={detailColor}
                      onChange={(e) => setDetailColor(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
                    >
                      {(detailProduct.colors.length > 0 ? detailProduct.colors : ['افتراضي']).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-navy-950 mb-1">الكمية:</label>
                    <input
                      type="number"
                      dir="ltr"
                      min={1}
                      max={50}
                      value={detailQty}
                      onChange={(e) => setDetailQty(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold num-en"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      addToCart(detailProduct, detailColor, detailQty);
                      setDetailProduct(null);
                    }}
                    className="w-full rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 py-3 text-sm font-black text-navy-950"
                  >
                    إضافة للسلة
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* UPDATE PROFILE MODAL */}
      {profileOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-navy-950/80 p-4 backdrop-blur-sm">
          <form onSubmit={handleSaveProfile} className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-navy-950 px-5 py-4 text-white">
              <h3 className="text-base font-black">تحديث البيانات الشخصية للمشتري</h3>
              <button type="button" onClick={() => setProfileOpen(false)} className="rounded-lg p-1 hover:bg-navy-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">الاسم الكامل *</label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="الاسم الثلاثي الكامل"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">رقم الهاتف (واتساب) *</label>
                <input
                  type="text"
                  dir="ltr"
                  value={profilePhone}
                  onChange={(e) => setProfilePhone(e.target.value)}
                  placeholder="07701234567"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold num-en"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProfileOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="rounded-xl bg-navy-950 px-5 py-2 text-xs font-black text-gold-400"
                >
                  {savingProfile ? 'جاري الحفظ...' : 'حفظ البيانات'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* NOTIFICATIONS MODAL */}
      {notifOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-navy-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-navy-950 px-5 py-4 text-white">
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-gold-400" />
                <h3 className="text-base font-black">الإشعارات والتنبيهات</h3>
              </div>
              <button type="button" onClick={() => setNotifOpen(false)} className="rounded-lg p-1 hover:bg-navy-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[65vh] overflow-y-auto p-4 space-y-3">
              {notifications.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">لا توجد إشعارات حالياً.</p>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-black text-navy-950">{n.title}</span>
                      <span className="text-[11px] text-slate-500 num-en">{formatDateEn(n.created_at)}</span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-700">{n.message}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* RECEIPT PREVIEW MODAL */}
      <ReceiptModal
        imageUrl={receiptPreview?.receipt_image_url ?? null}
        title={receiptPreview ? `وصل القسط ${receiptPreview.id}` : undefined}
        subtitle={
          receiptPreview
            ? `${formatIqd(receiptPreview.amount)} — ${receiptPreview.method} (${formatDateEn(receiptPreview.payment_date)})`
            : undefined
        }
        onClose={() => setReceiptPreview(null)}
      />
    </CustomerLayout>
  );
};
