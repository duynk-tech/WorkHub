import * as THREE from 'three';
import type { Box2 } from '@/lib/space-3d-tour';
import { M } from './props/kit';

/**
 * Vẽ các dải đường nhựa theo trục (dùng chung Showroom & Quán cà phê): mặt nhựa, vạch tim (đường rộng: vàng liền,
 * đường nhỏ: trắng đứt), vạch mép trắng — bỏ vạch ở chỗ giao nhau và vùng `skip`.
 * Mọi mesh dùng vật liệu chung → gộp tĩnh còn vài lượt vẽ.
 */
export function drawRoadStrips(env: THREE.Object3D, roads: (Box2 & { lanes?: boolean })[], skip: (x: number, z: number) => boolean = () => false) {
  const asphalt = M.paint('#474b52', 0.95);
  const white = M.paint('#f1f5f9', 0.6);
  const yellow = M.paint('#facc15', 0.6);
  const onOther = (x: number, z: number, self: number) => roads.some((r, i) => i !== self && Math.abs(x - r.x) < r.hw + 0.3 && Math.abs(z - r.z) < r.hd + 0.3);
  roads.forEach((r, i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r.hw * 2, r.hd * 2), asphalt);
    m.rotation.x = -Math.PI / 2;
    m.position.set(r.x, -0.026, r.z);
    m.receiveShadow = true;
    env.add(m);
    if (r.lanes === false) return;
    const alongX = r.hw > r.hd;
    const half = alongX ? r.hw : r.hd;
    const wide = (alongX ? r.hd : r.hw) > 3.5;
    for (let t = -half + 1; t < half - 1; t += wide ? 2 : 4) {
      const x = alongX ? r.x + t : r.x;
      const z = alongX ? r.z : r.z + t;
      if (onOther(x, z, i) || skip(x, z)) continue;
      const len = wide ? 2.02 : 2;
      const d = new THREE.Mesh(new THREE.PlaneGeometry(alongX ? len : 0.14, alongX ? 0.14 : len), wide ? yellow : white);
      d.rotation.x = -Math.PI / 2;
      d.position.set(x, -0.018, z);
      env.add(d);
      for (const side of [-1, 1]) {
        const ex = alongX ? x : r.x + side * (r.hw - 0.35);
        const ez = alongX ? r.z + side * (r.hd - 0.35) : z;
        if (onOther(ex, ez, i)) continue;
        const e = new THREE.Mesh(new THREE.PlaneGeometry(alongX ? (wide ? 2.02 : 4.02) : 0.1, alongX ? 0.1 : wide ? 2.02 : 4.02), white);
        e.rotation.x = -Math.PI / 2;
        e.position.set(ex + (alongX && !wide ? 1 : 0), -0.019, ez + (!alongX && !wide ? 1 : 0));
        env.add(e);
      }
    }
  });
}

/** Cột đèn đường cần vươn ra mặt đường (`faceX/faceZ` = hướng cần đèn) */
export function addStreetLamp(env: THREE.Object3D, pole: THREE.Material, lampMat: THREE.Material, x: number, z: number, faceX: number, faceZ: number) {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 5.2, 8), pole);
  c.position.set(x, 2.6, z);
  env.add(c);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(faceX) > 0 ? 1.1 : 0.08, 0.07, Math.abs(faceZ) > 0 ? 1.1 : 0.08), pole);
  arm.position.set(x + faceX * 0.55, 5.15, z + faceZ * 0.55);
  env.add(arm);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.22), lampMat);
  head.position.set(x + faceX * 1.05, 5.08, z + faceZ * 1.05);
  env.add(head);
}
