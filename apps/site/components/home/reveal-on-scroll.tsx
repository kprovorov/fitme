"use client";

import { useEffect } from "react";

const HERO_PARALLAX_END_PX = 900;
const HERO_PARALLAX_RATE = 0.08;

/**
 * The Juice page's script: each `[data-reveal]` element gets `is-visible` once
 * scrolled into view (the chapter heads draw their rule and stencil in), and
 * the hero phone drifts a little with the scroll. With reduced motion every
 * element is shown at once and nothing drifts.
 */
const RevealOnScroll = () => {
  useEffect(() => {
    const revealEls = document.querySelectorAll("[data-reveal]");

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    if (prefersReduced || !("IntersectionObserver" in window)) {
      for (const el of revealEls) {
        el.classList.add("is-visible");
      }

      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.18 }
    );

    for (const el of revealEls) {
      observer.observe(el);
    }

    const heroPhone = document.querySelector<HTMLElement>("#hero-phone");
    let ticking = false;

    const onScroll = () => {
      if (!heroPhone || ticking) {
        return;
      }

      ticking = true;
      window.requestAnimationFrame(() => {
        const y = window.scrollY;

        if (y < HERO_PARALLAX_END_PX) {
          heroPhone.style.transform = `translateY(${(y * HERO_PARALLAX_RATE).toFixed(1)}px)`;
        }

        ticking = false;
      });
    };

    // oxlint-disable-next-line github/prefer-observers -- the drift follows the scroll position itself, which no observer reports
    window.addEventListener("scroll", onScroll);

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return null;
};

export { RevealOnScroll };
