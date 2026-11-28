import type { PlannedDay } from '@/lib/holiday-plan';

/**
 * Nguồn ngày nghỉ chính thức: lịch "Ngày lễ ở Việt Nam" công khai của Google (ICS).
 * Google cập nhật theo thông báo của Chính phủ nên có cả ngày nghỉ Tết thực tế,
 * ngày nghỉ bù và ngày đi làm bù — đúng phần mà công thức âm lịch không biết trước.
 * Lọc: DESCRIPTION "Ngày lễ" = được nghỉ; "Ngày lễ kỷ niệm" = chỉ kỷ niệm (Giáng sinh, Phục sinh…) → bỏ,
 * trừ các dòng "Ngày làm việc …" là ngày đi làm bù.
 */
export const GOOGLE_VN_HOLIDAYS_ICS =
  'https://calendar.google.com/calendar/ical/vi.vietnamese%23holiday%40group.v.calendar.google.com/public/basic.ics';

interface IcsEvent { date: string; summary: string; description: string }

/** Tách VEVENT từ ICS (gộp dòng gập theo RFC 5545). */
export function parseIcsEvents(ics: string): IcsEvent[] {
  const unfolded = ics.replace(/\r?\n[ \t]/g, '');
  const events: IcsEvent[] = [];
  for (const block of unfolded.split('BEGIN:VEVENT').slice(1)) {
    const get = (k: string) => block.match(new RegExp(`^${k}[^:]*:(.*)$`, 'm'))?.[1]?.trim() ?? '';
    const raw = get('DTSTART').replace(/\D/g, '').slice(0, 8);
    if (raw.length !== 8) continue;
    events.push({
      date: `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`,
      // Chuẩn hoá NFC: ICS có thể viết dấu tiếng Việt dạng tổ hợp (NFD) làm regex so khớp trượt
      summary: get('SUMMARY').replace(/\\,/g, ',').replace(/\\;/g, ';').normalize('NFC'),
      description: get('DESCRIPTION').replace(/\\n/g, '\n').replace(/\\,/g, ',').normalize('NFC'),
    });
  }
  return events;
}

export function classifyIcsEvents(events: IcsEvent[], year: number): PlannedDay[] {
  const out = new Map<string, PlannedDay>();
  for (const e of events) {
    if (!e.date.startsWith(`${year}-`)) continue;
    const name = e.summary.charAt(0).toUpperCase() + e.summary.slice(1);
    const official = /^Ngày lễ(\s|$)/i.test(e.description) && !/kỷ niệm/i.test(e.description.split('\n')[0]);
    let kind: PlannedDay['kind'] | null = null;
    if (/^ngày làm việc/i.test(e.summary)) kind = 'MAKEUP_WORKDAY';
    else if (official) kind = /bổ sung|bù|^ngày nghỉ/i.test(e.summary) ? 'COMPENSATORY' : 'HOLIDAY';
    if (!kind) continue;
    const label = kind === 'MAKEUP_WORKDAY' && name === 'Ngày làm việc' ? 'Ngày đi làm bù' : name;
    if (!out.has(e.date)) out.set(e.date, { date: e.date, name: label, kind, source: 'AUTO', note: 'Theo lịch ngày lễ Việt Nam (Google)' });
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Đọc lịch chính thức của một năm; lỗi mạng hoặc năm chưa có dữ liệu → mảng rỗng để dùng công thức âm lịch. */
export async function fetchOfficialHolidays(year: number): Promise<PlannedDay[]> {
  try {
    const res = await fetch(GOOGLE_VN_HOLIDAYS_ICS, { next: { revalidate: 86_400 }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    const days = classifyIcsEvents(parseIcsEvents(await res.text()), year);
    // Năm xa Google mới có vài ngày cố định — coi như chưa có lịch chính thức
    return days.filter((d) => d.kind !== 'MAKEUP_WORKDAY').length >= 6 ? days : [];
  } catch {
    return [];
  }
}
