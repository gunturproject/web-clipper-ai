/**
 * ClipperAI Adaptive Engine v2 ("ColorOS-like" smoothness goal)
 * Principles: keep visual effects, but schedule/virtualize/degrade-expensively-at-runtime (never remove features).
 * - Adaptive quality: high/medium/low based on device + live FPS
 * - Interaction boost: during scroll/touch/input, temporarily reduce expensive paint (blur/orb/shadow), restore smoothly
 * - rAF task scheduler + event coalescing
 * - Reveal-on-view (IntersectionObserver)
 */

export type QualityMode = 'high' | 'medium' | 'low';
type Task = () => void;

const root = document.documentElement;
let mode: QualityMode = 'high';
let targetMode: QualityMode = 'high';
let settleTimer: number | null = null;
let raf = 0;
const queue = new Set<Task>();

// FPS monitor (lightweight)
let fpsRaf = 0;
let frames = 0;
let lastFpsTs = 0;
let lowFpsStreak = 0;

function prefersReduced() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function deviceBaseline(): QualityMode {
  const mem = (navigator as any).deviceMemory as number | undefined;
  const cores = navigator.hardwareConcurrency || 4;
  const saveData = (navigator as any).connection?.saveData;
  if (prefersReduced()) return 'low';
  if (saveData) return 'medium';
  if ((mem && mem <= 4) || cores <= 4) return 'medium';
  return 'high';
}

function applyMode(next: QualityMode) {
  mode = next;
  root.dataset.perf = next;
  const motion = next === 'high' ? '1' : next === 'medium' ? '.85' : '.65';
  root.style.setProperty('--motion-scale', motion);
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
  for (const t of tasks) try { t(); } catch {}
}

function setTarget(next: QualityMode) {
  targetMode = next;
  if (root.dataset.burst !== '1') applyMode(next);
}

function burst(temp: QualityMode, settleMs = 180) {
  root.dataset.burst = '1';
  // During burst, only drop if needed; keep visuals by restoring after settle.
  const order: QualityMode[] = ['high', 'medium', 'low'];
  if (order.indexOf(temp) > order.indexOf(mode)) applyMode(temp);
  if (settleTimer) window.clearTimeout(settleTimer);
  settleTimer = window.setTimeout(() => {
    root.dataset.burst = '0';
    applyMode(targetMode);
  }, settleMs);
}

function setupBurstListeners() {
  const passive: AddEventListenerOptions = { passive: true };
  let lastScroll = 0;
  window.addEventListener('scroll', () => {
    const now = performance.now();
    if (now - lastScroll < 32) return;
    lastScroll = now;
    burst(targetMode === 'high' ? 'medium' : 'low', 140);
  }, passive);
  window.addEventListener('wheel', () => burst('low', 180), passive);
  window.addEventListener('touchmove', () => burst('low', 160), passive);
  window.addEventListener('resize', () => burst('medium', 220), passive);
  window.addEventListener('pointerdown', () => burst('medium', 120), passive);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { applyMode('low'); stopFps(); }
    else { applyMode(targetMode); startFps(); }
  });
}

function setupInputCoalescing() {
  let t: number | null = null;
  document.addEventListener('input', () => {
    root.dataset.input = 'active';
    burst('medium', 160);
    if (t) window.clearTimeout(t);
    t = window.setTimeout(() => { root.dataset.input = 'idle'; }, 140);
  }, { passive: true });
}

function setupReveal() {
  const markVisible = (el: Element) => {
    el.classList.add('is-visible');
    const h = el as HTMLElement;
    h.addEventListener('transitionend', () => h.classList.add('done'), { once: true });
  };
  const candidates = () => Array.from(document.querySelectorAll<HTMLElement>('.reveal:not(.is-visible)'));
  let io: IntersectionObserver | null = null;
  const ensureIO = () => {
    if (io || !('IntersectionObserver' in window) || prefersReduced()) return io;
    io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { markVisible(e.target); io!.unobserve(e.target); }
    }, { rootMargin: '240px 0px', threshold: 0.01 });
    return io;
  };
  const run = () => {
    const nodes = candidates();
    if (!nodes.length) return;
    const obs = ensureIO();
    if (!obs) { nodes.forEach(markVisible); return; }
    nodes.forEach((n) => obs.observe(n));
  };
  run();
  const mo = new MutationObserver(() => schedule(run));
  mo.observe(document.body, { childList: true, subtree: true });
}

function fpsLoop(ts: number) {
  frames++;
  if (!lastFpsTs) lastFpsTs = ts;
  const delta = ts - lastFpsTs;
  if (delta >= 1000) {
    const fps = (frames * 1000) / delta;
    frames = 0;
    lastFpsTs = ts;
    const base = deviceBaseline();
    if (fps < 42) lowFpsStreak++; else lowFpsStreak = Math.max(0, lowFpsStreak - 1);
    if (lowFpsStreak >= 2 && targetMode === 'high') setTarget('medium');
    if (lowFpsStreak >= 5 && targetMode !== 'low') setTarget('low');
    if (fps > 52 && lowFpsStreak === 0) setTarget(base);
  }
  fpsRaf = requestAnimationFrame(fpsLoop);
}

function startFps() {
  if (fpsRaf || prefersReduced()) return;
  fpsRaf = requestAnimationFrame(fpsLoop);
}
function stopFps() {
  if (fpsRaf) cancelAnimationFrame(fpsRaf);
  fpsRaf = 0; frames = 0; lastFpsTs = 0; lowFpsStreak = 0;
}

export function initEngine() {
  root.dataset.engine = 'clipper-v2';
  root.dataset.input = 'idle';
  root.dataset.burst = '0';
  targetMode = deviceBaseline();
  applyMode(targetMode);
  setupBurstListeners();
  setupInputCoalescing();
  setupReveal();
  startFps();
}
