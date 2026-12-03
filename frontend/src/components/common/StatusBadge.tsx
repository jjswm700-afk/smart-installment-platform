import React from 'react';

interface StatusBadgeProps {
  status: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status }) => {
  if (
    status === 'تم التجهيز' ||
    status === 'تم التوفير وإضافة المادة للمتجر' ||
    status === 'فعالة' ||
    status === 'تم الاعتماد' ||
    status === 'تم التجهيز والاستلام'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 border border-emerald-200">
        <span className="h-2 w-2 rounded-full bg-emerald-600" />
        {status}
      </span>
    );
  }

  if (status === 'قيد الإجراء') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-bold text-sky-800 border border-sky-200">
        <span className="h-2 w-2 rounded-full bg-sky-600 animate-pulse" />
        {status}
      </span>
    );
  }

  if (status === 'موقوفة' || status === 'معطل' || status === 'لم يتم التجهيز') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700 border border-rose-200">
        <span className="h-2 w-2 rounded-full bg-rose-600" />
        {status}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 border border-amber-200">
      <span className="h-2 w-2 rounded-full bg-gold-500" />
      {status}
    </span>
  );
};
