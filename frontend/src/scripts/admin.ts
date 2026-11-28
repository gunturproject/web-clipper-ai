import { initEngine, observe } from './engine';
import { initEffects } from './effects';
import { initClientHardening } from './security';

const API_BASE = (import.meta.env.PUBLIC_API_URL || '').replace(/\/$/, '');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const msg = $('adminMsg');
const list = $('secretsList');
const tokenKey = 'clipper_admin_token';

function setMsg(text: string, ok=false) { if (!msg) return; msg.textContent = text; msg.style.color = ok ? 'var(--primary-2)' : 'var(--muted)'; }
function getToken() { return localStorage.getItem(tokenKey) || ''; }
function setToken(t: string) { if (t) localStorage.setItem(tokenKey, t); else localStorage.removeItem(tokenKey); }
async function req(path: string, init: RequestInit = {}) {
  const h = new Headers(init.headers || {});
  h.set('Accept', 'application/json');
  if (init.body && !h.has('Content-Type')) h.set('Content-Type', 'application/json');
  const t = getToken();
  if (t) h.set('Authorization', `Bearer ${t}`);
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers: h });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
  return data;
}

function esc(s: string) { return s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] || c)); }

async function loadSecrets() {
  if (!list) return;
  list.innerHTML = '<div class="muted small">Memuat...</div>';
  try {
    const data = await req('/api/admin/secrets');
    const items = data.items || [];
    if (!items.length) { list.innerHTML = '<div class="empty-state">Belum ada secret tersimpan.</div>'; return; }
    list.innerHTML = items.map((it: any) => `
      <div class="rule-card reveal fx-border">
        <div style="display:flex;justify-content:space-between;gap:.75rem;align-items:start;">
          <div style="min-width:0">
            <div style="font-weight:600">${esc(it.name)} <span class="badge">${esc(it.provider)}</span></div>
            <div class="muted small">Owner: ${esc(it.owner_hint)} • last4: ${esc(it.last4)} • fp: ${esc(it.fingerprint)}</div>
            <div class="muted small">Created: ${esc(it.created_at)}</div>
          </div>
          <button class="btn btn-danger" data-del="${esc(it.id)}">Hapus</button>
        </div>
      </div>`).join('');
  } catch (e: any) { setMsg(e.message || 'Gagal memuat secrets'); list.innerHTML = '<div class="empty-state">Gagal memuat data.</div>'; }
}

function bind() {
  $('adminLoginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setMsg('Login...');
    try {
      const username = (($('adminUser') as HTMLInputElement).value || '').trim();
      const password = (($('adminPass') as HTMLInputElement).value || '').trim();
      const data = await req('/api/admin/login', { method:'POST', body: JSON.stringify({ username, password }) });
      setToken(data.token);
      setMsg('Login berhasil.', true);
      await loadSecrets();
    } catch (e: any) { setMsg(e.message || 'Login gagal'); }
  });
  $('adminLogoutBtn')?.addEventListener('click', async () => {
    try { await req('/api/admin/logout', { method:'POST' }); } catch {}
    setToken(''); setMsg('Logout.', true); if (list) list.innerHTML = '';
  });
  $('refreshSecretsBtn')?.addEventListener('click', loadSecrets);
  list?.addEventListener('click', async (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-del]') as HTMLButtonElement | null;
    if (!btn) return;
    btn.disabled = true;
    try { await req(`/api/admin/secrets/${encodeURIComponent(btn.dataset.del!)}`, { method:'DELETE' }); await loadSecrets(); }
    catch (err: any) { setMsg(err.message || 'Gagal hapus'); }
    finally { btn.disabled = false; }
  });
}

function injectStyles() {
  const style = document.createElement('style');
  style.textContent = `
    .secret-card{border:1px solid var(--border);background:rgba(255,255,255,.025);border-radius:16px;padding:1.1rem;transition:border-color .2s var(--ease),background .2s var(--ease)}
    .secret-card:hover{border-color:var(--border-strong);background:rgba(255,255,255,.04)}
    [data-theme="light"] .secret-card{background:rgba(255,255,255,.65)}
    .secret-top{display:flex;justify-content:space-between;gap:.75rem;align-items:flex-start}
    .secret-name{font-weight:650;font-size:.92rem;display:flex;align-items:center;gap:.5rem;flex-wrap:wrap}
    .secret-meta{font-size:.75rem;color:var(--muted);margin-top:.35rem;line-height:1.6;overflow-wrap:anywhere}
    .empty-state{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:2.5rem 1rem;text-align:center;border:1px dashed var(--border);border-radius:16px;color:var(--muted);font-size:.875rem}
  `;
  document.head.appendChild(style);
}

injectStyles();
initEngine();
initEffects();
initClientHardening();
bind();
if (getToken()) loadSecrets();
