'use server';

import { publicError } from '@/server/lib/public-error';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { assertCanPlaceDepartment, loadActorScope } from '@/server/auth/privilege';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/server/auth/context';
import {
  createDepartment, updateDepartment, deleteDepartment, rebuildTreePaths, verifyTreeIntegrity,
} from './department-service';
import { writeAudit } from '@/server/lib/audit';

const schema = z.object({
  code: z.string().min(1, 'Nhập mã phòng ban').max(64),
  name: z.string().min(1, 'Nhập tên phòng ban').max(191),
  parentId: z.number().int().nullable(),
  managerId: z.number().int().nullable(),
  email: z.string().email('Email không hợp lệ').nullable().or(z.literal('')),
  phone: z.string().max(32).nullable().or(z.literal('')),
  costCenter: z.string().max(64).nullable().or(z.literal('')),
  description: z.string().nullable().or(z.literal('')),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

export type DepartmentFormInput = z.input<typeof schema>;
export interface Result { ok: boolean; message: string }

async function currentParentId(id: number) {
  return (await prisma.department.findUnique({ where: { id }, select: { parentId: true } }))?.parentId ?? null;
}

export async function saveDepartmentAction(id: number | null, raw: DepartmentFormInput): Promise<Result> {
  const ctx = await requirePermission('FEATURE_DEPARTMENT_MANAGE');
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ' };

  const input = {
    ...parsed.data,
    email: parsed.data.email || null,
    phone: parsed.data.phone || null,
    costCenter: parsed.data.costCenter || null,
    description: parsed.data.description || null,
  };

  try {
    assertCanPlaceDepartment(await loadActorScope(ctx), id, input.parentId ?? null, id ? await currentParentId(id) : undefined);
    const result = id ? await updateDepartment(id, input) : await createDepartment(input);
    await writeAudit({
        actorId: ctx.userId, entityType: 'Department', entityId: String(id ?? (result as { id?: number })?.id ?? ''),
        action: id ? 'UPDATE' : 'CREATE', diff: input as never,
      });
    revalidatePath('/departments');
    return { ok: true, message: id ? 'Đã cập nhật phòng ban' : 'Đã tạo phòng ban mới' };
  } catch (e) {
    return { ok: false, message: publicError(e, 'Lưu phòng ban thất bại') };
  }
}

export async function deleteDepartmentAction(id: number): Promise<Result> {
  const ctx = await requirePermission('FEATURE_DEPARTMENT_MANAGE');
  try {
    assertCanPlaceDepartment(await loadActorScope(ctx), id, null, null);
    await deleteDepartment(id);
    await writeAudit({ actorId: ctx.userId, entityType: 'Department', entityId: String(id), action: 'DELETE' });
    revalidatePath('/departments');
    return { ok: true, message: 'Đã xóa phòng ban' };
  } catch (e) {
    return { ok: false, message: publicError(e, 'Xóa phòng ban thất bại') };
  }
}

export async function repairTreeAction(): Promise<Result> {
  await requirePermission('FEATURE_DEPARTMENT_MANAGE');
  const issues = await verifyTreeIntegrity();
  if (issues.length === 0) return { ok: true, message: 'Cây phòng ban đang nhất quán, không cần sửa' };
  const fixed = await rebuildTreePaths();
  revalidatePath('/departments');
  return { ok: true, message: `Đã phát hiện ${issues.length} sai lệch và dựng lại ${fixed} nút` };
}
