/**
 * Xe điện tham quan khuôn viên showroom (thuần TS, test được): vòng đường nội bộ quanh nhà xưởng,
 * trạm đón trước cửa, lộ trình bo góc và lấy vị trí/hướng theo quãng đường đã đi.
 */
export interface ShowroomRing {
  /** Tim đường 4 cạnh */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  roadW: number;
  /** Trạm đón/trả khách (trên tim đường trước mặt tiền) */
  stop: { x: number; z: number };
}

export function showroomRing(widthM: number, depthM: number): ShowroomRing {
  const hx = widthM / 2 + 1 + 7;
  const hz = depthM / 2 + 2 + 7;
  return { x0: -hx, x1: hx, z0: -hz, z1: hz, roadW: 6, stop: { x: 5, z: hz } };
}

/** Lộ trình vòng (chạy làn phải, bo góc bán kính 3.5m), bắt đầu từ trạm, đi ngược chiều kim đồng hồ nhìn từ trên */
export function tourPath(r: ShowroomRing): { x: number; z: number }[] {
  const lane = 1.4; // chạy lệch phải tim đường
  const x0 = r.x0 + lane;
  const x1 = r.x1 - lane;
  const z0 = r.z0 + lane;
  const z1 = r.z1 - lane;
  const R = 3.5;
  const pts: { x: number; z: number }[] = [];
  const arc = (cx: number, cz: number, a0: number, a1: number) => {
    for (let i = 0; i <= 6; i++) {
      const a = a0 + ((a1 - a0) * i) / 6;
      pts.push({ x: cx + Math.cos(a) * R, z: cz + Math.sin(a) * R });
    }
  };
  pts.push({ x: r.stop.x, z: z1 });
  arc(x1 - R, z1 - R, Math.PI / 2, 0); // góc trước phải
  arc(x1 - R, z0 + R, 0, -Math.PI / 2); // góc sau phải
  arc(x0 + R, z0 + R, -Math.PI / 2, -Math.PI); // góc sau trái
  arc(x0 + R, z1 - R, Math.PI, Math.PI / 2); // góc trước trái
  pts.push({ x: r.stop.x, z: z1 });
  return pts;
}

/** Độ dài tích luỹ của lộ trình */
export function pathLengths(pts: { x: number; z: number }[]): number[] {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  return out;
}

/** Vị trí & hướng tại quãng đường s (m) trên lộ trình khép kín */
export function samplePath(pts: { x: number; z: number }[], lens: number[], s: number): { x: number; z: number; rotY: number } {
  const total = lens[lens.length - 1];
  const d = ((s % total) + total) % total;
  let i = 1;
  while (i < lens.length - 1 && lens[i] < d) i++;
  const a = pts[i - 1];
  const b = pts[i];
  const seg = lens[i] - lens[i - 1] || 1;
  const t = (d - lens[i - 1]) / seg;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, rotY: Math.atan2(b.x - a.x, b.z - a.z) };
}

// ───────────── Bố cục khuôn viên showroom (dùng chung cho dựng cảnh, đi bộ, lái ô tô) ─────────────
export interface Box2 {
  x: number;
  z: number;
  hw: number;
  hd: number;
}
export interface CampusLayout {
  /** Khối nhà xưởng (tính cả tường, chừa 0.3m) */
  building: Box2;
  /** Sàn trong nhà (đi lại bên trong) */
  floor: { hw: number; hd: number };
  /** Lối cửa chính giữa mặt tiền */
  door: { x0: number; x1: number };
  /** Ranh giới khuôn viên đi lại / lái xe */
  bounds: { x0: number; x1: number; z0: number; z1: number };
  /** Nhà xưởng lân cận (không đi xuyên) */
  neighbors: (Box2 & { h: number; rot: number; w: number; d: number; color: string })[];
  /** Chỗ đậu ô tô (bãi hông trái) */
  parking: { x: number; z: number; rotY: number; color: string }[];
  /** Hàng cây ven đường (gốc cây chắn xe/người, bán kính ~0.35m) */
  trees: { x: number; z: number; scale: number }[];
  /** Cột đèn đường (mặt đèn hướng ra ngoài) */
  lamps: { x: number; z: number; faceX: number; faceZ: number }[];
  /** Đường ngoài khuôn viên (ngoài đường vòng nhà xưởng): dải chữ nhật theo trục; `lanes` = có vạch giữa */
  roads: (Box2 & { lanes: boolean; highway?: boolean })[];
  /** Nhà phố / cửa hàng ven quốc lộ (không đi xuyên); `rot` 0 = mặt tiền hướng +Z */
  houses: (Box2 & { h: number; color: string; rot: number; sign: number })[];
  /** Ruộng lúa (đi/lái được, không trồng cây) */
  fields: Box2[];
  /** Tuyến xe chạy tự động: polyline (vòng kín hoặc chạy thẳng rồi quay lại đầu), số xe, tốc độ (m/s) */
  traffic: { pts: { x: number; z: number }[]; loop: boolean; cars: number; speed: number }[];
  /** Ao hồ hình elip (không lái/đi xuyên) */
  ponds: { x: number; z: number; rx: number; rz: number }[];
}

const TREE_R = 0.35;
const LAMP_R = 0.14;

/** Thứ tự ngẫu nhiên ổn định (bố cục giống nhau ở mọi máy) */
function seeded(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Vòng chữ nhật bo góc (bán kính r), thứ tự: dọc cạnh z0 theo +X → cạnh x1 theo +Z → cạnh z1 theo −X → cạnh x0 theo −Z.
 * Với trục three.js (Y lên) đây là chiều có lề phải nằm phía trong vòng.
 */
export function rectLoop(x0: number, z0: number, x1: number, z1: number, r: number): { x: number; z: number }[] {
  const pts: { x: number; z: number }[] = [];
  const arc = (cx: number, cz: number, a0: number) => {
    for (let i = 0; i <= 4; i++) {
      const a = a0 + (i / 4) * (Math.PI / 2);
      pts.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
    }
  };
  arc(x1 - r, z0 + r, -Math.PI / 2);
  arc(x1 - r, z1 - r, 0);
  arc(x0 + r, z1 - r, Math.PI / 2);
  arc(x0 + r, z0 + r, Math.PI);
  return pts;
}

const inEllipse = (p: { x: number; z: number; rx: number; rz: number }, x: number, z: number, pad = 0) =>
  ((x - p.x) / (p.rx + pad)) ** 2 + ((z - p.z) / (p.rz + pad)) ** 2 < 1;

export function campusLayout(widthM: number, depthM: number): CampusLayout {
  const halfW = widthM / 2 + 1;
  const halfD = depthM / 2 + 2;
  const ring = showroomRing(widthM, depthM);
  // Xưởng lân cận: (tâm x, tâm z, dài, sâu, cao, xoay, màu) — xoay ±90° thì đổi chiều dài/sâu theo trục thế giới
  const nb = (x: number, z: number, w: number, d: number, h: number, rot: number, color: string) => {
    const swap = Math.abs(Math.sin(rot)) > 0.5;
    return { x, z, w, d, h, rot, color, hw: (swap ? d : w) / 2, hd: (swap ? w : d) / 2 };
  };
  const neighbors = [
    nb(-halfW - 26, -6, 30, 22, 10, Math.PI / 2, '#d4d9df'),
    nb(halfW + 24, 0, 34, 20, 11, -Math.PI / 2, '#c9d3de'),
    nb(-14, -halfD - 22, 36, 18, 12, 0, '#d4d9df'),
    nb(26, -halfD - 26, 28, 18, 9, 0, '#c9d3de'),
  ];
  // ── Mạng đường ngoài: vành đai bao quanh khu + đường chính (nối dài đường trước mặt tiền) + đại lộ trước cửa + đường sau
  const OX0 = ring.x0 - 45;
  const OX1 = ring.x1 + 43;
  const OZ0 = ring.z0 - 41;
  const OZ1 = ring.z1 + 37;
  const OW = 4; // nửa bề rộng vành đai (8m, 2 làn)
  const backX = (neighbors[2].x + neighbors[2].hw + neighbors[3].x - neighbors[3].hw) / 2;
  const roads: CampusLayout['roads'] = [
    { x: (OX0 + OX1) / 2, z: OZ0, hw: (OX1 - OX0) / 2 + OW, hd: OW, lanes: true },
    { x: (OX0 + OX1) / 2, z: OZ1, hw: (OX1 - OX0) / 2 + OW, hd: OW, lanes: true },
    { x: OX0, z: (OZ0 + OZ1) / 2, hw: OW, hd: (OZ1 - OZ0) / 2 - OW, lanes: true },
    { x: OX1, z: (OZ0 + OZ1) / 2, hw: OW, hd: (OZ1 - OZ0) / 2 - OW, lanes: true },
    // Đường chính: nối dài đường trước mặt tiền sang 2 bên ra vành đai
    { x: (OX0 + OW + ring.x0 - 3) / 2, z: ring.z1, hw: (ring.x0 - 3 - OX0 - OW) / 2, hd: 3, lanes: true },
    { x: (ring.x1 + 3 + OX1 - OW) / 2, z: ring.z1, hw: (OX1 - OW - ring.x1 - 3) / 2, hd: 3, lanes: true },
    // Đại lộ cổng chính: thẳng từ cửa showroom ra vành đai trước
    { x: 0, z: (ring.z1 + 3 + OZ1 - OW) / 2, hw: 3, hd: (OZ1 - OW - ring.z1 - 3) / 2, lanes: true },
    // Đường sau: lách giữa 2 xưởng phía sau ra vành đai sau
    { x: backX, z: (ring.z0 - 3 + OZ0 + OW) / 2, hw: 3, hd: (ring.z0 - 3 - OZ0 - OW) / 2, lanes: true },
  ];
  // ── Bản đồ mở rộng ra ngoài khu nhà xưởng: quốc lộ 4 làn phía trước, 2 đường tỉnh hai bên, đường sau nối vòng
  const H = OZ1 + 44; // tim quốc lộ
  const HW = 6; // nửa bề rộng quốc lộ
  const PW = 3.5; // nửa bề rộng đường tỉnh
  const PX0 = OX0 - 42;
  const PX1 = OX1 + 42;
  const BZ = OZ0 - 20; // đường sau
  const WX0 = PX0 - 28;
  const WX1 = PX1 + 28;
  roads.push(
    { x: (WX0 + WX1) / 2, z: H, hw: (WX1 - WX0) / 2, hd: HW, lanes: true, highway: true },
    { x: PX0, z: (BZ - PW + H - HW) / 2, hw: PW, hd: (H - HW - BZ + PW) / 2, lanes: true },
    { x: PX1, z: (BZ - PW + H - HW) / 2, hw: PW, hd: (H - HW - BZ + PW) / 2, lanes: true },
    // Đường sau: nằm giữa 2 đường tỉnh
    { x: (PX0 + PX1) / 2, z: BZ, hw: (PX1 - PX0) / 2 - PW, hd: PW, lanes: true },
    // Nối đường chính → đường tỉnh; đại lộ → quốc lộ; đường sau nhà xưởng → đường sau
    { x: (PX0 + PW + OX0 - OW) / 2, z: ring.z1, hw: (OX0 - OW - PX0 - PW) / 2, hd: 3, lanes: true },
    { x: (OX1 + OW + PX1 - PW) / 2, z: ring.z1, hw: (PX1 - PW - OX1 - OW) / 2, hd: 3, lanes: true },
    { x: 0, z: (OZ1 + OW + H - HW) / 2, hw: 3, hd: (H - HW - OZ1 - OW) / 2, lanes: true },
    { x: backX, z: (BZ + PW + OZ0 - OW) / 2, hw: 3, hd: (OZ0 - OW - BZ - PW) / 2, lanes: true },
  );
  const ponds: CampusLayout['ponds'] = [
    { x: OX0 / 2 - 2, z: (ring.z1 + OZ1) / 2 + 1, rx: 13, rz: 9 }, // hồ lớn trước-trái
    { x: (ring.x1 + OX1) / 2 + 2, z: (ring.z1 + OZ1) / 2 + 2, rx: 9, rz: 7 }, // hồ trước-phải
    { x: OX0 + 17, z: (OZ0 + neighbors[0].z - neighbors[0].hd) / 2, rx: 8, rz: 8.5 }, // ao sau-trái
  ];
  // Nhà phố hai bên quốc lộ (chừa giao lộ), ruộng lúa 2 bên khu nhà xưởng
  const houses: CampusLayout['houses'] = [];
  {
    const hr = seeded(Math.round(widthM * 17 + depthM * 3));
    const colors = ['#f5e6c8', '#fde68a', '#bfdbfe', '#fecaca', '#d9f99d', '#e9d5ff', '#fed7aa', '#e5e7eb', '#a7f3d0'];
    const gaps = [0, PX0, PX1];
    for (const side of [-1, 1]) {
      let x = WX0 + 6;
      while (x < WX1 - 6) {
        const w = 4 + Math.floor(hr() * 3);
        const d = 10 + hr() * 4;
        const cx = x + w / 2;
        if (!gaps.some((g) => Math.abs(cx - g) < (g === 0 ? 7 : 8))) {
          const z = H + side * (HW + 2.8 + d / 2);
          houses.push({ x: cx, z, hw: w / 2, hd: d / 2, h: 6 + Math.floor(hr() * 3) * 3.2, color: colors[Math.floor(hr() * colors.length)], rot: side < 0 ? 0 : Math.PI, sign: Math.floor(hr() * 6) });
        }
        x += w + (hr() < 0.18 ? 3 + hr() * 4 : 0.05);
      }
    }
  }
  const fields: Box2[] = [];
  for (const [a, b] of [[PX0 + PW + 5, OX0 - OW - 5], [OX1 + OW + 5, PX1 - PW - 5]]) {
    const zA = BZ + PW + 5;
    const zB = ring.z1 - 3 - 5;
    if (b - a > 6 && zB - zA > 6) fields.push({ x: (a + b) / 2, z: (zA + zB) / 2, hw: (b - a) / 2, hd: (zB - zA) / 2 });
  }
  const parking = [
    { x: -halfW - 2.1, z: -2.5, rotY: 0, color: '#e2e8f0' },
    { x: -halfW - 2.1, z: -9, rotY: 0, color: '#1e3a8a' },
  ];
  const building = { x: 0, z: 0, hw: halfW + 0.3, hd: halfD + 0.3 };
  // Vùng giữ trống: phông cổng quán cà phê bên trái (nhìn từ cửa kính hông)
  const cafeBackdrop = { x: -halfW - 12, z: depthM * 0.32, hw: 9, hd: 9 };
  const onRoad = (x: number, z: number, pad: number) => roads.some((r) => inBox(r, x, z, pad));
  const ringZone = (x: number, z: number, pad: number) =>
    Math.abs(x) < ring.x1 + 3 + pad && Math.abs(z - (ring.z0 + ring.z1) / 2) < (ring.z1 - ring.z0) / 2 + 3 + pad;
  const clear = (x: number, z: number) =>
    !onRoad(x, z, 1.6) &&
    !ponds.some((p) => inEllipse(p, x, z, 1.8)) &&
    !neighbors.some((n) => inBox(n, x, z, 2)) &&
    !inBox(cafeBackdrop, x, z) &&
    !ringZone(x, z, 1.2) &&
    !houses.some((h) => inBox(h, x, z, 2.5)) &&
    !fields.some((f) => inBox(f, x, z, 0.5)) &&
    x > WX0 + 2 && x < WX1 - 2 && z > BZ - PW - 10 && z < H + HW + 22;

  // ── Cây: ven đường vòng nhà xưởng (như cũ, bỏ cây rơi vào đường mới) + ven mọi tuyến đường + quanh hồ + cụm cây ngoài đồng
  const trees: CampusLayout['trees'] = [];
  const RW = ring.roadW;
  const outer = RW / 2 + 2.6;
  const keepRingTree = (x: number, z: number) => !onRoad(x, z, 1.2) && !inBox(cafeBackdrop, x, z);
  for (let x = ring.x0; x <= ring.x1 + 0.1; x += 8.5) {
    for (const z of [ring.z0 - outer, ring.z1 + outer]) {
      const tx = x + Math.sin(x) * 0.6;
      if (keepRingTree(tx, z)) trees.push({ x: tx, z, scale: 1.05 + Math.abs(Math.sin(x * 0.7)) * 0.3 });
    }
  }
  for (let z = ring.z0 + 8; z <= ring.z1 - 4; z += 8.5) {
    for (const x of [ring.x0 - outer, ring.x1 + outer]) {
      const tz = z + Math.cos(z) * 0.6;
      if (keepRingTree(x, tz)) trees.push({ x, z: tz, scale: 1.05 + Math.abs(Math.cos(z * 0.7)) * 0.3 });
    }
  }
  const rnd = seeded(Math.round(widthM * 31 + depthM * 7));
  const addTree = (x: number, z: number, base = 1.05) => {
    if (!clear(x, z)) return;
    if (trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 16)) return;
    trees.push({ x, z, scale: base + rnd() * 0.35 });
  };
  for (const r of roads) {
    const alongX = r.hw > r.hd;
    const half = alongX ? r.hw : r.hd;
    const off = (alongX ? r.hd : r.hw) + 2.6;
    for (let t = -half + 4; t <= half - 4; t += 10) {
      for (const side of [-1, 1]) {
        const j = (rnd() - 0.5) * 1.4;
        if (alongX) addTree(r.x + t + j, r.z + side * off);
        else addTree(r.x + side * off, r.z + t + j);
      }
    }
  }
  for (const p of ponds) {
    const n = Math.round((Math.PI * (p.rx + p.rz)) / 7);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.3;
      const k = 3.6 + rnd() * 1.6;
      addTree(p.x + Math.cos(a) * (p.rx + k), p.z + Math.sin(a) * (p.rz + k), 1.15);
    }
  }
  // Cụm cây ngoài đồng (rải ngẫu nhiên ổn định) + vườn cây sau dãy nhà phố & quanh ruộng
  for (let i = 0; i < 70; i++) addTree(OX0 + rnd() * (OX1 - OX0), OZ0 + rnd() * (OZ1 - OZ0), 1.1);
  for (let i = 0; i < 60; i++) addTree(WX0 + rnd() * (WX1 - WX0), BZ - PW - 9 + rnd() * (H + HW + 20 - BZ + PW + 9), 1.15);

  // ── Cột đèn: quanh đường vòng nhà xưởng + dọc đường chính & đại lộ
  const lamps: CampusLayout['lamps'] = [];
  const inner = RW / 2 + 0.7;
  const lampOk = (x: number, z: number) => !onRoad(x, z, 0.3) && !inBox(cafeBackdrop, x, z);
  for (let x = ring.x0 + 6; x <= ring.x1 - 5; x += 14) {
    lamps.push({ x, z: ring.z0 + inner, faceX: 0, faceZ: -1 });
    lamps.push({ x, z: ring.z1 - inner, faceX: 0, faceZ: 1 });
  }
  for (let z = ring.z0 + 10; z <= ring.z1 - 8; z += 14) {
    lamps.push({ x: ring.x0 + inner, z, faceX: -1, faceZ: 0 });
    lamps.push({ x: ring.x1 - inner, z, faceX: 1, faceZ: 0 });
  }
  for (const r of roads.slice(4, 7)) {
    const alongX = r.hw > r.hd;
    const half = alongX ? r.hw : r.hd;
    for (let t = -half + 6; t <= half - 4; t += 16) {
      if (alongX) {
        const x = r.x + t;
        const z = r.z - r.hd - 0.7;
        if (lampOk(x, z)) lamps.push({ x, z, faceX: 0, faceZ: 1 });
      } else {
        const z = r.z + t;
        for (const side of [-1, 1]) {
          const x = r.x + side * (r.hw + 0.7);
          if (lampOk(x, z)) lamps.push({ x, z, faceX: -side, faceZ: 0 });
        }
      }
    }
  }
  // Đèn cao áp dọc quốc lộ (2 bên)
  for (let x = WX0 + 8; x < WX1 - 8; x += 26) {
    for (const side of [-1, 1]) {
      const z = H + side * (HW + 0.7);
      if (lampOk(x, z)) lamps.push({ x, z, faceX: 0, faceZ: -side });
    }
  }
  // ── Xe chạy tự động (bên phải đường): vành đai 2 chiều, vòng lớn đường tỉnh–quốc lộ–đường sau, quốc lộ chạy thẳng
  const traffic: CampusLayout['traffic'] = [
    { pts: rectLoop(OX0 + 2, OZ0 + 2, OX1 - 2, OZ1 - 2, 7), loop: true, cars: 2, speed: 9 },
    { pts: rectLoop(OX0 - 2, OZ0 - 2, OX1 + 2, OZ1 + 2, 9).reverse(), loop: true, cars: 1, speed: 9 },
    { pts: rectLoop(PX0 + 1.75, BZ + 1.75, PX1 - 1.75, H - 1.75, 9), loop: true, cars: 2, speed: 11 },
    // Quốc lộ: chạy thẳng, quá cuối đường 30m (ẩn) thì quay lại đầu
    { pts: [{ x: WX0 - 30, z: H + 1.5 }, { x: WX1 + 30, z: H + 1.5 }], loop: false, cars: 2, speed: 14 },
    { pts: [{ x: WX1 + 30, z: H - 4.5 }, { x: WX0 - 30, z: H - 4.5 }], loop: false, cars: 1, speed: 15 },
  ];
  return {
    building,
    floor: { hw: widthM / 2, hd: depthM / 2 },
    door: { x0: -1.2, x1: 1.2 },
    bounds: { x0: WX0 - 2, x1: WX1 + 2, z0: BZ - PW - 14, z1: H + HW + 24 },
    neighbors,
    parking,
    trees,
    lamps,
    roads,
    ponds,
    houses,
    fields,
    traffic,
  };
}

const inBox = (b: Box2, x: number, z: number, pad = 0) => Math.abs(x - b.x) < b.hw + pad && Math.abs(z - b.z) < b.hd + pad;

/** Điểm (x, z) ở ngoài nhà xưởng có đi/lái được không (trong ranh giới, không trong xưởng lân cận) */
export function campusFree(c: CampusLayout, x: number, z: number, pad = 0): boolean {
  if (x < c.bounds.x0 + pad || x > c.bounds.x1 - pad || z < c.bounds.z0 + pad || z > c.bounds.z1 - pad) return false;
  if (inBox(c.building, x, z, pad)) return false;
  if (c.neighbors.some((n) => inBox(n, x, z, pad))) return false;
  // Gốc cây / cột đèn: chỉ chừa thêm tối đa 0.1m (không chặn rộng theo pad của bãi đỗ)
  const pp = Math.min(pad, 0.1);
  for (const t of c.trees) if ((x - t.x) ** 2 + (z - t.z) ** 2 < (TREE_R + pp) ** 2) return false;
  for (const l of c.lamps) if ((x - l.x) ** 2 + (z - l.z) ** 2 < (LAMP_R + pp) ** 2) return false;
  for (const p of c.ponds) if (inEllipse(p, x, z, 0.3 + pp)) return false;
  for (const h of c.houses) if (inBox(h, x, z, pad)) return false;
  return true;
}

/** Đang ở trong nhà (sàn hoặc hành lang cửa) */
function insideHall(c: CampusLayout, x: number, z: number): boolean {
  return inBox(c.building, x, z);
}
function onFloor(c: CampusLayout, x: number, z: number): boolean {
  return Math.abs(x) <= c.floor.hw && Math.abs(z) <= c.floor.hd;
}
function inDoorway(c: CampusLayout, x: number, z: number): boolean {
  return x >= c.door.x0 && x <= c.door.x1 && z >= c.floor.hd - 0.05 && z <= c.building.hd + 0.05;
}

/**
 * Đi bộ khắp khuôn viên: trong nhà đi trên sàn; ra/vào nhà chỉ qua lối cửa chính; ngoài trời không xuyên
 * nhà xưởng & xưởng lân cận. Bị chặn 1 trục thì trượt theo trục còn lại.
 */
export function campusWalk(c: CampusLayout, px: number, pz: number, nx: number, nz: number): { x: number; z: number } {
  const ok = (x: number, z: number) => {
    if (inDoorway(c, x, z)) return true;
    if (insideHall(c, x, z)) return onFloor(c, x, z) && (insideHall(c, px, pz) || inDoorway(c, px, pz));
    return campusFree(c, x, z) && (!insideHall(c, px, pz) || inDoorway(c, px, pz));
  };
  if (ok(nx, nz)) return { x: nx, z: nz };
  if (ok(nx, pz)) return { x: nx, z: pz };
  if (ok(px, nz)) return { x: px, z: nz };
  return { x: px, z: pz };
}

/** Điểm bấm click-to-walk hợp lệ + chặng qua cửa nếu đi từ trong ra ngoài (hoặc ngược lại) */
export function campusRoute(c: CampusLayout, px: number, pz: number, tx: number, tz: number): { x: number; z: number }[] {
  const fromIn = insideHall(c, px, pz) && !inDoorway(c, px, pz);
  let target = { x: tx, z: tz };
  if (insideHall(c, tx, tz) && !inDoorway(c, tx, tz)) target = { x: Math.max(-c.floor.hw, Math.min(c.floor.hw, tx)), z: Math.max(-c.floor.hd, Math.min(c.floor.hd, tz)) };
  else if (!campusFree(c, tx, tz) && !inDoorway(c, tx, tz)) return [];
  const toIn = insideHall(c, target.x, target.z) && !inDoorway(c, target.x, target.z);
  if (fromIn === toIn) return [target];
  const mid = (c.door.x0 + c.door.x1) / 2;
  const inPt = { x: mid, z: c.floor.hd - 0.6 };
  const outPt = { x: mid, z: c.building.hd + 0.8 };
  return fromIn ? [inPt, outPt, target] : [outPt, inPt, target];
}

/** Xe/người có trong vùng lái xe ngoài trời không (để đặt ô tô / kiểm tra va chạm) */
export function campusCarFree(c: CampusLayout, x: number, z: number): boolean {
  return campusFree(c, x, z, 0.1);
}

/** Điểm đứng được (không xét hướng đi): sàn trong nhà, lối cửa chính, hoặc ngoài trời trống — dùng cho tìm đường */
export function campusPassable(c: CampusLayout, x: number, z: number): boolean {
  if (inDoorway(c, x, z)) return true;
  if (insideHall(c, x, z)) return onFloor(c, x, z);
  return campusFree(c, x, z);
}

// ───────────── Đường quanh quán cà phê (nối sang Showroom) ─────────────
export interface CafeStreets {
  /** Phố trước quán + đường hông phải chạy dọc mặt tiền showroom (đường nội bộ nối 2 khu) + làn đỗ xe */
  roads: (Box2 & { lanes: boolean })[];
  front: { z: number; hd: number };
  side: { x: number; hw: number; zEnd: number };
  parking: { x: number; z: number; rotY: number; color: string }[];
  traffic: CampusLayout['traffic'];
  /** Đèn đường */
  lamps: { x: number; z: number; faceX: number; faceZ: number }[];
  /** Lái ô tô lên quá điểm này trên đường hông → sang khu Showroom */
  exitZ: number;
}

export function cafeStreets(widthM: number, depthM: number): CafeStreets {
  const F = depthM / 2 + 9;
  const FH = 3.5;
  const L = widthM / 2 + 30;
  // Đường nội bộ giữa hàng rào quán (x = w/2) và tường showroom (x = w/2 + 6.6): rộng ~5.8m, 2 làn
  const R = widthM / 2 + 3.35;
  const RH = 2.9;
  const zEnd = -depthM / 2 - 34;
  const roads: CafeStreets['roads'] = [
    { x: 0, z: F, hw: L, hd: FH, lanes: true },
    { x: R, z: (zEnd + F - FH) / 2, hw: RH, hd: (F - FH - zEnd) / 2, lanes: true },
    // Làn đỗ xe bên kia phố
    { x: -widthM / 2 - 9, z: F + FH + 1.3, hw: 15, hd: 1.3, lanes: false },
    // Miệng ngã ba loe rộng (bo góc) → ô tô rẽ vào/ra đường nội bộ không cạ góc
    { x: R, z: F - FH - 2.4, hw: RH + 2.8, hd: 2.4, lanes: false },
  ];
  const lamps: CafeStreets['lamps'] = [];
  for (let x = -L + 6; x < L - 4; x += 15) lamps.push({ x, z: F + FH + 0.6 + (Math.abs(x + widthM / 2 + 9) < 16 ? 2.6 : 0), faceX: 0, faceZ: -1 });
  for (let z = zEnd + 6; z < F - FH - 4; z += 15) lamps.push({ x: R + RH + 0.5, z, faceX: -1, faceZ: 0 });
  return {
    roads,
    front: { z: F, hd: FH },
    side: { x: R, hw: RH, zEnd },
    parking: [
      { x: -widthM / 2 - 11, z: F + FH + 1.3, rotY: Math.PI / 2, color: '#e2e8f0' },
      { x: -widthM / 2 - 4, z: F + FH + 1.3, rotY: Math.PI / 2, color: '#b91c1c' },
    ],
    // Làn phải: đi +X ở làn xa quán (z lớn), đi −X ở làn sát quán; đường hông: xuống (+Z) làn x nhỏ, lên (−Z) làn x lớn
    traffic: [
      { pts: [{ x: -L - 30, z: F + 1.75 }, { x: L + 30, z: F + 1.75 }], loop: false, cars: 2, speed: 9 },
      { pts: [{ x: L + 30, z: F - 1.75 }, { x: -L - 30, z: F - 1.75 }], loop: false, cars: 1, speed: 9 },
      { pts: [{ x: R - 1.45, z: zEnd - 30 }, { x: R - 1.45, z: F - 1.75 }, { x: -L - 30, z: F - 1.75 }], loop: false, cars: 1, speed: 7 },
    ],
    lamps,
    exitZ: -depthM / 2 - 6,
  };
}

/** Ô tô ở quán cà phê chỉ chạy trên mặt đường (phố trước, đường hông, làn đỗ) */
export function cafeCarFree(c: CafeStreets, x: number, z: number): boolean {
  // Nới 0.25m ra mép (lên bó vỉa) → các dải đường liền mạch ở chỗ nối, không kẹt góc xe
  return c.roads.some((r) => inBox(r, x, z, 0.25));
}
