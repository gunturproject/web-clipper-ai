/**
 * Client-side hardening (deterrents only).
 * Important: browser-side checks are bypassable and can cause false positives.
 * Real security must be enforced by the backend.
 */

function isEmbedded(): boolean {
  try {
    return window.top !== window.self;
  } catch {
    return true;
  }
}

function integritySignal() {
  // Non-blocking tamper signal for telemetry/UI decisions only.
  const badGlobals = ['__REACT_DEVTOOLS_GLOBAL_HOOK__', '__VUE_DEVTOOLS_GLOBAL_HOOK__'];
  if (badGlobals.some((k) => k in window)) {
    document.documentElement.dataset.tamperSignal = '1';
  }
}

function hardenConsole() {
  // Deterrent only: neutralize common console methods in production.
  // Avoid aggressive DevTools detection to prevent false positives.
  const noop = () => undefined;
  const methods = ['log', 'debug', 'info', 'warn', 'error', 'table', 'trace', 'dir', 'dirxml', 'group', 'groupCollapsed', 'groupEnd', 'clear', 'count', 'countReset', 'assert', 'profile', 'profileEnd', 'time', 'timeLog', 'timeEnd'] as const;
  for (const m of methods) {
    try {
      Object.defineProperty(console, m, { value: noop, writable: false, configurable: true });
    } catch {
      try { (console as any)[m] = noop; } catch {}
    }
  }
}

function disableContextShortcuts() {
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    const ctrlShift = e.ctrlKey && e.shiftKey;
    if (
      k === 'f12' ||
      (ctrlShift && ['i', 'j', 'c'].includes(k)) ||
      (e.ctrlKey && ['u', 's', 'p'].includes(k))
    ) {
      e.preventDefault();
    }
  });
}

export function initClientHardening() {
  if (import.meta.env.DEV) return;

  hardenConsole();
  integritySignal();
  disableContextShortcuts();

  // Anti-clickjacking fallback only. Do NOT block on DevTools heuristics:
  // window size differences, debugger timing, and console behavior are unreliable
  // across browsers, zoom levels, OS UI, and mobile devices.
  if (isEmbedded()) {
    try {
      window.top!.location.href = window.self.location.href;
    } catch {
      // Ignore cross-origin frame restrictions; backend CSP/XFO is the real protection.
    }
  }
}
