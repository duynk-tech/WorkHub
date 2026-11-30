import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), findUnique: vi.fn() }));
vi.mock('@/lib/mcp-oauth', () => ({ OAUTH_SCOPE: 'mcp', verifyOAuthToken: m.verify }));
vi.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: m.findUnique } } }));

import { middleware } from '@/middleware';
import { safeRedirectPath } from '@/lib/safe-redirect';
import { authenticateMcp } from '@/server/mcp/auth';
import { MCP_TOOLS, checkToolAccess } from '@/server/mcp/tools';

const visit = (path: string) => middleware(new NextRequest(`https://workhub.test${path}`)).headers.get('location');

describe('OAuth — đường dẫn công khai', () => {
  it.each([
    '/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource',
    '/.well-known/openid-configuration', '/oauth/authorize?client_id=a&state=b',
  ])('%s không bị chuyển về trang đăng nhập', (path) => expect(visit(path)).toBeNull());

  it.each([
    '/.well-known/other', '/.well-known/openid-configuration/x', '/oauth/authorize/x', '/oauth/authorizex', '/dashboard',
  ])('%s vẫn cần đăng nhập', (path) => expect(visit(path)).toContain('/login?next='));

  it('giữ đủ tham số OAuth sau khi đăng nhập', () => {
    const next = '/oauth/authorize?client_id=a&redirect_uri=https%3A%2F%2Fapp.test%2Fcb&state=x&code_challenge=y';
    expect(safeRedirectPath(next)).toBe(next);
  });
});

describe('OAuth — phạm vi "mcp" chỉ đọc', () => {
  beforeEach(() => {
    m.findUnique.mockResolvedValue({
      id: 1, username: 'a', isActive: true, mustChangePassword: false, lockedUntil: null, passwordHash: 'h', employeeId: 1,
      employee: { status: 'OFFICIAL', fullName: 'A', email: null, department: null, position: null },
      roles: [{ role: { code: 'ADMIN', name: 'ADMIN', dataScope: 'ALL', permissions: [], deptScopes: [] } }],
    });
  });

  it('ADMIN dùng được công cụ tra cứu nhưng không gọi được công cụ ghi nào', async () => {
    m.verify.mockReturnValue({ userId: 1, clientId: 'c', scope: 'mcp' });
    const auth = await authenticateMcp('Bearer mcp_tok_x');
    if (!auth.ok) throw new Error(auth.error);
    expect(MCP_TOOLS.some((t) => t.mutating)).toBe(true);
    for (const t of MCP_TOOLS) {
      const denied = checkToolAccess(auth.identity, t.name);
      if (t.mutating) expect(denied, t.name).toContain('chỉ đọc');
      else expect(denied, t.name).toBeNull();
    }
  });

  it('từ chối token có phạm vi khác', async () => {
    m.verify.mockReturnValue({ userId: 1, clientId: 'c', scope: 'create_task' });
    expect((await authenticateMcp('Bearer mcp_tok_x')).ok).toBe(false);
  });
});
