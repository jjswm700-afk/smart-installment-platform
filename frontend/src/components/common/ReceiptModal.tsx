import React, { useEffect, useState } from 'react';
import { X, Receipt, ExternalLink, AlertCircle } from 'lucide-react';
import { getStoredToken } from '../../lib/api';

interface ReceiptModalProps {
  imageUrl: string | null;
  title?: string;
  subtitle?: string;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  imageUrl,
  title = 'معاينة وصل التقسيط المرفق',
  subtitle,
  onClose,
}) => {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!imageUrl) {
      setResolvedSrc(null);
      return;
    }

    let revokedUrl: string | null = null;
    let active = true;

    async function loadProtectedReceipt() {
      setLoading(true);
      setError(null);
      try {
        const token = getStoredToken();
        const headers = new Headers();
        if (token) headers.set('Authorization', `Bearer ${token}`);
        const res = await fetch(imageUrl!, { headers, credentials: 'include' });
        if (!res.ok) {
          throw new Error('تعذر تحميل صورة الوصل أو لا تملك صلاحية عرضه');
        }
        const blob = await res.blob();
        revokedUrl = URL.createObjectURL(blob);
        if (active) setResolvedSrc(revokedUrl);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'تعذر تحميل الوصل');
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadProtectedReceipt();
    return () => {
      active = false;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [imageUrl]);

  if (!imageUrl) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-navy-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-navy-950 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Receipt className="h-5 w-5 text-gold-400" />
            <div>
              <h3 className="text-base font-bold">{title}</h3>
              {subtitle && <p className="text-xs text-slate-300">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 transition hover:bg-navy-800 hover:text-white"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex min-h-[300px] items-center justify-center bg-slate-100 p-6">
          {loading && <p className="text-sm font-semibold text-slate-600">جاري تحميل صورة الوصل...</p>}
          {error && (
            <div className="flex flex-col items-center gap-2 text-center text-rose-600">
              <AlertCircle className="h-8 w-8" />
              <p className="text-sm font-bold">{error}</p>
            </div>
          )}
          {!loading && !error && resolvedSrc && (
            <img
              src={resolvedSrc}
              alt={title}
              className="max-h-[65vh] w-auto rounded-xl border border-slate-200 object-contain shadow-md bg-white"
            />
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3">
          {resolvedSrc ? (
            <a
              href={resolvedSrc}
              download={`receipt-${Date.now()}.jpg`}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-navy-900 hover:text-gold-600"
            >
              <ExternalLink className="h-4 w-4" />
              تنزيل صورة الوصل
            </a>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-navy-950 px-5 py-2 text-sm font-bold text-white hover:bg-navy-900"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
