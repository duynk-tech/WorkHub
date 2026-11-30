import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({ ctx: vi.fn(), find: vi.fn(), scope: vi.fn(), fetch: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({ prisma: { taskAttachment: { findFirst: h.find } } }));
vi.mock('@/server/auth/context', () => ({ getAuthContext: h.ctx }));
vi.mock('@/server/modules/task/service', () => ({ taskScopeWhere: h.scope }));

import { GET } from '@/app/api/tasks/[id]/attachments/[attachmentId]/route';
import { detectAttachmentMime } from '@/lib/attachment-types';

const BASE = 'https://demo.supabase.co';
const open = (id = '5', attachmentId = '9') =>
  GET(new NextRequest(`https://x.test/api/tasks/${id}/attachments/${attachmentId}`), { params: Promise.resolve({ id, attachmentId }) });
const file = (filePath: string) => ({ fileName: 'Hợp đồng.pdf', filePath, mimeType: 'application/pdf' });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('SUPABASE_URL', BASE);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
  vi.stubEnv('SUPABASE_PRIVATE_BUCKET', 'workhub-private');
  vi.stubEnv('SUPABASE_STORAGE_BUCKET', 'uploads');
  vi.stubGlobal('fetch', h.fetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  h.ctx.mockResolvedValue({ employeeId: 1 });
  h.scope.mockResolvedValue({ assigneeId: 1 });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('Mở tệp đính kèm', () => {
  it('chưa đăng nhập: 401, không truy vấn gì', async () => {
    h.ctx.mockResolvedValue(null);
    expect((await open()).status).toBe(401);
    expect(h.find).not.toHaveBeenCalled();
  });

  it('luôn lọc theo đúng công việc và phạm vi dữ liệu; ngoài phạm vi trả 404', async () => {
    h.find.mockResolvedValue(null);
    expect((await open()).status).toBe(404);
    expect(h.find.mock.calls[0][0].where).toEqual({ id: 9, taskId: 5, task: { assigneeId: 1 } });
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('mã không hợp lệ trả 404 mà không truy vấn', async () => {
    for (const id of ['0', '-1', '1e3', '5 OR 1=1', '99999999999']) expect((await open(id)).status).toBe(404);
    expect(h.find).not.toHaveBeenCalled();
  });

  it('được xem: chuyển tới liên kết ký 60 giây, tải về, không lưu cache', async () => {
    h.find.mockResolvedValue(file('private:tasks/5/a-1.pdf'));
    h.fetch.mockResolvedValue(json({ signedURL: '/object/sign/workhub-private/tasks/5/a-1.pdf?token=t' }));
    const res = await open();
    expect(res.status).toBe(302);
    expect(JSON.parse(h.fetch.mock.calls[0][1].body)).toEqual({ expiresIn: 60 });
    const url = new URL(res.headers.get('location')!);
    expect(url.origin).toBe(BASE);
    expect(url.searchParams.get('download')).toBe('Hợp đồng.pdf');
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(url.toString()).not.toContain('service-key');
  });

  it('đường dẫn thoát thư mục hoặc phản hồi ký bất thường: không giao tệp', async () => {
    h.find.mockResolvedValue(file('private:../../secrets/a.pdf'));
    expect((await open()).status).toBe(502);
    expect(h.fetch).not.toHaveBeenCalled();
    h.find.mockResolvedValue(file('private:tasks/5/a.pdf'));
    h.fetch.mockResolvedValue(json({ signedURL: 'https://evil.test/x' }));
    expect((await open()).status).toBe(502);
  });

  it('cấu hình nhầm bucket riêng trùng bucket công khai thì dừng', async () => {
    vi.stubEnv('SUPABASE_PRIVATE_BUCKET', 'uploads');
    h.find.mockResolvedValue(file('private:tasks/5/a.pdf'));
    expect((await open()).status).toBe(502);
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('tệp cũ chỉ chuyển hướng tới kho của hệ thống, không theo URL lạ', async () => {
    h.find.mockResolvedValue(file(`${BASE}/storage/v1/object/public/uploads/tasks/5/a.pdf`));
    expect((await open()).status).toBe(302);
    for (const bad of ['https://evil.test/a', `${BASE}.evil.test/storage/v1/object/public/a`, '//evil.test/a', '/uploads/../x', '/uploads/\\evil']) {
      h.find.mockResolvedValue(file(bad));
      expect((await open()).status).toBe(404);
    }
  });
});

describe('Lưu tệp', () => {
  const put = async () => {
    vi.resetModules();
    const { putPrivateFile } = await import('@/lib/private-storage');
    return putPrivateFile('tasks/5/a.pdf', Buffer.from('%PDF-'), 'application/pdf');
  };
  it('từ chối khi bucket công khai hoặc chưa tạo, không tải tệp lên', async () => {
    h.fetch.mockResolvedValue(json({ public: true }));
    await expect(put()).rejects.toThrow('công khai');
    h.fetch.mockResolvedValue(json({}, 404));
    await expect(put()).rejects.toThrow('Chưa có bucket');
    expect(h.fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });
  it('bucket riêng tư: lưu và trả tham chiếu nội bộ, không phải URL', async () => {
    h.fetch.mockImplementation(async (_u: string, init?: RequestInit) => json(init?.method === 'POST' ? {} : { public: false }));
    expect(await put()).toBe('private:tasks/5/a.pdf');
  });
});

describe('Nhận diện loại tệp', () => {
  it('MIME theo máy chủ và nội dung phải khớp đuôi', () => {
    expect(detectAttachmentMime('.PDF', Buffer.from('%PDF-1.7'))).toBe('application/pdf');
    expect(detectAttachmentMime('.txt', Buffer.from('<script>alert(1)</script>'))).toBe('text/plain');
    expect(detectAttachmentMime('.png', Buffer.from('<html>'))).toBeNull();
    expect(detectAttachmentMime('.docx', Buffer.from('MZ....'))).toBeNull();
    expect(detectAttachmentMime('.csv', Buffer.from([65, 0, 66]))).toBeNull();
    expect(detectAttachmentMime('.pdf', Buffer.alloc(0))).toBeNull();
    for (const ext of ['.html', '.svg', '.exe', '.constructor', '']) expect(detectAttachmentMime(ext, Buffer.from('x'))).toBeNull();
  });
});
