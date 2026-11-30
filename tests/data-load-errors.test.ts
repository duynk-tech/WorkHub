import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  systemSetting: { findUnique: vi.fn(), findMany: vi.fn() },
  fnbEquipment: { findMany: vi.fn(), findUnique: vi.fn(), count: vi.fn() },
  customer: { findMany: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ prisma: db }));

import { getSetting, getSettings, getSettingsByKeys, withStrictSettings } from '@/server/modules/settings/service';
import { getSparePartPricingConfig } from '@/server/modules/spare-parts/service';
import { getEquipmentById, getEquipmentMetrics, listCustomersWithLocations, listEquipment } from '@/server/modules/equipment/service';

const down = new Error('database down');

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const model of Object.values(db)) for (const fn of Object.values(model)) fn.mockReset().mockRejectedValue(down);
});

describe('Đọc cấu hình khi database lỗi', () => {
  it('màn chỉnh sửa báo lỗi, không nhận giá trị mặc định', async () => {
    await expect(getSettings('general')).rejects.toThrow('database down');
  });

  it('phần hiển thị vẫn có giá trị dự phòng', async () => {
    expect(await getSetting('app.name', 'WorkHub')).toBe('WorkHub');
    expect(await getSettingsByKeys(['app.name'])).toEqual({});
  });

  it('đọc nghiêm ngặt thì báo lỗi, và không ảnh hưởng lần đọc thường sau đó', async () => {
    await expect(withStrictSettings(() => getSetting('x', 1))).rejects.toThrow('database down');
    await expect(withStrictSettings(() => getSettingsByKeys(['x']))).rejects.toThrow('database down');
    expect(await getSetting('x', 1)).toBe(1);
  });

  it('không tính giá bằng chính sách mặc định', async () => {
    await expect(getSparePartPricingConfig()).rejects.toThrow('database down');
  });

  it('chưa từng cấu hình giá thì vẫn dùng mặc định', async () => {
    db.systemSetting.findUnique.mockResolvedValue(null);
    expect((await getSparePartPricingConfig()).defaultVatRate).toBe(8);
  });
});

describe('Đọc thiết bị khi database lỗi', () => {
  it.each([
    ['danh sách', () => listEquipment()], ['chi tiết', () => getEquipmentById(1)],
    ['số liệu', () => getEquipmentMetrics()], ['khách hàng', () => listCustomersWithLocations()],
  ])('%s báo lỗi, không trả về rỗng', async (_name, run) => {
    await expect(run()).rejects.toThrow('database down');
  });

  it('mã không hợp lệ hoặc máy không tồn tại vẫn trả về null', async () => {
    expect(await getEquipmentById(0)).toBeNull();
    db.fnbEquipment.findUnique.mockResolvedValue(null);
    expect(await getEquipmentById(1)).toBeNull();
  });
});
