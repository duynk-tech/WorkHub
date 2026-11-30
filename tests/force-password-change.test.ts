import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: vi.fn(), load: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), cache: (fn: unknown) => fn }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));
vi.mock('@/server/auth/session', () => ({ readSessionCookie: h.session, touchSession: vi.fn() }));
vi.mock('@/server/auth/user-context', () => ({ loadUserContext: h.load }));

import { sha256 } from '@/lib/crypto';
import { getAuthContext, isPasswordChangePending, requireAuth, requireAuthForPasswordChange, requirePermission } from '@/server/auth/context';

const loaded = (mustChangePassword: boolean, isAdmin = false) => ({
  ctx: { userId: 1, isAdmin, permissions: new Set() }, passwordHash: 'hash', lockedUntil: null, mustChangePassword,
});

beforeEach(() => h.session.mockResolvedValue({
  id: 's1', userId: 1, credentialVersion: sha256('hash'), createdAt: new Date(), lastActiveAt: new Date(),
}));

describe('Bắt buộc đổi mật khẩu', () => {
  it('chặn mọi trang, API và action, kể cả với ADMIN', async () => {
    h.load.mockResolvedValue(loaded(true, true));
    expect(await getAuthContext()).toBeNull();
    await expect(requireAuth()).rejects.toThrow('REDIRECT /change-password');
    await expect(requirePermission('MENU_TASKS')).rejects.toThrow('REDIRECT /change-password');
    expect(await isPasswordChangePending()).toBe(true);
  });
  it('vẫn vào được trang đổi mật khẩu', async () => {
    h.load.mockResolvedValue(loaded(true));
    await expect(requireAuthForPasswordChange()).resolves.toMatchObject({ mustChangePassword: true });
  });
  it('đổi xong thì dùng bình thường', async () => {
    h.load.mockResolvedValue(loaded(false));
    expect(await getAuthContext()).toMatchObject({ userId: 1 });
  });
  it('phiên cấp theo mật khẩu cũ bị vô hiệu ở mọi nơi', async () => {
    h.load.mockResolvedValue({ ...loaded(true), passwordHash: 'hash-moi' });
    await expect(requireAuth()).rejects.toThrow('REDIRECT /login');
    await expect(requireAuthForPasswordChange()).rejects.toThrow('REDIRECT /login');
  });
});
