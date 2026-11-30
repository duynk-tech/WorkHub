import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/server/auth/context';

const h = vi.hoisted(() => ({
  ctx: null as unknown as AuthContext,
  verify: vi.fn(),
  assertManage: vi.fn(),
  totpDelete: vi.fn(),
  codesDelete: vi.fn(),
  revoke: vi.fn(),
  audit: vi.fn(),
  notify: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/server/auth/context', () => ({
  requirePermission: async (code: string) => {
    if (!h.ctx.isAdmin && !h.ctx.permissions.has(code)) throw new Error('forbidden');
    return h.ctx;
  },
}));
vi.mock('@/server/auth/reauth', () => ({ verifyOwnPassword: h.verify }));
vi.mock('@/server/auth/session-store', () => ({ revokeUserSessions: h.revoke }));
vi.mock('@/server/lib/audit', () => ({ writeAudit: h.audit }));
vi.mock('@/server/modules/notify/service', () => ({ notify: h.notify }));
vi.mock('@/server/auth/password', () => ({ hashPassword: vi.fn(), checkPasswordStrength: vi.fn() }));
vi.mock('@/server/auth/scope', () => ({ canTouchEmployee: vi.fn() }));
vi.mock('@/server/modules/org/employee-service', () => ({ saveEmployeeAs: vi.fn() }));
vi.mock('@/server/auth/privilege', async (orig) => {
  const real = await orig<typeof import('@/server/auth/privilege')>();
  const tx = { userTotp: { deleteMany: h.totpDelete }, userRecoveryCode: { deleteMany: h.codesDelete } };
  return {
    ...real,
    loadActorScope: async () => ({ employeeIds: null, departmentIds: null }),
    assertCanManageUser: h.assertManage,
    withPrivilegeLock: (run: (t: typeof tx) => Promise<unknown>) => run(tx),
  };
});

import { resetUserTwoFactorAction } from '@/server/modules/org/employee-actions';
import { PrivilegeError } from '@/server/auth/privilege';

const actor = (permissions: string[]) => ({ userId: 1, fullName: 'Quản trị', isAdmin: false, permissions: new Set(permissions) }) as AuthContext;

beforeEach(() => {
  vi.clearAllMocks();
  h.ctx = actor(['FEATURE_ACCOUNT_RESET_PASSWORD']);
  h.verify.mockResolvedValue(true);
  h.assertManage.mockResolvedValue({ id: 7, employeeId: 70, username: 'nv7' });
  h.notify.mockResolvedValue(1);
  h.totpDelete.mockResolvedValue({ count: 1 });
  h.codesDelete.mockResolvedValue({ count: 10 });
});

describe('quản trị viên gỡ xác thực 2 lớp cho người khác', () => {
  it('xoá khoá và mã dự phòng, đăng xuất mọi thiết bị, ghi nhật ký', async () => {
    const res = await resetUserTwoFactorAction(7, 'mat-khau-cua-toi');
    expect(res.ok).toBe(true);
    expect(h.verify).toHaveBeenCalledWith(h.ctx, 'mat-khau-cua-toi');
    expect(h.totpDelete).toHaveBeenCalledWith({ where: { userId: 7 } });
    expect(h.codesDelete).toHaveBeenCalledWith({ where: { userId: 7 } });
    expect(h.revoke).toHaveBeenCalledWith(7, expect.anything());
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ actorId: 1, entityId: '7', action: 'RESET_2FA' }), expect.anything());
    expect(h.notify).toHaveBeenCalledWith(expect.objectContaining({ templateCode: 'TWO_FACTOR_RESET', employeeIds: [70], linkPath: '/profile?tab=security' }));
  });

  it('gửi thông báo lỗi vẫn báo gỡ thành công (thao tác đã xong)', async () => {
    h.notify.mockRejectedValue(new Error('smtp down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await resetUserTwoFactorAction(7, 'x');
    expect(res.ok).toBe(true);
  });

  it('thiếu quyền thì không làm gì', async () => {
    h.ctx = actor(['FEATURE_ACCOUNT_MANAGE']);
    await expect(resetUserTwoFactorAction(7, 'x')).rejects.toThrow('forbidden');
    expect(h.totpDelete).not.toHaveBeenCalled();
  });

  it('sai mật khẩu của người thao tác thì không gỡ', async () => {
    h.verify.mockResolvedValue(false);
    const res = await resetUserTwoFactorAction(7, 'sai');
    expect(res).toEqual({ ok: false, message: 'Mật khẩu của bạn không đúng' });
    expect(h.totpDelete).not.toHaveBeenCalled();
  });

  it('không gỡ được 2 lớp của chính mình ở đây', async () => {
    const res = await resetUserTwoFactorAction(1, 'x');
    expect(res.ok).toBe(false);
    expect(h.verify).not.toHaveBeenCalled();
  });

  it('không có quyền với tài khoản đích (vd. tài khoản quản trị) thì báo lỗi, không xoá', async () => {
    h.assertManage.mockRejectedValue(new PrivilegeError('Chỉ quản trị viên được thao tác với tài khoản quản trị'));
    const res = await resetUserTwoFactorAction(7, 'x');
    expect(res).toEqual({ ok: false, message: 'Chỉ quản trị viên được thao tác với tài khoản quản trị' });
    expect(h.totpDelete).not.toHaveBeenCalled();
  });

  it('tài khoản chưa bật 2 lớp: báo rõ, không đăng xuất ai', async () => {
    h.totpDelete.mockResolvedValue({ count: 0 });
    const res = await resetUserTwoFactorAction(7, 'x');
    expect(res).toEqual({ ok: false, message: 'Tài khoản này chưa bật xác thực 2 lớp' });
    expect(h.revoke).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
    expect(h.notify).not.toHaveBeenCalled();
  });
});
