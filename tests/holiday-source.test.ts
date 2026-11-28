import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseIcsEvents, classifyIcsEvents } from '@/server/modules/settings/holiday-source';

// Bản chụp lịch "Ngày lễ ở Việt Nam" của Google (11/2026)
const ics = readFileSync(new URL('./fixtures/vn-holidays.ics', import.meta.url), 'utf8');

describe('Lịch ngày lễ chính thức (Google ICS)', () => {
  const days = classifyIcsEvents(parseIcsEvents(ics), 2026);
  const at = (d: string) => days.find((x) => x.date === d);

  it('giữ ngày được nghỉ, bỏ ngày chỉ kỷ niệm', () => {
    expect(at('2026-12-25')).toBeUndefined(); // Giáng sinh
    expect(at('2026-04-05')).toBeUndefined(); // Phục sinh
    expect(at('2026-02-17')?.kind).toBe('HOLIDAY');
    expect(at('2026-04-26')?.kind).toBe('HOLIDAY');
  });

  it('nhận ra nghỉ bù và ngày đi làm bù', () => {
    expect(at('2026-04-27')?.kind).toBe('COMPENSATORY');
    expect(at('2026-01-10')?.kind).toBe('MAKEUP_WORKDAY');
    expect(at('2026-08-22')?.kind).toBe('MAKEUP_WORKDAY');
  });

  it('không trùng ngày', () => {
    expect(new Set(days.map((d) => d.date)).size).toBe(days.length);
  });
});
