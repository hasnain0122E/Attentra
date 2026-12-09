'use client';

import { ReactNode, useEffect } from 'react';
import Lenis from 'lenis';

/** Inertial scrolling helps with a mouse wheel; on touch and narrow screens native scrolling is smoother. */
function SmoothScroll({ children }: { children: ReactNode }) {
  useEffect(() => {
    const fine = window.matchMedia('(min-width: 1024px) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    if (!fine.matches) return;

    const lenis = new Lenis({
      duration: 0.8,
      easing: (t) => 1 - Math.pow(1 - t, 4),
      smoothWheel: true,
      wheelMultiplier: 1,
      touchMultiplier: 1,
    });

    let animationFrameId: number;

    const raf = (time: number) => {
      lenis.raf(time);
      animationFrameId = requestAnimationFrame(raf);
    };

    animationFrameId = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(animationFrameId);
      lenis.destroy();
    };
  }, []);

  return <>{children}</>;
}

export default SmoothScroll;
export { SmoothScroll };
