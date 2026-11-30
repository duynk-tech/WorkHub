'use server';

import { sha256 } from '@/lib/crypto';

import { safeRedirectPath } from '@/lib/safe-redirect';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { verifyPassword, hashPassword, checkPasswordStrength } from '@/server/auth/password';
import { createSessionCookie, destroySessionCookie } from '@/server/auth/session';
import { revokeUserSessions } from '@/server/auth/session-store';
import { isTwoFactorEnabled } from '@/server/auth/two-factor';
import { loginRules, refundAttempt, takeAttempt } from '@/server/auth/throttle';
import { clientIp, trustedClientIp } from '@/lib/client-ip';
import { currentSessionId, getAuthContext, requireAuth, requireAuthForPasswordChange } from '@/server/auth/context';
import { writeAudit } from '@/server/lib/audit';

/** Băm giả để tài khoản không tồn tại cũng mất thời gian kiểm tra như tài khoản thật. */
const DUMMY_HASH = '$2b$11$C6UzMDM.H6dfI/f/IKcEeO7ZBnGmF0Kxv7nZr1v8q9yYvG7m3bYxS';

const loginSchema = z.object({
  username: z.string().min(1, 'Nhập tên đăng nhập').max(191, 'Tên đăng nhập quá dài'),
  password: z.string().min(1, 'Nhập mật khẩu').max(200, 'Mật khẩu quá dài'),
});

export interface ActionState {
  error?: string;
  success?: string;
}

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse({
    username: String(formData.get('username') ?? '').trim(),
    password: String(formData.get('password') ?? ''),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ' };
  }

  const { username, password } = parsed.data;
  const input = username.trim();
  const hdrs = await headers();
  const ip = clientIp(hdrs);
  const userAgent = hdrs.get('user-agent')?.slice(0, 250) ?? null;

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { username: { equals: input, mode: 'insensitive' } },
        { employee: { code: { equals: input, mode: 'insensitive' } } },
        { employee: { email: { equals: input, mode: 'insensitive' } } },
      ],
    },
    include: { employee: { select: { fullName: true, status: true } } },
  });

  const genericError = 'Tên đăng nhập hoặc mật khẩu không đúng';

  // Tên đăng nhập, mã nhân viên và email của một người dùng chung một bộ đếm. Tài khoản không tồn tại
  // cũng bị đếm và báo y hệt. Phải trừ lượt TRƯỚC khi kiểm tra mật khẩu.
  const rules = loginRules(user ? `id:${user.id}` : `name:${input}`, trustedClientIp(hdrs));
  const attempt = await takeAttempt(rules);
  if (!attempt.ok) return { error: `Bạn đã thử quá nhiều lần, hãy thử lại sau ${Math.ceil(attempt.retryAfterSec / 60)} phút` };

  const passwordOk = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  const locked = Boolean(user?.lockedUntil && user.lockedUntil > new Date());
  if (!user || !passwordOk || locked) {
    // Không ghi nội dung người dùng gõ: họ có thể gõ nhầm mật khẩu vào ô tên đăng nhập
    await writeAudit({ entityType: 'User', entityId: user?.id ?? null, action: 'LOGIN_FAILED', ip, userAgent });
    return { error: genericError };
  }

  if (!user.isActive) return { error: 'Tài khoản đã bị vô hiệu hóa' };
  if (user.employee.status === 'RESIGNED') return { error: 'Nhân sự đã nghỉ việc, không thể đăng nhập' };

  const next = safeRedirectPath(String(formData.get('next') ?? '/dashboard'));
  const session = { userId: user.id, username: user.username, credentialVersion: sha256(user.passwordHash) };
  if (await isTwoFactorEnabled(user.id)) {
    await refundAttempt(rules);
    await createSessionCookie(session, { mfaPending: true });
    redirect(`/verify-2fa?next=${encodeURIComponent(next)}`);
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date(), lastLoginIp: ip },
  });

  await writeAudit({
      actorId: user.id, entityType: 'User', entityId: String(user.id), action: 'LOGIN',
      ip, userAgent,
    });

  await refundAttempt(rules);
  await createSessionCookie(session);
  redirect(next);
}

export async function logoutAction() {
  // Rời Không gian 3D ngay khi đăng xuất (không để avatar "đang trực" treo lại)
  try {
    const ctx = await getAuthContext();
    if (ctx) await prisma.spacePresence.deleteMany({ where: { employeeId: ctx.employeeId } });
  } catch {
    // bỏ qua — vẫn đăng xuất bình thường
  }
  await destroySessionCookie();
  redirect('/login');
}

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Nhập mật khẩu hiện tại'),
  newPassword: z.string().min(12, 'Mật khẩu mới tối thiểu 12 ký tự').max(200, 'Mật khẩu quá dài'),
  confirmPassword: z.string(),
});

export async function changePasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { ctx, mustChangePassword } = await requireAuthForPasswordChange();
  const parsed = changePasswordSchema.safeParse({
    currentPassword: String(formData.get('currentPassword') ?? ''),
    newPassword: String(formData.get('newPassword') ?? ''),
    confirmPassword: String(formData.get('confirmPassword') ?? ''),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ' };

  const { currentPassword, newPassword, confirmPassword } = parsed.data;
  if (newPassword !== confirmPassword) return { error: 'Xác nhận mật khẩu không khớp' };

  const strength = checkPasswordStrength(newPassword);
  if (!strength.ok) return { error: strength.message };

  const user = await prisma.user.findUnique({ where: { id: ctx.userId } });
  if (!user) return { error: 'Không tìm thấy tài khoản' };

  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    return { error: 'Mật khẩu hiện tại không đúng' };
  }

  if (newPassword === currentPassword) return { error: 'Mật khẩu mới phải khác mật khẩu hiện tại' };

  const passwordHash = await hashPassword(newPassword);
  // Chỉ ghi khi mật khẩu chưa bị đổi ở nơi khác (vd. quản trị viên vừa đặt lại)
  const updated = await prisma.user.updateMany({
    where: { id: user.id, passwordHash: user.passwordHash },
    data: { passwordHash, mustChangePassword: false },
  });
  if (!updated.count) return { error: 'Mật khẩu vừa được thay đổi ở nơi khác, hãy đăng nhập lại' };

  await revokeUserSessions(user.id);
  await writeAudit({ actorId: user.id, entityType: 'User', entityId: String(user.id), action: 'CHANGE_PASSWORD', diff: { forced: mustChangePassword } });

  // Mọi phiên cũ (gồm cả phiên này) mất hiệu lực theo mật khẩu cũ; cấp phiên mới cho thiết bị đang dùng
  await createSessionCookie({ userId: user.id, username: user.username, credentialVersion: sha256(passwordHash) });
  if (mustChangePassword) redirect('/dashboard');

  return { success: 'Đã đổi mật khẩu thành công' };
}

/** Thu hồi một thiết bị của chính mình. */
export async function revokeSessionAction(id: string): Promise<{ ok: boolean; message: string }> {
  const ctx = await requireAuth();
  if (typeof id !== 'string' || id === await currentSessionId()) return { ok: false, message: 'Hãy dùng nút Đăng xuất cho thiết bị này' };
  const { count } = await prisma.userSession.updateMany({ where: { id, userId: ctx.userId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!count) return { ok: false, message: 'Phiên này đã kết thúc' };
  await writeAudit({ actorId: ctx.userId, entityType: 'User', entityId: ctx.userId, action: 'REVOKE_SESSION' });
  revalidatePath('/profile');
  return { ok: true, message: 'Đã đăng xuất thiết bị' };
}

/** Đăng xuất mọi thiết bị khác, giữ thiết bị đang dùng. */
export async function revokeOtherSessionsAction(): Promise<{ ok: boolean; message: string }> {
  const ctx = await requireAuth();
  const current = await currentSessionId();
  if (!current) return { ok: false, message: 'Phiên đăng nhập đã kết thúc' };
  const { count } = await revokeUserSessions(ctx.userId, prisma, current);
  await writeAudit({ actorId: ctx.userId, entityType: 'User', entityId: ctx.userId, action: 'REVOKE_OTHER_SESSIONS', diff: { count } });
  revalidatePath('/profile');
  return { ok: true, message: count ? `Đã đăng xuất ${count} phiên khác` : 'Không có phiên nào khác' };
}
