import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { userId: number; secretEnc: string; confirmedAt: Date | null; lastStep: number };
const h = vi.hoisted(() => ({
  totp: null as Row | null, codes: [] as { userId: number; codeHash: string; usedAt: Date | null }[],
  sessions: [] as Record<string, unknown>[], jar: new Map<string, string>(), load: vi.fn(),
}));

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), cache: (fn: unknown) => fn }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (k: string) => (h.jar.has(k) ? { value: h.jar.get(k) } : undefined), set: (k: string, v: string) => { h.jar.set(k, v); }, delete: (k: string) => { h.jar.delete(k); } }),
  headers: async () => ({ get: () => null }),
}));
vi.mock('@/server/auth/user-context', () => ({ loadUserContext: h.load }));
// Database giả: mỗi updateMany kiểm tra điều kiện và ghi trong một bước, như một câu UPDATE
vi.mock('@/lib/prisma', () => ({
  prisma: {
    userTotp: {
      findUnique: async () => (h.totp ? { ...h.totp } : null),
      updateMany: async ({ where, data }: { where: { secretEnc: string; lastStep: { lt: number } }; data: { lastStep: number } }) => {
        if (!h.totp?.confirmedAt || h.totp.secretEnc !== where.secretEnc || !(h.totp.lastStep < where.lastStep.lt)) return { count: 0 };
        h.totp.lastStep = data.lastStep;
        return { count: 1 };
      },
    },
    userRecoveryCode: {
      updateMany: async ({ where, data }: { where: { userId: number; codeHash: string }; data: { usedAt: Date } }) => {
        const row = h.codes.find((c) => c.userId === where.userId && c.codeHash === where.codeHash && !c.usedAt);
        if (!row) return { count: 0 };
        row.usedAt = data.usedAt;
        return { count: 1 };
      },
    },
    userSession: {
      create: async ({ data }: { data: Record<string, unknown> }) => { h.sessions.push({ id: `s${h.sessions.length}`, revokedAt: null, ...data }); },
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        h.sessions.find((s) => s.tokenHash === where.tokenHash && s.mfaPending === where.mfaPending && !s.revokedAt && (s.expiresAt as Date) > new Date()) ?? null,
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const row = h.sessions.find((s) => s.id === where.id && (where.mfaPending === undefined || s.mfaPending === where.mfaPending) && !s.revokedAt);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
  },
}));

import { decryptSecretStrict, encryptSecret, sha256 } from '@/lib/crypto';
import { base32Decode, base32Encode, matchTotp, newTotpSecret, totpCode, totpStep, totpUri } from '@/lib/totp';
import { getAuthContext, loadPendingLogin, requireAuth } from '@/server/auth/context';
import { createSessionCookie, finishPendingSession } from '@/server/auth/session';
import { RECOVERY_CODE_COUNT, consumeSecondFactor, newRecoveryCodes, replaceRecoveryCodes } from '@/server/auth/two-factor';

beforeEach(() => {
  vi.stubEnv('APP_ENCRYPTION_KEY', 'a'.repeat(64));
  h.totp = null; h.codes = []; h.sessions = []; h.jar.clear();
  h.load.mockResolvedValue({ ctx: { userId: 1, username: 'a', isAdmin: true, permissions: new Set() }, passwordHash: 'hash', lockedUntil: null, mustChangePassword: false });
});

describe('TOTP', () => {
  const rfc = base32Encode(Buffer.from('12345678901234567890'));
  it.each([[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']])(
    'khớp mã mẫu RFC 6238 tại giây %i', (sec, code) => expect(totpCode(rfc, totpStep(sec * 1000))).toBe(code));

  it('mã hóa base32 hai chiều', () => {
    const secret = newTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
  });

  it('chỉ lệch tối đa 30 giây, không nhận mã cũ hay sai dạng', () => {
    const now = 1_700_000_000_000, step = totpStep(now);
    for (const d of [-1, 0, 1]) expect(matchTotp(rfc, totpCode(rfc, step + d), 0, now)).toBe(step + d);
    for (const d of [-2, 2]) expect(matchTotp(rfc, totpCode(rfc, step + d), 0, now)).toBeNull();
    expect(matchTotp(rfc, totpCode(rfc, step), step, now)).toBeNull();
    for (const bad of ['', '12345', '1234567', 'abcdef']) expect(matchTotp(rfc, bad, 0, now)).toBeNull();
  });

  it('đường dẫn QR luôn vừa mã QR, kể cả tên dài có dấu', async () => {
    const { createQrMatrix } = await import('@/lib/qrcode');
    const uri = totpUri(newTotpSecret(), 'đ'.repeat(64), 'Công ty Cổ phần Thương mại & Dịch vụ Kỹ thuật Việt Nam');
    expect(uri).toContain('issuer=Cong%20ty%20Co%20phan');
    expect(() => createQrMatrix(uri)).not.toThrow();
  });
});

describe('Mã chỉ dùng được một lần', () => {
  const enable = (confirmed = true) => {
    const secret = newTotpSecret();
    h.totp = { userId: 1, secretEnc: encryptSecret(secret), confirmedAt: confirmed ? new Date() : null, lastStep: 0 };
    return totpCode(secret, totpStep());
  };

  it('cùng một mã 6 số gửi 10 lần cùng lúc: chỉ một lần được nhận', async () => {
    const code = enable();
    const results = await Promise.all(Array.from({ length: 10 }, () => consumeSecondFactor(1, code)));
    expect(results.filter(Boolean)).toEqual(['totp']);
    expect(await consumeSecondFactor(1, code)).toBeNull();
  });

  it('khóa chưa xác nhận thì không có hiệu lực', async () => expect(await consumeSecondFactor(1, enable(false))).toBeNull());

  it('mã dự phòng: chỉ lưu bản băm, dùng một lần, không dùng được cho người khác', async () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(RECOVERY_CODE_COUNT);
    await replaceRecoveryCodes({ userRecoveryCode: { deleteMany: async () => {}, createMany: async ({ data }: { data: { userId: number; codeHash: string }[] }) => { h.codes = data.map((d) => ({ ...d, usedAt: null })); } } } as never, 1, codes);
    expect(JSON.stringify(h.codes)).not.toContain(codes[0]);
    expect(await consumeSecondFactor(2, codes[0])).toBeNull();
    const typed = codes[0].toLowerCase().replace(/-/g, ' ');
    const results = await Promise.all([1, 2, 3].map(() => consumeSecondFactor(1, typed)));
    expect(results.filter(Boolean)).toEqual(['recovery']);
  });

  it.each([null, undefined, 123, '', 'x'.repeat(41)])('từ chối dữ liệu lạ: %s', async (v) => expect(await consumeSecondFactor(1, v)).toBeNull());

  it('không giải mã được khóa thì báo lỗi, không trả chuỗi mã hóa', () => {
    const enc = encryptSecret('bi-mat');
    expect(decryptSecretStrict(enc)).toBe('bi-mat');
    vi.stubEnv('APP_ENCRYPTION_KEY', 'b'.repeat(64));
    expect(() => decryptSecretStrict(enc)).toThrow();
    expect(() => decryptSecretStrict('chua-ma-hoa')).toThrow();
  });
});

describe('Phiên chờ nhập mã', () => {
  const credentials = { userId: 1, username: 'a', credentialVersion: sha256('hash') };

  it('không dùng được như phiên thật, kể cả với ADMIN', async () => {
    await createSessionCookie(credentials, { mfaPending: true });
    expect(await getAuthContext()).toBeNull();
    await expect(requireAuth()).rejects.toThrow('REDIRECT /login');
    expect(await loadPendingLogin()).toMatchObject({ ctx: { userId: 1 } });
    expect((h.sessions[0].expiresAt as Date).getTime() - Date.now()).toBeLessThanOrEqual(10 * 60_000);
  });

  it('phiên thật không được coi là phiên chờ', async () => {
    await createSessionCookie(credentials);
    expect(await getAuthContext()).toMatchObject({ userId: 1 });
    expect(await loadPendingLogin()).toBeNull();
  });

  it('chỉ đổi được một lần, và hỏng khi mật khẩu đã đổi', async () => {
    await createSessionCookie(credentials, { mfaPending: true });
    h.load.mockResolvedValueOnce({ ctx: { userId: 1 }, passwordHash: 'hash-moi', lockedUntil: null });
    expect(await loadPendingLogin()).toBeNull();
    const results = await Promise.all([1, 2, 3].map(() => finishPendingSession('s0')));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await loadPendingLogin()).toBeNull();
  });
});
