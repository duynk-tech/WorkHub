import { NextResponse, type NextRequest } from 'next/server';
import ExcelJS from 'exceljs';
import { revalidatePath } from 'next/cache';
import { requireAuth, can } from '@/server/auth/context';
import { writeAudit } from '@/server/lib/audit';
import { IMPORT_DEFINITIONS, IMPORT_META, isImportKind } from '@/server/modules/import/definitions';
import { parseImportRows } from '@/server/modules/import/parse';
import { resolveImport } from '@/server/modules/import/resolve';
import { commitImport, type DuplicateMode } from '@/server/modules/import/commit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Nhập Excel hai bước trên cùng một endpoint:
 *  - mode=preview: đọc và kiểm tra, KHÔNG ghi DB — trả số dòng hợp lệ, lỗi kèm số dòng.
 *  - mode=commit: đọc lại chính file đó và ghi; đối chiếu lại từ đầu nên dữ liệu đổi giữa hai bước vẫn an toàn.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const ctx = await requireAuth();
  const { kind } = await params;
  if (!isImportKind(kind)) return NextResponse.json({ ok: false, message: 'Loại dữ liệu không hỗ trợ' }, { status: 404 });
  const meta = IMPORT_META[kind];
  if (!meta.permissions.some((p) => can(ctx, p))) return NextResponse.json({ ok: false, message: 'Bạn không có quyền nhập dữ liệu này' }, { status: 403 });

  const form = await req.formData();
  const file = form.get('file');
  const mode = form.get('mode') === 'commit' ? 'commit' : 'preview';
  const onDuplicate: DuplicateMode = form.get('onDuplicate') === 'skip' ? 'skip' : 'update';
  if (!(file instanceof File)) return NextResponse.json({ ok: false, message: 'Chưa chọn file' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ ok: false, message: 'File quá lớn (tối đa 5MB)' }, { status: 400 });
  if (!/\.xlsx$/i.test(file.name)) return NextResponse.json({ ok: false, message: 'Chỉ nhận file .xlsx (Excel 2007 trở lên)' }, { status: 400 });

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as unknown as ArrayBuffer);
  } catch {
    return NextResponse.json({ ok: false, message: 'Không đọc được file — hãy lưu lại bằng Excel dạng .xlsx' }, { status: 400 });
  }
  const ws = wb.worksheets[0];
  if (!ws) return NextResponse.json({ ok: false, message: 'File không có sheet nào' }, { status: 400 });

  const rows: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    rows[rowNumber - 1] = (row.values as unknown[]).slice(1);
  });
  if (Object.keys(rows).length - 1 > meta.maxRows) return NextResponse.json({ ok: false, message: `Tối đa ${meta.maxRows} dòng mỗi lần nhập` }, { status: 400 });

  const def = IMPORT_DEFINITIONS[kind];
  const parsed = parseImportRows<unknown>(Array.from(rows, (r) => r ?? []), def as never);
  if (parsed.missingColumns.length) {
    return NextResponse.json({ ok: false, message: `Thiếu cột bắt buộc: ${parsed.missingColumns.join(', ')}. Hãy dùng file mẫu.` }, { status: 400 });
  }

  const resolved = await resolveImport(kind, ctx, parsed.valid, onDuplicate);
  const errors = [...parsed.errors, ...resolved.errors].sort((x, y) => x.row - y.row);

  if (mode === 'preview') {
    return NextResponse.json({
      ok: true,
      totalRows: parsed.totalRows,
      validCount: resolved.valid.length,
      existingCount: resolved.valid.filter((r) => r.existingId !== null).length,
      errors: errors.slice(0, 100),
      errorCount: errors.length,
    });
  }

  const result = await commitImport(ctx, kind, resolved.valid, onDuplicate);
  await writeAudit({
    actorId: ctx.userId,
    entityType: meta.entityType,
    entityId: null,
    action: 'IMPORT_EXCEL',
    // Không đưa result.credentials vào nhật ký
    diff: { file: file.name, created: result.created, updated: result.updated, skipped: result.skipped, failed: result.failed.length, invalid: errors.length },
  });
  revalidatePath(meta.path);
  return NextResponse.json({ ok: true, ...result, invalid: errors.length }, { headers: { 'Cache-Control': 'no-store' } });
}
