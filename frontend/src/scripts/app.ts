import { api } from '../lib/api';
import type { AIProvider, AutoRule, Clip } from '../lib/types';
import { initEngine } from './engine';
import { initEffects } from './effects';
import { initClientHardening } from './security';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const clipsList = $('clipsList');
const rulesList = $('rulesList');
const formMsg = $('formMsg');
const healthBadge = $('healthBadge');
const clipsMeta = $('clipsMeta');
const statClips = $('statClips');
const statRules = $('statRules');
const statAI = $('statAI');

let clips: Clip[] = [];
let rules: AutoRule[] = [];

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}
function fmtDate(iso?: string | null) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}
function setMsg(text: string, ok = false) {
  if (!formMsg) return;
  formMsg.textContent = text;
  formMsg.style.color = ok ? 'var(--primary-2)' : 'var(--muted)';
}
function providerBadge(p?: string | null) {
  if (!p) return '<span class="badge badge-neutral">No AI</span>';
  const cls = p === 'gemini' ? 'badge-gemini' : 'badge-openai';
  return `<span class="badge ${cls}">${esc(p)}</span>`;
}

function renderClips() {
  if (!clipsList) return;
  const q = (($('search') as HTMLInputElement | null)?.value || '').toLowerCase().trim();
  const fp = (($('filterProvider') as HTMLSelectElement | null)?.value || '').trim();
  const filtered = clips.filter((c) => {
    const hay = `${c.title} ${c.excerpt} ${c.summary || ''} ${c.tags.join(' ')} ${c.url || ''}`.toLowerCase();
    return (!q || hay.includes(q)) && (!fp || c.provider === fp);
  });
  if (clipsMeta) clipsMeta.textContent = `${filtered.length} clip${filtered.length !== 1 ? 's' : ''}`;
  if (statClips) statClips.textContent = String(clips.length);
  if (!filtered.length) {
    clipsList.innerHTML = `
      <div class="empty-state reveal">
        <div class="empty-icon"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M12 18v-6M9 15l3 3 3-3"/></svg></div>
        <div class="empty-title">No clips found</div>
        <p class="muted small">Simpan URL atau teks untuk mulai membuat klip AI Anda.</p>
      </div>`;
    return;
  }
  clipsList.innerHTML = filtered.map((c, i) => `
    <article class="clip-card reveal fx-border" style="transition-delay:${Math.min(i,8)*40}ms" data-id="${esc(c.id)}">
      <div class="clip-top">
        <div style="min-width:0;flex:1">
          <div class="clip-title">${esc(c.title || 'Untitled clip')}</div>
          <div class="clip-meta">
            ${providerBadge(c.provider)}
            <span class="badge badge-neutral">${esc(c.source)}</span>
            <span class="meta-date">${esc(fmtDate(c.created_at))}</span>
            ${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" class="clip-link">Source ↗</a>` : ''}
          </div>
        </div>
        <div class="clip-actions">
          <button class="btn btn-ghost btn-xs" data-action="summarize" data-provider="openai" title="Summarize with OpenAI">OpenAI</button>
          <button class="btn btn-ghost btn-xs" data-action="summarize" data-provider="gemini" title="Summarize with Gemini">Gemini</button>
          <button class="btn btn-ghost btn-xs btn-danger" data-action="delete" title="Delete clip">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          </button>
        </div>
      </div>
      ${c.summary ? `<p class="clip-summary">${esc(c.summary)}</p>` : `<p class="clip-summary muted">${esc(c.excerpt || '')}</p>`}
      ${c.key_points?.length ? `<div class="section"><div class="section-title">Key Points</div><ul>${c.key_points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
      ${c.action_items?.length ? `<div class="section"><div class="section-title">Action Items</div><ul>${c.action_items.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
      ${c.tags?.length ? `<div class="tags">${c.tags.map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}</div>` : ''}
    </article>
  `).join('');
}

function renderRules() {
  if (!rulesList) return;
  if (statRules) statRules.textContent = String(rules.filter(r => r.enabled).length);
  if (!rules.length) {
    rulesList.innerHTML = `<div class="empty-state small-empty reveal"><p class="muted small" style="margin:0;text-align:center;padding:.5rem 0">Belum ada rule. Tambahkan URL untuk auto clip.</p></div>`;
    return;
  }
  rulesList.innerHTML = rules.map((r, i) => `
    <div class="rule-card reveal fx-border" style="transition-delay:${Math.min(i,8)*40}ms" data-rule-id="${esc(r.id)}">
      <div class="rule-top">
        <div style="min-width:0;flex:1">
          <div class="rule-name">${esc(r.name)}</div>
          <div class="rule-url muted small">${esc(r.url)}</div>
        </div>
        <span class="status-dot-sm ${r.enabled ? 'on' : 'off'}" title="${r.enabled ? 'Active' : 'Paused'}"></span>
      </div>
      <div class="rule-meta">
        <span class="badge badge-neutral">${esc(r.provider)}</span>
        <span class="badge badge-neutral">${r.interval_minutes}m</span>
        ${r.keywords.slice(0,2).map((k) => `<span class="badge badge-neutral">${esc(k)}</span>`).join('')}
      </div>
      <div class="rule-foot">
        <span class="muted small" style="font-size:.72rem">${r.last_status ? esc(r.last_status) : 'Never run'}</span>
        <div style="display:flex;gap:.35rem;">
          <button class="btn btn-ghost btn-xs" data-rule-action="toggle">${r.enabled ? 'Pause' : 'Resume'}</button>
          <button class="btn btn-ghost btn-xs btn-danger" data-rule-action="delete">Del</button>
        </div>
      </div>
    </div>
  `).join('');
}

async function loadHealth() {
  try {
    const h = await api.health();
    if (healthBadge) {
      const providers = [h.providers.openai ? 'OpenAI' : null, h.providers.gemini ? 'Gemini' : null].filter(Boolean);
      healthBadge.className = 'status-pill ok';
      healthBadge.innerHTML = `<span class="status-dot"></span><span class="status-text">${providers.join(' + ') || 'Online'}</span>`;
      if (statAI) statAI.textContent = String(providers.length || 0);
    }
  } catch {
    if (healthBadge) {
      healthBadge.className = 'status-pill err';
      healthBadge.innerHTML = `<span class="status-dot"></span><span class="status-text">Offline</span>`;
    }
    if (statAI) statAI.textContent = '0';
  }
}
async function loadClips() { clips = (await api.listClips()).items; renderClips(); }
async function loadRules() { rules = (await api.listRules()).items; renderRules(); }

function bindEvents() {
  $('themeBtn')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('clipper_theme', next);
  });
  const settingsDialog = $('settingsDialog') as HTMLDialogElement | null;
  $('settingsBtn')?.addEventListener('click', () => {
    (($('appKeyInput') as HTMLInputElement | null)!).value = localStorage.getItem('clipper_api_key') || '';
    settingsDialog?.showModal();
  });
  const settingsMsg = $('settingsMsg');
  const setSettingsMsg = (t: string, ok=false) => { if (settingsMsg) { settingsMsg.textContent = t; settingsMsg.style.color = ok ? 'var(--primary-2)' : 'var(--muted)'; } };
  $('saveKeyBtn')?.addEventListener('click', (e) => {
    e.preventDefault();
    const v = (($('appKeyInput') as HTMLInputElement | null)?.value || '').trim();
    if (v) localStorage.setItem('clipper_api_key', v); else localStorage.removeItem('clipper_api_key');
    setSettingsMsg('API key aplikasi disimpan lokal.', true);
  });
  $('saveSecretBtn')?.addEventListener('click', async (e) => {
    e.preventDefault();
    const btn = e.currentTarget as HTMLButtonElement;
    const provider = (($('secretProvider') as HTMLSelectElement | null)?.value || 'openai').trim();
    const name = (($('secretName') as HTMLInputElement | null)?.value || '').trim();
    const secret = (($('secretValue') as HTMLInputElement | null)?.value || '').trim();
    if (!secret) { setSettingsMsg('Isi API key dulu.'); return; }
    btn.disabled = true; setSettingsMsg('Mengenkripsi dan menyimpan...');
    try {
      await api.createSecret({ provider, name, secret, owner_hint: 'web-user' });
      (($('secretValue') as HTMLInputElement | null)!).value = '';
      setSettingsMsg('API key tersimpan terenkripsi di database.', true);
    } catch (err) { setSettingsMsg(err instanceof Error ? err.message : 'Gagal menyimpan secret'); }
    finally { btn.disabled = false; }
  });
  $('clipForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('saveBtn') as HTMLButtonElement | null;
    const payload = {
      url: (($('url') as HTMLInputElement | null)?.value || '').trim(),
      title: (($('title') as HTMLInputElement | null)?.value || '').trim(),
      content: (($('content') as HTMLTextAreaElement | null)?.value || '').trim(),
      provider: (($('provider') as HTMLSelectElement | null)?.value || '') as AIProvider | '',
      auto_summarize: (($('autoSummarize') as HTMLInputElement | null)?.checked ?? true),
    };
    if (!payload.url && !payload.content) { setMsg('Isi URL atau konten terlebih dahulu.'); return; }
    if (btn) { btn.disabled = true; btn.innerHTML = 'Saving...'; }
    setMsg('Memproses clip...');
    try {
      await api.createClip(payload);
      ($('clipForm') as HTMLFormElement).reset();
      (($('autoSummarize') as HTMLInputElement | null)!).checked = true;
      setMsg('Clip tersimpan.', true);
      await loadClips();
    } catch (err) { setMsg(err instanceof Error ? err.message : 'Gagal menyimpan clip'); }
    finally { if (btn) { btn.disabled = false; btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Save Clip'; } }
  });
  $('search')?.addEventListener('input', renderClips);
  $('filterProvider')?.addEventListener('change', renderClips);
  clipsList?.addEventListener('click', async (e) => {
    const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    const card = (e.target as HTMLElement).closest('.clip-card') as HTMLElement | null;
    if (!btn || !card) return;
    btn.disabled = true;
    try {
      if (btn.dataset.action === 'delete') {
        await api.deleteClip(card.dataset.id!);
        clips = clips.filter((c) => c.id !== card.dataset.id); renderClips();
      } else if (btn.dataset.action === 'summarize') {
        const res = await api.summarizeClip(card.dataset.id!, (btn.dataset.provider || 'openai') as AIProvider);
        clips = clips.map((c) => (c.id === card.dataset.id ? res.item : c)); renderClips();
      }
    } catch (err) { setMsg(err instanceof Error ? err.message : 'Aksi gagal'); }
    finally { btn.disabled = false; }
  });
  $('ruleForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    try {
      await api.createRule({
        name: (($('ruleName') as HTMLInputElement).value || '').trim(),
        url: (($('ruleUrl') as HTMLInputElement).value || '').trim(),
        keywords: (($('ruleKeywords') as HTMLInputElement).value || '').split(',').map((s) => s.trim()).filter(Boolean),
        provider: (($('ruleProvider') as HTMLSelectElement).value as AIProvider),
        enabled: true,
        interval_minutes: Math.max(5, Number(($('ruleInterval') as HTMLInputElement).value || 60)),
      });
      form.reset(); (($('ruleInterval') as HTMLInputElement)).value = '60';
      await loadRules();
    } catch (err) { setMsg(err instanceof Error ? err.message : 'Gagal membuat rule'); }
  });
  rulesList?.addEventListener('click', async (e) => {
    const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    const card = (e.target as HTMLElement).closest('.rule-card') as HTMLElement | null;
    if (!btn || !card) return;
    const rule = rules.find((r) => r.id === card.dataset.ruleId);
    if (!rule) return;
    btn.disabled = true;
    try {
      if (btn.dataset.ruleAction === 'delete') await api.deleteRule(rule.id);
      else if (btn.dataset.ruleAction === 'toggle') await api.patchRule(rule.id, { enabled: !rule.enabled });
      await loadRules();
    } catch (err) { setMsg(err instanceof Error ? err.message : 'Gagal update rule'); }
    finally { btn.disabled = false; }
  });
}

function injectStyles() {
  const style = document.createElement('style');
  style.textContent = `
    .clip-card,.rule-card{border:1px solid var(--border);background:rgba(255,255,255,.025);border-radius:16px;padding:1.15rem;transition:border-color .2s var(--ease),box-shadow .2s var(--ease),background .2s var(--ease)}
    .clip-card:hover,.rule-card:hover{border-color:var(--border-strong);background:rgba(255,255,255,.04)}
    [data-theme="light"] .clip-card,[data-theme="light"] .rule-card{background:rgba(255,255,255,.6)}
    [data-theme="light"] .clip-card:hover,[data-theme="light"] .rule-card:hover{background:#fff}
    .clip-top{display:flex;gap:1rem;justify-content:space-between;align-items:flex-start}
    .clip-title{font-size:1rem;font-weight:650;line-height:1.4;letter-spacing:-.01em;overflow-wrap:anywhere}
    .clip-meta{display:flex;gap:.4rem;flex-wrap:wrap;margin-top:.5rem;align-items:center}
    .meta-date{font-size:.72rem;color:var(--muted)}
    .clip-link{font-size:.72rem;color:var(--primary);text-decoration:none;font-weight:550}
    .clip-link:hover{text-decoration:underline}
    .clip-actions{display:flex;gap:.35rem;flex-wrap:wrap;justify-content:flex-end;flex-shrink:0}
    .btn-xs{padding:.35rem .6rem;min-height:30px;font-size:.72rem;border-radius:8px}
    .clip-summary{margin:.85rem 0 0;font-size:.9rem;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--text-soft)}
    .section{margin-top:.85rem}.section-title{font-size:.7rem;color:var(--muted);margin-bottom:.35rem;text-transform:uppercase;letter-spacing:.06em;font-weight:600}
    .section ul{margin:0;padding-left:1.1rem}.section li{margin:.25rem 0;font-size:.875rem;color:var(--text-soft);overflow-wrap:anywhere}
    .tags{display:flex;gap:.35rem;flex-wrap:wrap;margin-top:.85rem}
    .tag{font-size:.7rem;color:var(--muted);background:rgba(139,124,255,.06);padding:.2rem .55rem;border-radius:999px;border:1px solid rgba(139,124,255,.1)}
    .badge-openai{background:rgba(139,124,255,.14);border-color:rgba(139,124,255,.2);color:#c4beff}
    .badge-gemini{background:rgba(94,226,194,.1);border-color:rgba(94,226,194,.2);color:#8eecd4}
    .badge-neutral{background:rgba(255,255,255,.05);border-color:var(--border);color:var(--muted)}
    [data-theme="light"] .badge-openai{color:#5b4fd6}
    [data-theme="light"] .badge-gemini{color:#088a68}
    .empty-state{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:3rem 1rem;text-align:center;border:1px dashed var(--border);border-radius:16px;background:rgba(255,255,255,.01)}
    .empty-icon{width:56px;height:56px;border-radius:16px;display:grid;place-items:center;background:var(--primary-soft);color:var(--primary);margin-bottom:1rem}
    .empty-title{font-weight:600;font-size:.95rem;margin-bottom:.25rem}
    .rule-top{display:flex;justify-content:space-between;gap:.75rem;align-items:flex-start}
    .rule-name{font-weight:600;font-size:.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .rule-url{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:.1rem;font-size:.75rem}
    .status-dot-sm{width:8px;height:8px;border-radius:50%;flex-shrink:0;margin-top:.35rem}
    .status-dot-sm.on{background:var(--primary-2);box-shadow:0 0 0 3px rgba(94,226,194,.15)}
    .status-dot-sm.off{background:var(--muted-2);box-shadow:0 0 0 3px rgba(145,152,179,.1)}
    .rule-meta{display:flex;gap:.35rem;flex-wrap:wrap;margin-top:.6rem}
    .rule-foot{display:flex;align-items:center;justify-content:space-between;gap:.5rem;margin-top:.7rem;padding-top:.7rem;border-top:1px solid var(--border)}
    @media (max-width:720px){.clip-top{flex-direction:column;gap:.75rem}.clip-actions{justify-content:flex-start;width:100%}}
  `;
  document.head.appendChild(style);
}

async function boot() {
  injectStyles();
  initEngine();
  initEffects();
  initClientHardening();
  bindEvents();
  await loadHealth();
  await Promise.all([loadClips(), loadRules()]).catch((e) => setMsg(e instanceof Error ? e.message : 'Gagal memuat data'));
}
boot();
