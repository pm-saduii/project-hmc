import React from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'motion/react';
import { isCalm } from './reveal';

/** Shared motion presets (Framer Motion). Kept short so the app feels quick, not slow. */
export const EASE = [0.2, 0.8, 0.2, 1] as const;
export const SPRING = { type: 'spring', stiffness: 420, damping: 34, mass: 0.8 } as const;

/** Height + fade open/close for expandable sections (sub-topics, FAQ answers, system groups). */
export function Collapse({ open, children, className }: { open: boolean; children: React.ReactNode; className?: string }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div key="collapse" className={className} style={{ overflow: 'hidden' }}
          initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.22, ease: EASE }}>
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Children appear one after another (short stagger). */
export function StaggerList({ children, className, as = 'div' }: { children: React.ReactNode; className?: string; as?: 'div' | 'ol' | 'ul' }) {
  const Tag = motion[as];
  return (
    <Tag className={className} initial="hidden" animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.03, delayChildren: 0.02 } } }}>
      {children}
    </Tag>
  );
}
export const staggerItem = {
  variants: { hidden: { opacity: 0, y: 6 }, show: { opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE } } },
} as const;

/** A number that counts up to its value (and eases to new values). */
export function CountUp({ value, decimals = 0, className }: { value: number; decimals?: number; className?: string }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const from = React.useRef(0);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = isCalm();
    const controls = animate(from.current, value, {
      duration: reduce ? 0 : 0.8, ease: EASE,
      onUpdate: (v) => { el.textContent = v.toFixed(decimals); },
    });
    from.current = value;
    return () => controls.stop();
  }, [value, decimals]);
  return <span ref={ref} className={className}>{(0).toFixed(decimals)}</span>;
}

/**
 * The highlight behind the selected tab. When it moves, the leading edge shoots ahead and the
 * trailing edge catches up, so the pill stretches like liquid. Put it inside a `relative` track
 * whose buttons carry data-pill-key.
 */
export function LiquidPill({ track, active, className, style }: { track: React.RefObject<HTMLElement | null>; active: string; className?: string; style?: React.CSSProperties }) {
  const left = useMotionValue(0), right = useMotionValue(0);
  const width = useTransform([left, right], ([l, r]: number[]) => r - l);
  const placed = React.useRef(false);
  const target = () => {
    const el = track.current?.querySelector<HTMLElement>(`[data-pill-key="${CSS.escape(active)}"]`);
    return el ? { l: el.offsetLeft, r: el.offsetLeft + el.offsetWidth } : null;
  };
  React.useLayoutEffect(() => {
    const t = target();
    if (!t) return;
    if (!placed.current || isCalm()) { left.set(t.l); right.set(t.r); placed.current = true; return; }
    const toRight = t.l > left.get();
    const lead = { duration: 0.36, ease: [0.33, 1, 0.68, 1] as const };   // quick out
    const trail = { duration: 0.55, ease: [0.65, 0, 0.35, 1] as const };  // slower in-out
    const a = animate(left, t.l, toRight ? trail : lead);
    const b = animate(right, t.r, toRight ? lead : trail);
    return () => { a.stop(); b.stop(); };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    const el = track.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { const t = target(); if (t) { left.set(t.l); right.set(t.r); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  return <motion.span aria-hidden className={className} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, ...style, x: left, width }} />;
}
