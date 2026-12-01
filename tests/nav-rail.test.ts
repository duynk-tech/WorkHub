import { describe, it, expect } from 'vitest';
import type { NavSection } from '@/lib/nav';
import {
  hrefMatches, findActiveHref, buildRailEntries, findActiveEntryKey, entryBadgeCount, nextFocusIndex,
} from '@/lib/nav-rail';

const sections: NavSection[] = [
  { title: 'Quản trị', items: [
    { href: '/settings', label: 'Cấu hình', icon: 'Settings' },
    { href: '/settings/roles', label: 'Phân quyền', icon: 'ShieldCheck' },
  ] },
  { items: [
    { href: '/dashboard', label: 'Tổng quan', icon: 'LayoutDashboard' },
    { href: '/approvals', label: 'Chờ duyệt', icon: 'CheckSquare', badgeKey: 'pendingApprovals' },
  ] },
  { title: 'Công việc', items: [{ href: '/tasks', label: 'Công việc', icon: 'ListChecks', badgeKey: 'myTasks' }] },
  { title: 'Nhân sự', items: [
    { href: '/employees', label: 'Nhân viên', icon: 'Users' },
    { href: '/leaves', label: 'Nghỉ phép', icon: 'CalendarDays', badgeKey: 'pendingApprovals' },
  ] },
  { title: 'Trống', items: [] },
];

describe('hrefMatches', () => {
  it('khớp trang và trang con, không khớp tiền tố trùng chữ', () => {
    expect(hrefMatches('/tasks', '/tasks')).toBe(true);
    expect(hrefMatches('/tasks', '/tasks/12/edit')).toBe(true);
    expect(hrefMatches('/tasks', '/tasks-archive')).toBe(false);
  });
});

describe('findActiveHref', () => {
  it('chọn href dài nhất khớp đường dẫn', () => {
    expect(findActiveHref(sections, '/settings/roles/3')).toBe('/settings/roles');
    expect(findActiveHref(sections, '/settings')).toBe('/settings');
    expect(findActiveHref(sections, '/settings/branding')).toBe('/settings');
  });
  it('trả null khi không có mục nào khớp', () => {
    expect(findActiveHref(sections, '/profile')).toBeNull();
  });
});

describe('buildRailEntries', () => {
  const entries = buildRailEntries(sections);

  it('xếp theo WORKSPACE → VẬN HÀNH → HỆ THỐNG và bỏ nhóm rỗng', () => {
    expect(entries.map((e) => e.key)).toEqual([
      'link:/dashboard', 'link:/approvals', 'link:/tasks', 'group:Nhân sự', 'group:Quản trị',
    ]);
    expect(entries.map((e) => e.category)).toEqual(['WORKSPACE', 'WORKSPACE', 'VẬN HÀNH', 'VẬN HÀNH', 'HỆ THỐNG']);
  });

  it('nhóm chỉ một mục thành link đi thẳng', () => {
    const tasks = entries.find((e) => e.key === 'link:/tasks');
    expect(tasks?.kind).toBe('link');
  });

  it('xác định ô đang chọn từ đường dẫn', () => {
    expect(findActiveEntryKey(entries, findActiveHref(sections, '/settings/roles'))).toBe('group:Quản trị');
    expect(findActiveEntryKey(entries, findActiveHref(sections, '/leaves/5'))).toBe('group:Nhân sự');
    expect(findActiveEntryKey(entries, findActiveHref(sections, '/dashboard'))).toBe('link:/dashboard');
    expect(findActiveEntryKey(entries, findActiveHref(sections, '/profile'))).toBeNull();
  });

  it('cộng dồn badge của các mục con', () => {
    const badges = { pendingApprovals: 2, myTasks: 5 };
    const hr = entries.find((e) => e.key === 'group:Nhân sự')!;
    expect(entryBadgeCount(hr, badges)).toBe(2);
    expect(entryBadgeCount(entries.find((e) => e.key === 'link:/tasks')!, badges)).toBe(5);
    expect(entryBadgeCount(entries.find((e) => e.key === 'link:/dashboard')!, badges)).toBe(0);
  });
});

describe('nextFocusIndex', () => {
  it('mũi tên quay vòng, Home/End về đầu cuối', () => {
    expect(nextFocusIndex(0, 'ArrowDown', 3)).toBe(1);
    expect(nextFocusIndex(2, 'ArrowDown', 3)).toBe(0);
    expect(nextFocusIndex(0, 'ArrowUp', 3)).toBe(2);
    expect(nextFocusIndex(-1, 'ArrowDown', 3)).toBe(0);
    expect(nextFocusIndex(-1, 'ArrowUp', 3)).toBe(2);
    expect(nextFocusIndex(1, 'Home', 3)).toBe(0);
    expect(nextFocusIndex(1, 'End', 3)).toBe(2);
  });
  it('bỏ qua phím khác và danh sách rỗng', () => {
    expect(nextFocusIndex(0, 'Enter', 3)).toBeNull();
    expect(nextFocusIndex(0, 'ArrowDown', 0)).toBeNull();
  });
});
