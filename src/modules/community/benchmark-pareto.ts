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
    if (Math.abs(xDiff) > 1e-9) return xDiff;
    const yDiff = yDir === "higher" ? b.y - a.y : a.y - b.y;
    if (Math.abs(yDiff) > 1e-9) return yDiff;
    return a.id.localeCompare(b.id);
  });

  const frontierIds = new Set<string>();
  let bestY = yDir === "higher" ? -Infinity : Infinity;

  for (const pt of ordered) {
    const dominates =
      yDir === "higher" ? pt.y > bestY + 1e-9 : pt.y < bestY - 1e-9;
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
