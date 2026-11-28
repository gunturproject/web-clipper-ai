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

export function initClientHardening() {
  if (import.meta.env.DEV) return;

  integritySignal();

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
