import React from 'react';
import { Bell, LogOut, CreditCard, RefreshCw } from 'lucide-react';
import type { Principal } from '../../types';

interface NavTab {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: number | string;
}

interface PortalLayoutProps {
  principal: Principal;
  roleTitle: string;
  brandTitle?: string;
  tabs: NavTab[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  onLogout: () => void;
  unreadNotifications?: number;
  onOpenNotifications?: () => void;
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
  headerExtra?: React.ReactNode;
  children: React.ReactNode;
}

export const PortalLayout: React.FC<PortalLayoutProps> = ({
  principal,
  roleTitle,
  brandTitle = typeof __APP_EDITION__ !== 'undefined' && __APP_EDITION__ === 'staff'
    ? 'المنصة الإلكترونية - إدارة'
    : 'المنصة الإلكترونية',
  tabs,
  activeTab,
  onTabChange,
  onLogout,
  unreadNotifications = 0,
  onOpenNotifications,
  onRefresh,
  refreshing = false,
  headerExtra,
  children,
}) => {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 no-print">
      {/* Top Executive Header */}
      <header className="sticky top-0 z-30 border-b border-gold-500/25 bg-navy-950 text-white shadow-lg">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <img
              src={`${import.meta.env.BASE_URL}logo.png`}
              alt={brandTitle}
              className="h-11 w-11 rounded-full bg-white p-0.5 object-contain shadow-md border border-gold-400/50"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-white">{brandTitle}</h1>
                <span className="rounded-full bg-gold-500/20 px-2.5 py-0.5 text-[11px] font-bold text-gold-400 border border-gold-400/30">
                  {roleTitle}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 mt-0.5">
                {principal.role === 'CUSTOMER' ? (
                  <>
                    <span className="inline-flex items-center gap-1 font-bold text-gold-400 num-en">
                      <CreditCard className="h-3.5 w-3.5" />
                      {principal.userId}
                    </span>
                    <span>•</span>
                    <span>{principal.fullName || 'مشتري جديد (يرجى تحديث الاسم)'}</span>
                    {principal.phone && (
                      <>
                        <span>•</span>
                        <span className="num-en">{principal.phone}</span>
                      </>
                    )}
                  </>
                ) : (
                  <span>
                    الموظف: <strong className="text-gold-400">{principal.fullName}</strong> ({principal.username})
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {headerExtra}

            {onRefresh && (
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void onRefresh()}
                title="تحديث البيانات فوراً"
                className="inline-flex items-center gap-1.5 rounded-xl border border-gold-500/40 bg-navy-900 px-3 py-2 text-xs font-bold text-gold-400 transition hover:border-gold-400 hover:bg-navy-800 disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{refreshing ? 'جاري التحديث...' : 'تحديث'}</span>
              </button>
            )}

            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className="relative inline-flex items-center gap-1.5 rounded-xl border border-navy-800 bg-navy-900 px-3 py-2 text-xs font-bold text-slate-100 transition hover:border-gold-400"
              >
                <Bell className="h-4 w-4 text-gold-400" />
                <span className="hidden sm:inline">الإشعارات</span>
                {unreadNotifications > 0 && (
                  <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-extrabold text-white num-en">
                    {unreadNotifications}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-600/15 px-3.5 py-2 text-xs font-bold text-rose-200 transition hover:bg-rose-600 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs Bar */}
        <div className="border-t border-white/10 bg-navy-900/95">
          <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 py-2">
            {tabs.map((tab) => {
              const active = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                    active
                      ? 'bg-gradient-to-l from-gold-400 to-gold-500 text-navy-950 shadow-md'
                      : 'text-slate-200 hover:bg-navy-800 hover:text-white'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && tab.badge !== 0 && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold num-en ${
                        active ? 'bg-navy-950 text-gold-400' : 'bg-gold-500 text-navy-950'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
};
