'use client';

import { useEffect, useId, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';
import { DESTRUCTIVE_PHRASES, type DestructiveConfirm, type DestructiveKind } from '@/lib/destructive';

/** Xác nhận thao tác xoá dữ liệu: đọc cảnh báo, gõ đúng câu xác nhận và nhập lại mật khẩu. */
export function DestructiveDialog({ kind, title, confirmText, message, open, onClose, run }: {
  kind: DestructiveKind;
  title: string;
  confirmText: string;
  message: React.ReactNode;
  open: boolean;
  onClose: () => void;
  run: (confirm: DestructiveConfirm) => Promise<{ ok: boolean; message: string }>;
}) {
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [phrase, setPhrase] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const expected = DESTRUCTIVE_PHRASES[kind];

  // Không giữ mật khẩu trong bộ nhớ sau khi đóng
  useEffect(() => { if (!open) { setPhrase(''); setPassword(''); setError(null); } }, [open]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending || phrase !== expected || !password) return;
    setError(null);
    startTransition(async () => {
      try {
        const res = await run({ phrase, password });
        if (res.ok) { toast.success(res.message); onClose(); router.refresh(); } else { setPassword(''); setError(res.message); }
      } catch {
        setPassword('');
        setError('Mất kết nối. Thao tác có thể đã chạy, hãy kiểm tra nhật ký trước khi thử lại.');
      }
    });
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!pending) onClose(); }}
      closeOnOverlay={false}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>Hủy</Button>
          <Button type="submit" form={`${id}-form`} variant="danger" loading={pending} disabled={phrase !== expected || !password}>{confirmText}</Button>
        </>
      }
    >
      <form id={`${id}-form`} onSubmit={submit} className="stack" style={{ gap: 14 }}>
        <div style={{ fontSize: 13.5 }}>{message}</div>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <div className="field">
          <label className="label" htmlFor={`${id}-phrase`}>Gõ <code>{expected}</code> để xác nhận</label>
          <input id={`${id}-phrase`} className="input" autoComplete="off" spellCheck={false} value={phrase} onChange={(e) => setPhrase(e.target.value)} />
        </div>
        <div className="field">
          <label className="label" htmlFor={`${id}-password`}>Mật khẩu của bạn</label>
          <input id={`${id}-password`} className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
      </form>
    </Modal>
  );
}
