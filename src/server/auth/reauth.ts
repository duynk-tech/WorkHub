import 'server-only';
import { prisma } from '@/lib/prisma';
import type { AuthContext } from './context';
import { verifyPassword } from './password';

const MAX_ATTEMPTS = 5;
const LOCK_MS = 10 * 60_000;

/**
 * Nhập lại mật khẩu trước thao tác nhạy cảm, để phiên đăng nhập bị bỏ quên hoặc bị lấy cắp
 * không đủ để xoá dữ liệu. Sai nhiều lần thì khoá như khi đăng nhập.
 */
export async function verifyOwnPassword(ctx: AuthContext, password: unknown): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { passwordHash: true, lockedUntil: true } });
  if (!user || (user.lockedUntil && user.lockedUntil > new Date())) return false;
  if (typeof password === 'string' && password.length > 0 && password.length <= 200 && await verifyPassword(password, user.passwordHash)) {
    await prisma.user.update({ where: { id: ctx.userId }, data: { failedAttempts: 0 } });
    return true;
  }
  const { failedAttempts } = await prisma.user.update({
    where: { id: ctx.userId }, data: { failedAttempts: { increment: 1 } }, select: { failedAttempts: true },
  });
  if (failedAttempts >= MAX_ATTEMPTS) {
    await prisma.user.update({ where: { id: ctx.userId }, data: { lockedUntil: new Date(Date.now() + LOCK_MS) } });
  }
  return false;
}
