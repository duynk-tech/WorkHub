import { type NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 8 * 1024;
const MAX_PER_MINUTE = 30;
let windowStart = 0;
let seen = 0;

/** Chỉ giữ nguồn gốc, bỏ đường dẫn và tham số vì chúng có thể chứa dữ liệu riêng. */
function origin(value: unknown): string {
  if (typeof value !== 'string') return '-';
  if (/^(inline|eval|self|data|blob|wasm-eval)$/.test(value)) return value;
  try { return new URL(value).origin.slice(0, 120); } catch { return 'other'; }
}

/** Nhận báo cáo CSP từ trình duyệt và ghi một dòng log. Không lưu vào database. */
export async function POST(req: NextRequest) {
  const done = new Response(null, { status: 204 });
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return done;
  const now = Date.now();
  if (now - windowStart > 60_000) { windowStart = now; seen = 0; }
  if (++seen > MAX_PER_MINUTE) return done;
  try {
    const text = await req.text();
    if (text.length > MAX_BYTES) return done;
    const r = JSON.parse(text)['csp-report'];
    const directive = String(r['effective-directive'] ?? r['violated-directive'] ?? '-').replace(/[^\w -]/g, '').slice(0, 60);
    // Đoạn đầu của đường dẫn đủ để biết màn nào, không kèm mã bản ghi
    const page = new URL(String(r['document-uri'])).pathname.split('/')[1]?.replace(/[^\w-]/g, '').slice(0, 40) || 'root';
    console.warn(`[csp] ${directive} blocked=${origin(r['blocked-uri'])} page=/${page}`);
  } catch { /* báo cáo sai dạng thì bỏ qua */ }
  return done;
}
