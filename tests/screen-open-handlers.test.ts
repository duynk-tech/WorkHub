import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Hàm mở form kiểu "tải danh mục lần đầu rồi mở" (`const openX = async () => { … }`) từng bị đổi nhầm
 * dòng cuối thành tự gọi lại chính nó: form không bao giờ mở và trình duyệt gửi request lấy danh mục
 * liên tục (Mua hàng NCC, Báo giá). Chặn mọi hàm mở form trong màn hình tự gọi lại chính mình.
 */
function screenFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return screenFiles(full);
    return name.endsWith('.tsx') ? [full] : [];
  });
}

function selfCallingOpeners(source: string): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(/const (open\w*) = async \([^)]*\) => \{/g)) {
    let depth = 1;
    let i = m.index! + m[0].length;
    const start = i;
    while (i < source.length && depth) {
      if (source[i] === '{') depth++;
      else if (source[i] === '}') depth--;
      i++;
    }
    if (new RegExp(`\\b${m[1]}\\(`).test(source.slice(start, i))) found.push(m[1]);
  }
  return found;
}

describe('hàm mở form trong màn hình', () => {
  it('nhận ra lỗi tự gọi lại chính mình', () => {
    expect(selfCallingOpeners('const openModal = async () => { if (!x) { await load(); } void openModal(); };')).toEqual(['openModal']);
    expect(selfCallingOpeners('const openModal = async () => { if (!x) { await load(); } setOpen(true); };')).toEqual([]);
  });

  it('không hàm mở form nào tự gọi lại chính nó', () => {
    const bad = screenFiles(join(process.cwd(), 'src/app')).flatMap((file) =>
      selfCallingOpeners(readFileSync(file, 'utf8')).map((name) => `${file.replace(process.cwd() + '/', '')}: ${name}`),
    );
    expect(bad).toEqual([]);
  });
});
