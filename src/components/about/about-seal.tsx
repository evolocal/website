"use client";

import { useId } from "react";

export function AboutSeal({ className }: { className?: string }) {
  const ringId = useId();

  return (
    <svg
      viewBox="0 0 180 180"
      width={180}
      height={180}
      role="img"
      aria-label="EvoLocal Lab 编纂志印记"
      className={className}
    >
      <circle
        cx="90"
        cy="90"
        r="88.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        pathLength={100}
        className="ab-seal__outer"
      />
      <circle
        cx="90"
        cy="90"
        r="56"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.85"
        strokeDasharray="2 3"
        className="ab-seal__inner"
      />
      <g className="ab-seal__ticks">
        <line x1="90" y1="38" x2="90" y2="50" stroke="currentColor" strokeWidth="0.9" pathLength={100} />
        <line x1="90" y1="130" x2="90" y2="142" stroke="currentColor" strokeWidth="0.9" pathLength={100} />
        <line x1="38" y1="90" x2="50" y2="90" stroke="currentColor" strokeWidth="0.9" pathLength={100} />
        <line x1="130" y1="90" x2="142" y2="90" stroke="currentColor" strokeWidth="0.9" pathLength={100} />
      </g>

      <g className="ab-seal__ring">
        <path id={ringId} d="M90,19a71,71 0 1,1 -0.01,0" fill="none" />
        <text fill="currentColor" fontFamily="var(--font-mono)" fontSize="9.2" letterSpacing="3.4">
          <textPath href={`#${ringId}`}>EVOLOCAL LAB · RUN LOCALLY · SOURCES CHECKED · </textPath>
        </text>
      </g>

      <text
        x="90"
        y="86"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="var(--font-sans)"
        fontSize="20"
        fontWeight="600"
        letterSpacing="2"
      >
        编纂志
      </text>
      <text
        x="90"
        y="107"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="var(--font-mono)"
        fontSize="10.5"
        letterSpacing="1.6"
      >
        EST. 2026
      </text>
    </svg>
  );
}
