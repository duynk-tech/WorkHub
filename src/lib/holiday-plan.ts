import { lunarToSolar, tetDate } from './lunar';

/**
 * Gợi ý lịch nghỉ cả năm theo Bộ luật Lao động 2019 (Điều 112) + ngày riêng của công ty.
 *  - Dương lịch cố định: 1/1, 30/4, 1/5, 2/9 (+1 ngày liền kề do Chính phủ chọn).
 *  - Âm lịch: Tết Nguyên Đán 5 ngày, Giỗ Tổ Hùng Vương 10/3 âm — đổi ngày mỗi năm.
 *  - Lễ trùng ngày nghỉ hằng tuần → nghỉ bù vào ngày làm việc kế tiếp (Điều 111).
 * Ngày Tết và ngày 2/9 phụ thuộc thông báo hằng năm của Chính phủ nên được đánh dấu "cần xác nhận".
 */

export type HolidayKind = 'HOLIDAY' | 'COMPENSATORY' | 'MAKEUP_WORKDAY';

export interface PlannedDay {
  date: string; // YYYY-MM-DD
  name: string;
  kind: HolidayKind;
  source: 'LAW' | 'COMPANY' | 'AUTO';
  needsConfirm?: boolean;
  note?: string;
}

const key = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

/** Ngày có phải ngày làm việc theo mặt nạ ca (bit 0 = CN … bit 6 = T7). */
export const isWorkingWeekday = (date: Date, mask: number) => (mask & (1 << date.getUTCDay())) !== 0;

export function suggestHolidays(
  year: number,
  options: { workDaysMask?: number; companyDays?: { month: number; day: number; name: string }[] } = {},
): PlannedDay[] {
  const mask = options.workDaysMask ?? 62; // T2–T6
  const days: PlannedDay[] = [];
  const push = (d: Date, name: string, extra: Partial<PlannedDay> = {}) =>
    days.push({ date: key(d), name, kind: 'HOLIDAY', source: 'LAW', ...extra });

  push(utc(year, 1, 1), 'Tết Dương lịch');

  // Tết: ngày cuối năm âm lịch + mùng 1–4 (cách Chính phủ thường bố trí 5 ngày)
  const tet = tetDate(year);
  const labels = ['Tất niên (30 Tết)', 'Mùng 1 Tết', 'Mùng 2 Tết', 'Mùng 3 Tết', 'Mùng 4 Tết'];
  for (let i = -1; i <= 3; i++) {
    push(addDays(tet, i), `${labels[i + 1]} Nguyên Đán`, { needsConfirm: true, note: 'Đối chiếu thông báo nghỉ Tết của Chính phủ' });
  }

  push(lunarToSolar(10, 3, year), 'Giỗ Tổ Hùng Vương (10/3 âm lịch)');
  push(utc(year, 4, 30), 'Ngày Giải phóng miền Nam');
  push(utc(year, 5, 1), 'Ngày Quốc tế Lao động');
  push(utc(year, 9, 2), 'Quốc khánh');
  push(utc(year, 9, 1), 'Nghỉ liền kề Quốc khánh', { needsConfirm: true, note: 'Chính phủ chọn 1/9 hoặc 3/9 mỗi năm' });

  for (const c of options.companyDays ?? []) {
    const d = utc(year, c.month, c.day);
    if (d.getUTCMonth() === c.month - 1) push(d, c.name, { source: 'COMPANY' });
  }

  // Bỏ trùng ngày (giữ dòng đầu), sắp theo ngày
  const unique = new Map<string, PlannedDay>();
  for (const d of days) if (!unique.has(d.date)) unique.set(d.date, d);
  const sorted = [...unique.values()].sort((a, b) => a.date.localeCompare(b.date));

  // Nghỉ bù: lễ rơi vào ngày nghỉ hằng tuần → ngày làm việc kế tiếp chưa phải ngày lễ
  const taken = new Set(sorted.map((d) => d.date));
  const comp: PlannedDay[] = [];
  for (const h of sorted) {
    if (h.source === 'COMPANY') continue;
    const d = new Date(`${h.date}T00:00:00Z`);
    if (isWorkingWeekday(d, mask)) continue;
    let next = addDays(d, 1);
    while (!isWorkingWeekday(next, mask) || taken.has(key(next))) next = addDays(next, 1);
    taken.add(key(next));
    comp.push({ date: key(next), name: `Nghỉ bù ${h.name}`, kind: 'COMPENSATORY', source: 'AUTO', needsConfirm: h.needsConfirm });
  }

  return [...sorted, ...comp].sort((a, b) => a.date.localeCompare(b.date));
}
