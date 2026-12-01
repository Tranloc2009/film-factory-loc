import React, {useEffect, useRef, useState} from 'react';
import {api, formatSeconds} from './types.ts';
import type {AssetRecord, Film, JobSummary} from './types.ts';
import type {UILang} from './i18n.ts';
import {IconCheck, IconCopy, IconDownload, IconShield} from './Icons.tsx';

interface FilmsViewProps {
  lang: UILang;
  films: JobSummary[];
  selectedFilm: JobSummary | null;
  assets: AssetRecord[];
  onSelectFilm: (film: JobSummary | null) => void;
  onRefresh: () => void;
  onRevisionQueued: () => void;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}

interface QualityReportData {
  pass: boolean;
  width?: number;
  height?: number;
  fps?: string;
  duration?: number;
  renderSeconds?: number;
  checks?: Record<string, boolean>;
  report?: {
    A_measuredTechnical: {pass: boolean; checks: Record<string, boolean>; metrics: Record<string, unknown>};
    B_storyAndStructural: {pass: boolean; checks: Record<string, boolean>; findings: {severity: string; message: string}[]};
    C_humanReviewRequired: string[];
    D_limitations: string[];
  };
}

interface MetadataData {
  title: string;
  titleOptions?: string[];
  caption?: string;
  description?: string;
  hashtags?: string[];
  searchKeywords?: string[];
  syntheticDisclosure?: string;
  review?: string;
}

export function FilmsView({
  lang, films, selectedFilm, assets, onSelectFilm, onRefresh, onRevisionQueued, notify,
}: FilmsViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [safeZone, setSafeZone] = useState<boolean>(false);
  const [reviewTab, setReviewTab] = useState<'overview' | 'quality' | 'cover' | 'tiktok' | 'revise'>('overview');

  const [board, setBoard] = useState<Film | null>(null);
  const [quality, setQuality] = useState<QualityReportData | null>(null);
  const [meta, setMeta] = useState<MetadataData | null>(null);
  const [coverBust, setCoverBust] = useState<number>(Date.now());

  // Cover Generator state
  const [coverSceneId, setCoverSceneId] = useState<string>('');
  const [coverAssetId, setCoverAssetId] = useState<string>('');
  const [coverTitle, setCoverTitle] = useState<string>('');
  const [coverPos, setCoverPos] = useState<'top' | 'middle' | 'bottom'>('middle');
  const [generatingCover, setGeneratingCover] = useState(false);

  // Quick Revision state
  const [revVoice, setRevVoice] = useState<'narrator' | 'bright' | 'low'>('narrator');
  const [revSub, setRevSub] = useState<'cinematic' | 'minimal' | 'karaoke' | 'bold' | 'kinetic' | 'dialogue'>('cinematic');
  const [revPreview, setRevPreview] = useState(false);
  const [submittingRev, setSubmittingRev] = useState(false);

  useEffect(() => {
    if (!selectedFilm) {
      setBoard(null); setQuality(null); setMeta(null);
      return;
    }
    const id = selectedFilm.id;
    void fetch(`/media/${id}/storyboard.json`).then(r => r.ok ? r.json() : null).then((d: Film | null) => {
      setBoard(d);
      if (d) {
        setCoverSceneId(d.shots[0]?.id ?? '');
        setCoverTitle(d.story.title);
        setRevVoice(d.story.voice);
        setRevSub(d.story.subtitleStyle);
      }
    }).catch(() => {});
    void fetch(`/media/${id}/quality-report.json`).then(r => r.ok ? r.json() : null).then(setQuality).catch(() => {});
    void fetch(`/media/${id}/metadata.json`).then(r => r.ok ? r.json() : null).then(setMeta).catch(() => {});
    setCoverBust(Date.now());
  }, [selectedFilm?.id]);

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(`Đã sao chép ${label}.`);
    } catch {
      notify('Không thể sao chép tự động.', 'err');
    }
  }

  async function approveFilm() {
    if (!selectedFilm || selectedFilm.sample) return;
    try {
      await api(`/api/jobs/${selectedFilm.id}/action`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: 'approve'}),
      });
      onRefresh();
      notify('Đã đánh dấu duyệt tập phim.');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    }
  }

  async function handleGenerateCover() {
    if (!selectedFilm) return;
    setGeneratingCover(true);
    try {
      await api(`/api/jobs/${selectedFilm.id}/cover`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          sceneId: coverSceneId || undefined,
          coverAssetId: coverAssetId || null,
          titleOverride: coverTitle,
          titlePosition: coverPos,
        }),
      });
      setCoverBust(Date.now());
      notify('Đã tạo lại ảnh bìa cover.png.');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setGeneratingCover(false);
    }
  }

  async function handleRevise() {
    if (!selectedFilm) return;
    setSubmittingRev(true);
    try {
      await api(`/api/jobs/${selectedFilm.id}/revision`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          voice: revVoice,
          subtitleStyle: revSub,
          preview: revPreview,
        }),
      });
      notify('Đã đưa phiên bản chỉnh sửa mới vào hàng đợi.');
      onRevisionQueued();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setSubmittingRev(false);
    }
  }

  if (!selectedFilm) {
    return (
      <div className="view-stack">
        <header className="view-header">
          <div>
            <h1 className="view-title">{lang === 'en' ? 'My Films' : 'Phim của tôi'}</h1>
            <p className="view-sub">Xem lại video 9:16, kiểm tra vùng an toàn TikTok, báo cáo chất lượng 4 phần, tạo ảnh bìa và tải toàn bộ gói xuất.</p>
          </div>
        </header>

        {films.length === 0 ? (
          <section className="panel empty-state">
            <p>Chưa có tập phim nào hoàn thành. Hãy tạo phim mới hoặc kiểm tra Hàng đợi dựng.</p>
          </section>
        ) : (
          <div className="film-grid">
            {films.map(film => (
              <button key={film.id} className="film-card" onClick={() => onSelectFilm(film)}>
                <div className="film-thumb">
                  <img
                    src={`/media/${film.id}/cover.png`}
                    onError={e => { (e.currentTarget as HTMLImageElement).src = `/media/${film.id}/thumbnail.png`; }}
                    alt={film.title ?? film.episodeId}
                    loading="lazy"
                  />
                  <span className="thumb-time tabular">{formatSeconds(film.duration)}</span>
                </div>
                <div className="film-meta">
                  <strong>{film.title ?? film.episodeId}</strong>
                  <span className="quiet-meta">
                    {film.genre ?? 'Mystery'} · {film.resolution ?? (film.request?.preview ? '540x960' : '1080x1920')} · {film.fps ?? 30} FPS
                  </span>
                  <span className="quiet-meta">
                    {film.approved ? 'Đã duyệt' : film.sample ? 'Phim mẫu có sẵn' : 'Chờ bạn duyệt'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const videoFile = selectedFilm.request?.preview ? 'preview.mp4' : 'final.mp4';
  const activeFps = board?.fps ?? 30;
  const imageAssets = assets.filter(a => a.mime.startsWith('image/'));

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <button className="btn-ghost back-link" onClick={() => onSelectFilm(null)}>← Quay lại danh sách phim</button>
          <h1 className="view-title">{selectedFilm.title ?? selectedFilm.episodeId}</h1>
          <p className="view-sub">
            {selectedFilm.episodeId ?? selectedFilm.id} · {quality?.width ? `${quality.width}×${quality.height}` : selectedFilm.resolution} · {String(quality?.fps ?? '30').replace(/\/1$/, '')} FPS · {formatSeconds(quality?.duration ?? selectedFilm.duration)}
            {quality?.renderSeconds ? ` · Thời gian dựng ${quality.renderSeconds}s` : ''}
          </p>
        </div>
        <div className="header-actions">
          {!selectedFilm.sample && !selectedFilm.approved && (
            <button className="btn-primary" onClick={() => void approveFilm()}>
              <IconCheck size={15} /> Duyệt tập phim
            </button>
          )}
          <a className="btn-secondary" href={`/media/${selectedFilm.id}/${videoFile}?download=1`}>
            <IconDownload size={15} /> Tải MP4
          </a>
        </div>
      </header>

      <div className="review-layout">
        {/* Vertical 9:16 Video Player + Safe Zone Overlay */}
        <section className="panel player-col">
          <div className="panel-head">
            <strong>Trình phát 9:16</strong>
            <label className="checkbox-row">
              <input type="checkbox" checked={safeZone} onChange={e => setSafeZone(e.target.checked)} />
              <span>Lưới vùng an toàn TikTok</span>
            </label>
          </div>
          <div className="player-frame">
            <video
              ref={videoRef}
              controls
              playsInline
              poster={`/media/${selectedFilm.id}/cover.png?t=${coverBust}`}
              src={`/media/${selectedFilm.id}/${videoFile}`}
            />
            {safeZone && (
              <div className="player-safe-overlay" aria-hidden="true">
                <div className="sz-top">Vùng thanh trên TikTok</div>
                <div className="sz-right">
                  <span /><span /><span /><span />
                </div>
                <div className="sz-bottom">Vùng chú thích & âm thanh TikTok</div>
              </div>
            )}
          </div>
          {board && (
            <div className="scene-jump-list">
              {board.shots.map((shot, idx) => (
                <button
                  key={shot.id}
                  className="jump-chip"
                  onClick={() => {
                    if (videoRef.current) {
                      videoRef.current.currentTime = shot.start / activeFps;
                      void videoRef.current.play().catch(() => {});
                    }
                  }}
                >
                  #{idx + 1} {(shot.start / activeFps).toFixed(1)}s
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Right tabs: Overview / Quality / Cover / TikTok Metadata / Revision */}
        <section className="panel">
          <div className="seg-control">
            <button className={reviewTab === 'overview' ? 'active' : ''} onClick={() => setReviewTab('overview')}>Gói xuất & Contact Sheet</button>
            <button className={reviewTab === 'quality' ? 'active' : ''} onClick={() => setReviewTab('quality')}>Báo cáo QC (4 phần)</button>
            <button className={reviewTab === 'cover' ? 'active' : ''} onClick={() => setReviewTab('cover')}>Tạo ảnh bìa</button>
            <button className={reviewTab === 'tiktok' ? 'active' : ''} onClick={() => setReviewTab('tiktok')}>Trợ lý TikTok</button>
            <button className={reviewTab === 'revise' ? 'active' : ''} onClick={() => setReviewTab('revise')}>Dựng bản sửa</button>
          </div>

          {reviewTab === 'overview' && (
            <div className="tab-body">
              <h3>Lưới khung hình đại diện (contact-sheet.png)</h3>
              <div className="contact-sheet-wrap">
                <img
                  src={`/media/${selectedFilm.id}/contact-sheet.png`}
                  alt="Contact sheet"
                  onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                />
              </div>

              <h3>Tải các tệp trong gói xuất bản</h3>
              <div className="download-grid">
                {[
                  {file: videoFile, label: 'Video chính (MP4)'},
                  {file: 'cover.png', label: 'Ảnh bìa (cover.png)'},
                  {file: 'contact-sheet.png', label: 'Lưới khung (contact-sheet.png)'},
                  {file: 'subtitles.srt', label: 'Phụ đề SRT'},
                  {file: 'subtitles.vtt', label: 'Phụ đề VTT'},
                  {file: 'script.md', label: 'Kịch bản Markdown'},
                  {file: 'tiktok-caption.txt', label: 'Chú thích TikTok'},
                  {file: 'hashtags.txt', label: 'Hashtags'},
                  {file: 'production-manifest.json', label: 'Production Manifest'},
                  {file: 'quality-report.json', label: 'Báo cáo QC JSON'},
                  {file: 'asset-licenses.json', label: 'Giấy phép tài nguyên'},
                  {file: 'render-info.json', label: 'Thông số dựng'},
                ].map(item => (
                  <a key={item.file} className="download-item" href={`/media/${selectedFilm.id}/${item.file}?download=1`}>
                    <IconDownload size={14} /> {item.label}
                  </a>
                ))}
              </div>
            </div>
          )}

          {reviewTab === 'quality' && quality && (
            <div className="tab-body">
              <div className={`notice ${quality.pass ? 'info' : 'err'}`}>
                <strong>A. Kiểm tra kỹ thuật đo thực tế: {quality.pass ? 'ĐẠT TẤT CẢ' : 'CHƯA ĐẠT'}</strong>
              </div>
              <div className="checks-grid">
                {Object.entries(quality.checks ?? {}).map(([key, ok]) => (
                  <div key={key} className={`check-row ${ok ? 'ok' : 'err'}`}>
                    <span>{ok ? '✓' : '✕'}</span>
                    <code>{key}</code>
                  </div>
                ))}
              </div>

              {quality.report && (
                <>
                  <h3>B. Kiểm tra cấu trúc kịch bản & nhịp</h3>
                  <div className="checks-grid">
                    {Object.entries(quality.report.B_storyAndStructural.checks).map(([key, ok]) => (
                      <div key={key} className={`check-row ${ok ? 'ok' : 'warn'}`}>
                        <span>{ok ? '✓' : '!'}</span>
                        <code>{key}</code>
                      </div>
                    ))}
                  </div>
                  <h3>C. Mục bắt buộc người dùng tự duyệt</h3>
                  <ul className="plain-list">
                    {quality.report.C_humanReviewRequired.map((item, i) => <li key={i}>{item}</li>)}
                  </ul>
                  <h3>D. Giới hạn đo kiểm (Minh bạch)</h3>
                  <ul className="plain-list muted">
                    {quality.report.D_limitations.map((item, i) => <li key={i}>{item}</li>)}
                  </ul>
                </>
              )}
            </div>
          )}

          {reviewTab === 'cover' && (
            <div className="tab-body">
              <div className="cover-editor-grid">
                <div className="cover-preview-box">
                  <img src={`/media/${selectedFilm.id}/cover.png?t=${coverBust}`} alt="Cover preview" />
                </div>
                <div className="view-stack">
                  <label className="field">
                    <span>Chọn khung hình từ cảnh</span>
                    <select value={coverSceneId} onChange={e => setCoverSceneId(e.target.value)}>
                      {(board?.shots ?? []).map((s, i) => (
                        <option key={s.id} value={s.id}>Cảnh {i + 1} ({s.id})</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Hoặc chọn ảnh bìa từ Thư viện tài nguyên</span>
                    <select value={coverAssetId} onChange={e => setCoverAssetId(e.target.value)}>
                      <option value="">Dùng khung hình cắt từ video</option>
                      {imageAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Tiêu đề hiển thị trên ảnh bìa (để trống nếu không chèn chữ)</span>
                    <input value={coverTitle} onChange={e => setCoverTitle(e.target.value)} maxLength={90} />
                  </label>
                  <label className="field">
                    <span>Vị trí tiêu đề (vùng an toàn)</span>
                    <select value={coverPos} onChange={e => setCoverPos(e.target.value as 'top' | 'middle' | 'bottom')}>
                      <option value="top">Trên</option>
                      <option value="middle">Giữa (Khuyên dùng)</option>
                      <option value="bottom">Dưới (trên vùng caption)</option>
                    </select>
                  </label>
                  <button className="btn-primary" disabled={generatingCover} onClick={() => void handleGenerateCover()}>
                    {generatingCover ? 'Đang xuất cover.png...' : 'Cập nhật ảnh bìa (cover.png)'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {reviewTab === 'tiktok' && meta && (
            <div className="tab-body">
              <div className="notice warn">
                <IconShield size={15} /> {meta.syntheticDisclosure}
              </div>
              <h3>3 gợi ý tiêu đề</h3>
              <ul className="plain-list">
                {(meta.titleOptions ?? [meta.title]).map((title, i) => (
                  <li key={i} className="copy-line">
                    <span>{title}</span>
                    <button className="btn-ghost" onClick={() => copyText(title, 'tiêu đề')}><IconCopy size={14} /></button>
                  </li>
                ))}
              </ul>
              <h3>Chú thích đăng tải (tiktok-caption.txt)</h3>
              <pre className="code-block small">{meta.caption ?? meta.description}</pre>
              <div className="row-actions">
                <button className="btn-secondary" onClick={() => copyText(meta.caption ?? meta.description ?? '', 'chú thích TikTok')}>
                  <IconCopy size={14} /> Sao chép chú thích
                </button>
                <button className="btn-secondary" onClick={() => copyText((meta.hashtags ?? []).join(' '), 'hashtags')}>
                  <IconCopy size={14} /> Sao chép Hashtags
                </button>
              </div>
              {meta.searchKeywords && meta.searchKeywords.length > 0 && (
                <p className="quiet-meta">Từ khóa tìm kiếm: {meta.searchKeywords.join(' · ')}</p>
              )}
            </div>
          )}

          {reviewTab === 'revise' && (
            <div className="tab-body">
              <p className="quiet-meta">Tạo phiên bản tập phim mới từ bản gốc này (không ghi đè bản cũ). Nếu chỉ đổi kiểu phụ đề, hệ thống sẽ tái sử dụng cache âm thanh.</p>
              <div className="form-grid cols-2">
                <label className="field">
                  <span>Giọng đọc mới</span>
                  <select value={revVoice} onChange={e => setRevVoice(e.target.value as 'narrator' | 'bright' | 'low')}>
                    <option value="narrator">narrator</option>
                    <option value="bright">bright</option>
                    <option value="low">low</option>
                  </select>
                </label>
                <label className="field">
                  <span>Phong cách phụ đề mới</span>
                  <select value={revSub} onChange={e => setRevSub(e.target.value as typeof revSub)}>
                    <option value="cinematic">cinematic</option>
                    <option value="minimal">minimal</option>
                    <option value="karaoke">karaoke</option>
                    <option value="bold">bold</option>
                    <option value="kinetic">kinetic</option>
                    <option value="dialogue">dialogue</option>
                  </select>
                </label>
              </div>
              <label className="checkbox-row">
                <input type="checkbox" checked={revPreview} onChange={e => setRevPreview(e.target.checked)} />
                <span>Chỉ dựng bản xem nhanh 540×960</span>
              </label>
              <button className="btn-primary" disabled={submittingRev} onClick={() => void handleRevise()}>
                {submittingRev ? 'Đang xếp hàng đợi...' : 'Dựng phiên bản mới'}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
