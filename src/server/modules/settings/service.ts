import { AsyncLocalStorage } from 'node:async_hooks';
import { unstable_cache, revalidateTag } from 'next/cache';
import { SECRET_SETTING_KEYS } from './policy';
import { prisma } from '@/lib/prisma';
import { encryptSecret, decryptSecret } from '@/lib/crypto';

export const SETTINGS_CACHE_TAG = 'settings';

const strictRead = new AsyncLocalStorage<boolean>();

/** Đọc cấu hình bắt buộc phải đúng (vd. chính sách giá): lỗi database thì báo lỗi, không dùng giá trị mặc định. */
export function withStrictSettings<T>(fn: () => Promise<T>): Promise<T> {
  return strictRead.run(true, fn);
}

function fallbackOnError<T>(fallback: T) {
  return (error: unknown): T => {
    if (strictRead.getStore()) throw error;
    console.error('[settings] không đọc được cấu hình, tạm dùng giá trị mặc định:', error);
    return fallback;
  };
}

/** Secret không giải mã được thì coi như chưa cấu hình: tích hợp dừng lại, trang vẫn mở được. */
function openSecret(key: string, value: string): string {
  if (!value) return '';
  try {
    return decryptSecret(value);
  } catch (error) {
    if (strictRead.getStore()) throw error;
    console.error(`[settings] không giải mã được "${key}", kiểm tra APP_ENCRYPTION_KEY`);
    return '';
  }
}

export function invalidateSettingsCache() {
  if (process.env.VITEST) return;
  try {
    revalidateTag(SETTINGS_CACHE_TAG);
  } catch {
    // Ignore outside Next.js request lifecycle (e.g. CLI scripts / tests)
  }
}

/** Đọc nhiều cấu hình trong 1 truy vấn duy nhất (giảm round-trip tới Supabase). */
export async function getSettingsByKeys(keys: string[]): Promise<Record<string, unknown>> {
  if (keys.length === 0) return {};
  const rows = await prisma.systemSetting
    .findMany({ where: { key: { in: keys } } })
    .catch(fallbackOnError([]));
  const out: Record<string, unknown> = {};
  for (const row of rows) {
    const value = row.valueJson;
    if (row.isSecret && typeof value === 'string') {
      out[row.key] = openSecret(row.key, value);
    } else {
      out[row.key] = value;
    }
  }
  return out;
}

/**
 * Bọc hàm đọc cấu hình không nhạy cảm vào Next.js Data Cache (5 phút, tự xóa khi lưu Cài đặt).
 * Lần đọc lỗi không bao giờ được lưu vào cache; khi đó đọc lại trực tiếp, ngoài cache.
 */
export function cachedSettings<T>(cacheKey: string, fetcher: () => Promise<T>): Promise<T> {
  if (process.env.VITEST || process.env.NODE_ENV === 'test') {
    return fetcher();
  }
  try {
    return unstable_cache(() => withStrictSettings(fetcher), [SETTINGS_CACHE_TAG, cacheKey], {
      revalidate: 300,
      tags: [SETTINGS_CACHE_TAG],
    })().catch(() => fetcher());
  } catch {
    return fetcher();
  }
}

/** Đọc một cấu hình hệ thống, trả về giá trị mặc định nếu chưa có. */
export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await prisma.systemSetting.findUnique({ where: { key } }).catch(fallbackOnError(null));
  if (!row) return fallback;
  const value = row.valueJson as T;
  if (row.isSecret && typeof value === 'string') {
    return openSecret(key, value) as T;
  }
  return (value ?? fallback) as T;
}

/** Đọc cả nhóm cấu hình cho màn chỉnh sửa. Lỗi thì báo lỗi, để không lưu đè cấu hình thật bằng giá trị mặc định. Secret chỉ trả về dấu sao để không lộ giá trị ra client. */
export async function getSettings(group?: string): Promise<Record<string, unknown>> {
  const rows = await prisma.systemSetting.findMany({ where: group ? { groupName: group } : undefined });
  const out: Record<string, unknown> = {};
  for (const row of rows) {
    if (row.key === 'ai.customTools') continue;
    out[row.key] = (row.isSecret || SECRET_SETTING_KEYS.has(row.key)) ? (row.valueJson ? '********' : '') : row.valueJson;
  }
  return out;
}

export async function setSetting(key: string, value: unknown, options?: { group?: string; isSecret?: boolean }) {
  const existing = await prisma.systemSetting.findUnique({ where: { key } });
  const isSecret = options?.isSecret ?? existing?.isSecret ?? false;
  const stored = isSecret && typeof value === 'string' && value ? encryptSecret(value) : value;

  const result = await prisma.systemSetting.upsert({
    where: { key },
    update: { valueJson: stored as never, groupName: options?.group ?? existing?.groupName ?? 'general', isSecret },
    create: { key, valueJson: stored as never, groupName: options?.group ?? 'general', isSecret },
  });
  invalidateSettingsCache();
  return result;
}
