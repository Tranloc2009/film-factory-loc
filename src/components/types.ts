import type {
  AudioMixConfig, CoverConfig, Film, ProductionManifest, ProductionProfile,
  Scene, Story, SubtitleConfig, VisualMode
} from '../schema.ts';
import type {AssetCategory, AssetRecord, CharacterBibleEntry, EnvironmentEntry} from '../asset-store.ts';
import type {ImportErrorDetail, ImportWarning, ScriptFormat} from '../story.ts';
import type {StoryQCResult} from '../director.ts';
import type {ToolkitBundle} from '../toolkit.ts';
import type {ProductionProject} from '../projects.ts';
import type {AnalyticsSnapshot} from '../analytics.ts';

export type NavSection =
  | 'dashboard'
  | 'import'
  | 'create'
  | 'storyboard'
  | 'assets'
  | 'audio'
  | 'queue'
  | 'films'
  | 'analytics'
  | 'settings';

export type {
  AudioMixConfig, CoverConfig, Film, ProductionManifest, ProductionProfile,
  Scene, Story, SubtitleConfig, VisualMode,
  AssetCategory, AssetRecord, CharacterBibleEntry, EnvironmentEntry,
  ImportErrorDetail, ImportWarning, ScriptFormat, StoryQCResult,
  ToolkitBundle, ProductionProject, AnalyticsSnapshot,
};

export interface JobSummary {
  id: string;
  episodeId: string;
  dir?: string;
  created?: string;
  completed?: string;
  status: string;
  stage?: string;
  title?: string;
  genre?: string;
  language?: 'vi' | 'en';
  duration?: number;
  fps?: 30 | 60;
  resolution?: string;
  visualMode?: string;
  profile?: string;
  renderSeconds?: number;
  approved?: boolean;
  progress?: number;
  error?: string;
  sample?: boolean;
  revisionOf?: string;
  logs?: {time: string; text: string}[];
  request: {preview?: boolean; mode?: string; profile?: string; visualMode?: string};
}

export interface StudioHealth {
  offlineOnly: boolean;
  runtimeAiApiRequired: boolean;
  renderer: {ready: boolean; browser: string | null; ffmpegReady?: boolean; ffprobeReady?: boolean};
  voice: {vi: string; en: string; viDetail?: string; enDetail?: string; piperInstalled?: boolean};
  assets: {total: number; licenseWarnings: number};
}

export interface StudioState {
  paused: boolean;
  settings: {language: 'vi' | 'en'; outputDir: string; onboarded: boolean};
  jobs: JobSummary[];
  examples: JobSummary[];
  bytes: number;
  projectsCount: number;
  assetsCount: number;
  health: StudioHealth;
}

export interface AnalyticsDashboardData {
  records: AnalyticsSnapshot[];
  summary: {
    totalEntries: number;
    totalViews: number;
    avgWatchSeconds: number;
    avgWatchPct: number;
    avgCompletionRate: number;
    avgFollowerConversion: number;
    avgLikeRate: number;
    avgShareRate: number;
  };
  bestEpisodes: AnalyticsSnapshot[];
  byGenre: {label: string; count: number; avgViews: number; avgWatchPct: number; avgCompletion: number; avgShareRate: number}[];
  byHook: {label: string; count: number; avgViews: number; avgWatchPct: number; avgCompletion: number; avgShareRate: number}[];
  bySubtitleStyle: {label: string; count: number; avgViews: number; avgWatchPct: number; avgCompletion: number; avgShareRate: number}[];
  byVisualMode: {label: string; count: number; avgViews: number; avgWatchPct: number; avgCompletion: number; avgShareRate: number}[];
  suggestions: {rule: string; advice: string; episodeTitle?: string}[];
  disclaimer: string;
}

export const HTML_API_ERROR_MESSAGE =
  'Backend API chưa được kết nối. Server đang trả về HTML thay vì JSON. Hãy kiểm tra Node.js backend và Preview runtime.';

export function isHtmlPayload(contentType: string, bodyText: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) return true;
  const trimmed = bodyText.trimStart().toLowerCase();
  return (
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body') ||
    /^<[a-z!][\s\S]*>/i.test(trimmed.slice(0, 120))
  );
}

export function parseApiResponseText<T = unknown>(
  url: string,
  status: number,
  statusText: string,
  contentType: string,
  text: string,
): T {
  const endpoint = url.split('?')[0] || url;
  const statusTag = `(${endpoint} · HTTP ${status})`;

  if (isHtmlPayload(contentType, text)) {
    throw new Error(`${HTML_API_ERROR_MESSAGE} ${statusTag}`);
  }

  const ct = contentType.toLowerCase();
  const expectsJson = ct.includes('application/json') || ct.includes('+json');

  if (!text.trim()) {
    if (status < 200 || status >= 300) {
      throw new Error(`Yêu cầu API thất bại ${statusTag}: ${statusText || 'Không có nội dung phản hồi.'}`);
    }
    return {} as T;
  }

  if (!expectsJson) {
    let parsedFallback: unknown;
    try {
      parsedFallback = JSON.parse(text);
    } catch {
      throw new Error(
        `Phản hồi từ API không phải JSON hợp lệ ${statusTag} (Content-Type: ${contentType || 'không xác định'}).`,
      );
    }
    if (status < 200 || status >= 300) {
      const msg = (parsedFallback as {error?: string})?.error ?? statusText ?? 'Lỗi máy chủ.';
      throw new Error(`${msg} ${statusTag}`);
    }
    return parsedFallback as T;
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Không thể phân tích JSON từ API ${statusTag}.`);
  }

  if (status < 200 || status >= 300) {
    const serverMsg =
      data && typeof data === 'object' && typeof (data as {error?: unknown}).error === 'string'
        ? (data as {error: string}).error
        : statusText || 'Yêu cầu thất bại.';
    throw new Error(`${serverMsg} ${statusTag}`);
  }

  return data as T;
}

export async function api<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');
  const res = await fetch(url, {...init, headers});
  const text = await res.text();
  const contentType = res.headers.get('content-type') ?? '';
  return parseApiResponseText<T>(url, res.status, res.statusText, contentType, text);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatSeconds(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '—';
  return `${sec.toFixed(1)}s`;
}
