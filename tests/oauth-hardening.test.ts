import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  store: new Map<string, unknown>(), user: vi.fn(), redirect: vi.fn((url: string) => { throw new Error(`REDIRECT ${url}`); }), audit: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: h.redirect }));
vi.mock('@/server/auth/context', () => ({ requireAuth: async () => ({ userId: 7 }) }));
vi.mock('@/server/lib/audit', () => ({ writeAudit: h.audit }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    systemSetting: {
      findUnique: async ({ where }: any) => (h.store.has(where.key) ? { valueJson: h.store.get(where.key) } : null),
      upsert: async ({ where, create }: any) => { h.store.set(where.key, create.valueJson); },
      create: async ({ data }: any) => { h.store.set(data.key, data.valueJson); },
      count: async () => [...h.store.keys()].filter((k) => k.startsWith('oauth.client.')).length,
    },
    user: { findUnique: h.user },
    // DELETE … RETURNING: đọc và xoá trong cùng một bước
    $queryRaw: async (_s: unknown, key: string) => { const v = h.store.get(key); h.store.delete(key); return v ? [{ valueJson: v }] : []; },
  },
}));

import { createAuthCode, isSafeRedirectUri, issueOAuthToken, validateAuthorizeRequest, verifyOAuthToken, verifyPkce } from '@/lib/mcp-oauth';
import { POST as register } from '@/app/api/mcp/oauth/register/route';
import { POST as exchange } from '@/app/api/mcp/oauth/token/route';
import { approveOAuthConsent } from '@/app/oauth/authorize/actions';

const CLIENT = `mcp_client_${'a'.repeat(32)}`;
const URI = 'https://chatgpt.com/callback';
const VERIFIER = 'v'.repeat(64);
const CHALLENGE = crypto.createHash('sha256').update(VERIFIER).digest('base64url');
const good = { clientId: CLIENT, redirectUri: URI, responseType: 'code', scope: 'mcp', state: 's', codeChallenge: CHALLENGE, codeChallengeMethod: 'S256' };
const post = (path: string, body: unknown) =>
  new NextRequest(`https://x.test${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  process.env.AUTH_SECRET = 'test-secret-at-least-16-chars';
  h.store.clear();
  h.store.set(`oauth.client.${CLIENT}`, { clientId: CLIENT, clientName: 'App', redirectUris: [URI] });
  h.user.mockResolvedValue({ isActive: true, mustChangePassword: false, passwordHash: 'x', lockedUntil: null, employee: { status: 'ACTIVE' } });
});

describe('Yêu cầu ủy quyền', () => {
  it('chấp nhận yêu cầu đúng chuẩn', async () => expect((await validateAuthorizeRequest(good)).ok).toBe(true));

  it.each([
    ['ứng dụng lạ', { clientId: `mcp_client_${'b'.repeat(32)}` }],
    ['mã ứng dụng sai dạng', { clientId: 'chatgpt' }],
    ['địa chỉ của kẻ xấu', { redirectUri: 'https://evil.test/callback' }],
    ['địa chỉ gần giống', { redirectUri: `${URI}/` }],
    ['thêm tham số vào địa chỉ', { redirectUri: `${URI}?x=1` }],
    ['tự điền tên công cụ vào scope', { scope: 'create_task,search_employees' }],
    ['thiếu PKCE', { codeChallenge: '' }],
    ['PKCE plain', { codeChallengeMethod: 'plain' }],
    ['kiểu phản hồi khác', { responseType: 'token' }],
  ])('từ chối: %s', async (_name, change) => {
    expect((await validateAuthorizeRequest({ ...good, ...change })).ok).toBe(false);
  });

  it('địa chỉ nhận mã chỉ là HTTPS hoặc loopback', () => {
    for (const ok of [URI, 'http://127.0.0.1:8080/cb', 'http://localhost/cb', 'http://[::1]:9/cb']) expect(isSafeRedirectUri(ok)).toBe(true);
    for (const bad of ['http://evil.test', 'javascript:alert(1)', 'https://u:p@evil.test', 'https://x.test/#a', 'https://x.test\\@evil.test', '//evil.test', '', 5]) {
      expect(isSafeRedirectUri(bad)).toBe(false);
    }
  });

  it('sửa ô ẩn trên form đồng ý cũng không gửi được mã ra ngoài', async () => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ client_id: CLIENT, redirect_uri: 'https://evil.test', scope: 'mcp', code_challenge: CHALLENGE, code_challenge_method: 'S256' })) form.set(k, v);
    await expect(approveOAuthConsent(form)).rejects.toThrow('không khớp');
    expect([...h.store.keys()].some((k) => k.startsWith('oauth.code.'))).toBe(false);

    form.set('redirect_uri', URI);
    await expect(approveOAuthConsent(form)).rejects.toThrow(`REDIRECT ${URI}?code=mcp_code_`);
    expect(JSON.stringify(h.audit.mock.calls)).not.toContain('mcp_code_');
  });
});

describe('Đổi mã lấy token', () => {
  const body = (code: string, change = {}) => ({ grant_type: 'authorization_code', code, client_id: CLIENT, redirect_uri: URI, code_verifier: VERIFIER, ...change });
  const newCode = () => createAuthCode({ userId: 7, ...good });
  const status = async (b: unknown) => (await exchange(post('/api/mcp/oauth/token', b))).status;

  it('hai yêu cầu đồng thời dùng cùng một mã: chỉ một thành công', async () => {
    const code = await newCode();
    expect((await Promise.all([status(body(code)), status(body(code))])).sort()).toEqual([200, 400]);
  });

  it.each([
    ['sai ứng dụng', { client_id: `mcp_client_${'b'.repeat(32)}` }], ['bỏ trống ứng dụng', { client_id: '' }],
    ['sai địa chỉ', { redirect_uri: 'https://evil.test' }], ['bỏ trống địa chỉ', { redirect_uri: '' }],
    ['sai verifier', { code_verifier: 'w'.repeat(64) }], ['bỏ trống verifier', { code_verifier: '' }],
  ])('từ chối: %s', async (_name, change) => expect(await status(body(await newCode(), change))).toBe(400));

  it('mã tự chế không đọc được khoá cấu hình khác', async () => {
    h.store.set('oauth.code.', { bi_mat: true });
    expect(await status(body('../zalo.botToken'))).toBe(400);
    expect(h.store.has('oauth.code.')).toBe(true);
  });

  it('người còn phải đổi mật khẩu không nhận được token', async () => {
    h.user.mockResolvedValue({ isActive: true, mustChangePassword: true, passwordHash: 'x', lockedUntil: null, employee: { status: 'ACTIVE' } });
    expect(await status(body(await newCode()))).toBe(400);
  });

  it('token cấp trước bản vá bị vô hiệu dù chữ ký đúng', () => {
    expect(verifyOAuthToken(issueOAuthToken(7, CLIENT))).toMatchObject({ userId: 7 });
    const payload = Buffer.from(JSON.stringify({ uid: 7, cid: 'x', scp: 'mcp', exp: Date.now() })).toString('base64url');
    const sig = crypto.createHmac('sha256', process.env.AUTH_SECRET!).update(payload).digest('base64url');
    expect(verifyOAuthToken(`mcp_tok_${payload}.${sig}`)).toBeNull();
  });

  it('PKCE plain luôn bị từ chối', () => expect(verifyPkce(VERIFIER, VERIFIER, 'plain')).toBe(false));
});

describe('Đăng ký ứng dụng', () => {
  const send = (b: unknown) => register(post('/api/mcp/oauth/register', b));
  it('đăng ký hợp lệ không cấp client_secret', async () => {
    const res = await send({ client_name: 'ChatGPT', redirect_uris: [URI], token_endpoint_auth_method: 'none' });
    expect(res.status).toBe(201);
    expect(await res.json()).not.toHaveProperty('client_secret');
  });
  it.each([
    [{ redirect_uris: ['http://evil.test'] }, 400], [{ redirect_uris: Array(6).fill(URI) }, 400], [{}, 400], [null, 400],
    [{ redirect_uris: [URI], token_endpoint_auth_method: 'client_secret_post' }, 400],
    [{ redirect_uris: [URI], x: 'a'.repeat(17_000) }, 413],
  ])('từ chối dữ liệu sai %#', async (b, code) => expect((await send(b)).status).toBe(code));
  it('có giới hạn tổng số ứng dụng', async () => {
    for (let i = 0; i < 200; i++) h.store.set(`oauth.client.${i}`, {});
    expect((await send({ redirect_uris: [URI] })).status).toBe(429);
  });
});
