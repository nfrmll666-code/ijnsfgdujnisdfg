import React, { useState } from 'react';
import { CheckCircle2, Minus, Plus, Send, Trash2, X } from 'lucide-react';
import type { CartItem, OrderResponse } from '../types/store.ts';
import { OptimizedImage } from './OptimizedImage.tsx';
import { getTelegramWebApp, openExternalSafe, triggerHaptic } from '../utils/telegram.ts';

interface CartSheetProps {
  open: boolean;
  items: CartItem[];
  onClose: () => void;
  onUpdateQty: (partId: string, delta: number) => void;
  onRemove: (partId: string) => void;
  onClear: () => void;
}

export const CartSheet: React.FC<CartSheetProps> = ({
  open,
  items,
  onClose,
  onUpdateQty,
  onRemove,
  onClear,
}) => {
  const tgUser = getTelegramWebApp()?.initDataUnsafe?.user;
  const [customerName, setCustomerName] = useState(
    tgUser ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ') : ''
  );
  const [phone, setPhone] = useState('');
  const [telegramUsername, setTelegramUsername] = useState(
    tgUser?.username ? `@${tgUser.username}` : ''
  );
  const [deliveryMethod, setDeliveryMethod] = useState('СДЭК');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<OrderResponse | null>(null);

  if (!open) return null;

  const totalRub = items.reduce(
    (sum, item) => sum + (item.part.priceRub ? item.part.priceRub * item.quantity : 0),
    0
  );
  const hasCustomPrice = items.some((i) => i.part.priceRub === null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!customerName.trim() || (!phone.trim() && !telegramUsername.trim())) {
      setError('Укажите имя и телефон или Telegram для связи.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          phone,
          telegramUsername,
          deliveryMethod,
          comment,
          items: items.map((i) => ({
            title: i.part.title,
            sku: i.part.sku,
            quantity: i.quantity,
            priceRub: i.part.priceRub,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Не удалось оформить заявку');
      }
      triggerHaptic('success');
      setConfirmed(data as OrderResponse);
      onClear();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка оформления заявки');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center md:justify-end bg-black/55 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Корзина заказа"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full md:w-[440px] md:h-full max-h-[92vh] md:max-h-full flex flex-col bg-[#F6F6F4] dark:bg-[#111815] text-[#111614] dark:text-[#F2F4F2] rounded-t-3xl md:rounded-none border-t md:border-l border-black/10 dark:border-white/10 shadow-2xl overflow-hidden"
      >
        <div className="md:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-black/15 dark:bg-white/20" />
        </div>

        <div className="flex items-center justify-between px-4 py-3.5 border-b border-black/[0.08] dark:border-white/[0.08] shrink-0">
          <h2 className="text-lg font-semibold">Корзина и резерв</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть корзину"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {confirmed ? (
            <div className="p-5 rounded-2xl bg-white dark:bg-[#17201C] border border-black/[0.07] dark:border-white/[0.08] space-y-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-7 h-7 text-[#0B4F3A] dark:text-[#5CD3A8] shrink-0" />
                <div>
                  <h3 className="text-base font-semibold">
                    Заявка #{confirmed.orderId} создана
                  </h3>
                  <p className="text-xs text-[#525C57] dark:text-[#9AA6A0]">
                    Отправьте сформированный список менеджеру для мгновенного резерва
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => openExternalSafe(confirmed.telegramDeepLink)}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#0B4F3A] dark:bg-[#C8A96A] text-white dark:text-[#090D0B] font-semibold text-sm flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" />
                Отправить в Telegram @jaguar_razbor
              </button>

              <button
                type="button"
                onClick={() => {
                  setConfirmed(null);
                  onClose();
                }}
                className="w-full min-h-[44px] px-4 rounded-xl border border-black/15 dark:border-white/15 text-sm font-medium"
              >
                Вернуться в каталог
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-base font-medium">Корзина пока пуста</p>
              <p className="text-sm text-[#525C57] dark:text-[#9AA6A0]">
                Добавьте запчасти из каталога или постов канала, чтобы оформить резерв или узнать стоимость доставки.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2.5">
                {items.map(({ part, quantity }) => (
                  <div
                    key={part.id}
                    className="flex gap-3 p-3 rounded-xl bg-white dark:bg-[#17201C] border border-black/[0.06] dark:border-white/[0.07]"
                  >
                    <div className="w-16 h-16 rounded-lg overflow-hidden shrink-0">
                      <OptimizedImage
                        src={part.photos[0]}
                        alt={part.title}
                        category={part.category}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold line-clamp-2 leading-snug">
                        {part.title}
                      </p>
                      <p className="text-xs text-[#525C57] dark:text-[#9AA6A0] mt-0.5 font-mono-num">
                        {part.sku ? `арт. ${part.sku} · ` : ''}
                        {part.priceLabel}
                      </p>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="inline-flex items-center rounded-lg border border-black/10 dark:border-white/10">
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('selection');
                              onUpdateQty(part.id, -1);
                            }}
                            aria-label="Уменьшить количество"
                            className="w-8 h-8 flex items-center justify-center"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-2 text-xs font-mono-num font-semibold">
                            {quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('selection');
                              onUpdateQty(part.id, 1);
                            }}
                            aria-label="Увеличить количество"
                            className="w-8 h-8 flex items-center justify-center"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemove(part.id)}
                          aria-label="Удалить позицию"
                          className="p-2 text-[#525C57] dark:text-[#9AA6A0] hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <form id="order-form" onSubmit={handleSubmit} className="space-y-3 pt-2">
                <h3 className="text-sm font-semibold">Данные для резерва и отправки</h3>

                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Ваше имя"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#17201C] border border-black/12 dark:border-white/12 text-sm focus:outline-none focus:border-[#0B4F3A] dark:focus:border-[#C8A96A]"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+7 (___) ___-__-__"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#17201C] border border-black/12 dark:border-white/12 text-sm focus:outline-none focus:border-[#0B4F3A] dark:focus:border-[#C8A96A]"
                  />
                  <input
                    type="text"
                    value={telegramUsername}
                    onChange={(e) => setTelegramUsername(e.target.value)}
                    placeholder="@username в Telegram"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#17201C] border border-black/12 dark:border-white/12 text-sm focus:outline-none focus:border-[#0B4F3A] dark:focus:border-[#C8A96A]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.05]">
                  {['СДЭК', 'Деловые Линии', 'Самовывоз'].map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setDeliveryMethod(method)}
                      className={`min-h-[40px] px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate ${
                        deliveryMethod === method
                          ? 'bg-white dark:bg-[#1F2A24] text-[#111614] dark:text-[#F2F4F2] shadow-xs'
                          : 'text-[#525C57] dark:text-[#9AA6A0]'
                      }`}
                    >
                      {method}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={2}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="VIN-номер, город доставки или уточнение по детали..."
                  className="w-full p-3.5 rounded-xl bg-white dark:bg-[#17201C] border border-black/12 dark:border-white/12 text-sm focus:outline-none focus:border-[#0B4F3A] dark:focus:border-[#C8A96A]"
                />

                {error && (
                  <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>
                )}
              </form>
            </>
          )}
        </div>

        {items.length > 0 && !confirmed && (
          <div className="p-4 pb-safe bg-white dark:bg-[#17201C] border-t border-black/[0.08] dark:border-white/[0.08] space-y-3 shrink-0">
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-[#525C57] dark:text-[#9AA6A0]">Итого по позициям с ценой</span>
              <span className="text-lg font-bold font-mono-num">
                {totalRub > 0 ? `${totalRub.toLocaleString('ru-RU')} ₽` : 'По запросу'}
                {hasCustomPrice && totalRub > 0 ? ' +' : ''}
              </span>
            </div>
            <button
              type="submit"
              form="order-form"
              disabled={submitting}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[#0B4F3A] dark:bg-[#C8A96A] text-white dark:text-[#090D0B] font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60 active:scale-[0.98] transition-all"
            >
              {submitting ? 'Формируем заявку...' : 'Оформить заказ и открыть чат'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
