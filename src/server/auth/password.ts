import bcrypt from 'bcryptjs';

const ROUNDS = 11;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, ROUNDS);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}

export interface PasswordCheck {
  ok: boolean;
  message?: string;
}

const COMMON = ['password', 'passw0rd', 'matkhau', 'workhub', 'admin', 'qwerty', 'abc123', '123456', '111111', '000000', 'iloveyou', 'welcome'];

export function checkPasswordStrength(plain: string): PasswordCheck {
  if (plain.length < 12) return { ok: false, message: 'Mật khẩu phải có ít nhất 12 ký tự' };
  // bcrypt chỉ dùng 72 byte đầu, phần dài hơn không làm mật khẩu mạnh thêm
  if (Buffer.byteLength(plain, 'utf8') > 72) return { ok: false, message: 'Mật khẩu quá dài (tối đa 72 byte)' };
  // Bỏ từ phổ biến, số và ký hiệu ở đuôi: phần còn lại quá ngắn nghĩa là mật khẩu dễ đoán
  const rest = COMMON.reduce((s, word) => s.split(word).join(''), plain.toLowerCase()).replace(/[\d\W_]+$/g, '');
  if (COMMON.some((w) => plain.toLowerCase().includes(w)) && rest.length < 6) {
    return { ok: false, message: 'Mật khẩu này quá phổ biến, hãy chọn mật khẩu khác' };
  }
  if (new Set(plain).size < 5) return { ok: false, message: 'Mật khẩu lặp lại quá nhiều ký tự' };
  if (!/[a-zA-Z]/.test(plain)) return { ok: false, message: 'Mật khẩu phải có ít nhất một chữ cái' };
  if (!/[0-9]/.test(plain)) return { ok: false, message: 'Mật khẩu phải có ít nhất một chữ số' };
  return { ok: true };
}
