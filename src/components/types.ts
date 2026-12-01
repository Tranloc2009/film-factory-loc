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

export async function api<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw Error((data as {error?: string}).error ?? res.statusText);
  return data as T;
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
