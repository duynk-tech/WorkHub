import { describe, it, expect } from 'vitest';
import { tetDate, lunarToSolar } from '@/lib/lunar';

const key = (d: Date) => d.toISOString().slice(0, 10);

describe('Âm lịch', () => {
  it('mùng 1 Tết các năm', () => {
    expect(key(tetDate(2023))).toBe('2023-01-22');
    expect(key(tetDate(2024))).toBe('2024-02-10');
    expect(key(tetDate(2025))).toBe('2025-01-29');
    expect(key(tetDate(2026))).toBe('2026-02-17');
    expect(key(tetDate(2027))).toBe('2027-02-06');
  });
  it('Giỗ Tổ Hùng Vương (10/3 âm)', () => {
    expect(key(lunarToSolar(10, 3, 2024))).toBe('2024-04-18');
    expect(key(lunarToSolar(10, 3, 2025))).toBe('2025-04-07');
    expect(key(lunarToSolar(10, 3, 2026))).toBe('2026-04-26');
  });
});

import { suggestHolidays } from '@/lib/holiday-plan';

describe('Gợi ý lịch nghỉ năm', () => {
  it('2026: Tết 16–20/2, Giỗ Tổ 26/4 (Chủ nhật) → nghỉ bù thứ Hai 27/4', () => {
    const plan = suggestHolidays(2026);
    const at = (d: string) => plan.find((p) => p.date === d);
    expect(['2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20'].every((d) => at(d)?.kind === 'HOLIDAY')).toBe(true);
    expect(at('2026-04-26')?.name).toContain('Giỗ Tổ');
    expect(at('2026-04-27')).toMatchObject({ kind: 'COMPENSATORY' });
  });
  it('nghỉ bù không chồng lên ngày lễ khác và ngày riêng công ty được chép', () => {
    // 2027: 1/5 là thứ Bảy → nghỉ bù thứ Hai 3/5
    const plan = suggestHolidays(2027, { companyDays: [{ month: 6, day: 15, name: 'Thành lập công ty' }] });
    expect(plan.find((p) => p.date === '2027-05-03')?.kind).toBe('COMPENSATORY');
    expect(plan.find((p) => p.date === '2027-06-15')).toMatchObject({ source: 'COMPANY' });
    const dates = plan.map((p) => p.date);
    expect(new Set(dates).size).toBe(dates.length);
  });
});
