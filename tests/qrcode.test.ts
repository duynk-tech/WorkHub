import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { generateQrSvg, generateQrDataUrl, createQrMatrix } from '@/lib/qrcode';

describe('QR Code Generator', () => {
  it('tạo matrix QR hợp lệ với các góc định vị', () => {
    const matrix = createQrMatrix('AST-2026-0001');
    expect(matrix.length).toBeGreaterThanOrEqual(21);
    expect(matrix[0].length).toBe(matrix.length);

    // Góc trên bên trái Finder Pattern (7x7) có tâm đen
    expect(matrix[0][0]).toBe(true);
    expect(matrix[1][1]).toBe(false);
    expect(matrix[2][2]).toBe(true);
    expect(matrix[3][3]).toBe(true);
  });

  it('sinh mã SVG vector hợp lệ với thẻ path và rect', () => {
    const svg = generateQrSvg('https://workhub.local/assets/1', { size: 180, color: '#1e293b' });
    expect(svg).toContain('<svg');
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox="0 0');
    expect(svg).toContain('fill="#1e293b"');
    expect(svg).toContain('width="180"');
    expect(svg).toContain('height="180"');
  });

  it('sinh data URL SVG hợp lệ bắt đầu bằng data:image/svg+xml;base64', () => {
    const dataUrl = generateQrDataUrl('AST-2026-0002');
    expect(dataUrl.startsWith('data:image/svg+xml;base64,')).toBe(true);
  });

  // Băm của ma trận do thư viện chuẩn `qrcode` tạo (mức M, mask 0). Sai một ô là mã có thể không quét được.
  it.each([
    ['tem tài sản (phiên bản 3)', 'https://workhub.test/assets/1', 29, '7f32ebe3b68b3c4c9c8202b102114dd07fb2e80181139774bd7a4d72a0fc2f39'],
    ['xác thực 2 lớp (phiên bản 7, có thông tin phiên bản)', 'otpauth://totp/WorkHub:an.dang?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=WorkHub&algorithm=SHA1&digits=6&period=30', 45, '8deea4e9f9341326fac06ecbe950bf0359975b1c6df137857d0bdf1ae39ec4d4'],
  ])('giống thư viện chuẩn từng ô: %s', (_name, text, size, hash) => {
    const matrix = createQrMatrix(text);
    expect(matrix.length).toBe(size);
    expect(createHash('sha256').update(matrix.flat().map(Number).join('')).digest('hex')).toBe(hash);
  });

  it('báo lỗi khi nội dung quá dài thay vì tạo mã hỏng', () => {
    expect(() => createQrMatrix('x'.repeat(213))).not.toThrow();
    expect(() => createQrMatrix('x'.repeat(214))).toThrow('quá dài');
  });
});
