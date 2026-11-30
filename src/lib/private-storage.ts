import 'server-only';
import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * Kho tệp riêng tư: không có đường dẫn công khai. Tệp chỉ được giao qua route đã kiểm tra quyền,
 * bằng đường dẫn ký có hạn ngắn. Trong DB lưu "private:<đường dẫn>" thay vì URL.
 */
const PREFIX = 'private:';
const LOCAL_DIR = path.join(process.cwd(), '.private-uploads');
const SIGNED_SECONDS = 60;

function config() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim().replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    if (process.env.VERCEL) throw new Error('Chưa cấu hình Supabase Storage');
    return null;
  }
  const bucket = process.env.SUPABASE_PRIVATE_BUCKET?.trim() || 'workhub-private';
  // Cấu hình nhầm sang bucket công khai sẽ làm lộ mọi tệp đính kèm
  if (bucket === (process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'uploads')) throw new Error('Bucket riêng tư không được trùng bucket công khai');
  return { url, bucket, headers: { Authorization: `Bearer ${key}`, apikey: key } };
}

function safeObjectPath(objectPath: string): string {
  if (!/^[a-z0-9_-]+(\/[a-z0-9_-]+)*\/[a-z0-9_-]+\.[a-z0-9]+$/i.test(objectPath)) throw new Error('Đường dẫn tệp không hợp lệ');
  return objectPath;
}

let bucketChecked = false;
/** Từ chối ghi nếu bucket chưa có hoặc đang để công khai (kiểm tra một lần mỗi tiến trình). */
async function assertBucketPrivate(cfg: NonNullable<ReturnType<typeof config>>) {
  if (bucketChecked) return;
  const res = await fetch(`${cfg.url}/storage/v1/bucket/${encodeURIComponent(cfg.bucket)}`, { headers: cfg.headers, cache: 'no-store' });
  if (!res.ok) throw new Error(`Chưa có bucket riêng tư "${cfg.bucket}"`);
  if ((await res.json()).public !== false) throw new Error(`Bucket "${cfg.bucket}" đang để công khai`);
  bucketChecked = true;
}

export const isPrivateRef = (ref: string) => ref.startsWith(PREFIX);

/** Lưu tệp và trả về tham chiếu để ghi vào DB. */
export async function putPrivateFile(objectPath: string, content: Buffer, contentType: string): Promise<string> {
  const safe = safeObjectPath(objectPath);
  const cfg = config();
  if (cfg) {
    await assertBucketPrivate(cfg);
    const res = await fetch(`${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${safe}`, {
      method: 'POST',
      headers: { ...cfg.headers, 'Content-Type': contentType, 'x-upsert': 'false' },
      body: new Uint8Array(content),
    });
    if (!res.ok) throw new Error(`Không lưu được tệp (${res.status})`);
  } else {
    const target = path.join(LOCAL_DIR, safe);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, { flag: 'wx' });
  }
  return `${PREFIX}${safe}`;
}

export type Delivery = { kind: 'redirect'; url: string } | { kind: 'content'; content: Buffer };

/** Lấy cách giao tệp SAU KHI đã kiểm tra quyền. `fileName` là tên khi tải về. */
export async function deliverPrivateFile(ref: string, fileName: string): Promise<Delivery> {
  const safe = safeObjectPath(ref.slice(PREFIX.length));
  const cfg = config();
  if (!cfg) return { kind: 'content', content: await fs.readFile(path.join(LOCAL_DIR, safe)) };
  const res = await fetch(`${cfg.url}/storage/v1/object/sign/${encodeURIComponent(cfg.bucket)}/${safe}`, {
    method: 'POST',
    headers: { ...cfg.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: SIGNED_SECONDS }),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Không tạo được liên kết tải (${res.status})`);
  const { signedURL } = (await res.json()) as { signedURL?: string };
  if (!signedURL?.startsWith('/object/sign/')) throw new Error('Liên kết tải không hợp lệ');
  const url = new URL(`${cfg.url}/storage/v1${signedURL}`);
  url.searchParams.set('download', fileName);
  return { kind: 'redirect', url: url.toString() };
}

export async function deletePrivateFile(ref: string): Promise<void> {
  const safe = safeObjectPath(ref.slice(PREFIX.length));
  const cfg = config();
  if (!cfg) return fs.rm(path.join(LOCAL_DIR, safe), { force: true });
  const res = await fetch(`${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${safe}`, { method: 'DELETE', headers: cfg.headers });
  if (!res.ok && res.status !== 404) throw new Error(`Không xoá được tệp (${res.status})`);
}
