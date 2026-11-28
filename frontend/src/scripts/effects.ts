/**
 * Visual effects - lightweight, engine-aware. No body MutationObserver, no per-frame DOM scans.
 */
import { getPerfMode } from './engine';

const root = document.documentElement;
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const canHover = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const isLow = () => getPerfMode() === 'low' || root.dataset.burst === '1';

function scrollProgress() {
  const bar = document.createElement('div');
  bar.className = 'scroll-progress';
  bar.innerHTML = '<span></span>';
  document.body.appendChild(bar);
  const span = bar.firstElementChild as HTMLElement;
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const h = document.documentElement.scrollHeight - window.innerHeight;
      span.style.transform = `scaleX(${h > 0 ? window.scrollY / h : 0})`;
    });
  }, { passive: true });
}

function spotlight() {
  if (!canHover() || reduced()) return;
  const glow = document.createElement('div');
  glow.className = 'cursor-glow';
  document.body.appendChild(glow);
  let x = 0, y = 0, tx = 0, ty = 0, raf = 0;
  const render = () => {
    raf = 0; x += (tx - x) * 0.15; y += (ty - y) * 0.15;
    glow.style.transform = `translate3d(${x - 300}px,${y - 300}px,0)`;
    if (Math.abs(tx - x) > 0.5 || Math.abs(ty - y) > 0.5) raf = requestAnimationFrame(render);
  };
  window.addEventListener('pointermove', (e) => {
    if (isLow()) { glow.style.opacity = '0'; return; }
    glow.style.opacity = '1'; tx = e.clientX; ty = e.clientY;
    if (!raf) raf = requestAnimationFrame(render);
  }, { passive: true });
  window.addEventListener('pointerleave', () => { glow.style.opacity = '0'; }, { passive: true });
}

function tilt() {
  if (!canHover() || reduced()) return;
  let active: HTMLElement | null = null;
  let raf = 0, px = 0, py = 0;
  const clear = () => {
    if (!active) return;
    active.style.transform = ''; active.style.removeProperty('--mx'); active.style.removeProperty('--my');
    active.classList.remove('tilt-active'); active = null;
  };
  const apply = () => {
    raf = 0;
    if (!active || !active.isConnected || isLow()) { clear(); return; }
    const r = active.getBoundingClientRect();
    const rx = ((py - r.top) / r.height - 0.5) * -5;
    const ry = ((px - r.left) / r.width - 0.5) * 5;
    active.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-1px)`;
  };
  document.addEventListener('pointerover', (e) => {
    const el = (e.target as HTMLElement).closest('.panel, .clip-card, .rule-card') as HTMLElement | null;
    if (el === active) return;
    clear(); active = el;
  }, { passive: true });
  document.addEventListener('pointermove', (e) => {
    if (!active) return;
    if (isLow()) { clear(); return; }
    const r = active.getBoundingClientRect();
    active.classList.add('tilt-active');
    active.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
    active.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
    px = e.clientX; py = e.clientY;
    if (!raf) raf = requestAnimationFrame(apply);
  }, { passive: true });
  window.addEventListener('scroll', clear, { passive: true });
  document.addEventListener('pointerleave', clear, { passive: true });
}

function particles() {
  if (reduced()) return;
  if (window.matchMedia('(hover: none), (pointer: coarse)').matches) return;
  const c = document.createElement('canvas');
  c.className = 'fx-particles';
  document.body.appendChild(c);
  const ctx = c.getContext('2d');
  if (!ctx) return;
  let w = 0, h = 0, dpr = 1, raf = 0;
  const count = () => (window.innerWidth < 720 ? 12 : 22);
  let pts: {x:number;y:number;r:number;vx:number;vy:number;a:number}[] = [];
  const resize = () => {
    w = window.innerWidth; h = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    c.width = Math.floor(w * dpr); c.height = Math.floor(h * dpr);
    c.style.width = w + 'px'; c.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const seed = () => { pts = Array.from({ length: count() }, () => ({
    x: Math.random() * w, y: Math.random() * h, r: Math.random() * 1.6 + 0.4,
    vx: (Math.random() - 0.5) * 0.18, vy: (Math.random() - 0.5) * 0.18, a: Math.random() * 0.45 + 0.12
  })); };
  const draw = () => {
    raf = 0; ctx.clearRect(0, 0, w, h);
    if (document.hidden) return;
    const low = isLow();
    const step = low ? 0.4 : 1;
    for (const p of pts) {
      p.x += p.vx * step; p.y += p.vy * step;
      if (p.x < -10) p.x = w + 10; if (p.x > w + 10) p.x = -10;
      if (p.y < -10) p.y = h + 10; if (p.y > h + 10) p.y = -10;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(139,124,255,${p.a * (low ? 0.5 : 1)})`; ctx.fill();
    }
    if (!low) {
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i], b = pts[j], dx = a.x - b.x, dy = a.y - b.y, d = dx * dx + dy * dy;
        if (d < 10000) { ctx.strokeStyle = `rgba(94,226,194,${(1 - d / 10000) * 0.1})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      }
    }
    raf = requestAnimationFrame(draw);
  };
  resize(); seed(); draw();
  let rt: number | null = null; let lastW = window.innerWidth;
  window.addEventListener('resize', () => {
    if (rt) clearTimeout(rt);
    rt = window.setTimeout(() => {
      const nw = window.innerWidth;
      if (Math.abs(nw - lastW) < 60) { resize(); return; }
      lastW = nw; resize(); seed();
    }, 150);
  }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !raf) raf = requestAnimationFrame(draw); });
}

function ripple() {
  document.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('.btn') as HTMLButtonElement | null;
    if (!btn || btn.disabled) return;
    const r = btn.getBoundingClientRect();
    const s = Math.max(r.width, r.height);
    const rip = document.createElement('span');
    rip.className = 'btn-ripple';
    rip.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    btn.appendChild(rip);
    rip.addEventListener('animationend', () => rip.remove(), { once: true });
  }, { passive: true });
}

export function initEffects() {
  if (root.dataset.fx) return;
  root.dataset.fx = '1';
  scrollProgress();
  spotlight();
  tilt();
  particles();
  ripple();
}
