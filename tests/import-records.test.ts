import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  prisma: {
    employee: { findMany: vi.fn(), findUniqueOrThrow: vi.fn() }, department: { findMany: vi.fn() }, position: { findMany: vi.fn() },
    role: { findMany: vi.fn() }, user: { findMany: vi.fn() }, task: { findMany: vi.fn() }, asset: { findMany: vi.fn() },
    customer: { findMany: vi.fn() }, auditLog: { create: vi.fn() },
  },
  scope: vi.fn(), saveCustomer: vi.fn(), createTask: vi.fn(), notify: vi.fn(),
  createEmployee: vi.fn(), updateEmployee: vi.fn(), createAccount: vi.fn(), audit: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({ prisma: h.prisma }));
vi.mock('@/server/auth/context', () => ({ can: (ctx: { permissions: Set<string> }, code: string) => ctx.permissions.has(code) }));
vi.mock('@/server/auth/scope', () => ({ visibleEmployeeIds: h.scope }));
vi.mock('@/server/lib/audit', () => ({ writeAudit: h.audit }));
vi.mock('@/server/modules/customer/service', () => ({ saveCustomer: h.saveCustomer }));
vi.mock('@/server/modules/spare-parts/service', () => ({ saveSparePart: vi.fn() }));
vi.mock('@/server/modules/task/create', () => ({ createTaskRecord: h.createTask }));
vi.mock('@/server/modules/notify/service', () => ({ notify: h.notify }));
vi.mock('@/server/modules/org/employee-service', () => ({ createEmployee: h.createEmployee, updateEmployee: h.updateEmployee }));
vi.mock('@/server/modules/org/employee-actions', () => ({ createAccountAction: h.createAccount }));
vi.mock('@/server/modules/asset/actions', () => ({ saveAssetAction: vi.fn(), assignAssetAction: vi.fn() }));

import {
  ASSET_IMPORT, CUSTOMER_IMPORT, EMPLOYEE_IMPORT, TASK_IMPORT, isImportKind, parseImportDate, parseImportNumber, type ImportDefinition,
} from '@/server/modules/import/definitions';
import { mergeProvided, parseImportRows } from '@/server/modules/import/parse';
import { findByCodeOrName, orderByManager } from '@/server/modules/import/order';
import { resolveImport } from '@/server/modules/import/resolve';
import { commitImport } from '@/server/modules/import/commit';
import type { AuthContext } from '@/server/auth/context';

const ctx = (...permissions: string[]) =>
  ({ userId: 1, employeeId: 10, fullName: 'An', departmentId: 1, permissions: new Set(permissions) }) as unknown as AuthContext;
const parse = <T,>(def: ImportDefinition<T>, ...objects: Record<string, unknown>[]) =>
  parseImportRows([def.columns.map((c) => c.header), ...objects.map((o) => def.columns.map((c) => o[c.key] ?? ''))], def);

beforeEach(() => {
  vi.resetAllMocks();
  for (const m of Object.values(h.prisma)) if ('findMany' in m) m.findMany.mockResolvedValue([]);
  h.scope.mockResolvedValue(null);
});

describe('Đọc ô Excel', () => {
  it('số kiểu Việt và kiểu Anh, không nhân nhầm số thập phân', () => {
    expect(['120.000', '1.250.000,5', '120,000', '12,5', '12.5', '0.125', '18500000'].map(parseImportNumber))
      .toEqual([120000, 1250000.5, 120000, 12.5, 12.5, 0.125, 18500000]);
    expect(parseImportNumber('abc')).toBeNaN();
    expect(parseImportNumber('')).toBeUndefined();
  });
  it('ngày dd/mm/yyyy, ISO và ngày không tồn tại', () => {
    expect(parseImportDate('5/12/2026')).toBe('2026-12-05');
    expect(parseImportDate('2026-12-05')).toBe('2026-12-05');
    expect(parseImportDate('31/02/2026')).toBeNull();
    expect(parseImportDate('')).toBeUndefined();
  });
  it('bỏ qua dòng ví dụ của file mẫu ở mọi loại', () => {
    for (const def of [CUSTOMER_IMPORT, TASK_IMPORT, EMPLOYEE_IMPORT, ASSET_IMPORT] as ImportDefinition<unknown>[]) {
      const r = parse(def, Object.fromEntries(def.columns.map((c) => [c.key, c.example ?? ''])));
      expect([def.kind, r.totalRows]).toEqual([def.kind, 0]);
      // Ví dụ cũng phải là dữ liệu hợp lệ để người dùng làm theo được
      expect(def.parse(Object.fromEntries(def.columns.map((c) => [c.key, String(c.example ?? '')]))).ok).toBe(true);
    }
  });
  it('từ chối tên thuộc tính kế thừa làm loại nhập', () => {
    expect(isImportKind('tasks')).toBe(true);
    expect(isImportKind('toString')).toBe(false);
  });
});

describe('Hàm hỗ trợ', () => {
  it('quản lý được ghi trước cấp dưới, vòng lặp bị tách ra', () => {
    const row = (code: string, managerCode?: string) => ({ data: { code, managerCode } });
    const r = orderByManager([row('C', 'b'), row('B', 'A'), row('A', 'NGOAI'), row('X', 'Y'), row('Y', 'X')]);
    expect(r.ordered.map((x) => x.data.code)).toEqual(['A', 'B', 'C']);
    expect(r.cyclic.map((x) => x.data.code)).toEqual(['X', 'Y']);
  });
  it('trùng tên thì bắt dùng mã', () => {
    const items = [{ id: 1, code: 'KT1', name: 'Kỹ thuật' }, { id: 2, code: 'KT2', name: 'Kỹ thuật' }];
    expect(findByCodeOrName(items, 'kt2', 'Phòng ban')).toEqual({ item: items[1] });
    expect(findByCodeOrName(items, 'Kỹ thuật', 'Phòng ban')).toHaveProperty('error');
  });
  it('chỉ ghi đè ô có điền', () => {
    expect(mergeProvided({ a: 1, b: 'cũ' }, { a: 2, b: undefined }, ['a'])).toEqual({ a: 2, b: 'cũ' });
  });
});

describe('Khách hàng', () => {
  it('cập nhật từ file thiếu email/địa chỉ không xoá dữ liệu cũ', async () => {
    h.prisma.customer.findMany.mockResolvedValue([
      { id: 7, name: 'Cũ', code: 'KH-1', contactName: 'Bình', phone: '0900000000', email: 'cu@x.vn', address: 'Đà Nẵng', notes: 'VIP' },
    ]);
    const rows = parse(CUSTOMER_IMPORT, { code: 'kh-1', name: 'Mới', phone: '0911111111' }).valid;
    const { valid } = await resolveImport('customers', ctx(), rows, 'update');
    const r = await commitImport(ctx(), 'customers', valid, 'update');
    expect(r.updated).toBe(1);
    expect(h.saveCustomer).toHaveBeenCalledWith(7, expect.objectContaining({ name: 'Mới', phone: '0911111111', email: 'cu@x.vn', address: 'Đà Nẵng', notes: 'VIP' }));
  });
});

describe('Công việc', () => {
  const employees = [{ id: 10, code: 'NV10' }, { id: 11, code: 'NV11' }];

  it('không có quyền giao việc thì chỉ tạo được cho mình', async () => {
    h.prisma.employee.findMany.mockResolvedValue(employees);
    const rows = parse(TASK_IMPORT, { title: 'A', assigneeCode: 'NV11' }, { title: 'B' }).valid;
    const r = await resolveImport('tasks', ctx('FEATURE_TASK_CREATE'), rows, 'update');
    expect(r.errors.map((e) => e.row)).toEqual([2]);
    expect(r.valid[0].refs).toMatchObject({ assigneeId: 10 });
  });

  it('chỉ dò người đang làm và trong phạm vi dữ liệu', async () => {
    h.scope.mockResolvedValue([10]);
    h.prisma.employee.findMany.mockResolvedValue([employees[0]]);
    const r = await resolveImport('tasks', ctx('FEATURE_TASK_ASSIGN'), parse(TASK_IMPORT, { title: 'A', assigneeCode: 'NV11' }).valid, 'update');
    expect(h.prisma.employee.findMany.mock.calls[0][0].where).toEqual({ status: 'ACTIVE', id: { in: [10] } });
    expect(r.errors).toHaveLength(1);
  });

  it('nhập lại cùng file không tạo trùng', async () => {
    h.prisma.employee.findMany.mockResolvedValue(employees);
    h.prisma.task.findMany.mockResolvedValue([{ id: 99, title: 'Kiểm tra', assigneeId: 11, dueDate: new Date('2026-12-05') }]);
    const c = ctx('FEATURE_TASK_ASSIGN');
    const { valid } = await resolveImport('tasks', c, parse(TASK_IMPORT, { title: 'Kiểm tra', assigneeCode: 'nv11', dueDate: '05/12/2026' }).valid, 'update');
    expect(await commitImport(c, 'tasks', valid, 'update')).toMatchObject({ created: 0, skipped: 1 });
    expect(h.createTask).not.toHaveBeenCalled();
  });

  it('mỗi người một thông báo tổng hợp; gửi tin lỗi vẫn giữ kết quả', async () => {
    h.prisma.employee.findMany.mockResolvedValue(employees);
    h.createTask.mockImplementation(async (_c, i) => ({ code: 'TSK', title: i.data.title }));
    h.notify.mockRejectedValue(new Error('mất mạng'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const c = ctx('FEATURE_TASK_ASSIGN');
    const rows = parse(TASK_IMPORT, { title: 'A', assigneeCode: 'NV11', checklist: 'x; y' }, { title: 'B', assigneeCode: 'NV11' }, { title: 'C', assigneeCode: 'NV10' }).valid;
    const { valid } = await resolveImport('tasks', c, rows, 'update');
    expect((await commitImport(c, 'tasks', valid, 'update')).created).toBe(3);
    expect(h.createTask.mock.calls[0][1].checklist).toEqual(['x', 'y']);
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify.mock.calls[0][0]).toMatchObject({ employeeIds: [11], vars: { count: 2 } });
  });
});

describe('Nhân viên', () => {
  const roles = [{ id: 1, code: 'ADMIN', name: 'Quản trị hệ thống' }, { id: 4, code: 'EMPLOYEE', name: 'Nhân viên' }];
  const row = { code: 'NV50', fullName: 'Bình', username: 'binh', role: 'EMPLOYEE' };

  it('chặn vai trò ADMIN và chặn người không có quyền tạo tài khoản', async () => {
    h.prisma.role.findMany.mockResolvedValue(roles);
    const admin = await resolveImport('employees', ctx('FEATURE_ACCOUNT_MANAGE'), parse(EMPLOYEE_IMPORT, { ...row, role: 'Quản trị hệ thống' }).valid, 'update');
    expect(admin.errors).toHaveLength(1);
    const noRight = await resolveImport('employees', ctx('FEATURE_EMPLOYEE_MANAGE'), parse(EMPLOYEE_IMPORT, row).valid, 'update');
    expect(noRight.errors).toHaveLength(1);
  });

  it('không sửa nhân viên ngoài phạm vi', async () => {
    h.scope.mockResolvedValue([10]);
    h.prisma.employee.findMany.mockResolvedValue([{ id: 50, code: 'NV50', email: null }]);
    expect((await resolveImport('employees', ctx(), parse(EMPLOYEE_IMPORT, { code: 'nv50', fullName: 'B' }).valid, 'update')).errors).toHaveLength(1);
  });

  it('mật khẩu tạm chỉ nằm trong kết quả trả về, không vào nhật ký', async () => {
    h.prisma.role.findMany.mockResolvedValue(roles);
    h.createEmployee.mockResolvedValue({ id: 50 });
    h.createAccount.mockResolvedValue({ ok: true, message: '' });
    const c = ctx('FEATURE_ACCOUNT_MANAGE');
    const { valid } = await resolveImport('employees', c, parse(EMPLOYEE_IMPORT, row).valid, 'update');
    const r = await commitImport(c, 'employees', valid, 'update');
    const password = r.credentials![0].password;
    expect(password).toMatch(/^(?=.*[a-zA-Z])(?=.*\d).{12}$/);
    expect(h.createAccount).toHaveBeenCalledWith(expect.objectContaining({ mustChangePassword: true, roleIds: [4], password }));
    expect(JSON.stringify(h.audit.mock.calls)).not.toContain(password);
  });

  it('cập nhật giữ nguyên phòng ban, quản lý, trạng thái khi ô trống', async () => {
    h.prisma.employee.findMany.mockResolvedValue([{ id: 50, code: 'NV50', email: 'b@x.vn' }]);
    h.prisma.employee.findUniqueOrThrow.mockResolvedValue({
      id: 50, code: 'NV50', fullName: 'Cũ', email: 'b@x.vn', phone: '09', departmentId: 3, positionId: 4, managerId: 5, workShiftId: 6,
      employmentType: 'CONTRACT', status: 'ON_LEAVE', gender: null, dateOfBirth: null, joinDate: new Date('2020-01-02'), note: 'x',
    });
    const { valid } = await resolveImport('employees', ctx(), parse(EMPLOYEE_IMPORT, { code: 'NV50', fullName: 'Mới' }).valid, 'update');
    await commitImport(ctx(), 'employees', valid, 'update');
    expect(h.updateEmployee).toHaveBeenCalledWith(50, expect.objectContaining({
      fullName: 'Mới', email: 'b@x.vn', departmentId: 3, managerId: 5, workShiftId: 6, employmentType: 'CONTRACT', status: 'ON_LEAVE', joinDate: '2020-01-02',
    }));
  });
});

describe('Tài sản', () => {
  const laptop = { id: 1, assetCode: 'TS-1', serialNumber: 'SN1', status: 'BROKEN', currentAssigneeId: null };
  it('bắt buộc mã hoặc serial', () => {
    expect(parse(ASSET_IMPORT, { name: 'Máy', category: 'Laptop' }).errors).toHaveLength(1);
  });
  it('không gộp nhầm khi serial thuộc tài sản khác', async () => {
    h.prisma.asset.findMany.mockResolvedValue([laptop]);
    const r = await resolveImport('assets', ctx('FEATURE_ASSET_CREATE', 'FEATURE_ASSET_EDIT'), parse(ASSET_IMPORT, { assetCode: 'TS-2', name: 'M', category: 'pc', serialNumber: 'sn1' }).valid, 'update');
    expect(r.errors[0].message).toContain('TS-1');
  });
  it('kiểm tra quyền sửa, quyền cấp phát và tình trạng máy', async () => {
    h.prisma.asset.findMany.mockResolvedValue([laptop]);
    h.prisma.employee.findMany.mockResolvedValue([{ id: 11, code: 'NV11' }]);
    const rows = parse(ASSET_IMPORT, { assetCode: 'TS-1', name: 'M', category: 'Laptop', holderCode: 'NV11' }).valid;
    for (const perms of [['FEATURE_ASSET_CREATE'], ['FEATURE_ASSET_EDIT'], ['FEATURE_ASSET_EDIT', 'FEATURE_ASSET_ASSIGN']]) {
      expect((await resolveImport('assets', ctx(...perms), rows, 'update')).errors).toHaveLength(1);
    }
  });
});
