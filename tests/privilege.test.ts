import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ depts: vi.fn(), employees: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/server/auth/scope', () => ({ visibleDepartmentIds: h.depts, visibleEmployeeIds: h.employees }));

import {
  PrivilegeError, assertAdminRemains, assertCanEditExistingRole, assertCanGrantRoles, assertCanManageUser,
  assertCanPlaceDepartment, assertCanSaveEmployee, assertCanSaveRole, loadActorScope, privilegeMessage,
} from '@/server/auth/privilege';
import type { AuthContext } from '@/server/auth/context';

/* Cây phòng ban: 1 (gốc) → 2 → 3; 1 → 4. Người thao tác quản lý nhánh 2, 3. */
const DEPTS = [{ id: 1, path: '/1/' }, { id: 2, path: '/1/2/' }, { id: 3, path: '/1/2/3/' }, { id: 4, path: '/1/4/' }];
const role = (id: number, code: string, dataScope: string, perms: string[] = [], depts: number[] = []) =>
  ({ id, code, dataScope, permissions: perms.map((permissionCode) => ({ permissionCode })), deptScopes: depts.map((departmentId) => ({ departmentId })) });
const ROLES = [
  role(1, 'ADMIN', 'ALL'), role(2, 'STAFF', 'SELF', ['P1']), role(3, 'POWER', 'SELF', ['P1', 'P9']), role(4, 'BRANCH', 'DEPT_TREE', ['P1']),
  role(5, 'EVERYTHING', 'ALL', ['P1']), role(6, 'PICKED', 'CUSTOM', ['P1'], [4]), role(7, 'MINE', 'SELF', ['P1']),
];
const EMPLOYEES: Record<number, { departmentId: number; userId?: number; roles: number[] }> = {
  10: { departmentId: 2, userId: 100, roles: [7] }, 20: { departmentId: 3, userId: 200, roles: [2] }, 30: { departmentId: 3, userId: 300, roles: [1] },
  40: { departmentId: 4, userId: 400, roles: [2] }, 50: { departmentId: 3, userId: 500, roles: [3] }, 60: { departmentId: 3, userId: 600, roles: [4] },
};
const dept = (id: number) => DEPTS.find((d) => d.id === id) ?? null;

const tx = {
  role: {
    findMany: vi.fn(async ({ where }: any) => ROLES.filter((r) => where.id.in.includes(r.id))),
    findUnique: vi.fn(async ({ where }: any) => ROLES.find((r) => r.id === where.id) ?? null),
  },
  department: {
    findMany: vi.fn(async ({ where }: any) => DEPTS.filter((d) => d.path.startsWith(where.path.startsWith))),
    findUnique: vi.fn(async ({ where }: any) => dept(where.id)),
  },
  employee: {
    findUnique: vi.fn(async ({ where }: any) => {
      const e = EMPLOYEES[where.id];
      return e ? { code: `NV${where.id}`, email: null, status: 'ACTIVE', departmentId: e.departmentId, department: dept(e.departmentId), user: e.userId ? { id: e.userId } : null } : null;
    }),
  },
  user: {
    findUnique: vi.fn(async ({ where }: any) => {
      const hit = Object.entries(EMPLOYEES).find(([, e]) => e.userId === where.id);
      return hit && {
        id: where.id, username: 'u', employeeId: Number(hit[0]), isActive: true, employee: { status: 'ACTIVE' },
        roles: hit[1].roles.map((roleId) => ({ roleId, role: { code: ROLES.find((r) => r.id === roleId)!.code } })),
      };
    }),
    count: vi.fn(),
  },
} as any;

const actor = (over: Partial<AuthContext> = {}) =>
  ({ userId: 100, employeeId: 10, isAdmin: false, permissions: new Set(['P1']), roleCodes: ['MINE'], dataScope: 'DEPT_TREE', ...over }) as AuthContext;
const admin = actor({ isAdmin: true, roleCodes: ['ADMIN'], userId: 1, employeeId: 1 });
const branch = { employeeIds: new Set([10, 20, 30, 50, 60]), departmentIds: new Set([2, 3]) };
const company = { employeeIds: null, departmentIds: null };
const denied = (p: Promise<unknown>) => expect(p).rejects.toBeInstanceOf(PrivilegeError);

beforeEach(() => { h.depts.mockResolvedValue([2]); h.employees.mockResolvedValue([10]); });

describe('Cấp vai trò', () => {
  it('không cấp được ADMIN, kể cả khi có phạm vi toàn công ty', () => denied(assertCanGrantRoles(tx, actor(), company, 20, [1])));
  it('không cấp quyền mình không có', () => denied(assertCanGrantRoles(tx, actor(), branch, 20, [3])));
  it('không cấp cho người ngoài phạm vi', () => denied(assertCanGrantRoles(tx, actor(), branch, 40, [2])));
  it('không cấp phạm vi toàn công ty hoặc phòng ban ngoài phạm vi', async () => {
    await denied(assertCanGrantRoles(tx, actor(), branch, 20, [5]));
    await denied(assertCanGrantRoles(tx, actor(), branch, 20, [6]));
  });
  it('phạm vi theo nhánh tính bằng các phòng ban con thực tế', async () => {
    await denied(assertCanGrantRoles(tx, actor(), { ...branch, departmentIds: new Set([2]) }, 10, [4]));
    await expect(assertCanGrantRoles(tx, actor(), branch, 20, [4])).resolves.toHaveLength(1);
  });
  it('vai trò không tồn tại bị từ chối', () => denied(assertCanGrantRoles(tx, admin, company, 20, [2, 999])));
  it('thao tác hợp lệ vẫn chạy; ADMIN cấp được ADMIN', async () => {
    await expect(assertCanGrantRoles(tx, actor(), branch, 20, [2])).resolves.toHaveLength(1);
    await expect(assertCanGrantRoles(tx, admin, company, 40, [1])).resolves.toHaveLength(1);
  });
});

describe('Quản lý tài khoản (khoá, đặt lại mật khẩu, đại diện cho khoá API)', () => {
  it('không đụng được ADMIN, người nhiều quyền hơn hoặc ngoài phạm vi', async () => {
    for (const userId of [300, 500, 400]) await denied(assertCanManageUser(tx, actor(), branch, userId));
  });
  it('quản lý được người trong phạm vi; ADMIN quản lý được ADMIN khác', async () => {
    await expect(assertCanManageUser(tx, actor(), branch, 200)).resolves.toMatchObject({ employeeId: 20 });
    await expect(assertCanManageUser(tx, admin, company, 300)).resolves.toBeTruthy();
  });
  it('luôn còn ít nhất một quản trị viên hoạt động', async () => {
    tx.user.count.mockResolvedValueOnce(0);
    await denied(assertAdminRemains(tx));
    tx.user.count.mockResolvedValueOnce(1);
    await expect(assertAdminRemains(tx)).resolves.toBeUndefined();
    expect(tx.user.count.mock.calls[0][0].where).toMatchObject({ isActive: true, employee: { status: { not: 'RESIGNED' } } });
  });
});

describe('Sửa vai trò', () => {
  const power = (over = {}) => ({ code: 'NEW', dataScope: 'SELF' as const, permissions: ['P1'], departmentIds: [], ...over });
  it('không tự nâng quyền qua vai trò của mình', () => denied(assertCanEditExistingRole(tx, actor(), company, 7)));
  it('không sửa được ADMIN hoặc vai trò nhiều quyền hơn', async () => {
    await denied(assertCanEditExistingRole(tx, actor(), company, 1));
    await denied(assertCanEditExistingRole(tx, actor(), company, 3));
  });
  it('không tạo vai trò có quyền hoặc phạm vi vượt quá mình', async () => {
    await denied(assertCanSaveRole(tx, actor(), company, null, power({ permissions: ['P9'] })));
    await denied(assertCanSaveRole(tx, actor(), branch, null, power({ dataScope: 'DEPT_TREE' })));
    await denied(assertCanSaveRole(tx, actor(), branch, null, power({ dataScope: 'CUSTOM', departmentIds: [3, 4] })));
  });
  it('tạo vai trò trong giới hạn của mình thì được', async () => {
    await expect(assertCanSaveRole(tx, actor(), branch, null, power({ dataScope: 'CUSTOM', departmentIds: [3] }))).resolves.toBeUndefined();
  });
});

describe('Hồ sơ nhân viên và cây phòng ban', () => {
  const same = (id: number, over = {}) => ({ code: `NV${id}`, email: null, status: 'ACTIVE', departmentId: EMPLOYEES[id].departmentId, ...over });
  it('không tự đổi phòng ban, email, mã hay trạng thái của mình', async () => {
    for (const change of [{ departmentId: 3 }, { email: 'x@y.vn' }, { code: 'X' }, { status: 'RESIGNED' }]) {
      await denied(assertCanSaveEmployee(tx, actor(), branch, 10, same(10, change)));
    }
  });
  it('không đổi email đăng nhập hoặc cho nghỉ việc tài khoản ADMIN', async () => {
    await denied(assertCanSaveEmployee(tx, actor(), branch, 30, same(30, { email: 'x@y.vn' })));
    await denied(assertCanSaveEmployee(tx, actor(), branch, 30, same(30, { status: 'RESIGNED' })));
  });
  it('không chuyển hoặc tạo người ở phòng ban ngoài phạm vi', async () => {
    await denied(assertCanSaveEmployee(tx, actor(), branch, 20, same(20, { departmentId: 1 })));
    await denied(assertCanSaveEmployee(tx, actor(), branch, null, { code: 'N', status: 'ACTIVE', departmentId: 4 }));
  });
  it('sửa thông tin thường, kể cả của ADMIN, vẫn được; chuyển phòng trong phạm vi được', async () => {
    await expect(assertCanSaveEmployee(tx, actor(), branch, 30, same(30))).resolves.toBeUndefined();
    await expect(assertCanSaveEmployee(tx, actor(), branch, 20, same(20, { departmentId: 2 }))).resolves.toBeUndefined();
  });
  it('không kéo phòng khác về nhánh mình hoặc đưa phòng mình lên trên', () => {
    expect(() => assertCanPlaceDepartment(branch, 4, 2, 1)).toThrow(PrivilegeError);
    expect(() => assertCanPlaceDepartment(branch, 3, 1, 2)).toThrow(PrivilegeError);
    expect(() => assertCanPlaceDepartment(branch, null, null, undefined)).toThrow(PrivilegeError);
    // Phòng gốc của nhánh: cấp trên ngoài phạm vi nhưng không đổi thì vẫn sửa tên được
    expect(() => assertCanPlaceDepartment(branch, 2, 1, 1)).not.toThrow();
    expect(() => assertCanPlaceDepartment(branch, null, 3, undefined)).not.toThrow();
  });
});

describe('Phạm vi và thông báo lỗi', () => {
  it('phạm vi cá nhân không được tính là quản lý cả phòng', async () => {
    expect((await loadActorScope(actor({ dataScope: 'SELF' }))).departmentIds).toEqual(new Set());
    expect(await loadActorScope(admin)).toEqual(company);
  });
  it('không lộ lỗi nội bộ', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(privilegeMessage(new Error('bảng "User" lỗi'), 'Thử lại')).toBe('Thử lại');
    expect(privilegeMessage(new PrivilegeError('Không được'), 'Thử lại')).toBe('Không được');
  });
});
