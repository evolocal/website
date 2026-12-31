export interface ParetoInputPoint<T> {
  id: string;
  label: string;
  x: number;
  y: number;
  weight: number | null;
  payload: T;
}

export interface ParetoPoint<T> extends ParetoInputPoint<T> {
  isFrontier: boolean;
}

export interface ParetoResult<T> {
  points: ParetoPoint<T>[];
  frontier: ParetoPoint<T>[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface ParetoOptions {
  xDirection?: "higher" | "lower";
  yDirection?: "higher" | "lower";
}

export type Pareto3DRole = "best_quality" | "fastest" | "lowest_memory" | "balanced";

export interface Pareto3DInputPoint<T> {
  id: string;
  label: string;
  quality: number;
  speed: number;
  memory: number | null;
  payload: T;
}

export interface Pareto3DPoint<T> extends Pareto3DInputPoint<T> {
  isFrontier: boolean;
  roles: readonly Pareto3DRole[];
}

export interface Pareto3DResult<T> {
  points: Pareto3DPoint<T>[];
  frontier: Pareto3DPoint<T>[];
}

const PARETO_EPS = 1e-9;

export function computeParetoFrontier<T>(
  inputs: readonly ParetoInputPoint<T>[],
  options: ParetoOptions = {},
): ParetoResult<T> {
  const xDir = options.xDirection ?? "higher";
  const yDir = options.yDirection ?? "higher";
  const valid = inputs.filter(
    (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
  );
  if (valid.length === 0) {
    return { points: [], frontier: [], minX: 0, maxX: 1, minY: 0, maxY: 1 };
  }

  const ordered = [...valid].sort((a, b) => {
    const xDiff = xDir === "higher" ? b.x - a.x : a.x - b.x;
    if (Math.abs(xDiff) > PARETO_EPS) return xDiff;
    const yDiff = yDir === "higher" ? b.y - a.y : a.y - b.y;
    if (Math.abs(yDiff) > PARETO_EPS) return yDiff;
    return a.id.localeCompare(b.id);
  });

  const frontierIds = new Set<string>();
  let bestY = yDir === "higher" ? -Infinity : Infinity;

  for (const pt of ordered) {
    const dominates =
      yDir === "higher" ? pt.y > bestY + PARETO_EPS : pt.y < bestY - PARETO_EPS;
    if (dominates) {
      frontierIds.add(pt.id);
      bestY = pt.y;
    }
  }

  const points: ParetoPoint<T>[] = valid.map((pt) => ({
    ...pt,
    isFrontier: frontierIds.has(pt.id),
  }));

  const frontier = points
    .filter((pt) => pt.isFrontier)
    .sort((a, b) => a.x - b.x);

  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  return { points, frontier, minX, maxX, minY, maxY };
}

function memoryKey(memory: number | null): number {
  if (memory === null || !Number.isFinite(memory) || memory <= 0) {
    return Infinity;
  }
  return memory;
}

function dominates3D<T>(a: Pareto3DInputPoint<T>, b: Pareto3DInputPoint<T>): boolean {
  const memA = memoryKey(a.memory);
  const memB = memoryKey(b.memory);
  const memNoWorse =
    memA === Infinity ? memB === Infinity : memB === Infinity || memA <= memB + PARETO_EPS;
  if (a.quality < b.quality - PARETO_EPS || a.speed < b.speed - PARETO_EPS || !memNoWorse) {
    return false;
  }
  const memBetter = memA !== Infinity && (memB === Infinity || memA < memB - PARETO_EPS);
  return a.quality > b.quality + PARETO_EPS || a.speed > b.speed + PARETO_EPS || memBetter;
}

function compare3DFrontier<T>(a: Pareto3DInputPoint<T>, b: Pareto3DInputPoint<T>): number {
  if (Math.abs(b.quality - a.quality) > PARETO_EPS) return b.quality - a.quality;
  if (Math.abs(b.speed - a.speed) > PARETO_EPS) return b.speed - a.speed;
  const memA = memoryKey(a.memory);
  const memB = memoryKey(b.memory);
  if (memA !== memB) {
    if (memA === Infinity) return 1;
    if (memB === Infinity) return -1;
    if (Math.abs(memA - memB) > PARETO_EPS) return memA - memB;
  }
  return a.id.localeCompare(b.id);
}

function assign3DRoles<T>(
  frontier: readonly Pareto3DInputPoint<T>[],
): Map<string, Pareto3DRole[]> {
  const roleMap = new Map<string, Pareto3DRole[]>();
  if (frontier.length === 0) return roleMap;

  let minQuality = Infinity;
  let maxQuality = -Infinity;
  let minSpeed = Infinity;
  let maxSpeed = -Infinity;
  let minMem = Infinity;
  let maxMem = -Infinity;

  for (const pt of frontier) {
    minQuality = Math.min(minQuality, pt.quality);
    maxQuality = Math.max(maxQuality, pt.quality);
    minSpeed = Math.min(minSpeed, pt.speed);
    maxSpeed = Math.max(maxSpeed, pt.speed);
    const m = memoryKey(pt.memory);
    if (m < Infinity) {
      minMem = Math.min(minMem, m);
      maxMem = Math.max(maxMem, m);
    }
  }

  for (const pt of frontier) {
    const roles: Pareto3DRole[] = [];
    if (pt.quality >= maxQuality - PARETO_EPS) roles.push("best_quality");
    if (pt.speed >= maxSpeed - PARETO_EPS) roles.push("fastest");
    const m = memoryKey(pt.memory);
    if (minMem < Infinity && m <= minMem + PARETO_EPS) roles.push("lowest_memory");
    roleMap.set(pt.id, roles);
  }

  if (frontier.length < 3) return roleMap;

  const qSpan = maxQuality - minQuality;
  const minLogS = Math.log1p(minSpeed);
  const maxLogS = Math.log1p(maxSpeed);
  const sSpan = maxLogS - minLogS;
  const hasMemRange = minMem < Infinity && maxMem > minMem + PARETO_EPS;
  const minLogM = hasMemRange ? Math.log(minMem) : 0;
  const maxLogM = hasMemRange ? Math.log(maxMem) : 0;

  let bestPoint: Pareto3DInputPoint<T> | null = null;
  let bestDist = Infinity;

  for (const pt of frontier) {
    const existing = roleMap.get(pt.id);
    if (existing && existing.length >= 3) continue;
    const nq = qSpan > PARETO_EPS ? (pt.quality - minQuality) / qSpan : 1;
    const ns = sSpan > PARETO_EPS ? (Math.log1p(pt.speed) - minLogS) / sSpan : 1;
    const m = memoryKey(pt.memory);
    const nm = hasMemRange
      ? m < Infinity
        ? (maxLogM - Math.log(m)) / (maxLogM - minLogM)
        : 0
      : 1;
    const dist = Math.hypot(1 - nq, 1 - ns, 1 - nm);
    if (
      bestPoint === null ||
      dist < bestDist - PARETO_EPS ||
      (Math.abs(dist - bestDist) <= PARETO_EPS && compare3DFrontier(pt, bestPoint) < 0)
    ) {
      bestPoint = pt;
      bestDist = dist;
    }
  }

  if (bestPoint !== null) {
    const roles = roleMap.get(bestPoint.id) ?? [];
    if (!roles.includes("balanced")) roles.push("balanced");
    roleMap.set(bestPoint.id, roles);
  }
  return roleMap;
}

export function computeParetoFrontier3D<T>(
  inputs: readonly Pareto3DInputPoint<T>[],
): Pareto3DResult<T> {
  const valid = inputs.filter(
    (p) => Number.isFinite(p.quality) && Number.isFinite(p.speed) && p.speed > 0,
  );
  if (valid.length === 0) {
    return { points: [], frontier: [] };
  }

  const frontierInputs: Pareto3DInputPoint<T>[] = [];
  const frontierIds = new Set<string>();

  for (let i = 0; i < valid.length; i += 1) {
    const cand = valid[i];
    if (!cand) continue;
    let dominated = false;
    for (let j = 0; j < valid.length; j += 1) {
      if (i === j) continue;
      const other = valid[j];
      if (other && dominates3D(other, cand)) {
        dominated = true;
        break;
      }
    }
    if (!dominated) {
      frontierIds.add(cand.id);
      frontierInputs.push(cand);
    }
  }

  frontierInputs.sort(compare3DFrontier);
  const roleMap = assign3DRoles(frontierInputs);

  const points: Pareto3DPoint<T>[] = valid.map((pt) => ({
    ...pt,
    isFrontier: frontierIds.has(pt.id),
    roles: roleMap.get(pt.id) ?? [],
  }));

  const frontier: Pareto3DPoint<T>[] = frontierInputs.map((pt) => ({
    ...pt,
    isFrontier: true,
    roles: roleMap.get(pt.id) ?? [],
  }));

  return { points, frontier };
}
