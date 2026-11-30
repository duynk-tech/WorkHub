/**
 * Tìm tài khoản đang dùng một mật khẩu đã lộ. CHỈ ĐỌC, chỉ in tên đăng nhập.
 * Mật khẩu nhập từ bàn phím (không hiện lên màn hình, không nằm trong lịch sử lệnh):
 *   npx tsx --env-file=.env scripts/check-known-password.ts
 */
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

function readHidden(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) throw new Error('Hãy chạy trực tiếp trong terminal');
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
  const candidate = await readHidden('Mật khẩu cần kiểm tra: ');
  if (!candidate) throw new Error('Chưa nhập mật khẩu');
  const prisma = new PrismaClient();
  try {
    const users = await prisma.user.findMany({
      select: { username: true, passwordHash: true, isActive: true, roles: { select: { role: { select: { code: true } } } } },
    });
    let hits = 0;
    for (const u of users) {
      if (!(await bcrypt.compare(candidate, u.passwordHash))) continue;
      hits++;
      console.log(`- ${u.username}${u.isActive ? '' : ' (đã khoá)'} [${u.roles.map((r) => r.role.code).join(', ')}]`);
    }
    console.log(`${hits}/${users.length} tài khoản đang dùng mật khẩu này.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
