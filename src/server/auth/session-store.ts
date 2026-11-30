import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

type Db = Pick<Prisma.TransactionClient, 'userSession'>;

/** Thu hồi phiên của một người. Truyền `exceptId` để giữ lại thiết bị đang dùng. */
export function revokeUserSessions(userId: number, db: Db = prisma, exceptId?: string) {
  return db.userSession.updateMany({
    where: { userId, revokedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) },
    data: { revokedAt: new Date() },
  });
}

/** Xoá phiên hết hạn và bộ đếm cũ. Giữ phiên thêm 30 ngày để đối chiếu khi có sự cố. */
export async function purgeAuthRecords(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - 30 * 24 * 60 * 60_000);
  const sessions = await prisma.userSession.deleteMany({ where: { expiresAt: { lt: before } } });
  const throttles = await prisma.authThrottle.deleteMany({ where: { resetAt: { lt: new Date(now.getTime() - 24 * 60 * 60_000) } } });
  return sessions.count + throttles.count;
}
