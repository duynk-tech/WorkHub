import type { AuthContext } from './context';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Thời gian nhập mã 2 lớp sau khi đúng mật khẩu. */
export const MFA_PENDING_MS = 10 * MINUTE;
export const SESSION_MAX_MS = 7 * 24 * HOUR;
/** Chỉ ghi lại lần hoạt động tối đa mỗi phút một lần. */
export const SESSION_TOUCH_MS = MINUTE;
/** Yêu cầu tự động (vd. chuông thông báo) gửi kèm header này để không bị tính là đang thao tác. */
export const PASSIVE_HEADER = 'x-workhub-passive';

/** Quyền có thể chiếm tài khoản khác, đổi cấu hình hoặc lấy dữ liệu ra ngoài. */
export const PRIVILEGED_PERMISSIONS = [
  'FEATURE_ACCOUNT_MANAGE', 'FEATURE_ACCOUNT_RESET_PASSWORD', 'FEATURE_ROLE_MANAGE', 'FEATURE_EMPLOYEE_MANAGE',
  'FEATURE_SETTING_GENERAL', 'FEATURE_SETTING_ZALO', 'FEATURE_SETTING_MCP', 'FEATURE_MCP_MANAGE', 'FEATURE_SETTING_WEBHOOK',
] as const;

export function isPrivileged(ctx: Pick<AuthContext, 'isAdmin' | 'permissions'>): boolean {
  return ctx.isAdmin || PRIVILEGED_PERMISSIONS.some((code) => ctx.permissions.has(code));
}

/** Tính theo quyền hiện tại, nên vừa được cấp quyền cao là áp dụng giới hạn ngắn ngay. */
export function isSessionExpired(
  session: { createdAt: Date; lastActiveAt: Date }, privileged: boolean, now = new Date(),
): boolean {
  const idle = privileged ? HOUR : 8 * HOUR;
  const max = privileged ? 12 * HOUR : SESSION_MAX_MS;
  return now.getTime() - session.lastActiveAt.getTime() >= idle || now.getTime() - session.createdAt.getTime() >= max;
}
