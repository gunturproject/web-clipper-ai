/**
 * ClipperAI Performance Engine
 * Goal: keep UI smooth on mobile/desktop during scroll, input, resize, and heavy DOM updates.
 * Strategy: adaptive quality mode, rAF scheduling, event coalescing, reveal-on-view, and CSS containment hooks.
 */

export type QualityMode = 'high' | 'medium' | 'low';
type Task = () => void;

const root = document.documentElement;
let mode: QualityMode = 'high';
let settleTimer: number | null = null;
let raf = 0;
const queue = new Set<Task>();

function detectInitialMode(): QualityMode {
  const mem = (navigator as any).deviceMemory as number | undefined;
  const cores = navigator.hardwareConcurrency || 4;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return 'low';
  if ((mem && mem <= 4) || cores <= 4) return 'medium';
  return 'high';
}

function applyMode(next: QualityMode) {
  mode = next;
  root.dataset.perf = next;
  root.style.setProperty('--motion-scale', next === 'high' ? '1' : next === 'medium' ? '.7' : '0');
}

export function getPerfMode() { return mode; }

export function schedule(task: Task) {
  queue.add(task);
  if (raf) return;
  raf = requestAnimationFrame(flush);
}

function flush() {
  raf = 0;
  const tasks = Array.from(queue);
  queue.clear();
  for (const t of tasks) {
    try { t(); } catch {}
  }
}

function burst(next: QualityMode = 'low', settleMs = 160) {
  if (mode !== 'low') applyMode(next);
  if (settleTimer) window.clearTimeout(settleTimer);
  settleTimer = window.setTimeout(() => applyMode(detectInitialMode()), settleMs);
}

function setupBurstListeners() {
  const passive: AddEventListenerOptions = { passive: true };
  const onScroll = () => burst(mode === 'high' ? 'medium' : 'low', 140);
  const onHeavy = () => burst('low', 180);
  window.addEventListener('scroll', onScroll, passive);
  window.addEventListener('wheel', onHeavy, passive);
  window.addEventListener('touchmove', onHeavy, passive);
  window.addEventListener('resize', onHeavy, passive);
  window.addEventListener('pointerdown', () => burst('medium', 120), passive);
  document.addEventListener('visibilitychange', () => {
    applyMode(document.hidden ? 'low' : detectInitialMode());
  });
}

function setupReveal() {
  const markVisible = (el: Element) => el.classList.add('is-visible');
  const candidates = () => Array.from(document.querySelectorAll<HTMLElement>('.reveal:not(.is-visible)'));
  const run = () => {
    const nodes = candidates();
    if (!nodes.length) return;
    if (!('IntersectionObserver' in window) || root.dataset.perf === 'low') {
      nodes.forEach(markVisible);
      return;
    }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { markVisible(e.target); io.unobserve(e.target); }
    }, { rootMargin: '160px 0px', threshold: 0.01 });
    nodes.forEach((n) => io.observe(n));
  };
  run();
  const mo = new MutationObserver(() => schedule(run));
  mo.observe(document.body, { childList: true, subtree: true });
}

function setupInputCoalescing() {
  // Mark typing bursts so CSS can disable expensive effects.
  let t: number | null = null;
  document.addEventListener('input', () => {
    root.dataset.input = 'active';
    if (t) window.clearTimeout(t);
    t = window.setTimeout(() => { root.dataset.input = 'idle'; }, 150);
  }, { passive: true });
}

export function initEngine() {
  root.dataset.engine = 'clipper-v1';
  root.dataset.input = 'idle';
  applyMode(detectInitialMode());
  setupBurstListeners();
  setupReveal();
  setupInputCoalescing();
}
