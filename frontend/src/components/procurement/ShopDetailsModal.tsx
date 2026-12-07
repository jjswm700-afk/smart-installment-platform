import React from 'react';
import { ExternalLink, MapPin, Phone, Store, X } from 'lucide-react';
import type { Shop } from '../../types';
import { InteractiveShopMap, parseCoordinatesFromLocationUrl } from './MapLocationPickerModal';

export function buildShopMapHref(location: string | null | undefined): string | null {
  const raw = (location || '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://maps.google.com/?q=${encodeURIComponent(raw)}`;
}

interface ShopDetailsModalProps {
  shop: Shop | null;
  onClose: () => void;
}

export const ShopDetailsModal: React.FC<ShopDetailsModalProps> = ({ shop, onClose }) => {
  if (!shop) return null;
  const mapHref = buildShopMapHref(shop.location_url);
  const coords = parseCoordinatesFromLocationUrl(shop.location_url);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shop-details-modal-title"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-gold-400/60 bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-navy-950 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Store className="h-5 w-5 text-gold-400" />
            <div>
              <h3 id="shop-details-modal-title" className="text-base font-black">
                تفاصيل المحل المورّد
              </h3>
              <p className="text-[11px] text-gold-400 num-en">{shop.id}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-300 hover:bg-navy-800 hover:text-white"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-bold text-slate-500">اسم المحل</div>
            <div className="mt-1 text-sm font-black text-navy-950">{shop.shop_name}</div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                <Phone className="h-3.5 w-3.5 text-emerald-600" />
                رقم الهاتف 1
              </div>
              <a
                href={`tel:${shop.phone1}`}
                dir="ltr"
                className="mt-1 inline-block text-sm font-black text-navy-950 num-en hover:text-gold-600"
              >
                {shop.phone1}
              </a>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                <Phone className="h-3.5 w-3.5 text-slate-500" />
                رقم الهاتف 2
              </div>
              {shop.phone2 ? (
                <a
                  href={`tel:${shop.phone2}`}
                  dir="ltr"
                  className="mt-1 inline-block text-sm font-black text-navy-950 num-en hover:text-gold-600"
                >
                  {shop.phone2}
                </a>
              ) : (
                <span className="mt-1 inline-block text-slate-400">— غير مسجل —</span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-rose-600" />
              العنوان
            </div>
            <div className="mt-1 text-xs font-bold leading-relaxed text-navy-950">{shop.address}</div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold text-slate-500">الموقع الجغرافي</div>
                <div dir="ltr" className="mt-1 truncate text-xs font-semibold text-slate-700 num-en">
                  {shop.location_url || '— غير مسجل —'}
                </div>
              </div>
              {mapHref && (
                <a
                  href={mapHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-navy-950 px-3.5 py-2 text-xs font-black text-gold-400 hover:bg-navy-900 shrink-0"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  فتح الموقع على الخريطة
                </a>
              )}
            </div>
            {coords && (
              <InteractiveShopMap
                center={coords}
                zoom={15}
                interactive={false}
                heightClass="h-44"
              />
            )}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-navy-950 px-5 py-2 text-xs font-black text-gold-400 hover:bg-navy-900"
            >
              إغلاق
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
