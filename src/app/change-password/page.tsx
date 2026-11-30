import { redirect } from 'next/navigation';
import { KeyRound } from 'lucide-react';
import { requireAuthForPasswordChange } from '@/server/auth/context';
import { logoutAction } from '@/server/modules/auth/actions';
import { StatusScreen } from '@/components/ui/status-screen';
import { ChangePasswordForm } from './change-password-form';

export const metadata = { title: 'Đổi mật khẩu' };
export const dynamic = 'force-dynamic';

/** Nằm ngoài khung app: người còn phải đổi mật khẩu chưa được vào bất kỳ màn nào khác. */
export default async function ChangePasswordPage() {
  const { ctx, mustChangePassword } = await requireAuthForPasswordChange();
  if (!mustChangePassword) redirect('/profile');

  return (
    <StatusScreen
      tone="warning"
      icon={<KeyRound size={20} />}
      title="Đặt mật khẩu mới"
      description={`Xin chào ${ctx.fullName}. Bạn đang dùng mật khẩu do quản trị viên cấp, hãy đặt mật khẩu riêng để tiếp tục.`}
    >
      <div style={{ width: 'min(100%, 360px)', textAlign: 'left' }}>
        <ChangePasswordForm />
        <form action={logoutAction} style={{ marginTop: 10 }}>
          <button type="submit" className="btn btn-ghost btn-block">Đăng xuất</button>
        </form>
      </div>
    </StatusScreen>
  );
}
