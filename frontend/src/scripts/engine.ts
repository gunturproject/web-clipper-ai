/**
 * ClipperAI Adaptive Engine v3 - smoothness first, effects preserved but cheap.
 * - Detects device capability once + monitors FPS
 * - Burst mode on interaction to temporarily reduce expensive paint
 * - Reveal-on-view with IntersectionObserver
 * - No MutationObserver on body; app calls engine.observe() after render
 */
export type QualityMode = 'high' | 'medium' | 'low';

const root = document.documentElement;
let mode: QualityMode = 'high';
let target: QualityMode = 'high';
let burstTimer: number | null = null;
let fpsRaf = 0;
let frames = 0;
let lastTs = 0;
let lowStreak = 0;
let io: IntersectionObserver | null = null;

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function baseline(): QualityMode {
  const mem = (navigator as any).deviceMemory as number | undefined;
  const cores = navigator.hardwareConcurrency || 4;
  const save = (navigator as any).connection?.saveData;
  const small = window.innerWidth < 768;
  if (reduced()) return 'low';
  if (save) return 'low';
  if ((mem && mem <= 4) || cores <= 4 || small) return 'medium';
  return 'high';
}

function apply(next: QualityMode) {
  mode = next;
  root.dataset.perf = next;
  root.style.setProperty('--motion-scale', next === 'high' ? '1' : next === 'medium' ? '.8' : '.6');
}

function setTarget(next: QualityMode) {
  target = next;
  if (root.dataset.burst !== '1') apply(next);
}

export function getPerfMode(): QualityMode { return mode; }

export function burst(temp: QualityMode = 'medium', ms = 140) {
  root.dataset.burst = '1';
  const rank: Record<QualityMode, number> = { high: 0, medium: 1, low: 2 };
  if (rank[temp] > rank[mode]) apply(temp);
  if (burstTimer) window.clearTimeout(burstTimer);
  burstTimer = window.setTimeout(() => { root.dataset.burst = '0'; apply(target); }, ms);
}

export function observe() {
  if (reduced() || !('IntersectionObserver' in window)) {
    document.querySelectorAll('.reveal:not(.is-visible)').forEach((el) => el.classList.add('is-visible', 'done'));
    return;
  }
  if (!io) {
    io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-visible');
        (e.target as HTMLElement).addEventListener('transitionend', () => e.target.classList.add('done'), { once: true });
        io!.unobserve(e.target);
      }
    }, { rootMargin: '120px 0px', threshold: 0.01 });
  }
  document.querySelectorAll('.reveal:not(.is-visible)').forEach((el) => io!.observe(el));
}

function fpsLoop(ts: number) {
  frames++;
  if (!lastTs) lastTs = ts;
  const dt = ts - lastTs;
  if (dt >= 1200) {
    const fps = (frames * 1000) / dt;
    frames = 0; lastTs = ts;
    const base = baseline();
    if (fps < 40) lowStreak++; else lowStreak = Math.max(0, lowStreak - 1);
    if (lowStreak >= 2 && target === 'high') setTarget('medium');
    if (lowStreak >= 4 && target !== 'low') setTarget('low');
    if (fps > 55 && lowStreak === 0) setTarget(base);
  }
  fpsRaf = requestAnimationFrame(fpsLoop);
}

export function initEngine() {
  if (root.dataset.engine) return;
  root.dataset.engine = 'clipper-v3';
  root.dataset.burst = '0';
  target = baseline();
  apply(target);
  observe();

  const passive: AddEventListenerOptions = { passive: true };
  let scrollTick = 0;
  window.addEventListener('scroll', () => {
    const now = performance.now();
    if (now - scrollTick < 60) return;
    scrollTick = now;
    burst(target === 'high' ? 'medium' : 'low', 120);
  }, passive);
  window.addEventListener('pointerdown', () => burst('medium', 100), passive);
  window.addEventListener('resize', () => { burst('medium', 180); setTarget(baseline()); }, passive);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { apply('low'); if (fpsRaf) { cancelAnimationFrame(fpsRaf); fpsRaf = 0; } }
    else { apply(target); if (!fpsRaf && !reduced()) fpsRaf = requestAnimationFrame(fpsLoop); }
  });

  if (!reduced()) fpsRaf = requestAnimationFrame(fpsLoop);
}
