"use client";

import Image from "next/image";
import type { PointerEvent } from "react";

export interface HardwareEffectPlateProps {
  src: string;
  ditherLightSrc: string;
  ditherDarkSrc: string;
  width: number;
  height: number;
  alt: string;
  objectPosition: string;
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
  ditherLightSrc,
  ditherDarkSrc,
  width,
  height,
  alt,
  objectPosition,
}: HardwareEffectPlateProps) {
  return (
    <div className="v-hw-media">
      <figure
        className="v-hw-figure"
        onPointerEnter={(event) => updateInspection(event, true)}
        onPointerMove={(event) => updateInspection(event, true)}
        onPointerLeave={(event) => updateInspection(event, false)}
      >
        <Image
          src={ditherLightSrc}
          width={width}
          height={height}
          alt={alt}
          className="v-hw-img v-hw-img--light"
          style={{ objectPosition }}
          loading="eager"
          decoding="async"
          unoptimized
        />
        <Image
          src={ditherDarkSrc}
          width={width}
          height={height}
          alt={alt}
          className="v-hw-img v-hw-img--dark"
          style={{ objectPosition }}
          loading="eager"
          decoding="async"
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
          loading="eager"
          decoding="async"
          unoptimized
        />
      </figure>
    </div>
  );
}
