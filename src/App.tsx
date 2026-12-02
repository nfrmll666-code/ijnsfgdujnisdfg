import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MotionConfig, motion, AnimatePresence } from 'motion/react';
import {
  Car,
  ExternalLink,
  Gauge,
  LayoutGrid,
  MessageCircle,
  Monitor,
  Moon,
  Newspaper,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Truck,
  Wifi,
  Zap,
} from 'lucide-react';
import type {
  CartItem,
  CatalogPart,
  JaguarModel,
  PartCategory,
  StoreSnapshot,
} from './types/store.ts';
import { AmbientBackground } from './components/AmbientBackground.tsx';
import { FALLBACK_HERO, OptimizedImage } from './components/OptimizedImage.tsx';
import { ProductSheet } from './components/ProductSheet.tsx';
import { CartSheet } from './components/CartSheet.tsx';
import { getTelegramWebApp, openExternalSafe, triggerHaptic } from './utils/telegram.ts';

type ThemePreference = 'auto' | 'light' | 'dark';
type ActiveTab = 'catalog' | 'feed' | 'donors' | 'info';

const MODELS: JaguarModel[] = ['Все', 'X-TYPE', 'S-TYPE', 'XF', 'XJ', 'F-PACE', 'Другие'];
const CATEGORIES: PartCategory[] = [
  'Все',
  'Двигатель и КПП',
  'Кузов и оптика',
  'Подвеска',
  'Салон',
  'Электрика',
];

function formatRelativeTime(isoString: string): string {
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 10) return 'только что';
  if (diffSec < 60) return `${diffSec} сек назад`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} мин назад`;
  return new Date(isoString).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function formatPostDate(isoString: string): string {
  return new Date(isoString).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function App() {
  const [snapshot, setSnapshot] = useState<StoreSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [sseLive, setSseLive] = useState(false);
  const [syncToast, setSyncToast] = useState<string | null>(null);

  // Theme state: auto (follows device / Telegram) or explicit light / dark
  const [themePref, setThemePref] = useState<ThemePreference>(() => {
    try {
      const saved = localStorage.getItem('sparts_theme');
      if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
    } catch {
      // ignore storage failure
    }
    return 'auto';
  });
  const [resolvedDark, setResolvedDark] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return false;
  });

  // Mobile data / low-end device performance mode
  const [liteMode, setLiteMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('sparts_lite');
      if (saved === '1') return true;
      const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
      return Boolean(conn?.saveData);
    } catch {
      return false;
    }
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedModel, setSelectedModel] = useState<JaguarModel>('Все');
  const [selectedCategory, setSelectedCategory] = useState<PartCategory>('Все');
  const [onlyWithPrice, setOnlyWithPrice] = useState(false);
  const [visibleCount, setVisibleCount] = useState(18);

  const [selectedPart, setSelectedPart] = useState<CatalogPart | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem('sparts_cart');
      return raw ? (JSON.parse(raw) as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  // Persist cart
  useEffect(() => {
    try {
      localStorage.setItem('sparts_cart', JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  // Persist lite mode
  useEffect(() => {
    try {
      localStorage.setItem('sparts_lite', liteMode ? '1' : '0');
    } catch {
      // ignore
    }
  }, [liteMode]);

  // Resolve and apply theme (follows device prefers-color-scheme + Telegram WebApp colorScheme)
  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const tg = getTelegramWebApp();

    const applyTheme = () => {
      let shouldBeDark = false;
      if (themePref === 'dark') {
        shouldBeDark = true;
      } else if (themePref === 'light') {
        shouldBeDark = false;
      } else {
        shouldBeDark = tg?.colorScheme ? tg.colorScheme === 'dark' : mediaQuery.matches;
      }

      document.documentElement.classList.toggle('dark', shouldBeDark);
      setResolvedDark(shouldBeDark);

      try {
        localStorage.setItem('sparts_theme', themePref);
      } catch {
        // ignore
      }

      if (tg) {
        const bgHex = shouldBeDark ? '#090D0B' : '#F6F6F4';
        tg.setHeaderColor?.(bgHex);
        tg.setBackgroundColor?.(bgHex);
      }
    };

    applyTheme();
    mediaQuery.addEventListener('change', applyTheme);
    tg?.onEvent?.('themeChanged', applyTheme);

    return () => {
      mediaQuery.removeEventListener('change', applyTheme);
      tg?.offEvent?.('themeChanged', applyTheme);
    };
  }, [themePref]);

  // Initialize Telegram WebApp viewport & native BackButton
  useEffect(() => {
    const tg = getTelegramWebApp();
    if (!tg) return;
    tg.ready();
    tg.expand();
  }, []);

  useEffect(() => {
    const tg = getTelegramWebApp();
    if (!tg?.BackButton) return;
    const hasOverlay = Boolean(selectedPart || cartOpen);
    const onBack = () => {
      if (cartOpen) setCartOpen(false);
      else if (selectedPart) setSelectedPart(null);
    };
    if (hasOverlay) {
      tg.BackButton.show();
      tg.BackButton.onClick(onBack);
    } else {
      tg.BackButton.hide();
    }
    return () => {
      tg.BackButton?.offClick(onBack);
    };
  }, [selectedPart, cartOpen]);

  const fetchCatalog = useCallback(async () => {
    try {
      const res = await fetch('/api/catalog');
      if (!res.ok) throw new Error('Catalog fetch failed');
      const data = (await res.json()) as StoreSnapshot;
      setSnapshot(data);
    } catch {
      // Keep existing snapshot on transient mobile network drop
    } finally {
      setLoading(false);
    }
  }, []);

  const handleManualSync = useCallback(async () => {
    if (syncing) return;
    triggerHaptic('light');
    setSyncing(true);
    try {
      const res = await fetch('/api/sync/refresh', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as StoreSnapshot;
        setSnapshot(data);
        setSyncToast(`Синхронизировано с ${data.sync.channel}`);
        setTimeout(() => setSyncToast(null), 2600);
      }
    } finally {
      setSyncing(false);
    }
  }, [syncing]);

  // Initial load + SSE real-time push listener for instant Telegram channel updates
  useEffect(() => {
    void fetchCatalog();

    const evtSource = new EventSource('/api/events');
    evtSource.addEventListener('connected', () => setSseLive(true));
    evtSource.addEventListener('sync', () => {
      void fetchCatalog();
      setSyncToast('Обновлено из канала @razbor_jaguar');
      setTimeout(() => setSyncToast(null), 3000);
    });
    evtSource.onerror = () => {
      setSseLive(false);
    };

    return () => {
      evtSource.close();
    };
  }, [fetchCatalog]);

  const handleThemeChange = (next: ThemePreference) => {
    triggerHaptic('selection');
    setThemePref(next);
  };

  const addToCart = useCallback((part: CatalogPart) => {
    triggerHaptic('medium');
    setCart((prev) => {
      const existing = prev.find((i) => i.part.id === part.id);
      if (existing) {
        return prev.map((i) =>
          i.part.id === part.id ? { ...i, quantity: Math.min(20, i.quantity + 1) } : i
        );
      }
      return [...prev, { part, quantity: 1 }];
    });
  }, []);

  const updateCartQty = useCallback((partId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.part.id === partId ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0)
    );
  }, []);

  const removeFromCart = useCallback((partId: string) => {
    setCart((prev) => prev.filter((i) => i.part.id !== partId));
  }, []);

  const cartCount = useMemo(() => cart.reduce((s, i) => s + i.quantity, 0), [cart]);

  const filteredParts = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();
    return snapshot.parts.filter((part) => {
      if (selectedModel !== 'Все' && part.model !== selectedModel) return false;
      if (selectedCategory !== 'Все' && part.category !== selectedCategory) return false;
      if (onlyWithPrice && part.priceRub === null) return false;
      if (q) {
        const hay = `${part.title} ${part.sku || ''} ${part.model} ${part.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot, searchQuery, selectedModel, selectedCategory, onlyWithPrice]);

  const visibleParts = useMemo(
    () => filteredParts.slice(0, visibleCount),
    [filteredParts, visibleCount]
  );

  // Reset visible slice when filter changes
  useEffect(() => {
    setVisibleCount(18);
  }, [selectedModel, selectedCategory, searchQuery, onlyWithPrice]);

  const channel = snapshot?.channel;
  const sync = snapshot?.sync;

  return (
    <MotionConfig reducedMotion={liteMode ? 'always' : 'user'}>
      <div className="min-h-screen flex flex-col relative text-[#111614] dark:text-[#F2F4F2] pb-20 md:pb-8">
        <AmbientBackground liteMode={liteMode} />

        {/* TOP BAR CONTRACT: 3 zones, single-line, compact <= 52px */}
        <header className="sticky top-0 z-40 h-[52px] px-4 md:px-6 bg-[#F6F6F4]/90 dark:bg-[#090D0B]/90 backdrop-blur-md border-b border-black/[0.08] dark:border-white/[0.08] pt-safe">
          <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-4 md:gap-8">
            {/* Zone 1: Single-line Wordmark */}
            <button
              type="button"
              onClick={() => {
                setActiveTab('catalog');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0 flex items-center gap-2"
            >
              <span className="font-display text-xl sm:text-2xl font-bold tracking-wide text-[#0B4F3A] dark:text-[#C8A96A]">
                SPARTS
              </span>
              <span className="text-xs font-medium text-[#525C57] dark:text-[#9AA6A0]">
                Jaguar Club
              </span>
            </button>

            {/* Zone 2: Desktop Single-Line Navigation Links */}
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#525C57] dark:text-[#9AA6A0]">
              {(
                [
                  ['catalog', 'Каталог'],
                  ['feed', 'Лента ТГК'],
                  ['donors', 'Доноры'],
                  ['info', 'Доставка и API'],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setActiveTab(tabId)}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                    activeTab === tabId
                      ? 'border-[#0B4F3A] dark:border-[#C8A96A] text-[#111614] dark:text-[#F2F4F2]'
                      : 'border-transparent hover:text-[#111614] dark:hover:text-[#F2F4F2]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>

            {/* Zone 3: Single Primary Action */}
            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setCartOpen(true);
                }}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#0B4F3A] dark:bg-[#C8A96A] text-white dark:text-[#090D0B] text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 active:scale-[0.97] transition-transform"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>Корзина</span>
                <span className="font-mono-num px-1.5 py-0.5 rounded bg-white/20 dark:bg-black/15 text-[11px]">
                  {cartCount}
                </span>
              </button>
            </div>
          </div>
        </header>

        {/* Sync Toast */}
        <AnimatePresence>
          {syncToast && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.18 }}
              className="fixed top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-[#0B4F3A] dark:bg-[#C8A96A] text-white dark:text-[#090D0B] text-xs font-semibold shadow-lg whitespace-nowrap"
            >
              {syncToast}
            </motion.div>
          )}
        </AnimatePresence>

        {/* MAIN CONTENT */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-3.5 sm:px-6 pt-3 sm:pt-5 space-y-5">
          {/* HERO + MAIN SCREEN NIGHT MODE & MOBILE PERFORMANCE BAR */}
          <section className="space-y-3">
            {/* Compact Hero Card */}
            <div className="relative rounded-2xl overflow-hidden border border-black/[0.08] dark:border-white/[0.08] bg-[#111815]">
              <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
                {/* Visual */}
                <div className="relative lg:col-span-7 aspect-[16/9] lg:aspect-auto lg:min-h-[260px]">
                  <img
                    src={FALLBACK_HERO}
                    alt="Клубный авторазбор Jaguar — SPARTS Shop"
                    className="w-full h-full object-cover"
                    loading="eager"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#090D0B]/90 via-[#090D0B]/40 to-transparent lg:bg-gradient-to-r lg:from-transparent lg:via-[#090D0B]/30 lg:to-[#090D0B]/95"
                  />
                  <div className="absolute bottom-3.5 left-4 right-4 lg:hidden text-white space-y-1">
                    <p className="text-[11px] font-medium text-[#C8A96A]">
                      {channel?.username ? `@${channel.username}` : '@razbor_jaguar'} · Англия · без пробега по РФ
                    </p>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight text-balance">
                      Клубный авторазбор Jaguar
                    </h1>
                  </div>
                </div>

                {/* Editorial Details + Contacts */}
                <div className="lg:col-span-5 p-4 sm:p-6 bg-[#111815] text-[#F2F4F2] flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <p className="hidden lg:block text-xs font-medium text-[#C8A96A]">
                      {channel?.username ? `@${channel.username}` : '@razbor_jaguar'} · Прямая синхронизация с ТГК
                    </p>
                    <h1 className="hidden lg:block font-display text-3xl font-bold leading-tight text-balance">
                      Клубный авторазбор Jaguar
                    </h1>
                    <p className="text-xs sm:text-sm text-[#CFD7D2] leading-relaxed">
                      Оригинальные контрактные узлы и кузовные детали с доноров из Великобритании. Проверка на брак 3 дня, гарантия 14 дней, отправка по РФ.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openExternalSafe(
                          `https://t.me/${(channel?.managerTg || '@jaguar_razbor').replace(/^@/, '')}`
                        )
                      }
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#C8A96A] text-[#090D0B] text-xs font-semibold inline-flex items-center gap-1.5 active:scale-[0.98] transition-transform whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {channel?.managerTg || '@jaguar_razbor'}
                    </button>

                    <button
                      type="button"
                      onClick={() => openExternalSafe(channel?.channelUrl || 'https://t.me/razbor_jaguar')}
                      className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Канал ТГ
                    </button>

                    <a
                      href={`tel:${(channel?.phone || '+79939274643').replace(/[^\d+]/g, '')}`}
                      className="min-h-[42px] px-3 rounded-xl bg-white/5 hover:bg-white/10 text-[#CFD7D2] text-xs font-mono-num inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      {channel?.phone || '+7 993 927 46 43'}
                    </a>
                  </div>
                </div>
              </div>
            </div>

            {/* MAIN SCREEN CONTROL STRIP: Night Mode Switcher (Device Sync) + Mobile Lite Mode + Live Channel Sync */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              {/* Theme Switcher directly on the main screen */}
              <div className="md:col-span-5 flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-[#111815] border border-black/[0.07] dark:border-white/[0.08]">
                <div className="flex items-center gap-2 pl-1.5 min-w-0">
                  {resolvedDark ? (
                    <Moon className="w-4 h-4 text-[#C8A96A] shrink-0" />
                  ) : (
                    <Sun className="w-4 h-4 text-[#0B4F3A] shrink-0" />
                  )}
                  <span className="text-xs font-medium truncate">
                    Тема · {themePref === 'auto' ? 'Как на устройстве' : resolvedDark ? 'Ночная' : 'Дневная'}
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Переключение ночного режима"
                  className="flex items-center gap-1 p-0.5 rounded-lg bg-black/[0.04] dark:bg-white/[0.06] shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => handleThemeChange('auto')}
                    className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                      themePref === 'auto'
                        ? 'bg-white dark:bg-[#1D2822] text-[#111614] dark:text-[#F2F4F2] shadow-xs'
                        : 'text-[#525C57] dark:text-[#9AA6A0]'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    Авто
                  </button>
                  <button
                    type="button"
                    onClick={() => handleThemeChange('light')}
                    className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                      themePref === 'light'
                        ? 'bg-white dark:bg-[#1D2822] text-[#111614] dark:text-[#F2F4F2] shadow-xs'
                        : 'text-[#525C57] dark:text-[#9AA6A0]'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    День
                  </button>
                  <button
                    type="button"
                    onClick={() => handleThemeChange('dark')}
                    className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                      themePref === 'dark'
                        ? 'bg-white dark:bg-[#1D2822] text-[#111614] dark:text-[#F2F4F2] shadow-xs'
                        : 'text-[#525C57] dark:text-[#9AA6A0]'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    Ночь
                  </button>
                </div>
              </div>

              {/* Live Telegram Channel Sync & Mobile Internet Optimizer */}
              <div className="md:col-span-7 flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-[#111815] border border-black/[0.07] dark:border-white/[0.08]">
                <div className="flex items-center gap-2 pl-1.5 min-w-0">
                  <Wifi
                    className={`w-4 h-4 shrink-0 ${
                      sseLive
                        ? 'text-[#0B4F3A] dark:text-[#5CD3A8]'
                        : 'text-[#525C57] dark:text-[#9AA6A0]'
                    }`}
                  />
                  <div className="min-w-0 text-xs">
                    <span className="font-medium block truncate">
                      {sync
                        ? `ТГК ${sync.channel} · ${sync.totalParts} позиций · ${formatRelativeTime(
                            sync.lastSyncedAt
                          )}`
                        : 'Синхронизация с @razbor_jaguar...'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setLiteMode((v) => !v);
                    }}
                    title="Оптимизация для слабого мобильного интернета и экономии заряда"
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 border transition-colors whitespace-nowrap ${
                      liteMode
                        ? 'bg-[#0B4F3A]/10 dark:bg-[#C8A96A]/15 border-[#0B4F3A]/40 dark:border-[#C8A96A]/40 text-[#0B4F3A] dark:text-[#C8A96A]'
                        : 'border-black/10 dark:border-white/10 text-[#525C57] dark:text-[#9AA6A0]'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>{liteMode ? 'Lite 3G: Вкл' : 'Lite 3G'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleManualSync}
                    disabled={syncing}
                    className="min-h-[34px] px-2.5 rounded-lg bg-black/[0.04] dark:bg-white/[0.07] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">Обновить</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* VIEW 1: CATALOG */}
          {activeTab === 'catalog' && (
            <section className="space-y-4">
              {/* Search & Quick Filter Bar */}
              <div className="space-y-2.5">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#525C57] dark:text-[#9AA6A0]" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Поиск запчасти, модели или арт. (напр. 4680)"
                      className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#111815] border border-black/[0.08] dark:border-white/[0.09] text-sm focus:outline-none focus:border-[#0B4F3A] dark:focus:border-[#C8A96A]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setOnlyWithPrice((v) => !v);
                    }}
                    className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                      onlyWithPrice
                        ? 'bg-[#0B4F3A] dark:bg-[#C8A96A] text-white dark:text-[#090D0B] border-transparent'
                        : 'bg-white dark:bg-[#111815] border-black/[0.08] dark:border-white/[0.09] text-[#525C57] dark:text-[#9AA6A0]'
                    }`}
                  >
                    С ценой
                  </button>
                </div>

                {/* Model Selector Rail */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {MODELS.map((model) => (
                    <button
                      key={model}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setSelectedModel(model);
                      }}
                      className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        selectedModel === model
                          ? 'bg-[#0B4F3A] dark:bg-[#C8A96A] text-white dark:text-[#090D0B]'
                          : 'bg-white dark:bg-[#111815] text-[#525C57] dark:text-[#9AA6A0] border border-black/[0.07] dark:border-white/[0.08]'
                      }`}
                    >
                      {model === 'Все' ? 'Все модели' : `Jaguar ${model}`}
                    </button>
                  ))}
                </div>

                {/* Category Selector Rail */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setSelectedCategory(cat);
                      }}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        selectedCategory === cat
                          ? 'bg-[#111614] dark:bg-[#F2F4F2] text-white dark:text-[#090D0B]'
                          : 'bg-black/[0.04] dark:bg-white/[0.05] text-[#525C57] dark:text-[#9AA6A0]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Results Count */}
              <div className="flex items-center justify-between text-xs text-[#525C57] dark:text-[#9AA6A0]">
                <span className="font-mono-num">
                  Найдено позиций: {filteredParts.length}
                </span>
                {(selectedModel !== 'Все' ||
                  selectedCategory !== 'Все' ||
                  searchQuery ||
                  onlyWithPrice) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedModel('Все');
                      setSelectedCategory('Все');
                      setSearchQuery('');
                      setOnlyWithPrice(false);
                    }}
                    className="font-medium text-[#0B4F3A] dark:text-[#C8A96A] underline underline-offset-2"
                  >
                    Сбросить фильтры
                  </button>
                )}
              </div>

              {/* Loading Skeleton */}
              {loading ? (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="rounded-2xl bg-white dark:bg-[#111815] border border-black/[0.06] dark:border-white/[0.07] overflow-hidden"
                    >
                      <div className="aspect-[4/3] bg-black/[0.06] dark:bg-white/[0.05]" />
                      <div className="p-3.5 space-y-2">
                        <div className="h-3 w-2/3 rounded bg-black/[0.06] dark:bg-white/[0.05]" />
                        <div className="h-4 w-full rounded bg-black/[0.08] dark:bg-white/[0.08]" />
                        <div className="h-9 w-full rounded-lg bg-black/[0.05] dark:bg-white/[0.05]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : visibleParts.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white dark:bg-[#111815] border border-black/[0.07] dark:border-white/[0.08] text-center space-y-2">
                  <p className="text-base font-semibold">Позиции не найдены</p>
                  <p className="text-sm text-[#525C57] dark:text-[#9AA6A0]">
                    Попробуйте изменить запрос или проверьте ленту свежих поступлений из канала @razbor_jaguar.
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                    {visibleParts.map((part) => {
                      const inCart = cart.find((c) => c.part.id === part.id)?.quantity || 0;
                      return (
                        <motion.article
                          key={part.id}
                          initial={liteMode ? false : { opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                          onClick={() => {
                            triggerHaptic('light');
                            setSelectedPart(part);
                          }}
                          className="group cursor-pointer flex flex-col rounded-2xl bg-white dark:bg-[#111815] border border-black/[0.07] dark:border-white/[0.08] overflow-hidden hover:-translate-y-0.5 transition-transform duration-150"
                        >
                          <div className="relative aspect-[4/3] w-full overflow-hidden">
                            <OptimizedImage
                              src={part.photos[0]}
                              alt={part.title}
                              category={part.category}
                              liteMode={liteMode}
                            />
                            {part.photos.length > 1 && (
                              <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px] font-mono-num">
                                {part.photos.length} фото
                              </span>
                            )}
                          </div>

                          <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between gap-2.5">
                            <div>
                              {/* Zero-pill clean unboxed metadata */}
                              <p className="text-[11px] text-[#525C57] dark:text-[#9AA6A0] truncate font-mono-num">
                                {part.model}
                                {part.sku ? ` · арт. ${part.sku}` : ''}
                                {part.mileage ? ` · ${part.mileage}` : ''}
                              </p>
                              <h2 className="mt-1 text-sm sm:text-[15px] font-semibold leading-snug line-clamp-2">
                                {part.title}
                              </h2>
                            </div>

                            <div className="space-y-2">
                              <div className="text-sm sm:text-base font-bold font-mono-num text-[#0B4F3A] dark:text-[#C8A96A]">
                                {part.priceLabel}
                              </div>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  addToCart(part);
                                }}
                                className={`w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.97] ${
                                  inCart > 0
                                    ? 'bg-[#0B4F3A]/12 dark:bg-[#C8A96A]/20 text-[#0B4F3A] dark:text-[#C8A96A]'
                                    : 'bg-black/[0.05] dark:bg-white/[0.08] hover:bg-[#0B4F3A] hover:text-white dark:hover:bg-[#C8A96A] dark:hover:text-[#090D0B]'
                                }`}
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>{inCart > 0 ? `В корзине (${inCart})` : 'В корзину'}</span>
                              </button>
                            </div>
                          </div>
                        </motion.article>
                      );
                    })}
                  </div>

                  {filteredParts.length > visibleCount && (
                    <div className="pt-2 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setVisibleCount((c) => c + 18)}
                        className="min-h-[46px] px-6 rounded-xl bg-white dark:bg-[#111815] border border-black/10 dark:border-white/10 text-sm font-semibold hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                      >
                        Показать ещё ({filteredParts.length - visibleCount})
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* VIEW 2: TELEGRAM CHANNEL FEED */}
          {activeTab === 'feed' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Публикации канала @razbor_jaguar</h2>
                  <p className="text-xs text-[#525C57] dark:text-[#9AA6A0]">
                    Прямой поток новых поступлений, срочных лотов и цен из Telegram
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(snapshot?.posts || []).map((post) => (
                  <article
                    key={post.id}
                    className="rounded-2xl bg-white dark:bg-[#111815] border border-black/[0.07] dark:border-white/[0.08] overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      {post.photos.length > 0 && (
                        <div className="grid grid-cols-2 gap-0.5 bg-black/5 dark:bg-white/5">
                          {post.photos.slice(0, 4).map((photoUrl, idx) => (
                            <div
                              key={`${photoUrl}-${idx}`}
                              className={`${
                                post.photos.length === 1 ? 'col-span-2 aspect-[16/10]' : 'aspect-[4/3]'
                              }`}
                            >
                              <OptimizedImage
                                src={photoUrl}
                                alt={post.title}
                                liteMode={liteMode}
                              />
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs text-[#525C57] dark:text-[#9AA6A0] font-mono-num">
                          <span>
                            {post.model} · {formatPostDate(post.publishedAt)}
                          </span>
                          {post.views && <span>{post.views} просм.</span>}
                        </div>

                        <h3 className="text-base font-semibold leading-snug">{post.title}</h3>

                        {post.priceRub && (
                          <div className="text-lg font-bold font-mono-num text-[#0B4F3A] dark:text-[#C8A96A]">
                            {post.priceRub.toLocaleString('ru-RU')} ₽
                          </div>
                        )}

                        <p className="text-xs sm:text-sm text-[#39423D] dark:text-[#B9C4BE] whitespace-pre-line line-clamp-6 leading-relaxed">
                          {post.text}
                        </p>
                      </div>
                    </div>

                    <div className="px-4 py-3 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-2">
                      <span className="text-xs text-[#525C57] dark:text-[#9AA6A0] font-mono-num">
                        {post.extractedSkus.length > 0
                          ? `Артикулов: ${post.extractedSkus.length}`
                          : 'Публикация ТГК'}
                      </span>
                      <button
                        type="button"
                        onClick={() => openExternalSafe(post.postUrl)}
                        className="min-h-[38px] px-3 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        В Telegram
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* VIEW 3: DONOR VEHICLES */}
          {activeTab === 'donors' && (
            <section className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold">Поступления доноров из Англии</h2>
                <p className="text-xs text-[#525C57] dark:text-[#9AA6A0]">
                  Автомобили на разборе с подтверждённым пробегом и историей
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(snapshot?.donors || []).map((donor) => (
                  <article
                    key={donor.id}
                    className="rounded-2xl bg-white dark:bg-[#111815] border border-black/[0.07] dark:border-white/[0.08] overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="aspect-[16/9] w-full">
                        <OptimizedImage
                          src={donor.photos[0]}
                          alt={donor.title}
                          liteMode={liteMode}
                        />
                      </div>
                      <div className="p-4 space-y-2">
                        <p className="text-xs text-[#525C57] dark:text-[#9AA6A0] font-mono-num">
                          Jaguar {donor.model}
                          {donor.year ? ` · ${donor.year} г.` : ''}
                          {donor.mileage ? ` · ${donor.mileage}` : ''}
                        </p>
                        <h3 className="text-base font-semibold leading-snug">{donor.title}</h3>
                        {donor.engine && (
                          <p className="text-xs text-[#525C57] dark:text-[#9AA6A0] flex items-center gap-1.5">
                            <Gauge className="w-3.5 h-3.5" />
                            {donor.engine}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="px-4 py-3 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedModel(donor.model);
                          setActiveTab('catalog');
                        }}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#0B4F3A] dark:bg-[#C8A96A] text-white dark:text-[#090D0B] text-xs font-semibold"
                      >
                        Смотреть запчасти {donor.model}
                      </button>
                      <button
                        type="button"
                        onClick={() => openExternalSafe(donor.postUrl)}
                        className="min-h-[40px] px-3 rounded-xl border border-black/10 dark:border-white/10 text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Пост
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* VIEW 4: DELIVERY, WARRANTY & REAL-TIME SYNC API */}
          {activeTab === 'info' && (
            <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-5 rounded-2xl bg-white dark:bg-[#111815] border border-black/[0.07] dark:border-white/[0.08] space-y-3">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-[#0B4F3A] dark:text-[#C8A96A]" />
                  <h2 className="text-base font-semibold">Гарантия и проверка</h2>
                </div>
                <p className="text-sm text-[#525C57] dark:text-[#9AA6A0] leading-relaxed">
                  Все контрактные детали поступают с праворульных доноров из Великобритании без пробега по РФ. Проверка на скрытые дефекты — 3 дня, гарантия на узлы — 14 дней с момента получения.
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#111815] border border-black/[0.07] dark:border-white/[0.08] space-y-3">
                <div className="flex items-center gap-2.5">
                  <Truck className="w-5 h-5 text-[#0B4F3A] dark:text-[#C8A96A]" />
                  <h2 className="text-base font-semibold">Доставка и резерв</h2>
                </div>
                <p className="text-sm text-[#525C57] dark:text-[#9AA6A0] leading-relaxed">
                  Ежедневная отправка заказов транспортными компаниями СДЭК и Деловые Линии по всей России и СНГ, а также выдача со склада и подбор по каталогу на{' '}
                  <button
                    type="button"
                    onClick={() => openExternalSafe('https://sparts.shop/')}
                    className="underline font-medium text-[#111614] dark:text-[#F2F4F2]"
                  >
                    sparts.shop
                  </button>
                  .
                </p>
              </div>

              <div className="md:col-span-2 p-5 rounded-2xl bg-white dark:bg-[#111815] border border-black/[0.07] dark:border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Sparkles className="w-5 h-5 text-[#0B4F3A] dark:text-[#C8A96A]" />
                    <h2 className="text-base font-semibold">API мгновенной синхронизации с ТГК</h2>
                  </div>
                  <span className="text-xs font-mono-num text-[#0B4F3A] dark:text-[#5CD3A8]">
                    {sseLive ? 'SSE активен' : 'Автообновление'}
                  </span>
                </div>
                <p className="text-sm text-[#525C57] dark:text-[#9AA6A0] leading-relaxed">
                  Мини-апп автоматически подтягивает новые посты, фото, артикулы и цены из{' '}
                  <span className="font-mono-num font-medium text-[#111614] dark:text-[#F2F4F2]">
                    https://t.me/razbor_jaguar
                  </span>{' '}
                  каждые {sync?.syncIntervalSeconds ?? 45} сек и мгновенно обновляется по webhook-событиям Telegram Bot API через{' '}
                  <span className="font-mono-num text-xs">POST /api/telegram/webhook</span> + поток{' '}
                  <span className="font-mono-num text-xs">GET /api/events</span>.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleManualSync}
                    className="min-h-[42px] px-4 rounded-xl bg-[#0B4F3A] dark:bg-[#C8A96A] text-white dark:text-[#090D0B] text-xs font-semibold inline-flex items-center gap-2"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    Синхронизировать сейчас
                  </button>
                </div>
              </div>
            </section>
          )}
        </main>

        {/* MOBILE FIXED THUMB-ZONE BOTTOM NAV BAR (56px + safe area <= 15% cap) */}
        <nav
          aria-label="Нижняя навигация"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#F6F6F4]/95 dark:bg-[#090D0B]/95 backdrop-blur-md border-t border-black/[0.08] dark:border-white/[0.08] pb-safe"
        >
          <div className="grid grid-cols-4 h-14 items-center">
            {(
              [
                ['catalog', 'Каталог', LayoutGrid],
                ['feed', 'Лента ТГК', Newspaper],
                ['donors', 'Доноры', Car],
                ['info', 'Доставка', ShieldCheck],
              ] as const
            ).map(([tabId, label, Icon]) => {
              const active = activeTab === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setActiveTab(tabId);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
                    active
                      ? 'text-[#0B4F3A] dark:text-[#C8A96A]'
                      : 'text-[#525C57] dark:text-[#9AA6A0]'
                  }`}
                >
                  <Icon className="w-5 h-5" strokeWidth={active ? 2.25 : 1.75} />
                  <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* PRODUCT SHEET & CART DRAWER */}
        <ProductSheet
          part={selectedPart}
          managerTg={channel?.managerTg || '@jaguar_razbor'}
          inCartQty={
            selectedPart ? cart.find((c) => c.part.id === selectedPart.id)?.quantity || 0 : 0
          }
          onClose={() => setSelectedPart(null)}
          onAddToCart={addToCart}
        />

        <CartSheet
          open={cartOpen}
          items={cart}
          onClose={() => setCartOpen(false)}
          onUpdateQty={updateCartQty}
          onRemove={removeFromCart}
          onClear={() => setCart([])}
        />
      </div>
    </MotionConfig>
  );
}
