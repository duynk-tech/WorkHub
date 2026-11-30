import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** TOTP theo RFC 6238: SHA-1, 6 số, 30 giây — định dạng mọi ứng dụng xác thực phổ biến đều hỗ trợ. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;

export function base32Encode(bytes: Uint8Array): string {
  let out = '', value = 0, bits = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
      value &= (1 << bits) - 1;
    }
  }
  return bits ? out + ALPHABET[(value << (5 - bits)) & 31] : out;
}

export function base32Decode(text: string): Buffer {
  const out: number[] = [];
  let value = 0, bits = 0;
  for (const ch of text.toUpperCase().replace(/[\s=]/g, '')) {
    const index = ALPHABET.indexOf(ch);
    if (index < 0) throw new Error('Khóa TOTP không hợp lệ');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
      value &= (1 << bits) - 1;
    }
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(randomBytes(20));
export const totpStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/**
 * Trả về bước thời gian khớp với mã, hoặc null. Cho lệch tối đa một bước (30 giây).
 * Chỉ nhận bước lớn hơn `lastStep`, nên mã đã dùng không dùng lại được.
 */
export function matchTotp(secret: string, code: string, lastStep: number, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = totpStep(now);
  let matched: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    const same = timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code));
    if (same && step > lastStep && matched === null) matched = step;
  }
  return matched;
}

/** Tên ngắn, không dấu: mỗi chữ có dấu chiếm tới 9 ký tự trong đường dẫn, làm mã QR quá dày để quét. */
const shortName = (text: string, max: number) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w .-]/g, '').trim().slice(0, max).trim();

export function totpUri(secret: string, accountName: string, issuerName: string): string {
  const account = shortName(accountName, 32) || 'user';
  const issuer = shortName(issuerName, 20) || 'WorkHub';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
}
