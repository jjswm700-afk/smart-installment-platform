import React from 'react';
import { Bell, LogOut, UserPen, X } from 'lucide-react';
import type { Principal } from '../../types';

export interface CustomerNavTab {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: number | string;
}

interface CustomerLayoutProps {
  principal: Principal;
  tabs: CustomerNavTab[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  onOpenProfile: () => void;
  unreadNotifications: number;
  onOpenNotifications: () => void;
  onLogout: () => void;
  showProfileBanner?: boolean;
  onDismissProfileBanner?: () => void;
  stickyTopContent?: React.ReactNode;
  children: React.ReactNode;
}

export const CustomerLayout: React.FC<CustomerLayoutProps> = ({
  principal,
  tabs,
  activeTab,
  onTabChange,
  onOpenProfile,
  unreadNotifications,
  onOpenNotifications,
  onLogout,
  showProfileBanner = false,
  onDismissProfileBanner,
  stickyTopContent,
  children,
}) => {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-[76px] flex flex-col no-print" dir="rtl">
      {/* 1. Compact Single-Row Top Header (56px / h-14) */}
      <header className="sticky top-0 z-40 h-14 bg-navy-950 text-white px-3 flex items-center justify-between border-b border-slate-800 shadow-md shrink-0">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2">
          {/* Right: Golden M Logo + App Name + Compact Card ID Badge */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-900 border border-gold-500/40 flex items-center justify-center shadow shrink-0 overflow-hidden">
              <img
                src={`${import.meta.env.BASE_URL}logo.png`}
                alt="المنصة الإلكترونية"
                className="w-7 h-7 object-contain"
              />
            </div>
            <div className="leading-tight min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-xs font-black text-white truncate">المنصة الإلكترونية</h1>
                {principal.userId && (
                  <span className="px-1.5 py-0.5 rounded bg-gold-500/20 text-gold-400 text-[9px] font-extrabold num-en shrink-0">
                    {principal.userId}
                  </span>
                )}
              </div>
              <span className="text-[10px] text-slate-300 font-bold truncate block">
                {principal.fullName || 'يرجى إكمال الاسم'}
                {principal.phone ? ` • ${principal.phone}` : ''}
              </span>
            </div>
          </div>

          {/* Left: 3 Compact Icon Actions (36x36px) */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenProfile}
              title="تحديث البيانات الشخصية"
              aria-label="تحديث البيانات الشخصية"
              className="w-9 h-9 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-gold-400 flex items-center justify-center transition"
            >
              <UserPen className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onOpenNotifications}
              title="الإشعارات"
              aria-label="الإشعارات"
              className="relative w-9 h-9 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-white flex items-center justify-center transition"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-[9px] font-black text-white flex items-center justify-center num-en">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onLogout}
              title="تسجيل الخروج"
              aria-label="تسجيل الخروج"
              className="w-9 h-9 rounded-xl bg-rose-950/80 hover:bg-rose-800 text-rose-300 flex items-center justify-center transition"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Optional Slim Dismissible Warning Banner if Profile is Incomplete */}
      {showProfileBanner && (
        <div className="bg-amber-50 border-b border-gold-400/60 px-3 py-1.5 text-navy-950 shrink-0">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 font-bold min-w-0 truncate">
              <UserPen className="w-3.5 h-3.5 text-gold-600 shrink-0" />
              <span className="truncate">يرجى إكمال الاسم ورقم الهاتف لاستلام إشعارات طلباتك</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenProfile}
                className="rounded-lg bg-navy-950 px-2.5 py-1 text-[10px] font-black text-gold-400 hover:bg-navy-900"
              >
                إكمال البيانات
              </button>
              {onDismissProfileBanner && (
                <button
                  type="button"
                  onClick={onDismissProfileBanner}
                  title="إغلاق التنبيه"
                  aria-label="إغلاق التنبيه"
                  className="rounded-lg p-1 text-slate-500 hover:bg-amber-200/60 hover:text-navy-950"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Sticky Sub-Header Content (Filter Bar on Store Tab) */}
      {stickyTopContent}

      {/* 3. Main Content */}
      <main className="flex-1 mx-auto w-full max-w-7xl px-3 py-3">{children}</main>

      {/* 4. Fixed Mobile-Style Bottom Navigation Bar (5 Tabs) */}
      <nav
        aria-label="التنقل الرئيسي للمشتري"
        className="fixed bottom-0 inset-x-0 z-50 h-16 bg-navy-950/95 backdrop-blur-md border-t border-slate-800 px-1.5 flex items-center justify-around shadow-2xl no-print"
      >
        <div className="mx-auto flex w-full max-w-2xl items-center justify-around">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab;
            const hasBadge =
              tab.badge !== undefined && tab.badge !== null && Number(tab.badge) > 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-w-[56px] py-1 transition ${
                  isActive ? 'text-gold-400' : 'text-slate-300 hover:text-gold-400'
                }`}
              >
                <div
                  className={`relative flex items-center justify-center w-9 h-6 rounded-full transition ${
                    isActive ? 'bg-gold-500/20' : ''
                  }`}
                >
                  {tab.icon}
                  {hasBadge && (
                    <span className="absolute -top-1 -left-1 min-w-[16px] h-4 px-1 rounded-full bg-gold-500 text-navy-950 text-[9px] font-black flex items-center justify-center num-en shadow">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span className={`text-[10px] leading-tight ${isActive ? 'font-black' : 'font-bold'}`}>
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
