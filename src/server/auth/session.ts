import 'server-only';
import { randomBytes } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { sha256 } from '@/lib/crypto';
import { clientIp } from '@/lib/client-ip';
import { MFA_PENDING_MS, PASSIVE_HEADER, SESSION_MAX_MS, SESSION_TOUCH_MS } from './session-policy';

const COOKIE_NAME = 'workhub_session';

export interface SessionPayload {
  userId: number;
  username: string;
  credentialVersion: string;
}

export interface ActiveSession {
  id: string;
  userId: number;
  credentialVersion: string;
  createdAt: Date;
  lastActiveAt: Date;
}

/** Tạo phiên mới. Cookie giữ token ngẫu nhiên, database chỉ lưu bản băm nên lộ database không lấy được phiên. */
export async function createSessionCookie(payload: SessionPayload, { mfaPending = false } = {}) {
  const maxAge = mfaPending ? MFA_PENDING_MS : SESSION_MAX_MS;
  const token = randomBytes(32).toString('base64url');
  const hdrs = await headers();
  const now = new Date();
  await prisma.userSession.create({
    data: {
      userId: payload.userId, tokenHash: sha256(token), credentialVersion: payload.credentialVersion,
      createdAt: now, lastActiveAt: now, expiresAt: new Date(now.getTime() + maxAge), mfaPending,
      ip: clientIp(hdrs), userAgent: hdrs.get('user-agent')?.slice(0, 255) ?? null,
    },
  });
  (await cookies()).set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAge / 1000,
  });
}

/**
 * Phiên chưa bị thu hồi. CHƯA kiểm tra thời gian không thao tác, trạng thái tài khoản và mật khẩu:
 * hãy dùng các hàm trong context.ts để xác thực người dùng.
 */
export function readSessionCookie(): Promise<ActiveSession | null> {
  return findSession(false);
}

/** Phiên chờ nhập mã 2 lớp. CHỈ dùng cho trang và action nhập mã. */
export function readPendingSession(): Promise<ActiveSession | null> {
  return findSession(true);
}

/** Kết thúc phiên chờ. Chỉ một yêu cầu nhận được true. */
export async function finishPendingSession(id: string): Promise<boolean> {
  const { count } = await prisma.userSession.updateMany({
    where: { id, mfaPending: true, revokedAt: null, expiresAt: { gt: new Date() } }, data: { revokedAt: new Date() },
  });
  return count === 1;
}

async function findSession(mfaPending: boolean): Promise<ActiveSession | null> {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token || !/^[\w-]{43}$/.test(token)) return null;
  return prisma.userSession.findFirst({
    where: { tokenHash: sha256(token), mfaPending, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, userId: true, credentialVersion: true, createdAt: true, lastActiveAt: true },
  });
}

/** Ghi nhận người dùng vừa thao tác; bỏ qua yêu cầu tự động và tải trước trang. */
export async function touchSession(session: ActiveSession) {
  const now = new Date();
  if (now.getTime() - session.lastActiveAt.getTime() < SESSION_TOUCH_MS) return;
  const hdrs = await headers();
  if (hdrs.get(PASSIVE_HEADER) || hdrs.get('next-router-prefetch') || hdrs.get('purpose') === 'prefetch') return;
  await prisma.userSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastActiveAt: now } });
}

/** Đăng xuất: thu hồi phiên trên máy chủ rồi mới xoá cookie, nên token bị lộ cũng không dùng lại được. */
export async function destroySessionCookie() {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (token) {
    await prisma.userSession.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
  }
  store.delete(COOKIE_NAME);
}

export const SESSION_COOKIE_NAME = COOKIE_NAME;
