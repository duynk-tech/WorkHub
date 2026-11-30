/**
 * CỨU HỘ: đặt lại mật khẩu cho một ADMIN đang hoạt động khi không còn ai đăng nhập được.
 * Không cấp thêm quyền, không mở tài khoản đã bị khoá. Chỉ tắt 2 lớp khi gõ đúng câu xác nhận. Thu hồi mọi phiên và ghi nhật ký.
 *   npx tsx --env-file=.env scripts/rescue-admin.ts <tên đăng nhập>
 * Phải chạy trực tiếp trong terminal; mật khẩu không hiện lên màn hình và không nằm trong lịch sử lệnh.
 */
import { createInterface } from 'node:readline/promises';
import { PrismaClient } from '@prisma/client';
import { checkPasswordStrength, hashPassword } from '../src/server/auth/password';

function readHidden(prompt: string): Promise<string> {
  process.stdout.write(prompt);
  process.stdin.setRawMode(true).resume().setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let value = '';
    const done = () => { process.stdin.setRawMode(false).pause().removeListener('data', onData); process.stdout.write('\n'); };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') { done(); return resolve(value); }
        if (ch === '\u0003') { done(); return reject(new Error('Đã huỷ')); }
        value = ch === '\u007f' || ch === '\b' ? value.slice(0, -1) : value + ch;
      }
    };
    process.stdin.on('data', onData);
  });
}

async function main() {
  const username = process.argv[2]?.trim();
  if (!username) throw new Error('Thiếu tên đăng nhập');
  if (!process.stdin.isTTY) throw new Error('Hãy chạy trực tiếp trong terminal');
  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findFirst({
      where: { username, isActive: true, employee: { status: { not: 'RESIGNED' } }, roles: { some: { role: { code: 'ADMIN' } } } },
      select: { id: true, username: true, passwordHash: true },
    });
    if (!user) throw new Error('Không có ADMIN đang hoạt động với tên đăng nhập này');

    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const typed = await rl.question(`Gõ lại "${user.username}" để đặt lại mật khẩu và đăng xuất mọi thiết bị của tài khoản này: `);
    if (typed.trim() !== user.username) { rl.close(); throw new Error('Không khớp, đã huỷ'); }
    const [{ ready: has2fa }] = await prisma.$queryRaw<{ ready: boolean }[]>`SELECT to_regclass('public."UserTotp"') IS NOT NULL AS ready`;
    const enabled2fa = has2fa && Boolean(await prisma.userTotp.findFirst({ where: { userId: user.id, confirmedAt: { not: null } } }));
    const disable2fa = enabled2fa
      && (await rl.question('Tài khoản đang bật 2 lớp. Gõ "TAT 2 LOP" nếu đã mất điện thoại và mã dự phòng, hoặc nhấn Enter để giữ: ')).trim() === 'TAT 2 LOP';
    rl.close();
    if (enabled2fa) console.log(disable2fa ? 'Sẽ TẮT xác thực 2 lớp.' : 'Giữ nguyên xác thực 2 lớp.');

    const password = await readHidden('Mật khẩu mới: ');
    const strength = checkPasswordStrength(password);
    if (!strength.ok) throw new Error(strength.message);
    if (password !== await readHidden('Nhập lại mật khẩu mới: ')) throw new Error('Hai lần nhập không khớp');

    const passwordHash = await hashPassword(password);
    await prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: user.id, isActive: true, passwordHash: user.passwordHash },
        data: { passwordHash, mustChangePassword: false, failedAttempts: 0, lockedUntil: null },
      });
      if (changed.count !== 1) throw new Error('Tài khoản vừa thay đổi, hãy chạy lại');
      // Trước khi bảng phiên được tạo, đổi mật khẩu đã tự làm mất hiệu lực mọi phiên cũ
      const [{ ready }] = await tx.$queryRaw<{ ready: boolean }[]>`SELECT to_regclass('public."UserSession"') IS NOT NULL AS ready`;
      if (ready) await tx.userSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      if (disable2fa) {
        await tx.userTotp.deleteMany({ where: { userId: user.id } });
        await tx.userRecoveryCode.deleteMany({ where: { userId: user.id } });
      }
      await tx.auditLog.create({
        data: { entityType: 'User', entityId: String(user.id), action: 'RESCUE_RESET_PASSWORD', source: 'SYSTEM', diffJson: { disabled2fa: disable2fa } },
      });
    }, { timeout: 15_000 });
    console.log(`Đã đặt lại mật khẩu cho ${user.username}. Hãy đăng nhập để kiểm tra.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message.split('\n').filter(Boolean).pop() : e); process.exit(1); });
