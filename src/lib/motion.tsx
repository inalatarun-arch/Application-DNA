import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import gsap from 'gsap';
import { Flip } from 'gsap/Flip';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP, Flip);

/** Every animation here is wrapped in this query, so reduced-motion users get the final state with no movement. */
const MOTION_OK = '(prefers-reduced-motion: no-preference)';

export const EASE = { out: 'power3.out', inOut: 'power3.inOut', spring: 'back.out(1.4)' } as const;

interface RevealOptions {
  /** Re-run when these change (for example once async data has arrived). */
  deps?: unknown[];
  y?: number;
  duration?: number;
  stagger?: number;
  delay?: number;
}

/**
 * Fades and lifts every `selector` match inside `scope` into place, one after another.
 * Targets are cleared of inline styles when finished so hover and stacking behave normally.
 */
export function useReveal(scope: RefObject<HTMLElement>, selector: string, { deps = [], y = 14, duration = 0.5, stagger = 0.05, delay = 0 }: RevealOptions = {}) {
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const targets = gsap.utils.toArray<HTMLElement>(selector, scope.current);
        if (targets.length === 0) return;
        gsap.from(targets, { autoAlpha: 0, y, duration, delay, stagger: { each: stagger, amount: Math.min(stagger * targets.length, 0.5) }, ease: EASE.out, clearProps: 'transform,opacity,visibility' });
      });
      return () => mm.revert();
    },
    { scope, dependencies: deps, revertOnUpdate: true },
  );
}

export const prefersReduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Page change. Going down the sidebar brings the page in from below, going up from above, so the movement matches
 * where the person clicked.
 */
export function usePageEnter(ref: RefObject<HTMLElement>, key: string, index: number) {
  const last = useRef(index);
  useGSAP(
    () => {
      const from = last.current;
      last.current = index;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.fromTo(ref.current, { autoAlpha: 0, y: index < from ? -18 : 18 }, { autoAlpha: 1, y: 0, duration: 0.46, ease: 'expo.out', clearProps: 'transform,opacity,visibility' });
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [key], revertOnUpdate: true },
  );
}

/**
 * Keeps something mounted while it animates out. `leave` returns the closing animation; without motion it closes at once.
 */
export function usePresence(open: boolean, leave: () => gsap.core.Animation | null): boolean {
  const [mounted, setMounted] = useState(open);
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  if (open && !mounted) setMounted(true);
  useLayoutEffect(() => {
    if (open || !mounted) return;
    const done = () => setMounted(false);
    const tween = prefersReduced() ? null : leaveRef.current();
    if (!tween) {
      done();
      return;
    }
    tween.eventCallback('onComplete', done);
    return () => {
      tween.eventCallback('onComplete', null);
      tween.revert();
    };
  }, [open, mounted]);
  return open || mounted;
}

/**
 * Lists whose items come and go: the remaining items glide to their new places and new ones fade in.
 * Mark each item with data-flip-id. Pass a value that changes when the list does.
 */
export function useListMotion(ref: RefObject<HTMLElement>, key: string) {
  const drawn = useRef(key);
  const before = useRef<Flip.FlipState | null>(null);
  const find = () => (ref.current ? Array.from(ref.current.querySelectorAll<HTMLElement>('[data-flip-id]')) : []);
  // Measured while rendering, the last moment the old layout is still on screen.
  if (drawn.current !== key) {
    drawn.current = key;
    const items = find();
    before.current = items.length ? Flip.getState(items) : null;
  }
  useLayoutEffect(() => {
    const state = before.current;
    before.current = null;
    const items = find();
    if (!state || !items.length || prefersReduced()) return;
    const tl = Flip.from(state, {
      targets: items, duration: 0.42, ease: EASE.inOut, simple: true,
      onEnter: (els) => gsap.fromTo(els, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.36, ease: EASE.out, stagger: 0.04, clearProps: 'transform,opacity,visibility' }),
    });
    return () => {
      tl.progress(1).kill();
      gsap.set(items, { clearProps: 'transform,opacity,visibility' });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** Brief fade-and-rise of one element each time `key` changes (used for route changes). */
export function useEnter(ref: RefObject<HTMLElement>, key: unknown) {
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(ref.current, { autoAlpha: 0, y: 10, duration: 0.32, ease: EASE.out, clearProps: 'transform,opacity,visibility' });
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [key], revertOnUpdate: true },
  );
}

/** Counts a number up to `value` the first time it shows and tweens between values after that. */
export function CountUp({ value, className }: { value: number | undefined; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el || value === undefined) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shown.current = value;
      el.textContent = String(value);
      return;
    }
    const state = { n: shown.current };
    const tween = gsap.to(state, {
      n: value,
      duration: Math.min(1.1, 0.4 + Math.abs(value - state.n) * 0.02),
      ease: 'power2.out',
      onUpdate: () => {
        shown.current = state.n;
        el.textContent = String(Math.round(state.n));
      },
      onComplete: () => {
        shown.current = value;
        el.textContent = String(value);
      },
    });
    return () => {
      tween.kill();
    };
  }, [value]);

  return (
    <span ref={ref} className={className}>
      {value === undefined ? '-' : 0}
    </span>
  );
}

/** Slides a panel in from the right (or scales a dialog up) when it mounts. Call from a ref callback effect. */
export function useDialogIn(ref: RefObject<HTMLElement>, open: boolean, from: 'center' | 'right' = 'center') {
  useGSAP(
    () => {
      if (!open || !ref.current) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.from(ref.current, from === 'right' ? { xPercent: 100, duration: 0.38, ease: EASE.out, clearProps: 'transform' } : { autoAlpha: 0, y: 22, scale: 0.97, duration: 0.42, ease: 'expo.out', clearProps: 'transform,opacity,visibility' });
        const scrim = ref.current?.parentElement;
        if (scrim && from === 'center') gsap.from(scrim, { autoAlpha: 0, duration: 0.2, clearProps: 'opacity,visibility' });
      });
      return () => mm.revert();
    },
    { dependencies: [open], revertOnUpdate: true },
  );
}

export { gsap, useGSAP };
