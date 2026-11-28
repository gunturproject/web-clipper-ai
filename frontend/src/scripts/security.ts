/**
 * Client-side deterrents: anti-devtools / anti-debug / anti-tamper.
 * Note: Browser-side protections are bypassable by determined users.
 * Real security is enforced by the Rust backend (auth, validation, SSRF, rate limits).
 */

function hardenConsole() {
  const noop = () => undefined;
  // Make casual inspection noisier; do not break app in production builds.
  for (const k of ['log', 'debug', 'info', 'warn', 'error', 'table', 'trace'] as const) {
    try { (console as any)[k] = noop; } catch {}
  }
}

function detectDevtools() {
  const threshold = 160;
  const opened = window.outerWidth - window.innerWidth > threshold || window.outerHeight - window.innerHeight > threshold;
  if (opened) {
    document.body.innerHTML = '<div style="display:grid;place-items:center;height:100vh;font-family:system-ui;background:#0b1020;color:#e8ecff"><div><h1>Akses dibatasi</h1><p>DevTools terdeteksi.</p></div></div>';
  }
}

function antiDebug() {
  // Debugger trap - slows casual tampering.
  const start = performance.now();
  // eslint-disable-next-line no-debugger
  debugger;
  if (performance.now() - start > 100) {
    location.replace('about:blank');
  }
}

function integrityCheck() {
  // Basic tamper signal: unexpected globals/hooks commonly injected.
  const bad = ['__REACT_DEVTOOLS_GLOBAL_HOOK__', '__VUE_DEVTOOLS_GLOBAL_HOOK__'];
  if (bad.some((k) => k in window)) {
    // Not fatal; just signal. Backend remains authority.
    document.documentElement.dataset.tamperSignal = '1';
  }
  if (window.top !== window.self) {
    // Anti clickjacking fallback
    window.top!.location.href = window.self.location.href;
  }
}

export function initClientHardening() {
  if (import.meta.env.DEV) return;
  hardenConsole();
  integrityCheck();
  detectDevtools();
  setInterval(detectDevtools, 1500);
  setInterval(antiDebug, 3000);
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'f12' || (e.ctrlKey && e.shiftKey && ['i', 'j', 'c'].includes(k)) || (e.ctrlKey && k === 'u')) {
      e.preventDefault();
    }
  });
}
