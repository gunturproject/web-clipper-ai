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
  if (!p) return '<span class="badge">No AI</span>';
  const color = p === 'gemini' ? 'background:rgba(93,225,193,.14);border-color:rgba(93,225,193,.25)' : '';
  return `<span class="badge" style="${color}">${esc(p)}</span>`;
}

function renderClips() {
  if (!clipsList) return;
  const q = (($('search') as HTMLInputElement | null)?.value || '').toLowerCase().trim();
  const fp = (($('filterProvider') as HTMLSelectElement | null)?.value || '').trim();
  const filtered = clips.filter((c) => {
    const hay = `${c.title} ${c.excerpt} ${c.summary || ''} ${c.tags.join(' ')} ${c.url || ''}`.toLowerCase();
    return (!q || hay.includes(q)) && (!fp || c.provider === fp);
  });
  if (clipsMeta) clipsMeta.textContent = `${filtered.length} clip`;
  if (!filtered.length) {
    clipsList.innerHTML = `<div class="empty muted">Belum ada clip yang cocok. Simpan URL atau teks untuk mulai.</div>`;
    return;
  }
  clipsList.innerHTML = filtered.map((c, i) => `
    <article class="clip-card reveal fx-border" style="transition-delay:${Math.min(i,8)*35}ms" data-id="${esc(c.id)}">
      <div class="clip-top">
        <div style="min-width:0">
          <div class="clip-title">${esc(c.title || 'Untitled clip')}</div>
          <div class="muted small clip-meta">
            ${providerBadge(c.provider)}
            <span class="badge">${esc(c.source)}</span>
            <span>${esc(fmtDate(c.created_at))}</span>
            ${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" class="clip-link">Buka sumber</a>` : ''}
          </div>
        </div>
        <div class="clip-actions">
          <button class="btn" data-action="summarize" data-provider="openai">OpenAI</button>
          <button class="btn" data-action="summarize" data-provider="gemini">Gemini</button>
          <button class="btn btn-danger" data-action="delete">Hapus</button>
        </div>
      </div>
      ${c.summary ? `<p class="clip-summary">${esc(c.summary)}</p>` : `<p class="muted clip-summary">${esc(c.excerpt || '')}</p>`}
      ${c.key_points?.length ? `<div class="section"><div class="section-title">Poin penting</div><ul>${c.key_points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
      ${c.action_items?.length ? `<div class="section"><div class="section-title">Action items</div><ul>${c.action_items.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
      ${c.tags?.length ? `<div class="tags">${c.tags.map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}</div>` : ''}
    </article>
  `).join('');
}

function renderRules() {
  if (!rulesList) return;
  if (!rules.length) {
    rulesList.innerHTML = `<div class="muted small">Belum ada rule. Tambahkan URL untuk auto clip.</div>`;
    return;
  }
  rulesList.innerHTML = rules.map((r, i) => `
    <div class="rule-card reveal fx-border" style="transition-delay:${Math.min(i,8)*35}ms" data-rule-id="${esc(r.id)}">
      <div style="display:flex;justify-content:space-between;gap:.5rem;align-items:start;">
        <div style="min-width:0">
          <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.name)}</div>
          <div class="muted small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.url)}</div>
        </div>
        <span class="badge" style="${r.enabled ? '' : 'opacity:.55'}">${r.enabled ? 'aktif' : 'off'}</span>
      </div>
      <div class="muted small" style="margin-top:.35rem;display:flex;gap:.4rem;flex-wrap:wrap;">
        <span class="badge">${esc(r.provider)}</span>
        <span class="badge">${r.interval_minutes}m</span>
        ${r.keywords.slice(0,3).map((k) => `<span class="badge">${esc(k)}</span>`).join('')}
      </div>
      <div class="muted small" style="margin-top:.35rem;">Last: ${esc(fmtDate(r.last_run_at))} ${r.last_status ? `• ${esc(r.last_status)}` : ''}</div>
      <div style="display:flex;gap:.4rem;margin-top:.55rem;">
        <button class="btn" data-rule-action="toggle">${r.enabled ? 'Pause' : 'Aktifkan'}</button>
        <button class="btn btn-danger" data-rule-action="delete">Hapus</button>
      </div>
    </div>
  `).join('');
}

async function loadHealth() {
  try {
    const h = await api.health();
    if (healthBadge) {
      const p = [h.providers.openai ? 'OpenAI' : null, h.providers.gemini ? 'Gemini' : null].filter(Boolean).join(' + ') || 'No AI key';
      healthBadge.textContent = `API ${h.status} • ${p}`;
    }
  } catch { if (healthBadge) healthBadge.textContent = 'API offline'; }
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
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    setMsg('Memproses clip...');
    try {
      await api.createClip(payload);
      ($('clipForm') as HTMLFormElement).reset();
      (($('autoSummarize') as HTMLInputElement | null)!).checked = true;
      setMsg('Clip tersimpan.', true);
      await loadClips();
    } catch (err) { setMsg(err instanceof Error ? err.message : 'Gagal menyimpan clip'); }
    finally { if (btn) { btn.disabled = false; btn.textContent = 'Simpan Clip'; } }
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
    .clip-card,.rule-card,.empty{border:1px solid var(--border);background:rgba(255,255,255,.03);border-radius:14px;padding:1rem;transition:box-shadow .2s var(--ease),border-color .2s var(--ease),background .2s var(--ease)}
    
    .clip-top{display:flex;gap:1rem;justify-content:space-between;align-items:flex-start}
    .clip-title{font-size:1.02rem;font-weight:700;line-height:1.35;overflow-wrap:anywhere}
    .clip-meta{display:flex;gap:.45rem;flex-wrap:wrap;margin-top:.45rem;align-items:center}
    .clip-link{color:var(--primary);text-decoration:none}
    .clip-actions{display:flex;gap:.45rem;flex-wrap:wrap;justify-content:flex-end}
    .clip-actions .btn{padding:.45rem .65rem;font-size:.82rem;min-height:38px}
    .clip-summary{margin:.8rem 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
    .section{margin-top:.75rem}.section-title{font-size:.78rem;color:var(--muted);margin-bottom:.25rem;text-transform:uppercase;letter-spacing:.04em}
    .section ul{margin:.2rem 0 0;padding-left:1.1rem}.section li{margin:.2rem 0;overflow-wrap:anywhere}
    .tags{display:flex;gap:.4rem;flex-wrap:wrap;margin-top:.8rem}
    .tag{font-size:.75rem;color:var(--muted);background:rgba(124,140,255,.08);padding:.2rem .5rem;border-radius:999px;border:1px solid rgba(124,140,255,.12)}
    @media (max-width:720px){.clip-top{flex-direction:column}.clip-actions{justify-content:flex-start;width:100%}.clip-actions .btn{flex:1 1 auto}}
    @media (prefers-reduced-motion:reduce){.clip-card,.rule-card,.empty{transition:none}}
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
