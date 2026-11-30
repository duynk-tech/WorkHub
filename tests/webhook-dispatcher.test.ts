import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { dispatchOutboundWebhook } from '@/server/modules/webhook/dispatcher';
import { encryptSecret, hmacSha256 } from '@/lib/crypto';
import { webhookRequest } from '@/server/security/outbound-http';
import { prisma } from '@/lib/prisma';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    outboundWebhook: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
  },
}));

// Kiểm tra địa chỉ và ghim IP được test riêng trong security-hardening.test.ts
vi.mock('@/server/security/outbound-http', () => ({ webhookRequest: vi.fn() }));

describe('Outbound Webhook Dispatcher', () => {

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => vi.unstubAllEnvs());

  it('trả về mảng rỗng nếu không có webhook nào kích hoạt', async () => {
    vi.mocked(prisma.outboundWebhook.findMany).mockResolvedValue([]);
    const results = await dispatchOutboundWebhook('task.created', { id: 1 });
    expect(results).toEqual([]);
    expect(prisma.outboundWebhook.findMany).toHaveBeenCalledWith({ where: { isActive: true } });
  });

  it('lọc webhook theo đúng sự kiện đăng ký hoặc wildcard', async () => {
    const mockWebhooks = [
      { id: 1, name: 'Task Hook', url: 'https://hook1.example.com', events: 'task.created,task.completed', secret: null, isActive: true },
      { id: 2, name: 'Leave Hook', url: 'https://hook2.example.com', events: 'leave.submitted', secret: 'sec123', isActive: true },
      { id: 3, name: 'All Hook', url: 'https://hook3.example.com', events: '*', secret: 'allsec', isActive: true },
    ];
    vi.mocked(prisma.outboundWebhook.findMany).mockResolvedValue(mockWebhooks as never);

    let calledUrls: string[] = [];
    vi.mocked(webhookRequest).mockImplementation(async (url) => {
      calledUrls.push(url);
      return { ok: true, status: 200 } as Response;
    });

    const results = await dispatchOutboundWebhook('task.created', { taskId: 99 });

    // Chỉ có webhook 1 (task.created) và webhook 3 (*) được gọi, webhook 2 bị bỏ qua
    expect(calledUrls).toEqual(['https://hook1.example.com', 'https://hook3.example.com']);
    expect(results.length).toBe(2);
    expect(results[0].success).toBe(true);
    expect(results[1].success).toBe(true);
  });

  it('gửi đúng Header và chữ ký HMAC-SHA256 khi có secret', async () => {
    const mockWebhooks = [
      { id: 10, name: 'Signed Hook', url: 'https://api.example.com/webhook', events: 'attendance.checkin', secret: 'my-super-secret', isActive: true },
    ];
    vi.mocked(prisma.outboundWebhook.findMany).mockResolvedValue(mockWebhooks as never);

    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';

    vi.mocked(webhookRequest).mockImplementation(async (_url, headers, body) => {
      capturedHeaders = headers;
      capturedBody = body;
      return { ok: true, status: 200 } as Response;
    });

    await dispatchOutboundWebhook('attendance.checkin', { employeeId: 5, lateMinutes: 0 });

    expect(capturedHeaders['Content-Type']).toBe('application/json');
    expect(capturedHeaders['X-WorkHub-Event']).toBe('attendance.checkin');
    expect(capturedHeaders['X-WorkHub-Delivery']).toBeDefined();

    const expectedSignature = hmacSha256('my-super-secret', capturedBody);
    expect(capturedHeaders['X-WorkHub-Signature']).toBe(expectedSignature);

    const parsed = JSON.parse(capturedBody);
    expect(parsed.event).toBe('attendance.checkin');
    expect(parsed.data).toEqual({ employeeId: 5, lateMinutes: 0 });

    expect(prisma.outboundWebhook.update).toHaveBeenCalledWith({
      where: { id: 10 },
      data: expect.objectContaining({ lastStatus: 200 }),
    });
  });

  it('xử lý lỗi kết nối mượt mà và cập nhật status = 0 mà không văng ngoại lệ', async () => {
    const mockWebhooks = [
      { id: 20, name: 'Failing Hook', url: 'https://bad-domain.invalid', events: '*', secret: null, isActive: true },
    ];
    vi.mocked(prisma.outboundWebhook.findMany).mockResolvedValue(mockWebhooks as never);

    vi.mocked(webhookRequest).mockRejectedValue(new Error('Network connection timeout'));

    const results = await dispatchOutboundWebhook('task.completed', { id: 123 });

    expect(results.length).toBe(1);
    expect(results[0].success).toBe(false);
    expect(results[0].status).toBe(0);
    expect(results[0].error).toContain('Network connection timeout');

    expect(prisma.outboundWebhook.update).toHaveBeenCalledWith({
      where: { id: 20 },
      data: expect.objectContaining({ lastStatus: 0 }),
    });
  });

  it('ký bằng secret đã giải mã; không giải mã được thì không gửi', async () => {
    vi.stubEnv('APP_ENCRYPTION_KEY', 'a'.repeat(64));
    const hook = { id: 30, name: 'Hook', url: 'https://api.example.com', events: '*', secret: encryptSecret('khoa-that'), isActive: true };
    vi.mocked(prisma.outboundWebhook.findMany).mockResolvedValue([hook] as never);
    vi.mocked(webhookRequest).mockResolvedValue(new Response(null, { status: 204 }));

    await dispatchOutboundWebhook('task.created', { id: 1 });
    const [, headers, body] = vi.mocked(webhookRequest).mock.calls[0];
    expect(headers['X-WorkHub-Signature']).toBe(hmacSha256('khoa-that', body));

    vi.mocked(webhookRequest).mockClear();
    vi.stubEnv('APP_ENCRYPTION_KEY', 'b'.repeat(64));
    expect((await dispatchOutboundWebhook('task.created', { id: 1 }))[0].success).toBe(false);
    expect(webhookRequest).not.toHaveBeenCalled();
  });
});
