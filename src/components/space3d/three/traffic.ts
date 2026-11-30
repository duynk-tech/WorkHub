import * as THREE from 'three';
import { pathLengths, samplePath, type CampusLayout } from '@/lib/space-3d-tour';
import { buildCar, CAR_L, CAR_W } from './car-drive';
import { mergeStaticGroup } from './merge';

/**
 * Xe ô tô chạy tự động trên các tuyến đường khuôn viên (kiểu thế giới mở): chạy làn phải, giảm tốc khi vào cua,
 * giữ khoảng cách xe trước, dừng khi có người / xe của người chơi chắn phía trước (sáng đèn phanh).
 * Mỗi xe gộp thành ~12 lượt vẽ. Chạy cục bộ ở mỗi máy (cùng vị trí khởi đầu theo thời gian thực).
 */
const COLORS = ['#b91c1c', '#f8fafc', '#111827', '#1d4ed8', '#9ca3af', '#065f46', '#78350f', '#e5e7eb'];

interface Lane {
  pts: { x: number; z: number }[];
  lens: number[];
  total: number;
  loop: boolean;
  speed: number;
}
interface TCar {
  root: THREE.Object3D;
  brake: THREE.MeshStandardMaterial;
  lane: number;
  s: number;
  v: number;
  rotY: number;
  x: number;
  z: number;
}

export class Traffic {
  readonly group = new THREE.Group();
  private lanes: Lane[] = [];
  private cars: TCar[] = [];

  constructor(defs: CampusLayout['traffic']) {
    let ci = 0;
    const t0 = (Date.now() / 1000) % 10_000;
    defs.forEach((d, li) => {
      const pts = d.loop ? [...d.pts, d.pts[0]] : d.pts;
      const lens = pathLengths(pts);
      const total = lens[lens.length - 1];
      this.lanes.push({ pts, lens, total, loop: d.loop, speed: d.speed });
      for (let i = 0; i < d.cars; i++) {
        const rig = buildCar(COLORS[ci++ % COLORS.length]);
        // Gộp cả xe (thân + bánh) → ít lượt vẽ; xe tự động không cần quay bánh
        const merged = mergeStaticGroup(rig.root);
        merged.userData.dynamic = true;
        this.group.add(merged);
        // Vị trí khởi đầu theo đồng hồ chung → các máy thấy gần giống nhau
        const s = (((i / d.cars) * total + t0 * d.speed * 0.6) % total + total) % total;
        this.cars.push({ root: merged, brake: rig.brake, lane: li, s, v: d.speed, rotY: 0, x: 0, z: 0 });
      }
    });
    for (const c of this.cars) this.place(c, 1, true);
  }

  private sample(l: Lane, s: number) {
    const ss = l.loop ? ((s % l.total) + l.total) % l.total : Math.min(l.total, Math.max(0, s));
    return samplePath(l.pts, l.lens, ss);
  }

  private place(c: TCar, k: number, snap = false) {
    const l = this.lanes[c.lane];
    const p = this.sample(l, c.s);
    c.x = p.x;
    c.z = p.z;
    const d = Math.atan2(Math.sin(p.rotY - c.rotY), Math.cos(p.rotY - c.rotY));
    c.rotY = snap ? p.rotY : c.rotY + d * k;
    c.root.position.set(p.x, 0, p.z);
    c.root.rotation.y = c.rotY;
    // Tuyến chạy thẳng: đoạn ngoài cuối đường (30m mỗi đầu) ẩn đi
    c.root.visible = l.loop || (c.s > 30 && c.s < l.total - 30);
  }

  /** `blockers`: người chơi / ô tô người chơi (x, z, bán kính) — xe tự động dừng nếu chắn phía trước */
  update(dt: number, blockers: { x: number; z: number; r: number }[]) {
    for (const c of this.cars) {
      const l = this.lanes[c.lane];
      let want = l.speed;
      // Vào cua: chậm lại
      const here = this.sample(l, c.s);
      const ahead = this.sample(l, c.s + 10);
      const turn = Math.abs(Math.atan2(Math.sin(ahead.rotY - here.rotY), Math.cos(ahead.rotY - here.rotY)));
      if (turn > 0.25) want *= 0.5;
      // Giữ khoảng cách xe trước cùng làn
      for (const o of this.cars) {
        if (o === c || o.lane !== c.lane) continue;
        const gap = l.loop ? (((o.s - c.s) % l.total) + l.total) % l.total : o.s - c.s;
        if (gap > 0 && gap < 14) want = Math.min(want, Math.max(0, (gap - 7) * 1.5));
      }
      // Người / xe người chơi chắn phía trước (quét 3 → 12m)
      if (c.root.visible) {
        for (let a = 3; a <= 12; a += 3) {
          const p = this.sample(l, c.s + a);
          if (blockers.some((b) => (b.x - p.x) ** 2 + (b.z - p.z) ** 2 < (b.r + 1.3) ** 2)) {
            want = Math.min(want, Math.max(0, (a - 4) * 1.2));
            break;
          }
        }
      }
      const braking = want < c.v - 0.3;
      c.v += (want - c.v) * Math.min(1, dt * (braking ? 3.5 : 0.9));
      c.s += c.v * dt;
      if (l.loop) c.s %= l.total;
      else if (c.s > l.total) c.s = 0;
      this.place(c, 1 - Math.exp(-dt * 8));
      c.brake.emissiveIntensity = braking || c.v < 0.5 ? 2.6 : 0.5;
    }
  }

  /** Điểm (x, z) nằm trong thân một xe tự động (va chạm cho ô tô người chơi) */
  hits(x: number, z: number): boolean {
    for (const c of this.cars) {
      if (!c.root.visible) continue;
      const dx = x - c.x;
      const dz = z - c.z;
      if (dx * dx + dz * dz > 9) continue;
      const cs = Math.cos(c.rotY);
      const sn = Math.sin(c.rotY);
      const lx = dx * cs - dz * sn;
      const lz = dx * sn + dz * cs;
      if (Math.abs(lx) < CAR_W / 2 + 0.05 && Math.abs(lz) < CAR_L / 2 + 0.05) return true;
    }
    return false;
  }
}
