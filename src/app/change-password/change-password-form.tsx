'use client';

import { useActionState } from 'react';
import { Button } from '@/components/ui';
import { changePasswordAction, type ActionState } from '@/server/modules/auth/actions';

const FIELDS = [
  { name: 'currentPassword', label: 'Mật khẩu hiện tại', autoComplete: 'current-password' },
  { name: 'newPassword', label: 'Mật khẩu mới (ít nhất 12 ký tự, có chữ và số)', autoComplete: 'new-password' },
  { name: 'confirmPassword', label: 'Nhập lại mật khẩu mới', autoComplete: 'new-password' },
];

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(changePasswordAction, {});
  return (
    <form action={action} className="stack" style={{ gap: 14 }}>
      {state.error && <div className="alert alert-danger" role="alert">{state.error}</div>}
      {FIELDS.map((f) => (
        <div key={f.name} className="field">
          <label className="label" htmlFor={f.name}>{f.label}</label>
          <input id={f.name} name={f.name} type="password" className="input" autoComplete={f.autoComplete} required />
        </div>
      ))}
      <Button type="submit" variant="primary" loading={pending}>Lưu mật khẩu mới</Button>
    </form>
  );
}
