import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const dns = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock('node:dns/promises', () => ({ lookup: dns.lookup, default: { lookup: dns.lookup } }));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { middleware } from '@/middleware';
import { publicError } from '@/server/lib/public-error';
import { resolveWebhookTarget } from '@/server/security/outbound-http';
import { POST as cspReport } from '@/app/api/csp-report/route';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  dns.lookup.mockReset().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('Thông báo lỗi trả cho người dùng', () => {
  it('giữ lỗi nghiệp vụ và dòng đầu của lỗi nhập liệu', () => {
    expect(publicError(new Error('Không đủ tồn kho'), 'Lỗi')).toBe('Không đủ tồn kho');
    expect(publicError(z.object({ a: z.string({ error: 'Nhập tên' } as never) }).safeParse({ a: '' }).error ?? z.string().min(1, 'Nhập tên').safeParse('').error, 'Lỗi')).toBe('Nhập tên');
  });

  it.each([
    ['Prisma', new Prisma.PrismaClientKnownRequestError('column "passwordHash" of "User"', { code: 'P2002', clientVersion: 'x' })],
    ['mạng', Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' })],
    ['fetch', new Error('request failed', { cause: new Error('10.0.0.5') })],
    ['lập trình', new TypeError("Cannot read properties of undefined (reading 'secret')")],
    ['giá trị lạ', 'chuỗi bí mật'],
  ])('ẩn chi tiết lỗi %s, chỉ trả mã đối chiếu', (_n, error) => {
    expect(publicError(error, 'Lưu thất bại')).toMatch(/^Lưu thất bại \(mã lỗi [0-9a-f]{8}\)$/);
  });

  it('không nuốt lệnh chuyển về trang đăng nhập', () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/login;307;' });
    expect(() => publicError(redirect, 'Lỗi')).toThrow(redirect);
  });
});

describe('Địa chỉ webhook', () => {
  it.each([
    'http://example.com/x', 'ftp://example.com', 'https://user:pass@example.com', 'https://example.com:8443/x', 'khong-phai-url',
  ])('từ chối %s trước khi tra DNS', async (url) => {
    await expect(resolveWebhookTarget(url)).rejects.toThrow('URL webhook');
    expect(dns.lookup).not.toHaveBeenCalled();
  });

  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::',
  ])('từ chối tên miền trỏ về %s', async (address) => {
    dns.lookup.mockResolvedValue([{ address, family: address.includes(':') ? 6 : 4 }]);
    await expect(resolveWebhookTarget('https://example.com/hook')).rejects.toThrow('mạng nội bộ');
  });

  it('từ chối khi chỉ một trong nhiều địa chỉ là nội bộ', async () => {
    dns.lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.1', family: 4 }]);
    await expect(resolveWebhookTarget('https://example.com')).rejects.toThrow('mạng nội bộ');
  });

  it('nhận địa chỉ công khai và trả đúng IP để ghim kết nối', async () => {
    await expect(resolveWebhookTarget('https://example.com/hook')).resolves.toMatchObject({ address: { address: '93.184.216.34' } });
  });
});

describe('Giải mã secret', () => {
  it('đọc được dữ liệu cũ chưa mã hóa, kể cả khi có dấu chấm', () => {
    for (const plain of ['', 'secret-cu', 'v1.a.b.c']) expect(decryptSecret(plain)).toBe(plain);
  });

  it('sai khóa thì báo lỗi, không trả chuỗi mã hóa', () => {
    vi.stubEnv('APP_ENCRYPTION_KEY', 'a'.repeat(64));
    const enc = encryptSecret('khoa-that');
    expect(decryptSecret(enc)).toBe('khoa-that');
    vi.stubEnv('APP_ENCRYPTION_KEY', 'b'.repeat(64));
    expect(() => decryptSecret(enc)).toThrow('Không giải mã được dữ liệu');
  });

  it('khóa webhook dài nhất vẫn vừa cột 255 ký tự', () => {
    vi.stubEnv('APP_ENCRYPTION_KEY', 'a'.repeat(64));
    expect(encryptSecret('x'.repeat(128)).length).toBeLessThanOrEqual(255);
  });
});

describe('Middleware', () => {
  const run = (path: string, headers = {}) => middleware(new NextRequest(`https://workhub.test${path}`, { headers }));

  it.each(['/login', '/api/health', '/api/cron/outbox', '/api/mcp/oauth/token', '/3d', '/api/zalo/webhook'])('%s vẫn công khai', (p) =>
    expect(run(p).headers.get('location')).toBeNull());

  it.each(['/loginx', '/installer', '/api/healthz', '/api/mcp-admin', '/3dx', '/api/cronx/a'])('%s không được mở theo tiền tố', (p) =>
    expect(run(p).headers.get('location')).toContain('/login?next='));

  it('CSP chỉ báo cáo, mỗi yêu cầu một nonce mới, không dùng nonce người gọi gửi lên', () => {
    const nonces = [0, 1].map(() => {
      const res = run('/login', { 'x-nonce': 'gia-mao' });
      expect(res.headers.get('content-security-policy')).toBeNull();
      const nonce = res.headers.get('content-security-policy-report-only')!.match(/'nonce-([^']+)'/)![1];
      expect(res.headers.get('x-middleware-request-x-nonce')).toBe(nonce);
      return nonce;
    });
    expect(new Set([...nonces, 'gia-mao']).size).toBe(3);
  });
});

describe('Báo cáo CSP', () => {
  const send = (body: string) => cspReport(new NextRequest('https://workhub.test/api/csp-report', { method: 'POST', body }));

  it('chỉ ghi nguồn gốc và tên màn, không ghi đường dẫn hay tham số', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await send(JSON.stringify({ 'csp-report': { 'effective-directive': 'script-src\nGIA', 'blocked-uri': 'https://evil.test/a?token=BIMAT', 'document-uri': 'https://workhub.test/customers/42?q=BIMAT' } }));
    expect(warn).toHaveBeenCalledWith('[csp] script-srcGIA blocked=https://evil.test page=/customers');
  });

  it('dữ liệu hỏng hoặc quá lớn đều trả 204 và không ghi log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const body of ['', 'abc', '{}', 'x'.repeat(9000)]) expect((await send(body)).status).toBe(204);
    expect(warn).not.toHaveBeenCalled();
  });
});
