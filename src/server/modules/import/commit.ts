import 'server-only';
import { randomInt } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import type { AuthContext } from '@/server/auth/context';
import { writeAudit } from '@/server/lib/audit';
import { saveCustomer } from '@/server/modules/customer/service';
import { saveSparePart } from '@/server/modules/spare-parts/service';
import { createTaskRecord } from '@/server/modules/task/create';
import { notify } from '@/server/modules/notify/service';
import { saveEmployeeAs, type EmployeeInput } from '@/server/modules/org/employee-service';
import { createAccountAction } from '@/server/modules/org/employee-actions';
import { assignAssetAction, saveAssetAction } from '@/server/modules/asset/actions';
import type { AssetImportRow, CustomerImportRow, EmployeeImportRow, ImportKind, SparePartImportRow, TaskImportRow } from './definitions';
import type { AssetRefs, EmployeeRefs, ResolvedRow, TaskRefs } from './resolve';
import { mergeProvided } from './parse';

export type DuplicateMode = 'update' | 'skip';

export interface CommitResult {
  created: number;
  updated: number;
  skipped: number;
  failed: { row: number; message: string }[];
  /** Mật khẩu tạm của tài khoản vừa tạo — chỉ trả về một lần, không lưu và không ghi nhật ký. */
  credentials?: { code: string; fullName: string; username: string; password: string }[];
}

const CHUNK = 200;
/** Route chạy tối đa 60 giây: dừng sớm và báo các dòng còn lại thay vì bị ngắt giữa chừng. */
const TIME_BUDGET_MS = 45_000;
const OUT_OF_TIME = 'Chưa kịp xử lý — nhập lại chính file này và chọn "Bỏ qua" dòng đã có';

const errorText = (e: unknown) => {
  if ((e as { code?: string })?.code?.startsWith?.('P')) return 'Không ghi được dòng này (dữ liệu trùng hoặc không hợp lệ)';
  return e instanceof Error ? e.message : String(e);
};

/** Một dòng lỗi không làm hỏng cả file: trả lại kèm số dòng. */
export async function commitImport(ctx: AuthContext, kind: ImportKind, rows: ResolvedRow[], mode: DuplicateMode): Promise<CommitResult> {
  const out: CommitResult = { created: 0, updated: 0, skipped: 0, failed: [] };
  const deadline = Date.now() + TIME_BUDGET_MS;

  const each = async <T, X>(list: ResolvedRow[], run: (r: ResolvedRow<T, X>) => Promise<'created' | 'updated' | 'skipped'>) => {
    for (const r of list) {
      if (Date.now() > deadline) { out.failed.push({ row: r.row, message: OUT_OF_TIME }); continue; }
      try {
        out[await run(r as ResolvedRow<T, X>)]++;
      } catch (e) {
        out.failed.push({ row: r.row, message: errorText(e) });
      }
    }
  };

  switch (kind) {
    case 'customers':
      for (let i = 0; i < rows.length; i += CHUNK) await commitCustomers(rows.slice(i, i + CHUNK), mode, each);
      break;
    case 'spare-parts':
      for (let i = 0; i < rows.length; i += CHUNK) await commitSpareParts(rows.slice(i, i + CHUNK), mode, each);
      break;
    case 'tasks': await commitTasks(ctx, rows, each); break;
    case 'employees': out.credentials = await commitEmployees(ctx, rows, mode, each); break;
    case 'assets': await commitAssets(rows, mode, each); break;
  }
  return out;
}

type Each = <T, X>(list: ResolvedRow[], run: (r: ResolvedRow<T, X>) => Promise<'created' | 'updated' | 'skipped'>) => Promise<void>;

async function commitCustomers(rows: ResolvedRow[], mode: DuplicateMode, each: Each) {
  const data = rows.map((r) => r.data as CustomerImportRow);
  const existing = await prisma.customer.findMany({
    where: {
      OR: [
        { code: { in: data.flatMap((d) => (d.code ? [d.code] : [])), mode: 'insensitive' } },
        { phone: { in: data.filter((d) => !d.code).map((d) => d.phone) } },
      ],
    },
    select: { id: true, name: true, code: true, contactName: true, phone: true, email: true, address: true, notes: true },
  });
  const byCode = new Map(existing.map((c) => [c.code.toLowerCase(), c]));
  const byPhone = new Map(existing.map((c) => [c.phone, c]));
  await each<CustomerImportRow, object>(rows, async ({ data: d, provided }) => {
    // Có mã thì khớp theo mã; không có mã thì khớp theo số điện thoại để khỏi tạo khách trùng
    const current = d.code ? byCode.get(d.code.toLowerCase()) : byPhone.get(d.phone);
    if (!current) { await saveCustomer(null, d); return 'created'; }
    if (mode === 'skip') return 'skipped';
    const { id, ...fields } = current;
    await saveCustomer(id, mergeProvided(fields, d, provided) as Parameters<typeof saveCustomer>[1]);
    return 'updated';
  });
}

async function commitSpareParts(rows: ResolvedRow[], mode: DuplicateMode, each: Each) {
  const existing = await prisma.inventoryItem.findMany({
    where: { itemCode: { in: rows.map((r) => (r.data as SparePartImportRow).itemCode), mode: 'insensitive' } },
  });
  const byCode = new Map(existing.map((c) => [c.itemCode.toLowerCase(), c]));
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  await each<SparePartImportRow, object>(rows, async ({ data: d, provided }) => {
    const current = byCode.get(d.itemCode.toLowerCase());
    if (!current) { await saveSparePart(null, d); return 'created'; }
    if (mode === 'skip') return 'skipped';
    const fields = {
      ...current,
      costPrice: n(current.costPrice), sellingPrice: n(current.sellingPrice), priceEur: n(current.priceEur), priceUsd: n(current.priceUsd),
      leadTimeDays: current.leadTimeDays ?? 14,
    };
    await saveSparePart(current.id, mergeProvided(fields, d, provided) as unknown as SparePartImportRow);
    return 'updated';
  });
}

async function commitTasks(ctx: AuthContext, rows: ResolvedRow[], each: Each) {
  const assigned = new Map<number, string[]>();
  await each<TaskImportRow, TaskRefs>(rows, async ({ data: d, refs, existingId }) => {
    if (existingId) return 'skipped'; // Excel chỉ tạo việc mới, không sửa việc đang chạy
    const task = await createTaskRecord(ctx, {
      data: {
        title: d.title, description: d.description ?? null, ...refs, priority: d.priority as never,
        startDate: d.startDate ? new Date(d.startDate) : null, dueDate: d.dueDate ? new Date(d.dueDate) : null,
        estimateHours: d.estimateHours ?? null, tags: d.tags ?? null,
      },
      status: 'TODO', progress: 0, checklist: d.checklist,
    });
    if (refs.assigneeId && refs.assigneeId !== ctx.employeeId) {
      assigned.set(refs.assigneeId, [...(assigned.get(refs.assigneeId) ?? []), `• ${task.code} ${task.title}`]);
    }
    return 'created';
  });

  // Mỗi người một tin tổng hợp. Việc đã ghi xong nên lỗi gửi tin không được làm hỏng kết quả nhập
  await Promise.all([...assigned].map(([employeeId, items]) =>
    notify({
      templateCode: 'TASK_IMPORT_ASSIGNED',
      employeeIds: [employeeId],
      linkPath: '/tasks?mine=1',
      vars: {
        count: items.length, creator: ctx.fullName,
        items: [...items.slice(0, 10), ...(items.length > 10 ? [`… và ${items.length - 10} việc khác`] : [])].join('\n'),
      },
    }).catch((e) => console.error('[import tasks notify]', e)),
  ));
}

/** Mật khẩu tạm ngẫu nhiên, bỏ ký tự dễ nhầm (0/O, 1/l/I); luôn có chữ và số. */
function temporaryPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ';
  const digits = '23456789';
  const from = (set: string, len: number) => Array.from({ length: len }, () => set[randomInt(set.length)]).join('');
  return `${from(letters, 4)}${from(digits, 3)}${from(letters + digits, 5)}`;
}

async function commitEmployees(ctx: AuthContext, rows: ResolvedRow[], mode: DuplicateMode, each: Each) {
  const credentials: NonNullable<CommitResult['credentials']> = [];
  const managers = await prisma.employee.findMany({ select: { id: true, code: true } });
  const idByCode = new Map(managers.map((m) => [m.code.toLowerCase(), m.id]));
  const day = (v: Date | null) => v?.toISOString().slice(0, 10) ?? null;

  await each<EmployeeImportRow, EmployeeRefs>(rows, async ({ data: d, refs, existingId }) => {
    if (existingId && mode === 'skip') return 'skipped';
    const managerId = d.managerCode ? idByCode.get(d.managerCode.toLowerCase()) : undefined;
    if (d.managerCode && !managerId) throw new Error(`Quản lý "${d.managerCode}" chưa được tạo (dòng của quản lý bị lỗi)`);

    // Chỉ gồm các ô có điền, nên cập nhật không xoá thông tin đang có
    const filled = Object.fromEntries(Object.entries({
      fullName: d.fullName, email: d.email, phone: d.phone, employmentType: d.employmentType, joinDate: d.joinDate, note: d.note,
      departmentId: refs.departmentId, positionId: refs.positionId, managerId,
    }).filter(([, v]) => v !== undefined)) as Partial<EmployeeInput>;

    let id = existingId;
    if (id) {
      const cur = await prisma.employee.findUniqueOrThrow({ where: { id } });
      await saveEmployeeAs(ctx, id, {
        code: cur.code, fullName: cur.fullName, email: cur.email, phone: cur.phone, departmentId: cur.departmentId, positionId: cur.positionId,
        managerId: cur.managerId, workShiftId: cur.workShiftId, employmentType: cur.employmentType, status: cur.status, gender: cur.gender,
        dateOfBirth: day(cur.dateOfBirth), joinDate: day(cur.joinDate), note: cur.note, ...filled,
      });
    } else {
      id = (await saveEmployeeAs(ctx, null, {
        code: d.code, fullName: d.fullName, departmentId: null, positionId: null, managerId: null, workShiftId: null,
        employmentType: 'FULL_TIME', status: 'ACTIVE', ...filled,
      })).id;
      idByCode.set(d.code.toLowerCase(), id);
    }
    await writeAudit({ actorId: ctx.userId, entityType: 'Employee', entityId: id, action: existingId ? 'UPDATE' : 'CREATE', diff: { ...filled, via: 'EXCEL' } });

    if (d.username && refs.roleId) {
      const password = temporaryPassword();
      const r = await createAccountAction({ employeeId: id, username: d.username, password, roleIds: [refs.roleId], mustChangePassword: true });
      if (!r.ok) throw new Error(`Đã lưu nhân viên nhưng chưa tạo được tài khoản: ${r.message}`);
      credentials.push({ code: d.code, fullName: d.fullName, username: d.username, password });
    }
    return existingId ? 'updated' : 'created';
  });
  return credentials;
}

async function commitAssets(rows: ResolvedRow[], mode: DuplicateMode, each: Each) {
  const day = (v: Date | null) => v?.toISOString().slice(0, 10) ?? null;
  await each<AssetImportRow, AssetRefs>(rows, async ({ data, provided, refs, existingId }) => {
    if (existingId && mode === 'skip') return 'skipped';
    const { holderCode: _holder, ...d } = data;
    let payload: Record<string, unknown> = { ...d, status: 'IN_STOCK' };
    if (existingId) {
      const cur = await prisma.asset.findUniqueOrThrow({ where: { id: existingId } });
      const merged = mergeProvided({
        name: cur.name, assetCode: cur.assetCode, category: cur.category, brand: cur.brand, model: cur.model, serialNumber: cur.serialNumber,
        status: cur.status, purchaseDate: day(cur.purchaseDate), purchasePrice: cur.purchasePrice === null ? null : Number(cur.purchasePrice),
        supplier: cur.supplier, warrantyMonths: cur.warrantyMonths, warrantyExpiresAt: day(cur.warrantyExpiresAt),
        location: cur.location, notes: cur.notes, specs: cur.specs,
      }, d, provided);
      // Đổi ngày mua / số tháng bảo hành thì để hệ thống tính lại ngày hết hạn
      const recalc = (provided.includes('purchaseDate') || provided.includes('warrantyMonths')) && merged.purchaseDate && merged.warrantyMonths;
      payload = { ...merged, assetCode: cur.assetCode, warrantyExpiresAt: recalc ? null : merged.warrantyExpiresAt };
    }
    const saved = await saveAssetAction(existingId, payload);
    if (!saved.ok || !saved.id) throw new Error(saved.message);
    if (refs.holderId) {
      const r = await assignAssetAction(saved.id, { employeeId: refs.holderId, handoverNote: 'Cấp phát khi nhập Excel' });
      if (!r.ok) throw new Error(`Đã lưu tài sản nhưng chưa cấp phát được: ${r.message}`);
    }
    return existingId ? 'updated' : 'created';
  });
}
