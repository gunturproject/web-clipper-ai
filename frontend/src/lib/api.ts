import type { AIProvider, ApiError, AutoRule, Clip } from './types';

const API_BASE = (import.meta.env.PUBLIC_API_URL || '').replace(/\/$/, '');

function getApiKey(): string | null {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem('clipper_api_key');
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const key = getApiKey();
  if (key) headers.set('X-API-Key', key);

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = (data || { error: res.statusText }) as ApiError;
    throw new Error(err.error || 'Request failed');
  }
  return data as T;
}

export const api = {
  health: () => request<{ status: string; providers: { openai: boolean; gemini: boolean } }>('/api/health'),
  listClips: (params: { q?: string; tag?: string; provider?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.tag) qs.set('tag', params.tag);
    if (params.provider) qs.set('provider', params.provider);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ items: Clip[] }>(`/api/clips${suffix}`);
  },
  createClip: (payload: {
    url?: string;
    title?: string;
    content?: string;
    provider?: AIProvider | '';
    auto_summarize?: boolean;
  }) => request<{ item: Clip }>('/api/clips', { method: 'POST', body: JSON.stringify(payload) }),
  createSecret: (payload: { provider: string; name?: string; secret: string; owner_hint?: string }) =>
    request<{ item: { id: string; provider: string; name: string; fingerprint: string; last4: string; created_at: string } }>(
      '/api/secrets', { method: 'POST', body: JSON.stringify(payload) }
    ),
  summarizeClip: (id: string, provider: AIProvider) =>
    request<{ item: Clip }>(`/api/clips/${id}/summarize`, { method: 'POST', body: JSON.stringify({ provider }) }),
  deleteClip: (id: string) => request<{ ok: boolean }>(`/api/clips/${id}`, { method: 'DELETE' }),
  listRules: () => request<{ items: AutoRule[] }>('/api/rules'),
  createRule: (payload: Omit<AutoRule, 'id' | 'last_run_at' | 'last_status' | 'created_at'>) =>
    request<{ item: AutoRule }>('/api/rules', { method: 'POST', body: JSON.stringify(payload) }),
  patchRule: (id: string, payload: Partial<AutoRule>) =>
    request<{ item: AutoRule }>(`/api/rules/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteRule: (id: string) => request<{ ok: boolean }>(`/api/rules/${id}`, { method: 'DELETE' }),
};
