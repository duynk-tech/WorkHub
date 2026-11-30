import { prisma } from '@/lib/prisma';
import { sha256 } from '@/lib/crypto';

export interface ThrottleRule { key: string; limit: number; windowSec: number }

/**
 * Giữ chỗ một lượt thử TRƯỚC khi kiểm tra mật khẩu. Đếm bằng một câu lệnh duy nhất trong Postgres,
 * nên gửi nhiều yêu cầu cùng lúc không vượt được giới hạn. Cửa sổ cố định: thử tiếp khi đang
 * bị chặn không kéo dài thời gian chặn.
 */
export async function takeAttempt(rules: ThrottleRule[]): Promise<{ ok: boolean; retryAfterSec: number }> {
  let retryAfterSec = 0;
  for (const { key, limit, windowSec } of rules) {
    const [row] = await prisma.$queryRaw<{ count: number; wait: number }[]>`
      INSERT INTO "AuthThrottle" AS t ("key", "count", "resetAt")
      VALUES (${sha256(key)}, 1, (now() AT TIME ZONE 'UTC') + ${windowSec}::int * interval '1 second')
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN t."resetAt" <= (now() AT TIME ZONE 'UTC') THEN 1 ELSE t."count" + 1 END,
        "resetAt" = CASE WHEN t."resetAt" <= (now() AT TIME ZONE 'UTC') THEN EXCLUDED."resetAt" ELSE t."resetAt" END
      RETURNING "count"::int AS count,
        GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("resetAt" - (now() AT TIME ZONE 'UTC')))))::int AS wait`;
    if (row.count > limit) {
      retryAfterSec = Math.max(retryAfterSec, row.wait);
      // Đã bị chặn ở đây thì không trừ lượt của các giới hạn sau, để một máy không làm cạn lượt của cả tài khoản
      break;
    }
  }
  return { ok: retryAfterSec === 0, retryAfterSec };
}

/** Thành công: trả lại lượt vừa dùng, để người dùng thật không tự làm cạn giới hạn chung. */
export async function refundAttempt(rules: ThrottleRule[]) {
  await prisma.authThrottle.updateMany({
    where: { key: { in: rules.map((r) => sha256(r.key)) }, count: { gt: 0 } },
    data: { count: { decrement: 1 } },
  });
}

/**
 * Giới hạn đăng nhập, xếp từ hẹp tới rộng. Giới hạn theo cặp tài khoản + IP chặn trước, nên
 * một máy lạ nhập sai liên tục không khoá được chủ tài khoản ở nơi khác.
 */
export function loginRules(account: string, ip: string | null): ThrottleRule[] {
  const acct = account.trim().toLowerCase();
  const MIN = 60;
  return [
    ...(ip ? [
      { key: `login:pair:${acct}|${ip}`, limit: 5, windowSec: 10 * MIN },
      { key: `login:ip:${ip}`, limit: 40, windowSec: 15 * MIN },
    ] : []),
    { key: `login:acct:${acct}`, limit: ip ? 60 : 10, windowSec: 15 * MIN },
  ];
}
