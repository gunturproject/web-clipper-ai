export type AIProvider = 'openai' | 'gemini';

export interface Clip {
  id: string;
  title: string;
  url?: string | null;
  content: string;
  excerpt: string;
  summary?: string | null;
  key_points: string[];
  tags: string[];
  action_items: string[];
  provider?: AIProvider | null;
  source: 'manual' | 'url' | 'auto';
  created_at: string;
  updated_at: string;
}

export interface AutoRule {
  id: string;
  name: string;
  url: string;
  keywords: string[];
  provider: AIProvider;
  enabled: boolean;
  interval_minutes: number;
  last_run_at?: string | null;
  last_status?: string | null;
  created_at: string;
}

export interface ApiError {
  error: string;
  details?: unknown;
}
