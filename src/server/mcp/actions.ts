'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/server/auth/context';
import { decryptSecret, encryptSecret, generateApiKey, hmacSha256 } from '@/lib/crypto';
import { publicError } from '@/server/lib/public-error';
import { resolveWebhookTarget, webhookRequest } from '@/server/security/outbound-http';
import { writeAudit } from '@/server/lib/audit';
import type { Prisma } from '@prisma/client';
import type { AuthContext } from '@/server/auth/context';
import { PrivilegeError, assertCanManageUser, loadActorScope, privilegeMessage, withPrivilegeLock, type ActorScope } from '@/server/auth/privilege';

export interface Result { ok: boolean; message: string }

/** Khoá API chạy với quyền của người được đại diện, nên chỉ đại diện cho mình hoặc người mình được quản lý. */
async function assertCanActAs(tx: Prisma.TransactionClient, ctx: AuthContext, scope: ActorScope, userId: number) {
  if (userId === ctx.userId) return;
  const user = await assertCanManageUser(tx, ctx, scope, userId);
  if (!user.isActive || user.employee.status === 'RESIGNED') throw new PrivilegeError('Tài khoản đại diện đang bị khoá hoặc đã nghỉ việc');
}

export async function createMcpClientAction(data: {
  name: string; actAsUserId: number; readOnly: boolean;
  scopes: string[]; rateLimitPerMin: number; allowedIps: string; expiresAt: string | null;
}): Promise<Result & { apiKey?: string }> {
  const ctx = await requirePermission('FEATURE_MCP_MANAGE');
  if (!data.name.trim()) return { ok: false, message: 'Nhập tên client' };

  const { key, prefix, hash } = generateApiKey();
  const scope = await loadActorScope(ctx);
  try {
    await withPrivilegeLock(async (tx) => {
      await assertCanActAs(tx, ctx, scope, data.actAsUserId);
      const client = await tx.mcpClient.create({
        data: {
          name: data.name.trim(),
          keyPrefix: prefix,
          keyHash: hash,
          scopesJson: data.scopes as never,
          actAsUserId: data.actAsUserId,
          readOnly: data.readOnly,
          rateLimitPerMin: data.rateLimitPerMin,
          allowedIps: data.allowedIps.trim() || null,
          expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
        },
      });
      await writeAudit({
        actorId: ctx.userId, entityType: 'McpClient', entityId: String(client.id), action: 'CREATE',
        diff: { name: data.name, readOnly: data.readOnly, actAsUserId: data.actAsUserId } as never,
      }, tx);
    });
  } catch (e) {
    return { ok: false, message: privilegeMessage(e, 'Không tạo được khoá API, vui lòng thử lại') };
  }

  revalidatePath('/settings/integrations');
  return { ok: true, message: 'Đã tạo MCP client — hãy sao chép API key ngay, khóa chỉ hiện một lần', apiKey: key };
}

export async function toggleMcpClientAction(id: number, isActive: boolean): Promise<Result> {
  const ctx = await requirePermission('FEATURE_MCP_MANAGE');
  const scope = await loadActorScope(ctx);
  try {
    await withPrivilegeLock(async (tx) => {
      const client = await tx.mcpClient.findUnique({ where: { id }, select: { actAsUserId: true } });
      if (!client) throw new PrivilegeError('Không tìm thấy khoá API');
      // Thu hồi luôn được phép; bật lại thì kiểm tra như khi tạo mới
      if (isActive) await assertCanActAs(tx, ctx, scope, client.actAsUserId);
      await tx.mcpClient.update({ where: { id }, data: { isActive } });
      await writeAudit({ actorId: ctx.userId, entityType: 'McpClient', entityId: String(id), action: isActive ? 'ENABLE' : 'DISABLE' }, tx);
    });
  } catch (e) {
    return { ok: false, message: privilegeMessage(e, 'Không cập nhật được khoá API, vui lòng thử lại') };
  }
  revalidatePath('/settings/integrations');
  return { ok: true, message: isActive ? 'Đã kích hoạt client' : 'Đã thu hồi quyền truy cập của client' };
}

export async function deleteMcpClientAction(id: number): Promise<Result> {
  const ctx = await requirePermission('FEATURE_MCP_MANAGE');
  await prisma.mcpClient.delete({ where: { id } });
  await writeAudit({ actorId: ctx.userId, entityType: 'McpClient', entityId: String(id), action: 'DELETE' });
  revalidatePath('/settings/integrations');
  return { ok: true, message: 'Đã xóa MCP client' };
}

export async function saveWebhookAction(id: number | null, data: {
  name: string; url: string; events: string[]; secret: string; isActive: boolean;
}): Promise<Result> {
  const ctx = await requirePermission('FEATURE_MCP_MANAGE');
  if (typeof data.secret === 'string' && data.secret.length > 128) return { ok: false, message: 'Khóa bí mật tối đa 128 ký tự' };
  try {
    await resolveWebhookTarget(data.url);
  } catch (e) {
    return { ok: false, message: publicError(e, 'Không kiểm tra được địa chỉ webhook') };
  }

  const payload = {
    name: data.name, url: data.url, events: data.events.join(','),
    ...(data.secret === '********' && id ? {} : { secret: data.secret ? encryptSecret(data.secret) : null }), isActive: data.isActive,
  };

  if (id) await prisma.outboundWebhook.update({ where: { id }, data: payload });
  else await prisma.outboundWebhook.create({ data: payload });
  // Không ghi đường dẫn đầy đủ: nhiều webhook đặt token ngay trong URL
  await writeAudit({ actorId: ctx.userId, entityType: 'OutboundWebhook', entityId: id, action: id ? 'UPDATE' : 'CREATE', diff: { name: data.name, host: new URL(data.url).host, isActive: data.isActive } });

  revalidatePath('/settings/integrations');
  return { ok: true, message: 'Đã lưu webhook' };
}

export async function deleteWebhookAction(id: number): Promise<Result> {
  const ctx = await requirePermission('FEATURE_MCP_MANAGE');
  await prisma.outboundWebhook.delete({ where: { id } });
  await writeAudit({ actorId: ctx.userId, entityType: 'OutboundWebhook', entityId: id, action: 'DELETE' });
  revalidatePath('/settings/integrations');
  return { ok: true, message: 'Đã xóa webhook' };
}

export async function testWebhookAction(id: number): Promise<Result> {
  await requirePermission('FEATURE_MCP_MANAGE');
  const webhook = await prisma.outboundWebhook.findUnique({ where: { id } });
  if (!webhook) return { ok: false, message: 'Không tìm thấy webhook' };

  const body = JSON.stringify({
    event: 'test',
    sentAt: new Date().toISOString(),
    data: { message: 'Đây là sự kiện thử từ WorkHub' },
  });

  try {
    const secret = webhook.secret ? decryptSecret(webhook.secret).trim() : '';
    const res = await webhookRequest(webhook.url, {
      'Content-Type': 'application/json',
      'X-WorkHub-Event': 'test',
      ...(secret ? { 'X-WorkHub-Signature': hmacSha256(secret, body) } : {}),
    }, body);

    await prisma.outboundWebhook.update({
      where: { id }, data: { lastStatus: res.status, lastCalledAt: new Date() },
    });

    revalidatePath('/settings/integrations');
    return res.ok
      ? { ok: true, message: `Gửi thành công (HTTP ${res.status})` }
      : { ok: false, message: `Endpoint trả về HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, message: publicError(e, 'Không gọi được endpoint') };
  }
}
