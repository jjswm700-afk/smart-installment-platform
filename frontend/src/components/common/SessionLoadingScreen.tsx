import React from 'react';

interface SessionLoadingScreenProps {
  title: string;
}

export const SessionLoadingScreen: React.FC<SessionLoadingScreenProps> = ({ title }) => {
  return (
    <div className="min-h-screen bg-navy-950 flex items-center justify-center text-white font-cairo">
      <div className="text-center space-y-3">
        <img
          src={`${import.meta.env.BASE_URL}logo.png`}
          alt={title}
          className="mx-auto h-20 w-20 rounded-full bg-white p-0.5 object-contain shadow-xl border-2 border-gold-400/50"
        />
        <div className="mx-auto h-7 w-7 animate-spin rounded-full border-4 border-gold-400 border-t-transparent" />
        <p className="text-sm font-bold text-gold-400">جاري تهيئة {title}...</p>
      </div>
    </div>
  );
};
