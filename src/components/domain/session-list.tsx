'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { MonitorSmartphone } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, CardTitle, ConfirmDialog } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import { revokeOtherSessionsAction, revokeSessionAction } from '@/server/modules/auth/actions';

export interface SessionRow {
  id: string; ip: string | null; userAgent: string | null; createdAt: string; lastActiveAt: string; current: boolean;
}

/** Tên dễ đọc từ user-agent. Chỉ để nhận ra thiết bị, không dùng để xác thực. */
function deviceName(ua: string | null): string {
  if (!ua) return 'Thiết bị không rõ';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Trình duyệt khác';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null;
  return os ? `${browser} trên ${os}` : browser;
}

const fmt = (iso: string) => new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

export function SessionList({ sessions }: { sessions: SessionRow[] }) {
  const toast = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState<SessionRow | 'others' | null>(null);
  const others = sessions.filter((s) => !s.current);

  const confirm = () => startTransition(async () => {
    if (!target) return;
    try {
      const res = target === 'others' ? await revokeOtherSessionsAction() : await revokeSessionAction(target.id);
      if (res.ok) toast.success(res.message); else toast.error(res.message);
      setTarget(null);
      router.refresh();
    } catch {
      toast.error('Chưa đăng xuất được, hãy tải lại trang để kiểm tra');
    }
  });

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Thiết bị đang đăng nhập</CardTitle>
          <div className="card-subtitle">Nếu thấy thiết bị lạ, hãy đăng xuất thiết bị đó rồi đổi mật khẩu</div>
        </div>
        {others.length > 0 && (
          <Button size="sm" variant="danger-soft" onClick={() => setTarget('others')}>Đăng xuất các thiết bị khác</Button>
        )}
      </CardHeader>
      <CardBody>
        <ul className="stack" style={{ gap: 12, listStyle: 'none', margin: 0, padding: 0 }}>
          {sessions.map((s) => (
            <li key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <MonitorSmartphone size={18} aria-hidden style={{ color: 'var(--text-muted)' }} />
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontWeight: 500, color: 'var(--text-strong)' }}>
                  {deviceName(s.userAgent)} {s.current && <Badge tone="success">Thiết bị này</Badge>}
                </div>
                <div className="hint">
                  Hoạt động gần nhất {fmt(s.lastActiveAt)} · Đăng nhập {fmt(s.createdAt)}{s.ip ? ` · IP ${s.ip}` : ''}
                </div>
              </div>
              {!s.current && <Button size="sm" onClick={() => setTarget(s)}>Đăng xuất</Button>}
            </li>
          ))}
        </ul>
      </CardBody>
      <ConfirmDialog
        open={target !== null}
        onClose={() => setTarget(null)}
        onConfirm={confirm}
        title={target === 'others' ? 'Đăng xuất các thiết bị khác' : 'Đăng xuất thiết bị'}
        message={target === 'others'
          ? `${others.length} phiên khác sẽ bị đăng xuất. Thiết bị này vẫn giữ đăng nhập.`
          : `${target ? deviceName(target.userAgent) : 'Thiết bị'} sẽ phải đăng nhập lại.`}
        confirmText="Đăng xuất"
        danger
        loading={pending}
      />
    </Card>
  );
}
