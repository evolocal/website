"use client";

import { useEffect } from "react";

export function AboutMotionController() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".ab-page");
    if (!root) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const targets = [...root.querySelectorAll<HTMLElement>("[data-reveal]")];

    if (reduced) {
      for (const el of targets) el.dataset.revealed = "true";
      return;
    }

    root.dataset.motion = "ready";

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || !(entry.target instanceof HTMLElement)) continue;
          entry.target.dataset.revealed = "true";
          io.unobserve(entry.target);
        }
      },
      { threshold: 0.01, rootMargin: "0px 0px 40px 0px" },
    );

    for (const el of targets) {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.92) {
        el.dataset.revealed = "true";
      } else {
        io.observe(el);
      }
    }

    const hero = root.querySelector<HTMLElement>(".ab-hero");
    const sealWrap = root.querySelector<HTMLElement>(".ab-hero__seal-wrap");
    let frame = 0;
    let targetX = 0;
    let targetY = 0;
    let curX = 0;
    let curY = 0;

    const stepSeal = () => {
      if (!sealWrap) return;
      curX += (targetX - curX) * 0.12;
      curY += (targetY - curY) * 0.12;
      sealWrap.style.transform = `translate3d(${curX.toFixed(2)}px, ${curY.toFixed(2)}px, 0)`;
      if (Math.abs(targetX - curX) > 0.08 || Math.abs(targetY - curY) > 0.08) {
        frame = window.requestAnimationFrame(stepSeal);
      } else {
        frame = 0;
      }
    };

    const onHeroMove = (event: PointerEvent) => {
      if (!hero || !sealWrap) return;
      const rect = hero.getBoundingClientRect();
      const nx = (event.clientX - rect.left) / rect.width - 0.5;
      const ny = (event.clientY - rect.top) / rect.height - 0.5;
      targetX = nx * 14;
      targetY = ny * 10;
      if (!frame) frame = window.requestAnimationFrame(stepSeal);
    };

    const onHeroLeave = () => {
      targetX = 0;
      targetY = 0;
      if (!frame) frame = window.requestAnimationFrame(stepSeal);
    };

    hero?.addEventListener("pointermove", onHeroMove);
    hero?.addEventListener("pointerleave", onHeroLeave);

    return () => {
      io.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      hero?.removeEventListener("pointermove", onHeroMove);
      hero?.removeEventListener("pointerleave", onHeroLeave);
      if (sealWrap) sealWrap.style.transform = "";
    };
  }, []);

  return null;
}
