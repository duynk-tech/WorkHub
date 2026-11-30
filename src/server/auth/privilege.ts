import type { DataScope, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { AuthContext } from './context';
import { visibleDepartmentIds, visibleEmployeeIds } from './scope';

/**
 * Luật chung cho mọi thao tác đổi "ai được làm gì": tài khoản, vai trò, khoá API,
 * thông tin đăng nhập và vị trí trong cây phòng ban (vì phạm vi dữ liệu dựa vào đó).
 * Nguyên tắc: không ai cấp hoặc chiếm được quyền lớn hơn quyền của chính mình.
 */
export class PrivilegeError extends Error {}

const deny = (message: string): never => { throw new PrivilegeError(message); };

/** Phạm vi của người thao tác; null = không giới hạn. */
export interface ActorScope {
  employeeIds: Set<number> | null;
  departmentIds: Set<number> | null;
}

/**
 * Phải gọi TRƯỚC khi mở transaction: hàm này dùng client chung, mà kết nối pooler có thể
 * chỉ cho 1 kết nối nên gọi bên trong transaction sẽ tự chờ chính nó.
 */
export async function loadActorScope(ctx: AuthContext): Promise<ActorScope> {
  if (ctx.isAdmin) return { employeeIds: null, departmentIds: null };
  const employees = await visibleEmployeeIds(ctx);
  // Phạm vi SELF không cho xem dữ liệu phòng ban, dù người đó thuộc một phòng
  const departments = ctx.dataScope === 'SELF' ? [] : await visibleDepartmentIds(ctx);
  return { employeeIds: employees && new Set(employees), departmentIds: departments && new Set(departments) };
}

/** Các thao tác đổi quyền chạy lần lượt, để hai yêu cầu đồng thời không cùng vượt qua bước kiểm tra. */
export function withPrivilegeLock<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(727001)`;
    return run(tx);
  }, { timeout: 15_000, maxWait: 10_000 });
}

export interface RolePower {
  code: string;
  dataScope: DataScope;
  permissions: string[];
  departmentIds: number[];
}

const ROLE_SELECT = {
  code: true, dataScope: true,
  permissions: { select: { permissionCode: true } },
  deptScopes: { select: { departmentId: true } },
} satisfies Prisma.RoleSelect;

type RoleRow = Prisma.RoleGetPayload<{ select: typeof ROLE_SELECT }>;
const toPower = (r: RoleRow): RolePower => ({
  code: r.code, dataScope: r.dataScope,
  permissions: r.permissions.map((p) => p.permissionCode),
  departmentIds: r.deptScopes.map((d) => d.departmentId),
});

/** Quyền trong vai trò phải là tập con quyền của người thao tác (chưa xét phạm vi dữ liệu). */
export function assertPermissionsWithin(ctx: AuthContext, role: Pick<RolePower, 'code' | 'permissions'>) {
  if (ctx.isAdmin) return;
  if (role.code === 'ADMIN') deny('Chỉ quản trị viên được thao tác với vai trò quản trị hệ thống');
  if (role.permissions.some((p) => !ctx.permissions.has(p))) deny('Vai trò này có quyền vượt quá quyền của bạn');
}

/** Phạm vi vai trò tạo ra khi gán cho người thuộc `department` phải nằm trong phạm vi người thao tác. */
async function assertScopeWithin(tx: Prisma.TransactionClient, scope: ActorScope, role: RolePower, department: { id: number; path: string } | null) {
  if (scope.departmentIds === null || role.dataScope === 'SELF') return;
  let reach: number[] = [];
  if (role.dataScope === 'ALL') deny('Vai trò này xem được toàn bộ dữ liệu, vượt quá phạm vi của bạn');
  if (role.dataScope === 'CUSTOM') reach = role.departmentIds;
  if (department) {
    reach = role.dataScope === 'DEPT_TREE'
      ? (await tx.department.findMany({ where: { path: { startsWith: department.path } }, select: { id: true } })).map((d) => d.id)
      : [...reach, department.id];
  }
  if (reach.some((id) => !scope.departmentIds!.has(id))) deny('Phạm vi dữ liệu của vai trò này rộng hơn phạm vi của bạn');
}

/** Được gán những vai trò này cho nhân viên này hay không. Trả về vai trò đã kiểm tra. */
export async function assertCanGrantRoles(
  tx: Prisma.TransactionClient, ctx: AuthContext, scope: ActorScope, employeeId: number, roleIds: number[],
): Promise<RolePower[]> {
  const ids = Array.from(new Set(roleIds));
  const [roles, employee] = [
    await tx.role.findMany({ where: { id: { in: ids } }, select: ROLE_SELECT }),
    await tx.employee.findUnique({ where: { id: employeeId }, select: { department: { select: { id: true, path: true } } } }),
  ];
  if (!employee) return deny('Không tìm thấy nhân sự');
  if (roles.length !== ids.length) return deny('Có vai trò không tồn tại');
  if (scope.employeeIds && !scope.employeeIds.has(employeeId)) deny('Nhân sự nằm ngoài phạm vi dữ liệu của bạn');
  const powers = roles.map(toPower);
  for (const role of powers) {
    assertPermissionsWithin(ctx, role);
    await assertScopeWithin(tx, scope, role, employee.department);
  }
  return powers;
}

/** Được quản lý tài khoản này (khoá, đặt lại mật khẩu, đổi vai trò, dùng làm đại diện khoá API…). */
export async function assertCanManageUser(tx: Prisma.TransactionClient, ctx: AuthContext, scope: ActorScope, userId: number) {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      id: true, username: true, employeeId: true, isActive: true,
      employee: { select: { status: true } },
      roles: { select: { roleId: true, role: { select: { code: true } } } },
    },
  });
  if (!user) return deny('Không tìm thấy tài khoản');
  if (!ctx.isAdmin) {
    if (user.roles.some((r) => r.role.code === 'ADMIN')) deny('Chỉ quản trị viên được thao tác với tài khoản quản trị');
    await assertCanGrantRoles(tx, ctx, scope, user.employeeId, user.roles.map((r) => r.roleId));
  }
  return user;
}

/** Gọi SAU khi ghi, trong cùng transaction có khoá: thiếu quản trị viên thì huỷ cả thao tác. */
export async function assertAdminRemains(tx: Prisma.TransactionClient) {
  const admins = await tx.user.count({
    where: { isActive: true, employee: { status: { not: 'RESIGNED' } }, roles: { some: { role: { code: 'ADMIN' } } } },
  });
  if (admins === 0) deny('Hệ thống phải luôn còn ít nhất một quản trị viên hoạt động');
}

/**
 * Tạo hoặc sửa định nghĩa vai trò. Sửa vai trò ảnh hưởng mọi người đang giữ nó, nên
 * người không phải ADMIN chỉ sửa được khi có phạm vi toàn công ty và không giữ vai trò đó.
 */
export async function assertCanSaveRole(
  tx: Prisma.TransactionClient, ctx: AuthContext, scope: ActorScope, id: number | null, next: RolePower,
) {
  if (ctx.isAdmin) return;
  assertPermissionsWithin(ctx, next);
  if (scope.departmentIds !== null) {
    // DEPT / DEPT_TREE rộng hẹp tuỳ người được gán nên không thể bảo đảm trước
    if (next.dataScope !== 'SELF' && next.dataScope !== 'CUSTOM') deny('Bạn chỉ được tạo vai trò phạm vi cá nhân hoặc các phòng ban bạn quản lý');
    if (next.dataScope === 'CUSTOM') await assertScopeWithin(tx, scope, next, null);
  }
  if (id) await assertCanEditExistingRole(tx, ctx, scope, id);
}

export async function assertCanEditExistingRole(tx: Prisma.TransactionClient, ctx: AuthContext, scope: ActorScope, id: number) {
  if (ctx.isAdmin) return;
  const role = await tx.role.findUnique({ where: { id }, select: ROLE_SELECT });
  if (!role) return deny('Không tìm thấy vai trò');
  assertPermissionsWithin(ctx, toPower(role));
  if (ctx.roleCodes.includes(role.code)) deny('Bạn không được sửa vai trò của chính mình');
  if (scope.departmentIds !== null) deny('Cần phạm vi dữ liệu toàn công ty để sửa vai trò đang dùng chung');
}

export interface EmployeeIdentity {
  code: string;
  email?: string | null;
  status: string;
  departmentId: number | null;
}

/**
 * Sửa hồ sơ nhân viên có thể đổi thông tin đăng nhập (mã, email), khoá tài khoản (trạng thái)
 * hoặc mở rộng phạm vi dữ liệu (phòng ban), nên các trường đó theo luật quản lý tài khoản.
 */
export async function assertCanSaveEmployee(
  tx: Prisma.TransactionClient, ctx: AuthContext, scope: ActorScope, id: number | null, next: EmployeeIdentity,
) {
  if (ctx.isAdmin) return;
  const current = id
    ? await tx.employee.findUnique({ where: { id }, select: { code: true, email: true, status: true, departmentId: true, user: { select: { id: true } } } })
    : null;
  if (id && !current) deny('Không tìm thấy nhân sự');
  if (id && scope.employeeIds && !scope.employeeIds.has(id)) deny('Nhân sự nằm ngoài phạm vi dữ liệu của bạn');

  const moved = (current?.departmentId ?? null) !== next.departmentId;
  if (moved && next.departmentId && scope.departmentIds && !scope.departmentIds.has(next.departmentId)) {
    deny('Bạn chỉ được xếp nhân sự vào phòng ban trong phạm vi của mình');
  }
  if (!current) return;

  const changed = moved || current.code !== next.code || (current.email || null) !== (next.email || null) || current.status !== next.status;
  if (!changed) return;
  if (id === ctx.employeeId) deny('Bạn không được tự đổi mã, email, trạng thái hoặc phòng ban của mình tại đây');
  if (current.user) {
    const user = await assertCanManageUser(tx, ctx, scope, current.user.id);
    // Chuyển phòng làm phạm vi của vai trò đổi theo: kiểm tra lại với phòng mới
    if (moved && next.departmentId) {
      const department = await tx.department.findUnique({ where: { id: next.departmentId }, select: { id: true, path: true } });
      const roles = await tx.role.findMany({ where: { id: { in: user.roles.map((r) => r.roleId) } }, select: ROLE_SELECT });
      for (const role of roles) await assertScopeWithin(tx, scope, toPower(role), department);
    }
  }
}

/** Đổi vị trí trong cây phòng ban cũng đổi phạm vi dữ liệu theo nhánh. */
export function assertCanPlaceDepartment(
  scope: ActorScope, id: number | null, parentId: number | null,
  /** Cấp trên hiện tại; undefined khi tạo mới. Giữ nguyên cấp trên thì không xét lại. */
  currentParentId: number | null | undefined,
) {
  if (scope.departmentIds === null) return;
  if (id && !scope.departmentIds.has(id)) deny('Phòng ban nằm ngoài phạm vi của bạn');
  if (currentParentId !== undefined && currentParentId === parentId) return;
  if (!parentId || !scope.departmentIds.has(parentId)) deny('Đơn vị cấp trên phải nằm trong phạm vi của bạn');
}

/** Lỗi phân quyền thì hiện lý do; lỗi khác dùng thông báo chung để không lộ chi tiết hệ thống. */
export function privilegeMessage(e: unknown, fallback: string): string {
  if (e instanceof PrivilegeError) return e.message;
  console.error('[privilege]', e);
  return fallback;
}
