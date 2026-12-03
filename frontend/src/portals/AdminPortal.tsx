import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CreditCard,
  FileSpreadsheet,
  Download,
  Upload,
  Settings,
  Power,
  Search,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  UserPlus,
  Pencil,
  X,
  Trash2,
  Award,
  FileDown,
} from 'lucide-react';
import { PortalLayout } from '../components/layout/PortalLayout';
import { StatusBadge } from '../components/common/StatusBadge';
import { ReportExportControls } from '../components/common/ReportExportControls';
import { PrintableReportSheet, type PrintReportPayload } from '../components/common/PrintableReportSheet';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import { exportToExcelXlsx } from '../lib/exportReports';
import { formatDateEn, formatDateTimeEn, formatIqd, formatNumberEn } from '../lib/format';
import type { AuditLogItem, Principal, StaffPerformanceReport, UserLedgerRow } from '../types';

interface AdminPortalProps {
  principal: Principal;
  onLogout: () => void;
}

type StaffRole = 'SUPPLIER' | 'ACCOUNTANT' | 'PROCUREMENT' | 'SUPER_ADMIN';

interface StaffAccountRow {
  id: string;
  username: string;
  full_name: string;
  role: StaffRole;
  is_active: boolean;
  created_at?: string;
}

interface StaffFormState {
  fullName: string;
  username: string;
  role: StaffRole;
  password: string;
  isActive: boolean;
}

const STAFF_ROLE_META: Record<StaffRole, { label: string; badgeClass: string }> = {
  SUPPLIER: {
    label: 'المجهز / الإداري',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  ACCOUNTANT: {
    label: 'المحاسب والمحفظة',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  PROCUREMENT: {
    label: 'مسؤول المشتريات',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  SUPER_ADMIN: {
    label: 'مشرف النظام العام',
    badgeClass: 'bg-navy-900 text-amber-300 border-navy-800',
  },
};

const EMPTY_STAFF_FORM: StaffFormState = {
  fullName: '',
  username: '',
  role: 'SUPPLIER',
  password: '',
  isActive: true,
};

export const AdminPortal: React.FC<AdminPortalProps> = ({ principal, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'main' | 'performance' | 'reports'>('main');
  const [refreshing, setRefreshing] = useState(false);
  const [cardLength, setCardLength] = useState<number>(12);
  const [supervisorWhatsapp, setSupervisorWhatsapp] = useState<string>('+9647701234567');
  const [cards, setCards] = useState<UserLedgerRow[]>([]);
  const [staffAccounts, setStaffAccounts] = useState<StaffAccountRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  // Double-confirmation permanent customer deletion modal state (Req #2)
  const [deleteTargetUser, setDeleteTargetUser] = useState<UserLedgerRow | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [deleteAck, setDeleteAck] = useState(false);
  const [deletingUser, setDeletingUser] = useState(false);

  // Employee performance report state (Req #4)
  const [perfStaffId, setPerfStaffId] = useState('');
  const [perfFrom, setPerfFrom] = useState('');
  const [perfTo, setPerfTo] = useState('');
  const [perfReport, setPerfReport] = useState<StaffPerformanceReport | null>(null);
  const [loadingPerf, setLoadingPerf] = useState(false);

  // System Audit & Cards Reports tab state (Req #10)
  const [reportDataset, setReportDataset] = useState<'audit' | 'cards'>('audit');
  const [reportSearch, setReportSearch] = useState('');
  const [reportDateFrom, setReportDateFrom] = useState('');
  const [reportDateTo, setReportDateTo] = useState('');
  const [reportRoleFilter, setReportRoleFilter] = useState('');
  const [printReport, setPrintReport] = useState<PrintReportPayload | null>(null);

  // Issue single card form — STRICTLY cardNumber (mandatory) + phone (optional), NO name field!
  const [newCardNumber, setNewCardNumber] = useState('');
  const [newCardPhone, setNewCardPhone] = useState('');
  const [issuingCard, setIssuingCard] = useState(false);

  // Settings form
  const [settingsLength, setSettingsLength] = useState('12');
  const [settingsWhatsapp, setSettingsWhatsapp] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Excel bulk card import
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [importingCards, setImportingCards] = useState(false);

  // Staff Add / Edit modal
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffAccountRow | null>(null);
  const [staffForm, setStaffForm] = useState<StaffFormState>(EMPTY_STAFF_FORM);
  const [savingStaff, setSavingStaff] = useState(false);
  const [staffFormError, setStaffFormError] = useState<string | null>(null);

  // Search filter
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  function showToast(type: 'ok' | 'err', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 5000);
  }

  async function loadDashboard(isManualRefresh = false) {
    if (isManualRefresh) setRefreshing(true);
    try {
      const data = await apiRequest<{
        settings: { cardLength: number; supervisorWhatsapp: string };
        cards: UserLedgerRow[];
        staffAccounts: StaffAccountRow[];
        auditLogs?: AuditLogItem[];
      }>('/api/admin/dashboard');

      setCardLength(data.settings.cardLength);
      setSupervisorWhatsapp(data.settings.supervisorWhatsapp);
      setSettingsLength(String(data.settings.cardLength));
      setSettingsWhatsapp(data.settings.supervisorWhatsapp);
      setCards(data.cards);
      setStaffAccounts(data.staffAccounts);
      setAuditLogs(data.auditLogs || []);
      if (!perfStaffId && data.staffAccounts.length > 0) {
        setPerfStaffId(data.staffAccounts[0].id);
      }
      if (isManualRefresh) {
        showToast('ok', 'تم تحديث بيانات مشرف النظام بنجاح');
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تحميل لوحة مشرف النظام');
    } finally {
      if (isManualRefresh) setRefreshing(false);
    }
  }

  useEffect(() => {
    void loadDashboard();
  }, []);

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter(
      (c) =>
        c.user_id.toLowerCase().includes(q) ||
        c.card_number.includes(q) ||
        (c.full_name || '').toLowerCase().includes(q) ||
        (c.phone || '').includes(q),
    );
  }, [search, cards]);

  async function handleIssueCard(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = newCardNumber.replace(/\s+/g, '');
    if (cleaned.length !== cardLength) {
      showToast('err', `رقم البطاقة يجب أن يتكون من ${cardLength} رقماً حسب إعدادات النظام`);
      return;
    }

    setIssuingCard(true);
    try {
      const res = await apiRequest<{ card: UserLedgerRow }>('/api/admin/cards', {
        method: 'POST',
        body: JSON.stringify({
          cardNumber: cleaned,
          phone: newCardPhone.trim() || undefined,
        }),
      });
      setNewCardNumber('');
      setNewCardPhone('');
      await loadDashboard();
      showToast('ok', `تم إصدار البطاقة بنجاح بمعرف ${res.card.user_id} (بانتظار إدخال الاسم من قِبل المشتري)`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر إصدار البطاقة');
    } finally {
      setIssuingCard(false);
    }
  }

  async function handleImportCardsExcel(file: File | undefined) {
    if (!file) return;
    setImportingCards(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<{ importedCount: number; skippedCount: number; errors: string[] }>(
        '/api/admin/cards/import-excel',
        { method: 'POST', body: fd },
      );
      await loadDashboard();
      showToast(
        'ok',
        `تم استيراد ${res.importedCount} بطاقة بنجاح` +
          (res.skippedCount > 0 ? ` (تم تخطي ${res.skippedCount} بطاقة غير مطابقة أو مكررة)` : ''),
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر استيراد البطاقات');
    } finally {
      setImportingCards(false);
    }
  }

  async function handleToggleCardStatus(card: UserLedgerRow) {
    try {
      await apiRequest(`/api/admin/cards/${card.user_id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !card.is_active }),
      });
      await loadDashboard();
      showToast('ok', `تم ${!card.is_active ? 'تفعيل' : 'إيقاف'} البطاقة ${card.user_id}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تغيير حالة البطاقة');
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const len = Number(settingsLength);
    if (!Number.isInteger(len) || len < 4 || len > 24) {
      showToast('err', 'عدد أرقام البطاقة يجب أن يكون بين 4 و 24 رقماً');
      return;
    }
    setSavingSettings(true);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          cardLength: len,
          supervisorWhatsapp: settingsWhatsapp.trim(),
        }),
      });
      await loadDashboard();
      showToast('ok', 'تم حفظ إعدادات النظام بنجاح');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر حفظ الإعدادات');
    } finally {
      setSavingSettings(false);
    }
  }

  function isCurrentStaffMember(staff: StaffAccountRow): boolean {
    return (
      (Boolean(principal.staffId) && principal.staffId === staff.id) ||
      (Boolean(principal.username) && principal.username?.toLowerCase() === staff.username.toLowerCase())
    );
  }

  function openCreateStaffModal() {
    setEditingStaff(null);
    setStaffForm({ ...EMPTY_STAFF_FORM });
    setStaffFormError(null);
    setStaffModalOpen(true);
  }

  function openEditStaffModal(staff: StaffAccountRow) {
    setEditingStaff(staff);
    setStaffForm({
      fullName: staff.full_name,
      username: staff.username,
      role: staff.role,
      password: '',
      isActive: staff.is_active,
    });
    setStaffFormError(null);
    setStaffModalOpen(true);
  }

  function closeStaffModal() {
    if (savingStaff) return;
    setStaffModalOpen(false);
    setEditingStaff(null);
    setStaffFormError(null);
  }

  async function handleSaveStaff(e: React.FormEvent) {
    e.preventDefault();
    setStaffFormError(null);
    const fullName = staffForm.fullName.trim();
    const username = staffForm.username.trim();
    const password = staffForm.password;

    if (fullName.length < 2) {
      setStaffFormError('الاسم الكامل يجب أن لا يقل عن حرفين');
      return;
    }
    if (!/^[a-zA-Z0-9._-]{3,80}$/.test(username)) {
      setStaffFormError('اسم المستخدم يقبل 3 أحرف إنجليزية وأرقام والرموز (. _ -) فقط على الأقل');
      return;
    }
    if (!editingStaff && password.length < 6) {
      setStaffFormError('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
      return;
    }
    if (editingStaff && password.length > 0 && password.length < 6) {
      setStaffFormError('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
      return;
    }

    setSavingStaff(true);
    try {
      if (editingStaff) {
        const payload: Record<string, unknown> = {
          fullName,
          username,
        };
        if (!isCurrentStaffMember(editingStaff)) {
          payload.role = staffForm.role;
          payload.isActive = staffForm.isActive;
        }
        if (password.length > 0) {
          payload.newPassword = password;
        }
        const res = await apiRequest<{ staff: StaffAccountRow }>(`/api/admin/staff/${editingStaff.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setStaffModalOpen(false);
        setEditingStaff(null);
        setStaffFormError(null);
        await loadDashboard();
        showToast('ok', `تم تحديث بيانات الموظف ${res.staff.full_name} بنجاح`);
      } else {
        const res = await apiRequest<{ staff: StaffAccountRow }>('/api/admin/staff', {
          method: 'POST',
          body: JSON.stringify({
            fullName,
            username,
            role: staffForm.role,
            password,
            isActive: staffForm.isActive,
          }),
        });
        setStaffModalOpen(false);
        setStaffFormError(null);
        await loadDashboard();
        showToast('ok', `تمت إضافة الموظف ${res.staff.full_name} (${res.staff.username}) بنجاح`);
      }
    } catch (err) {
      setStaffFormError(err instanceof Error ? err.message : 'تعذر حفظ بيانات الموظف');
    } finally {
      setSavingStaff(false);
    }
  }

  async function handleToggleStaffStatus(staff: StaffAccountRow) {
    try {
      await apiRequest(`/api/admin/staff/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !staff.is_active }),
      });
      await loadDashboard();
      showToast('ok', `تم تحديث حالة حساب ${staff.username}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر تحديث الحساب');
    }
  }

  function openDeleteCustomerModal(card: UserLedgerRow) {
    setDeleteTargetUser(card);
    setDeleteStep(1);
    setDeleteAck(false);
  }

  async function handleConfirmDeleteCustomer() {
    if (!deleteTargetUser || deleteStep !== 2 || !deleteAck) return;
    setDeletingUser(true);
    try {
      await apiRequest(`/api/admin/cards/${deleteTargetUser.user_id}`, { method: 'DELETE' });
      const deletedId = deleteTargetUser.user_id;
      setDeleteTargetUser(null);
      await loadDashboard();
      showToast('ok', `تم حذف المشتري ${deletedId} وكافة سجلاته المرتبطة من النظام نهائياً`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر حذف المشتري');
    } finally {
      setDeletingUser(false);
    }
  }

  async function loadStaffPerformance(targetStaffId = perfStaffId, from = perfFrom, to = perfTo) {
    if (!targetStaffId) return;
    setLoadingPerf(true);
    try {
      const qs = new URLSearchParams({ staffId: targetStaffId });
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const data = await apiRequest<StaffPerformanceReport>(`/api/admin/staff-performance?${qs.toString()}`);
      setPerfReport(data);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'تعذر استخراج تقرير أداء الموظف');
    } finally {
      setLoadingPerf(false);
    }
  }

  function openStaffPerformanceTab(staffId: string) {
    setPerfStaffId(staffId);
    setActiveTab('performance');
    void loadStaffPerformance(staffId, perfFrom, perfTo);
  }

  function triggerPrintReport(payload: PrintReportPayload) {
    setPrintReport(payload);
    setTimeout(() => window.print(), 140);
  }

  function handleExportPerformancePdf() {
    if (!perfReport) return;
    const roleLabel = STAFF_ROLE_META[perfReport.staff.role]?.label || perfReport.staff.role;
    triggerPrintReport({
      title: 'تقرير إنجاز وتقدير أداء الموظف (PDF)',
      subtitle: `${perfReport.staff.full_name || perfReport.staff.username} (${perfReport.staff.username}) — ${roleLabel}`,
      printedBy: principal.fullName || principal.username || 'مشرف النظام',
      meta: [
        { label: 'الاسم الكامل', value: perfReport.staff.full_name || '—' },
        { label: 'اسم المستخدم', value: perfReport.staff.username },
        { label: 'الدور الوظيفي', value: roleLabel },
        { label: 'من تاريخ', value: perfReport.period.from || 'البداية' },
        { label: 'إلى تاريخ', value: perfReport.period.to || 'حتى الآن' },
        { label: 'تقدير الأداء', value: perfReport.summary.rating },
      ],
      kpis: [
        { label: 'إجمالي الحركات المنجزة', value: formatNumberEn(perfReport.summary.totalActions) },
        { label: 'إجمالي المبالغ المعالجة', value: formatIqd(perfReport.summary.totalHandledAmount) },
        { label: 'تنوع المهام المنفذة', value: formatNumberEn(perfReport.summary.breakdown.length) },
        { label: 'حالة الحساب', value: perfReport.staff.is_active ? 'مفعل' : 'معطل' },
      ],
      columns: ['التاريخ والوقت', 'نوع الإجراء', 'المرجع', 'المستفيد', 'المبلغ', 'التفاصيل'],
      rows: perfReport.logs.map((l) => [
        formatDateTimeEn(l.created_at),
        l.action_label,
        l.entity_id || '—',
        l.target_user_id || '—',
        l.amount !== null ? formatIqd(l.amount) : '—',
        l.details || '—',
      ]),
      emptyText: 'لا توجد حركات مسجلة لهذا الموظف ضمن الفترة المحددة.',
    });
  }

  function handleExportPerformanceExcel() {
    if (!perfReport) return;
    exportToExcelXlsx({
      filename: `تقرير_اداء_${perfReport.staff.username}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'أداء الموظف',
      title: `تقرير إنجاز وتقدير أداء: ${perfReport.staff.full_name || perfReport.staff.username}`,
      metaLines: [
        `اسم المستخدم: ${perfReport.staff.username} | الدور: ${STAFF_ROLE_META[perfReport.staff.role]?.label || perfReport.staff.role}`,
        `التقدير العام: ${perfReport.summary.rating} | إجمالي الإجراءات: ${perfReport.summary.totalActions} | إجمالي المبالغ: ${formatIqd(perfReport.summary.totalHandledAmount)}`,
      ],
      rows: perfReport.logs,
      columns: [
        { header: 'التاريخ والوقت', value: (l) => formatDateTimeEn(l.created_at) },
        { header: 'نوع الإجراء', value: (l) => l.action_label },
        { header: 'رقم المرجع', value: (l) => l.entity_id || '' },
        { header: 'معرف المستفيد', value: (l) => l.target_user_id || '' },
        { header: 'المبلغ (د.ع)', value: (l) => (l.amount !== null ? l.amount : '') },
        { header: 'التفاصيل', value: (l) => l.details || '' },
      ],
    });
  }

  const filteredReportAuditLogs = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (reportRoleFilter && l.actor_role !== reportRoleFilter) return false;
      const d = (l.created_at || '').slice(0, 10);
      if (reportDateFrom && d < reportDateFrom) return false;
      if (reportDateTo && d > reportDateTo) return false;
      if (!q) return true;
      return (
        l.action_label.toLowerCase().includes(q) ||
        (l.actor_name || '').toLowerCase().includes(q) ||
        (l.actor_username || '').toLowerCase().includes(q) ||
        (l.details || '').toLowerCase().includes(q) ||
        (l.target_user_id || '').toLowerCase().includes(q) ||
        (l.entity_id || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, reportSearch, reportDateFrom, reportDateTo, reportRoleFilter]);

  const filteredReportCards = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return cards.filter((c) => {
      if (reportRoleFilter === 'ACTIVE' && !c.is_active) return false;
      if (reportRoleFilter === 'STOPPED' && c.is_active) return false;
      if (!q) return true;
      return (
        c.user_id.toLowerCase().includes(q) ||
        c.card_number.includes(q) ||
        (c.full_name || '').toLowerCase().includes(q) ||
        (c.phone || '').includes(q)
      );
    });
  }, [cards, reportSearch, reportRoleFilter]);

  function handleExportSystemReportPdf() {
    if (reportDataset === 'audit') {
      triggerPrintReport({
        title: 'سجل التدقيق والعمليات الشامل للمنصة (PDF)',
        printedBy: principal.fullName || principal.username || 'مشرف النظام',
        meta: [
          { label: 'الدور الوظيفي', value: reportRoleFilter || 'كافة الأدوار' },
          { label: 'من تاريخ', value: reportDateFrom || 'البداية' },
          { label: 'إلى تاريخ', value: reportDateTo || 'حتى الآن' },
          { label: 'عدد السجلات', value: formatNumberEn(filteredReportAuditLogs.length) },
        ],
        columns: ['التاريخ', 'الموظف', 'الدور', 'الإجراء', 'المرجع', 'المستفيد', 'المبلغ', 'التفاصيل'],
        rows: filteredReportAuditLogs.map((l) => [
          formatDateTimeEn(l.created_at),
          l.actor_name || l.actor_username || '—',
          l.actor_role,
          l.action_label,
          l.entity_id || '—',
          l.target_user_id || '—',
          l.amount !== null ? formatIqd(l.amount) : '—',
          l.details || '—',
        ]),
      });
      return;
    }
    triggerPrintReport({
      title: 'التقرير الشامل للبطاقات وذمم المشترين (PDF)',
      printedBy: principal.fullName || principal.username || 'مشرف النظام',
      meta: [{ label: 'إجمالي البطاقات', value: formatNumberEn(filteredReportCards.length) }],
      columns: ['المعرف', 'رقم البطاقة', 'الاسم', 'الهاتف', 'المتبقي بذمته', 'الحالة', 'تاريخ الإصدار'],
      rows: filteredReportCards.map((c) => [
        c.user_id,
        c.card_number,
        c.full_name || 'لم يُحدث بعد',
        c.phone || '—',
        formatIqd(c.remaining_balance),
        c.is_active ? 'فعالة' : 'موقوفة',
        formatDateEn(c.created_at),
      ]),
    });
  }

  function handleExportSystemReportExcel() {
    if (reportDataset === 'audit') {
      exportToExcelXlsx({
        filename: `سجل_التدقيق_الشامل_${new Date().toISOString().slice(0, 10)}.xlsx`,
        sheetName: 'سجل التدقيق',
        title: 'المنصة الإلكترونية - سجل التدقيق والعمليات العام',
        rows: filteredReportAuditLogs,
        columns: [
          { header: 'التاريخ والوقت', value: (l) => formatDateTimeEn(l.created_at) },
          { header: 'الموظف', value: (l) => l.actor_name || l.actor_username || '' },
          { header: 'الصلاحية', value: (l) => l.actor_role },
          { header: 'الإجراء', value: (l) => l.action_label },
          { header: 'المرجع', value: (l) => l.entity_id || '' },
          { header: 'المستفيد', value: (l) => l.target_user_id || '' },
          { header: 'المبلغ (د.ع)', value: (l) => (l.amount !== null ? l.amount : '') },
          { header: 'التفاصيل', value: (l) => l.details || '' },
        ],
      });
      return;
    }
    exportToExcelXlsx({
      filename: `تقرير_البطاقات_والذمم_${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'بطاقات المشترين',
      title: 'المنصة الإلكترونية - سجل بطاقات المشترين والذمم',
      rows: filteredReportCards,
      columns: [
        { header: 'معرف المشتري', value: (c) => c.user_id },
        { header: 'رقم البطاقة', value: (c) => c.card_number },
        { header: 'الاسم الكامل', value: (c) => c.full_name || 'غير محدث' },
        { header: 'الهاتف', value: (c) => c.phone || '' },
        { header: 'المتبقي بذمته (د.ع)', value: (c) => c.remaining_balance },
        { header: 'الحالة', value: (c) => (c.is_active ? 'فعالة' : 'موقوفة') },
        { header: 'تاريخ الإصدار', value: (c) => formatDateEn(c.created_at) },
      ],
    });
  }

  return (
    <>
    <PortalLayout
      principal={principal}
      roleTitle="مشرف النظام العام"
      activeTab={activeTab}
      onTabChange={(id) => {
        setActiveTab(id as typeof activeTab);
        if (id === 'performance' && perfStaffId && !perfReport) {
          void loadStaffPerformance(perfStaffId, perfFrom, perfTo);
        }
      }}
      onLogout={onLogout}
      onRefresh={() => loadDashboard(true)}
      refreshing={refreshing}
      tabs={[
        {
          id: 'main',
          label: 'إصدار وإدارة البطاقات والموظفين',
          icon: <CreditCard className="h-4 w-4" />,
          badge: cards.length,
        },
        {
          id: 'performance',
          label: 'تقرير إنجاز وأداء الموظفين',
          icon: <Award className="h-4 w-4" />,
          badge: staffAccounts.length,
        },
        {
          id: 'reports',
          label: 'سجل التدقيق والتقارير الشاملة',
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
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* 1. ISSUE CARD FORM (NO NAME FIELD) */}
          <form onSubmit={handleIssueCard} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-gold-500" />
              <h2 className="text-base font-black text-navy-950">إصدار بطاقة جديدة</h2>
            </div>
            <p className="text-xs text-slate-500">
              يُطلب رقم البطاقة إجبارياً فقط (<span className="num-en font-bold">{cardLength}</span> رقماً) بدون حقل اسم؛ يقوم المشتري بإدخال اسمه عند الدخول.
            </p>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">
                رقم البطاقة (إجباري — <span className="num-en">{cardLength}</span> رقماً) *
              </label>
              <input
                type="text"
                dir="ltr"
                inputMode="numeric"
                maxLength={cardLength}
                value={newCardNumber}
                onChange={(e) => setNewCardNumber(e.target.value.replace(/[^\d]/g, ''))}
                placeholder={'4100'.padEnd(cardLength, '0')}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-black tracking-widest num-en"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-950 mb-1">رقم الهاتف (اختياري)</label>
              <input
                type="text"
                dir="ltr"
                value={newCardPhone}
                onChange={(e) => setNewCardPhone(e.target.value)}
                placeholder="07701234567"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold num-en"
              />
            </div>

            <button
              type="submit"
              disabled={issuingCard}
              className="w-full rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 py-3 text-sm font-black text-navy-950 shadow-sm hover:brightness-105"
            >
              {issuingCard ? 'جاري الإصدار...' : 'إصدار وتفعيل البطاقة'}
            </button>
          </form>

          {/* 2. BULK IMPORT CARDS FROM EXCEL */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                <h2 className="text-base font-black text-navy-950">استيراد أرقام البطاقات دفعة واحدة</h2>
              </div>
              <p className="text-xs text-slate-500">
                الأعمدة المعتمدة: <strong className="text-navy-900">رقم البطاقة | رقم الهاتف اختياري</strong>
              </p>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
                الطول المعتمد حالياً عند الاستيراد: <strong className="num-en text-navy-950">{cardLength}</strong> رقماً إنجليزياً.
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void downloadAuthenticatedFile('/api/admin/cards/excel-template', 'cards-template.xlsx')}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-navy-950/20 bg-slate-50 py-2.5 text-xs font-bold text-navy-950 hover:bg-slate-100"
              >
                <Download className="h-4 w-4 text-gold-600" />
                تحميل قالب Excel للبطاقات
              </button>

              <button
                type="button"
                disabled={importingCards}
                onClick={() => excelInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-black text-white hover:bg-emerald-700"
              >
                <Upload className="h-4 w-4" />
                {importingCards ? 'جاري الاستيراد...' : 'استيراد قائمة البطاقات (Excel / CSV)'}
              </button>

              <input
                ref={excelInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  void handleImportCardsExcel(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          {/* 3. SYSTEM SETTINGS */}
          <form onSubmit={handleSaveSettings} className="rounded-2xl border border-slate-200 bg-navy-950 p-5 text-white shadow-md space-y-4">
            <div className="flex items-center gap-2">
              <Settings className="h-5 w-5 text-gold-400" />
              <h2 className="text-base font-black text-gold-400">إعدادات النظام العامة</h2>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">عدد أرقام البطاقة المعتمدة</label>
              <input
                type="number"
                dir="ltr"
                min={4}
                max={24}
                value={settingsLength}
                onChange={(e) => setSettingsLength(e.target.value)}
                className="w-full rounded-xl border border-navy-700 bg-navy-900 px-3.5 py-2.5 text-sm font-black text-white num-en"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">رقم واتساب المشرف المرسل للإشعارات</label>
              <input
                type="text"
                dir="ltr"
                value={settingsWhatsapp}
                onChange={(e) => setSettingsWhatsapp(e.target.value)}
                placeholder="+9647701234567"
                className="w-full rounded-xl border border-navy-700 bg-navy-900 px-3.5 py-2.5 text-sm font-bold text-white num-en"
                required
              />
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full rounded-xl bg-gold-500 py-3 text-sm font-black text-navy-950 hover:bg-gold-400"
            >
              {savingSettings ? 'جاري الحفظ...' : 'حفظ إعدادات النظام'}
            </button>
          </form>
        </div>

        {/* 4. CARDS MANAGEMENT TABLE */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-black text-navy-950">
              إدارة البطاقات المصدرة (<span className="num-en">{formatNumberEn(cards.length)}</span> بطاقة)
            </h2>
            <div className="relative w-full sm:w-72">
              <Search className="absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث برقم البطاقة، المعرف، الاسم..."
                className="w-full rounded-xl border border-slate-300 py-2 pr-9 pl-3 text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-navy-950 text-white">
                  <th className="p-3 text-right font-bold">المعرف</th>
                  <th className="p-3 text-right font-bold">رقم البطاقة</th>
                  <th className="p-3 text-right font-bold">اسم المشتري</th>
                  <th className="p-3 text-right font-bold">الهاتف</th>
                  <th className="p-3 text-right font-bold">المتبقي بذمته</th>
                  <th className="p-3 text-right font-bold">تاريخ الإصدار</th>
                  <th className="p-3 text-right font-bold">الحالة</th>
                  <th className="p-3 text-right font-bold">التحكم</th>
                </tr>
              </thead>
              <tbody>
                {filteredCards.map((c) => (
                  <tr key={c.user_id} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="p-3 font-black num-en">{c.user_id}</td>
                    <td className="p-3 font-bold num-en">{c.card_number}</td>
                    <td className="p-3">
                      {c.full_name ? (
                        <span className="font-bold text-navy-950">{c.full_name}</span>
                      ) : (
                        <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 border border-amber-200">
                          لم يُحدَّث من المشتري بعد
                        </span>
                      )}
                    </td>
                    <td className="p-3 num-en">{c.phone || '—'}</td>
                    <td className="p-3 num-en font-bold text-rose-700">{formatIqd(c.remaining_balance)}</td>
                    <td className="p-3 num-en text-slate-500">{formatDateEn(c.created_at)}</td>
                    <td className="p-3">
                      <StatusBadge status={c.is_active ? 'فعالة' : 'موقوفة'} />
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleCardStatus(c)}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold ${
                            c.is_active
                              ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" />
                          {c.is_active ? 'إيقاف' : 'تفعيل'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openDeleteCustomerModal(c)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-600 px-3 py-1.5 text-xs font-black text-white hover:bg-rose-700"
                          title="حذف المشتري نهائياً مع جميع سجلاته المرتبطة"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          حذف المشتري نهائياً
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 5. STAFF ACCOUNTS MANAGEMENT */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-navy-900" />
              <h3 className="text-base font-black text-navy-950">حسابات الإدارة والموظفين (RBAC)</h3>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600 num-en">
                {staffAccounts.length}
              </span>
            </div>
            <button
              type="button"
              onClick={openCreateStaffModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-black text-gold-400 shadow-sm transition hover:bg-navy-950"
            >
              <UserPlus className="h-4 w-4" />
              إضافة موظف جديد
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                  <th className="p-2.5 text-right font-bold">اسم المستخدم</th>
                  <th className="p-2.5 text-right font-bold">الاسم الكامل</th>
                  <th className="p-2.5 text-right font-bold">الدور الوظيفي</th>
                  <th className="p-2.5 text-right font-bold">تاريخ الإضافة</th>
                  <th className="p-2.5 text-right font-bold">الحالة</th>
                  <th className="p-2.5 text-right font-bold">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {staffAccounts.map((st) => {
                  const roleMeta = STAFF_ROLE_META[st.role] ?? {
                    label: st.role,
                    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
                  };
                  const isSelf = isCurrentStaffMember(st);

                  return (
                    <tr key={st.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="p-2.5 font-bold num-en">
                        <div className="flex items-center gap-1.5">
                          <span>{st.username}</span>
                          {isSelf && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                              حسابك
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-2.5 font-bold text-navy-950">{st.full_name}</td>
                      <td className="p-2.5">
                        <span
                          className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-bold ${roleMeta.badgeClass}`}
                        >
                          {roleMeta.label}
                        </span>
                      </td>
                      <td className="p-2.5 num-en text-slate-500">
                        {st.created_at ? formatDateEn(st.created_at) : '—'}
                      </td>
                      <td className="p-2.5">
                        <StatusBadge status={st.is_active ? 'فعالة' : 'معطل'} />
                      </td>
                      <td className="p-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openStaffPerformanceTab(st.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-navy-950 px-2.5 py-1 text-xs font-bold text-gold-400 hover:bg-navy-900"
                          >
                            <Award className="h-3.5 w-3.5" />
                            تقرير الأداء
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditStaffModal(st)}
                            className="inline-flex items-center gap-1 rounded-lg border border-navy-200 bg-navy-50/40 px-3 py-1 text-xs font-bold text-navy-900 hover:bg-navy-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            تعديل
                          </button>
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => void handleToggleStaffStatus(st)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1 text-xs font-bold ${
                                st.is_active
                                  ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                              {st.is_active ? 'تعطيل الحساب' : 'تفعيل الحساب'}
                            </button>
                          )}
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

      {/* TAB 2: EMPLOYEE PERFORMANCE & RATING REPORT (Req #4) */}
      {activeTab === 'performance' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-black text-navy-950">تقرير إنجاز وتقدير أداء الموظفين</h2>
                <p className="text-xs text-slate-500">
                  اختر الموظف والفترة الزمنية لاستخراج ملخص الإنجاز والتقدير العام وتصديرها بصيغة PDF أو Excel (.xlsx).
                </p>
              </div>
              {perfReport && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportPerformancePdf}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-navy-950 px-3.5 py-2 text-xs font-black text-gold-400 hover:bg-navy-900"
                  >
                    <FileDown className="h-4 w-4" />
                    تصدير PDF
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPerformanceExcel}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-black text-white hover:bg-emerald-700"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    تصدير Excel (.xlsx)
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 items-end">
              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">اختر الموظف</label>
                <select
                  value={perfStaffId}
                  onChange={(e) => setPerfStaffId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
                >
                  {staffAccounts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name || s.username} ({STAFF_ROLE_META[s.role]?.label || s.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">من تاريخ</label>
                <input
                  type="date"
                  value={perfFrom}
                  onChange={(e) => setPerfFrom(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs num-en"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-navy-950 mb-1">إلى تاريخ</label>
                <input
                  type="date"
                  value={perfTo}
                  onChange={(e) => setPerfTo(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs num-en"
                />
              </div>
              <button
                type="button"
                disabled={loadingPerf || !perfStaffId}
                onClick={() => void loadStaffPerformance(perfStaffId, perfFrom, perfTo)}
                className="rounded-xl bg-gold-500 px-4 py-2 text-xs font-black text-navy-950 hover:bg-gold-400 disabled:opacity-60"
              >
                {loadingPerf ? 'جاري التحميل...' : 'عرض وتحديث التقرير'}
              </button>
            </div>
          </div>

          {perfReport && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl bg-navy-950 p-5 text-white shadow-sm">
                  <div className="text-xs font-bold text-slate-300">الموظف / الدور</div>
                  <div className="mt-2 text-base font-black text-gold-400">
                    {perfReport.staff.full_name || perfReport.staff.username}
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1">
                    {STAFF_ROLE_META[perfReport.staff.role]?.label || perfReport.staff.role}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="text-xs font-bold text-slate-500">إجمالي الحركات والإنجاز</div>
                  <div className="mt-2 text-2xl font-black text-navy-950 num-en">
                    {formatNumberEn(perfReport.summary.totalActions)} حركة
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="text-xs font-bold text-slate-500">إجمالي المبالغ المعالجة</div>
                  <div className="mt-2 text-2xl font-black text-emerald-700 num-en">
                    {formatIqd(perfReport.summary.totalHandledAmount)}
                  </div>
                </div>
                <div className="rounded-2xl border-2 border-gold-400 bg-amber-50 p-5 shadow-sm">
                  <div className="text-xs font-bold text-amber-900">تقدير الأداء والتقييم</div>
                  <div className="mt-2 text-sm font-black text-navy-950">{perfReport.summary.rating}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                  <h3 className="text-sm font-black text-navy-950">توزيع الإجراءات حسب النوع</h3>
                  {perfReport.summary.breakdown.length === 0 ? (
                    <p className="text-xs text-slate-500">لا توجد حركات مسجلة ضمن الفترة المحددة.</p>
                  ) : (
                    <div className="space-y-2">
                      {perfReport.summary.breakdown.map((b, i) => (
                        <div key={i} className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs">
                          <span className="font-bold text-navy-950">{b.actionLabel}</span>
                          <div className="text-left num-en">
                            <span className="rounded-full bg-navy-950 px-2 py-0.5 text-[11px] font-bold text-gold-400">
                              {b.count}
                            </span>
                            {b.totalAmount > 0 && (
                              <div className="text-[11px] font-bold text-emerald-700 mt-0.5">
                                {formatIqd(b.totalAmount)}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm overflow-x-auto">
                  <h3 className="text-sm font-black text-navy-950 mb-3">
                    سجل الحركات التفصيلي للموظف ({formatNumberEn(perfReport.logs.length)})
                  </h3>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-navy-950 text-white">
                        <th className="p-2.5 text-right font-bold">التاريخ</th>
                        <th className="p-2.5 text-right font-bold">الإجراء</th>
                        <th className="p-2.5 text-right font-bold">المرجع</th>
                        <th className="p-2.5 text-right font-bold">المبلغ</th>
                        <th className="p-2.5 text-right font-bold">التفاصيل</th>
                      </tr>
                    </thead>
                    <tbody>
                      {perfReport.logs.map((l) => (
                        <tr key={l.id} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className="p-2.5 num-en text-slate-500">{formatDateTimeEn(l.created_at)}</td>
                          <td className="p-2.5 font-bold">{l.action_label}</td>
                          <td className="p-2.5 num-en font-bold">{l.entity_id || '—'}</td>
                          <td className="p-2.5 num-en">{l.amount !== null ? formatIqd(l.amount) : '—'}</td>
                          <td className="p-2.5">{l.details || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: SYSTEM-WIDE AUDIT LOGS & EXPORT REPORTS (Req #10) */}
      {activeTab === 'reports' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            {[
              { id: 'audit', label: 'سجل التدقيق العام لجميع الموظفين' },
              { id: 'cards', label: 'تقرير البطاقات وذمم المشترين' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setReportDataset(item.id as typeof reportDataset);
                  setReportRoleFilter('');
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
            title={reportDataset === 'audit' ? 'سجل التدقيق العام للنظام' : 'تقرير بطاقات المشترين الشامل'}
            subtitle="تصدير فوري بصيغة PDF أو Excel (.xlsx) مع فلاتر البحث والتاريخ والصلاحية"
            search={reportSearch}
            onSearchChange={setReportSearch}
            dateFrom={reportDataset === 'audit' ? reportDateFrom : undefined}
            onDateFromChange={reportDataset === 'audit' ? setReportDateFrom : undefined}
            dateTo={reportDataset === 'audit' ? reportDateTo : undefined}
            onDateToChange={reportDataset === 'audit' ? setReportDateTo : undefined}
            selectFilter={
              reportDataset === 'audit'
                ? {
                    label: 'الصلاحية',
                    value: reportRoleFilter,
                    options: [
                      { value: '', label: 'كل الأدوار' },
                      { value: 'SUPPLIER', label: 'المجهز' },
                      { value: 'ACCOUNTANT', label: 'المحاسب' },
                      { value: 'PROCUREMENT', label: 'المشتريات' },
                      { value: 'SUPER_ADMIN', label: 'مشرف النظام' },
                    ],
                    onChange: setReportRoleFilter,
                  }
                : {
                    label: 'حالة البطاقة',
                    value: reportRoleFilter,
                    options: [
                      { value: '', label: 'كل البطاقات' },
                      { value: 'ACTIVE', label: 'فعالة' },
                      { value: 'STOPPED', label: 'موقوفة' },
                    ],
                    onChange: setReportRoleFilter,
                  }
            }
            totalCount={reportDataset === 'audit' ? filteredReportAuditLogs.length : filteredReportCards.length}
            onExportPdf={handleExportSystemReportPdf}
            onExportExcel={handleExportSystemReportExcel}
            onResetFilters={() => {
              setReportSearch('');
              setReportDateFrom('');
              setReportDateTo('');
              setReportRoleFilter('');
            }}
          />

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm overflow-x-auto">
            {reportDataset === 'audit' ? (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-navy-950 text-white">
                    <th className="p-3 text-right font-bold">التاريخ</th>
                    <th className="p-3 text-right font-bold">الموظف</th>
                    <th className="p-3 text-right font-bold">الصلاحية</th>
                    <th className="p-3 text-right font-bold">الإجراء</th>
                    <th className="p-3 text-right font-bold">المرجع</th>
                    <th className="p-3 text-right font-bold">المبلغ</th>
                    <th className="p-3 text-right font-bold">التفاصيل</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReportAuditLogs.map((l) => (
                    <tr key={l.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="p-2.5 num-en text-slate-500">{formatDateTimeEn(l.created_at)}</td>
                      <td className="p-2.5 font-bold">{l.actor_name || l.actor_username || '—'}</td>
                      <td className="p-2.5">{l.actor_role}</td>
                      <td className="p-2.5 font-bold text-navy-950">{l.action_label}</td>
                      <td className="p-2.5 num-en font-bold">{l.entity_id || '—'}</td>
                      <td className="p-2.5 num-en">{l.amount !== null ? formatIqd(l.amount) : '—'}</td>
                      <td className="p-2.5 text-slate-700">{l.details || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-navy-950 text-white">
                    <th className="p-3 text-right font-bold">المعرف</th>
                    <th className="p-3 text-right font-bold">البطاقة</th>
                    <th className="p-3 text-right font-bold">الاسم</th>
                    <th className="p-3 text-right font-bold">الهاتف</th>
                    <th className="p-3 text-right font-bold">المتبقي بذمته</th>
                    <th className="p-3 text-right font-bold">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReportCards.map((c) => (
                    <tr key={c.user_id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="p-2.5 num-en font-bold">{c.user_id}</td>
                      <td className="p-2.5 num-en">{c.card_number}</td>
                      <td className="p-2.5 font-bold">{c.full_name || 'غير محدث'}</td>
                      <td className="p-2.5 num-en">{c.phone || '—'}</td>
                      <td className="p-2.5 num-en font-bold text-rose-700">{formatIqd(c.remaining_balance)}</td>
                      <td className="p-2.5"><StatusBadge status={c.is_active ? 'فعالة' : 'موقوفة'} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* DOUBLE-CONFIRMATION PERMANENT DELETE CUSTOMER MODAL (Req #2) */}
      {deleteTargetUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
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
                  <h4 className="text-base font-black text-rose-800">
                    {deleteStep === 1 ? 'تحذير: حذف المشتري نهائياً (خطوة 1 من 2)' : 'التأكيد النهائي للحذف الدائم (خطوة 2 من 2)'}
                  </h4>
                  <p className="text-[11px] font-bold text-slate-500">لا يمكن التراجع عن هذه العملية نهائياً</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !deletingUser && setDeleteTargetUser(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <div className="font-black text-navy-950">
                {deleteTargetUser.full_name || 'بدون اسم مسجل'} (<span className="num-en">{deleteTargetUser.user_id}</span>)
              </div>
              <div className="text-slate-600 num-en">
                بطاقة: {deleteTargetUser.card_number} | هاتف: {deleteTargetUser.phone || '—'}
              </div>
              <div className="font-black text-rose-700 num-en">
                المتبقي بذمته: {formatIqd(deleteTargetUser.remaining_balance)}
              </div>
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold leading-relaxed text-rose-800">
              سيتم حذف حساب المشتري وبطاقته وكافة طلباته وأقساطه ودفعاته وإشعاراته وجدوله المالي من قاعدة البيانات بشكل نهائي مع توثيق العملية في سجل التدقيق.
            </div>

            <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-bold text-navy-950">
              <input
                type="checkbox"
                checked={deleteAck}
                onChange={(e) => setDeleteAck(e.target.checked)}
                className="h-4 w-4 rounded border-rose-400 text-rose-600"
              />
              <span>أقر بأنني تحققت من بيانات المشتري وأوافق على الحذف النهائي الدائم</span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingUser}
                onClick={() => setDeleteTargetUser(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
              >
                إلغاء
              </button>
              {deleteStep === 1 ? (
                <button
                  type="button"
                  disabled={!deleteAck}
                  onClick={() => setDeleteStep(2)}
                  className="rounded-xl bg-amber-500 px-5 py-2 text-xs font-black text-navy-950 hover:bg-amber-400 disabled:opacity-40"
                >
                  متابعة للتأكيد النهائي
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!deleteAck || deletingUser}
                  onClick={() => void handleConfirmDeleteCustomer()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-5 py-2 text-xs font-black text-white hover:bg-rose-700 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                  {deletingUser ? 'جاري الحذف النهائي...' : 'تأكيد الحذف النهائي للزبون وسجلاته'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {staffModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="staff-modal-title"
        >
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                {editingStaff ? (
                  <Pencil className="h-5 w-5 text-navy-900" />
                ) : (
                  <UserPlus className="h-5 w-5 text-navy-900" />
                )}
                <h4 id="staff-modal-title" className="text-base font-black text-navy-950">
                  {editingStaff ? `تعديل بيانات الموظف (${editingStaff.username})` : 'إضافة موظف جديد'}
                </h4>
              </div>
              <button
                type="button"
                onClick={closeStaffModal}
                disabled={savingStaff}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStaff} className="space-y-4">
              {staffFormError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-800">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                  <span>{staffFormError}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">الاسم الكامل</label>
                <input
                  type="text"
                  required
                  value={staffForm.fullName}
                  onChange={(e) => setStaffForm((prev) => ({ ...prev, fullName: e.target.value }))}
                  placeholder="مثال: أحمد كريم الشمري"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-navy-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">اسم المستخدم للدخول</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={staffForm.username}
                  onChange={(e) => setStaffForm((prev) => ({ ...prev, username: e.target.value }))}
                  placeholder="staff_username"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm num-en focus:border-navy-900 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  أحرف إنجليزية وأرقام والرموز (<span className="num-en">. _ -</span>) فقط (3 أحرف على الأقل)
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">الدور الوظيفي (الصلاحية)</label>
                <select
                  value={staffForm.role}
                  disabled={Boolean(editingStaff && isCurrentStaffMember(editingStaff))}
                  onChange={(e) => setStaffForm((prev) => ({ ...prev, role: e.target.value as StaffRole }))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold disabled:bg-slate-100 disabled:text-slate-500 focus:border-navy-900 focus:outline-none"
                >
                  <option value="SUPPLIER">المجهز / الإداري (SUPPLIER)</option>
                  <option value="ACCOUNTANT">المحاسب والمحفظة (ACCOUNTANT)</option>
                  <option value="PROCUREMENT">مسؤول المشتريات (PROCUREMENT)</option>
                  <option value="SUPER_ADMIN">مشرف النظام العام (SUPER_ADMIN)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  {editingStaff ? 'كلمة مرور جديدة (اتركها فارغة للإبقاء على الحالية)' : 'كلمة المرور'}
                </label>
                <input
                  type="password"
                  required={!editingStaff}
                  dir="ltr"
                  value={staffForm.password}
                  onChange={(e) => setStaffForm((prev) => ({ ...prev, password: e.target.value }))}
                  placeholder={editingStaff ? '•••••••• (اختياري)' : '6 أحرف على الأقل'}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm num-en focus:border-navy-900 focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={staffForm.isActive}
                  disabled={Boolean(editingStaff && isCurrentStaffMember(editingStaff))}
                  onChange={(e) => setStaffForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-navy-900 focus:ring-navy-900"
                />
                <span>الحساب مفعّل ويمكنه تسجيل الدخول</span>
              </label>

              {editingStaff && isCurrentStaffMember(editingStaff) && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-800">
                  ملاحظة: لا يمكنك تعطيل حسابك الحالي أو تغيير صلاحيته أثناء تسجيل الدخول.
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeStaffModal}
                  disabled={savingStaff}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingStaff}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-5 py-2 text-xs font-black text-gold-400 shadow-sm hover:bg-navy-950 disabled:opacity-60"
                >
                  {savingStaff ? 'جاري الحفظ...' : editingStaff ? 'حفظ التعديلات' : 'إضافة الموظف'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </PortalLayout>
    <PrintableReportSheet report={printReport} />
    </>
  );
};
