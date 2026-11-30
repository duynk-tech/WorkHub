import { NextResponse } from 'next/server';
import { requireAuth, can } from '@/server/auth/context';
import { prisma } from '@/lib/prisma';
import { EMPLOYMENT_TYPE, TASK_PRIORITY } from '@/lib/enums';
import { IMPORT_DEFINITIONS, IMPORT_META, isImportKind, type ImportKind } from '@/server/modules/import/definitions';
import { streamXlsxResponse } from '@/server/lib/excel';

export const dynamic = 'force-dynamic';

/** Các giá trị được chấp nhận, đặt ở sheet "Danh mục" để người dùng chép cho đúng. */
async function catalog(kind: ImportKind, withRoles: boolean): Promise<[string, string][]> {
  if (kind === 'assets') {
    return ['Laptop', 'Máy tính để bàn', 'Màn hình', 'Điện thoại', 'Thiết bị mạng', 'Máy in', 'Thiết bị ngoại vi', 'Khác'].map((v) => ['Loại', v]);
  }
  if (kind !== 'tasks' && kind !== 'employees') return [];
  const departments = await prisma.department.findMany({ orderBy: { path: 'asc' }, select: { code: true, name: true } });
  const rows: [string, string][] = departments.map((d) => ['Phòng ban (dùng mã hoặc tên)', `${d.code} — ${d.name}`]);
  if (kind === 'tasks') return [...rows, ...Object.values(TASK_PRIORITY).map((p): [string, string] => ['Ưu tiên', p.label])];
  const [positions, roles] = await Promise.all([
    prisma.position.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true } }),
    withRoles ? prisma.role.findMany({ where: { code: { not: 'ADMIN' } }, orderBy: { sortOrder: 'asc' }, select: { code: true, name: true } }) : [],
  ]);
  return [
    ...rows,
    ...positions.map((p): [string, string] => ['Chức vụ (dùng mã hoặc tên)', `${p.code} — ${p.name}`]),
    ...Object.values(EMPLOYMENT_TYPE).map((v): [string, string] => ['Loại hợp đồng', v]),
    ...roles.map((r): [string, string] => ['Vai trò (dùng mã hoặc tên)', `${r.code} — ${r.name}`]),
  ];
}

/** File mẫu: tiêu đề cột (bắt buộc có dấu *), một dòng ví dụ (tự bỏ qua khi nhập) và sheet danh mục. */
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const ctx = await requireAuth();
  const { kind } = await params;
  if (!isImportKind(kind)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (!IMPORT_META[kind].permissions.some((p) => can(ctx, p))) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const def = IMPORT_DEFINITIONS[kind];
  const columns = def.columns.map((c) => ({ header: c.required ? `${c.header} *` : c.header, key: c.key, width: c.width ?? 18 }));
  const values = await catalog(kind, can(ctx, 'FEATURE_ACCOUNT_MANAGE'));
  return streamXlsxResponse(`mau-nhap-${def.kind}.xlsx`, async (wb) => {
    await wb.sheet(def.label, columns, (sheet) => {
      sheet.add(Object.fromEntries(def.columns.map((c) => [c.key, c.example ?? ''])));
    });
    if (values.length) {
      await wb.sheet('Danh mục', [{ header: 'Cột', key: 'column', width: 32 }, { header: 'Giá trị dùng được', key: 'value', width: 44 }], (sheet) => {
        for (const [column, value] of values) sheet.add({ column, value });
      });
    }
  });
}
