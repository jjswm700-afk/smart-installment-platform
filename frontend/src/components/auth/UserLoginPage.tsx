import React, { useEffect, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { apiRequest, setStoredToken } from '../../lib/api';
import type { Principal, SystemSettings } from '../../types';

interface UserLoginPageProps {
  onLoginSuccess: (principal: Principal) => void;
}

/**
 * Customer-only login screen without any demo shortcuts or staff portals.
 */
export const UserLoginPage: React.FC<UserLoginPageProps> = ({ onLoginSuccess }) => {
  const [cardNumber, setCardNumber] = useState('');
  const [config, setConfig] = useState<SystemSettings>({
    cardLength: 12,
    defaultProfitPercent: 10,
    supervisorWhatsapp: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <div className="min-h-screen bg-gradient-to-br from-navy-950 via-navy-900 to-slate-900 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center text-white space-y-2.5">
          <img
            src={`${import.meta.env.BASE_URL}logo.png`}
            alt="المنصة الإلكترونية"
            className="mx-auto h-20 w-20 rounded-full bg-white p-0.5 object-contain shadow-xl shadow-gold-500/20 border-2 border-gold-400/50"
          />
          <h1 className="text-3xl font-black tracking-tight">المنصة الإلكترونية</h1>
          <p className="text-sm text-slate-300">منصة الشراء والتقسيط الإلكتروني المتكامل</p>
        </div>

        <div className="overflow-hidden rounded-2xl border border-gold-500/20 bg-white shadow-2xl">
          <div className="border-b border-gold-400/40 bg-navy-950 px-6 py-3.5 text-center">
            <span className="inline-flex items-center gap-2 text-sm font-extrabold text-gold-400">
              <CreditCard className="h-4 w-4" />
              دخول المستفيدين وحاملي البطاقات المعتمدة
            </span>
          </div>

          <div className="p-6 space-y-4">
            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
                {error}
              </div>
            )}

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
                  أدخل رقم البطاقة المسجلة لديك في النظام للوصول إلى الكتالوج ومحفظة الأقساط.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 py-3 text-sm font-black text-navy-950 shadow-md transition hover:brightness-105 disabled:opacity-60"
              >
                {loading ? 'جاري التحقق من البطاقة...' : 'تسجيل الدخول'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
