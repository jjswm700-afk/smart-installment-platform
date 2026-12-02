import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, RefreshCw, X, Check } from 'lucide-react';
import { compressImageFile } from '../../lib/format';

interface ImagePickerControlProps {
  label: string;
  required?: boolean;
  previewUrl: string | null;
  onSelectFile: (file: File, previewObjectUrl: string) => void;
  onClear?: () => void;
  helperText?: string;
}

export const ImagePickerControl: React.FC<ImagePickerControlProps> = ({
  label,
  required = false,
  previewUrl,
  onSelectFile,
  onClear,
  helperText,
}) => {
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const mobileCameraInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [webcamOpen, setWebcamOpen] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [stream]);

  async function handlePickedFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const compressed = await compressImageFile(file);
      const url = URL.createObjectURL(compressed);
      onSelectFile(compressed, url);
    } finally {
      setBusy(false);
    }
  }

  async function openCamera() {
    setCamError(null);
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        setStream(mediaStream);
        setWebcamOpen(true);
        setTimeout(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = mediaStream;
          }
        }, 50);
        return;
      } catch {
        // Fallback to native mobile camera input
        setCamError('تعذر تشغيل الكاميرا المباشرة، تم التحويل لالتقاط الجهاز.');
      }
    }
    mobileCameraInputRef.current?.click();
  }

  function closeCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
    setWebcamOpen(false);
  }

  async function captureFrame() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      async (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
        await handlePickedFile(file);
        closeCamera();
      },
      'image/jpeg',
      0.86,
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-sm font-bold text-navy-950">
          {label} {required && <span className="text-rose-600">* (إجباري)</span>}
        </label>
        {previewUrl && onClear && (
          <button
            type="button"
            onClick={onClear}
            className="text-xs font-bold text-rose-600 hover:underline"
          >
            إزالة الصورة
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => galleryInputRef.current?.click()}
          disabled={busy}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-navy-900/20 bg-white px-3 py-2.5 text-xs font-bold text-navy-950 shadow-sm transition hover:border-gold-500 hover:bg-amber-50/40"
        >
          <ImagePlus className="h-4 w-4 text-gold-600" />
          <span>{busy ? 'جاري ضغط الصورة...' : 'اختيار من الاستوديو / الحاسوب'}</span>
        </button>

        <button
          type="button"
          onClick={openCamera}
          disabled={busy}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy-950 px-4 py-2.5 text-xs font-bold text-gold-400 shadow-sm transition hover:bg-navy-900"
        >
          <Camera className="h-4 w-4" />
          <span>التقاط بالكاميرا</span>
        </button>
      </div>

      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handlePickedFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={mobileCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handlePickedFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {helperText && <p className="text-xs text-slate-500">{helperText}</p>}
      {camError && <p className="text-xs font-semibold text-amber-700">{camError}</p>}

      {previewUrl && (
        <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
          <img src={previewUrl} alt="معاينة الصورة" className="mx-auto max-h-48 rounded-lg object-contain" />
        </div>
      )}

      {webcamOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/85 p-4">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-navy-950 px-4 py-3 text-white">
              <span className="flex items-center gap-2 text-sm font-bold">
                <Camera className="h-4 w-4 text-gold-400" />
                التقاط صورة مباشرة
              </span>
              <button type="button" onClick={closeCamera} className="rounded-lg p-1 hover:bg-navy-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="bg-black p-2">
              <video ref={videoRef} autoPlay playsInline className="w-full rounded-lg max-h-[60vh] object-contain" />
            </div>
            <div className="flex justify-end gap-2 bg-slate-50 px-4 py-3">
              <button
                type="button"
                onClick={closeCamera}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => void captureFrame()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gold-500 px-5 py-2 text-xs font-extrabold text-navy-950 hover:bg-gold-400"
              >
                <Check className="h-4 w-4" />
                التقاط واعتماد الصورة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
