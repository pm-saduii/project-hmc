import { animate } from 'motion/react';

/**
 * KMS Theme (same as project-kms). Page entrance (see AppShell). Cards already on screen drift up into place once, row by row, when the
 * page opens; cards further down drift in as they scroll into view. What makes it feel smooth rather than
 * stiff is a long ease-out tail: most of the move happens early, then it settles slowly. No tilt, no
 * counting, nothing replays. Phones get a plain fade. Off when the OS asks for reduced motion.
 */
export const isCalm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const EXPO_OUT = [0.16, 1, 0.3, 1] as const;
const belowFold = (el: Element) => el.getBoundingClientRect().top > window.innerHeight * 0.92;

/** Delay per element by its place on screen: each new row starts a little later, each card in a row a bit more. */
function delays(els: HTMLElement[], rowStep = 0.1, colStep = 0.08, max = 0.45) {
  const items = els.map((el) => ({ el, r: el.getBoundingClientRect() }))
    .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
  const out = new Map<HTMLElement, number>();
  let row = -1, top = -Infinity, col = 0;
  for (const it of items) {
    if (it.r.top - top > 40) { row++; top = it.r.top; col = 0; } else col++;
    out.set(it.el, Math.min(max, row * rowStep + col * colStep));
  }
  return out;
}

const SINE_OUT = [0.39, 0.575, 0.565, 1] as const;
const phone = () => window.matchMedia('(max-width: 760px)').matches;

function rise(el: HTMLElement, delay: number, onScroll: boolean) {
  el.style.opacity = '0';   // hidden before the first paint, so nothing pops in and then animates
  if (phone() && !onScroll) {
    animate(el, { opacity: [0, 1] }, { duration: 0.8, delay, ease: SINE_OUT });
  } else {
    el.style.transformOrigin = '50% 0%';
    animate(el, { opacity: [0, 1] }, { duration: 0.9, delay, ease: SINE_OUT });
    animate(el, { y: [onScroll ? 22 : 18, 0], scale: [0.985, 1] }, { duration: 1.3, delay, ease: EXPO_OUT })
      .then(() => { el.style.transform = ''; el.style.transformOrigin = ''; });   // no leftover transform (it would trap fixed children)
  }
  // rows inside the card follow softly, one after another
  [...el.querySelectorAll<HTMLElement>('tbody tr')].slice(0, 20).forEach((tr, i) => {
    animate(tr, { opacity: [0, 1] }, { duration: 0.65, delay: delay + 0.3 + i * 0.045, ease: SINE_OUT });
  });
}

function play(els: HTMLElement[], onScroll = false) {
  const d = delays(els);
  els.forEach((el) => rise(el, d.get(el) ?? 0, onScroll));
}

/** The page itself opens softly: a plain fade of the whole content area. */
export function fadePage(root: HTMLElement) {
  root.style.opacity = '0';
  animate(root, { opacity: [0, 1] }, { duration: 0.7, ease: SINE_OUT });
}

/** One per page visit: `add` new top-level cards; `stop` when leaving the page. */
export function createRevealer() {
  const waiting = new Set<HTMLElement>();
  const io = new IntersectionObserver((entries) => {
    const shown = entries.filter((e) => e.isIntersecting).map((e) => e.target as HTMLElement);
    shown.forEach((el) => { io.unobserve(el); waiting.delete(el); });
    if (shown.length) play(shown, true);
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.01 });
  return {
    add(cards: HTMLElement[]) {
      const now = cards.filter((el) => !belowFold(el));
      const later = cards.filter(belowFold);
      later.forEach((el) => { el.style.opacity = '0'; waiting.add(el); io.observe(el); });
      if (now.length) play(now);
    },
    /** Leaving the page: a card still waiting to scroll into view (and still on screen) is simply shown. */
    stop() { io.disconnect(); waiting.forEach((el) => { el.style.opacity = ''; }); waiting.clear(); },
  };
}

/**
 * Press feedback: a soft ripple spreads from where the pointer pressed, inside buttons ([data-ripple])
 * and clickable cards (.lift). One listener for the whole app; the ripple removes itself.
 */
export function installRipple() {
  const onDown = (e: PointerEvent) => {
    if (isCalm() || e.button !== 0) return;
    const host = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-ripple], .lift');
    if (!host || (host as HTMLButtonElement).disabled || host.getAttribute('aria-disabled') === 'true') return;
    if ((e.target as HTMLElement).closest('input, textarea, select, .ProseMirror')) return;
    const r = host.getBoundingClientRect();
    const size = Math.max(r.width, r.height) * 2.2;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const wrap = document.createElement('span');
    wrap.className = 'ripple-wrap';
    const dot = document.createElement('span');
    dot.className = 'ripple-dot';
    Object.assign(dot.style, { width: `${size}px`, height: `${size}px`, left: `${e.clientX - r.left - size / 2}px`, top: `${e.clientY - r.top - size / 2}px` });
    wrap.append(dot);
    host.append(wrap);
    const a = dot.animate(
      [{ transform: 'scale(0)', opacity: 0.22 }, { transform: 'scale(1)', opacity: 0 }],
      { duration: 650, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
    a.onfinish = () => wrap.remove();
  };
  document.addEventListener('pointerdown', onDown, { passive: true });
  return () => document.removeEventListener('pointerdown', onDown);
}
