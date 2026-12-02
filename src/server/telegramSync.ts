import { EventEmitter } from 'node:events';
import type {
  CatalogPart,
  ChannelInfo,
  ChannelPost,
  DonorVehicle,
  JaguarModel,
  PartCategory,
  StoreSnapshot,
  SyncStatus,
} from '../types/store.ts';

const DEFAULT_CHANNEL = (process.env.TELEGRAM_CHANNEL_USERNAME || 'razbor_jaguar').replace(/^@/, '');
const TELEGRAM_WEB_BASE = 'https://t.me/s/';
const SYNC_INTERVAL_MS = 45_000;

const entityMap: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#039;': "'",
  '&nbsp;': ' ',
  '&mdash;': '—',
  '&ndash;': '–',
};

function decodeHtml(input: string): string {
  return input
    .replace(/&(?:amp|lt|gt|quot|nbsp|mdash|ndash|#0?39);/g, (m) => entityMap[m] ?? m)
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripTagsKeepBreaks(html: string): string {
  return decodeHtml(
    html
      .replace(/<i class="emoji"[^>]*><b>([^<]*)<\/b><\/i>/gi, '$1')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toProxiedMediaUrl(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  let normalized = rawUrl.trim();
  if (normalized.startsWith('//')) {
    normalized = `https:${normalized}`;
  }
  if (/^https:\/\/(?:cdn\d+\.)?telesco\.pe\//i.test(normalized)) {
    return `/api/media?url=${encodeURIComponent(normalized)}`;
  }
  return normalized;
}

function detectModel(text: string): Exclude<JaguarModel, 'Все'> {
  const upper = text.toUpperCase();
  if (/\bX[\s-]?TYPE\b/.test(upper) || /x-type/i.test(text)) return 'X-TYPE';
  if (/\bS[\s-]?TYPE\b/.test(upper) || /s-type/i.test(text)) return 'S-TYPE';
  if (/\bF[\s-]?PACE\b/.test(upper) || /f-pace/i.test(text)) return 'F-PACE';
  if (/\bXF\b/.test(upper) || /\/xf\//i.test(text)) return 'XF';
  if (/\bXJ\b/.test(upper) || /\/xj\//i.test(text)) return 'XJ';
  return 'Другие';
}

function detectCategory(text: string): Exclude<PartCategory, 'Все'> {
  const lower = text.toLowerCase();
  if (
    /(двигател|мотор|гбц|коленвал|генератор|стартер|компрессор|насос|топливн|раздатк|акпп|мкпп|редуктор|привод|шруз|катушк|дроссел|радиатор|патрубок|форсунк|турбин|выпуск|коллектор|термостат)/.test(
      lower
    )
  ) {
    return 'Двигатель и КПП';
  }
  if (
    /(сидень|салон|обшивк|стойк|руль|торпед|подлокотник|потолок|ковр|кожа|алькантар|кнопок сиден|дефлектор|консоль|бардач)/.test(
      lower
    )
  ) {
    return 'Салон';
  }
  if (
    /(амортизатор|стойка аморт|рычаг|пружин|ступиц|подрамник|рейк|суппорт|тормоз|кулак|стабилизатор|кардан|шаров)/.test(
      lower
    )
  ) {
    return 'Подвеска';
  }
  if (
    /(датчик|блок|проводк|эбу|модуль|abs|парктроник|замок|стеклоподъем|моторчик|реле|предохранител|щиток|прибор|магнитол|дисплей|камер)/.test(
      lower
    )
  ) {
    return 'Электрика';
  }
  return 'Кузов и оптика';
}

function extractPriceRub(text: string): number | null {
  const patterns = [
    /(?:цена[^0-9\n]{0,40}|\n|\b)(\d{1,3}(?:[\s\u00A0]\d{3})+|\d{4,6})\s*(?:₽|руб\.?|р\.?)(?=\s|$|[.,!])/i,
    /(\d{1,3}(?:[\s\u00A0]\d{3})+|\d{3,6})\s*(?:₽|руб\.?)/i,
  ];
  for (const re of patterns) {
    const match = text.match(re);
    if (match?.[1]) {
      const digits = Number(match[1].replace(/[\s\u00A0]/g, ''));
      if (Number.isFinite(digits) && digits >= 300 && digits <= 5_000_000) {
        return digits;
      }
    }
  }
  return null;
}

function formatRub(amount: number): string {
  return `${amount.toLocaleString('ru-RU')} ₽`;
}

function extractMileage(text: string): string | null {
  const match = text.match(/пробег\s*[-:—]?\s*([\d\s]{3,10})(?:\s*(?:км|миль|km))?/i);
  if (!match?.[1]) return null;
  const clean = match[1].replace(/\s+/g, ' ').trim();
  return clean ? `${clean} км` : null;
}

function extractYear(text: string): string | null {
  const match = text.match(/\b(199\d|20[0-2]\d)\s*(?:года|г\.в\.|г\b)/i);
  return match?.[1] ?? null;
}

function extractEngine(text: string): string | null {
  const match = text.match(/(\d\.\d\s*(?:бензин|дизель|V6|V8|AWD|полный привод|АКПП|МКПП)[^\n.]{0,36})/i);
  return match?.[1]?.trim() ?? null;
}

function cleanPartTitle(raw: string): string {
  return raw
    .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\-•\s]+/u, '')
    .replace(/\s*\|\s*арт\.?\s*\d+.*$/i, '')
    .replace(/\s*[—-]\s*арт\.?\s*\d+.*$/i, '')
    .replace(/,\s*арт\.?\s*\d+.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseChannelInfo(html: string, username: string): ChannelInfo {
  const titleMatch = html.match(/<div class="tgme_channel_info_header_title"[^>]*>([\s\S]*?)<\/div>/);
  const descMatch = html.match(/<div class="tgme_channel_info_description"[^>]*>([\s\S]*?)<\/div>/);
  const subsMatch = html.match(/<div class="tgme_channel_info_counter"[^>]*>[\s\S]*?<span class="counter_value">([^<]+)<\/span>/);
  const avatarMatch = html.match(/<i class="tgme_page_photo_image"[^>]*><img src="([^"]+)"/) ||
    html.match(/<meta property="og:image" content="([^"]+)"/);

  const title = titleMatch ? stripTagsKeepBreaks(titleMatch[1]) : 'Клубный авторазбор Jaguar - SPARTS Shop';
  const description = descMatch
    ? stripTagsKeepBreaks(descMatch[1])
    : 'Авторазбор Jaguar · Оригинальные запчасти из Англии без пробега по РФ.';
  const phoneMatch = description.match(/\+7[\s\d()-]{9,18}/);
  const tgMatch = description.match(/@[a-zA-Z0-9_]{4,}/);

  return {
    username,
    title,
    description,
    avatarUrl: avatarMatch?.[1] ? toProxiedMediaUrl(avatarMatch[1]) : null,
    subscribers: subsMatch?.[1]?.trim() || '1.4K',
    managerTg: tgMatch?.[0] || '@jaguar_razbor',
    phone: phoneMatch?.[0]?.trim() || '+7 993 927 46 43',
    website: 'https://sparts.shop/',
    channelUrl: `https://t.me/${username}`,
  };
}

function parsePostsFromHtml(html: string, channelUsername: string): ChannelPost[] {
  const blocks = html.split('tgme_widget_message_wrap').slice(1);
  const posts: ChannelPost[] = [];

  for (const block of blocks) {
    const postId = block.match(/data-post="([^"]+)"/)?.[1];
    if (!postId) continue;
    const numericId = Number(postId.split('/').pop() || '0');
    const datetime = block.match(/datetime="([^"]+)"/)?.[1] || new Date().toISOString();
    const views = block.match(/<span class="tgme_widget_message_views">([^<]+)<\/span>/)?.[1]?.trim() || null;

    const rawTextHtml =
      block.match(/<div class="tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/)?.[1] || '';
    const text = stripTagsKeepBreaks(rawTextHtml);
    if (!text) continue;

    // Extract unique Telegram CDN photo URLs (ignore emoji icons)
    const photoSet = new Set<string>();
    const bgMatches = block.matchAll(/background-image:url\('([^']+)'\)/g);
    for (const m of bgMatches) {
      const url = m[1];
      if (url && url.includes('telesco.pe') && !url.includes('telegram.org/img/emoji')) {
        photoSet.add(toProxiedMediaUrl(url));
      }
    }
    const photos = Array.from(photoSet);

    // Extract links inside post
    const links: Array<{ label: string; url: string }> = [];
    const anchorMatches = rawTextHtml.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi);
    for (const m of anchorMatches) {
      const href = decodeHtml(m[1]).trim();
      const label = stripTagsKeepBreaks(m[2]);
      if (/^https?:\/\//i.test(href) && !href.includes('t.me/') && !href.includes('vk.ru')) {
        links.push({ label: label || href, url: href });
      }
    }

    const skus = Array.from(
      new Set(
        Array.from(text.matchAll(/арт\.?\s*([0-9]{3,7})/gi)).map((m) => m[1])
      )
    );

    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const firstLine = (lines[0] || 'Запчасть Jaguar').replace(/^[📦🚘🇬🇧🚗]+\s*/, '').trim();
    const model = detectModel(`${text} ${links.map((l) => l.url).join(' ')}`);
    const isDonorArrival = /поступление|донор|без пробега по рф|разбирается в англии/i.test(text);

    posts.push({
      id: postId,
      numericId,
      postUrl: `https://t.me/${postId}`,
      publishedAt: datetime,
      views,
      title: firstLine.slice(0, 120),
      text,
      photos,
      model,
      isDonorArrival,
      donorMileage: extractMileage(text),
      donorYear: extractYear(text),
      donorEngine: extractEngine(text),
      priceRub: extractPriceRub(text),
      extractedSkus: skus,
      links,
    });
  }

  return posts.sort((a, b) => b.numericId - a.numericId);
}

function buildPartsAndDonors(posts: ChannelPost[]): {
  parts: CatalogPart[];
  donors: DonorVehicle[];
} {
  const partsMap = new Map<string, CatalogPart>();
  const donors: DonorVehicle[] = [];

  for (const post of posts) {
    const warrantyMatch = post.text.match(/гарантия\s*[-—:]?\s*([^\n.]+)/i);
    const warranty = warrantyMatch?.[1]?.trim() || '14 дней';
    const origin = /англи/i.test(post.text) ? 'Англия · без пробега по РФ' : null;
    const donorSummary =
      post.donorYear || post.donorEngine || post.donorMileage
        ? [
            post.model !== 'Другие' ? `Jaguar ${post.model}` : 'Jaguar',
            post.donorYear ? `${post.donorYear} г.` : null,
            post.donorEngine,
          ]
            .filter(Boolean)
            .join(' · ')
        : null;

    // Track donor vehicle cards
    if (post.isDonorArrival && (post.donorMileage || post.donorYear || post.photos.length > 0)) {
      donors.push({
        id: `donor-${post.numericId}`,
        title: post.title,
        model: post.model,
        year: post.donorYear,
        mileage: post.donorMileage,
        engine: post.donorEngine,
        origin: origin || 'Англия',
        photos: post.photos,
        partsCount: Math.max(post.extractedSkus.length, 1),
        postUrl: post.postUrl,
        publishedAt: post.publishedAt,
      });
    }

    // Case A: Post links directly to individual SKU items on sparts.shop
    const itemLinks = post.links.filter((l) => /sparts\.shop\/catalog\//i.test(l.url));
    if (itemLinks.length > 0) {
      itemLinks.forEach((link, idx) => {
        const skuFromUrl = link.url.match(/\/(\d{3,7})(?:[/?#]|$)/)?.[1] || null;
        const skuFromLabel = link.label.match(/арт\.?\s*(\d{3,7})/i)?.[1] || null;
        const sku = skuFromLabel || skuFromUrl || post.extractedSkus[idx] || null;

        let title = cleanPartTitle(link.label);
        if (!title || /^https?:\/\//i.test(title)) {
          // Try finding the line right above or matching this SKU in post text
          const lines = post.text.split('\n');
          const matchedLine = lines.find((l) => sku && l.includes(sku) && !l.startsWith('http'));
          title = matchedLine ? cleanPartTitle(matchedLine) : cleanPartTitle(post.title);
        }

        const key = sku ? `sku-${sku}` : `post-${post.numericId}-${idx}`;
        if (partsMap.has(key)) return;

        // Distribute gallery photos across extracted items cleanly
        const assignedPhotos =
          post.photos.length > 0
            ? [
                post.photos[idx % post.photos.length],
                ...post.photos.filter((_, pIdx) => pIdx !== idx % post.photos.length).slice(0, 3),
              ]
            : [];

        const itemPrice = itemLinks.length === 1 ? post.priceRub : null;
        const model = detectModel(`${title} ${link.url} ${post.model}`);

        partsMap.set(key, {
          id: key,
          sku,
          title: title || `Запчасть Jaguar ${model}`,
          description: post.text,
          priceRub: itemPrice,
          priceLabel: itemPrice ? formatRub(itemPrice) : 'Цена по запросу',
          model,
          category: detectCategory(`${title} ${link.url}`),
          photos: assignedPhotos,
          spartsUrl: link.url,
          postId: post.id,
          postUrl: post.postUrl,
          publishedAt: post.publishedAt,
          donorSummary,
          mileage: post.donorMileage,
          origin,
          warranty,
          inStock: true,
        });
      });
      continue;
    }

    // Case B: Post describes a featured kit or part directly (exclude pure news/promo announcements)
    const isAnnouncementOnly =
      /^(бесплатная доставка|снизили цены|резервирование запчастей|узнали, что в вк|первая партия товаров|распаковка|груз получен)/i.test(
        cleanPartTitle(post.title)
      );
    if (
      !isAnnouncementOnly &&
      (post.priceRub ||
        post.extractedSkus.length > 0 ||
        /(салон|сидень|двигател|раздатк|капот|бампер|фары|двери|руль|диски)/i.test(post.title))
    ) {
      const sku = post.extractedSkus[0] || null;
      const key = sku ? `sku-${sku}` : `post-${post.numericId}`;
      if (!partsMap.has(key)) {
        const title = cleanPartTitle(post.title);
        partsMap.set(key, {
          id: key,
          sku,
          title,
          description: post.text,
          priceRub: post.priceRub,
          priceLabel: post.priceRub ? formatRub(post.priceRub) : 'Цена по запросу',
          model: post.model,
          category: detectCategory(post.text),
          photos: post.photos,
          spartsUrl: null,
          postId: post.id,
          postUrl: post.postUrl,
          publishedAt: post.publishedAt,
          donorSummary,
          mileage: post.donorMileage,
          origin,
          warranty,
          inStock: true,
        });
      }
    }
  }

  // Sort: priced items and photo-rich items first, then newest posts
  const parts = Array.from(partsMap.values()).sort((a, b) => {
    const aScore = (a.priceRub ? 2 : 0) + (a.photos.length > 0 ? 1 : 0);
    const bScore = (b.priceRub ? 2 : 0) + (b.photos.length > 0 ? 1 : 0);
    if (bScore !== aScore) return bScore - aScore;
    return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
  });

  return { parts, donors };
}

class TelegramChannelSyncEngine extends EventEmitter {
  private snapshot: StoreSnapshot | null = null;
  private syncPromise: Promise<StoreSnapshot> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  public start(): void {
    void this.syncNow('telegram-live');
    if (!this.timer) {
      this.timer = setInterval(() => {
        void this.syncNow('telegram-live');
      }, SYNC_INTERVAL_MS);
    }
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async getSnapshot(): Promise<StoreSnapshot> {
    if (this.snapshot) return this.snapshot;
    return this.syncNow('telegram-live');
  }

  public async syncNow(
    source: SyncStatus['source'] = 'telegram-live'
  ): Promise<StoreSnapshot> {
    if (this.syncPromise) return this.syncPromise;

    this.syncPromise = this.performSync(source).finally(() => {
      this.syncPromise = null;
    });

    return this.syncPromise;
  }

  private async fetchPage(url: string): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
        },
      });
      if (!res.ok) {
        throw new Error(`Telegram responded with HTTP ${res.status}`);
      }
      return await res.text();
    } finally {
      clearTimeout(timeout);
    }
  }

  private async performSync(source: SyncStatus['source']): Promise<StoreSnapshot> {
    try {
      const firstPageHtml = await this.fetchPage(`${TELEGRAM_WEB_BASE}${DEFAULT_CHANNEL}`);
      const channel = parseChannelInfo(firstPageHtml, DEFAULT_CHANNEL);

      // Follow up to 2 "prev" pagination pages for deep catalog coverage
      const pagesHtml = [firstPageHtml];
      let prevHref = firstPageHtml.match(/<link rel="prev" href="([^"]+)"/)?.[1] || null;
      for (let i = 0; i < 2 && prevHref; i++) {
        const nextUrl = prevHref.startsWith('http')
          ? prevHref
          : `https://t.me${prevHref.startsWith('/') ? '' : '/'}${prevHref}`;
        try {
          const nextHtml = await this.fetchPage(nextUrl);
          pagesHtml.push(nextHtml);
          prevHref = nextHtml.match(/<link rel="prev" href="([^"]+)"/)?.[1] || null;
        } catch {
          break;
        }
      }

      const mergedPostsMap = new Map<string, ChannelPost>();
      for (const html of pagesHtml) {
        const parsed = parsePostsFromHtml(html, DEFAULT_CHANNEL);
        for (const p of parsed) {
          if (!mergedPostsMap.has(p.id)) {
            mergedPostsMap.set(p.id, p);
          }
        }
      }

      const posts = Array.from(mergedPostsMap.values()).sort((a, b) => b.numericId - a.numericId);
      const { parts, donors } = buildPartsAndDonors(posts);

      const previousTopId = this.snapshot?.posts[0]?.id;
      const previousPartsCount = this.snapshot?.parts.length ?? 0;

      const nextSnapshot: StoreSnapshot = {
        channel,
        parts,
        posts,
        donors,
        sync: {
          channel: `@${DEFAULT_CHANNEL}`,
          lastSyncedAt: new Date().toISOString(),
          source,
          totalPosts: posts.length,
          totalParts: parts.length,
          totalDonors: donors.length,
          webhookConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
          syncIntervalSeconds: Math.round(SYNC_INTERVAL_MS / 1000),
          lastError: null,
        },
      };

      this.snapshot = nextSnapshot;

      if (
        source === 'telegram-webhook' ||
        previousTopId !== posts[0]?.id ||
        previousPartsCount !== parts.length
      ) {
        this.emit('updated', nextSnapshot);
      }

      return nextSnapshot;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sync failed';
      if (this.snapshot) {
        this.snapshot = {
          ...this.snapshot,
          sync: {
            ...this.snapshot.sync,
            source: 'cache',
            lastError: message,
          },
        };
        return this.snapshot;
      }

      // Fallback minimal shell if Telegram is temporarily unreachable on boot
      const fallbackSnapshot: StoreSnapshot = {
        channel: {
          username: DEFAULT_CHANNEL,
          title: 'Клубный авторазбор Jaguar - SPARTS Shop',
          description: 'Авторазбор Jaguar · Оригинальные запчасти из Англии без пробега по РФ.',
          avatarUrl: null,
          subscribers: '—',
          managerTg: '@jaguar_razbor',
          phone: '+7 993 927 46 43',
          website: 'https://sparts.shop/',
          channelUrl: `https://t.me/${DEFAULT_CHANNEL}`,
        },
        parts: [],
        posts: [],
        donors: [],
        sync: {
          channel: `@${DEFAULT_CHANNEL}`,
          lastSyncedAt: new Date().toISOString(),
          source: 'cache',
          totalPosts: 0,
          totalParts: 0,
          totalDonors: 0,
          webhookConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
          syncIntervalSeconds: Math.round(SYNC_INTERVAL_MS / 1000),
          lastError: message,
        },
      };
      this.snapshot = fallbackSnapshot;
      return fallbackSnapshot;
    }
  }

  public async handleWebhookUpdate(update: Record<string, unknown>): Promise<boolean> {
    const post = (update.channel_post || update.edited_channel_post) as
      | Record<string, unknown>
      | undefined;
    if (!post) return false;
    await this.syncNow('telegram-webhook');
    return true;
  }
}

export const telegramSyncEngine = new TelegramChannelSyncEngine();
