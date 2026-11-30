import { notFound } from 'next/navigation';
import { requireAuth, can } from '@/server/auth/context';
import { prisma } from '@/lib/prisma';
import { AccountScreen } from './account-screen';

export const metadata = { title: 'Tài khoản' };
export const dynamic = 'force-dynamic';

export default async function AccountsPage() {
  const ctx = await requireAuth();
  if (!ctx.isAdmin && !can(ctx, 'MENU_ACCOUNTS')) notFound();

  const [users, roles, totp] = await Promise.all([
    // Tìm kiếm và lọc chạy tại client nên lấy hết một lần, khỏi nạp lại trang mỗi lần gõ
    prisma.user.findMany({
      orderBy: [{ isActive: 'desc' }, { username: 'asc' }],
      include: {
        employee: { select: { id: true, fullName: true, code: true, avatarUrl: true, department: { select: { name: true } }, position: { select: { name: true } } } },
        roles: { select: { roleId: true, role: { select: { code: true, name: true } } } },
      },
    }),
    prisma.role.findMany({ orderBy: { sortOrder: 'asc' }, select: { id: true, code: true, name: true } }),
    prisma.userTotp.findMany({ where: { confirmedAt: { not: null } }, select: { userId: true } }),
  ]);
  const twoFactorIds = new Set(totp.map((t) => t.userId));

  return (
    <AccountScreen
      users={JSON.parse(JSON.stringify(users.map((u) => ({ ...u, twoFactor: twoFactorIds.has(u.id) }))))}
      roles={roles}
      currentUserId={ctx.userId}
      canManage={can(ctx, 'FEATURE_ACCOUNT_MANAGE')}
      canResetPassword={can(ctx, 'FEATURE_ACCOUNT_RESET_PASSWORD')}
    />
  );
}
