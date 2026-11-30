import { describe, it, expect } from 'vitest';
import {
  inferNotificationKind, cleanNotificationBody, groupNotificationsByDay, shortRelativeTime, internalHref,
} from '@/lib/notification-display';
import { BUILTIN_TEMPLATES } from '@/server/modules/notify/templates';

describe('inferNotificationKind', () => {
  const cases: [string, string | null, string][] = [
    ['3 mặt hàng sắp hết kho', '/spare-parts?lowStock=1', 'inventory'],
    ['Công việc mới', '/tasks/12', 'task'],
    ['Công việc quá hạn', '/tasks/12', 'task'],
    ['Bạn được giao 4 công việc mới', '/tasks?mine=1', 'task'],
    ['An đã bình luận ở CV-12', '/tasks/12', 'comment'],
    ['An đã nhắc bạn ở CV-12', '/tasks/12', 'comment'],
    ['Nhắc duyệt', '/approvals', 'approval'],
    ['Đơn nghỉ phép đã duyệt', '/leaves/3', 'leave'],
    ['Xác thực 2 lớp của bạn đã được gỡ', '/profile', 'security'],
    ['Đơn DH-001 quá hạn 15 ngày', '/customers/4?tab=debt&view=orders&order=9', 'debt'],
    ['Doanh thu tuần — Tuần 48', '/reports/sales', 'report'],
    ['Chưa có lịch nghỉ lễ năm 2027', '/settings?tab=holidays', 'calendar'],
    ['Bản tin buổi sáng', '/dashboard', 'system'],
    ['Thông báo thử', '/profile', 'system'],
  ];
  it.each(cases)('%s → %s', (title, linkUrl, kind) => {
    expect(inferNotificationKind({ title, linkUrl })).toBe(kind);
  });

  it('vẫn suy được khi không có đường dẫn', () => {
    expect(inferNotificationKind({ title: '5 mặt hàng sắp hết kho', linkUrl: null })).toBe('inventory');
    expect(inferNotificationKind({ title: 'Đơn nghỉ phép chờ duyệt', linkUrl: null })).toBe('approval');
  });

  it('mọi mẫu dựng sẵn đều có loại riêng, không rơi về "Hệ thống"', () => {
    const links: Record<string, string> = {
      LOW_STOCK: '/spare-parts?lowStock=1',
      DEBT_REMINDER_STAFF: '/customers/1?tab=debt',
      HOLIDAY_PLAN_REMINDER: '/settings?tab=holidays',
      TASK_IMPORT_ASSIGNED: '/tasks?mine=1',
      TWO_FACTOR_RESET: '/profile',
      REPORT_SCHEDULE: '/reports/sales',
    };
    for (const [code, t] of Object.entries(BUILTIN_TEMPLATES)) {
      expect(inferNotificationKind({ title: t.title, linkUrl: links[code] ?? null }), code).not.toBe('system');
    }
  });
});

describe('cleanNotificationBody', () => {
  it('bỏ emoji đầu dòng, dòng dẫn link và gộp danh sách', () => {
    const body = '📦 3 mặt hàng đang ở dưới ngưỡng an toàn:\n• Cảm biến PT100\n• Van điện từ\n\nMở Kho để tạo đơn đặt hàng gợi ý: https://app.example.com/spare-parts';
    expect(cleanNotificationBody(body)).toBe('3 mặt hàng đang ở dưới ngưỡng an toàn: Cảm biến PT100 · Van điện từ');
  });

  it('giữ nguyên nội dung thường', () => {
    expect(cleanNotificationBody('Sửa máy nén: đã xong phần điện')).toBe('Sửa máy nén: đã xong phần điện');
  });

  it('bỏ emoji có ký tự biến thể', () => {
    expect(cleanNotificationBody('⚠️ Cảnh báo\n⏰ Sắp đến hạn')).toBe('Cảnh báo · Sắp đến hạn');
  });
});

describe('groupNotificationsByDay', () => {
  const now = new Date(2026, 10, 30, 9, 0);
  const at = (d: number, h: number) => ({ createdAt: new Date(2026, 10, d, h, 0) });

  it('chia Hôm nay / Hôm qua / Trước đó và giữ thứ tự', () => {
    const items = [at(30, 8), at(30, 0), at(29, 23), at(29, 1), at(20, 10)];
    const groups = groupNotificationsByDay(items, now);
    expect(groups.map((g) => [g.key, g.items.length])).toEqual([['today', 2], ['yesterday', 2], ['earlier', 1]]);
    expect(groups[0].items[0]).toBe(items[0]);
  });

  it('bỏ nhóm rỗng và nhận chuỗi ISO', () => {
    const groups = groupNotificationsByDay([{ createdAt: new Date(2026, 10, 1).toISOString() }], now);
    expect(groups.map((g) => g.label)).toEqual(['Trước đó']);
    expect(groupNotificationsByDay([], now)).toEqual([]);
  });
});

describe('shortRelativeTime', () => {
  const now = new Date(2026, 10, 30, 9, 0);
  it('rút gọn theo mốc', () => {
    expect(shortRelativeTime(new Date(2026, 10, 30, 8, 59, 40), now)).toBe('vừa xong');
    expect(shortRelativeTime(new Date(2026, 10, 30, 8, 15), now)).toBe('45 phút');
    expect(shortRelativeTime(new Date(2026, 10, 30, 1, 0), now)).toBe('8 giờ');
    expect(shortRelativeTime(new Date(2026, 10, 27, 9, 0), now)).toBe('3 ngày');
    expect(shortRelativeTime(new Date(2026, 9, 2, 9, 0), now)).toBe('02/10');
    expect(shortRelativeTime(new Date(2025, 9, 2, 9, 0), now)).toBe('02/10/2025');
  });
});

describe('internalHref', () => {
  it('chỉ nhận đường dẫn nội bộ', () => {
    expect(internalHref('/tasks/1')).toBe('/tasks/1');
    expect(internalHref('//evil.com')).toBeNull();
    expect(internalHref('https://evil.com')).toBeNull();
    expect(internalHref(null)).toBeNull();
  });
});
