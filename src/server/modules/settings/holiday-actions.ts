'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/server/auth/context';
import { writeAudit } from '@/server/lib/audit';
import { suggestHolidays, type PlannedDay } from '@/lib/holiday-plan';
import { fetchOfficialHolidays } from './holiday-source';

type Result = { ok: boolean; message: string };

export interface HolidayRow {
  id: number; date: string; name: string; isPaid: boolean; kind: string; source: string; note: string | null;
}

const toRow = (h: { id: number; date: Date; name: string; isPaid: boolean; kind: string; source: string; note: string | null }): HolidayRow => ({
  id: h.id, date: h.date.toISOString().slice(0, 10), name: h.name, isPaid: h.isPaid,
  // Bản ghi cũ (trước khi có cột loại) coi là ngày nghỉ lễ
  kind: h.kind || 'HOLIDAY', source: h.source || 'LAW', note: h.note ?? null,
});

export async function listHolidaysAction(year: number): Promise<HolidayRow[]> {
  await requirePermission('FEATURE_SETTING_HOLIDAY');
  const rows = await prisma.holiday.findMany({ where: { year }, orderBy: { date: 'asc' } });
  return rows.map(toRow);
}

/** Ca làm việc phổ biến nhất — dùng để biết thứ Bảy có phải ngày làm không khi tính nghỉ bù. */
async function commonWorkDaysMask(): Promise<number> {
  const top = await prisma.employee.groupBy({
    by: ['workShiftId'], where: { status: 'ACTIVE', workShiftId: { not: null } },
    _count: { _all: true }, orderBy: { _count: { workShiftId: 'desc' } }, take: 1,
  });
  if (!top[0]?.workShiftId) return 62;
  const shift = await prisma.workShift.findUnique({ where: { id: top[0].workShiftId }, select: { workDays: true } });
  return shift?.workDays ?? 62;
}

/**
 * Gợi ý lịch nghỉ cho một năm: lễ theo luật (tự tính Tết, Giỗ Tổ theo âm lịch),
 * nghỉ bù khi trùng ngày nghỉ hằng tuần, và ngày riêng công ty chép từ năm trước.
 * Chỉ xem trước — chưa ghi gì. Đánh dấu những ngày đã có để không ghi đè.
 */
export async function previewHolidayPlanAction(year: number): Promise<{ ok: boolean; message?: string; source?: 'official' | 'computed'; plan: (PlannedDay & { exists: boolean })[] }> {
  await requirePermission('FEATURE_SETTING_HOLIDAY');
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { ok: false, message: 'Năm không hợp lệ', plan: [] };

  const [mask, company, existing] = await Promise.all([
    commonWorkDaysMask(),
    prisma.holiday.findMany({ where: { source: 'COMPANY', year: { lt: year } }, orderBy: { year: 'desc' } }),
    prisma.holiday.findMany({ where: { year }, select: { date: true } }),
  ]);
  // Ngày riêng công ty: lấy theo năm gần nhất có khai báo
  const latestYear = company[0]?.year;
  const companyDays = company
    .filter((c) => c.year === latestYear && c.kind === 'HOLIDAY')
    .map((c) => ({ month: c.date.getUTCMonth() + 1, day: c.date.getUTCDate(), name: c.name }));

  const have = new Set(existing.map((e) => e.date.toISOString().slice(0, 10)));
  // Ưu tiên lịch chính thức (đã có nghỉ bù, làm bù theo thông báo Chính phủ); chưa có thì tự tính
  const official = await fetchOfficialHolidays(year);
  const computed = suggestHolidays(year, { workDaysMask: mask, companyDays });
  const base = official.length
    ? [...official, ...computed.filter((c) => c.source === 'COMPANY' && !official.some((o) => o.date === c.date))]
    : computed;
  const plan = base.sort((a, b) => a.date.localeCompare(b.date)).map((p) => ({ ...p, exists: have.has(p.date) }));
  return { ok: true, source: official.length ? 'official' : 'computed', plan };
}

const dayInput = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  name: z.string().trim().min(1).max(191),
  kind: z.enum(['HOLIDAY', 'COMPENSATORY', 'MAKEUP_WORKDAY']),
  source: z.enum(['LAW', 'COMPANY', 'AUTO']).default('LAW'),
  note: z.string().max(255).optional().nullable(),
});

/** Ghi các ngày đã chọn từ bản gợi ý. Ngày đã có thì giữ nguyên (không ghi đè chỉnh tay). */
export async function applyHolidayPlanAction(year: number, days: unknown[]): Promise<Result> {
  const ctx = await requirePermission('FEATURE_SETTING_HOLIDAY');
  const parsed = z.array(dayInput).max(60).safeParse(days);
  if (!parsed.success) return { ok: false, message: 'Danh sách ngày không hợp lệ' };
  const rows = parsed.data.filter((d) => Number(d.date.slice(0, 4)) === year);
  const res = await prisma.holiday.createMany({
    data: rows.map((d) => ({
      date: new Date(`${d.date}T00:00:00Z`), name: d.name, kind: d.kind, source: d.source, note: d.note ?? null,
      isPaid: d.kind !== 'MAKEUP_WORKDAY', year,
    })),
    skipDuplicates: true,
  });
  await writeAudit({ actorId: ctx.userId, entityType: 'Holiday', entityId: String(year), action: 'APPLY_PLAN', diff: { added: res.count } });
  revalidatePath('/settings');
  return { ok: true, message: `Đã thêm ${res.count} ngày vào lịch nghỉ năm ${year}` };
}

export async function saveHolidayDayAction(id: number | null, raw: unknown): Promise<Result> {
  const ctx = await requirePermission('FEATURE_SETTING_HOLIDAY');
  const parsed = dayInput.extend({ isPaid: z.boolean().default(true) }).safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ' };
  const d = parsed.data;
  const date = new Date(`${d.date}T00:00:00Z`);
  const data = {
    date, name: d.name, kind: d.kind, source: d.source, note: d.note ?? null,
    isPaid: d.kind === 'MAKEUP_WORKDAY' ? false : d.isPaid, year: date.getUTCFullYear(),
  };
  try {
    if (id) await prisma.holiday.update({ where: { id }, data });
    else await prisma.holiday.create({ data });
  } catch {
    return { ok: false, message: 'Ngày này đã có trong lịch — sửa dòng sẵn có thay vì thêm mới' };
  }
  await writeAudit({ actorId: ctx.userId, entityType: 'Holiday', entityId: d.date, action: id ? 'UPDATE' : 'CREATE', diff: d });
  revalidatePath('/settings');
  return { ok: true, message: 'Đã lưu' };
}

export async function deleteHolidayDayAction(id: number): Promise<Result> {
  const ctx = await requirePermission('FEATURE_SETTING_HOLIDAY');
  const row = await prisma.holiday.delete({ where: { id } }).catch(() => null);
  if (!row) return { ok: false, message: 'Không tìm thấy ngày này' };
  await writeAudit({ actorId: ctx.userId, entityType: 'Holiday', entityId: row.date.toISOString().slice(0, 10), action: 'DELETE', diff: { name: row.name } });
  revalidatePath('/settings');
  return { ok: true, message: 'Đã xoá' };
}
