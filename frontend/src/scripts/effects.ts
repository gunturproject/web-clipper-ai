/**
 * Visual effects layer - cool UI effects, engine-aware.
 * All effects respect data-perf/data-burst/reduced-motion to stay smooth.
 */
import { schedule } from './engine';

const root = document.documentElement;
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const canHover = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const perfLow = () => root.dataset.perf === 'low';
const bursting = () => root.dataset.burst === '1';

function setupScrollProgress() {
  const bar = document.createElement('div');
  bar.className = 'scroll-progress';
  bar.innerHTML = '<span></span>';
  document.body.appendChild(bar);
  const span = bar.firstElementChild as HTMLElement;
  let ticking = false;
  const update = () => {
    ticking = false;
    const h = document.documentElement.scrollHeight - window.innerHeight;
    const p = h > 0 ? (window.scrollY / h) * 100 : 0;
    span.style.transform = `scaleX(${p / 100})`;
  };
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  }, { passive: true });
  update();
}

function setupSpotlight() {
  if (!canHover() || reduced()) return;
  const glow = document.createElement('div');
  glow.className = 'cursor-glow';
  document.body.appendChild(glow);
  let x = window.innerWidth / 2, y = window.innerHeight / 2;
  let tx = x, ty = y;
  let raf = 0;
  const render = () => {
    raf = 0;
    x += (tx - x) * 0.14;
    y += (ty - y) * 0.14;
    glow.style.transform = `translate3d(${x - 250}px, ${y - 250}px, 0)`;
    if (Math.abs(tx - x) > 0.5 || Math.abs(ty - y) > 0.5) raf = requestAnimationFrame(render);
  };
  window.addEventListener('pointermove', (e) => {
    if (perfLow() || bursting()) { glow.style.opacity = '0'; return; }
    glow.style.opacity = '1';
    tx = e.clientX; ty = e.clientY;
    if (!raf) raf = requestAnimationFrame(render);
  }, { passive: true });
  window.addEventListener('pointerleave', () => { glow.style.opacity = '0'; });
}

function setupMagneticButtons() {
  if (!canHover() || reduced()) return;
  const selector = '.btn-primary, .logo';
  const onMove = (e: PointerEvent) => {
    const t = (e.target as HTMLElement).closest(selector) as HTMLElement | null;
    document.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      if (el !== t) { el.style.transform = ''; el.style.removeProperty('--magx'); el.style.removeProperty('--magy'); return; }
    });
    if (!t || perfLow()) return;
    const r = t.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    t.style.setProperty('--magx', `${dx * 0.12}px`); t.style.setProperty('--magy', `${dy * 0.12}px`); t.style.transform = `translate3d(var(--magx,0px),var(--magy,0px),0)`;
  };
  const reset = () => document.querySelectorAll<HTMLElement>(selector).forEach((el) => { el.style.transform = ''; el.style.removeProperty('--magx'); el.style.removeProperty('--magy'); });
  document.addEventListener('pointermove', (e) => { if (bursting()) return; schedule(() => onMove(e as PointerEvent)); }, { passive: true });
  document.addEventListener('pointerleave', reset, { passive: true });
  document.addEventListener('pointerover', (e) => {
    if (!(e.target as HTMLElement).closest(selector)) reset();
  }, { passive: true });
}

function setupTilt() {
  if (!canHover() || reduced()) return;
  const targets = () => Array.from(document.querySelectorAll<HTMLElement>('.panel, .clip-card, .rule-card'));
  let active: HTMLElement | null = null;
  let raf = 0;
  let px = 0, py = 0;
  const apply = () => {
    raf = 0;
    if (!active || perfLow() || bursting() || !active.isConnected) { if (active) { active.style.transform=''; active.classList.remove('tilt-active'); } return; }
    const r = active.getBoundingClientRect();
    const rx = ((py - r.top) / r.height - 0.5) * -6;
    const ry = ((px - r.left) / r.width - 0.5) * 6;
    active.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-2px)`;
  };
  document.addEventListener('pointermove', (e) => {
    const el = (e.target as HTMLElement).closest('.panel, .clip-card, .rule-card') as HTMLElement | null;
    if (active && active !== el) { active.style.transform = ''; active.style.removeProperty('--mx'); active.style.removeProperty('--my'); active.classList.remove('tilt-active'); }
    active = el;
    if (!active || bursting() || perfLow()) { if (active) { active.style.transform=''; } return; }
    active.classList.add('tilt-active');
    const r = active.getBoundingClientRect();
    active.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
    active.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
    px = e.clientX; py = e.clientY;
    if (!raf) raf = requestAnimationFrame(apply);
  }, { passive: true });
  const clear = () => { if (active) { active.style.transform=''; active.style.removeProperty('--mx'); active.style.removeProperty('--my'); active.classList.remove('tilt-active'); active=null; } }; document.addEventListener('pointerleave', clear, { passive: true }); window.addEventListener('scroll', clear, { passive: true });
  // reset on dynamic rerender
  new MutationObserver(() => { if (active && !active.isConnected) active = null; }).observe(document.body, { childList: true, subtree: true });
}

function setupParticles() {
  if (reduced()) return;
  const c = document.createElement('canvas');
  c.className = 'fx-particles';
  document.body.appendChild(c);
  const ctx = c.getContext('2d');
  if (!ctx) return;
  let w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2), raf = 0;
  const N = () => (window.innerWidth < 720 ? 18 : 34);
  let pts: {x:number;y:number;r:number;vx:number;vy:number;a:number}[] = [];
  const resize = () => {
    w = window.innerWidth; h = window.innerHeight; dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.floor(w * dpr); c.height = Math.floor(h * dpr);
    c.style.width = w + 'px'; c.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const seed = () => {
    pts = Array.from({ length: N() }, () => ({
      x: Math.random() * w, y: Math.random() * h, r: Math.random() * 1.8 + 0.4,
      vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25, a: Math.random() * 0.5 + 0.15
    }));
  };
  const draw = () => {
    raf = 0;
    ctx.clearRect(0, 0, w, h);
    if (document.hidden) return;
    const low = perfLow() || bursting();
    const step = low ? 0.35 : 1;
    for (const p of pts) {
      p.x += p.vx * step; p.y += p.vy * step;
      if (p.x < -10) p.x = w + 10; if (p.x > w + 10) p.x = -10;
      if (p.y < -10) p.y = h + 10; if (p.y > h + 10) p.y = -10;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(124,140,255,${p.a * (low ? 0.6 : 1)})`; ctx.fill();
    }
    if (!low) {
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const a = pts[i], b = pts[j]; const dx = a.x - b.x, dy = a.y - b.y; const d = dx*dx+dy*dy;
          if (d < 12000) { ctx.strokeStyle = `rgba(93,225,193,${(1 - d/12000) * 0.12})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.stroke(); }
        }
      }
    }
    raf = requestAnimationFrame(draw);
  };
  resize(); seed(); draw();
  let rt: number | null = null; let lastW=window.innerWidth; window.addEventListener('resize', () => { if(rt) clearTimeout(rt); rt=window.setTimeout(()=>{ const nw=window.innerWidth; if(Math.abs(nw-lastW)<40 && window.innerHeight!==h){ h=window.innerHeight; c.height=Math.floor(h*dpr); c.style.height=h+'px'; ctx.setTransform(dpr,0,0,dpr,0,0); return; } lastW=nw; resize(); seed(); }, 150); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !raf) raf = requestAnimationFrame(draw); });
}

function setupRipple() {
  document.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('.btn') as HTMLButtonElement | null;
    if (!btn || btn.disabled) return;
    const r = btn.getBoundingClientRect();
    const rip = document.createElement('span');
    rip.className = 'btn-ripple';
    const size = Math.max(r.width, r.height);
    rip.style.width = rip.style.height = size + 'px';
    rip.style.left = (e.clientX - r.left - size / 2) + 'px';
    rip.style.top = (e.clientY - r.top - size / 2) + 'px';
    btn.appendChild(rip);
    rip.addEventListener('animationend', () => rip.remove(), { once: true });
  }, { passive: true });
}

export function initEffects() {
  if (root.dataset.fx === 'on') return;
  root.dataset.fx = 'on';
  setupScrollProgress();
  setupSpotlight();
  setupMagneticButtons();
  setupTilt();
  setupParticles();
  setupRipple();
}
