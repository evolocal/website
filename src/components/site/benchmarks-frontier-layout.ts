import type { ParetoPoint } from "@/modules/community/benchmark-pareto";
import { modelLabel } from "@/modules/community/benchmark-rows";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";
import {
  resolveBaseModelLogo,
  resolveModelPublishingIdentity,
  resolveOrgLogo,
  type ModelBaseOrigin,
  type ModelOrgLogoAsset,
} from "@/modules/community/model-org-logos";

export interface ResolvedNodeBrand {
  org: string;
  orgAsset: ModelOrgLogoAsset | null;
  baseOrigin: ModelBaseOrigin;
  baseAsset: ModelOrgLogoAsset | null;
  showDistinctOrgPip: boolean;
}

export interface FrontierNodeBase {
  id: string;
  label: string;
  x: number;
  y: number;
  leftPct: number;
  topPct: number;
  row: UnifiedBenchmarkRow;
  brand: ResolvedNodeBrand;
}

export interface FrontierMarkerItem extends FrontierNodeBase {
  isFrontier: boolean;
  isCallout: boolean;
  calloutPlacement: "above" | "below";
}

export interface FrontierDotItem extends FrontierNodeBase {
  isFrontier: boolean;
}

export function resolveNodeBrand(row: UnifiedBenchmarkRow): ResolvedNodeBrand {
  const title = modelLabel(row);
  const identity = resolveModelPublishingIdentity({
    title,
    modelPublisher: row.meta?.model_publisher,
    artifactPublisher: row.meta?.artifact_publisher,
    baseModel: row.meta?.base_model,
    sources: row.meta?.sources ?? [],
  });
  const baseOrigin: ModelBaseOrigin = identity.derived ?? {
    modelName: title,
    publisher: row.meta?.model_publisher ?? "",
  };
  const orgAsset = resolveOrgLogo(identity.org);
  const baseAsset = resolveBaseModelLogo(baseOrigin);
  const showDistinctOrgPip = Boolean(
    baseAsset && orgAsset && baseAsset.src !== orgAsset.src,
  );
  return {
    org: identity.org,
    orgAsset,
    baseOrigin,
    baseAsset,
    showDistinctOrgPip,
  };
}

export function selectFrontierNodes(
  points: readonly ParetoPoint<UnifiedBenchmarkRow>[],
  frontier: readonly ParetoPoint<UnifiedBenchmarkRow>[],
  toLeftPct: (x: number) => number,
  toTopPct: (y: number) => number,
): { featured: FrontierMarkerItem[]; dots: FrontierDotItem[] } {
  const featured: FrontierMarkerItem[] = [];
  const callouts: FrontierMarkerItem[] = [];
  const seenFamilies = new Set<string>();
  const chosenIds = new Set<string>();
  const familyKeyFor = (brand: ResolvedNodeBrand) =>
    brand.baseAsset?.src ?? brand.baseOrigin.modelName;

  let calloutCount = 0;
  for (const pt of frontier) {
    const leftPct = toLeftPct(pt.x);
    const topPct = toTopPct(pt.y);
    const calloutCollides = callouts.some(
      (item) => Math.abs(item.leftPct - leftPct) < 22 && Math.abs(item.topPct - topPct) < 14,
    );
    const isCallout = !calloutCollides;
    const brand = resolveNodeBrand(pt.payload);
    seenFamilies.add(familyKeyFor(brand));
    chosenIds.add(pt.id);
    const marker: FrontierMarkerItem = {
      id: pt.id,
      label: pt.label,
      x: pt.x,
      y: pt.y,
      leftPct,
      topPct,
      row: pt.payload,
      brand,
      isFrontier: true,
      isCallout,
      calloutPlacement: calloutCount % 2 === 0 ? "below" : "above",
    };
    featured.push(marker);
    if (isCallout) {
      callouts.push(marker);
      calloutCount += 1;
    }
  }

  const nonFrontierCap = 12;
  const minDxPct = 5.0;
  const minDyPct = 11.5;
  let nonFrontierCount = 0;
  const others = [...points]
    .filter((pt) => !pt.isFrontier)
    .sort((a, b) => b.y - a.y || b.x - a.x);

  const addNonFrontierIfClear = (
    pt: ParetoPoint<UnifiedBenchmarkRow>,
    requireNewFamily: boolean,
  ): void => {
    if (chosenIds.has(pt.id) || nonFrontierCount >= nonFrontierCap) return;
    const leftPct = toLeftPct(pt.x);
    const topPct = toTopPct(pt.y);
    const collides = featured.some((item) => {
      const dx = (item.leftPct - leftPct) / minDxPct;
      const dy = (item.topPct - topPct) / minDyPct;
      return dx * dx + dy * dy < 1;
    });
    if (collides) return;
    const brand = resolveNodeBrand(pt.payload);
    const fam = familyKeyFor(brand);
    if (requireNewFamily && seenFamilies.has(fam)) return;
    seenFamilies.add(fam);
    chosenIds.add(pt.id);
    nonFrontierCount += 1;
    featured.push({
      id: pt.id,
      label: pt.label,
      x: pt.x,
      y: pt.y,
      leftPct,
      topPct,
      row: pt.payload,
      brand,
      isFrontier: false,
      isCallout: false,
      calloutPlacement: "below",
    });
  };

  for (const pt of others) {
    if (nonFrontierCount >= nonFrontierCap) break;
    addNonFrontierIfClear(pt, true);
  }
  for (const pt of others) {
    if (nonFrontierCount >= nonFrontierCap) break;
    addNonFrontierIfClear(pt, false);
  }

  const dots: FrontierDotItem[] = points
    .filter((pt) => !chosenIds.has(pt.id))
    .map((pt) => ({
      id: pt.id,
      label: pt.label,
      x: pt.x,
      y: pt.y,
      leftPct: toLeftPct(pt.x),
      topPct: toTopPct(pt.y),
      row: pt.payload,
      brand: resolveNodeBrand(pt.payload),
      isFrontier: pt.isFrontier,
    }));

  return { featured, dots };
}
