/**
 * Tìm đường đi bộ cho click-to-walk (thuần TS, test được): lưới ô vuông phủ vùng đi được, đồ đạc chiếm chỗ
 * (tính cả bán kính thân người) → A* 8 hướng → rút gọn bằng kiểm tra tầm nhìn thẳng, ra các điểm rẽ.
 * Nhân vật đi vòng quầy kệ, qua đúng cửa (vd. vào phòng Lab qua cửa kính trượt) thay vì đâm vào vách rồi đứng lại.
 */
export interface PathObstacle {
  posX: number;
  posZ: number;
  rotY: number;
  widthM: number;
  depthM: number;
}
export interface PathOpts {
  bounds: { x0: number; x1: number; z0: number; z1: number };
  /** Ô lưới (m) */
  cell?: number;
  /** Bán kính thân người */
  radius?: number;
  /** Ngoài đồ đạc: điểm có đi được không (sàn, sân, cửa, khuôn viên…) */
  passable?: (x: number, z: number) => boolean;
}
export interface Pt {
  x: number;
  z: number;
}

interface Grid {
  nx: number;
  nz: number;
  cell: number;
  x0: number;
  z0: number;
  /** 0 = chưa xét, 1 = trống, 2 = bị chắn */
  state: Uint8Array;
  passable?: (x: number, z: number) => boolean;
}

function buildGrid(obstacles: PathObstacle[], o: PathOpts): Grid {
  const cell = o.cell ?? 0.3;
  const r = o.radius ?? 0.3;
  const { x0, x1, z0, z1 } = o.bounds;
  const nx = Math.max(1, Math.ceil((x1 - x0) / cell));
  const nz = Math.max(1, Math.ceil((z1 - z0) / cell));
  // Ô ngoài đồ đạc chỉ hỏi `passable` khi A* thật sự chạm tới (khuôn viên rộng: tránh xét hàng trăm nghìn ô mỗi lần bấm)
  const state = new Uint8Array(nx * nz);
  // Raster từng vật thể: chỉ duyệt các ô trong hộp bao (nhanh cả khi khuôn viên rộng)
  for (const ob of obstacles) {
    const c = Math.cos(ob.rotY);
    const s = Math.sin(ob.rotY);
    const hw = ob.widthM / 2 + r;
    const hd = ob.depthM / 2 + r;
    const ex = Math.abs(hw * c) + Math.abs(hd * s);
    const ez = Math.abs(hw * s) + Math.abs(hd * c);
    const i0 = Math.max(0, Math.floor((ob.posX - ex - x0) / cell));
    const i1 = Math.min(nx - 1, Math.floor((ob.posX + ex - x0) / cell));
    const j0 = Math.max(0, Math.floor((ob.posZ - ez - z0) / cell));
    const j1 = Math.min(nz - 1, Math.floor((ob.posZ + ez - z0) / cell));
    for (let j = j0; j <= j1; j++) {
      const rz = z0 + (j + 0.5) * cell - ob.posZ;
      for (let i = i0; i <= i1; i++) {
        const rx = x0 + (i + 0.5) * cell - ob.posX;
        const lx = rx * c - rz * s;
        const lz = rx * s + rz * c;
        if (Math.abs(lx) < hw && Math.abs(lz) < hd) state[j * nx + i] = 2;
      }
    }
  }
  return { nx, nz, cell, x0, z0, state, passable: o.passable };
}

const idxOf = (g: Grid, p: Pt): [number, number] => [Math.floor((p.x - g.x0) / g.cell), Math.floor((p.z - g.z0) / g.cell)];
const inside = (g: Grid, i: number, j: number) => i >= 0 && j >= 0 && i < g.nx && j < g.nz;
function free(g: Grid, i: number, j: number): boolean {
  if (!inside(g, i, j)) return false;
  const k = j * g.nx + i;
  let v = g.state[k];
  if (!v) {
    v = !g.passable || g.passable(g.x0 + (i + 0.5) * g.cell, g.z0 + (j + 0.5) * g.cell) ? 1 : 2;
    g.state[k] = v;
  }
  return v === 1;
}
const center = (g: Grid, i: number, j: number): Pt => ({ x: g.x0 + (i + 0.5) * g.cell, z: g.z0 + (j + 0.5) * g.cell });

/** Ô trống gần nhất (tìm theo vòng vuông nở dần) */
function nearestFree(g: Grid, i: number, j: number, maxR = 12): [number, number] | null {
  if (free(g, i, j)) return [i, j];
  for (let r = 1; r <= maxR; r++) {
    let best: [number, number] | null = null;
    let bd = Infinity;
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        if (!free(g, i + di, j + dj)) continue;
        const d = di * di + dj * dj;
        if (d < bd) {
          bd = d;
          best = [i + di, j + dj];
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Đoạn thẳng a→b chỉ đi qua ô trống (lấy mẫu dày ¼ ô) */
function clearLine(g: Grid, a: Pt, b: Pt): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.max(1, Math.ceil(d / (g.cell * 0.25)));
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const [i, j] = idxOf(g, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    if (!free(g, i, j)) return false;
  }
  return true;
}

/** Hàng đợi ưu tiên nhị phân (min-heap theo f) */
class Heap {
  private k: number[] = [];
  private f: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, pri: number) {
    const k = this.k;
    const f = this.f;
    k.push(key);
    f.push(pri);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (f[p] <= f[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [f[p], f[i]] = [f[i], f[p]];
      i = p;
    }
  }
  pop(): number {
    const k = this.k;
    const f = this.f;
    const top = k[0];
    const lk = k.pop()!;
    const lf = f.pop()!;
    if (k.length) {
      k[0] = lk;
      f[0] = lf;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < k.length && f[l] < f[m]) m = l;
        if (r < k.length && f[r] < f[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [f[m], f[i]] = [f[i], f[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Đường đi từ `from` tới `to` (không gồm điểm xuất phát). Điểm đích bị chắn → dừng ở ô trống gần nhất.
 * Không tìm được đường → [] (giữ hành vi cũ ở nơi gọi: đi thẳng).
 */
export function findPath(obstacles: PathObstacle[], from: Pt, to: Pt, opts: PathOpts): Pt[] {
  const g = buildGrid(obstacles, opts);
  const [si0, sj0] = idxOf(g, from);
  const [gi0, gj0] = idxOf(g, to);
  const s = nearestFree(g, si0, sj0, 4);
  const e = nearestFree(g, gi0, gj0);
  if (!s || !e) return [];
  const goal = free(g, gi0, gj0) ? to : center(g, e[0], e[1]);
  if (clearLine(g, from, goal) || (s[0] === e[0] && s[1] === e[1])) return [goal];
  const N = g.nx * g.nz;
  const gs = new Float32Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const sk = s[1] * g.nx + s[0];
  const ek = e[1] * g.nx + e[0];
  const h = (i: number, j: number) => {
    const dx = Math.abs(i - e[0]);
    const dz = Math.abs(j - e[1]);
    return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz);
  };
  gs[sk] = 0;
  const open = new Heap();
  open.push(sk, h(s[0], s[1]));
  const D = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
  ];
  let found = false;
  let guard = 0;
  while (open.size && guard++ < 200_000) {
    const k = open.pop();
    if (closed[k]) continue;
    if (k === ek) {
      found = true;
      break;
    }
    closed[k] = 1;
    const i = k % g.nx;
    const j = (k - i) / g.nx;
    for (const [di, dj, cost] of D) {
      const ni = i + di;
      const nj = j + dj;
      if (!free(g, ni, nj)) continue;
      // Đi chéo không cắt góc vật cản
      if (di && dj && (!free(g, i + di, j) || !free(g, i, j + dj))) continue;
      const nk = nj * g.nx + ni;
      if (closed[nk]) continue;
      const ng = gs[k] + cost;
      if (ng < gs[nk]) {
        gs[nk] = ng;
        came[nk] = k;
        open.push(nk, ng + h(ni, nj));
      }
    }
  }
  if (!found) return [];
  const cells: Pt[] = [];
  for (let k = ek; k !== -1 && k !== sk; k = came[k]) cells.push(center(g, k % g.nx, Math.floor(k / g.nx)));
  cells.reverse();
  cells[cells.length - 1] = goal;
  // Rút gọn: từ điểm hiện tại nhảy tới điểm xa nhất còn nhìn thẳng thấy
  const out: Pt[] = [];
  let cur = from;
  let i = 0;
  while (i < cells.length) {
    let far = i;
    for (let k = cells.length - 1; k > i; k--) {
      if (clearLine(g, cur, cells[k])) {
        far = k;
        break;
      }
    }
    out.push(cells[far]);
    cur = cells[far];
    i = far + 1;
  }
  return out;
}
