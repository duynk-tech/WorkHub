/**
 * IP của người gọi. Trên Vercel chỉ tin header do Vercel ghi, vì x-forwarded-for có thể bị giả.
 * Ngoài Vercel, giá trị chỉ dùng để ghi nhật ký (xem trustedClientIp).
 */
export function clientIp(headers: Pick<Headers, 'get'>): string | null {
  const first = (name: string) => headers.get(name)?.split(',')[0]?.trim().slice(0, 64) || null;
  return process.env.VERCEL ? first('x-vercel-forwarded-for') ?? first('x-real-ip') : first('x-forwarded-for');
}

/** IP đủ tin cậy để giới hạn lượt thử; không có thì trả null, khi đó chỉ giới hạn theo tài khoản. */
export function trustedClientIp(headers: Pick<Headers, 'get'>): string | null {
  return process.env.VERCEL ? clientIp(headers) : null;
}
