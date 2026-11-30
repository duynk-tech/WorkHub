'use server';

import { publicError } from '@/server/lib/public-error';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/server/auth/context';
import { canTouchEmployee } from '@/server/auth/scope';
import { hashPassword, checkPasswordStrength } from '@/server/auth/password';
import { saveEmployeeAs, type EmployeeInput } from './employee-service';
import {
  PrivilegeError, assertAdminRemains, assertCanGrantRoles, assertCanManageUser, loadActorScope, privilegeMessage, withPrivilegeLock,
} from '@/server/auth/privilege';
import { revokeUserSessions } from '@/server/auth/session-store';
import { verifyOwnPassword } from '@/server/auth/reauth';
import { writeAudit } from '@/server/lib/audit';
import { notify } from '@/server/modules/notify/service';
import { TZ } from '@/lib/date';

export interface Result { ok: boolean; message: string }

const schema = z.object({
  code: z.string().min(1, 'Nhập mã nhân sự').max(64),
  fullName: z.string().min(1, 'Nhập họ tên').max(191),
  email: z.string().email('Email không hợp lệ').or(z.literal('')).nullable(),
  phone: z.string().max(32).or(z.literal('')).nullable(),
  departmentId: z.number().int().nullable(),
  positionId: z.number().int().nullable(),
  managerId: z.number().int().nullable(),
  workShiftId: z.number().int().nullable(),
  employmentType: z.string(),
  status: z.string(),
  gender: z.string().nullable().or(z.literal('')),
  dateOfBirth: z.string().nullable().or(z.literal('')),
  joinDate: z.string().nullable().or(z.literal('')),
  note: z.string().nullable().or(z.literal('')),
});

export async function saveEmployeeAction(id: number | null, raw: unknown): Promise<Result> {
  const ctx = await requirePermission('FEATURE_EMPLOYEE_MANAGE');
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ' };

  if (id && !(await canTouchEmployee(ctx, id))) {
    return { ok: false, message: 'Nhân sự nằm ngoài phạm vi dữ liệu của bạn' };
  }

  try {
    const input = parsed.data as EmployeeInput;
    const result = await saveEmployeeAs(ctx, id, input);
    await writeAudit({
        actorId: ctx.userId, entityType: 'Employee', entityId: String(result.id),
        action: id ? 'UPDATE' : 'CREATE', diff: input as never,
      });
    revalidatePath('/employees');
    revalidatePath('/departments');
    return { ok: true, message: id ? 'Đã cập nhật hồ sơ nhân sự' : 'Đã thêm nhân sự mới' };
  } catch (e) {
    return { ok: false, message: publicError(e, 'Lưu nhân sự thất bại') };
  }
}

const accountSchema = z.object({
  employeeId: z.number().int(),
  username: z.string().min(3, 'Tên đăng nhập tối thiểu 3 ký tự').max(64).regex(/^[a-zA-Z0-9._-]+$/, 'Tên đăng nhập chỉ gồm chữ, số và . _ -'),
  password: z.string().min(12, 'Mật khẩu tối thiểu 12 ký tự'),
  roleIds: z.array(z.number().int()).min(1, 'Chọn ít nhất một vai trò'),
  mustChangePassword: z.boolean().default(true),
});

export async function createAccountAction(raw: unknown): Promise<Result> {
  const ctx = await requirePermission('FEATURE_ACCOUNT_MANAGE');
  const parsed = accountSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ' };

  const { employeeId, username, password, roleIds, mustChangePassword } = parsed.data;
  const strength = checkPasswordStrength(password);
  if (!strength.ok) return { ok: false, message: strength.message! };

  const passwordHash = await hashPassword(password);
  const scope = await loadActorScope(ctx);
  try {
    await withPrivilegeLock(async (tx) => {
      await assertCanGrantRoles(tx, ctx, scope, employeeId, roleIds);
      if (await tx.user.findFirst({ where: { username: { equals: username, mode: 'insensitive' } }, select: { id: true } })) {
        throw new PrivilegeError(`Tên đăng nhập "${username}" đã tồn tại`);
      }
      if (await tx.user.findUnique({ where: { employeeId }, select: { id: true } })) throw new PrivilegeError('Nhân sự này đã có tài khoản');
      const user = await tx.user.create({
        data: {
          employeeId, username, passwordHash, mustChangePassword,
          roles: { create: Array.from(new Set(roleIds)).map((roleId) => ({ roleId })) },
        },
      });
      await writeAudit({ actorId: ctx.userId, entityType: 'User', entityId: String(user.id), action: 'CREATE_ACCOUNT', diff: { username, roleIds } as never }, tx);
    });
  } catch (e) {
    return { ok: false, message: privilegeMessage(e, 'Không tạo được tài khoản, vui lòng thử lại') };
  }

  revalidatePath('/employees');
  revalidatePath('/settings/accounts');
  return { ok: true, message: `Đã tạo tài khoản "${username}"` };
}

export async function updateAccountRolesAction(userId: number, roleIds: number[]): Promise<Result> {
  const ctx = await requirePermission('FEATURE_ACCOUNT_MANAGE');
  if (roleIds.length === 0) return { ok: false, message: 'Tài khoản phải có ít nhất một vai trò' };

  if (userId === ctx.userId && !ctx.isAdmin) return { ok: false, message: 'Bạn không được tự đổi vai trò của mình' };

  const scope = await loadActorScope(ctx);
  try {
    await withPrivilegeLock(async (tx) => {
      const target = await assertCanManageUser(tx, ctx, scope, userId);
      const granted = await assertCanGrantRoles(tx, ctx, scope, target.employeeId, roleIds);
      if (userId === ctx.userId && !granted.some((r) => r.code === 'ADMIN')) {
        throw new PrivilegeError('Không thể tự gỡ vai trò quản trị của chính bạn');
      }
      const before = target.roles.map((r) => r.roleId);
      await tx.userRole.deleteMany({ where: { userId } });
      await tx.userRole.createMany({ data: Array.from(new Set(roleIds)).map((roleId) => ({ userId, roleId })) });
      await assertAdminRemains(tx);
      // Đổi quyền thì đăng nhập lại; giữ phiên của chính người đang thao tác
      if (userId !== ctx.userId) await revokeUserSessions(userId, tx);
      await writeAudit({ actorId: ctx.userId, entityType: 'User', entityId: String(userId), action: 'UPDATE_ROLES', diff: { before, roleIds } as never }, tx);
    });
  } catch (e) {
    return { ok: false, message: privilegeMessage(e, 'Không cập nhật được vai trò, vui lòng thử lại') };
  }

  revalidatePath('/settings/accounts');
  return { ok: true, message: 'Đã cập nhật vai trò' };
}

export async function toggleAccountActiveAction(userId: number, isActive: boolean): Promise<Result> {
  const ctx = await requirePermission('FEATURE_ACCOUNT_MANAGE');
  if (userId === ctx.userId && !isActive) return { ok: false, message: 'Không thể tự vô hiệu hóa tài khoản của bạn' };

  const scope = await loadActorScope(ctx);
  try {
    await withPrivilegeLock(async (tx) => {
      await assertCanManageUser(tx, ctx, scope, userId);
      await tx.user.update({ where: { id: userId }, data: { isActive, failedAttempts: 0, lockedUntil: null } });
      await assertAdminRemains(tx);
      // Thu hồi luôn, để phiên cũ không sống lại khi mở lại tài khoản
      if (!isActive) await revokeUserSessions(userId, tx);
      await writeAudit({ actorId: ctx.userId, entityType: 'User', entityId: String(userId), action: isActive ? 'ENABLE' : 'DISABLE' }, tx);
    });
  } catch (e) {
    return { ok: false, message: privilegeMessage(e, 'Không cập nhật được tài khoản, vui lòng thử lại') };
  }

  revalidatePath('/settings/accounts');
  return { ok: true, message: isActive ? 'Đã kích hoạt tài khoản' : 'Đã vô hiệu hóa tài khoản' };
}

export async function resetPasswordAction(userId: number, newPassword: string): Promise<Result> {
  const ctx = await requirePermission('FEATURE_ACCOUNT_RESET_PASSWORD');
  const strength = checkPasswordStrength(newPassword);
  if (!strength.ok) return { ok: false, message: strength.message! };

  // Đổi mật khẩu của mình phải qua trang Hồ sơ, nơi bắt nhập mật khẩu hiện tại
  if (userId === ctx.userId) return { ok: false, message: 'Hãy đổi mật khẩu của bạn trong trang Hồ sơ' };

  const passwordHash = await hashPassword(newPassword);
  const scope = await loadActorScope(ctx);
  try {
    await withPrivilegeLock(async (tx) => {
      await assertCanManageUser(tx, ctx, scope, userId);
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash, mustChangePassword: true, failedAttempts: 0, lockedUntil: null },
      });
      await revokeUserSessions(userId, tx);
      await writeAudit({ actorId: ctx.userId, entityType: 'User', entityId: String(userId), action: 'RESET_PASSWORD' }, tx);
    });
  } catch (e) {
    return { ok: false, message: privilegeMessage(e, 'Không đặt lại được mật khẩu, vui lòng thử lại') };
  }

  revalidatePath('/settings/accounts');
  return { ok: true, message: 'Đã đặt lại mật khẩu, người dùng phải đổi ở lần đăng nhập tới' };
}

/**
 * Gỡ xác thực 2 lớp cho người mất điện thoại và mã dự phòng. Gộp với đặt lại mật khẩu là đủ để chiếm
 * tài khoản, nên người thao tác phải nhập lại mật khẩu của chính mình (phiên bị lấy cắp không làm được).
 * Thu hồi mọi phiên của người đó; họ đăng nhập lại bằng mật khẩu rồi tự bật lại 2 lớp.
 */
export async function resetUserTwoFactorAction(userId: number, actorPassword: string): Promise<Result> {
  const ctx = await requirePermission('FEATURE_ACCOUNT_RESET_PASSWORD');
  if (!Number.isInteger(userId)) return { ok: false, message: 'Tài khoản không hợp lệ' };
  // Tắt 2 lớp của mình phải qua trang Hồ sơ, nơi bắt nhập cả mã đang dùng
  if (userId === ctx.userId) return { ok: false, message: 'Hãy tắt xác thực 2 lớp của bạn trong trang Hồ sơ' };
  if (!await verifyOwnPassword(ctx, actorPassword)) return { ok: false, message: 'Mật khẩu của bạn không đúng' };

  const scope = await loadActorScope(ctx);
  let target: { employeeId: number; username: string } | null;
  try {
    target = await withPrivilegeLock(async (tx) => {
      const user = await assertCanManageUser(tx, ctx, scope, userId);
      const { count } = await tx.userTotp.deleteMany({ where: { userId } });
      if (count === 0) return null;
      await tx.userRecoveryCode.deleteMany({ where: { userId } });
      await revokeUserSessions(userId, tx);
      await writeAudit({ actorId: ctx.userId, entityType: 'User', entityId: String(userId), action: 'RESET_2FA' }, tx);
      return { employeeId: user.employeeId, username: user.username };
    });
  } catch (e) {
    return { ok: false, message: privilegeMessage(e, 'Không gỡ được xác thực 2 lớp, vui lòng thử lại') };
  }
  if (!target) return { ok: false, message: 'Tài khoản này chưa bật xác thực 2 lớp' };

  // Báo cho chủ tài khoản (email, Zalo, đẩy, trong ứng dụng) để họ phát hiện nếu không phải họ yêu cầu.
  // Gửi lỗi không làm hỏng thao tác đã xong.
  try {
    await notify({
      templateCode: 'TWO_FACTOR_RESET',
      employeeIds: [target.employeeId],
      vars: { actor: ctx.fullName, username: target.username, time: new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }).format(new Date()) },
      linkPath: '/profile?tab=security',
    });
  } catch (e) {
    console.error('[2fa-reset] không gửi được thông báo:', e);
  }

  revalidatePath('/settings/accounts');
  return { ok: true, message: 'Đã gỡ xác thực 2 lớp và đăng xuất mọi thiết bị của tài khoản này' };
}
