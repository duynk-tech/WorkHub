'use server';

import { redirect } from 'next/navigation';
import { requireAuth } from '@/server/auth/context';
import { createAuthCode, validateAuthorizeRequest } from '@/lib/mcp-oauth';
import { writeAudit } from '@/server/lib/audit';

export async function approveOAuthConsent(formData: FormData) {
  const ctx = await requireAuth();
  const get = (key: string) => String(formData.get(key) ?? '');
  const request = {
    clientId: get('client_id'), redirectUri: get('redirect_uri'), responseType: 'code',
    scope: get('scope'), state: get('state'),
    codeChallenge: get('code_challenge'), codeChallengeMethod: get('code_challenge_method'),
  };

  // Kiểm tra lại từ đầu: các ô ẩn trên form có thể bị sửa
  const checked = await validateAuthorizeRequest(request);
  if (!checked.ok) throw new Error(checked.error);

  const code = await createAuthCode({ userId: ctx.userId, ...request });
  await writeAudit({
    actorId: ctx.userId, entityType: 'OAuthClient', entityId: request.clientId, action: 'OAUTH_CONSENT',
    diff: { client: checked.client.clientName, redirectHost: new URL(request.redirectUri).host },
  });

  const target = new URL(request.redirectUri);
  target.searchParams.set('code', code);
  if (request.state) target.searchParams.set('state', request.state);
  redirect(target.toString());
}
