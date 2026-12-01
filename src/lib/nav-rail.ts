import type { NavItem, NavSection } from './nav';

/**
 * Logic thuần cho sidebar dạng thanh icon (rail) + flyout.
 * Tách khỏi component để test được mà không cần DOM.
 */

export type NavCategory = 'WORKSPACE' | 'VẬN HÀNH' | 'HỆ THỐNG';
export const NAV_CATEGORIES: readonly NavCategory[] = ['WORKSPACE', 'VẬN HÀNH', 'HỆ THỐNG'];

export const SECTION_CATEGORY: Record<string, NavCategory> = {
  'Kinh doanh': 'VẬN HÀNH',
  'Mua hàng & Kho': 'VẬN HÀNH',
  'Dịch vụ': 'VẬN HÀNH',
  'Công việc': 'VẬN HÀNH',
  'Nhân sự': 'VẬN HÀNH',
  'Báo cáo': 'HỆ THỐNG',
  'Báo cáo & Chứng từ': 'HỆ THỐNG',
  'Tiện ích': 'HỆ THỐNG',
  'Quản trị': 'HỆ THỐNG',
};

export function sectionCategory(section: NavSection): NavCategory {
  if (!section.title) return 'WORKSPACE';
  return SECTION_CATEGORY[section.title] ?? 'HỆ THỐNG';
}

/** `href` khớp đường dẫn: trùng hẳn, hoặc là thư mục cha (`/tasks` khớp `/tasks/12`, không khớp `/tasks-x`). */
export function hrefMatches(href: string, pathname: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Mục menu đang ở: href dài nhất khớp đường dẫn. Nhờ vậy `/settings/roles` chọn
 * "Phân quyền" chứ không chọn "Cấu hình hệ thống" (`/settings`).
 */
export function findActiveHref(sections: readonly NavSection[], pathname: string): string | null {
  let best: string | null = null;
  for (const section of sections) {
    for (const item of section.items) {
      if (hrefMatches(item.href, pathname) && (best === null || item.href.length > best.length)) best = item.href;
    }
  }
  return best;
}

export type RailEntry =
  | { kind: 'link'; key: string; category: NavCategory; item: NavItem }
  | { kind: 'group'; key: string; category: NavCategory; title: string; items: NavItem[] };

/**
 * Các ô trên thanh icon, theo thứ tự nhóm WORKSPACE → VẬN HÀNH → HỆ THỐNG.
 * Mục lẻ (không có tiêu đề nhóm) và nhóm chỉ có một mục là link đi thẳng —
 * mở flyout chỉ để chọn đúng một mục là thừa một cú bấm.
 */
export function buildRailEntries(sections: readonly NavSection[]): RailEntry[] {
  const out: RailEntry[] = [];
  for (const category of NAV_CATEGORIES) {
    for (const section of sections) {
      if (section.items.length === 0 || sectionCategory(section) !== category) continue;
      if (!section.title || section.items.length === 1) {
        for (const item of section.items) out.push({ kind: 'link', key: `link:${item.href}`, category, item });
      } else {
        out.push({ kind: 'group', key: `group:${section.title}`, category, title: section.title, items: section.items });
      }
    }
  }
  return out;
}

export function entryHrefs(entry: RailEntry): string[] {
  return entry.kind === 'link' ? [entry.item.href] : entry.items.map((i) => i.href);
}

/** Ô trên thanh icon chứa mục đang ở, để tô sáng icon nhóm. */
export function findActiveEntryKey(entries: readonly RailEntry[], activeHref: string | null): string | null {
  if (!activeHref) return null;
  return entries.find((e) => entryHrefs(e).includes(activeHref))?.key ?? null;
}

/** Tổng badge của một ô — nhóm cộng dồn các mục con. */
export function entryBadgeCount(entry: RailEntry, badges: Record<string, number>): number {
  const items = entry.kind === 'link' ? [entry.item] : entry.items;
  return items.reduce((sum, i) => sum + (i.badgeKey ? badges[i.badgeKey] ?? 0 : 0), 0);
}

/**
 * Di chuyển focus trong flyout bằng phím: mũi tên lên/xuống quay vòng, Home/End về đầu/cuối.
 * Trả null nếu phím không phải phím điều hướng.
 */
export function nextFocusIndex(current: number, key: string, length: number): number | null {
  if (length <= 0) return null;
  switch (key) {
    case 'ArrowDown': return current < 0 ? 0 : (current + 1) % length;
    case 'ArrowUp': return current < 0 ? length - 1 : (current - 1 + length) % length;
    case 'Home': return 0;
    case 'End': return length - 1;
    default: return null;
  }
}
