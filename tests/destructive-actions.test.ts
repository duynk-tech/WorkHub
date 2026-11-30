import { beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';

const h = vi.hoisted(() => ({
  ctx: { userId: 1, employeeId: 9, username: 'admin', isAdmin: true }, verify: vi.fn(), audit: vi.fn(), clean: vi.fn(), seed: vi.fn(), tx: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), unstable_cache: (f: unknown) => f }));
vi.mock('@/lib/prisma', () => ({ prisma: { $transaction: h.tx } }));
vi.mock('@/server/auth/context', () => ({ requireAuth: async () => h.ctx, requirePermission: async () => h.ctx, can: () => true }));
vi.mock('@/server/auth/reauth', () => ({ verifyOwnPassword: h.verify }));
vi.mock('@/server/lib/audit', () => ({ writeAudit: h.audit }));
vi.mock('../prisma/seed/index', () => ({ cleanBusinessData: h.clean, runFullDemoSeed: h.seed }));
vi.mock('@/server/modules/zalo/ai-agent', () => ({ runAiAgentTest: vi.fn() }));

import { clearAllBusinessDataAction, clearSalesAndPurchaseDocumentsAction, resetDemoDataAction } from '@/server/modules/settings/actions';
import { DESTRUCTIVE_PHRASES } from '@/lib/destructive';
import { isDemoSeedAllowed, requiredSeedPassword } from '../prisma/seed/guard';

const ok = { phrase: DESTRUCTIVE_PHRASES.CLEAR_ALL, password: 'bi-mat-cua-toi' };
const actions = () => h.audit.mock.calls.map(([e]) => e.action);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  h.ctx.isAdmin = true;
  h.verify.mockResolvedValue(true);
  h.audit.mockResolvedValue({});
});

describe('Xoá dữ liệu', () => {
  it('chỉ ADMIN, kể cả xoá chứng từ (trước đây chỉ cần quyền cấu hình)', async () => {
    h.ctx.isAdmin = false;
    expect((await clearAllBusinessDataAction(ok)).ok).toBe(false);
    expect((await clearSalesAndPurchaseDocumentsAction({ ...ok, phrase: DESTRUCTIVE_PHRASES.CLEAR_SALES })).ok).toBe(false);
    expect(h.clean).not.toHaveBeenCalled();
    expect(h.tx).not.toHaveBeenCalled();
  });

  it('sai hoặc thiếu câu xác nhận, dùng câu của thao tác khác: không chạy', async () => {
    for (const phrase of ['', 'xoa', DESTRUCTIVE_PHRASES.CLEAR_SALES]) expect((await clearAllBusinessDataAction({ ...ok, phrase })).ok).toBe(false);
    expect((await clearAllBusinessDataAction(undefined as never)).ok).toBe(false);
    expect(h.clean).not.toHaveBeenCalled();
    expect(h.verify).not.toHaveBeenCalled();
  });

  it('sai mật khẩu: không chạy và có ghi nhật ký', async () => {
    h.verify.mockResolvedValue(false);
    expect((await clearAllBusinessDataAction(ok)).ok).toBe(false);
    expect(h.clean).not.toHaveBeenCalled();
    expect(actions()).toEqual(['DESTRUCTIVE_DENIED']);
  });

  it('đúng hết thì chạy, ghi nhật ký trước và sau, không ghi mật khẩu', async () => {
    h.clean.mockImplementation(async () => { expect(actions()).toEqual(['DESTRUCTIVE_STARTED']); });
    expect((await clearAllBusinessDataAction(ok)).ok).toBe(true);
    expect(h.clean).toHaveBeenCalledWith(expect.anything(), 9);
    expect(actions()).toEqual(['DESTRUCTIVE_STARTED', 'DESTRUCTIVE_COMPLETED']);
    expect(JSON.stringify(h.audit.mock.calls)).not.toContain(ok.password);
  });

  it('không ghi được nhật ký thì không xoá', async () => {
    h.audit.mockRejectedValue(new Error('db'));
    await expect(clearAllBusinessDataAction(ok)).rejects.toThrow();
    expect(h.clean).not.toHaveBeenCalled();
  });

  it('lỗi giữa chừng: ghi thất bại và không lộ chi tiết', async () => {
    h.clean.mockRejectedValue(new Error('relation "Customer" at 10.0.0.1'));
    const r = await clearAllBusinessDataAction(ok);
    expect(r.ok).toBe(false);
    expect(r.message).not.toContain('Customer');
    expect(actions()).toEqual(['DESTRUCTIVE_STARTED', 'DESTRUCTIVE_FAILED']);
  });
});

describe('Nạp demo và mật khẩu khởi tạo', () => {
  it('mặc định tắt; không bao giờ chạy trên production hay Vercel', async () => {
    expect(isDemoSeedAllowed({})).toBe(false);
    expect(isDemoSeedAllowed({ NODE_ENV: 'development' })).toBe(false);
    expect(isDemoSeedAllowed({ ALLOW_DEMO_SEED: '1', NODE_ENV: 'production' })).toBe(false);
    expect(isDemoSeedAllowed({ ALLOW_DEMO_SEED: '1', VERCEL: '1' })).toBe(false);
    expect(isDemoSeedAllowed({ ALLOW_DEMO_SEED: '1', NODE_ENV: 'development' })).toBe(true);
    expect((await resetDemoDataAction({ clean: true }, { ...ok, phrase: DESTRUCTIVE_PHRASES.DEMO_CLEAN })).ok).toBe(false);
    expect(h.seed).not.toHaveBeenCalled();
  });

  it('thiếu hoặc mật khẩu seed ngắn thì dừng', () => {
    vi.stubEnv('SEED_ADMIN_PASSWORD', '');
    expect(() => requiredSeedPassword('SEED_ADMIN_PASSWORD')).toThrow();
    vi.stubEnv('SEED_ADMIN_PASSWORD', 'ngan');
    expect(() => requiredSeedPassword('SEED_ADMIN_PASSWORD')).toThrow();
    vi.unstubAllEnvs();
  });

  it('mã nguồn chạy được không còn mật khẩu viết sẵn hay lệnh chấp nhận mất dữ liệu', () => {
    const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src', 'prisma', 'scripts', 'package.json'], { encoding: 'utf8' }).trim().split('\n');
    let hits = '';
    try {
      hits = execFileSync('grep', ['-lE', '(Workhub|Admin)@123|--accept-data-loss', ...files], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (e) {
      hits = (e as { stdout?: string }).stdout ?? '';
    }
    expect(hits).toBe('');
  });
});
