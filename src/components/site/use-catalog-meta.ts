"use client";

import { useEffect, useState } from "react";

import {
  fetchOfficialCatalogIfChanged,
  type CatalogArtifactMeta,
} from "@/modules/community/official-catalog";

export function useCatalogArtifactMeta(
  initialMeta: Readonly<Record<string, CatalogArtifactMeta>> = {},
  officialCatalogSha256: string | null = null,
): Readonly<Record<string, CatalogArtifactMeta>> {
  const [refreshedMeta, setRefreshedMeta] = useState<Record<string, CatalogArtifactMeta> | null>(
    null,
  );
  const hasInitialMeta = Object.keys(initialMeta).length > 0;

  useEffect(() => {
    let alive = true;
    void fetchOfficialCatalogIfChanged({
      knownSha256: officialCatalogSha256,
      hasInitialData: hasInitialMeta,
    }).then((fresh) => {
      if (alive && fresh) setRefreshedMeta(fresh.artifactMeta);
    });
    return () => {
      alive = false;
    };
  }, [officialCatalogSha256, hasInitialMeta]);

  return refreshedMeta ?? initialMeta;
}
