/** Các tab của trang Hồ sơ cá nhân và cách chọn tab khi mở trang. */
export const PROFILE_TAB_KEYS = ['overview', 'notifications', 'security', 'devices'] as const;
export type ProfileTab = (typeof PROFILE_TAB_KEYS)[number];

/** Anchor cũ (trước khi có tab) → tab tương ứng, để link đã chia sẻ vẫn đúng chỗ. */
const HASH_TO_TAB: Record<string, ProfileTab> = {
  '#password': 'security',
  '#security-section': 'notifications',
  '#notifications': 'notifications',
  '#sessions': 'devices',
};

/**
 * Ưu tiên: ?tab hợp lệ → kết quả liên kết Google (?google=…, quay về sau OAuth) → anchor cũ → Tổng quan.
 */
export function resolveProfileTab(input: { tab?: string | null; google?: string | null; hash?: string | null }): ProfileTab {
  const t = input.tab ?? '';
  if ((PROFILE_TAB_KEYS as readonly string[]).includes(t)) return t as ProfileTab;
  if (input.google) return 'security';
  if (input.hash && Object.hasOwn(HASH_TO_TAB, input.hash)) return HASH_TO_TAB[input.hash];
  return 'overview';
}
