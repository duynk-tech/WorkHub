'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { clientIp } from '@/lib/client-ip';
import { decryptSecretStrict, encryptSecret } from '@/lib/crypto';
import { generateQrSvg } from '@/lib/qrcode';
import { safeRedirectPath } from '@/lib/safe-redirect';
import { matchTotp, newTotpSecret, totpUri } from '@/lib/totp';
import { currentSessionId, loadPendingLogin, requireAuth } from '@/server/auth/context';
import { verifyOwnPassword } from '@/server/auth/reauth';
import { createSessionCookie, destroySessionCookie, finishPendingSession } from '@/server/auth/session';
import { revokeUserSessions } from '@/server/auth/session-store';
import { refundAttempt, takeAttempt } from '@/server/auth/throttle';
import {
  SETUP_TTL_MS, consumeSecondFactor, isTwoFactorEnabled, newRecoveryCodes, replaceRecoveryCodes, secondFactorRules,
} from '@/server/auth/two-factor';
import { writeAudit } from '@/server/lib/audit';
import { getAppBranding } from '@/server/modules/settings/branding';

export interface TwoFactorResult { ok: boolean; message: string; codes?: string[]; qrSvg?: string; secret?: string }

const tooMany = (sec: number) => `Bạn đã thử quá nhiều lần, hãy thử lại sau ${Math.ceil(sec / 60)} phút`;
const WRONG_CODE = 'Mã không đúng hoặc đã được dùng. Hãy chờ mã mới rồi thử lại';

/** Bước 2 khi đăng nhập: đổi phiên chờ lấy phiên thật. */
export async function verifyLoginCodeAction(_prev: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const pending = await loadPendingLogin();
  if (!pending) redirect('/login');
  const { session, ctx } = pending;

  const rules = secondFactorRules(ctx.userId);
  const attempt = await takeAttempt(rules);
  if (!attempt.ok) return { error: tooMany(attempt.retryAfterSec) };

  const hdrs = await headers();
  const meta = { ip: clientIp(hdrs), userAgent: hdrs.get('user-agent') };
  const method = await consumeSecondFactor(ctx.userId, form.get('code'));
  if (!method) {
    await writeAudit({ entityType: 'User', entityId: ctx.userId, action: 'LOGIN_2FA_FAILED', ...meta });
    return { error: WRONG_CODE };
  }
  // Phiên chờ chỉ đổi được một lần; phiên thật luôn dùng token mới
  if (!await finishPendingSession(session.id)) redirect('/login');
  await refundAttempt(rules);
  await prisma.user.update({ where: { id: ctx.userId }, data: { failedAttempts: 0, lastLoginAt: new Date(), lastLoginIp: meta.ip } });
  await writeAudit({ actorId: ctx.userId, entityType: 'User', entityId: ctx.userId, action: 'LOGIN', diff: { secondFactor: method }, ...meta });
  await createSessionCookie({ userId: ctx.userId, username: ctx.username, credentialVersion: session.credentialVersion });
  redirect(safeRedirectPath(String(form.get('next') ?? '/dashboard')));
}

export async function cancelPendingLoginAction() {
  await destroySessionCookie();
  redirect('/login');
}

/** Bắt đầu thiết lập: cần mật khẩu. Khóa chỉ có hiệu lực sau khi nhập đúng mã đầu tiên. */
export async function startTwoFactorAction(password: string): Promise<TwoFactorResult> {
  const ctx = await requireAuth();
  if (await isTwoFactorEnabled(ctx.userId)) return { ok: false, message: 'Xác thực 2 lớp đã được bật' };
  if (!await verifyOwnPassword(ctx, password)) return { ok: false, message: 'Mật khẩu không đúng' };

  const secret = newTotpSecret();
  const secretEnc = encryptSecret(secret);
  try {
    await prisma.$transaction([
      prisma.userTotp.deleteMany({ where: { userId: ctx.userId, confirmedAt: null } }),
      prisma.userTotp.create({ data: { userId: ctx.userId, secretEnc } }),
    ]);
  } catch {
    return { ok: false, message: 'Không bắt đầu thiết lập được, hãy tải lại trang và thử lại' };
  }
  const { name } = await getAppBranding();
  // Tạo QR ngay trên máy chủ: khóa bí mật không được gửi tới dịch vụ nào khác
  return { ok: true, message: '', secret, qrSvg: generateQrSvg(totpUri(secret, ctx.username, name), { size: 200, margin: 2 }) };
}

export async function confirmTwoFactorAction(code: string): Promise<TwoFactorResult> {
  const ctx = await requireAuth();
  const current = await currentSessionId();
  const rules = secondFactorRules(ctx.userId);
  const attempt = await takeAttempt(rules);
  if (!attempt.ok) return { ok: false, message: tooMany(attempt.retryAfterSec) };

  const row = await prisma.userTotp.findUnique({ where: { userId: ctx.userId } });
  if (!row || row.confirmedAt || Date.now() - row.createdAt.getTime() > SETUP_TTL_MS) {
    return { ok: false, message: 'Phiên thiết lập đã hết hạn, hãy làm lại từ đầu' };
  }
  const step = matchTotp(decryptSecretStrict(row.secretEnc), String(code ?? '').replace(/\s/g, ''), row.lastStep);
  if (step === null) return { ok: false, message: 'Mã không đúng. Hãy kiểm tra giờ trên điện thoại rồi thử lại' };

  const codes = newRecoveryCodes();
  const enabled = await prisma.$transaction(async (tx) => {
    const { count } = await tx.userTotp.updateMany({
      where: { userId: ctx.userId, confirmedAt: null, secretEnc: row.secretEnc }, data: { confirmedAt: new Date(), lastStep: step },
    });
    if (count !== 1) return false;
    await replaceRecoveryCodes(tx, ctx.userId, codes);
    // Thiết bị khác chưa qua bước 2 nên phải đăng nhập lại
    await revokeUserSessions(ctx.userId, tx, current ?? undefined);
    await writeAudit({ actorId: ctx.userId, entityType: 'User', entityId: ctx.userId, action: 'ENABLE_2FA' }, tx);
    return true;
  });
  if (!enabled) return { ok: false, message: 'Thiết lập vừa thay đổi, hãy làm lại từ đầu' };
  await refundAttempt(rules);
  // Chưa làm mới trang ở đây: người dùng phải lưu mã dự phòng trước
  return { ok: true, message: 'Đã bật xác thực 2 lớp', codes };
}

/** Mật khẩu + mã đang dùng, cho thao tác làm yếu hoặc thay thế lớp bảo vệ. */
async function verifyBoth(password: string, code: string): Promise<{ userId: number } | TwoFactorResult> {
  const ctx = await requireAuth();
  const rules = secondFactorRules(ctx.userId);
  const attempt = await takeAttempt(rules);
  if (!attempt.ok) return { ok: false, message: tooMany(attempt.retryAfterSec) };
  if (!await verifyOwnPassword(ctx, password)) return { ok: false, message: 'Mật khẩu không đúng' };
  if (!await consumeSecondFactor(ctx.userId, code)) return { ok: false, message: WRONG_CODE };
  await refundAttempt(rules);
  return { userId: ctx.userId };
}

export async function disableTwoFactorAction(password: string, code: string): Promise<TwoFactorResult> {
  const checked = await verifyBoth(password, code);
  if (!('userId' in checked)) return checked;
  await prisma.$transaction(async (tx) => {
    await tx.userTotp.deleteMany({ where: { userId: checked.userId } });
    await tx.userRecoveryCode.deleteMany({ where: { userId: checked.userId } });
    await writeAudit({ actorId: checked.userId, entityType: 'User', entityId: checked.userId, action: 'DISABLE_2FA' }, tx);
  });
  revalidatePath('/profile');
  return { ok: true, message: 'Đã tắt xác thực 2 lớp' };
}

export async function regenerateRecoveryCodesAction(password: string, code: string): Promise<TwoFactorResult> {
  const checked = await verifyBoth(password, code);
  if (!('userId' in checked)) return checked;
  const codes = newRecoveryCodes();
  await prisma.$transaction(async (tx) => {
    await replaceRecoveryCodes(tx, checked.userId, codes);
    await writeAudit({ actorId: checked.userId, entityType: 'User', entityId: checked.userId, action: 'REGENERATE_2FA_CODES' }, tx);
  });
  return { ok: true, message: 'Đã tạo mã dự phòng mới, mã cũ không còn dùng được', codes };
}
