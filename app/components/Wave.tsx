'use client';

import { useEffect, useRef } from 'react';

export type WaveKind = 'rest' | 'user' | 'lucia' | 'think';

const SHAPE = [0.4, 0.7, 0.92, 0.66, 1, 0.74, 0.9, 0.6, 0.38];

/**
 * Onde qui vibre : suit le niveau réel du micro quand l'élève parle,
 * ondule doucement quand Lucia parle, et se repose le reste du temps.
 */
export default function Wave({
  kind,
  getLevel,
  className = '',
}: {
  kind: WaveKind;
  getLevel: () => number;
  className?: string;
}) {
  const barsRef = useRef<(HTMLSpanElement | null)[]>([]);
  const kindRef = useRef(kind);
  const levelFn = useRef(getLevel);

  useEffect(() => {
    kindRef.current = kind;
    levelFn.current = getLevel;
  }, [kind, getLevel]);

  useEffect(() => {
    let raf = 0;
    let smooth = 0;
    const reduced =
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const frame = (now: number) => {
      const t = now / 1000;
      const k = kindRef.current;
      let target = 0;
      if (k === 'user') target = levelFn.current();
      else if (k === 'lucia') target = 0.42 + 0.22 * Math.sin(t * 5.1) + 0.14 * Math.sin(t * 11.3 + 1);
      smooth += (target - smooth) * 0.28;

      barsRef.current.forEach((el, i) => {
        if (!el) return;
        let s: number;
        if (k === 'rest') {
          s = 0.16 + SHAPE[i] * 0.16;
        } else if (k === 'think') {
          const pulse = Math.max(0, Math.sin(t * 4 - i * 0.55));
          s = 0.16 + pulse * 0.5;
        } else {
          const wob = 0.65 + 0.35 * Math.sin(t * (7 + i * 0.9) + i * 1.7);
          s = 0.16 + Math.min(1, smooth * 1.25) * SHAPE[i] * wob * 0.9;
        }
        el.style.transform = `scaleY(${reduced ? 0.3 + SHAPE[i] * 0.3 : s.toFixed(3)})`;
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <span className={`wave ${className}`} aria-hidden="true">
      {SHAPE.map((_, i) => (
        <span key={i} ref={(el) => { barsRef.current[i] = el; }} className="wave-bar" />
      ))}
    </span>
  );
}
