import 'server-only';
import { sha256 } from '@/lib/crypto';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import type { DataScope } from '@prisma/client';
import { loadUserContext } from './user-context';
import { readPendingSession, readSessionCookie, touchSession, type ActiveSession } from './session';
import { isPrivileged, isSessionExpired } from './session-policy';

export interface AuthContext {
  userId: number;
  username: string;
  employeeId: number;
  fullName: string;
  email: string | null;
  avatarUrl: string | null;
  departmentId: number | null;
  departmentName: string | null;
  departmentPath: string | null;
  positionName: string | null;
  managerId: number | null;
  zaloLinked: boolean;
  roleCodes: string[];
  roleNames: string[];
  permissions: Set<string>;
  /** Phạm vi dữ liệu rộng nhất trong các vai trò được gán */
  dataScope: DataScope;
  /** Phòng ban bổ sung khi dataScope = CUSTOM */
  customDeptIds: number[];
  isAdmin: boolean;
}

/** Phiên hợp lệ, kể cả khi người dùng còn phải đổi mật khẩu. cache() → mỗi request chỉ truy vấn DB một lần. */
const loadSession = cache(async () => {
  const session = await readSessionCookie();
  if (!session) return null;

  const loaded = await loadUserContext(session.userId);
  if (!loaded) return null;
  if (session.credentialVersion !== sha256(loaded.passwordHash)) return null;
  if (loaded.lockedUntil && loaded.lockedUntil > new Date()) return null;
  if (isSessionExpired(session, isPrivileged(loaded.ctx))) return null;
  await touchSession(session);
  return { ...loaded, sessionId: session.id };
});

/**
 * Người đăng nhập được phép dùng hệ thống. Ai còn phải đổi mật khẩu thì coi như chưa đăng nhập,
 * nên mọi trang, API và action đều bị chặn mà không phải tự kiểm tra từng nơi.
 */
export const getAuthContext = cache(async (): Promise<AuthContext | null> => {
  const loaded = await loadSession();
  return loaded && !loaded.mustChangePassword ? loaded.ctx : null;
});

export async function requireAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) redirect((await loadSession())?.mustChangePassword ? '/change-password' : '/login');
  return ctx;
}

/** CHỈ dùng cho trang và action đổi mật khẩu: cho qua cả người đang bị bắt đổi. */
export async function requireAuthForPasswordChange(): Promise<{ ctx: AuthContext; mustChangePassword: boolean }> {
  const loaded = await loadSession();
  if (!loaded) redirect('/login');
  return { ctx: loaded.ctx, mustChangePassword: loaded.mustChangePassword };
}

/** Đang bị bắt đổi mật khẩu: các trang công khai (đăng nhập, ủy quyền) dùng để chuyển đúng chỗ. */
export async function isPasswordChangePending(): Promise<boolean> {
  return Boolean((await loadSession())?.mustChangePassword);
}

/** Người đã đúng mật khẩu và đang chờ nhập mã 2 lớp. Đây KHÔNG phải người đã đăng nhập. */
export async function loadPendingLogin(): Promise<{ session: ActiveSession; ctx: AuthContext } | null> {
  const session = await readPendingSession();
  if (!session) return null;
  const loaded = await loadUserContext(session.userId);
  if (!loaded || session.credentialVersion !== sha256(loaded.passwordHash)) return null;
  if (loaded.lockedUntil && loaded.lockedUntil > new Date()) return null;
  return { session, ctx: loaded.ctx };
}

/** Mã phiên đang dùng (chỉ khi đã đăng nhập hợp lệ). */
export async function currentSessionId(): Promise<string | null> {
  return (await loadSession())?.sessionId ?? null;
}

export function can(ctx: AuthContext | null, code: string): boolean {
  if (!ctx) return false;
  if (ctx.isAdmin) return true;
  return ctx.permissions.has(code);
}

export function canAny(ctx: AuthContext | null, codes: string[]): boolean {
  return codes.some((c) => can(ctx, c));
}

/** Dùng trong Server Component / Server Action — ném lỗi nếu thiếu quyền. */
export async function requirePermission(code: string): Promise<AuthContext> {
  const ctx = await requireAuth();
  if (!can(ctx, code)) {
    throw new Error(`Bạn không có quyền thực hiện thao tác này (${code})`);
  }
  return ctx;
}
