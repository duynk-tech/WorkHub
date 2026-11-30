import { describe, expect, it } from 'vitest';
import { findPath } from '@/lib/space-3d-path';
import { showroomTemplate } from '@/lib/space-3d-templates';

const segClear = (a: { x: number; z: number }, b: { x: number; z: number }, box: { x0: number; x1: number; z0: number; z1: number }) => {
  for (let t = 0; t <= 1; t += 0.01) {
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    if (x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1) return false;
  }
  return true;
};

describe('tìm đường click-to-walk', () => {
  const bounds = { x0: -10, x1: 10, z0: -10, z1: 10 };
  it('đường thẳng thông thoáng → 1 điểm đích', () => {
    expect(findPath([], { x: -5, z: 0 }, { x: 5, z: 0 }, { bounds })).toEqual([{ x: 5, z: 0 }]);
  });
  it('vòng qua quầy chắn giữa đường, không cắt qua quầy', () => {
    const counter = { posX: 0, posZ: 0, rotY: 0, widthM: 1, depthM: 6 };
    const p = findPath([counter], { x: -5, z: 0 }, { x: 5, z: 0 }, { bounds });
    expect(p.length).toBeGreaterThan(1);
    expect(p[p.length - 1]).toEqual({ x: 5, z: 0 });
    const box = { x0: -0.5, x1: 0.5, z0: -3, z1: 3 };
    let cur = { x: -5, z: 0 };
    for (const q of p) {
      expect(segClear(cur, q, box)).toBe(true);
      cur = q;
    }
  });
  it('phòng kín vách có 1 cửa → đi vào qua cửa', () => {
    // Vách ngang z=0 từ x=-10..10, hở cửa ở x∈[2,4]
    const walls = [
      { posX: -4, posZ: 0, rotY: 0, widthM: 12, depthM: 0.1 },
      { posX: 7, posZ: 0, rotY: 0, widthM: 6, depthM: 0.1 },
    ];
    const p = findPath(walls, { x: -6, z: 5 }, { x: -6, z: -5 }, { bounds });
    expect(p.length).toBeGreaterThan(1);
    // Có điểm đi qua khe cửa
    let crossed = false;
    let cur = { x: -6, z: 5 };
    for (const q of p) {
      if ((cur.z > 0) !== (q.z > 0)) {
        const t = cur.z / (cur.z - q.z);
        const x = cur.x + (q.x - cur.x) * t;
        expect(x).toBeGreaterThan(2);
        expect(x).toBeLessThan(4);
        crossed = true;
      }
      cur = q;
    }
    expect(crossed).toBe(true);
  });
  it('showroom mẫu: từ sảnh vào phòng Lab qua cửa kính trượt', () => {
    const objs = showroomTemplate({ widthM: 36, depthM: 32 });
    const PASS = new Set(['RUG', 'PENDANT_LIGHT', 'WALL_ART', 'DOOR', 'ROOM_ZONE', 'RED_CARPET', 'BOOTH', 'MENU_BOARD']);
    const obs = objs.filter((o) => !PASS.has(o.kind) && (o.posY ?? 0) <= 0.3);
    const zone = objs.find((o) => o.kind === 'ROOM_ZONE')!;
    const t0 = performance.now();
    const p = findPath(obs, { x: 0, z: 6 }, { x: zone.posX + 1, z: zone.posZ + 1.6 }, { bounds: { x0: -18, x1: 18, z0: -16, z1: 16 }, radius: 0.34 });
    expect(performance.now() - t0).toBeLessThan(200);
    expect(p.length).toBeGreaterThan(1);
    const end = p[p.length - 1];
    expect(Math.hypot(end.x - (zone.posX + 1), end.z - (zone.posZ + 1.6))).toBeLessThan(0.6);
  });
});
