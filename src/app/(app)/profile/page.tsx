import { googleReady } from '@/server/auth/google/service';
import { currentSessionId, requireAuth } from '@/server/auth/context';
import { isTwoFactorEnabled } from '@/server/auth/two-factor';
import { isPrivileged, isSessionExpired } from '@/server/auth/session-policy';
import { prisma } from '@/lib/prisma';
import { getOrCreateBalance, remainingDays } from '@/server/modules/leave/service';
import { ProfileScreen } from './profile-screen';
import { getNotifyPrefsMap, DEFAULT_NOTIFY_PREFS } from '@/server/modules/notify/prefs';
import { vapidPublicKey } from '@/server/modules/notify/push';
import { isEmailConfigured } from '@/server/modules/notify/email';

export const metadata = { title: 'Hồ sơ cá nhân' };
export const dynamic = 'force-dynamic';

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const ctx = await requireAuth();
  const year = new Date().getFullYear();

  const [employee, balance, stats] = await Promise.all([
    prisma.employee.findUnique({
      where: { id: ctx.employeeId },
      include: {
        department: { select: { name: true } },
        position: { select: { name: true } },
        manager: { select: { fullName: true } },
        workShift: { select: { name: true, startTime: true, endTime: true } },
      },
    }),
    getOrCreateBalance(ctx.employeeId, year),
    Promise.all([
      prisma.task.count({ where: { assigneeId: ctx.employeeId, status: { in: ['TODO', 'IN_PROGRESS', 'REVIEW'] } } }),
      prisma.task.count({ where: { assigneeId: ctx.employeeId, status: 'DONE' } }),
      prisma.leaveRequest.count({ where: { employeeId: ctx.employeeId, status: 'APPROVED' } }),
    ]),
  ]);

  const googleEnabled = await googleReady();
  const google = googleEnabled
    ? await prisma.externalIdentity.findUnique({
        where: { userId_provider: { userId: ctx.userId, provider: 'google' } },
      })
    : null;
  const sessionId = await currentSessionId();
  const privileged = isPrivileged(ctx);
  const sessions = (await prisma.userSession.findMany({
    where: { userId: ctx.userId, mfaPending: false, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastActiveAt: 'desc' },
    select: { id: true, ip: true, userAgent: true, createdAt: true, lastActiveAt: true },
  })).filter((s) => !isSessionExpired(s, privileged));
  const twoFactor = {
    enabled: await isTwoFactorEnabled(ctx.userId),
    codesLeft: await prisma.userRecoveryCode.count({ where: { userId: ctx.userId, usedAt: null } }),
    recommended: privileged,
  };
  const result = (await searchParams).google;
  const prefs = (await getNotifyPrefsMap([ctx.userId])).get(ctx.userId) ?? DEFAULT_NOTIFY_PREFS;

  return (
    <ProfileScreen
      employee={JSON.parse(JSON.stringify(employee))}
      user={{ username: ctx.username, roleNames: ctx.roleNames }}
      balance={{
        remaining: remainingDays(balance),
        used: Number(balance.usedDays),
        pending: Number(balance.pendingDays),
        year,
      }}
      stats={{ openTasks: stats[0], doneTasks: stats[1], approvedLeaves: stats[2] }}
      zaloLinked={ctx.zaloLinked}
      twoFactor={twoFactor}
      sessions={sessions.map((s) => ({
        ...s, createdAt: s.createdAt.toISOString(), lastActiveAt: s.lastActiveAt.toISOString(), current: s.id === sessionId,
      }))}
      google={{ enabled: googleEnabled, email: google?.email ?? null, result }}
      notify={{ prefs, vapidKey: vapidPublicKey(), emailReady: isEmailConfigured(), hasEmail: Boolean(employee?.email) }}
    />
  );
}
