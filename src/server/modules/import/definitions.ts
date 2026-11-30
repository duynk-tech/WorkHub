import { z } from 'zod';
import { customerInputSchema } from '@/server/modules/customer/schemas';
import { SaveSparePartSchema } from '@/server/modules/spare-parts/types';

/**
 * Khai báo cột cho từng loại nhập Excel. Tiêu đề cột trong file mẫu chính là `header`;
 * khi đọc file, so khớp không phân biệt hoa thường/dấu cách và bỏ dấu "*".
 */

export interface ImportColumn {
  key: string;
  header: string;
  required?: boolean;
  example?: string | number;
  width?: number;
  /** Tên khác người dùng hay gõ, cũng nhận. */
  aliases?: string[];
}

export interface ImportDefinition<T> {
  kind: string;
  label: string;
  columns: ImportColumn[];
  /** Mã dùng để nhận ra dòng đã có trong hệ thống. */
  keyField?: string;
  parse: (raw: Record<string, string>) => { ok: true; data: T } | { ok: false; message: string };
}

const firstMessage = (e: z.ZodError) => {
  const i = e.issues[0];
  return i ? `${i.path.join('.') || 'Dòng'}: ${i.message}` : 'Dữ liệu không hợp lệ';
};

/**
 * Đọc số viết kiểu Việt (120.000 · 1.250.000,5 · 12,5) lẫn kiểu Anh (120,000 · 12.5).
 * Dấu chấm/phẩy chỉ là phân cách hàng nghìn khi đứng đúng nhóm 3 chữ số.
 */
export function parseImportNumber(v: string | undefined): number | undefined {
  const t = (v ?? '').replace(/[\s₫]/g, '');
  if (!t) return undefined;
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ''));
  if (/^-?\d+(,\d+)?$/.test(t)) return Number(t.replace(',', '.'));
  return Number(t);
}
const num = parseImportNumber;

/** Ngày dd/mm/yyyy hoặc yyyy-mm-dd → "YYYY-MM-DD"; trống → undefined; sai (kể cả 31/02) → null. */
export function parseImportDate(v: string | undefined): string | undefined | null {
  const t = (v ?? '').trim();
  if (!t) return undefined;
  const vn = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const [y, m, d] = vn ? [vn[3], vn[2], vn[1]] : iso ? [iso[1], iso[2], iso[3]] : [];
  if (!y) return null;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return null;
  return date.toISOString().slice(0, 10);
}

export type CustomerImportRow = z.infer<typeof customerInputSchema>;

export const CUSTOMER_IMPORT: ImportDefinition<CustomerImportRow> = {
  kind: 'customers',
  label: 'Khách hàng',
  keyField: 'code',
  columns: [
    { key: 'code', header: 'Mã khách hàng', example: 'KH-0001', width: 16, aliases: ['ma kh', 'ma'] },
    { key: 'name', header: 'Tên khách hàng', required: true, example: 'Quán Cà Phê Sông Hàn', width: 32, aliases: ['ten', 'ten kh'] },
    { key: 'contactName', header: 'Người liên hệ', example: 'Nguyễn Văn A', width: 22 },
    { key: 'phone', header: 'Số điện thoại', required: true, example: '0905123456', width: 16, aliases: ['sdt', 'dien thoai'] },
    { key: 'email', header: 'Email', example: 'lienhe@songhan.vn', width: 26 },
    { key: 'address', header: 'Địa chỉ', example: '12 Bạch Đằng, Đà Nẵng', width: 36 },
    { key: 'notes', header: 'Ghi chú', example: '', width: 30 },
  ],
  parse: (raw) => {
    const r = customerInputSchema.safeParse(raw);
    return r.success ? { ok: true, data: r.data } : { ok: false, message: firstMessage(r.error) };
  },
};

export type SparePartImportRow = z.infer<typeof SaveSparePartSchema>;

const CATEGORY_ALIASES: Record<string, string> = {
  'phu tung': 'SPARE_PART', spare_part: 'SPARE_PART', 'vat tu': 'CONSUMABLE', consumable: 'CONSUMABLE',
  'may': 'MACHINE', machine: 'MACHINE', 'thiet bi': 'EQUIPMENT', equipment: 'EQUIPMENT',
};

export const SPARE_PART_IMPORT: ImportDefinition<SparePartImportRow> = {
  kind: 'spare-parts',
  label: 'Phụ tùng & vật tư',
  keyField: 'itemCode',
  columns: [
    { key: 'itemCode', header: 'Mã phụ tùng', required: true, example: 'PT-0001', width: 16, aliases: ['ma', 'ma pt'] },
    { key: 'name', header: 'Tên phụ tùng', required: true, example: 'Gioăng cao su máy kem', width: 32, aliases: ['ten'] },
    { key: 'category', header: 'Loại', example: 'Phụ tùng', width: 14 },
    { key: 'unit', header: 'Đơn vị tính', required: true, example: 'Cái', width: 12, aliases: ['dvt'] },
    { key: 'minStockAlert', header: 'Ngưỡng tồn an toàn', example: 5, width: 18 },
    { key: 'costPrice', header: 'Giá vốn (VND)', example: 120000, width: 16 },
    { key: 'sellingPrice', header: 'Giá bán (VND)', example: 180000, width: 16 },
    { key: 'priceEur', header: 'Giá EUR', example: '', width: 12 },
    { key: 'manufacturer', header: 'Hãng / Nhà cung cấp', example: 'Selmi', width: 20 },
    { key: 'compatibleWith', header: 'Dùng cho máy', example: 'Carpigiani 191', width: 24 },
    { key: 'description', header: 'Mô tả', example: '', width: 30 },
  ],
  parse: (raw) => {
    const category = CATEGORY_ALIASES[normalizeHeader(raw.category ?? '')] ?? (raw.category?.toUpperCase() || undefined);
    const numbers = { minStockAlert: num(raw.minStockAlert), costPrice: num(raw.costPrice), sellingPrice: num(raw.sellingPrice), priceEur: num(raw.priceEur) };
    const bad = Object.entries(numbers).find(([, v]) => Number.isNaN(v));
    if (bad) return { ok: false, message: `${SPARE_PART_IMPORT.columns.find((c) => c.key === bad[0])?.header}: phải là số` };
    const r = SaveSparePartSchema.safeParse({
      ...raw,
      category,
      ...Object.fromEntries(Object.entries(numbers).filter(([, v]) => v !== undefined)),
    });
    return r.success ? { ok: true, data: r.data } : { ok: false, message: firstMessage(r.error) };
  },
};

const text = (v: string | undefined) => v?.trim() || undefined;
const bad = (message: string) => ({ ok: false as const, message });
const tooLong = (def: { columns: ImportColumn[] }, raw: Record<string, string>, limits: Record<string, number>) => {
  const hit = Object.entries(limits).find(([k, max]) => (raw[k] ?? '').length > max);
  return hit ? `${def.columns.find((c) => c.key === hit[0])?.header}: tối đa ${hit[1]} ký tự` : null;
};
/** Nhận cả mã (HIGH) lẫn nhãn tiếng Việt (Cao). */
const pick = (map: Record<string, string>, v: string | undefined) => (v ? map[normalizeHeader(v)] ?? null : undefined);

const PRIORITY: Record<string, string> = {
  low: 'LOW', thap: 'LOW', medium: 'MEDIUM', 'trung binh': 'MEDIUM', high: 'HIGH', cao: 'HIGH', urgent: 'URGENT', 'khan cap': 'URGENT', khan: 'URGENT',
};

export interface TaskImportRow {
  title: string; description?: string; assigneeCode?: string; reviewerCode?: string; department?: string;
  priority: string; startDate?: string; dueDate?: string; estimateHours?: number; tags?: string; checklist: string[];
}

export const TASK_IMPORT: ImportDefinition<TaskImportRow> = {
  kind: 'tasks',
  label: 'Công việc',
  columns: [
    { key: 'title', header: 'Tiêu đề', required: true, example: 'Kiểm tra máy kem tại Quán Sông Hàn', width: 40, aliases: ['ten cong viec', 'cong viec'] },
    { key: 'description', header: 'Mô tả', example: 'Vệ sinh và chạy thử', width: 36 },
    { key: 'assigneeCode', header: 'Mã người thực hiện', example: 'NV-VIDU', width: 20, aliases: ['nguoi thuc hien', 'ma nv'] },
    { key: 'reviewerCode', header: 'Mã người nghiệm thu', example: '', width: 20, aliases: ['nguoi nghiem thu'] },
    { key: 'department', header: 'Phòng ban', example: 'Kỹ thuật', width: 22 },
    { key: 'priority', header: 'Ưu tiên', example: 'Cao', width: 14 },
    { key: 'startDate', header: 'Ngày bắt đầu', example: '01/12/2026', width: 15 },
    { key: 'dueDate', header: 'Hạn hoàn thành', example: '05/12/2026', width: 16, aliases: ['han', 'ngay den han'] },
    { key: 'estimateHours', header: 'Giờ ước tính', example: 4, width: 13 },
    { key: 'tags', header: 'Thẻ', example: 'bảo dưỡng', width: 18 },
    { key: 'checklist', header: 'Checklist (cách nhau bằng ;)', example: 'Vệ sinh; Chạy thử; Chụp ảnh', width: 36, aliases: ['checklist'] },
  ],
  parse: (raw) => {
    const long = tooLong(TASK_IMPORT, raw, { title: 255, description: 20000, tags: 255 });
    if (long) return bad(long);
    if (!text(raw.title)) return bad('Tiêu đề: không được để trống');
    const priority = pick(PRIORITY, raw.priority);
    if (priority === null) return bad('Ưu tiên: chỉ nhận Thấp, Trung bình, Cao, Khẩn cấp');
    const startDate = parseImportDate(raw.startDate);
    const dueDate = parseImportDate(raw.dueDate);
    if (startDate === null) return bad('Ngày bắt đầu: không hợp lệ (dùng dd/mm/yyyy)');
    if (dueDate === null) return bad('Hạn hoàn thành: không hợp lệ (dùng dd/mm/yyyy)');
    if (startDate && dueDate && dueDate < startDate) return bad('Hạn hoàn thành phải sau ngày bắt đầu');
    const estimateHours = num(raw.estimateHours);
    if (estimateHours !== undefined && !(estimateHours >= 0 && estimateHours <= 9999)) return bad('Giờ ước tính: phải là số từ 0 đến 9999');
    const checklist = (raw.checklist ?? '').split(/[;\n]/).map((c) => c.trim()).filter(Boolean);
    if (checklist.some((c) => c.length > 255)) return bad('Checklist: mỗi mục tối đa 255 ký tự');
    return { ok: true, data: {
      title: raw.title.trim(), description: text(raw.description), assigneeCode: text(raw.assigneeCode), reviewerCode: text(raw.reviewerCode),
      department: text(raw.department), priority: priority ?? 'MEDIUM', startDate, dueDate, estimateHours, tags: text(raw.tags), checklist,
    } };
  },
};

const EMPLOYMENT: Record<string, string> = {
  full_time: 'FULL_TIME', 'toan thoi gian': 'FULL_TIME', part_time: 'PART_TIME', 'ban thoi gian': 'PART_TIME',
  contract: 'CONTRACT', 'hop dong dich vu': 'CONTRACT', intern: 'INTERN', 'thuc tap': 'INTERN', probation: 'PROBATION', 'thu viec': 'PROBATION',
};

export interface EmployeeImportRow {
  code: string; fullName: string; email?: string; phone?: string; department?: string; position?: string; managerCode?: string;
  employmentType?: string; joinDate?: string; note?: string; username?: string; role?: string;
}

export const EMPLOYEE_IMPORT: ImportDefinition<EmployeeImportRow> = {
  kind: 'employees',
  label: 'Nhân viên',
  keyField: 'code',
  columns: [
    { key: 'code', header: 'Mã nhân viên', required: true, example: 'NV-VIDU', width: 16, aliases: ['ma nv', 'ma nhan su'] },
    { key: 'fullName', header: 'Họ tên', required: true, example: 'Nguyễn Văn Ví Dụ', width: 28, aliases: ['ho va ten'] },
    { key: 'email', header: 'Email', example: 'vidu@congty.vn', width: 26 },
    { key: 'phone', header: 'Số điện thoại', example: '0905123456', width: 16, aliases: ['sdt', 'dien thoai'] },
    { key: 'department', header: 'Phòng ban', example: 'Kỹ thuật', width: 22 },
    { key: 'position', header: 'Chức vụ', example: 'Nhân viên', width: 20, aliases: ['chuc danh'] },
    { key: 'managerCode', header: 'Mã quản lý trực tiếp', example: '', width: 20, aliases: ['ma quan ly'] },
    { key: 'employmentType', header: 'Loại hợp đồng', example: 'Toàn thời gian', width: 18 },
    { key: 'joinDate', header: 'Ngày vào làm', example: '01/12/2026', width: 15 },
    { key: 'note', header: 'Ghi chú', example: '', width: 26 },
    { key: 'username', header: 'Tên đăng nhập (để trống nếu không tạo)', example: '', width: 36, aliases: ['ten dang nhap'] },
    { key: 'role', header: 'Vai trò', example: '', width: 20 },
  ],
  parse: (raw) => {
    const long = tooLong(EMPLOYEE_IMPORT, raw, { code: 64, fullName: 191, email: 191, phone: 32, username: 64, note: 5000 });
    if (long) return bad(long);
    if (!text(raw.code)) return bad('Mã nhân viên: không được để trống');
    if (!text(raw.fullName)) return bad('Họ tên: không được để trống');
    if (text(raw.email) && !z.string().email().safeParse(raw.email.trim()).success) return bad('Email: không hợp lệ');
    const employmentType = pick(EMPLOYMENT, raw.employmentType);
    if (employmentType === null) return bad('Loại hợp đồng: không nhận ra, xem sheet Danh mục của file mẫu');
    const joinDate = parseImportDate(raw.joinDate);
    if (joinDate === null) return bad('Ngày vào làm: không hợp lệ (dùng dd/mm/yyyy)');
    const username = text(raw.username);
    if (username && !/^[a-zA-Z0-9._-]{3,64}$/.test(username)) return bad('Tên đăng nhập: ít nhất 3 ký tự, chỉ gồm chữ không dấu, số và . _ -');
    if (username && !text(raw.role)) return bad('Vai trò: bắt buộc khi tạo tài khoản đăng nhập');
    if (raw.managerCode && raw.managerCode.toLowerCase() === raw.code.toLowerCase()) return bad('Nhân viên không thể là quản lý của chính mình');
    return { ok: true, data: {
      code: raw.code.trim(), fullName: raw.fullName.trim(), email: text(raw.email), phone: text(raw.phone), department: text(raw.department),
      position: text(raw.position), managerCode: text(raw.managerCode), employmentType, joinDate, note: text(raw.note), username, role: text(raw.role),
    } };
  },
};

const ASSET_CATEGORY: Record<string, string> = {
  laptop: 'LAPTOP', 'may tinh xach tay': 'LAPTOP', desktop: 'DESKTOP', pc: 'DESKTOP', 'may tinh de ban': 'DESKTOP', monitor: 'MONITOR', 'man hinh': 'MONITOR',
  mobile: 'MOBILE', 'dien thoai': 'MOBILE', tablet: 'MOBILE', network: 'NETWORK', 'thiet bi mang': 'NETWORK', printer: 'PRINTER', 'may in': 'PRINTER',
  peripheral: 'PERIPHERAL', 'thiet bi ngoai vi': 'PERIPHERAL', other: 'OTHER', khac: 'OTHER',
};

export interface AssetImportRow {
  assetCode?: string; name: string; category: string; brand?: string; model?: string; serialNumber?: string; purchaseDate?: string;
  purchasePrice?: number; supplier?: string; warrantyMonths?: number; location?: string; holderCode?: string; notes?: string;
}

export const ASSET_IMPORT: ImportDefinition<AssetImportRow> = {
  kind: 'assets',
  label: 'Tài sản văn phòng',
  keyField: 'assetCode',
  columns: [
    { key: 'assetCode', header: 'Mã tài sản', example: 'TS-VIDU', width: 16, aliases: ['ma'] },
    { key: 'name', header: 'Tên tài sản', required: true, example: 'Laptop ví dụ', width: 30, aliases: ['ten'] },
    { key: 'category', header: 'Loại', required: true, example: 'Laptop', width: 18 },
    { key: 'brand', header: 'Hãng', example: 'Dell', width: 14 },
    { key: 'model', header: 'Model', example: 'Latitude 5440', width: 18 },
    { key: 'serialNumber', header: 'Số serial', example: 'SN-VIDU', width: 20, aliases: ['serial', 'so se-ri'] },
    { key: 'purchaseDate', header: 'Ngày mua', example: '01/12/2026', width: 14 },
    { key: 'purchasePrice', header: 'Giá mua (VND)', example: 18500000, width: 16 },
    { key: 'supplier', header: 'Nhà cung cấp', example: '', width: 22 },
    { key: 'warrantyMonths', header: 'Bảo hành (tháng)', example: 12, width: 16 },
    { key: 'location', header: 'Vị trí', example: 'Văn phòng', width: 18 },
    { key: 'holderCode', header: 'Mã người đang giữ', example: '', width: 18, aliases: ['nguoi dang giu'] },
    { key: 'notes', header: 'Ghi chú', example: '', width: 26 },
  ],
  parse: (raw) => {
    const long = tooLong(ASSET_IMPORT, raw, { assetCode: 64, name: 191, brand: 100, model: 100, serialNumber: 100, supplier: 191, location: 191, notes: 5000 });
    if (long) return bad(long);
    if (!text(raw.name)) return bad('Tên tài sản: không được để trống');
    // Phải có mã hoặc serial, nếu không nhập lại file sẽ tạo trùng
    if (!text(raw.assetCode) && !text(raw.serialNumber)) return bad('Cần có Mã tài sản hoặc Số serial');
    const category = pick(ASSET_CATEGORY, raw.category);
    if (!category) return bad('Loại: không nhận ra, xem sheet Danh mục của file mẫu');
    const purchaseDate = parseImportDate(raw.purchaseDate);
    if (purchaseDate === null) return bad('Ngày mua: không hợp lệ (dùng dd/mm/yyyy)');
    const purchasePrice = num(raw.purchasePrice);
    if (purchasePrice !== undefined && !(purchasePrice >= 0 && purchasePrice < 1e13)) return bad('Giá mua: phải là số không âm');
    const warrantyMonths = num(raw.warrantyMonths);
    if (warrantyMonths !== undefined && !(Number.isInteger(warrantyMonths) && warrantyMonths >= 0 && warrantyMonths <= 600)) return bad('Bảo hành: phải là số tháng nguyên');
    return { ok: true, data: {
      assetCode: text(raw.assetCode), name: raw.name.trim(), category, brand: text(raw.brand), model: text(raw.model), serialNumber: text(raw.serialNumber),
      purchaseDate, purchasePrice, supplier: text(raw.supplier), warrantyMonths, location: text(raw.location), holderCode: text(raw.holderCode), notes: text(raw.notes),
    } };
  },
};

export const IMPORT_DEFINITIONS = {
  customers: CUSTOMER_IMPORT,
  'spare-parts': SPARE_PART_IMPORT,
  tasks: TASK_IMPORT,
  employees: EMPLOYEE_IMPORT,
  assets: ASSET_IMPORT,
} as const;

/** Quyền (có một là đủ), số dòng tối đa, màn cần làm mới và loại bản ghi trong nhật ký. */
export const IMPORT_META: Record<keyof typeof IMPORT_DEFINITIONS, { permissions: string[]; maxRows: number; path: string; entityType: string }> = {
  customers: { permissions: ['FEATURE_CUSTOMER_MANAGE'], maxRows: 5000, path: '/customers', entityType: 'Customer' },
  'spare-parts': { permissions: ['FEATURE_SPARE_PARTS_MANAGE'], maxRows: 5000, path: '/spare-parts', entityType: 'InventoryItem' },
  tasks: { permissions: ['FEATURE_TASK_CREATE'], maxRows: 300, path: '/tasks', entityType: 'Task' },
  employees: { permissions: ['FEATURE_EMPLOYEE_MANAGE'], maxRows: 300, path: '/employees', entityType: 'Employee' },
  assets: { permissions: ['FEATURE_ASSET_CREATE', 'FEATURE_ASSET_EDIT'], maxRows: 500, path: '/assets', entityType: 'Asset' },
};

export type ImportKind = keyof typeof IMPORT_DEFINITIONS;

/** "Mã khách hàng *" → "ma khach hang" để so khớp tiêu đề cột. */
export function normalizeHeader(s: string): string {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd')
    .replace(/\*/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export const isImportKind = (kind: string): kind is ImportKind => Object.hasOwn(IMPORT_DEFINITIONS, kind);
