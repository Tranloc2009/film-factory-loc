import React, {useState} from 'react';
import {shots, subtitleStyles, themes, visualModes} from '../schema.ts';
import {api} from './types.ts';
import type {AnalyticsDashboardData, JobSummary} from './types.ts';
import type {UILang} from './i18n.ts';
import {IconCheck, IconTrash} from './Icons.tsx';

interface AnalyticsViewProps {
  lang: UILang;
  data: AnalyticsDashboardData | null;
  films: JobSummary[];
  onRefresh: () => void;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function AnalyticsView({lang, data, films, onRefresh, notify}: AnalyticsViewProps) {
  const [episodeId, setEpisodeId] = useState(films[0]?.episodeId ?? 'episode-custom');
  const [title, setTitle] = useState(films[0]?.title ?? '');
  const [genre, setGenre] = useState<string>('Mystery');
  const [hookType, setHookType] = useState('Câu hỏi mở đầu');
  const [openingShot, setOpeningShot] = useState<string>('close');
  const [subtitleStyle, setSubtitleStyle] = useState<string>('cinematic');
  const [visualMode, setVisualMode] = useState<string>('hybrid');
  const [checkpoint, setCheckpoint] = useState<'24h' | '72h' | '7d'>('24h');
  const [views, setViews] = useState(0);
  const [likes, setLikes] = useState(0);
  const [comments, setComments] = useState(0);
  const [shares, setShares] = useState(0);
  const [favorites, setFavorites] = useState(0);
  const [newFollowers, setNewFollowers] = useState(0);
  const [avgWatchSeconds, setAvgWatchSeconds] = useState(18);
  const [completionRate, setCompletionRate] = useState(28);
  const [videoDuration, setVideoDuration] = useState(45);
  const [searchTrafficPct, setSearchTrafficPct] = useState<string>('');
  const [retentionNotes, setRetentionNotes] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) { notify('Nhập tên tập phim trước khi lưu số liệu.', 'err'); return; }
    setSaving(true);
    try {
      await api('/api/analytics', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          episodeId: episodeId.trim() || 'episode-manual',
          title: title.trim(),
          genre, hookType, openingShot, subtitleStyle, visualMode, checkpoint,
          views: Number(views), likes: Number(likes), comments: Number(comments),
          shares: Number(shares), favorites: Number(favorites), newFollowers: Number(newFollowers),
          avgWatchSeconds: Number(avgWatchSeconds), completionRate: Number(completionRate),
          videoDuration: Math.max(1, Number(videoDuration)),
          searchTrafficPct: searchTrafficPct.trim() ? Number(searchTrafficPct) : undefined,
          retentionNotes: retentionNotes.trim(),
        }),
      });
      notify('Đã lưu mốc số liệu TikTok Studio.');
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    try {
      await api(`/api/analytics/${id}`, {method: 'DELETE'});
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    }
  }

  const s = data?.summary;

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1 className="view-title">{lang === 'en' ? 'Manual TikTok Performance Analytics' : 'Thống kê hiệu suất TikTok (Nhập thủ công)'}</h1>
          <p className="view-sub">
            {data?.disclaimer ?? 'Nhập số liệu thực tế từ TikTok Studio (24h / 72h / 7 ngày) để đối chiếu hiệu quả hook, thể loại và phụ đề bằng quy tắc minh bạch.'}
          </p>
        </div>
      </header>

      {s && (
        <section className="kpi-grid">
          <div className="kpi-card">
            <span className="kpi-label">Tổng lượt xem đã ghi nhận</span>
            <strong className="kpi-value tabular">{s.totalViews.toLocaleString('vi-VN')}</strong>
            <span className="kpi-meta">{s.totalEntries} mốc thống kê</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Thời lượng xem TB</span>
            <strong className="kpi-value tabular">{s.avgWatchSeconds}s</strong>
            <span className="kpi-meta">{s.avgWatchPct}% độ dài video</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Tỉ lệ xem hết (Completion)</span>
            <strong className="kpi-value tabular">{s.avgCompletionRate}%</strong>
            <span className="kpi-meta">Trung bình tất cả mốc</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Tỉ lệ chia sẻ / Yêu thích</span>
            <strong className="kpi-value tabular">{s.avgShareRate}%</strong>
            <span className="kpi-meta">Thích: {s.avgLikeRate}% · Follow: {s.avgFollowerConversion}%</span>
          </div>
        </section>
      )}

      <div className="two-col-layout">
        <form className="panel" onSubmit={e => void submit(e)}>
          <h2>Nhập mốc số liệu từ TikTok Studio</h2>
          {films.length > 0 && (
            <label className="field">
              <span>Chọn nhanh từ phim đã dựng</span>
              <select
                value=""
                onChange={e => {
                  const found = films.find(f => f.id === e.target.value);
                  if (found) {
                    setEpisodeId(found.episodeId ?? found.id);
                    setTitle(found.title ?? found.episodeId);
                    if (found.genre) setGenre(found.genre);
                    if (found.duration) setVideoDuration(Math.round(found.duration));
                  }
                }}
              >
                <option value="">— Điền tự động từ phim của tôi —</option>
                {films.map(f => <option key={f.id} value={f.id}>{f.title ?? f.episodeId}</option>)}
              </select>
            </label>
          )}

          <div className="form-grid cols-2">
            <label className="field">
              <span>Tên tập phim</span>
              <input value={title} onChange={e => setTitle(e.target.value)} required />
            </label>
            <label className="field">
              <span>Mốc thời gian</span>
              <select value={checkpoint} onChange={e => setCheckpoint(e.target.value as '24h' | '72h' | '7d')}>
                <option value="24h">Sau 24 giờ</option>
                <option value="72h">Sau 72 giờ</option>
                <option value="7d">Sau 7 ngày</option>
              </select>
            </label>
            <label className="field">
              <span>Thể loại</span>
              <select value={genre} onChange={e => setGenre(e.target.value)}>
                {themes.map(th => <option key={th} value={th}>{th}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Kiểu Hook mở đầu</span>
              <input value={hookType} onChange={e => setHookType(e.target.value)} />
            </label>
            <label className="field">
              <span>Góc máy mở đầu</span>
              <select value={openingShot} onChange={e => setOpeningShot(e.target.value)}>
                {shots.map(sh => <option key={sh} value={sh}>{sh}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Chế độ hình & Phụ đề</span>
              <div className="inline-pair">
                <select value={visualMode} onChange={e => setVisualMode(e.target.value)}>
                  {visualModes.map(v => <option key={v} value={v}>{v}</option>)}
                </select>
                <select value={subtitleStyle} onChange={e => setSubtitleStyle(e.target.value)}>
                  {subtitleStyles.map(st => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
            </label>
          </div>

          <div className="form-grid cols-3">
            <label className="field"><span>Lượt xem</span><input type="number" min={0} value={views} onChange={e => setViews(Number(e.target.value))} /></label>
            <label className="field"><span>Lượt thích</span><input type="number" min={0} value={likes} onChange={e => setLikes(Number(e.target.value))} /></label>
            <label className="field"><span>Bình luận</span><input type="number" min={0} value={comments} onChange={e => setComments(Number(e.target.value))} /></label>
            <label className="field"><span>Chia sẻ</span><input type="number" min={0} value={shares} onChange={e => setShares(Number(e.target.value))} /></label>
            <label className="field"><span>Lưu (Favorites)</span><input type="number" min={0} value={favorites} onChange={e => setFavorites(Number(e.target.value))} /></label>
            <label className="field"><span>Follower mới</span><input type="number" min={0} value={newFollowers} onChange={e => setNewFollowers(Number(e.target.value))} /></label>
            <label className="field"><span>Xem TB (giây)</span><input type="number" min={0} step={0.1} value={avgWatchSeconds} onChange={e => setAvgWatchSeconds(Number(e.target.value))} /></label>
            <label className="field"><span>Xem hết (%)</span><input type="number" min={0} max={100} step={0.1} value={completionRate} onChange={e => setCompletionRate(Number(e.target.value))} /></label>
            <label className="field"><span>Độ dài video (s)</span><input type="number" min={1} value={videoDuration} onChange={e => setVideoDuration(Number(e.target.value))} /></label>
          </div>

          <div className="form-grid cols-2">
            <label className="field">
              <span>Lưu lượng tìm kiếm % (tùy chọn)</span>
              <input type="number" min={0} max={100} value={searchTrafficPct} onChange={e => setSearchTrafficPct(e.target.value)} />
            </label>
            <label className="field">
              <span>Ghi chú điểm rơi giữ chân (Retention drop note)</span>
              <input value={retentionNotes} onChange={e => setRetentionNotes(e.target.value)} placeholder="VD: Tụt mạnh ở giây thứ 4..." />
            </label>
          </div>

          <button className="btn-primary" type="submit" disabled={saving}>
            <IconCheck size={15} /> {saving ? 'Đang lưu...' : 'Lưu mốc thống kê'}
          </button>
        </form>

        <div className="view-stack">
          <section className="panel">
            <h2>Gợi ý cải thiện theo quy tắc minh bạch</h2>
            <ul className="plain-list">
              {(data?.suggestions ?? []).map((sug, i) => (
                <li key={i}>{sug.advice}</li>
              ))}
            </ul>
          </section>

          <section className="panel">
            <h2>Lịch sử mốc đã ghi nhận ({data?.records.length ?? 0})</h2>
            {!data?.records.length ? (
              <p className="quiet-meta">Chưa có bản ghi nào.</p>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Tập phim</th>
                    <th>Mốc</th>
                    <th>Xem</th>
                    <th>Xem hết</th>
                    <th>Chia sẻ</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.records.map(r => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.title}</strong>
                        <div className="quiet-meta">{r.genre} · {r.hookType}</div>
                      </td>
                      <td>{r.checkpoint}</td>
                      <td className="tabular">{r.views.toLocaleString('vi-VN')}</td>
                      <td className="tabular">{r.completionRate}%</td>
                      <td className="tabular">{r.metrics.shareRate}%</td>
                      <td>
                        <button className="btn-danger-ghost" onClick={() => void remove(r.id)} aria-label="Xóa">
                          <IconTrash size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
