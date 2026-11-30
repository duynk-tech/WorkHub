import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_PATHS = [
  '/login',
  '/sw.js',
  '/manifest.webmanifest',
  '/api/pwa-icon',
  '/3d',
  '/api/auth/google',
  '/install',
  '/api/zalo',
  '/api/mcp',
  '/api/cron',
  '/api/health',
  '/api/csp-report',
  '/api/space3d/public',
  '/api/space3d/ai-chat', // Trợ lý AI tư vấn sản phẩm cho khách tham quan (có giới hạn tần suất)
];

// Chỉ khớp chính xác. Ứng dụng OAuth đọc cấu hình trước khi có phiên; trang đồng ý tự kiểm tra
// đăng nhập và giữ nguyên tham số khi chuyển sang trang đăng nhập.
const PUBLIC_EXACT_PATHS = new Set([
  '/.well-known/oauth-authorization-server',
  '/.well-known/oauth-protected-resource',
  '/.well-known/openid-configuration',
  '/oauth/authorize',
]);

/**
 * CSP ở chế độ CHỈ BÁO CÁO: trình duyệt không chặn gì, chỉ báo vi phạm về /api/csp-report.
 * Xem báo cáo khoảng một tuần (nhất là phần 3D, in ấn, Realtime) rồi mới bật chặn.
 */
function withCsp(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' blob: data: https://*.supabase.co wss://*.supabase.co",
    "media-src 'self' blob: data: https://*.supabase.co",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
    'report-uri /api/csp-report',
  ].join('; ');
  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy-report-only', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy-Report-Only', csp);
  return res;
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const host = (req.headers.get('host') || '').toLowerCase();

  // Hỗ trợ tách subdomain riêng (VD: 3d.timcorp.vn hoặc 3d-worker-console.vercel.app)
  if ((host.startsWith('3d.') || host.startsWith('3d-')) && pathname === '/') {
    const url = req.nextUrl.clone();
    url.pathname = '/3d';
    return NextResponse.rewrite(url);
  }

  if (PUBLIC_EXACT_PATHS.has(pathname) || PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return withCsp(req);
  }

  // Chỉ kiểm tra sự hiện diện của cookie ở tầng middleware (Edge).
  // Việc xác thực chữ ký và quyền do layout/server action thực hiện.
  const hasSession = req.cookies.has('workhub_session');
  if (!hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }
  return withCsp(req);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|glb|gltf)$).*)'],
};
