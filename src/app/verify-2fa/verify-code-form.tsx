'use client';

import { useActionState } from 'react';
import { Button, Field, Input } from '@/components/ui';
import { verifyLoginCodeAction } from '@/server/modules/auth/two-factor-actions';

export function VerifyCodeForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(verifyLoginCodeAction, {} as { error?: string });
  return (
    <form action={action} className="stack" style={{ gap: 14 }}>
      <input type="hidden" name="next" value={next} />
      <Field label="Mã xác thực hoặc mã dự phòng" required error={state.error}>
        <Input name="code" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} maxLength={40} required autoFocus />
      </Field>
      <Button type="submit" variant="primary" block loading={pending}>Xác nhận</Button>
    </form>
  );
}
