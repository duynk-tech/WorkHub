import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  jar: new Map<string, string>(), headers: new Map<string, string>(),
  session: { create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() }, load: vi.fn(),
}));
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), cache: (fn: unknown) => fn }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (k: string) => (h.jar.has(k) ? { value: h.jar.get(k) } : undefined),
    set: (k: string, v: string) => { h.jar.set(k, v); }, delete: (k: string) => { h.jar.delete(k); },
  }),
  headers: async () => ({ get: (k: string) => h.headers.get(k) ?? null }),
}));
vi.mock('@/lib/prisma', () => ({ prisma: { userSession: h.session } }));
vi.mock('@/server/auth/user-context', () => ({ loadUserContext: h.load }));

import { sha256 } from '@/lib/crypto';
import { clientIp, trustedClientIp } from '@/lib/client-ip';
import { getAuthContext } from '@/server/auth/context';
import { checkPasswordStrength } from '@/server/auth/password';
import { createSessionCookie, destroySessionCookie, readSessionCookie, SESSION_COOKIE_NAME as COOKIE } from '@/server/auth/session';
import { isPrivileged, isSessionExpired, PASSIVE_HEADER } from '@/server/auth/session-policy';

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms);

beforeEach(() => {
  h.jar.clear(); h.headers.clear();
  for (const fn of Object.values(h.session)) fn.mockReset();
  h.session.updateMany.mockResolvedValue({ count: 1 });
});

describe('Token phiên', () => {
  it('database chỉ nhận bản băm của token', async () => {
    await createSessionCookie({ userId: 1, username: 'a', credentialVersion: 'v' });
    const token = h.jar.get(COOKIE)!;
    const { data } = h.session.create.mock.calls[0][0];
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(data.tokenHash).toBe(sha256(token));
    expect(JSON.stringify(data)).not.toContain(token);
  });

  it('từ chối cookie kiểu cũ hoặc sai dạng mà không truy vấn database', async () => {
    h.jar.set(COOKIE, 'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOjF9.sig');
    expect(await readSessionCookie()).toBeNull();
    expect(h.session.findFirst).not.toHaveBeenCalled();
  });

  it('chỉ nhận phiên chưa thu hồi và chưa hết hạn', async () => {
    h.jar.set(COOKIE, 'a'.repeat(43));
    await readSessionCookie();
    expect(h.session.findFirst.mock.calls[0][0].where).toMatchObject({ tokenHash: sha256('a'.repeat(43)), revokedAt: null, expiresAt: { gt: expect.any(Date) } });
  });

  it('đăng xuất thu hồi phiên trên máy chủ, không chỉ xoá cookie', async () => {
    h.jar.set(COOKIE, 'b'.repeat(43));
    await destroySessionCookie();
    expect(h.session.updateMany).toHaveBeenCalledWith({ where: { tokenHash: sha256('b'.repeat(43)), revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(h.jar.has(COOKIE)).toBe(false);
  });
});

describe('Thời hạn phiên', () => {
  const s = (created: number, active: number) => ({ createdAt: ago(created), lastActiveAt: ago(active) });
  it.each([
    ['thường, nghỉ 7 giờ', s(24 * HOUR, 7 * HOUR), false, false],
    ['thường, nghỉ 8 giờ', s(24 * HOUR, 8 * HOUR), false, true],
    ['thường, quá 7 ngày dù đang dùng', s(168 * HOUR, 0), false, true],
    ['quyền cao, nghỉ 59 phút', s(2 * HOUR, 59 * 60_000), true, false],
    ['quyền cao, nghỉ 1 giờ', s(2 * HOUR, HOUR), true, true],
    ['quyền cao, quá 12 giờ dù đang dùng', s(12 * HOUR, 0), true, true],
  ])('%s', (_n, session, privileged, expired) => expect(isSessionExpired(session, privileged)).toBe(expired));

  it('nhận đúng người có quyền cao', () => {
    expect(isPrivileged({ isAdmin: true, permissions: new Set() })).toBe(true);
    expect(isPrivileged({ isAdmin: false, permissions: new Set(['FEATURE_ROLE_MANAGE']) })).toBe(true);
    expect(isPrivileged({ isAdmin: false, permissions: new Set(['MENU_TASKS']) })).toBe(false);
  });
});

describe('Xác thực và ghi nhận hoạt động', () => {
  const login = (active: number, isAdmin = false) => {
    h.jar.set(COOKIE, 'c'.repeat(43));
    h.session.findFirst.mockResolvedValue({ id: 's1', userId: 1, credentialVersion: sha256('hash'), createdAt: ago(active), lastActiveAt: ago(active) });
    h.load.mockResolvedValue({ ctx: { userId: 1, isAdmin, permissions: new Set() }, passwordHash: 'hash', lockedUntil: null, mustChangePassword: false });
  };

  it('ADMIN hết phiên sau 1 giờ, người thường thì chưa; phiên hết hạn không được gia hạn', async () => {
    login(2 * HOUR, true);
    expect(await getAuthContext()).toBeNull();
    expect(h.session.updateMany).not.toHaveBeenCalled();
    login(2 * HOUR);
    expect(await getAuthContext()).toMatchObject({ userId: 1 });
    expect(h.session.updateMany).toHaveBeenCalledTimes(1);
  });

  it('chuông thông báo và tải trước trang không kéo dài phiên', async () => {
    for (const [k, v] of [[PASSIVE_HEADER, '1'], ['next-router-prefetch', '1'], ['purpose', 'prefetch']]) {
      h.headers.clear(); h.headers.set(k, v);
      login(5 * 60_000);
      expect(await getAuthContext()).not.toBeNull();
    }
    expect(h.session.updateMany).not.toHaveBeenCalled();
  });

  it('đổi mật khẩu làm mất hiệu lực phiên cũ', async () => {
    login(0);
    h.load.mockResolvedValue({ ...(await h.load()), passwordHash: 'hash-moi' });
    expect(await getAuthContext()).toBeNull();
  });
});

describe('IP và mật khẩu', () => {
  const hdr = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
  it('trên Vercel bỏ qua x-forwarded-for do người gọi tự gửi', () => {
    vi.stubEnv('VERCEL', '1');
    expect(clientIp(hdr({ 'x-forwarded-for': '1.1.1.1', 'x-vercel-forwarded-for': '9.9.9.9' }))).toBe('9.9.9.9');
    expect(clientIp(hdr({ 'x-forwarded-for': '1.1.1.1' }))).toBeNull();
    vi.stubEnv('VERCEL', '');
    expect(trustedClientIp(hdr({ 'x-forwarded-for': '1.1.1.1' }))).toBeNull();
    vi.unstubAllEnvs();
  });

  it.each(['Workhub@123', 'Workhub@12345', 'Admin@1234567', 'Password12345', 'aaaaaaaaaaa1', 'ngan1', 'khongcochuso'])('từ chối "%s"', (p) =>
    expect(checkPasswordStrength(p).ok).toBe(false));
  it.each(['traidatxoay2026quanh', 'Mua-he-Da-Lat-77', 'adminton-cauvong-58'])('chấp nhận "%s"', (p) =>
    expect(checkPasswordStrength(p).ok).toBe(true));
});
