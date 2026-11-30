import { randomBytes } from 'node:crypto';

/**
 * Thông báo lỗi an toàn để trả cho người dùng.
 * - Lỗi nghiệp vụ do code chủ động ném (`new Error('…')`) giữ nguyên nội dung.
 * - Lỗi dữ liệu nhập (zod) trả về dòng đầu tiên.
 * - Lỗi hệ thống (Prisma, mạng, lập trình…) chỉ trả thông báo chung kèm mã; chi tiết nằm trong log.
 * - Lệnh điều hướng của Next (redirect, notFound) được ném tiếp, để hết phiên thì về đúng trang đăng nhập.
 */
export function publicError(error: unknown, fallback: string): string {
  const e = (error && typeof error === 'object' ? error : {}) as {
    name?: unknown; message?: unknown; digest?: unknown; code?: unknown; issues?: { message?: unknown }[];
  };
  if (typeof e.digest === 'string' && /^(NEXT_|BAILOUT_|DYNAMIC_)/.test(e.digest)) throw error;
  if (Array.isArray(e.issues)) return typeof e.issues[0]?.message === 'string' ? e.issues[0].message : fallback;
  if (error instanceof Error && e.name === 'Error' && e.code === undefined && error.cause === undefined && error.message) return error.message;

  const ref = randomBytes(4).toString('hex');
  console.error(`[error ${ref}] ${fallback}:`, error);
  return `${fallback} (mã lỗi ${ref})`;
}
