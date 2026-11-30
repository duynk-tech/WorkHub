/**
 * Nạp demo có thể xoá dữ liệu và tạo tài khoản thử, nên mặc định bị tắt ở MỌI môi trường
 * (máy dev cũng có thể đang trỏ vào database thật). Muốn chạy phải chủ động bật, và không bao giờ chạy trên production.
 */
export function isDemoSeedAllowed(env: Record<string, string | undefined> = process.env): boolean {
  return env.ALLOW_DEMO_SEED === '1' && env.NODE_ENV !== 'production' && !env.VERCEL;
}

export function assertDemoSeedAllowed() {
  if (!isDemoSeedAllowed()) {
    throw new Error('Nạp dữ liệu demo đang bị tắt. Chỉ bật ALLOW_DEMO_SEED=1 khi chắc chắn DATABASE_URL trỏ tới database thử nghiệm.');
  }
}

/** Không có mật khẩu mặc định: mã nguồn công khai nên mật khẩu viết sẵn coi như đã lộ. */
export function requiredSeedPassword(name: 'SEED_ADMIN_PASSWORD' | 'SEED_DEMO_PASSWORD'): string {
  const value = process.env[name];
  if (!value || value.length < 12) throw new Error(`Cần đặt biến ${name} (ít nhất 12 ký tự) trước khi chạy seed`);
  return value;
}
