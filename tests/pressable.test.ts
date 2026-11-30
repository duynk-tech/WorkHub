import { describe, expect, it, vi } from 'vitest';
import { pressable, pressableRow } from '@/lib/pressable';

const key = (k: string, inside = false, repeat = false) => {
  const currentTarget = {};
  return { key: k, repeat, currentTarget, target: inside ? {} : currentTarget, preventDefault: vi.fn() } as never;
};

describe('pressable', () => {
  it('Enter và Space kích hoạt, phím khác thì không', () => {
    const fn = vi.fn();
    const props = pressableRow(fn) as { onKeyDown: (e: never) => void };
    for (const k of ['Enter', ' ', 'a', 'Tab']) props.onKeyDown(key(k));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('phím gõ trong nút hoặc ô nhập bên trong, hay giữ phím, không kích hoạt', () => {
    const fn = vi.fn();
    const props = pressableRow(fn) as { onKeyDown: (e: never) => void };
    props.onKeyDown(key('Enter', true));
    props.onKeyDown(key('Enter', false, true));
    expect(fn).not.toHaveBeenCalled();
  });

  it('dòng bảng giữ nguyên vai trò; không có hành động thì không nhận phím', () => {
    expect(pressableRow(() => {})).not.toHaveProperty('role');
    expect(pressable(() => {})).toHaveProperty('role', 'button');
    expect(pressable(undefined)).toEqual({});
  });
});
