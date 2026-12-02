import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';

export const FALLBACK_HERO = '/src/assets/images/jaguar_hero_showroom_1796227799298.jpg';
export const FALLBACK_ENGINE = '/src/assets/images/jaguar_parts_engine_1796227799591.jpg';
export const FALLBACK_INTERIOR = '/src/assets/images/jaguar_interior_leather_1796227800613.jpg';

export function pickDomainFallback(category?: string): string {
  if (category === 'Салон') return FALLBACK_INTERIOR;
  if (category === 'Двигатель и КПП' || category === 'Подвеска') return FALLBACK_ENGINE;
  return FALLBACK_HERO;
}

interface OptimizedImageProps {
  src?: string | null;
  alt: string;
  category?: string;
  className?: string;
  priority?: boolean;
  liteMode?: boolean;
}

export const OptimizedImage: React.FC<OptimizedImageProps> = ({
  src,
  alt,
  category,
  className = '',
  priority = false,
  liteMode = false,
}) => {
  const fallbackSrc = pickDomainFallback(category);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const effectiveSrc = !src || failed ? fallbackSrc : src;

  if (liteMode && src && !priority && !loaded && !failed) {
    return (
      <div
        className={`relative w-full h-full bg-[#E8ECE9] dark:bg-[#151E19] flex flex-col items-center justify-center p-3 text-center ${className}`}
      >
        <ShieldCheck className="w-5 h-5 text-[#0B4F3A] dark:text-[#C8A96A] mb-1.5 opacity-80" />
        <span className="text-[11px] font-medium text-[#525C57] dark:text-[#9AA6A0] line-clamp-2">
          {alt}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setLoaded(true);
          }}
          className="mt-2 px-2.5 py-1 text-[11px] font-medium rounded-md bg-white dark:bg-[#1E2A24] text-[#111614] dark:text-[#F2F4F2] border border-black/10 dark:border-white/10"
        >
          Загрузить фото
        </button>
      </div>
    );
  }

  return (
    <div className={`relative w-full h-full overflow-hidden bg-[#E8ECE9] dark:bg-[#151E19] ${className}`}>
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-black/[0.04] to-black/[0.09] dark:from-white/[0.03] dark:to-white/[0.07]"
        />
      )}
      <img
        src={effectiveSrc}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => {
          if (!failed && effectiveSrc !== fallbackSrc) {
            setFailed(true);
          } else {
            setLoaded(true);
          }
        }}
        className={`w-full h-full object-cover transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
};
