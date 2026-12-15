import { describe, expect, it } from "vitest";

import { CLOUD_CAROUSEL_CYCLE_SEC, computeCarouselSplit } from "@/components/landing/vantage-cloud";
import { generateDesktopGpuScene } from "@/modules/landing/cloud-geometry";
import { drawCloud } from "@/modules/landing/cloud-renderer";

const scene = generateDesktopGpuScene();
const palette = { ink: "ink", seal: "seal", paper: "paper", muted: "muted", mono: "monospace" };

function render(width: number, height: number, yaw: number, pitch: number, split: number) {
  let clearance = Infinity;
  const anchors: number[][] = [];
  let points = 0;
  let start: number[] = [];
  const canvas = {
    beginPath() {},
    clearRect() {},
    stroke() {},
    setLineDash() {},
    lineTo() {},
    fillText() {
      anchors.push(start);
    },
    moveTo(x: number, y: number) {
      start = [x, y];
    },
    fillRect(x: number, y: number, w: number, h: number) {
      clearance = Math.min(clearance, x, y, width - x - w, height - y - h);
      points++;
    },
  };
  drawCloud(canvas as unknown as CanvasRenderingContext2D, scene, palette, {
    width, height, yaw, pitch, split, scan: -50,
  });
  return { clearance, anchors, points };
}

describe("landing hardware diagram", () => {
  it.each([[288, 259], [366, 350], [696, 504]])(
    "keeps every component within the %i × %i viewport during disassembly",
    (width, height) => {
      for (const yaw of [0.31, 0.95]) {
        for (const pitch of [0.2, 0.42]) {
          const views = [0, 0.5, 1].map((split) => render(width, height, yaw, pitch, split));
          expect(views[0].points).toBeGreaterThan(0);
          for (const view of views) {
            expect(view.clearance).toBeGreaterThan(0);
            expect(view.points).toBe(views[0].points);
          }
          expect(views[0].anchors).toHaveLength(3);
          views[0].anchors.forEach((anchor, i) => {
            expect(views[2].anchors[i]).not.toEqual(anchor);
          });
        }
      }
    },
  );

  it("loops smoothly between assembled and exploded states", () => {
    expect(computeCarouselSplit(0)).toBe(0);
    expect(computeCarouselSplit(2.9)).toBe(0);
    expect(computeCarouselSplit(3.6)).toBeCloseTo(0.5, 5);
    expect(computeCarouselSplit(4.2)).toBe(1);
    expect(computeCarouselSplit(6.5)).toBe(1);
    expect(computeCarouselSplit(7.8)).toBeCloseTo(0.5, 5);
    expect(computeCarouselSplit(CLOUD_CAROUSEL_CYCLE_SEC)).toBe(0);
  });
});
