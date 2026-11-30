import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { StatusScreen } from '@/components/ui/status-screen';
import { safeRedirectPath } from '@/lib/safe-redirect';
import { getAuthContext, loadPendingLogin } from '@/server/auth/context';
import { cancelPendingLoginAction } from '@/server/modules/auth/two-factor-actions';
import { VerifyCodeForm } from './verify-code-form';

export const metadata = { title: 'Xác thực 2 lớp' };
export const dynamic = 'force-dynamic';

export default async function VerifyTwoFactorPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const target = safeRedirectPath(typeof next === 'string' ? next : '/dashboard');
  if (await getAuthContext()) redirect(target);
  if (!await loadPendingLogin()) redirect('/login');

  return (
    <StatusScreen
      tone="neutral"
      icon={<ShieldCheck size={20} />}
      title="Nhập mã xác thực"
      description="Mở ứng dụng xác thực trên điện thoại và nhập mã 6 số. Nếu mất điện thoại, hãy nhập một mã dự phòng."
    >
      <div style={{ width: 'min(100%, 360px)', textAlign: 'left' }}>
        <VerifyCodeForm next={target} />
        <form action={cancelPendingLoginAction} style={{ marginTop: 10 }}>
          <button type="submit" className="btn btn-ghost btn-block">Dùng tài khoản khác</button>
        </form>
      </div>
    </StatusScreen>
  );
}
