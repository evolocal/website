"use client";

import Image from "next/image";
import { useEffect, useState, type CSSProperties, type PointerEvent } from "react";

import {
  createInitialFilterMap,
  EffectLayer,
  EffectPanel,
  RECOMMENDED_SETTINGS,
  type EffectSettings,
  type FilterMode,
} from "@/components/effect";

export type PartialFilterSettings = Partial<Omit<EffectSettings, "filter">>;

interface HardwareEffectPlatePreviewProps {
  eager?: boolean;
  defaultFilter?: FilterMode;
}

interface HardwareEffectPlateThemeProps {
  initialSettings?: PartialFilterSettings;
  lightSettings?: PartialFilterSettings;
  darkSettings?: PartialFilterSettings;
}

export interface HardwareEffectPlateProps
  extends HardwareEffectPlatePreviewProps,
    HardwareEffectPlateThemeProps {
  src: string;
  width: number;
  height: number;
  alt: string;
  objectPosition: string;
  label: string;
}

function buildFilterMap(
  defaultFilter: FilterMode,
  patch?: PartialFilterSettings,
): Record<FilterMode, EffectSettings> {
  const base = createInitialFilterMap();
  if (patch) {
    base[defaultFilter] = { ...base[defaultFilter], ...patch, filter: defaultFilter };
  }
  return base;
}

function updateInspection(event: PointerEvent<HTMLElement>, active: boolean) {
  if (event.pointerType !== "mouse") return;
  const rect = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--inspect-x", `${event.clientX - rect.left}px`);
  event.currentTarget.style.setProperty("--inspect-y", `${event.clientY - rect.top}px`);
  event.currentTarget.style.setProperty("--inspect-opacity", active ? "1" : "0");
}

export function HardwareEffectPlate({
  src,
  width,
  height,
  alt,
  objectPosition,
  label,
  eager = false,
  defaultFilter = "dither",
  initialSettings,
  lightSettings,
  darkSettings,
}: HardwareEffectPlateProps) {
  const [isDark, setIsDark] = useState(false);
  const [userEdited, setUserEdited] = useState(false);
  const [activeFilter, setActiveFilter] = useState<FilterMode>(defaultFilter);
  const [byFilter, setByFilter] = useState<Record<FilterMode, EffectSettings>>(() =>
    buildFilterMap(defaultFilter, lightSettings ?? initialSettings),
  );

  useEffect(() => {
    const syncTheme = () => {
      setIsDark(document.documentElement.classList.contains("dark"));
    };
    syncTheme();
    const mo = new MutationObserver(syncTheme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  const themePatch = isDark
    ? (darkSettings ?? initialSettings)
    : (lightSettings ?? initialSettings);
  const activeMap = userEdited ? byFilter : buildFilterMap(defaultFilter, themePatch);
  const settings = activeMap[activeFilter];

  const handleChange = (patch: Partial<EffectSettings>) => {
    setUserEdited(true);
    setByFilter((prev) => {
      const base = userEdited ? prev : buildFilterMap(defaultFilter, themePatch);
      return {
        ...base,
        [activeFilter]: { ...base[activeFilter], ...patch, filter: activeFilter },
      };
    });
  };

  const handleFilterChange = (next: FilterMode) => {
    setUserEdited(true);
    setByFilter((prev) => (userEdited ? prev : buildFilterMap(defaultFilter, themePatch)));
    setActiveFilter(next);
  };

  const handleReset = () => {
    setUserEdited(true);
    setByFilter((prev) => {
      const base = userEdited ? prev : buildFilterMap(defaultFilter, themePatch);
      return {
        ...base,
        [activeFilter]: { ...RECOMMENDED_SETTINGS[activeFilter] },
      };
    });
  };

  return (
    <div className="v-hw-media">
      <figure
        className="v-hw-figure"
        style={{ "--hw-mask": `url("${src}")` } as CSSProperties}
        onPointerEnter={(event) => updateInspection(event, true)}
        onPointerMove={(event) => updateInspection(event, true)}
        onPointerLeave={(event) => updateInspection(event, false)}
      >
        <EffectLayer
          settings={settings}
          objectPosition={objectPosition}
          animate={false}
          className="v-hw-effect"
          overlay={
            settings.filter === "dither" ? (
              <>
                <Image
                  src={src}
                  width={width}
                  height={height}
                  alt=""
                  aria-hidden="true"
                  className="v-hw-img v-hw-foreground v-hw-foreground--dither"
                  style={{ objectPosition }}
                  loading={eager ? "eager" : "lazy"}
                  unoptimized
                />
                <Image
                  src={src}
                  width={width}
                  height={height}
                  alt=""
                  aria-hidden="true"
                  className="v-hw-img v-hw-foreground v-hw-inspect"
                  style={{ objectPosition }}
                  loading={eager ? "eager" : "lazy"}
                  unoptimized
                />
              </>
            ) : undefined
          }
        >
          <Image
            src={src}
            width={width}
            height={height}
            alt={alt}
            className="v-hw-img"
            style={{ objectPosition }}
            loading={eager ? "eager" : "lazy"}
            unoptimized
          />
        </EffectLayer>
      </figure>

      {process.env.NODE_ENV === "development" && (
        <EffectPanel
          settings={settings}
          onChange={handleChange}
          onFilterChange={handleFilterChange}
          onReset={handleReset}
          originalPreviewSrc={src}
          originalObjectPosition={objectPosition}
          ariaLabel={`${label} Effect Controls`}
        />
      )}
    </div>
  );
}
