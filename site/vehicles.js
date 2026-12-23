// The 3D map vehicles from the app (MarkerRender.kt), as three.js geometry.
// Axes in metres: x = right, y = forward, z = up.
import { BufferAttribute, BufferGeometry } from "./lib/three.module.min.js";

const { PI, abs, sin, cos, sign, min, max } = Math;
const spow = (x, e) => sign(x) * abs(x) ** e;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = x => min(1, max(0, x));
const TUMBLE = 0.2;

// colour + how it is lit: 1 = painted, 0 = matt, 2 = a light that is on
const c = (hex, lit = 1) => [(hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255, lit];
const GLASS = c(0x16202e), DARK = c(0x1b1e24, 0), TYRE = c(0x15171b, 0), RIM = c(0xb9c0ca);
const TAIL = c(0xff2a35, 2), HEAD = c(0xf4faff, 2), PLATE = c(0xf2f4f7, 0);

class Mesh {
  pos = []; col = []; idx = [];

  /** nu × nv surface; `closed` wraps the second direction. */
  grid(nu, nv, closed, mat, point) {
    const base = this.pos.length / 3, pts = [];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) pts.push(point(i / (nu - 1), closed ? j / nv : j / (nv - 1)));
    const at = (i, j) => pts[min(nu - 1, max(0, i)) * nv + (closed ? (j + nv) % nv : min(nv - 1, max(0, j)))];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const p = pts[i * nv + j], a = at(i + 1, j), b = at(i - 1, j), d = at(i, j + 1), e = at(i, j - 1);
      const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [d[0] - e[0], d[1] - e[1], d[2] - e[2]];
      let n = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]];
      const l = Math.hypot(...n) || 1;
      n = n.map(x => x / l);
      this.pos.push(...p);
      this.col.push(...mat(...p, ...n));
    }
    const cols = closed ? nv : nv - 1;
    for (let i = 0; i < nu - 1; i++) for (let j = 0; j < cols; j++) {
      const a = base + i * nv + j, b = base + i * nv + (j + 1) % nv;
      this.idx.push(a, b, a + nv, b, b + nv, a + nv);
    }
  }
  blob(cx, cy, cz, hx, hy, hz, p, q, mat, n = 20) {
    this.grid(n, n, true, mat, (u, v) => {
      const s = sin((u - 0.5) * PI), t = max(0, 1 - abs(s) ** p) ** (1 / p), a = 2 * PI * v;
      return [cx + hx * t * spow(cos(a), 2 / q), cy + hy * s, cz + hz * t * spow(sin(a), 2 / q)];
    });
  }
  wheel(cx, cy, r) {
    this.grid(12, 28, true, (x, y, z, nx) => abs(nx) > 0.7 && (y - cy) ** 2 + (z - r) ** 2 < r * r * 0.4 ? RIM : TYRE, (u, v) => {
      const s = sin((u - 0.5) * PI), t = max(0, 1 - abs(s) ** 8) ** (1 / 8), a = 2 * PI * v;
      return [cx + 0.12 * s, cy + r * t * cos(a), r + r * t * sin(a)];
    });
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("paint", new BufferAttribute(new Float32Array(this.col), 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

const softMin = (a, b) => {
  const k = 0.12, h = clamp(0.5 + 0.5 * (b - a) / k);
  return lerp(b, a, h) - k * h * (1 - h);
};

export function car(hex, { length = 4.7, width = 1.84, belt = 0.95, hood = 0.88, roof = 1.44, rear = -1.62, front = 1.12, rearSlope = 0.95, frontSlope = 1.05, clearance = 0.2, wheel = 0.34 } = {}) {
  const m = new Mesh(), paint = c(hex), hl = length / 2, hw = width / 2, cabin = hw * 0.9, height = roof - belt + 0.08;
  const top = y => y > front - 0.2 ? lerp(belt, hood - 0.06, clamp((y - front + 0.2) / (hl - front + 0.2))) : belt;
  m.grid(72, 64, true, (x, y, z, nx, ny, nz) => {
    const ax = abs(x) / hw;
    if (z < clearance + 0.13) return DARK;
    if (y < -hl + 0.34 && z > belt * 0.62 && z < belt * 0.86 && ax > 0.52 && nz < 0.8) return TAIL;
    if (y < -hl + 0.2 && ax < 0.3 && z > belt * 0.5 && z < belt * 0.66) return PLATE;
    if (y > hl - 0.42 && z > hood * 0.62 && z < hood * 0.92 && ax > 0.56) return HEAD;
    if (y > hl - 0.2 && ax < 0.45 && z < hood * 0.66) return DARK;
    return paint;
  }, (u, v) => {
    const s = sin((u - 0.5) * PI), t = max(0, 1 - abs(s) ** 7) ** (1 / 7), a = 2 * PI * v, y = hl * s, zt = top(y);
    return [hw * t * spow(cos(a), 0.4), y, (zt + clearance) / 2 + (zt - clearance) / 2 * t * spow(sin(a), 0.4)];
  });
  m.grid(56, 44, false, (x, y, z, nx) => {
    const up = (z - belt + 0.08) / height, edge = abs(x) / (cabin * (1 - TUMBLE * up)), side = abs(nx) > 0.62;
    if (up < 0.2 || (up > 0.9 && y > rear + rearSlope * 0.86 && y < front - frontSlope * 0.86)) return paint;
    if (side && (abs(y - (rear + front) / 2 + 0.05) < 0.06 || up > 0.82)) return paint;
    return !side && edge > 0.86 ? paint : GLASS;
  }, (u, v) => {
    const y = rear + (front - rear) * u, h = height * max(0, softMin(softMin((y - rear) / rearSlope, (front - y) / frontSlope), 1));
    const a = PI * (1 - v), z = h * spow(sin(a), 0.4);
    return [cabin * spow(cos(a), 0.4) * (1 - TUMBLE * z / height), y, belt - 0.08 + z];
  });
  for (const s of [-1, 1]) {
    m.blob(s * (hw + 0.05), front - frontSlope * 0.55, belt + 0.06, 0.13, 0.1, 0.09, 2.5, 2.5, () => paint, 10);
    m.wheel(s * (hw - 0.1), -hl * 0.6, wheel);
    m.wheel(s * (hw - 0.1), hl * 0.62, wheel);
  }
  return m.geometry();
}
