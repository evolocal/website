import type { DocsHeading } from "./docs-types";

const VIEWPORT_LINE_RATIO = 0.2;

export function findActiveHeadingId(headings: readonly DocsHeading[]): string | null {
  const first = headings[0];
  if (!first) return null;
  const lineY = window.innerHeight * VIEWPORT_LINE_RATIO;
  let active: string | null = null;

  for (const heading of headings) {
    const el = document.getElementById(heading.id);
    if (!el) continue;
    if (el.getBoundingClientRect().top <= lineY) {
      active = heading.id;
    } else {
      break;
    }
  }

  return active ?? first.id;
}

export function subscribeActiveHeading(
  headings: readonly DocsHeading[],
  onChange: (id: string | null) => void,
): () => void {
  if (headings.length === 0) {
    onChange(null);
    return () => {};
  }

  let rafId: number | null = null;
  let lastId: string | null = null;

  const update = () => {
    const next = findActiveHeadingId(headings);
    if (next !== lastId) {
      lastId = next;
      onChange(next);
    }
  };

  const schedule = () => {
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      update();
    });
  };

  update();
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  window.addEventListener("hashchange", schedule);

  return () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    window.removeEventListener("hashchange", schedule);
  };
}
