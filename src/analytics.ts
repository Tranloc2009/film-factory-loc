import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {z} from 'zod';
import {dataDir, loadJson, saveJson} from './io.ts';
import {shots, subtitleStyles, themes, visualModes} from './schema.ts';

const analyticsFile = join(dataDir, 'analytics.json');

export const analyticsSnapshotInputSchema = z.object({
  episodeId: z.string().min(1).max(80),
  title: z.string().min(1).max(120),
  genre: z.enum(themes).default('Mystery'),
  hookType: z.string().min(1).max(60).default('Câu hỏi mở'),
  openingShot: z.enum(shots).default('close'),
  subtitleStyle: z.enum(subtitleStyles).default('cinematic'),
  visualMode: z.enum(visualModes).default('hybrid'),
  storyStructure: z.string().max(60).default('2-twist'),
  checkpoint: z.enum(['24h', '72h', '7d']).default('24h'),
  views: z.number().int().min(0),
  likes: z.number().int().min(0),
  comments: z.number().int().min(0),
  shares: z.number().int().min(0),
  favorites: z.number().int().min(0).default(0),
  newFollowers: z.number().int().min(0).default(0),
  avgWatchSeconds: z.number().min(0).max(600),
  completionRate: z.number().min(0).max(100),
  videoDuration: z.number().min(1).max(600),
  searchTrafficPct: z.number().min(0).max(100).optional(),
  retentionNotes: z.string().max(500).default(''),
});

export type AnalyticsSnapshotInput = z.infer<typeof analyticsSnapshotInputSchema>;

export interface AnalyticsSnapshot extends AnalyticsSnapshotInput {
  id: string;
  recordedAt: string;
  metrics: {
    likeRate: number;
    commentRate: number;
    shareRate: number;
    saveRate: number;
    followerConversion: number;
    avgWatchPct: number;
    viewsPerHour: number;
  };
}

const checkpointHours: Record<AnalyticsSnapshotInput['checkpoint'], number> = {
  '24h': 24,
  '72h': 72,
  '7d': 168,
};

export function computeMetrics(input: AnalyticsSnapshotInput): AnalyticsSnapshot['metrics'] {
  const v = Math.max(1, input.views);
  const pct = (n: number) => Number(((n / v) * 100).toFixed(2));
  const avgWatchPct = Number(Math.min(100, (input.avgWatchSeconds / Math.max(1, input.videoDuration)) * 100).toFixed(1));
  const viewsPerHour = Number((input.views / checkpointHours[input.checkpoint]).toFixed(1));
  return {
    likeRate: input.views ? pct(input.likes) : 0,
    commentRate: input.views ? pct(input.comments) : 0,
    shareRate: input.views ? pct(input.shares) : 0,
    saveRate: input.views ? pct(input.favorites) : 0,
    followerConversion: input.views ? pct(input.newFollowers) : 0,
    avgWatchPct,
    viewsPerHour,
  };
}

export function generateImprovementSuggestions(records: AnalyticsSnapshot[]): {rule: string; advice: string; episodeTitle?: string}[] {
  if (!records.length) {
    return [{
      rule: 'no-data',
      advice: 'Nhập số liệu thủ công từ TikTok Studio (mốc 24h, 72h hoặc 7 ngày) để Studio tính tỉ lệ giữ chân và đưa ra gợi ý cải thiện theo quy tắc minh bạch.',
    }];
  }
  const suggestions: {rule: string; advice: string; episodeTitle?: string}[] = [];
  for (const r of records.slice(0, 6)) {
    if (r.metrics.avgWatchPct < 45) {
      suggestions.push({
        rule: 'low-watch-pct',
        episodeTitle: r.title,
        advice: `“${r.title}”: thời lượng xem trung bình mới đạt ${r.metrics.avgWatchPct}% (${r.avgWatchSeconds}s/${r.videoDuration}s). Hãy xem lại 3 giây đầu và rút gọn nhịp cảnh mở đầu.`,
      });
    }
    if (r.completionRate < 22) {
      suggestions.push({
        rule: 'low-completion',
        episodeTitle: r.title,
        advice: `“${r.title}”: tỉ lệ xem hết đạt ${r.completionRate}%. Đối chiếu độ dài video (${r.videoDuration}s) với thời điểm đặt cú twist và độ rõ hình ảnh.`,
      });
    }
    if (r.metrics.shareRate >= 1.5) {
      suggestions.push({
        rule: 'strong-shares',
        episodeTitle: r.title,
        advice: `“${r.title}”: tỉ lệ chia sẻ cao (${r.metrics.shareRate}%). Ghi nhận cấu trúc cái kết/cú twist (${r.storyStructure}) và kiểu hook "${r.hookType}" để tham khảo cho tập sau.`,
      });
    }
    if (typeof r.searchTrafficPct === 'number' && r.searchTrafficPct >= 15) {
      suggestions.push({
        rule: 'strong-search',
        episodeTitle: r.title,
        advice: `“${r.title}”: lưu lượng từ tìm kiếm đạt ${r.searchTrafficPct}%. Giữ lại bộ từ khóa tiêu đề và chủ đề ${r.genre} ở các tập tiếp theo.`,
      });
    }
    if (r.retentionNotes.trim()) {
      suggestions.push({
        rule: 'retention-note',
        episodeTitle: r.title,
        advice: `“${r.title}”: ghi chú giữ chân đã lưu — “${r.retentionNotes.trim().slice(0, 140)}”. Kiểm tra trực tiếp cảnh tương ứng trong Storyboard.`,
      });
    }
  }
  if (!suggestions.length) {
    suggestions.push({
      rule: 'balanced',
      advice: 'Các chỉ số đã nhập đang ở mức cân bằng. Tiếp tục ghi nhận thêm mốc 72h và 7 ngày để so sánh giữa các kiểu hook và thể loại.',
    });
  }
  return suggestions.slice(0, 8);
}

export function buildAnalyticsDashboard(records: AnalyticsSnapshot[]) {
  const count = records.length;
  const avg = (fn: (r: AnalyticsSnapshot) => number) =>
    count ? Number((records.reduce((n, r) => n + fn(r), 0) / count).toFixed(2)) : 0;

  const groupBy = (keyFn: (r: AnalyticsSnapshot) => string) => {
    const buckets = new Map<string, AnalyticsSnapshot[]>();
    for (const r of records) {
      const k = keyFn(r);
      const list = buckets.get(k) ?? [];
      list.push(r);
      buckets.set(k, list);
    }
    return [...buckets.entries()]
      .map(([label, items]) => ({
        label,
        count: items.length,
        avgViews: Math.round(items.reduce((n, x) => n + x.views, 0) / items.length),
        avgWatchPct: Number((items.reduce((n, x) => n + x.metrics.avgWatchPct, 0) / items.length).toFixed(1)),
        avgCompletion: Number((items.reduce((n, x) => n + x.completionRate, 0) / items.length).toFixed(1)),
        avgShareRate: Number((items.reduce((n, x) => n + x.metrics.shareRate, 0) / items.length).toFixed(2)),
      }))
      .sort((a, b) => b.avgCompletion - a.avgCompletion || b.avgWatchPct - a.avgWatchPct);
  };

  const bestEpisodes = [...records]
    .sort((a, b) => b.completionRate - a.completionRate || b.metrics.avgWatchPct - a.metrics.avgWatchPct || b.views - a.views)
    .slice(0, 5);

  return {
    records,
    summary: {
      totalEntries: count,
      totalViews: records.reduce((n, r) => n + r.views, 0),
      avgWatchSeconds: avg(r => r.avgWatchSeconds),
      avgWatchPct: avg(r => r.metrics.avgWatchPct),
      avgCompletionRate: avg(r => r.completionRate),
      avgFollowerConversion: avg(r => r.metrics.followerConversion),
      avgLikeRate: avg(r => r.metrics.likeRate),
      avgShareRate: avg(r => r.metrics.shareRate),
    },
    bestEpisodes,
    byGenre: groupBy(r => r.genre),
    byHook: groupBy(r => r.hookType),
    bySubtitleStyle: groupBy(r => r.subtitleStyle),
    byVisualMode: groupBy(r => r.visualMode),
    suggestions: generateImprovementSuggestions(records),
    disclaimer: 'Phân tích dựa hoàn toàn trên số liệu bạn nhập thủ công từ TikTok Studio bằng quy tắc minh bạch. Studio không kết nối API TikTok, không dự đoán lượt xem và không đảm bảo thu nhập.',
  };
}

export async function listAnalytics(): Promise<AnalyticsSnapshot[]> {
  return loadJson<AnalyticsSnapshot[]>(analyticsFile, []);
}

export async function addAnalyticsSnapshot(raw: unknown): Promise<AnalyticsSnapshot> {
  const input = analyticsSnapshotInputSchema.parse(raw);
  const record: AnalyticsSnapshot = {
    ...input,
    id: randomUUID(),
    recordedAt: new Date().toISOString(),
    metrics: computeMetrics(input),
  };
  const list = await listAnalytics();
  list.unshift(record);
  await saveJson(analyticsFile, list);
  return record;
}

export async function deleteAnalyticsSnapshot(id: string): Promise<void> {
  const list = await listAnalytics();
  const next = list.filter(r => r.id !== id);
  if (next.length === list.length) throw Error('Không tìm thấy bản ghi thống kê.');
  await saveJson(analyticsFile, next);
}
