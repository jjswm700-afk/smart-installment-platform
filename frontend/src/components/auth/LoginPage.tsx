import React, { useEffect, useState } from 'react';
import { CreditCard, Shield, Lock, UserCheck, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { apiRequest, setStoredToken } from '../../lib/api';
import type { Principal, SystemSettings } from '../../types';

interface LoginPageProps {
  onLoginSuccess: (principal: Principal) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [mode, setMode] = useState<'CUSTOMER' | 'STAFF'>('CUSTOMER');
  const [cardNumber, setCardNumber] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [config, setConfig] = useState<SystemSettings>({
    cardLength: 12,
    defaultProfitPercent: 10,
    supervisorWhatsapp: '+9647701234567',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDemo, setShowDemo] = useState(false);

  useEffect(() => {
    apiRequest<SystemSettings>('/api/auth/public-config')
      .then(setConfig)
      .catch(() => {});
  }, []);

  async function handleCustomerSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleaned = cardNumber.replace(/\s+/g, '');
    if (cleaned.length !== config.cardLength) {
      setError(`رقم البطاقة يجب أن يتكون من ${config.cardLength} رقماً بالضبط`);
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; principal: Principal }>('/api/auth/customer-login', {
        method: 'POST',
        body: JSON.stringify({ cardNumber: cleaned }),
      });
      setStoredToken(data.token);
      onLoginSuccess(data.principal);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تسجيل الدخول');
    } finally {
      setLoading(false);
    }
  }

  async function handleStaffSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; principal: Principal }>('/api/auth/staff-login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      setStoredToken(data.token);
      onLoginSuccess(data.principal);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تسجيل الدخول');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-navy-950 via-navy-900 to-slate-900 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        {/* Brand Header */}
        <div className="text-center text-white space-y-2">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-gold-400 to-gold-500 text-navy-950 shadow-xl shadow-gold-500/20">
            <Shield className="h-9 w-9" />
          </div>
          <h1 className="text-3xl font-black tracking-tight">منصة التقسيط الذكية</h1>
          <p className="text-sm text-slate-300">نظام الشراء والتقسيط الإلكتروني المتكامل — السوق العراقي</p>
        </div>

        {/* Main Card */}
        <div className="overflow-hidden rounded-2xl border border-gold-500/20 bg-white shadow-2xl">
          <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={() => {
                setMode('CUSTOMER');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 py-3.5 text-sm font-extrabold transition ${
                mode === 'CUSTOMER'
                  ? 'bg-navy-950 text-gold-400 border-b-2 border-gold-400'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <CreditCard className="h-4 w-4" />
              دخول حاملي البطاقات
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('STAFF');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 py-3.5 text-sm font-extrabold transition ${
                mode === 'STAFF'
                  ? 'bg-navy-950 text-gold-400 border-b-2 border-gold-400'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <UserCheck className="h-4 w-4" />
              بوابة الإدارة والموظفين
            </button>
          </div>

          <div className="p-6 space-y-4">
            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
                {error}
              </div>
            )}

            {mode === 'CUSTOMER' ? (
              <form onSubmit={handleCustomerSubmit} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold text-navy-950 mb-1.5">
                    رقم البطاقة المعتمدة (<span className="num-en">{config.cardLength}</span> رقماً)
                  </label>
                  <div className="relative">
                    <CreditCard className="absolute right-3 top-3 h-5 w-5 text-slate-400" />
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      maxLength={config.cardLength}
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value.replace(/[^\d]/g, ''))}
                      placeholder={'0'.repeat(config.cardLength)}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-10 pl-4 text-center text-lg font-bold tracking-widest text-navy-950 num-en focus:border-gold-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gold-400/30"
                      required
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">
                    أدخل رقم البطاقة الصادر لك من مشرف النظام للدخول إلى المتجر ومحفظة الأقساط.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 py-3 text-sm font-black text-navy-950 shadow-md transition hover:brightness-105 disabled:opacity-60"
                >
                  {loading ? 'جاري التحقق من البطاقة...' : 'تسجيل الدخول بالبطاقة'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleStaffSubmit} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold text-navy-950 mb-1.5">اسم المستخدم الإداري</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="supplier / accountant / procurement / admin"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-navy-950 focus:border-gold-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gold-400/30"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-navy-950 mb-1.5">كلمة المرور</label>
                  <div className="relative">
                    <Lock className="absolute right-3 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="password"
                      dir="ltr"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-10 pl-4 text-sm font-semibold text-navy-950 focus:border-gold-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gold-400/30"
                      required
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-navy-950 py-3 text-sm font-black text-gold-400 shadow-md transition hover:bg-navy-900 disabled:opacity-60"
                >
                  {loading ? 'جاري التحقق...' : 'دخول إلى لوحة الإدارة'}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Collapsible Demo Helper */}
        <div className="rounded-2xl border border-white/15 bg-navy-900/70 text-white backdrop-blur">
          <button
            type="button"
            onClick={() => setShowDemo(!showDemo)}
            className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-gold-400"
          >
            <span className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" />
              بيانات التجربة السريعة للأدوار الخمسة
            </span>
            {showDemo ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showDemo && (
            <div className="border-t border-white/10 p-3 grid grid-cols-1 gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode('CUSTOMER');
                  setCardNumber('100000001001');
                }}
                className="flex items-center justify-between rounded-xl bg-navy-950/70 px-3 py-2 text-right hover:bg-navy-800"
              >
                <span>1. المشتري (حامل البطاقة USR-1001)</span>
                <span className="num-en font-bold text-gold-400">100000001001</span>
              </button>
              {[
                ['2. المجهز / الإداري', 'supplier', 'Supplier@2026'],
                ['3. المحاسب والمحفظة', 'accountant', 'Accountant@2026'],
                ['4. مسؤول المشتريات', 'procurement', 'Procurement@2026'],
                ['5. مشرف النظام العام', 'admin', 'Admin@2026'],
              ].map(([label, u, p]) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => {
                    setMode('STAFF');
                    setUsername(u);
                    setPassword(p);
                  }}
                  className="flex items-center justify-between rounded-xl bg-navy-950/70 px-3 py-2 text-right hover:bg-navy-800"
                >
                  <span>{label}</span>
                  <span className="num-en font-bold text-gold-400">{u}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
