import 'server-only';
import { prisma } from '@/lib/prisma';
import { can, type AuthContext } from '@/server/auth/context';
import { visibleEmployeeIds } from '@/server/auth/scope';
import type { AssetImportRow, EmployeeImportRow, ImportKind, TaskImportRow } from './definitions';
import type { DuplicateMode } from './commit';
import { findByCodeOrName, orderByManager } from './order';

export interface ImportRow<T = unknown> { row: number; data: T; provided: string[] }
export interface ResolvedRow<T = unknown, X = unknown> extends ImportRow<T> {
  /** Id bản ghi đã có (cập nhật/bỏ qua) hoặc null khi tạo mới. */
  existingId: number | null;
  refs: X;
}
export interface TaskRefs { assigneeId: number | null; reviewerId: number | null; departmentId: number | null }
export interface EmployeeRefs { departmentId?: number; positionId?: number; roleId?: number }
export interface AssetRefs { holderId?: number }

export interface Resolved { valid: ResolvedRow[]; errors: { row: number; message: string }[] }

/**
 * Đối chiếu dữ liệu Excel với hệ thống (người, phòng ban, quyền, bản ghi trùng).
 * Chạy giống hệt nhau ở bước xem trước và bước ghi, nên xem trước báo hợp lệ là ghi được.
 */
export async function resolveImport(kind: ImportKind, ctx: AuthContext, rows: ImportRow[], mode: DuplicateMode): Promise<Resolved> {
  if (kind === 'tasks') return resolveTasks(ctx, rows as ImportRow<TaskImportRow>[]);
  if (kind === 'employees') return resolveEmployees(ctx, rows as ImportRow<EmployeeImportRow>[], mode);
  if (kind === 'assets') return resolveAssets(ctx, rows as ImportRow<AssetImportRow>[], mode);
  // Khách hàng, phụ tùng không tham chiếu bảng khác — dò trùng ngay lúc ghi
  return { valid: rows.map((r) => ({ ...r, existingId: null, refs: {} })), errors: [] };
}

/** Khoá nhận ra một việc đã nhập: cùng tiêu đề, người làm và hạn. */
export const taskKey = (title: string, assigneeId: number | null, due: string | null | undefined) =>
  `${title.trim().toLowerCase()}|${assigneeId ?? ''}|${due ?? ''}`;

async function resolveTasks(ctx: AuthContext, rows: ImportRow<TaskImportRow>[]): Promise<Resolved> {
  const scopeIds = await visibleEmployeeIds(ctx);
  const [employees, departments, mine] = await Promise.all([
    prisma.employee.findMany({
      where: { status: 'ACTIVE', ...(scopeIds ? { id: { in: scopeIds } } : {}) },
      select: { id: true, code: true },
    }),
    prisma.department.findMany({ select: { id: true, code: true, name: true } }),
    prisma.task.findMany({
      where: { creatorId: ctx.employeeId, title: { in: rows.map((r) => r.data.title), mode: 'insensitive' } },
      select: { id: true, title: true, assigneeId: true, dueDate: true },
    }),
  ]);
  const byCode = new Map(employees.map((e) => [e.code.toLowerCase(), e.id]));
  const existing = new Map(mine.map((t) => [taskKey(t.title, t.assigneeId, t.dueDate?.toISOString().slice(0, 10)), t.id]));
  const canAssign = can(ctx, 'FEATURE_TASK_ASSIGN');
  const seen = new Map<string, number>();
  const out: Resolved = { valid: [], errors: [] };

  for (const r of rows) {
    const d = r.data;
    const fail = (message: string) => { out.errors.push({ row: r.row, message }); };
    const assigneeId = d.assigneeCode ? byCode.get(d.assigneeCode.toLowerCase()) : canAssign ? null : ctx.employeeId;
    if (assigneeId === undefined) { fail(`Người thực hiện "${d.assigneeCode}" không có, đã nghỉ việc hoặc ngoài phạm vi của bạn`); continue; }
    if (assigneeId && assigneeId !== ctx.employeeId && !canAssign) { fail('Bạn chỉ được tạo công việc cho chính mình'); continue; }
    const reviewerId = d.reviewerCode ? byCode.get(d.reviewerCode.toLowerCase()) : null;
    if (reviewerId === undefined) { fail(`Người nghiệm thu "${d.reviewerCode}" không có, đã nghỉ việc hoặc ngoài phạm vi của bạn`); continue; }
    let departmentId: number | null = null;
    if (d.department) {
      const found = findByCodeOrName(departments, d.department, 'Phòng ban');
      if ('error' in found) { fail(found.error); continue; }
      departmentId = found.item.id;
    }
    const key = taskKey(d.title, assigneeId, d.dueDate);
    const dup = seen.get(key);
    if (dup) { fail(`Trùng với dòng ${dup} (cùng tiêu đề, người thực hiện và hạn)`); continue; }
    seen.set(key, r.row);
    out.valid.push({ ...r, existingId: existing.get(key) ?? null, refs: { assigneeId, reviewerId, departmentId } satisfies TaskRefs });
  }
  return out;
}

async function resolveEmployees(ctx: AuthContext, rows: ImportRow<EmployeeImportRow>[], mode: DuplicateMode): Promise<Resolved> {
  const [employees, users, departments, positions, roles, scopeIds] = await Promise.all([
    prisma.employee.findMany({ select: { id: true, code: true, email: true } }),
    prisma.user.findMany({ select: { username: true, employeeId: true } }),
    prisma.department.findMany({ select: { id: true, code: true, name: true } }),
    prisma.position.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true } }),
    prisma.role.findMany({ select: { id: true, code: true, name: true } }),
    visibleEmployeeIds(ctx),
  ]);
  const byCode = new Map(employees.map((e) => [e.code.toLowerCase(), e]));
  const byEmail = new Map(employees.filter((e) => e.email).map((e) => [e.email!.toLowerCase(), e.id]));
  const userByName = new Map(users.map((u) => [u.username.toLowerCase(), u.employeeId]));
  const hasAccount = new Set(users.map((u) => u.employeeId));
  const inFile = new Set(rows.map((r) => r.data.code.toLowerCase()));
  const seenEmail = new Map<string, number>();
  const seenUser = new Map<string, number>();
  const out: Resolved = { valid: [], errors: [] };
  const ok: ResolvedRow<EmployeeImportRow, EmployeeRefs>[] = [];

  for (const r of rows) {
    const d = r.data;
    const fail = (message: string) => { out.errors.push({ row: r.row, message }); };
    const current = byCode.get(d.code.toLowerCase());
    if (current && mode === 'skip') { ok.push({ ...r, existingId: current.id, refs: {} }); continue; }
    if (current && scopeIds && !scopeIds.includes(current.id)) { fail('Nhân viên này nằm ngoài phạm vi dữ liệu của bạn'); continue; }

    if (d.email) {
      const email = d.email.toLowerCase();
      const owner = byEmail.get(email);
      if (owner !== undefined && owner !== current?.id) { fail(`Email "${d.email}" đang dùng cho nhân viên khác`); continue; }
      const dup = seenEmail.get(email);
      if (dup) { fail(`Email trùng với dòng ${dup}`); continue; }
      seenEmail.set(email, r.row);
    }
    const refs: EmployeeRefs = {};
    if (d.department) {
      const found = findByCodeOrName(departments, d.department, 'Phòng ban');
      if ('error' in found) { fail(found.error); continue; }
      refs.departmentId = found.item.id;
    }
    if (d.position) {
      const found = findByCodeOrName(positions, d.position, 'Chức vụ');
      if ('error' in found) { fail(found.error); continue; }
      refs.positionId = found.item.id;
    }
    if (d.managerCode && !byCode.has(d.managerCode.toLowerCase()) && !inFile.has(d.managerCode.toLowerCase())) {
      fail(`Không tìm thấy quản lý có mã "${d.managerCode}"`); continue;
    }
    // Người đã có tài khoản thì giữ nguyên tài khoản, không đổi vai trò qua Excel
    if (d.username && !(current && hasAccount.has(current.id))) {
      if (!can(ctx, 'FEATURE_ACCOUNT_MANAGE')) { fail('Bạn không có quyền tạo tài khoản — để trống cột Tên đăng nhập'); continue; }
      if (userByName.has(d.username.toLowerCase())) { fail(`Tên đăng nhập "${d.username}" đã tồn tại`); continue; }
      const dup = seenUser.get(d.username.toLowerCase());
      if (dup) { fail(`Tên đăng nhập trùng với dòng ${dup}`); continue; }
      const found = findByCodeOrName(roles, d.role ?? '', 'Vai trò');
      if ('error' in found) { fail(found.error); continue; }
      if (found.item.code === 'ADMIN') { fail('Không cấp vai trò quản trị hệ thống qua Excel — hãy gán trong màn Tài khoản'); continue; }
      seenUser.set(d.username.toLowerCase(), r.row);
      refs.roleId = found.item.id;
    }
    ok.push({ ...r, existingId: current?.id ?? null, refs });
  }

  const { ordered, cyclic } = orderByManager(ok);
  for (const r of cyclic) out.errors.push({ row: r.row, message: 'Quản lý trực tiếp trong file tạo thành vòng lặp' });
  out.valid = ordered;
  out.errors.sort((a, b) => a.row - b.row);
  return out;
}

async function resolveAssets(ctx: AuthContext, rows: ImportRow<AssetImportRow>[], mode: DuplicateMode): Promise<Resolved> {
  const codes = rows.flatMap((r) => (r.data.assetCode ? [r.data.assetCode] : []));
  const serials = rows.flatMap((r) => (r.data.serialNumber ? [r.data.serialNumber] : []));
  const [assets, employees] = await Promise.all([
    prisma.asset.findMany({
      where: { OR: [{ assetCode: { in: codes, mode: 'insensitive' } }, { serialNumber: { in: serials, mode: 'insensitive' } }] },
      select: { id: true, assetCode: true, serialNumber: true, status: true, currentAssigneeId: true },
    }),
    prisma.employee.findMany({ where: { status: 'ACTIVE' }, select: { id: true, code: true } }),
  ]);
  const byCode = new Map(assets.map((a) => [a.assetCode.toLowerCase(), a]));
  const bySerial = new Map(assets.filter((a) => a.serialNumber).map((a) => [a.serialNumber!.toLowerCase(), a]));
  const employeeByCode = new Map(employees.map((e) => [e.code.toLowerCase(), e.id]));
  const seenSerial = new Map<string, number>();
  const seenId = new Map<number, number>();
  const out: Resolved = { valid: [], errors: [] };

  for (const r of rows) {
    const d = r.data;
    const fail = (message: string) => { out.errors.push({ row: r.row, message }); };
    const codeHit = d.assetCode ? byCode.get(d.assetCode.toLowerCase()) : undefined;
    const serialHit = d.serialNumber ? bySerial.get(d.serialNumber.toLowerCase()) : undefined;
    // Có mã thì theo mã; serial thuộc tài sản khác là nhập nhầm, không tự gộp hai máy
    if (d.assetCode && serialHit && serialHit.id !== codeHit?.id) { fail(`Số serial "${d.serialNumber}" đang thuộc tài sản ${serialHit.assetCode}`); continue; }
    if (d.serialNumber) {
      const dup = seenSerial.get(d.serialNumber.toLowerCase());
      if (dup) { fail(`Số serial trùng với dòng ${dup}`); continue; }
      seenSerial.set(d.serialNumber.toLowerCase(), r.row);
    }
    const current = codeHit ?? serialHit;
    if (current) {
      const dup = seenId.get(current.id);
      if (dup) { fail(`Cùng một tài sản với dòng ${dup}`); continue; }
      seenId.set(current.id, r.row);
      if (mode === 'skip') { out.valid.push({ ...r, existingId: current.id, refs: {} }); continue; }
    }
    if (current ? !can(ctx, 'FEATURE_ASSET_EDIT') : !can(ctx, 'FEATURE_ASSET_CREATE')) {
      fail(current ? 'Tài sản đã có, bạn không có quyền sửa' : 'Bạn không có quyền thêm tài sản mới'); continue;
    }
    const refs: AssetRefs = {};
    if (d.holderCode) {
      const holderId = employeeByCode.get(d.holderCode.toLowerCase());
      if (!holderId) { fail(`Không tìm thấy nhân viên đang làm có mã "${d.holderCode}"`); continue; }
      if (holderId !== current?.currentAssigneeId) {
        if (!can(ctx, 'FEATURE_ASSET_ASSIGN')) { fail('Bạn không có quyền cấp phát — để trống cột Mã người đang giữ'); continue; }
        if (current && !['IN_STOCK', 'IN_USE'].includes(current.status)) { fail('Tài sản đang sửa, hỏng, mất hoặc đã thanh lý nên không cấp phát được'); continue; }
        refs.holderId = holderId;
      }
    }
    out.valid.push({ ...r, existingId: current?.id ?? null, refs });
  }
  return out;
}
