import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CheckCircle2, Crosshair, ExternalLink, Layers, MapPin, Search, X } from 'lucide-react';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

const DEFAULT_IRAQ_CENTER: LatLngPoint = { lat: 33.3152, lng: 44.3661 }; // بغداد

const QUICK_CITIES: Array<{ name: string; lat: number; lng: number }> = [
  { name: 'بغداد', lat: 33.3152, lng: 44.3661 },
  { name: 'البصرة', lat: 30.5085, lng: 47.7804 },
  { name: 'النجف', lat: 32.0001, lng: 44.336 },
  { name: 'كربلاء', lat: 32.616, lng: 44.0249 },
  { name: 'أربيل', lat: 36.1911, lng: 44.0092 },
  { name: 'الموصل', lat: 36.3489, lng: 43.1577 },
  { name: 'الحلة', lat: 32.4637, lng: 44.4196 },
];

export function parseCoordinatesFromLocationUrl(rawInput: string | null | undefined): LatLngPoint | null {
  const raw = (rawInput || '').trim();
  if (!raw) return null;

  const patterns = [
    /[?&](?:q|query|ll)=(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/i,
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/i,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/i,
    /^\s*(-?\d{1,2}\.\d+)\s*[,\s]\s*(-?\d{1,3}\.\d+)\s*$/,
  ];

  for (const re of patterns) {
    const m = re.exec(raw);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }
  return null;
}

export function formatGoogleMapsUrl(lat: number, lng: number): string {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

const GOLD_NAVY_PIN_ICON = L.divIcon({
  className: 'custom-shop-map-pin',
  html: `<div style="display:flex;align-items:center;justify-content:center;width:36px;height:36px;transform:translate(-50%,-92%);filter:drop-shadow(0 3px 6px rgba(10,25,41,0.45));">
    <svg viewBox="0 0 36 44" width="34" height="42" xmlns="http://www.w3.org/2000/svg">
      <path d="M18 2C9.716 2 3 8.716 3 17c0 10.5 15 24 15 24s15-13.5 15-24c0-8.284-6.716-15-15-15z" fill="#0a1929" stroke="#fbbf24" stroke-width="2.5"/>
      <circle cx="18" cy="17" r="6" fill="#f59e0b"/>
    </svg>
  </div>`,
  iconSize: [0, 0],
  iconAnchor: [0, 0],
});

interface InteractiveShopMapProps {
  center: LatLngPoint;
  zoom?: number;
  interactive?: boolean;
  heightClass?: string;
  layerMode?: 'street' | 'satellite';
  onSelectPoint?: (pt: LatLngPoint) => void;
}

export const InteractiveShopMap: React.FC<InteractiveShopMapProps> = ({
  center,
  zoom = 14,
  interactive = true,
  heightClass = 'h-80',
  layerMode = 'street',
  onSelectPoint,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const onSelectRef = useRef(onSelectPoint);
  onSelectRef.current = onSelectPoint;

  useEffect(() => {
    if (!containerRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom,
      zoomControl: true,
    });

    const marker = L.marker([center.lat, center.lng], {
      icon: GOLD_NAVY_PIN_ICON,
      draggable: interactive,
    }).addTo(map);

    if (interactive) {
      map.on('click', (ev: L.LeafletMouseEvent) => {
        const next = { lat: ev.latlng.lat, lng: ev.latlng.lng };
        marker.setLatLng([next.lat, next.lng]);
        onSelectRef.current?.(next);
      });

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onSelectRef.current?.({ lat: pos.lat, lng: pos.lng });
      });
    }

    mapRef.current = map;
    markerRef.current = marker;

    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      tileLayerRef.current = null;
    };
  }, [interactive]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const url =
      layerMode === 'satellite'
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
        : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';

    const attribution =
      layerMode === 'satellite'
        ? '&copy; Esri World Imagery'
        : '&copy; Esri World Street Map';

    tileLayerRef.current = L.tileLayer(url, { maxZoom: 19, attribution }).addTo(map);
  }, [layerMode]);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    marker.setLatLng([center.lat, center.lng]);
    map.setView([center.lat, center.lng], Math.max(map.getZoom(), zoom), { animate: true });
  }, [center.lat, center.lng, zoom]);

  return (
    <div
      ref={containerRef}
      dir="ltr"
      className={`w-full ${heightClass} rounded-xl border border-slate-300 overflow-hidden bg-slate-200 z-0`}
    />
  );
};

interface MapLocationPickerModalProps {
  open: boolean;
  initialLocation: string;
  shopName?: string;
  onClose: () => void;
  onSelectLocation: (googleMapsUrl: string) => void;
}

interface SearchPlaceResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

export const MapLocationPickerModal: React.FC<MapLocationPickerModalProps> = ({
  open,
  initialLocation,
  shopName,
  onClose,
  onSelectLocation,
}) => {
  const parsedInitial = parseCoordinatesFromLocationUrl(initialLocation);
  const [point, setPoint] = useState<LatLngPoint>(parsedInitial || DEFAULT_IRAQ_CENTER);
  const [zoom, setZoom] = useState<number>(parsedInitial ? 16 : 12);
  const [layerMode, setLayerMode] = useState<'street' | 'satellite'>('street');
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchPlaceResult[]>([]);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);

  useEffect(() => {
    if (!open) return;
    const parsed = parseCoordinatesFromLocationUrl(initialLocation);
    setPoint(parsed || DEFAULT_IRAQ_CENTER);
    setZoom(parsed ? 16 : 12);
    setSearchResults([]);
    setGpsError(null);
  }, [open, initialLocation]);

  if (!open) return null;

  async function handleSearchPlace(e: React.FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setGpsError(null);
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=ar&q=${encodeURIComponent(q)}`,
      );
      if (!resp.ok) throw new Error('تعذر البحث في الخرائط');
      const items = (await resp.json()) as SearchPlaceResult[];
      setSearchResults(items);
      if (items.length > 0) {
        const firstLat = Number(items[0].lat);
        const firstLng = Number(items[0].lon);
        if (Number.isFinite(firstLat) && Number.isFinite(firstLng)) {
          setPoint({ lat: firstLat, lng: firstLng });
          setZoom(15);
        }
      } else {
        setGpsError('لم يتم العثور على نتائج مطابقة، جرّب البحث باسم المدينة أو انقر على الخريطة مباشرة.');
      }
    } catch {
      setGpsError('تعذر الاتصال بخدمة البحث، يمكنك تحديد الموقع مباشرة بالنقر أو سحب الدبوس على الخريطة.');
    } finally {
      setSearching(false);
    }
  }

  function handleUseCurrentGps() {
    if (!navigator.geolocation) {
      setGpsError('المتصفح لا يدعم تحديد الموقع التلقائي GPS.');
      return;
    }
    setLocatingGps(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setZoom(17);
        setLocatingGps(false);
      },
      () => {
        setGpsError('تعذر الوصول لموقعك الحالي (يرجى السماح بصلاحية الموقع أو النقر يدوياً على الخريطة).');
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  const mapsUrl = formatGoogleMapsUrl(point.lat, point.lng);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-4 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="map-picker-modal-title"
    >
      <div className="my-4 w-full max-w-3xl overflow-hidden rounded-2xl border border-gold-400/60 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between bg-navy-950 px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <MapPin className="h-5 w-5 text-gold-400" />
            <div>
              <h3 id="map-picker-modal-title" className="text-sm sm:text-base font-black">
                تحديد ومعاينة موقع المحل على الخرائط
                {shopName ? ` — ${shopName}` : ''}
              </h3>
              <p className="text-[11px] text-slate-300">
                انقر في أي مكان على الخريطة أو اسحب الدبوس الذهبي لتحديد الموقع بدقة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-navy-800 hover:text-white"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3">
          {/* Search + Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleSearchPlace} className="flex flex-1 min-w-[220px] gap-1.5">
              <div className="relative flex-1">
                <Search className="absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث باسم المنطقة، الشارع، أو المدينة..."
                  className="w-full rounded-xl border border-slate-300 py-2 pr-9 pl-3 text-xs font-bold focus:border-gold-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="rounded-xl bg-navy-950 px-3.5 py-2 text-xs font-black text-gold-400 hover:bg-navy-900 disabled:opacity-60"
              >
                {searching ? 'بحث...' : 'بحث'}
              </button>
            </form>

            <button
              type="button"
              onClick={handleUseCurrentGps}
              disabled={locatingGps}
              className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-black text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
            >
              <Crosshair className="h-3.5 w-3.5" />
              {locatingGps ? 'تحديد...' : 'موقعي GPS'}
            </button>

            <button
              type="button"
              onClick={() => setLayerMode((m) => (m === 'street' ? 'satellite' : 'street'))}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-navy-950 hover:bg-slate-100"
            >
              <Layers className="h-3.5 w-3.5 text-gold-600" />
              {layerMode === 'street' ? 'عرض قمر صناعي' : 'عرض الشوارع'}
            </button>
          </div>

          {/* Quick City Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500">انتقال سريع:</span>
            {QUICK_CITIES.map((city) => (
              <button
                key={city.name}
                type="button"
                onClick={() => {
                  setPoint({ lat: city.lat, lng: city.lng });
                  setZoom(13);
                }}
                className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-navy-950 hover:bg-gold-100"
              >
                {city.name}
              </button>
            ))}
          </div>

          {/* Search Suggestions */}
          {searchResults.length > 0 && (
            <div className="max-h-28 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 divide-y divide-slate-200 text-xs">
              {searchResults.map((r) => (
                <button
                  key={r.place_id}
                  type="button"
                  onClick={() => {
                    setPoint({ lat: Number(r.lat), lng: Number(r.lon) });
                    setZoom(16);
                    setSearchResults([]);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-right font-bold text-navy-950 hover:bg-amber-50"
                >
                  <MapPin className="h-3.5 w-3.5 text-gold-600 shrink-0" />
                  <span className="truncate">{r.display_name}</span>
                </button>
              ))}
            </div>
          )}

          {gpsError && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
              {gpsError}
            </div>
          )}

          {/* Interactive Map Canvas */}
          <InteractiveShopMap
            center={point}
            zoom={zoom}
            interactive
            heightClass="h-72 sm:h-80"
            layerMode={layerMode}
            onSelectPoint={(next) => setPoint(next)}
          />

          {/* Coordinates + Generated Link Preview */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="font-bold text-navy-950 num-en">
                الإحداثيات المختارة: {point.lat.toFixed(6)}, {point.lng.toFixed(6)}
              </div>
              <div dir="ltr" className="truncate text-[11px] text-slate-600 num-en">
                {mapsUrl}
              </div>
            </div>
            <a
              href={mapsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] font-bold text-sky-800 hover:bg-sky-100 shrink-0"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              فتح في Google Maps
            </a>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectLocation(mapsUrl);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-gold-400 to-gold-500 px-5 py-2.5 text-xs font-black text-navy-950 shadow-sm hover:brightness-105"
            >
              <CheckCircle2 className="h-4 w-4" />
              اعتماد هذا الموقع
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
