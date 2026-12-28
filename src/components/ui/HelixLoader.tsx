import { useRef } from 'react';
import { gsap, useGSAP } from '@/lib/motion';

const PAIRS = 7;

/** The two strands of the logo, turning while the Assistant works. Still when the person prefers less motion. */
export default function HelixLoader({ size = 28 }: { size?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const a = gsap.utils.toArray<SVGCircleElement>('[data-a]', ref.current);
        const b = gsap.utils.toArray<SVGCircleElement>('[data-b]', ref.current);
        const rungs = gsap.utils.toArray<SVGLineElement>('[data-r]', ref.current);
        const state = { t: 0 };
        gsap.to(state, {
          t: Math.PI * 2, duration: 2.4, ease: 'none', repeat: -1,
          onUpdate: () => {
            for (let i = 0; i < PAIRS; i++) {
              const angle = state.t + i * 0.75;
              const y = Math.sin(angle) * 7;
              const depth = Math.cos(angle);
              gsap.set(a[i], { attr: { cy: 12 + y, r: 1.7 + depth * 0.5 }, opacity: 0.65 + depth * 0.35 });
              gsap.set(b[i], { attr: { cy: 12 - y, r: 1.7 - depth * 0.5 }, opacity: 0.65 - depth * 0.35 });
              gsap.set(rungs[i], { attr: { y1: 12 + y, y2: 12 - y } });
            }
          },
        });
      });
      return () => mm.revert();
    },
    { scope: ref },
  );
  const x = (i: number) => 4 + i * 5.4;
  const y = (i: number) => Math.sin(i * 0.75) * 7;
  return (
    <svg ref={ref} width={(size * 40) / 24} height={size} viewBox="0 0 40 24" aria-hidden className="shrink-0">
      {Array.from({ length: PAIRS }, (_x, i) => (
        <g key={i}>
          <line data-r x1={x(i)} x2={x(i)} y1={12 + y(i)} y2={12 - y(i)} className="stroke-outline-variant" strokeWidth={1} />
          <circle data-a cx={x(i)} cy={12 + y(i)} r={1.7} className="fill-primary" />
          <circle data-b cx={x(i)} cy={12 - y(i)} r={1.7} className="fill-accent" />
        </g>
      ))}
    </svg>
  );
}
