import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Wallet,
  PlusCircle,
  FileDown,
  Receipt,
  Users,
  Send,
  Search,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  X,
  Banknote,
  CalendarClock,
  Pencil,
} from 'lucide-react';
import { PortalLayout } from '../components/layout/PortalLayout';
import { ImagePickerControl } from '../components/common/ImagePickerControl';
import { ReceiptModal } from '../components/common/ReceiptModal';
import { PrintWalletReport } from '../components/common/PrintWalletReport';
import { InstallmentScheduleTable } from '../components/common/InstallmentScheduleTable';
import { apiRequest } from '../lib/api';
import { formatDateEn, formatIqd, formatNumberEn } from '../lib/format';
import type {
  NotificationItem,
  PaymentRecord,
  Principal,
  UserLedgerRow,
  WalletKpis,
} from '../types';

interface AccountantPortalProps {
  principal: Principal;
  onLogout: () => void;
}

interface FundingRow {
  id: string;
  amount: number;
  funding_date: string;
  note: string | null;
}

export const AccountantPortal: React.FC<AccountantPortalProps> = ({ principal, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'ledger' | 'payments' | 'whatsapp'>('ledger');
  const [kpis, setKpis] = useState<WalletKpis>({
    totalCapital: 0,
    totalPurchaseSpent: 0,
    totalCollected: 0,
    availableCash: 0,
    totalApprovedSales: 0,
    totalReceivables: 0,
    totalCurrentProfit: 0,
  });
  const [fundingHistory, setFundingHistory] = useState<FundingRow[]>([]);
  const [usersLedger, setUsersLedger] = useState<UserLedgerRow[]>([]);
  const [recentPayments, setRecentPayments] = useState<PaymentRecord[]>([]);
  const [recentNotifications, setRecentNotifications] = useState<NotificationItem[]>([]);

  // Search ledger
  const [userSearch, setUserSearch] = useState('');

  // Payment form state
  const paymentFormRef = useRef<HTMLFormElement>(null);
  const [payUserId, setPayUserId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payMethod, setPayMethod] = useState<'دفع مباشر (نقداً)' | 'الدفع بواسطة كي كارد (Qi Card)'>(
    'دفع مباشر (نقداً)',
  );
  const [payNote, setPayNote] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [lastWaUrl, setLastWaUrl] = useState<string | null>(null);

  // Capital funding modal
  const [fundingOpen, setFundingOpen] = useState(false);
  const [fundAmount, setFundAmount] = useState('');
  const [fundDate, setFundDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fundNote, setFundNote] = useState('');
  const [submittingFunding, setSubmittingFunding] = useState(false);

  // WhatsApp notification form
  const [waTarget, setWaTarget] = useState<'SINGLE' | 'ALL'>('SINGLE');
  const [waUserId, setWaUserId] = useState('');
  const [waTitle, setWaTitle] = useState('');
  const [waMessage, setWaMessage] = useState('');
  const [submittingWa, setSubmittingWa] = useState(false);
  const [waDispatches, setWaDispatches] = useState<
    Array<{ userId: string; fullName: string | null; phone: string | null; waMeUrl: string | null }>
  >([]);

  // Receipt modal
  const [viewReceipt, setViewReceipt] = useState<PaymentRecord | null>(null);

  // Installment schedule view & edit modal
  const [planModalUser, setPlanModalUser] = useState<UserLedgerRow | null>(null);
  const [planEditMode, setPlanEditMode] = useState<'months' | 'percent' | 'amount'>('months');
  const [planMonthsCount, setPlanMonthsCount] = useState('10');
  const [planMonthlyPercent, setPlanMonthlyPercent] = useState('10');
  const [planCustomAmount, setPlanCustomAmount] = useState('');
  const [planFirstDueDate, setPlanFirstDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [planRebaseline, setPlanRebaseline] = useState(true);
  const [planNote, setPlanNote] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  // Edit recorded payment modal
  const [editingPayment, setEditingPayment] = useState<PaymentRecord | null>(null);
  const [editPayAmount, setEditPayAmount] = useState('');
  const [editPayDate, setEditPayDate] = useState('');
  const [editPayMethod, setEditPayMethod] = useState<'دفع مباشر (نقداً)' | 'الدفع بواسطة كي كارد (Qi Card)'>(
    'دفع مباشر (نقداً)',
  );
  const [editPayNote, setEditPayNote] = useState('');
  const [editPayReceiptFile, setEditPayReceiptFile] = useState<File | null>(null);
  const [editPayReceiptPreview, setEditPayReceiptPreview] = useState<string | null>(null);
  const [savingPaymentEdit, setSavingPaymentEdit] = useState(false);

  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  function showToast(type: 'ok' | 'err', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 5000);
  }

  function getSuggestedPayAmount(user: UserLedgerRow | null | undefined): string {
    if (!user || user.remaining_balance <= 0) return '';
    const due = user.installmentPlan?.nextDueAmount ?? 0;
    return String(due > 0 ? Math.min(due, user.remaining_balance) : user.remaining_balance);
  }

  function openPlanModal(user: UserLedgerRow) {
    setPlanModalUser(user);
    const plan = user.installmentPlan;
    setPlanEditMode('months');
    setPlanMonthsCount(String(plan?.monthsCount ?? 10));
    setPlanMonthlyPercent(String(plan?.monthlyPercent ?? 10));
    setPlanCustomAmount(plan?.monthlyAmount ? String(plan.monthlyAmount) : '');
    setPlanFirstDueDate(plan?.firstDueDate || new Date().toISOString().slice(0, 10));
    setPlanRebaseline(true);
    setPlanNote(plan?.note || '');
  }

  function openEditPaymentModal(p: PaymentRecord) {
    setEditingPayment(p);
    setEditPayAmount(String(p.amount));
    setEditPayDate(p.payment_date.slice(0, 10));
    setEditPayMethod(
      p.method === 'الدفع بواسطة كي كارد (Qi Card)' ? 'الدفع بواسطة كي كارد (Qi Card)' : 'دفع مباشر (نقداً)',
    );
    setEditPayNote(p.note || '');
    setEditPayReceiptFile(null);
    if (editPayReceiptPreview) URL.revokeObjectURL(editPayReceiptPreview);
    setEditPayReceiptPreview(null);
  }

  async function handleSaveInstallmentPlan(e: React.FormEvent) {
    e.preventDefault();
    if (!planModalUser) return;
    setSavingPlan(true);
    try {
      const payload: Record<string, unknown> = {
        editMode: planEditMode,
        firstDueDate: planFirstDueDate,
        rebaselineRemaining: planRebaseline,
        note: planNote.trim() || null,
      };
      if (planEditMode === 'months') {
        payload.monthsCount = Math.round(Number(planMonthsCount));
      } else if (planEditMode === 'percent') {
        payload.monthlyPercent = Number(planMonthlyPercent);
      } else {
        payload.customMonthlyAmount = Math.round(Number(planCustomAmount));
      }

      await apiRequest(`/api/accountant/installment-plans/${planModalUser.user_id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });

      const targetId = planModalUser.user_id;
      await loadDashboard();
      setPlanModalUser(null);
      showToast('ok', `تم تحديث خطة وجدولة أقساط المستفيد (${targetId}) بنجاح`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تحديث خطة الأقساط');
    } finally {
      setSavingPlan(false);
    }
  }

  async function handleSaveEditedPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPayment) return;
    const amt = Math.round(Number(editPayAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('err', 'مبلغ الدفعة يجب أن يكون أكبر من صفر');
      return;
    }
    setSavingPaymentEdit(true);
    try {
      const fd = new FormData();
      fd.append('amount', String(amt));
      fd.append('paymentDate', editPayDate);
      fd.append('method', editPayMethod);
      fd.append('note', editPayNote.trim());
      if (editPayReceiptFile) {
        fd.append('receipt', editPayReceiptFile);
      }

      await apiRequest(`/api/accountant/payments/${editingPayment.id}`, {
        method: 'PATCH',
        body: fd,
      });

      if (editPayReceiptPreview) URL.revokeObjectURL(editPayReceiptPreview);
      setEditPayReceiptPreview(null);
      setEditPayReceiptFile(null);
      setEditingPayment(null);
      await loadDashboard();
      showToast('ok', `تم تعديل الدفعة ${editingPayment.id} وتحديث جدول الأقساط بنجاح`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تعديل الدفعة');
    } finally {
      setSavingPaymentEdit(false);
    }
  }

  async function loadDashboard() {
    try {
      const data = await apiRequest<{
        kpis: WalletKpis;
        fundingHistory: FundingRow[];
        usersLedger: UserLedgerRow[];
        recentPayments: PaymentRecord[];
        recentNotifications: NotificationItem[];
      }>('/api/accountant/dashboard');
      setKpis(data.kpis);
      setFundingHistory(data.fundingHistory);
      setUsersLedger(data.usersLedger);
      setRecentPayments(data.recentPayments);
      setRecentNotifications(data.recentNotifications);
      if (!payUserId && data.usersLedger.length > 0) {
        const firstWithDebt = data.usersLedger.find((u) => u.remaining_balance > 0) || data.usersLedger[0];
        setPayUserId(firstWithDebt.user_id);
        setPayAmount(getSuggestedPayAmount(firstWithDebt));
        setWaUserId(firstWithDebt.user_id);
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تحميل بيانات المحاسب');
    }
  }

  useEffect(() => {
    void loadDashboard();
  }, []);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return usersLedger;
    return usersLedger.filter(
      (u) =>
        u.user_id.toLowerCase().includes(q) ||
        u.card_number.includes(q) ||
        (u.full_name || '').toLowerCase().includes(q) ||
        (u.phone || '').includes(q),
    );
  }, [userSearch, usersLedger]);

  const selectedPayUser = useMemo(
    () => usersLedger.find((u) => u.user_id === payUserId) || null,
    [payUserId, usersLedger],
  );

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!receiptFile) {
      showToast('err', 'إرفاق صورة وصل التقسيط إجباري 100%! لا يمكن اعتماد الدفعة بدون صورة الوصل.');
      return;
    }
    const amt = Math.round(Number(payAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('err', 'يرجى إدخال مبلغ قسط صحيح أكبر من صفر');
      return;
    }

    setSubmittingPayment(true);
    setLastWaUrl(null);
    try {
      const fd = new FormData();
      fd.append('userId', payUserId);
      fd.append('amount', String(amt));
      fd.append('paymentDate', payDate);
      fd.append('method', payMethod);
      if (payNote.trim()) fd.append('note', payNote.trim());
      fd.append('receipt', receiptFile);

      const res = await apiRequest<{ payment: PaymentRecord; waMeUrl: string | null; remainingBalance: number }>(
        '/api/accountant/payments',
        { method: 'POST', body: fd },
      );

      setPayAmount('');
      setPayNote('');
      setReceiptFile(null);
      if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
      setReceiptPreviewUrl(null);
      setLastWaUrl(res.waMeUrl);
      await loadDashboard();
      showToast('ok', `تم اعتماد القسط بنجاح! المتبقي بذمة المستفيد: ${formatIqd(res.remainingBalance)}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تسجيل الدفعة');
    } finally {
      setSubmittingPayment(false);
    }
  }

  async function handleAddFunding(e: React.FormEvent) {
    e.preventDefault();
    const amt = Math.round(Number(fundAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('err', 'مبلغ التغذية يجب أن يكون أكبر من صفر');
      return;
    }
    setSubmittingFunding(true);
    try {
      await apiRequest('/api/accountant/funding', {
        method: 'POST',
        body: JSON.stringify({ amount: amt, fundingDate: fundDate, note: fundNote.trim() || undefined }),
      });
      setFundAmount('');
      setFundNote('');
      setFundingOpen(false);
      await loadDashboard();
      showToast('ok', `تمت تغذية المحفظة الكلية بمبلغ ${formatIqd(amt)} بنجاح`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تغذية المحفظة');
    } finally {
      setSubmittingFunding(false);
    }
  }

  async function handleSendWhatsApp(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingWa(true);
    try {
      const res = await apiRequest<{
        sentCount: number;
        dispatches: Array<{ userId: string; fullName: string | null; phone: string | null; waMeUrl: string | null }>;
      }>('/api/accountant/whatsapp-notify', {
        method: 'POST',
        body: JSON.stringify({
          target: waTarget,
          userId: waTarget === 'SINGLE' ? waUserId : undefined,
          title: waTitle.trim(),
          message: waMessage.trim(),
        }),
      });
      setWaTitle('');
      setWaMessage('');
      setWaDispatches(res.dispatches);
      await loadDashboard();
      showToast('ok', `تم إرسال وحفظ الإشعار لعدد ${res.sentCount} مستخدم عبر الواتساب والنظام`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر إرسال الإشعار');
    } finally {
      setSubmittingWa(false);
    }
  }

  return (
    <>
      <PortalLayout
        principal={principal}
        roleTitle="المحاسب والمحفظة"
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as typeof activeTab)}
        onLogout={onLogout}
        headerExtra={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFundingOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 px-3.5 py-2 text-xs font-black text-navy-950 hover:brightness-105"
            >
              <PlusCircle className="h-4 w-4" />
              تغذية المحفظة الكلية
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-gold-400/50 bg-navy-900 px-3.5 py-2 text-xs font-bold text-gold-400 hover:bg-navy-800"
            >
              <FileDown className="h-4 w-4" />
              تصدير المحفظة PDF
            </button>
          </div>
        }
        tabs={[
          { id: 'ledger', label: 'المحفظة وأرصدة المستخدمين وتسديد الأقساط', icon: <Wallet className="h-4 w-4" /> },
          { id: 'payments', label: 'سجل الدفعات والوصولات', icon: <Receipt className="h-4 w-4" />, badge: recentPayments.length },
          { id: 'whatsapp', label: 'إرسال إشعارات الواتساب', icon: <Send className="h-4 w-4" /> },
        ]}
      >
        {toast && (
          <div
            className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm font-bold ${
              toast.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {toast.type === 'ok' ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-5 w-5 text-rose-600" />
              )}
              <span>{toast.text}</span>
            </div>
            {lastWaUrl && (
              <a
                href={lastWaUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                فتح إشعار واتساب للمستفيد
              </a>
            )}
          </div>
        )}

        {/* 5 FINANCIAL KPIs + AVAILABLE CASH */}
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl bg-navy-950 p-4 text-white shadow-md border border-gold-500/30">
            <div className="text-[11px] font-bold text-slate-300">1. مبلغ المحفظة الكلي</div>
            <div className="mt-1.5 text-xl font-black text-gold-400 num-en">{formatIqd(kpis.totalCapital)}</div>
            <div className="mt-2 rounded-lg bg-navy-900 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300">
              الرصيد النقدي المتاح:{' '}
              <span className="num-en font-black text-white">{formatIqd(kpis.availableCash)}</span>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-[11px] font-bold text-slate-500">2. المبلغ المصروف</div>
            <div className="mt-1.5 text-xl font-black text-navy-950 num-en">{formatIqd(kpis.totalPurchaseSpent)}</div>
            <p className="mt-2 text-[10px] font-semibold text-slate-500">
              مشتريات المعاملات المعتمدة بـ «تم التجهيز» فقط
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm">
            <div className="text-[11px] font-bold text-emerald-800">3. المبلغ المسدد</div>
            <div className="mt-1.5 text-xl font-black text-emerald-700 num-en">{formatIqd(kpis.totalCollected)}</div>
            <p className="mt-2 text-[10px] font-semibold text-emerald-700">مجموع كافة الأقساط المستلمة</p>
          </div>

          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 shadow-sm">
            <div className="text-[11px] font-bold text-rose-800">4. المبلغ بذمة المستلمين</div>
            <div className="mt-1.5 text-xl font-black text-rose-700 num-en">{formatIqd(kpis.totalReceivables)}</div>
            <p className="mt-2 text-[10px] font-semibold text-rose-700">المبيعات المعتمدة − المبلغ المسدد</p>
          </div>

          <div className="rounded-2xl border border-emerald-300 bg-gradient-to-br from-emerald-600 to-emerald-700 p-4 text-white shadow-md">
            <div className="text-[11px] font-bold text-emerald-100">5. إجمالي الأرباح الحالية</div>
            <div className="mt-1.5 text-xl font-black text-white num-en">{formatIqd(kpis.totalCurrentProfit)}</div>
            <p className="mt-2 text-[10px] font-semibold text-emerald-100">مبيعات التجهيز − مشتريات التجهيز</p>
          </div>
        </div>

        {/* TAB 1: USERS LEDGER + MANDATORY RECEIPT PAYMENT FORM */}
        {activeTab === 'ledger' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Users Financial Ledger Table */}
            <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-gold-500" />
                  <h2 className="text-base font-black text-navy-950">قائمة جميع المستخدمين وأرصدتهم المالية</h2>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="بحث بالاسم، المعرف أو البطاقة..."
                    className="w-full rounded-xl border border-slate-300 py-2 pr-9 pl-3 text-xs focus:border-gold-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-navy-950 text-white">
                      <th className="p-3 text-right font-bold">المعرف</th>
                      <th className="p-3 text-right font-bold">المشتري</th>
                      <th className="p-3 text-right font-bold">المدين / المسدد</th>
                      <th className="p-3 text-right font-bold">المتبقي بذمته</th>
                      <th className="p-3 text-right font-bold">القسط الشهري والجدول</th>
                      <th className="p-3 text-right font-bold">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((u) => {
                      const plan = u.installmentPlan;
                      return (
                        <tr key={u.user_id} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className="p-3 font-black text-navy-950 num-en">{u.user_id}</td>
                          <td className="p-3">
                            <div className="font-bold text-navy-950">{u.full_name || 'لم يُحدَّث بعد'}</div>
                            <div className="text-[11px] text-slate-500 num-en">
                              {u.card_number} {u.phone ? `• ${u.phone}` : ''}
                            </div>
                          </td>
                          <td className="p-3 num-en">
                            <div className="font-bold text-navy-950">{formatIqd(u.total_debt)}</div>
                            <div className="text-[11px] font-bold text-emerald-700">مسدد: {formatIqd(u.total_paid)}</div>
                          </td>
                          <td className="p-3 font-black text-rose-700 num-en">{formatIqd(u.remaining_balance)}</td>
                          <td className="p-3">
                            {plan && u.remaining_balance > 0 ? (
                              <div className="space-y-0.5">
                                <div className="font-black text-navy-950 num-en">
                                  {formatIqd(plan.monthlyAmount)}{' '}
                                  <span className="text-[10px] font-bold text-slate-500">
                                    / شهر ({plan.monthlyPercent}%)
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  <span className="num-en font-bold">{plan.monthsCount}</span> أشهر • القادم:{' '}
                                  <span className="num-en font-bold">
                                    {plan.nextDueDate ? formatDateEn(plan.nextDueDate) : '—'}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11px] font-semibold text-slate-400">
                                {u.total_debt > 0 ? 'مكتمل السداد' : 'لا توجد مشتريات'}
                              </span>
                            )}
                          </td>
                          <td className="p-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={u.remaining_balance <= 0}
                                onClick={() => {
                                  setPayUserId(u.user_id);
                                  setPayAmount(getSuggestedPayAmount(u));
                                  paymentFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-gold-500 px-3 py-1.5 text-[11px] font-black text-navy-950 hover:bg-gold-400 disabled:opacity-40"
                              >
                                <Banknote className="h-3.5 w-3.5" />
                                تسديد قسط
                              </button>
                              <button
                                type="button"
                                onClick={() => openPlanModal(u)}
                                className="inline-flex items-center gap-1 rounded-lg border border-navy-200 bg-navy-50 px-2.5 py-1.5 text-[11px] font-bold text-navy-950 hover:bg-navy-100"
                              >
                                <CalendarClock className="h-3.5 w-3.5" />
                                الجدول والتعديل
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Payment Form (Mandatory Receipt Upload) */}
            <form
              ref={paymentFormRef}
              onSubmit={handleRecordPayment}
              className="rounded-2xl border-2 border-navy-950/15 bg-white p-5 shadow-md space-y-4 h-fit"
            >
              <div className="border-b border-slate-200 pb-3">
                <h3 className="text-base font-black text-navy-950">تسجيل وتسديد قسط (حصري للمحاسب)</h3>
                <p className="mt-1 text-xs font-bold text-rose-600">
                  تنبيه إلزامي: إرفاق صورة وصل التقسيط إجباري 100% لاعتماد أي دفعة.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">اختيار المستفيد (User_ID) *</label>
                <select
                  value={payUserId}
                  onChange={(e) => {
                    const uid = e.target.value;
                    setPayUserId(uid);
                    const found = usersLedger.find((item) => item.user_id === uid);
                    setPayAmount(getSuggestedPayAmount(found));
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold"
                  required
                >
                  {usersLedger.map((u) => (
                    <option key={u.user_id} value={u.user_id}>
                      {u.user_id} — {u.full_name || 'بدون اسم'} (المتبقي: {formatIqd(u.remaining_balance)})
                    </option>
                  ))}
                </select>
                {selectedPayUser && (
                  <div className="mt-1.5 space-y-1 rounded-lg bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700">
                    <div>
                      الذمة المتبقية الحالية: <span className="num-en">{formatIqd(selectedPayUser.remaining_balance)}</span>
                    </div>
                    {selectedPayUser.installmentPlan && selectedPayUser.remaining_balance > 0 && (
                      <div className="text-navy-900">
                        القسط الشهري ({selectedPayUser.installmentPlan.monthlyPercent}%):{' '}
                        <span className="num-en font-black">
                          {formatIqd(selectedPayUser.installmentPlan.monthlyAmount)}
                        </span>{' '}
                        ({selectedPayUser.installmentPlan.monthsCount} أشهر)
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                  <label className="block text-xs font-bold text-navy-950">المبلغ المسدد (د.ع) *</label>
                  {selectedPayUser && selectedPayUser.remaining_balance > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {selectedPayUser.installmentPlan && selectedPayUser.installmentPlan.nextDueAmount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPayAmount(
                              String(
                                Math.min(
                                  selectedPayUser.installmentPlan!.nextDueAmount,
                                  selectedPayUser.remaining_balance,
                                ),
                              ),
                            )
                          }
                          className="rounded-md bg-navy-950 px-2 py-0.5 text-[10px] font-bold text-gold-400 hover:bg-navy-900"
                        >
                          قسط مستحق ({formatIqd(selectedPayUser.installmentPlan.nextDueAmount)})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPayAmount(String(selectedPayUser.remaining_balance))}
                        className="rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-200"
                      >
                        كامل المتبقي
                      </button>
                    </div>
                  )}
                </div>
                <input
                  type="number"
                  dir="ltr"
                  min={1}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="مثال: 120000"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-black num-en"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">تاريخ التسديد *</label>
                <input
                  type="date"
                  dir="ltr"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold num-en"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">طريقة التسديد *</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold"
                >
                  <option value="دفع مباشر (نقداً)">دفع مباشر (نقداً)</option>
                  <option value="الدفع بواسطة كي كارد (Qi Card)">الدفع بواسطة كي كارد (Qi Card)</option>
                </select>
              </div>

              <ImagePickerControl
                label="صورة وصل التقسيط"
                required
                previewUrl={receiptPreviewUrl}
                onSelectFile={(file, objUrl) => {
                  setReceiptFile(file);
                  setReceiptPreviewUrl(objUrl);
                }}
                onClear={() => {
                  setReceiptFile(null);
                  if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
                  setReceiptPreviewUrl(null);
                }}
                helperText="اختر صورة الوصل من الحاسوب/الاستوديو أو التقطها بالكاميرا مباشرةً."
              />

              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">ملاحظات الوصل</label>
                <textarea
                  rows={2}
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="رقم الوصل الورقي أو تفاصيل إضافية..."
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={submittingPayment || !receiptFile}
                className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-black text-white shadow-md transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
              >
                {submittingPayment
                  ? 'جاري اعتماد الدفعة...'
                  : !receiptFile
                    ? 'ارفع صورة الوصل أولاً للاعتماد'
                    : 'اعتماد وتسجيل الدفعة وإرسال إشعار'}
              </button>
            </form>
          </div>
        )}

        {/* TAB 2: PAYMENT HISTORY + CAPITAL FUNDING LOG */}
        {activeTab === 'payments' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-4 text-base font-black text-navy-950">سجل دفعات الأقساط المستلمة</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-navy-950 text-white">
                      <th className="p-3 text-right font-bold">رقم القيد</th>
                      <th className="p-3 text-right font-bold">المستفيد</th>
                      <th className="p-3 text-right font-bold">تاريخ التسديد</th>
                      <th className="p-3 text-right font-bold">المبلغ</th>
                      <th className="p-3 text-right font-bold">الطريقة</th>
                      <th className="p-3 text-right font-bold">الملاحظات</th>
                      <th className="p-3 text-right font-bold">الوصل المرفق</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentPayments.map((p) => (
                      <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="p-3 font-bold num-en">{p.id}</td>
                        <td className="p-3">
                          <span className="font-bold">{p.customer_name || p.user_id}</span>{' '}
                          <span className="text-slate-500 num-en">({p.user_id})</span>
                        </td>
                        <td className="p-3 num-en">{formatDateEn(p.payment_date)}</td>
                        <td className="p-3 font-black text-emerald-700 num-en">{formatIqd(p.amount)}</td>
                        <td className="p-3 font-semibold">{p.method}</td>
                        <td className="p-3 text-slate-600">{p.note || '—'}</td>
                        <td className="p-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewReceipt(p)}
                              className="inline-flex items-center gap-1 rounded-lg bg-navy-950 px-3 py-1.5 text-xs font-bold text-gold-400 hover:bg-navy-900"
                            >
                              <Receipt className="h-3.5 w-3.5" />
                              عرض الوصل
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditPaymentModal(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-navy-200 bg-navy-50 px-2.5 py-1.5 text-xs font-bold text-navy-900 hover:bg-navy-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              تعديل الدفعة
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="mb-3 text-base font-black text-navy-950">سجل تغذية رأس مال المحفظة الكلية</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                      <th className="p-2.5 text-right font-bold">المعرف</th>
                      <th className="p-2.5 text-right font-bold">التاريخ</th>
                      <th className="p-2.5 text-right font-bold">المبلغ المضاف</th>
                      <th className="p-2.5 text-right font-bold">الملاحظات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fundingHistory.map((f) => (
                      <tr key={f.id} className="border-b border-slate-100">
                        <td className="p-2.5 font-bold num-en">{f.id}</td>
                        <td className="p-2.5 num-en">{formatDateEn(f.funding_date)}</td>
                        <td className="p-2.5 font-black text-navy-950 num-en">{formatIqd(f.amount)}</td>
                        <td className="p-2.5 text-slate-600">{f.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: WHATSAPP NOTIFICATIONS */}
        {activeTab === 'whatsapp' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <form onSubmit={handleSendWhatsApp} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <h2 className="text-lg font-black text-navy-950">إرسال إشعارات المستخدمين عبر الواتساب</h2>

              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">نطاق الإرسال</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setWaTarget('SINGLE')}
                    className={`rounded-xl py-2.5 text-xs font-bold border ${
                      waTarget === 'SINGLE'
                        ? 'bg-navy-950 text-gold-400 border-navy-950'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    إشعار فردي لمستخدم
                  </button>
                  <button
                    type="button"
                    onClick={() => setWaTarget('ALL')}
                    className={`rounded-xl py-2.5 text-xs font-bold border ${
                      waTarget === 'ALL'
                        ? 'bg-navy-950 text-gold-400 border-navy-950'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    تعميم لجميع حاملي البطاقات
                  </button>
                </div>
              </div>

              {waTarget === 'SINGLE' && (
                <div>
                  <label className="block text-xs font-bold text-navy-950 mb-1">المستفيد *</label>
                  <select
                    value={waUserId}
                    onChange={(e) => setWaUserId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-bold"
                    required
                  >
                    {usersLedger.map((u) => (
                      <option key={u.user_id} value={u.user_id}>
                        {u.user_id} — {u.full_name || 'بدون اسم'} ({u.phone || 'بدون هاتف'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">عنوان التنبيه *</label>
                <input
                  type="text"
                  value={waTitle}
                  onChange={(e) => setWaTitle(e.target.value)}
                  placeholder="مثال: تذكير بموعد تسديد القسط الشهري"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">نص الرسالة *</label>
                <textarea
                  rows={4}
                  value={waMessage}
                  onChange={(e) => setWaMessage(e.target.value)}
                  placeholder="اكتب نص الإشعار الذي سيصل للمشتري..."
                  className="w-full rounded-xl border border-slate-300 p-3.5 text-sm"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={submittingWa}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-black text-white hover:bg-emerald-700"
              >
                <Send className="h-4 w-4" />
                {submittingWa ? 'جاري الإرسال...' : 'إرسال الإشعار عبر الواتساب والمنصة'}
              </button>

              {waDispatches.length > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-2">
                  <div className="text-xs font-black text-emerald-900">روابط الفتح المباشر عبر واتساب:</div>
                  <div className="max-h-40 overflow-y-auto space-y-1.5">
                    {waDispatches.map((d) => (
                      <div key={d.userId} className="flex items-center justify-between text-xs bg-white rounded-lg px-2.5 py-1.5 border border-emerald-100">
                        <span>
                          {d.fullName || d.userId} ({d.phone || 'بدون هاتف'})
                        </span>
                        {d.waMeUrl && (
                          <a
                            href={d.waMeUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="font-bold text-emerald-700 hover:underline inline-flex items-center gap-1"
                          >
                            فتح WhatsApp <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </form>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
              <h3 className="text-base font-black text-navy-950">آخر الإشعارات المرسلة</h3>
              <div className="max-h-[460px] overflow-y-auto space-y-2.5">
                {recentNotifications.map((n) => (
                  <div key={n.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-navy-950">{n.title}</span>
                      <span className="num-en text-slate-500">{formatDateEn(n.created_at)}</span>
                    </div>
                    <div className="text-[11px] font-bold text-gold-600">
                      إلى: {n.customer_name || n.user_id} ({n.phone || '—'})
                    </div>
                    <p className="text-slate-700">{n.message}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* FUNDING CAPITAL MODAL */}
        {fundingOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/80 p-4 backdrop-blur-sm">
            <form onSubmit={handleAddFunding} className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
              <div className="flex items-center justify-between bg-navy-950 px-5 py-4 text-white">
                <h3 className="text-base font-black">تغذية المحفظة الكلية (إضافة رأس مال)</h3>
                <button type="button" onClick={() => setFundingOpen(false)} className="rounded-lg p-1 hover:bg-navy-800">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-navy-950 mb-1">المبلغ المضاف (د.ع) *</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={1}
                    value={fundAmount}
                    onChange={(e) => setFundAmount(e.target.value)}
                    placeholder="10000000"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-black num-en"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-navy-950 mb-1">تاريخ التغذية *</label>
                  <input
                    type="date"
                    dir="ltr"
                    value={fundDate}
                    onChange={(e) => setFundDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold num-en"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-navy-950 mb-1">ملاحظات (اختياري)</label>
                  <input
                    type="text"
                    value={fundNote}
                    onChange={(e) => setFundNote(e.target.value)}
                    placeholder="مثال: دفعة تعزيز رأس المال لشهر كانون الأول"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setFundingOpen(false)}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={submittingFunding}
                    className="rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 px-5 py-2 text-xs font-black text-navy-950"
                  >
                    {submittingFunding ? 'جاري الحفظ...' : 'إضافة للمحفظة الكلية'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {planModalUser && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/80 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="plan-modal-title"
          >
            <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
              <div className="sticky top-0 z-10 flex items-center justify-between bg-navy-950 px-5 py-3.5 text-white">
                <div>
                  <h3 id="plan-modal-title" className="text-sm font-black">
                    جدول الأقساط وتعديل الخطة — {planModalUser.full_name || planModalUser.user_id} (
                    <span className="num-en">{planModalUser.user_id}</span>)
                  </h3>
                  <p className="text-[11px] text-gold-400">
                    الرصيد المتبقي الحالي: <span className="num-en font-bold">{formatIqd(planModalUser.remaining_balance)}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !savingPlan && setPlanModalUser(null)}
                  className="rounded-lg p-1 text-slate-300 hover:bg-navy-800 hover:text-white"
                  aria-label="إغلاق"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-5 space-y-6">
                {planModalUser.installmentPlan && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-black text-navy-950">الجدول الحالي للاستحقاقات الشهرية</h4>
                    <InstallmentScheduleTable plan={planModalUser.installmentPlan} compact />
                  </div>
                )}

                <form
                  onSubmit={handleSaveInstallmentPlan}
                  className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <h4 className="text-sm font-black text-navy-950">تعديل خطة الأقساط للمستفيد</h4>
                    <span className="text-[11px] font-bold text-slate-500">
                      الافتراضي: <span className="num-en">10%</span> شهرياً على <span className="num-en">10</span> أشهر
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {[
                      ['months', 'تعديل عدد الأشهر'],
                      ['percent', 'تعديل النسبة الشهرية (%)'],
                      ['amount', 'تعديل مبلغ القسط (د.ع)'],
                    ].map(([modeVal, label]) => (
                      <button
                        key={modeVal}
                        type="button"
                        onClick={() => setPlanEditMode(modeVal as typeof planEditMode)}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                          planEditMode === modeVal
                            ? 'border-navy-950 bg-navy-950 text-gold-400'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {planEditMode === 'months' && (
                      <div>
                        <label className="block text-xs font-bold text-navy-950 mb-1">عدد الأشهر *</label>
                        <input
                          type="number"
                          dir="ltr"
                          min={1}
                          max={120}
                          value={planMonthsCount}
                          onChange={(e) => setPlanMonthsCount(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-black num-en"
                          required
                        />
                      </div>
                    )}

                    {planEditMode === 'percent' && (
                      <div>
                        <label className="block text-xs font-bold text-navy-950 mb-1">النسبة الشهرية (%) *</label>
                        <input
                          type="number"
                          dir="ltr"
                          min={1}
                          max={100}
                          step="0.5"
                          value={planMonthlyPercent}
                          onChange={(e) => setPlanMonthlyPercent(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-black num-en"
                          required
                        />
                      </div>
                    )}

                    {planEditMode === 'amount' && (
                      <div>
                        <label className="block text-xs font-bold text-navy-950 mb-1">مبلغ القسط الشهري (د.ع) *</label>
                        <input
                          type="number"
                          dir="ltr"
                          min={1}
                          value={planCustomAmount}
                          onChange={(e) => setPlanCustomAmount(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-black num-en"
                          required
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-navy-950 mb-1">تاريخ استحقاق القسط الأول *</label>
                      <input
                        type="date"
                        dir="ltr"
                        value={planFirstDueDate}
                        onChange={(e) => setPlanFirstDueDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold num-en"
                        required
                      />
                    </div>
                  </div>

                  {(() => {
                    const baseTotal =
                      planRebaseline || !planModalUser.installmentPlan
                        ? planModalUser.remaining_balance
                        : planModalUser.installmentPlan.scheduledTotal;
                    let estMonthly = 0;
                    let estMonths = 10;
                    if (planEditMode === 'months') {
                      estMonths = Math.max(1, Math.round(Number(planMonthsCount) || 10));
                      estMonthly = Math.floor(baseTotal / estMonths);
                    } else if (planEditMode === 'percent') {
                      const pct = Math.max(0.1, Number(planMonthlyPercent) || 10);
                      estMonthly = baseTotal > 0 ? Math.max(1, Math.round((baseTotal * pct) / 100)) : 0;
                      estMonths = estMonthly > 0 ? Math.ceil(baseTotal / estMonthly) : Math.ceil(100 / pct);
                    } else {
                      estMonthly = Math.max(1, Math.round(Number(planCustomAmount) || 0));
                      estMonths = estMonthly > 0 && baseTotal > 0 ? Math.ceil(baseTotal / estMonthly) : 1;
                    }
                    return (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-950">
                        المعاينة التقديرية: مبلغ أساس الجدولة{' '}
                        <span className="num-en font-black">{formatIqd(baseTotal)}</span> • القسط الشهري:{' '}
                        <span className="num-en font-black">{formatIqd(estMonthly)}</span> على{' '}
                        <span className="num-en font-black">{formatNumberEn(estMonths)}</span> أشهر.
                      </div>
                    );
                  })()}

                  <label className="flex items-center gap-2 text-xs font-bold text-navy-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={planRebaseline}
                      onChange={(e) => setPlanRebaseline(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-navy-900"
                    />
                    <span>إعادة توزيع الرصيد المتبقي الحالي ({formatIqd(planModalUser.remaining_balance)}) كجدول جديد من التاريخ المحدد</span>
                  </label>

                  <div>
                    <label className="block text-xs font-bold text-navy-950 mb-1">ملاحظة التعديل (اختياري)</label>
                    <input
                      type="text"
                      value={planNote}
                      onChange={(e) => setPlanNote(e.target.value)}
                      placeholder="مثال: تخفيف القسط بناءً على اتفاق المحاسب والمستفيد"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPlanModalUser(null)}
                      disabled={savingPlan}
                      className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      disabled={savingPlan}
                      className="rounded-xl bg-navy-950 px-5 py-2 text-xs font-black text-gold-400 hover:bg-navy-900 disabled:opacity-60"
                    >
                      {savingPlan ? 'جاري الحفظ...' : 'حفظ خطة الأقساط'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        )}

        {editingPayment && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/80 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-payment-modal-title"
          >
            <form
              onSubmit={handleSaveEditedPayment}
              className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl"
            >
              <div className="flex items-center justify-between bg-navy-950 px-5 py-3.5 text-white">
                <h3 id="edit-payment-modal-title" className="text-sm font-black">
                  تعديل دفعة قسط (<span className="num-en">{editingPayment.id}</span>)
                </h3>
                <button
                  type="button"
                  onClick={() => !savingPaymentEdit && setEditingPayment(null)}
                  className="rounded-lg p-1 text-slate-300 hover:bg-navy-800 hover:text-white"
                  aria-label="إغلاق"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs font-bold text-navy-950">
                  المستفيد: {editingPayment.customer_name || editingPayment.user_id} (
                  <span className="num-en">{editingPayment.user_id}</span>)
                </div>

                <div>
                  <label className="block text-xs font-bold text-navy-950 mb-1">المبلغ المسدد (د.ع) *</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={1}
                    value={editPayAmount}
                    onChange={(e) => setEditPayAmount(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-black num-en"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-navy-950 mb-1">تاريخ التسديد *</label>
                  <input
                    type="date"
                    dir="ltr"
                    value={editPayDate}
                    onChange={(e) => setEditPayDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold num-en"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-navy-950 mb-1">طريقة التسديد *</label>
                  <select
                    value={editPayMethod}
                    onChange={(e) => setEditPayMethod(e.target.value as typeof editPayMethod)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
                  >
                    <option value="دفع مباشر (نقداً)">دفع مباشر (نقداً)</option>
                    <option value="الدفع بواسطة كي كارد (Qi Card)">الدفع بواسطة كي كارد (Qi Card)</option>
                  </select>
                </div>

                <ImagePickerControl
                  label="استبدال صورة الوصل (اختياري)"
                  previewUrl={editPayReceiptPreview || editingPayment.receipt_image_url}
                  onSelectFile={(file, objUrl) => {
                    setEditPayReceiptFile(file);
                    setEditPayReceiptPreview(objUrl);
                  }}
                  onClear={() => {
                    setEditPayReceiptFile(null);
                    if (editPayReceiptPreview) URL.revokeObjectURL(editPayReceiptPreview);
                    setEditPayReceiptPreview(null);
                  }}
                  helperText="اتركه كما هو للإبقاء على صورة الوصل الحالية، أو اختر صورة جديدة لاستبدالها."
                />

                <div>
                  <label className="block text-xs font-bold text-navy-950 mb-1">ملاحظات الدفعة</label>
                  <textarea
                    rows={2}
                    value={editPayNote}
                    onChange={(e) => setEditPayNote(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 p-2.5 text-xs"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingPayment(null)}
                    disabled={savingPaymentEdit}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={savingPaymentEdit}
                    className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-black text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {savingPaymentEdit ? 'جاري التعديل...' : 'حفظ تعديلات الدفعة'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        <ReceiptModal
          imageUrl={viewReceipt?.receipt_image_url ?? null}
          title={viewReceipt ? `وصل القسط ${viewReceipt.id}` : undefined}
          subtitle={
            viewReceipt
              ? `${viewReceipt.customer_name || viewReceipt.user_id} — ${formatIqd(viewReceipt.amount)} (${viewReceipt.method})`
              : undefined
          }
          onClose={() => setViewReceipt(null)}
        />
      </PortalLayout>

      {/* Printable Arabic RTL PDF Statement */}
      <PrintWalletReport kpis={kpis} usersLedger={usersLedger} />
    </>
  );
};
