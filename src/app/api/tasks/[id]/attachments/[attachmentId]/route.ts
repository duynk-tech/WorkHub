import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthContext } from '@/server/auth/context';
import { deliverPrivateFile, isPrivateRef } from '@/lib/private-storage';
import { taskScopeWhere } from '@/server/modules/task/service';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
const notFound = () => NextResponse.json({ error: 'Không tìm thấy tệp' }, { status: 404, headers: NO_STORE });

/** Mở tệp đính kèm: chỉ người xem được công việc mới nhận được liên kết tải (hạn 60 giây). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; attachmentId: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: 'Bạn cần đăng nhập' }, { status: 401, headers: NO_STORE });

  const { id, attachmentId } = await params;
  // Giới hạn 9 chữ số để vừa kiểu số nguyên của DB
  if (!/^[1-9]\d{0,8}$/.test(id) || !/^[1-9]\d{0,8}$/.test(attachmentId)) return notFound();
  const attachment = await prisma.taskAttachment.findFirst({
    where: { id: Number(attachmentId), taskId: Number(id), task: await taskScopeWhere(ctx) },
    select: { fileName: true, filePath: true, mimeType: true },
  });
  // Không có và không được xem trả lời giống nhau để không lộ tệp nào tồn tại
  if (!attachment) return notFound();

  // Tệp cũ chưa chuyển sang kho riêng: vẫn là liên kết công khai cho tới khi chạy script chuyển đổi
  if (!isPrivateRef(attachment.filePath)) {
    const legacy = legacyUrl(attachment.filePath, _req.url);
    return legacy ? redirect(legacy) : notFound();
  }

  try {
    const file = await deliverPrivateFile(attachment.filePath, attachment.fileName);
    if (file.kind === 'redirect') return redirect(file.url);
    return new NextResponse(new Uint8Array(file.content), {
      headers: {
        ...NO_STORE,
        'Content-Type': attachment.mimeType ?? 'application/octet-stream',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (e) {
    console.error('[task attachment download]', e);
    return NextResponse.json({ error: 'Không mở được tệp, vui lòng thử lại' }, { status: 502, headers: NO_STORE });
  }
}

const redirect = (url: string) => NextResponse.redirect(url, { status: 302, headers: NO_STORE });

/** Chỉ chuyển hướng tới kho tệp của hệ thống, không theo URL tuỳ ý nằm trong DB. */
function legacyUrl(value: string, requestUrl: string): string | null {
  const base = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim().replace(/\/+$/, '');
  if (base && value.startsWith(`${base}/storage/v1/object/public/`)) return value;
  return /^\/uploads\/[^\\]+$/.test(value) && !value.includes('..') ? new URL(value, requestUrl).toString() : null;
}
