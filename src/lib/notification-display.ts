/**
 * Cách hiển thị thông báo trong app (khung chuông).
 *
 * Bảng `inAppNotification` chỉ lưu tiêu đề, nội dung và đường dẫn — không có cột "loại".
 * Loại được suy từ `linkUrl` (đáng tin nhất vì do code đặt) rồi tới tiêu đề mẫu,
 * nên không phải đổi cách lưu và gửi thông báo.
 */

export type NotificationKind =
  | 'inventory' | 'task' | 'comment' | 'approval' | 'leave'
  | 'security' | 'debt' | 'report' | 'calendar' | 'system';

export interface NotificationLike {
  title: string;
  linkUrl: string | null;
}

/** Bỏ dấu + chữ thường để so khớp tiêu đề tiếng Việt. */
function fold(v: string): string {
  return v.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
}

function pathOf(linkUrl: string | null): string {
  if (!linkUrl) return '';
  try {
    return new URL(linkUrl, 'http://x').pathname.toLowerCase();
  } catch {
    return linkUrl.toLowerCase();
  }
}

export function inferNotificationKind(n: NotificationLike): NotificationKind {
  const path = pathOf(n.linkUrl);
  const title = fold(n.title);

  // Tiêu đề rõ nghĩa được ưu tiên hơn đường dẫn dùng chung (vd. bình luận cũng trỏ /tasks/…)
  if (/xac thuc 2 lop|mat khau|dang nhap|bao mat/.test(title)) return 'security';
  if (/binh luan|nhac ban o/.test(title)) return 'comment';

  if (path.startsWith('/spare-parts') || path.startsWith('/inventory')) return 'inventory';
  if (path.startsWith('/approvals')) return 'approval';
  if (path.startsWith('/leaves')) return 'leave';
  if (path.startsWith('/tasks')) return 'task';
  if (path.startsWith('/reports') || path.startsWith('/inventory-report')) return 'report';
  if (path.startsWith('/customers') && /cong no|qua han|\bno\b/.test(title)) return 'debt';
  if (path.startsWith('/settings') && /nghi le|ngay le|lich/.test(title)) return 'calendar';

  if (/het kho|ton kho/.test(title)) return 'inventory';
  if (/duyet/.test(title)) return 'approval';
  if (/nghi phep/.test(title)) return 'leave';
  if (/cong viec|nhac viec/.test(title)) return 'task';
  if (/bao cao/.test(title)) return 'report';
  if (/cong no|qua han \d+ ngay/.test(title)) return 'debt';
  if (/nghi le|ngay le/.test(title)) return 'calendar';
  return 'system';
}

export const NOTIFICATION_KIND_LABEL: Record<NotificationKind, string> = {
  inventory: 'Kho',
  task: 'Công việc',
  comment: 'Bình luận',
  approval: 'Phê duyệt',
  leave: 'Nghỉ phép',
  security: 'Bảo mật',
  debt: 'Công nợ',
  report: 'Báo cáo',
  calendar: 'Lịch',
  system: 'Hệ thống',
};

// Emoji, ký hiệu hình và ký tự nối biến thể đứng đầu dòng
const LEADING_SYMBOLS = /^[\s\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]+/u;
const URL_RE = /https?:\/\/\S+/i;

/**
 * Làm gọn nội dung để xem trước: bỏ emoji đầu dòng (đã có icon theo loại),
 * bỏ dòng chỉ để dẫn link (khung đã bấm được), gộp các dòng còn lại.
 * Mẫu thông báo viết cho Zalo/email nên hay có "Xem chi tiết: https://…" ở cuối.
 */
export function cleanNotificationBody(body: string): string {
  return body
    .split(/\r?\n/)
    .map((line) => line.replace(LEADING_SYMBOLS, '').trim())
    .filter((line) => line && !URL_RE.test(line))
    .map((line) => line.replace(/^[•·\-–]\s*/, ''))
    .join(' · ')
    .replace(/:\s*·\s*/g, ': ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export interface NotificationGroup<T> {
  key: 'today' | 'yesterday' | 'earlier';
  label: string;
  items: T[];
}

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Nhóm theo ngày (giờ máy người xem), giữ nguyên thứ tự đầu vào, bỏ nhóm rỗng. */
export function groupNotificationsByDay<T extends { createdAt: Date | string }>(
  items: T[], now: Date = new Date(),
): NotificationGroup<T>[] {
  const today = startOfLocalDay(now);
  const yesterday = startOfLocalDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const groups: NotificationGroup<T>[] = [
    { key: 'today', label: 'Hôm nay', items: [] },
    { key: 'yesterday', label: 'Hôm qua', items: [] },
    { key: 'earlier', label: 'Trước đó', items: [] },
  ];
  for (const item of items) {
    const t = new Date(item.createdAt).getTime();
    groups[t >= today ? 0 : t >= yesterday ? 1 : 2].items.push(item);
  }
  return groups.filter((g) => g.items.length > 0);
}

/** Thời gian ngắn gọn cho danh sách: "vừa xong", "5 phút", "3 giờ", "2 ngày", rồi ngày tháng. */
export function shortRelativeTime(value: Date | string, now: Date = new Date()): string {
  const d = new Date(value);
  const mins = Math.floor((now.getTime() - d.getTime()) / 60_000);
  if (mins < 1) return 'vừa xong';
  if (mins < 60) return `${mins} phút`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ngày`;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return d.getFullYear() === now.getFullYear() ? `${dd}/${mm}` : `${dd}/${mm}/${d.getFullYear()}`;
}

/** Đường dẫn nội bộ an toàn để điều hướng; link ngoài hoặc lạ thì bỏ. */
export function internalHref(linkUrl: string | null): string | null {
  if (!linkUrl) return null;
  if (linkUrl.startsWith('/') && !linkUrl.startsWith('//')) return linkUrl;
  return null;
}
