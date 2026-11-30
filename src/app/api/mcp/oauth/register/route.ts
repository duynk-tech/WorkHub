import { NextResponse, type NextRequest } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { isSafeRedirectUri, saveOAuthClient, type OAuthClientData } from '@/lib/mcp-oauth';

export const dynamic = 'force-dynamic';

/** Endpoint mở theo chuẩn DCR nên phải chặn việc đăng ký hàng loạt làm đầy bảng cấu hình. */
const MAX_CLIENTS = 200;
const MAX_BODY = 16 * 1024;

export async function POST(req: NextRequest) {
  try {
    const invalid = (description: string, status = 400) =>
      NextResponse.json({ error: 'invalid_client_metadata', error_description: description }, { status });

    const raw = await req.text();
    if (raw.length > MAX_BODY) return invalid('Dữ liệu đăng ký quá lớn', 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return invalid('JSON không hợp lệ'); }
    if (!body || typeof body !== 'object') return invalid('JSON không hợp lệ');

    const uris = body.redirect_uris;
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > 5 || !uris.every(isSafeRedirectUri)) {
      return invalid('redirect_uris phải có 1–5 địa chỉ HTTPS (hoặc loopback)');
    }
    if (body.token_endpoint_auth_method !== undefined && body.token_endpoint_auth_method !== 'none') {
      return invalid('Chỉ hỗ trợ token_endpoint_auth_method="none" cùng PKCE S256');
    }
    if ((await prisma.systemSetting.count({ where: { key: { startsWith: 'oauth.client.' } } })) >= MAX_CLIENTS) {
      return invalid('Đã đạt giới hạn ứng dụng đăng ký, hãy liên hệ quản trị viên', 429);
    }

    const clientId = `mcp_client_${crypto.randomBytes(16).toString('hex')}`;
    const clientName = String(body.client_name || 'Ứng dụng không tên').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 100) || 'Ứng dụng không tên';

    const clientData: OAuthClientData = {
      clientId,
      clientName,
      redirectUris: uris,
      grantTypes: ['authorization_code'],
      responseTypes: ['code'],
      tokenEndpointAuthMethod: 'none',
      createdAt: Math.floor(Date.now() / 1000),
    };

    await saveOAuthClient(clientData);

    return NextResponse.json(
      {
        client_id: clientData.clientId,
        client_id_issued_at: clientData.createdAt,
        client_name: clientData.clientName,
        redirect_uris: clientData.redirectUris,
        grant_types: clientData.grantTypes,
        response_types: clientData.responseTypes,
        token_endpoint_auth_method: clientData.tokenEndpointAuthMethod,
      },
      {
        status: 201,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': 'application/json',
        },
      },
    );
  } catch (err) {
    console.error('[oauth register]', err);
    return NextResponse.json(
      {
        error: 'server_error',
        error_description: 'Lỗi khi đăng ký ứng dụng',
      },
      { status: 500 },
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
