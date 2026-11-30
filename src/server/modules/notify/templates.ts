import { prisma } from '@/lib/prisma';

/**
 * Mẫu thông báo của các tính năng mới. DB cũ (đã seed trước) không có các mẫu này,
 * nên notify() tự tạo khi gặp mã chưa tồn tại — không cần chạy lại seed trên production.
 * Admin vẫn sửa nội dung được ở Cài đặt → Mẫu thông báo; đã có thì không ghi đè.
 */
export const BUILTIN_TEMPLATES: Record<string, { name: string; title: string; bodyTemplate: string; variables: string[] }> = {
  LOW_STOCK: {
    name: 'Cảnh báo tồn kho thấp',
    title: '{{count}} mặt hàng sắp hết kho',
    bodyTemplate: '📦 {{count}} mặt hàng đang ở dưới ngưỡng an toàn:\n{{items}}\n\nMở Kho để tạo đơn đặt hàng gợi ý: {{link}}',
    variables: ['count', 'items', 'link'],
  },
  DEBT_REMINDER_STAFF: {
    name: 'Nhắc thu công nợ (nhân viên)',
    title: 'Đơn {{orderCode}} quá hạn {{days}} ngày',
    bodyTemplate: '💰 Khách {{customer}} còn nợ {{amount}} của đơn {{orderCode}}, đã quá hạn {{days}} ngày.\n\nXem đơn: {{link}}',
    variables: ['customer', 'amount', 'orderCode', 'days', 'link'],
  },
  HOLIDAY_PLAN_REMINDER: {
    name: 'Nhắc lập lịch nghỉ năm mới',
    title: 'Chưa có lịch nghỉ lễ năm {{year}}',
    bodyTemplate: '📅 Lịch nghỉ lễ năm {{year}} chưa được thiết lập. Tết Nguyên Đán {{year}} rơi vào {{tet}}.\n\nVào Cài đặt → Ngày lễ, bấm "Tạo lịch năm {{year}}" để hệ thống gợi ý rồi xác nhận: {{link}}',
    variables: ['year', 'tet', 'link'],
  },
  TASK_IMPORT_ASSIGNED: {
    name: 'Giao nhiều việc cùng lúc (nhập Excel)',
    title: 'Bạn được giao {{count}} công việc mới',
    bodyTemplate: '📋 {{creator}} vừa giao cho bạn {{count}} công việc:\n{{items}}\n\nXem danh sách: {{link}}',
    variables: ['count', 'creator', 'items', 'link'],
  },
  TWO_FACTOR_RESET: {
    name: 'Tài khoản bị gỡ xác thực 2 lớp',
    title: 'Xác thực 2 lớp của bạn đã được gỡ',
    bodyTemplate: '🔐 {{actor}} vừa gỡ xác thực 2 lớp cho tài khoản @{{username}} lúc {{time}} và đăng xuất mọi thiết bị.\n\nNếu bạn không yêu cầu, hãy báo ngay cho quản trị viên. Nếu đúng là bạn, hãy đăng nhập rồi bật lại 2 lớp trong trang Hồ sơ: {{link}}',
    variables: ['actor', 'username', 'time', 'link'],
  },
  REPORT_SCHEDULE: {
    name: 'Báo cáo định kỳ',
    title: '{{reportName}} — {{period}}',
    bodyTemplate: '📊 Báo cáo "{{reportName}}" kỳ {{period}} đã sẵn sàng.\n\nXem trong hệ thống: {{link}}',
    variables: ['reportName', 'period', 'link'],
  },
};

export async function ensureBuiltinTemplate(code: string) {
  const def = BUILTIN_TEMPLATES[code];
  if (!def) return null;
  return prisma.notificationTemplate.upsert({
    where: { code },
    update: {},
    create: { code, name: def.name, channel: 'IN_APP', title: def.title, bodyTemplate: def.bodyTemplate, variablesJson: def.variables },
  });
}
