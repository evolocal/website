export interface CloudPoint {
  x: number;
  y: number;
  z: number;
  heightNorm: number;
  size: number;
}

export interface DesktopGpuScene {
  chassis: CloudPoint[];
  memory: CloudPoint[];
  cooler: CloudPoint[];
  gpu: CloudPoint[];
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function addSegment(
  pts: CloudPoint[],
  rand: () => number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  count: number,
  heightNorm: number,
  size: number,
) {
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    pts.push({
      x: x0 + (x1 - x0) * t + (rand() - 0.5) * 0.008,
      y: y0 + (y1 - y0) * t + (rand() - 0.5) * 0.008,
      z: z0 + (z1 - z0) * t + (rand() - 0.5) * 0.008,
      heightNorm,
      size,
    });
  }
}

function addBoxEdges(
  pts: CloudPoint[],
  rand: () => number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  perEdge: number,
  heightNorm: number,
  size: number,
) {
  const c = perEdge;
  addSegment(pts, rand, x0, y0, z0, x1, y0, z0, c, heightNorm, size);
  addSegment(pts, rand, x0, y0, z1, x1, y0, z1, c, heightNorm, size);
  addSegment(pts, rand, x0, y0, z0, x0, y0, z1, c, heightNorm, size);
  addSegment(pts, rand, x1, y0, z0, x1, y0, z1, c, heightNorm, size);

  addSegment(pts, rand, x0, y1, z0, x1, y1, z0, c, heightNorm, size);
  addSegment(pts, rand, x0, y1, z1, x1, y1, z1, c, heightNorm, size);
  addSegment(pts, rand, x0, y1, z0, x0, y1, z1, c, heightNorm, size);
  addSegment(pts, rand, x1, y1, z0, x1, y1, z1, c, heightNorm, size);

  addSegment(pts, rand, x0, y0, z0, x0, y1, z0, c, heightNorm, size);
  addSegment(pts, rand, x1, y0, z0, x1, y1, z0, c, heightNorm, size);
  addSegment(pts, rand, x0, y0, z1, x0, y1, z1, c, heightNorm, size);
  addSegment(pts, rand, x1, y0, z1, x1, y1, z1, c, heightNorm, size);
}

function addPlane(
  pts: CloudPoint[],
  rand: () => number,
  axis: "x" | "y" | "z",
  fixed: number,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  count: number,
  heightNorm: number,
  size: number,
) {
  for (let i = 0; i < count; i++) {
    const u = u0 + rand() * (u1 - u0);
    const v = v0 + rand() * (v1 - v0);
    const j = (rand() - 0.5) * 0.01;
    if (axis === "x") {
      pts.push({ x: fixed + j, y: u, z: v, heightNorm, size });
    } else if (axis === "y") {
      pts.push({ x: u, y: fixed + j, z: v, heightNorm, size });
    } else {
      pts.push({ x: u, y: v, z: fixed + j, heightNorm, size });
    }
  }
}

function addFan(
  pts: CloudPoint[],
  rand: () => number,
  plane: "yz" | "xz",
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  ringCount: number,
  bladeCount: number,
  heightNorm: number,
  size: number,
) {
  for (let i = 0; i < ringCount; i++) {
    const a = (i / ringCount) * Math.PI * 2;
    const ca = Math.cos(a) * radius;
    const sa = Math.sin(a) * radius;
    pts.push({
      x: plane === "xz" ? cx + ca : cx,
      y: plane === "yz" ? cy + sa : cy,
      z: plane === "yz" ? cz + ca : cz + sa,
      heightNorm: Math.min(0.98, heightNorm + 0.1),
      size: size * 1.08,
    });
  }

  for (let i = 0; i < bladeCount; i++) {
    const blade = i % 7;
    const t = rand();
    const r = radius * (0.2 + t * 0.76);
    const a = (blade / 7) * Math.PI * 2 + t * 0.68 + (rand() - 0.5) * 0.2;
    const ca = Math.cos(a) * r;
    const sa = Math.sin(a) * r;
    const pitch = Math.sin(t * Math.PI) * 0.025;
    pts.push({
      x: plane === "xz" ? cx + ca : cx + pitch,
      y: plane === "yz" ? cy + sa : cy + pitch,
      z: plane === "yz" ? cz + ca : cz + sa,
      heightNorm: heightNorm * (0.72 + t * 0.28),
      size,
    });
  }
}

export function generateDesktopGpuScene(): DesktopGpuScene {
  const rand = createRng(50904090);
  const chassis: CloudPoint[] = [];

  addBoxEdges(chassis, rand, -0.88, 0.88, -0.94, 0.94, -0.43, 0.43, 125, 0.88, 1.42);
  addBoxEdges(chassis, rand, -0.86, 0.86, -0.92, 0.92, -0.41, 0.41, 45, 0.55, 1.15);

  for (const fx of [-0.7, 0.7]) {
    for (const fz of [-0.3, 0.3]) {
      addBoxEdges(chassis, rand, fx - 0.09, fx + 0.09, -1.03, -0.94, fz - 0.07, fz + 0.07, 12, 0.72, 1.25);
    }
  }

  addPlane(chassis, rand, "x", 0.88, -0.88, 0.88, -0.39, 0.39, 1050, 0.46, 1.12);
  for (const fy of [0.52, 0.07, -0.38]) {
    addFan(chassis, rand, "yz", 0.84, fy, 0.0, 0.2, 110, 320, 0.82, 1.32);
  }

  addPlane(chassis, rand, "y", 0.94, -0.82, 0.82, -0.38, 0.38, 1100, 0.58, 1.18);
  addSegment(chassis, rand, 0.68, 0.95, -0.22, 0.68, 0.95, 0.22, 48, 0.95, 1.48);

  addPlane(chassis, rand, "x", -0.88, -0.88, 0.88, -0.38, 0.38, 720, 0.42, 1.1);
  addFan(chassis, rand, "yz", -0.84, 0.46, -0.02, 0.19, 100, 260, 0.76, 1.26);
  for (let slot = 0; slot < 6; slot++) {
    const sy = -0.02 - slot * 0.075;
    addSegment(chassis, rand, -0.88, sy, -0.28, -0.88, sy, 0.22, 26, 0.7, 1.22);
  }

  addBoxEdges(chassis, rand, -0.86, 0.86, -0.94, -0.54, -0.41, 0.39, 58, 0.76, 1.3);
  addPlane(chassis, rand, "y", -0.54, -0.84, 0.84, -0.39, 0.37, 820, 0.54, 1.16);
  addPlane(chassis, rand, "z", 0.39, -0.84, 0.84, -0.92, -0.56, 760, 0.5, 1.14);

  addPlane(chassis, rand, "z", -0.36, -0.8, 0.52, -0.48, 0.82, 1200, 0.38, 1.1);
  addBoxEdges(chassis, rand, -0.76, -0.54, 0.24, 0.76, -0.35, -0.21, 20, 0.74, 1.24);
  addBoxEdges(chassis, rand, -0.52, 0.04, 0.68, 0.8, -0.35, -0.22, 18, 0.74, 1.24);
  const memory: CloudPoint[] = [];
  for (let d = 0; d < 4; d++) {
    const dx = 0.08 + d * 0.07;
    addBoxEdges(memory, rand, dx, dx + 0.032, 0.18, 0.64, -0.34, -0.17, 18, 0.86, 1.32);
  }

  const cooler: CloudPoint[] = [];
  addBoxEdges(cooler, rand, -0.42, -0.12, 0.28, 0.58, -0.35, -0.30, 28, 0.94, 1.3);
  addBoxEdges(cooler, rand, -0.48, -0.06, 0.22, 0.64, -0.3, 0.16, 36, 0.84, 1.34);
  for (let fin = 0; fin < 10; fin++) {
    const fy = 0.25 + (fin / 9) * 0.36;
    addPlane(cooler, rand, "y", fy, -0.47, -0.07, -0.29, 0.15, 72, 0.62, 1.14);
  }
  addFan(cooler, rand, "yz", -0.05, 0.43, -0.07, 0.17, 84, 210, 0.82, 1.26);

  const gpu: CloudPoint[] = [];
  const gx0 = -0.8;
  const gx1 = 0.52;
  const gy0 = -0.24;
  const gy1 = 0.05;
  const gz0 = -0.26;
  const gz1 = 0.29;

  addBoxEdges(gpu, rand, gx0, gx1, gy0, gy1, gz0, gz1, 95, 0.98, 1.58);
  addPlane(gpu, rand, "y", gy1, gx0 + 0.03, gx1 - 0.03, gz0 + 0.03, gz1 - 0.03, 1150, 0.86, 1.38);

  for (let i = 0; i < 640; i++) {
    const t = rand() * 2 - 1;
    const arm = i % 2 === 0 ? 1 : -1;
    gpu.push({
      x: -0.14 + t * 0.6,
      y: gy1 + 0.012,
      z: 0.015 + arm * (0.03 + Math.abs(t) * 0.21) + (rand() - 0.5) * 0.025,
      heightNorm: 0.99,
      size: 1.56,
    });
  }

  for (let f = 0; f < 26; f++) {
    const fx = gx0 + 0.06 + (f / 25) * (gx1 - gx0 - 0.12);
    addSegment(gpu, rand, fx, gy0 + 0.03, gz1, fx, gy1 - 0.03, gz1, 14, 0.84, 1.36);
  }
  addSegment(gpu, rand, -0.36, -0.02, gz1 + 0.015, 0.26, -0.02, gz1 + 0.015, 96, 1.0, 1.78);
  addSegment(gpu, rand, -0.36, -0.05, gz1 + 0.015, 0.26, -0.05, gz1 + 0.015, 72, 0.96, 1.62);

  addBoxEdges(gpu, rand, -0.38, 0.04, -0.12, -0.06, -0.14, 0.18, 32, 0.86, 1.32);

  addFan(gpu, rand, "xz", -0.44, gy0, 0.02, 0.21, 120, 420, 0.92, 1.44);
  addFan(gpu, rand, "xz", 0.18, gy0, 0.02, 0.21, 120, 420, 0.92, 1.44);

  return { chassis, memory, cooler, gpu };
}
