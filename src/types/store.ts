export type JaguarModel = 'Все' | 'X-TYPE' | 'S-TYPE' | 'XF' | 'XJ' | 'F-PACE' | 'Другие';

export type PartCategory =
  | 'Все'
  | 'Двигатель и КПП'
  | 'Кузов и оптика'
  | 'Подвеска'
  | 'Салон'
  | 'Электрика';

export interface ChannelInfo {
  username: string;
  title: string;
  description: string;
  avatarUrl: string | null;
  subscribers: string;
  managerTg: string;
  phone: string;
  website: string;
  channelUrl: string;
}

export interface CatalogPart {
  id: string;
  sku: string | null;
  title: string;
  description: string;
  priceRub: number | null;
  priceLabel: string;
  model: Exclude<JaguarModel, 'Все'>;
  category: Exclude<PartCategory, 'Все'>;
  photos: string[];
  spartsUrl: string | null;
  postId: string;
  postUrl: string;
  publishedAt: string;
  donorSummary: string | null;
  mileage: string | null;
  origin: string | null;
  warranty: string | null;
  inStock: boolean;
}

export interface ChannelPost {
  id: string;
  numericId: number;
  postUrl: string;
  publishedAt: string;
  views: string | null;
  title: string;
  text: string;
  photos: string[];
  model: Exclude<JaguarModel, 'Все'>;
  isDonorArrival: boolean;
  donorMileage: string | null;
  donorYear: string | null;
  donorEngine: string | null;
  priceRub: number | null;
  extractedSkus: string[];
  links: Array<{ label: string; url: string }>;
}

export interface DonorVehicle {
  id: string;
  title: string;
  model: Exclude<JaguarModel, 'Все'>;
  year: string | null;
  mileage: string | null;
  engine: string | null;
  origin: string;
  photos: string[];
  partsCount: number;
  postUrl: string;
  publishedAt: string;
}

export interface SyncStatus {
  channel: string;
  lastSyncedAt: string;
  source: 'telegram-live' | 'telegram-webhook' | 'cache';
  totalPosts: number;
  totalParts: number;
  totalDonors: number;
  webhookConfigured: boolean;
  syncIntervalSeconds: number;
  lastError: string | null;
}

export interface StoreSnapshot {
  channel: ChannelInfo;
  parts: CatalogPart[];
  posts: ChannelPost[];
  donors: DonorVehicle[];
  sync: SyncStatus;
}

export interface CartItem {
  part: CatalogPart;
  quantity: number;
}

export interface OrderResponse {
  orderId: string;
  createdAt: string;
  telegramDeepLink: string;
  totalRub: number;
  hasCustomPriceItems: boolean;
  notifiedBot: boolean;
}
