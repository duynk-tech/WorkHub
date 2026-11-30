/**
 * Danh mục quyền của WorkHub.
 * MENU_*    — "Xem màn …": mục hiển thị trên sidebar.
 * FEATURE_* — thao tác được phép trong màn hình.
 * Tên hiển thị viết theo việc người dùng làm được; `code` không đổi để không mất quyền đã gán.
 * Đây là nguồn sự thật: seed sẽ upsert bảng Permission theo danh sách này.
 */

export type PermissionCategory = 'MENU' | 'FEATURE';

export interface PermissionDef {
  code: string;
  name: string;
  group: string;
  category: PermissionCategory;
  description?: string;
  sortOrder: number;
}

export const PERMISSIONS: PermissionDef[] = [
  // ── Tổng quan ──
  { code: 'MENU_DASHBOARD', name: 'Xem trang Tổng quan', group: 'Tổng quan', category: 'MENU', description: 'Trang chủ với số liệu và bảng Dashboard', sortOrder: 10 },

  // ── Công việc ──
  { code: 'MENU_TASKS', name: 'Xem màn Công việc', group: 'Công việc', category: 'MENU', description: 'Thấy menu Công việc; chỉ xem được việc trong phạm vi dữ liệu của vai trò', sortOrder: 20 },
  { code: 'FEATURE_TASK_CREATE', name: 'Tạo công việc mới', group: 'Công việc', category: 'FEATURE', sortOrder: 30 },
  { code: 'FEATURE_TASK_EDIT', name: 'Sửa công việc của người khác', group: 'Công việc', category: 'FEATURE', description: 'Sửa mọi công việc trong phạm vi dữ liệu, không chỉ việc mình làm', sortOrder: 40 },
  { code: 'FEATURE_TASK_DELETE', name: 'Xoá công việc', group: 'Công việc', category: 'FEATURE', sortOrder: 50 },
  { code: 'FEATURE_TASK_ASSIGN', name: 'Giao việc cho người khác', group: 'Công việc', category: 'FEATURE', description: 'Chọn người thực hiện khác bản thân khi tạo/sửa việc', sortOrder: 60 },
  { code: 'FEATURE_TASK_EXPORT', name: 'Tải danh sách công việc ra Excel', group: 'Công việc', category: 'FEATURE', sortOrder: 70 },
  { code: 'FEATURE_TASK_REMINDER', name: 'Đặt lịch nhắc việc', group: 'Công việc', category: 'FEATURE', sortOrder: 80 },

  // ── Nghỉ phép ──
  { code: 'MENU_LEAVES', name: 'Xem màn Nghỉ phép', group: 'Nghỉ phép', category: 'MENU', sortOrder: 90 },
  { code: 'FEATURE_LEAVE_REQUEST', name: 'Tạo đơn xin nghỉ', group: 'Nghỉ phép', category: 'FEATURE', sortOrder: 100 },
  { code: 'FEATURE_LEAVE_APPROVE', name: 'Duyệt đơn nghỉ phép', group: 'Nghỉ phép', category: 'FEATURE', description: 'Duyệt / từ chối các đơn được giao cho mình theo quy trình', sortOrder: 110 },
  { code: 'FEATURE_LEAVE_BALANCE_MANAGE', name: 'Điều chỉnh số ngày phép', group: 'Nghỉ phép', category: 'FEATURE', description: 'Cộng, trừ, chuyển phép năm cho nhân viên', sortOrder: 120 },
  { code: 'FEATURE_LEAVE_TYPE_MANAGE', name: 'Cấu hình loại nghỉ phép', group: 'Nghỉ phép', category: 'FEATURE', description: 'Thêm/sửa loại nghỉ (phép năm, ốm, việc riêng…)', sortOrder: 130 },
  { code: 'FEATURE_LEAVE_FORCE_CLOSE', name: 'Huỷ hoặc đóng đơn đang chờ duyệt', group: 'Nghỉ phép', category: 'FEATURE', description: 'Gỡ đơn bị kẹt khi người duyệt vắng mặt', sortOrder: 140 },

  // ── Chấm công ──
  { code: 'MENU_ATTENDANCE', name: 'Xem màn Chấm công', group: 'Chấm công', category: 'MENU', sortOrder: 150 },
  { code: 'FEATURE_ATTENDANCE_CHECKIN', name: 'Tự chấm công vào / ra', group: 'Chấm công', category: 'FEATURE', sortOrder: 160 },
  { code: 'FEATURE_ATTENDANCE_EDIT', name: 'Sửa giờ chấm công', group: 'Chấm công', category: 'FEATURE', description: 'Chỉnh giờ vào/ra cho nhân viên (có lưu vết)', sortOrder: 170 },
  { code: 'FEATURE_ATTENDANCE_IMPORT', name: 'Nhập dữ liệu từ máy chấm công', group: 'Chấm công', category: 'FEATURE', sortOrder: 180 },
  { code: 'FEATURE_ATTENDANCE_SHIFT_MANAGE', name: 'Cấu hình ca làm việc', group: 'Chấm công', category: 'FEATURE', sortOrder: 190 },

  // ── Phê duyệt ──
  { code: 'MENU_APPROVALS', name: 'Xem màn Chờ duyệt', group: 'Phê duyệt', category: 'MENU', description: 'Danh sách đơn đang chờ mình duyệt', sortOrder: 200 },
  { code: 'MENU_WORKFLOW', name: 'Xem màn Quy trình duyệt', group: 'Phê duyệt', category: 'MENU', sortOrder: 210 },
  { code: 'FEATURE_WORKFLOW_MANAGE', name: 'Thiết kế quy trình duyệt', group: 'Phê duyệt', category: 'FEATURE', description: 'Tạo/sửa các bước duyệt, người duyệt, thời hạn SLA', sortOrder: 220 },

  // ── Nhân sự & Tổ chức ──
  { code: 'MENU_DEPARTMENTS', name: 'Xem màn Phòng ban', group: 'Nhân sự & Tổ chức', category: 'MENU', sortOrder: 230 },
  { code: 'FEATURE_DEPARTMENT_MANAGE', name: 'Thêm, sửa sơ đồ phòng ban', group: 'Nhân sự & Tổ chức', category: 'FEATURE', sortOrder: 240 },
  { code: 'MENU_EMPLOYEES', name: 'Xem màn Nhân viên', group: 'Nhân sự & Tổ chức', category: 'MENU', sortOrder: 250 },
  { code: 'FEATURE_EMPLOYEE_MANAGE', name: 'Thêm, sửa hồ sơ nhân viên', group: 'Nhân sự & Tổ chức', category: 'FEATURE', sortOrder: 260 },

  // ── Tài khoản & Phân quyền ──
  { code: 'MENU_ACCOUNTS', name: 'Xem màn Tài khoản đăng nhập', group: 'Tài khoản & Phân quyền', category: 'MENU', sortOrder: 270 },
  { code: 'FEATURE_ACCOUNT_MANAGE', name: 'Tạo, khoá tài khoản đăng nhập', group: 'Tài khoản & Phân quyền', category: 'FEATURE', description: 'Cấp tài khoản và gán vai trò cho nhân viên', sortOrder: 280 },
  { code: 'FEATURE_ACCOUNT_RESET_PASSWORD', name: 'Đặt lại mật khẩu cho người khác', group: 'Tài khoản & Phân quyền', category: 'FEATURE', description: 'Đặt mật khẩu tạm và gỡ xác thực 2 lớp khi người dùng mất điện thoại', sortOrder: 290 },
  { code: 'MENU_ROLES', name: 'Xem màn Phân quyền', group: 'Tài khoản & Phân quyền', category: 'MENU', sortOrder: 300 },
  { code: 'FEATURE_ROLE_MANAGE', name: 'Sửa vai trò và quyền', group: 'Tài khoản & Phân quyền', category: 'FEATURE', description: 'Quyền cao: thay đổi ai được làm gì trong hệ thống', sortOrder: 310 },

  // ── Khách hàng & Bán hàng ──
  { code: 'MENU_CUSTOMERS', name: 'Xem màn Khách hàng', group: 'Khách hàng & Bán hàng', category: 'MENU', description: 'Danh sách và hồ sơ khách, kèm đơn, báo giá, công nợ của khách', sortOrder: 320 },
  { code: 'MENU_SALES', name: 'Xem màn Bán hàng', group: 'Khách hàng & Bán hàng', category: 'MENU', description: 'Chỉ xem đơn bán và công nợ, không cần mở hồ sơ khách', sortOrder: 330 },
  { code: 'MENU_QUOTATIONS', name: 'Xem màn Báo giá', group: 'Khách hàng & Bán hàng', category: 'MENU', sortOrder: 340 },
  { code: 'FEATURE_CUSTOMER_MANAGE', name: 'Lập đơn bán, báo giá, thu tiền', group: 'Khách hàng & Bán hàng', category: 'FEATURE', description: 'Thêm/sửa khách hàng, đơn bán, báo giá, phiếu thu, trả hàng; đặt chỉ tiêu doanh số; nhập khách từ Excel', sortOrder: 350 },

  // ── Kho & Mua hàng ──
  { code: 'MENU_SPARE_PARTS', name: 'Xem màn Kho phụ tùng', group: 'Kho & Mua hàng', category: 'MENU', sortOrder: 360 },
  { code: 'MENU_PURCHASES', name: 'Xem màn Mua hàng', group: 'Kho & Mua hàng', category: 'MENU', description: 'Đơn đặt hàng nhà cung cấp và công nợ phải trả', sortOrder: 370 },
  { code: 'FEATURE_SPARE_PARTS_MANAGE', name: 'Nhập, xuất kho và đặt hàng', group: 'Kho & Mua hàng', category: 'FEATURE', description: 'Sửa danh mục phụ tùng, lập phiếu nhập/xuất/chuyển kho, đặt hàng NCC, nhập Excel', sortOrder: 380 },
  { code: 'FEATURE_SPARE_PARTS_APPROVE', name: 'Duyệt phiếu huỷ, thanh lý, kiểm kê', group: 'Kho & Mua hàng', category: 'FEATURE', sortOrder: 390 },

  // ── Thiết bị & Dịch vụ kỹ thuật ──
  { code: 'MENU_EQUIPMENT', name: 'Xem màn Thiết bị khách hàng', group: 'Thiết bị & Dịch vụ kỹ thuật', category: 'MENU', description: 'Máy F&B đã bán, đang lắp tại khách, lịch bảo dưỡng', sortOrder: 400 },
  { code: 'FEATURE_EQUIPMENT_MANAGE', name: 'Thêm, sửa thiết bị khách hàng', group: 'Thiết bị & Dịch vụ kỹ thuật', category: 'FEATURE', sortOrder: 410 },
  { code: 'FEATURE_EQUIPMENT_MAINTENANCE', name: 'Xử lý phiếu sự cố, bảo dưỡng', group: 'Thiết bị & Dịch vụ kỹ thuật', category: 'FEATURE', description: 'Tạo và xử lý phiếu sửa chữa, phân công kỹ thuật', sortOrder: 420 },

  // ── Tài sản văn phòng ──
  { code: 'MENU_ASSETS', name: 'Xem màn Tài sản văn phòng', group: 'Tài sản văn phòng', category: 'MENU', description: 'Máy tính, thiết bị nội bộ cấp cho nhân viên', sortOrder: 430 },
  { code: 'FEATURE_ASSET_CREATE', name: 'Thêm tài sản mới', group: 'Tài sản văn phòng', category: 'FEATURE', sortOrder: 440 },
  { code: 'FEATURE_ASSET_EDIT', name: 'Sửa thông tin tài sản', group: 'Tài sản văn phòng', category: 'FEATURE', sortOrder: 450 },
  { code: 'FEATURE_ASSET_ASSIGN', name: 'Cấp phát, thu hồi tài sản', group: 'Tài sản văn phòng', category: 'FEATURE', sortOrder: 460 },
  { code: 'FEATURE_ASSET_UPGRADE', name: 'Ghi nhận nâng cấp phần cứng', group: 'Tài sản văn phòng', category: 'FEATURE', sortOrder: 470 },
  { code: 'FEATURE_ASSET_MAINTENANCE', name: 'Ghi nhận bảo hành, sửa chữa', group: 'Tài sản văn phòng', category: 'FEATURE', sortOrder: 480 },
  { code: 'FEATURE_ASSET_LIQUIDATE', name: 'Thanh lý tài sản', group: 'Tài sản văn phòng', category: 'FEATURE', sortOrder: 490 },
  { code: 'FEATURE_ASSET_DELETE', name: 'Xoá tài sản', group: 'Tài sản văn phòng', category: 'FEATURE', sortOrder: 500 },

  // ── Báo cáo ──
  { code: 'MENU_REPORTS', name: 'Xem màn Báo cáo', group: 'Báo cáo', category: 'MENU', sortOrder: 510 },
  { code: 'FEATURE_REPORT_TASK', name: 'Xem báo cáo công việc', group: 'Báo cáo', category: 'FEATURE', sortOrder: 520 },
  { code: 'FEATURE_REPORT_ATTENDANCE', name: 'Xem báo cáo chấm công', group: 'Báo cáo', category: 'FEATURE', sortOrder: 530 },
  { code: 'FEATURE_REPORT_LEAVE', name: 'Xem báo cáo nghỉ phép', group: 'Báo cáo', category: 'FEATURE', sortOrder: 540 },
  { code: 'FEATURE_REPORT_INVENTORY', name: 'Xem báo cáo nhập – bán – lãi gộp', group: 'Báo cáo', category: 'FEATURE', sortOrder: 550 },
  { code: 'FEATURE_REPORT_EXPORT', name: 'Tải báo cáo ra Excel', group: 'Báo cáo', category: 'FEATURE', sortOrder: 560 },
  { code: 'FEATURE_REPORT_SCHEDULE', name: 'Lập lịch gửi báo cáo tự động', group: 'Báo cáo', category: 'FEATURE', description: 'Gửi báo cáo qua email hoặc thông báo theo ngày, tuần, tháng', sortOrder: 570 },

  // ── TIM Space ──
  { code: 'FEATURE_SPACE_DESIGN', name: 'Thiết kế không gian TIM Space', group: 'TIM Space', category: 'FEATURE', description: 'Kéo thả bố cục, nội thất, kệ hàng trong không gian 3D', sortOrder: 580 },

  // ── Hệ thống ──
  { code: 'MENU_SETTINGS', name: 'Xem màn Cấu hình hệ thống', group: 'Hệ thống', category: 'MENU', sortOrder: 590 },
  { code: 'FEATURE_SETTING_GENERAL', name: 'Sửa cấu hình chung', group: 'Hệ thống', category: 'FEATURE', description: 'Thông tin công ty, thương hiệu, chứng từ, dữ liệu', sortOrder: 600 },
  { code: 'FEATURE_SETTING_ZALO', name: 'Cấu hình Zalo Bot', group: 'Hệ thống', category: 'FEATURE', sortOrder: 610 },
  { code: 'FEATURE_SETTING_NOTIFICATION', name: 'Sửa mẫu thông báo', group: 'Hệ thống', category: 'FEATURE', sortOrder: 620 },
  { code: 'FEATURE_SETTING_HOLIDAY', name: 'Lập lịch nghỉ lễ', group: 'Hệ thống', category: 'FEATURE', sortOrder: 630 },
  { code: 'MENU_INTEGRATIONS', name: 'Xem màn Tích hợp', group: 'Hệ thống', category: 'MENU', sortOrder: 640 },
  { code: 'FEATURE_MCP_MANAGE', name: 'Quản lý kết nối MCP và webhook', group: 'Hệ thống', category: 'FEATURE', sortOrder: 650 },
  { code: 'MENU_AUDIT', name: 'Xem nhật ký hệ thống', group: 'Hệ thống', category: 'MENU', description: 'Ai đã làm gì, lúc nào', sortOrder: 660 },
];

export const PERMISSION_CODES = PERMISSIONS.map((p) => p.code);
export type PermissionCode = (typeof PERMISSION_CODES)[number];

export const PERMISSION_GROUPS = Array.from(new Set(PERMISSIONS.map((p) => p.group)));

/** Vai trò hệ thống mặc định — seed tạo sẵn, không cho xóa. */
export const SYSTEM_ROLES = [
  {
    code: 'ADMIN',
    name: 'Quản trị hệ thống',
    description: 'Toàn quyền trên toàn bộ dữ liệu và cấu hình',
    dataScope: 'ALL' as const,
    sortOrder: 10,
    permissions: PERMISSION_CODES,
  },
  {
    code: 'HR',
    name: 'Nhân sự (HR)',
    description: 'Quản lý nhân sự, nghỉ phép, chấm công và báo cáo toàn công ty',
    dataScope: 'ALL' as const,
    sortOrder: 20,
    permissions: [
      'MENU_DASHBOARD', 'MENU_TASKS', 'FEATURE_TASK_CREATE', 'FEATURE_TASK_EDIT', 'FEATURE_TASK_ASSIGN', 'FEATURE_TASK_EXPORT',
      'MENU_LEAVES', 'FEATURE_LEAVE_REQUEST', 'FEATURE_LEAVE_APPROVE', 'FEATURE_LEAVE_BALANCE_MANAGE', 'FEATURE_LEAVE_TYPE_MANAGE',
      'MENU_ATTENDANCE', 'FEATURE_ATTENDANCE_CHECKIN', 'FEATURE_ATTENDANCE_EDIT', 'FEATURE_ATTENDANCE_IMPORT', 'FEATURE_ATTENDANCE_SHIFT_MANAGE',
      'MENU_APPROVALS', 'MENU_DEPARTMENTS', 'MENU_EMPLOYEES', 'FEATURE_EMPLOYEE_MANAGE',
      'MENU_ASSETS', 'FEATURE_ASSET_CREATE', 'FEATURE_ASSET_EDIT', 'FEATURE_ASSET_ASSIGN', 'FEATURE_ASSET_UPGRADE', 'FEATURE_ASSET_MAINTENANCE', 'FEATURE_ASSET_LIQUIDATE',
      'MENU_REPORTS', 'FEATURE_REPORT_ATTENDANCE', 'FEATURE_REPORT_TASK', 'FEATURE_REPORT_LEAVE', 'FEATURE_REPORT_EXPORT',
      'FEATURE_SETTING_HOLIDAY',
    ],
  },
  {
    code: 'MANAGER',
    name: 'Quản lý phòng ban',
    description: 'Quản lý công việc, duyệt nghỉ phép và xem báo cáo trong phạm vi phòng ban của mình',
    dataScope: 'DEPT_TREE' as const,
    sortOrder: 30,
    permissions: [
      'MENU_DASHBOARD', 'MENU_TASKS', 'FEATURE_TASK_CREATE', 'FEATURE_TASK_EDIT', 'FEATURE_TASK_DELETE', 'FEATURE_TASK_ASSIGN',
      'FEATURE_TASK_EXPORT', 'FEATURE_TASK_REMINDER',
      'MENU_LEAVES', 'FEATURE_LEAVE_REQUEST', 'FEATURE_LEAVE_APPROVE',
      'MENU_ATTENDANCE', 'FEATURE_ATTENDANCE_CHECKIN',
      'MENU_ASSETS', 'FEATURE_ASSET_ASSIGN',
      'MENU_APPROVALS', 'MENU_EMPLOYEES',
      'MENU_REPORTS', 'FEATURE_REPORT_ATTENDANCE', 'FEATURE_REPORT_TASK', 'FEATURE_REPORT_LEAVE', 'FEATURE_REPORT_EXPORT',
    ],
  },
  {
    code: 'EMPLOYEE',
    name: 'Nhân viên',
    description: 'Xem và xử lý công việc của mình, xin nghỉ phép, chấm công',
    dataScope: 'SELF' as const,
    sortOrder: 40,
    permissions: [
      'MENU_DASHBOARD', 'MENU_TASKS', 'FEATURE_TASK_CREATE',
      'MENU_LEAVES', 'FEATURE_LEAVE_REQUEST',
      'MENU_ATTENDANCE', 'FEATURE_ATTENDANCE_CHECKIN',
      'MENU_ASSETS',
    ],
  },
];
