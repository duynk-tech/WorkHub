'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { Alert, Badge, Button, Card, CardBody, CardHeader, CardTitle, Checkbox, Field, Input } from '@/components/ui';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';
import {
  confirmTwoFactorAction, disableTwoFactorAction, regenerateRecoveryCodesAction, startTwoFactorAction, type TwoFactorResult,
} from '@/server/modules/auth/two-factor-actions';

type Step = 'password' | 'scan' | 'disable' | 'regenerate' | 'codes';
const TITLES: Record<Step, string> = {
  password: 'Bật xác thực 2 lớp', scan: 'Quét mã QR', disable: 'Tắt xác thực 2 lớp',
  regenerate: 'Tạo mã dự phòng mới', codes: 'Lưu mã dự phòng',
};

export function TwoFactorCard({ enabled, codesLeft, recommended }: { enabled: boolean; codesLeft: number; recommended: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<Step | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [setup, setSetup] = useState<{ qrSvg: string; secret: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  const open = (next: Step) => { setPassword(''); setCode(''); setError(''); setSaved(false); setStep(next); };
  const close = () => {
    if (pending || (step === 'codes' && !saved)) return;
    setStep(null); setPassword(''); setCode(''); setSetup(null); setCodes([]);
    router.refresh();
  };

  const submit = () => startTransition(async () => {
    setError('');
    let res: TwoFactorResult;
    try {
      if (step === 'password') res = await startTwoFactorAction(password);
      else if (step === 'scan') res = await confirmTwoFactorAction(code);
      else if (step === 'disable') res = await disableTwoFactorAction(password, code);
      else res = await regenerateRecoveryCodesAction(password, code);
    } catch {
      setError('Chưa rõ thao tác đã hoàn tất hay chưa. Hãy tải lại trang để kiểm tra trước khi thử lại.');
      return;
    }
    if (!res.ok) { setError(res.message); return; }
    setPassword(''); setCode('');
    if (res.qrSvg && res.secret) { setSetup({ qrSvg: res.qrSvg, secret: res.secret }); setStep('scan'); return; }
    toast.success(res.message);
    if (res.codes) { setSetup(null); setCodes(res.codes); setSaved(false); setStep('codes'); return; }
    setStep(null);
    router.refresh();
  });

  const copy = async () => {
    try { await navigator.clipboard.writeText(codes.join('\n')); toast.success('Đã sao chép mã dự phòng'); }
    catch { toast.error('Không sao chép được, hãy ghi lại các mã'); }
  };

  const needsPassword = step === 'password' || step === 'disable' || step === 'regenerate';
  const needsCode = step === 'scan' || step === 'disable' || step === 'regenerate';

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Xác thực 2 lớp {enabled ? <Badge tone="success">Đang bật</Badge> : <Badge tone={recommended ? 'warning' : 'neutral'}>Chưa bật</Badge>}</CardTitle>
          <div className="card-subtitle">Khi đăng nhập, bạn nhập thêm mã 6 số từ điện thoại. Người biết mật khẩu cũng không vào được.</div>
        </div>
      </CardHeader>
      <CardBody>
        {enabled ? (
          <div className="stack" style={{ gap: 12 }}>
            <div className="hint">Còn {codesLeft} mã dự phòng chưa dùng.{codesLeft <= 3 ? ' Bạn nên tạo mã mới.' : ''}</div>
            <div className="toolbar">
              <Button size="sm" onClick={() => open('regenerate')}>Tạo mã dự phòng mới</Button>
              <Button size="sm" variant="danger-soft" onClick={() => open('disable')}>Tắt</Button>
            </div>
          </div>
        ) : (
          <div className="stack" style={{ gap: 12, alignItems: 'flex-start' }}>
            {recommended && <Alert tone="warning">Tài khoản của bạn có quyền cao, nên bật xác thực 2 lớp.</Alert>}
            <Button variant="primary" onClick={() => open('password')}><ShieldCheck /> Bật xác thực 2 lớp</Button>
          </div>
        )}
      </CardBody>

      <Modal
        open={step !== null}
        onClose={close}
        closeOnOverlay={false}
        title={step ? TITLES[step] : ''}
        footer={step === 'codes' ? (
          <>
            <Button onClick={copy}>Sao chép</Button>
            <Button variant="primary" disabled={!saved} onClick={close}>Xong</Button>
          </>
        ) : (
          <>
            <Button onClick={close} disabled={pending}>Hủy</Button>
            <Button
              variant={step === 'disable' ? 'danger' : 'primary'} onClick={submit} loading={pending}
              disabled={(needsPassword && !password) || (needsCode && !code.trim())}
            >
              {step === 'password' ? 'Tiếp tục' : step === 'scan' ? 'Bật' : step === 'disable' ? 'Tắt xác thực 2 lớp' : 'Tạo mã mới'}
            </Button>
          </>
        )}
      >
        <form className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); if (!pending && step !== 'codes') submit(); }}>
          {step === 'scan' && setup && (
            <>
              <p style={{ margin: 0 }}>Quét mã bằng ứng dụng xác thực, ví dụ Google Authenticator hoặc Microsoft Authenticator.</p>
              {/* QR cần nền trắng để quét được, kể cả ở giao diện tối */}
              <div style={{ alignSelf: 'center', background: '#fff', padding: 8, borderRadius: 8, lineHeight: 0 }} role="img" aria-label="Mã QR thiết lập xác thực 2 lớp" dangerouslySetInnerHTML={{ __html: setup.qrSvg }} />
              <div className="hint">Không quét được? Nhập khóa này vào ứng dụng:</div>
              <code style={{ overflowWrap: 'anywhere', userSelect: 'all' }}>{setup.secret.match(/.{1,4}/g)?.join(' ')}</code>
            </>
          )}
          {step === 'codes' && (
            <>
              <Alert tone="warning">Các mã này chỉ hiện một lần. Mỗi mã thay được mã 6 số một lần khi bạn mất điện thoại. Hãy lưu vào trình quản lý mật khẩu.</Alert>
              <ul className="form-grid" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 8 }}>
                {codes.map((c) => <li key={c}><code style={{ userSelect: 'all' }}>{c}</code></li>)}
              </ul>
              <label className="row" style={{ gap: 8 }}><Checkbox checked={saved} onChange={(e) => setSaved(e.target.checked)} /> Tôi đã lưu các mã dự phòng</label>
            </>
          )}
          {needsPassword && (
            <Field label="Mật khẩu hiện tại" required error={needsCode ? undefined : error || undefined}>
              <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          )}
          {needsCode && (
            <Field label={step === 'scan' ? 'Mã 6 số trên ứng dụng' : 'Mã 6 số hoặc mã dự phòng'} required error={error || undefined}>
              <Input autoComplete="one-time-code" spellCheck={false} maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
          )}
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>
      </Modal>
    </Card>
  );
}
