import React, { useState } from 'react';
import { Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { apiRequest, setStoredToken } from '../../lib/api';
import type { Principal } from '../../types';

interface StaffLoginPageProps {
  onLoginSuccess: (principal: Principal) => void;
}

/**
 * Staff & Admin authentication screen with self-registration disabled.
 */
export const StaffLoginPage: React.FC<StaffLoginPageProps> = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        <div className="text-center text-white space-y-2.5">
          <img
            src={`${import.meta.env.BASE_URL}logo.png`}
            alt="المنصة الإلكترونية - إدارة"
            className="mx-auto h-20 w-20 rounded-full bg-white p-0.5 object-contain shadow-xl shadow-gold-500/20 border-2 border-gold-400/50"
          />
          <h1 className="text-3xl font-black tracking-tight">المنصة الإلكترونية - إدارة</h1>
          <p className="text-sm text-slate-300">بوابة الإدارة والموظفين المخوّلين فقط</p>
        </div>

        <div className="overflow-hidden rounded-2xl border border-gold-500/20 bg-white shadow-2xl">
          <div className="border-b border-gold-400/40 bg-navy-950 px-6 py-3.5 text-center">
            <span className="inline-flex items-center gap-2 text-sm font-extrabold text-gold-400">
              <UserCheck className="h-4 w-4" />
              تسجيل دخول الموظفين والإدارة
            </span>
          </div>

          <div className="p-6 space-y-4">
            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
                {error}
              </div>
            )}

            <form onSubmit={handleStaffSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-navy-950 mb-1.5">اسم المستخدم الإداري</label>
                <input
                  type="text"
                  dir="ltr"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="username"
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

            <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] font-semibold text-slate-600">
              <ShieldCheck className="h-4 w-4 shrink-0 text-navy-900 mt-0.5" />
              <span>لا يتوفر تسجيل جديد من داخل التطبيق؛ يتم إنشاء وتفعيل حسابات الموظفين حصراً من قِبل مدير النظام.</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
