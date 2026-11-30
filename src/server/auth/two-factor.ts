import 'server-only';
import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { decryptSecretStrict, sha256 } from '@/lib/crypto';
import { base32Encode, matchTotp } from '@/lib/totp';
import type { ThrottleRule } from './throttle';

export const RECOVERY_CODE_COUNT = 10;
export const SETUP_TTL_MS = 15 * 60_000;

/** Giới hạn thử mã theo tài khoản, nên đăng nhập lại để lấy phiên chờ mới cũng không có thêm lượt. */
export const secondFactorRules = (userId: number): ThrottleRule[] => [
  { key: `mfa:short:${userId}`, limit: 5, windowSec: 5 * 60 },
  { key: `mfa:day:${userId}`, limit: 30, windowSec: 24 * 60 * 60 },
];

const normalize = (code: string) => code.toUpperCase().replace(/[\s-]/g, '');
const recoveryHash = (userId: number, code: string) => sha256(`recovery:${userId}:${normalize(code)}`);

/** Mã dự phòng 80 bit ngẫu nhiên, đủ dài để không dò ngược được từ bản băm. */
export function newRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => base32Encode(randomBytes(10)).match(/.{4}/g)!.join('-'));
}

export async function replaceRecoveryCodes(tx: Prisma.TransactionClient, userId: number, codes: string[]) {
  await tx.userRecoveryCode.deleteMany({ where: { userId } });
  await tx.userRecoveryCode.createMany({ data: codes.map((code) => ({ userId, codeHash: recoveryHash(userId, code) })) });
}

export async function isTwoFactorEnabled(userId: number): Promise<boolean> {
  return Boolean(await prisma.userTotp.findFirst({ where: { userId, confirmedAt: { not: null } }, select: { userId: true } }));
}

/**
 * Kiểm tra và TIÊU THỤ mã. Điều kiện nằm trong câu lệnh cập nhật, nên cùng một mã gửi
 * nhiều lần cùng lúc chỉ một lần được chấp nhận. Người gọi phải trừ lượt thử trước.
 */
export async function consumeSecondFactor(userId: number, input: unknown): Promise<'totp' | 'recovery' | null> {
  if (typeof input !== 'string' || input.length > 40) return null;
  const code = normalize(input);

  if (/^\d{6}$/.test(code)) {
    const row = await prisma.userTotp.findUnique({ where: { userId } });
    if (!row?.confirmedAt) return null;
    const step = matchTotp(decryptSecretStrict(row.secretEnc), code, row.lastStep);
    if (step === null) return null;
    const { count } = await prisma.userTotp.updateMany({
      where: { userId, confirmedAt: { not: null }, secretEnc: row.secretEnc, lastStep: { lt: step } }, data: { lastStep: step },
    });
    return count === 1 ? 'totp' : null;
  }

  if (!/^[A-Z2-7]{16}$/.test(code)) return null;
  const { count } = await prisma.userRecoveryCode.updateMany({
    where: { userId, codeHash: recoveryHash(userId, code), usedAt: null }, data: { usedAt: new Date() },
  });
  return count === 1 ? 'recovery' : null;
}
