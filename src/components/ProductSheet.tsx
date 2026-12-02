import React, { useEffect, useState } from 'react';
import { ExternalLink, MessageCircle, Plus, Check, X, ChevronLeft, ChevronRight } from 'lucide-react';
import type { CatalogPart } from '../types/store.ts';
import { OptimizedImage } from './OptimizedImage.tsx';
import { openExternalSafe, triggerHaptic } from '../utils/telegram.ts';

interface ProductSheetProps {
  part: CatalogPart | null;
  managerTg: string;
  inCartQty: number;
  onClose: () => void;
  onAddToCart: (part: CatalogPart) => void;
}

export const ProductSheet: React.FC<ProductSheetProps> = ({
  part,
  managerTg,
  inCartQty,
  onClose,
  onAddToCart,
}) => {
  const [photoIndex, setPhotoIndex] = useState(0);

  useEffect(() => {
    setPhotoIndex(0);
  }, [part?.id]);

  useEffect(() => {
    if (!part) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [part, onClose]);

  if (!part) return null;

  const photos = part.photos;
  const activePhoto = photos[photoIndex] || null;
  const managerHandle = managerTg.replace(/^@/, '') || 'jaguar_razbor';
  const directQuestionUrl = `https://t.me/${managerHandle}?text=${encodeURIComponent(
    `Здравствуйте! Интересует: ${part.title}${part.sku ? ` (арт. ${part.sku})` : ''} — ${part.postUrl}`
  )}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/55 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={part.title}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full md:max-w-2xl max-h-[92vh] flex flex-col bg-[#F6F6F4] dark:bg-[#111815] text-[#111614] dark:text-[#F2F4F2] rounded-t-3xl md:rounded-2xl border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden"
      >
        {/* Mobile grab handle */}
        <div className="md:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-black/15 dark:bg-white/20" />
        </div>

        {/* Sheet Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-black/[0.07] dark:border-white/[0.08] shrink-0">
          <div className="min-w-0">
            <p className="text-xs text-[#525C57] dark:text-[#9AA6A0] truncate">
              {part.model} · {part.category}
              {part.sku ? ` · арт. ${part.sku}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть карточку"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto flex-1">
          {/* Gallery */}
          <div className="relative aspect-[4/3] w-full bg-[#E8ECE9] dark:bg-[#17201C]">
            <OptimizedImage
              src={activePhoto}
              alt={part.title}
              category={part.category}
              priority
            />
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setPhotoIndex((prev) => (prev - 1 + photos.length) % photos.length);
                  }}
                  aria-label="Предыдущее фото"
                  className="absolute left-3 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-black/55 text-white flex items-center justify-center backdrop-blur-xs active:scale-95 transition-transform"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setPhotoIndex((prev) => (prev + 1) % photos.length);
                  }}
                  aria-label="Следующее фото"
                  className="absolute right-3 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-black/55 text-white flex items-center justify-center backdrop-blur-xs active:scale-95 transition-transform"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
                <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-md bg-black/65 text-white text-xs font-mono-num">
                  {photoIndex + 1} / {photos.length}
                </div>
              </>
            )}
          </div>

          {photos.length > 1 && (
            <div className="flex gap-2 px-4 pt-3 overflow-x-auto no-scrollbar">
              {photos.map((url, idx) => (
                <button
                  key={`${url}-${idx}`}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setPhotoIndex(idx);
                  }}
                  className={`relative w-16 h-12 rounded-lg overflow-hidden shrink-0 border-2 transition-opacity ${
                    idx === photoIndex
                      ? 'border-[#0B4F3A] dark:border-[#C8A96A] opacity-100'
                      : 'border-transparent opacity-65 hover:opacity-100'
                  }`}
                >
                  <OptimizedImage src={url} alt={`${part.title} ${idx + 1}`} category={part.category} />
                </button>
              ))}
            </div>
          )}

          {/* Details */}
          <div className="p-4 sm:p-6 space-y-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-semibold tracking-tight leading-snug">
                {part.title}
              </h2>
              <div className="mt-2 flex items-baseline justify-between gap-4">
                <span className="text-2xl font-bold font-mono-num text-[#0B4F3A] dark:text-[#C8A96A]">
                  {part.priceLabel}
                </span>
                <span className="text-xs font-medium text-[#0B4F3A] dark:text-[#5CD3A8]">
                  В наличии · Склад
                </span>
              </div>
            </div>

            {/* Technical summary grid */}
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-white dark:bg-[#17201C] border border-black/[0.06] dark:border-white/[0.07] text-xs">
              <div>
                <div className="text-[#525C57] dark:text-[#9AA6A0]">Модель</div>
                <div className="font-semibold mt-0.5">{part.model}</div>
              </div>
              <div>
                <div className="text-[#525C57] dark:text-[#9AA6A0]">Артикул</div>
                <div className="font-mono-num font-semibold mt-0.5">
                  {part.sku ? `арт. ${part.sku}` : 'По посту'}
                </div>
              </div>
              <div>
                <div className="text-[#525C57] dark:text-[#9AA6A0]">Пробег / Донор</div>
                <div className="font-semibold mt-0.5 font-mono-num">
                  {part.mileage || part.origin || 'Англия (OEM)'}
                </div>
              </div>
              <div>
                <div className="text-[#525C57] dark:text-[#9AA6A0]">Гарантия</div>
                <div className="font-semibold mt-0.5">{part.warranty || '14 дней'}</div>
              </div>
            </div>

            {part.donorSummary && (
              <div className="text-xs text-[#525C57] dark:text-[#9AA6A0]">
                Донор: <span className="text-[#111614] dark:text-[#F2F4F2] font-medium">{part.donorSummary}</span>
              </div>
            )}

            {/* Full Telegram Post Text */}
            <div className="pt-2 border-t border-black/[0.07] dark:border-white/[0.08]">
              <h3 className="text-xs font-semibold text-[#525C57] dark:text-[#9AA6A0] mb-1.5">
                Описание из канала @razbor_jaguar
              </h3>
              <p className="text-sm leading-relaxed whitespace-pre-line text-[#27302B] dark:text-[#CFD7D2]">
                {part.description}
              </p>
            </div>

            {/* External links */}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => openExternalSafe(part.postUrl)}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#17201C] border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Пост в Telegram
              </button>
              {part.spartsUrl && (
                <button
                  type="button"
                  onClick={() => openExternalSafe(part.spartsUrl!)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#17201C] border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Открыть на sparts.shop
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Sticky Bottom Action Bar */}
        <div className="p-4 pb-safe bg-white dark:bg-[#17201C] border-t border-black/[0.08] dark:border-white/[0.08] flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => openExternalSafe(directQuestionUrl)}
            className="min-h-[48px] px-4 rounded-xl border border-black/15 dark:border-white/15 font-medium text-sm flex items-center justify-center gap-2 hover:bg-black/5 dark:hover:bg-white/5 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-4 h-4" />
            Менеджер
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              onAddToCart(part);
            }}
            className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B4F3A] dark:bg-[#C8A96A] text-white dark:text-[#090D0B] font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 active:scale-[0.98] transition-all whitespace-nowrap"
          >
            {inCartQty > 0 ? (
              <>
                <Check className="w-4 h-4" />
                В корзине ({inCartQty}) · Добавить ещё
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                Добавить в корзину
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
