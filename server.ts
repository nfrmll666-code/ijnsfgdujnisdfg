import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import express from 'express';
import type { Request, Response } from 'express';
import { telegramSyncEngine } from './src/server/telegramSync.ts';
import type { StoreSnapshot } from './src/types/store.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Simple bounded LRU buffer cache for Telegram CDN photos to optimize mobile internet
interface CachedMedia {
  buffer: Buffer;
  contentType: string;
  etag: string;
  cachedAt: number;
}
const mediaCache = new Map<string, CachedMedia>();
const MAX_MEDIA_CACHE_ENTRIES = 80;
const MEDIA_CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

function isAllowedMediaUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const allowed =
      /^(?:cdn\d+\.)?telesco\.pe$/.test(host) ||
      /^(?:[a-z0-9-]+\.)?telegram\.org$/.test(host);
    if (!allowed) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sendCompressedJson(req: Request, res: Response, payload: unknown, status = 200): void {
  const json = JSON.stringify(payload);
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  res.status(status);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (acceptEncoding.includes('gzip') && json.length > 1024) {
    zlib.gzip(json, (err, compressed) => {
      if (err) {
        res.send(json);
        return;
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.send(compressed);
    });
    return;
  }
  res.send(json);
}

function safeCompareSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // Start background live sync with https://t.me/s/razbor_jaguar
  telegramSyncEngine.start();

  // SSE clients for instant Telegram channel update push
  const sseClients = new Set<Response>();
  telegramSyncEngine.on('updated', (snapshot: StoreSnapshot) => {
    const payload = `event: sync\ndata: ${JSON.stringify({
      lastSyncedAt: snapshot.sync.lastSyncedAt,
      totalPosts: snapshot.sync.totalPosts,
      totalParts: snapshot.sync.totalParts,
      source: snapshot.sync.source,
    })}\n\n`;
    for (const client of sseClients) {
      client.write(payload);
    }
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/catalog', async (req: Request, res: Response) => {
    const snapshot = await telegramSyncEngine.getSnapshot();
    res.setHeader('Cache-Control', 'no-cache');
    sendCompressedJson(req, res, snapshot);
  });

  let lastManualRefreshAt = 0;
  app.post('/api/sync/refresh', async (req: Request, res: Response) => {
    const now = Date.now();
    if (now - lastManualRefreshAt < 2500) {
      const current = await telegramSyncEngine.getSnapshot();
      sendCompressedJson(req, res, current);
      return;
    }
    lastManualRefreshAt = now;
    const snapshot = await telegramSyncEngine.syncNow('telegram-live');
    sendCompressedJson(req, res, snapshot);
  });

  app.get('/api/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // Telegram Bot API Webhook for instant channel post & price sync
  app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
    const configuredSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (configuredSecret) {
      const incomingSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '');
      if (!incomingSecret || !safeCompareSecret(incomingSecret, configuredSecret)) {
        res.status(401).json({ ok: false, error: 'Unauthorized webhook token' });
        return;
      }
    }

    const body = req.body;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ ok: false, error: 'Invalid webhook payload' });
      return;
    }

    await telegramSyncEngine.handleWebhookUpdate(body as Record<string, unknown>);
    res.json({ ok: true });
  });

  // SSRF-safe caching image proxy for Telegram CDN photos (fast on mobile internet)
  app.get('/api/media', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const parsed = isAllowedMediaUrl(rawUrl);
    if (!parsed) {
      res.status(400).json({ error: 'Invalid or disallowed media host' });
      return;
    }

    const cacheKey = parsed.toString();
    const cached = mediaCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < MEDIA_CACHE_TTL_MS) {
      if (req.headers['if-none-match'] === cached.etag) {
        res.status(304).end();
        return;
      }
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      res.setHeader('ETag', cached.etag);
      res.send(cached.buffer);
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8_000);
      const upstream = await fetch(cacheKey, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0',
        },
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        res.status(502).end();
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        res.status(415).end();
        return;
      }

      const arrayBuf = await upstream.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (buffer.byteLength > 8 * 1024 * 1024) {
        res.status(413).end();
        return;
      }

      const etag = `"${crypto.createHash('sha1').update(buffer).digest('hex')}"`;
      if (mediaCache.size >= MAX_MEDIA_CACHE_ENTRIES) {
        const oldestKey = mediaCache.keys().next().value;
        if (oldestKey) mediaCache.delete(oldestKey);
      }
      mediaCache.set(cacheKey, {
        buffer,
        contentType,
        etag,
        cachedAt: Date.now(),
      });

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      res.setHeader('ETag', etag);
      res.send(buffer);
    } catch {
      res.status(504).end();
    }
  });

  // Order submission endpoint with optional Telegram Bot notification
  app.post('/api/orders', async (req: Request, res: Response) => {
    const body = req.body as {
      customerName?: unknown;
      phone?: unknown;
      telegramUsername?: unknown;
      deliveryMethod?: unknown;
      comment?: unknown;
      items?: Array<{ title?: unknown; sku?: unknown; quantity?: unknown; priceRub?: unknown }>;
    };

    const customerName = typeof body?.customerName === 'string' ? body.customerName.trim().slice(0, 80) : '';
    const phone = typeof body?.phone === 'string' ? body.phone.trim().slice(0, 40) : '';
    const telegramUsername =
      typeof body?.telegramUsername === 'string' ? body.telegramUsername.trim().slice(0, 64) : '';
    const deliveryMethod =
      typeof body?.deliveryMethod === 'string' ? body.deliveryMethod.trim().slice(0, 60) : 'СДЭК';
    const comment = typeof body?.comment === 'string' ? body.comment.trim().slice(0, 300) : '';
    const rawItems = Array.isArray(body?.items) ? body.items.slice(0, 30) : [];

    if (!customerName || (!phone && !telegramUsername) || rawItems.length === 0) {
      res.status(400).json({ error: 'Укажите имя, контакт и хотя бы одну позицию' });
      return;
    }

    const sanitizedItems = rawItems.map((item) => ({
      title: typeof item.title === 'string' ? item.title.trim().slice(0, 120) : 'Запчасть Jaguar',
      sku: typeof item.sku === 'string' ? item.sku.trim().slice(0, 24) : null,
      quantity: Math.max(1, Math.min(20, Number(item.quantity) || 1)),
      priceRub: typeof item.priceRub === 'number' && Number.isFinite(item.priceRub) ? item.priceRub : null,
    }));

    const totalRub = sanitizedItems.reduce(
      (sum, it) => sum + (it.priceRub ? it.priceRub * it.quantity : 0),
      0
    );
    const hasCustomPriceItems = sanitizedItems.some((it) => it.priceRub === null);
    const orderId = `JAG-${crypto.randomInt(1000, 9999)}`;
    const snapshot = await telegramSyncEngine.getSnapshot();
    const managerHandle = snapshot.channel.managerTg.replace(/^@/, '') || 'jaguar_razbor';

    const lines = [
      `Заказ #${orderId} — SPARTS Jaguar`,
      `Имя: ${customerName}`,
      phone ? `Телефон: ${phone}` : null,
      telegramUsername ? `Telegram: ${telegramUsername}` : null,
      `Доставка: ${deliveryMethod}`,
      '',
      'Позиции:',
      ...sanitizedItems.map(
        (it, idx) =>
          `${idx + 1}. ${it.title}${it.sku ? ` (арт. ${it.sku})` : ''} × ${it.quantity} — ${
            it.priceRub ? `${(it.priceRub * it.quantity).toLocaleString('ru-RU')} ₽` : 'уточнить цену'
          }`
      ),
      comment ? `\nКомментарий: ${comment}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    let notifiedBot = false;
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const adminChatId = process.env.TELEGRAM_ADMIN_CHAT_ID;
    if (botToken && adminChatId) {
      try {
        const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: adminChatId,
            text: lines,
          }),
        });
        notifiedBot = tgRes.ok;
      } catch {
        notifiedBot = false;
      }
    }

    const telegramDeepLink = `https://t.me/${encodeURIComponent(managerHandle)}?text=${encodeURIComponent(lines)}`;

    res.json({
      orderId,
      createdAt: new Date().toISOString(),
      telegramDeepLink,
      totalRub,
      hasCustomPriceItems,
      notifiedBot,
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { maxAge: '7d' }));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SPARTS Jaguar server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
