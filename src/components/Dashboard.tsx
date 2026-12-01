import React from 'react';
import {formatBytes, formatSeconds} from './types.ts';
import type {JobSummary, NavSection, StudioState} from './types.ts';
import {statusLabel, type UILang} from './i18n.ts';
import {IconAssets, IconCheck, IconClapper, IconFilms, IconImport, IconShield} from './Icons.tsx';

interface DashboardProps {
  state: StudioState;
  lang: UILang;
  onNavigate: (tab: NavSection) => void;
  onOpenFilm: (film: JobSummary) => void;
  onDismissOnboarding: () => void;
}

export function Dashboard({state, lang, onNavigate, onOpenFilm, onDismissOnboarding}: DashboardProps) {
  const completedJobs = state.jobs.filter(j => j.status === 'completed');
  const failedJobs = state.jobs.filter(j => j.status === 'failed');
  const activeJobs = state.jobs.filter(j => !['completed', 'failed', 'canceled', 'skipped'].includes(j.status));
  const allFilms = [...completedJobs, ...state.examples];
  const recent = allFilms.slice(0, 6);

  const rendererOk = state.health.renderer.ready;
  const voiceLabel = state.health.voice.piperInstalled
    ? 'Piper Neural (Offline)'
    : state.health.voice.vi === 'espeak'
      ? 'eSpeak NG (Offline)'
      : state.health.voice.vi;

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1 className="view-title">{lang === 'en' ? 'Studio Overview' : 'Tổng quan Studio'}</h1>
          <p className="view-sub">
            {lang === 'en'
              ? 'Offline-first 9:16 animation pipeline — bring scripts & assets from any tool, direct scenes locally, export TikTok-ready packages.'
              : 'Pipeline sản xuất hoạt hình dọc 9:16 hoàn toàn offline — nhập kịch bản & tài nguyên từ mọi nguồn, biên tập cảnh và xuất gói phim sẵn sàng cho TikTok.'}
          </p>
        </div>
        <div className="header-actions">
          <button className="btn-secondary" onClick={() => onNavigate('import')}>
            <IconImport size={16} />
            {lang === 'en' ? 'Import Script & Toolkit' : 'Nhập kịch bản & Bộ mẫu'}
          </button>
          <button className="btn-primary" onClick={() => onNavigate('create')}>
            <IconClapper size={16} />
            {lang === 'en' ? 'Create Production' : 'Tạo phim mới'}
          </button>
        </div>
      </header>

      {/* KPI Strip */}
      <section className="kpi-grid" aria-label="Chỉ số tổng quan">
        <div className="kpi-card">
          <span className="kpi-label">{lang === 'en' ? 'Completed Episodes' : 'Tập phim hoàn thành'}</span>
          <strong className="kpi-value tabular">{allFilms.length}</strong>
          <span className="kpi-meta">{completedJobs.length} dựng mới · {state.examples.length} phim mẫu</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{lang === 'en' ? 'Render Queue' : 'Hàng đợi dựng'}</span>
          <strong className="kpi-value tabular">{activeJobs.length}</strong>
          <span className="kpi-meta">{state.paused ? 'Đang tạm dừng' : failedJobs.length ? `${failedJobs.length} tập cần xem lại` : 'Tuần tự · sẵn sàng'}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{lang === 'en' ? 'Saved Projects' : 'Dự án kịch bản'}</span>
          <strong className="kpi-value tabular">{state.projectsCount}</strong>
          <span className="kpi-meta">Manifest 9:16 có thể dựng lại</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{lang === 'en' ? 'Asset Library' : 'Thư viện tài nguyên'}</span>
          <strong className="kpi-value tabular">{state.assetsCount}</strong>
          <span className="kpi-meta">
            {state.health.assets.licenseWarnings > 0
              ? `${state.health.assets.licenseWarnings} tệp cần bổ sung giấy phép`
              : 'Đã kiểm tra định dạng & hash'}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{lang === 'en' ? 'Package Storage' : 'Dung lượng gói phim'}</span>
          <strong className="kpi-value tabular">{formatBytes(state.bytes)}</strong>
          <span className="kpi-meta">{state.settings.outputDir.split(/[\\/]/).slice(-2).join('/')}</span>
        </div>
      </section>

      {/* Local Runtime Readiness (ZERO AI APIs / Ollama) */}
      <section className="panel">
        <div className="panel-head">
          <h2>{lang === 'en' ? 'Local Production Engine Status' : 'Trạng thái động cơ sản xuất cục bộ'}</h2>
          <span className="quiet-meta">
            <IconShield size={14} /> {lang === 'en' ? 'Zero runtime AI APIs or LLMs required' : 'Không cần AI API hay LLM cục bộ khi vận hành'}
          </span>
        </div>
        <div className="health-grid">
          <div className="health-item">
            <span className={`dot ${rendererOk ? 'ok' : 'err'}`} />
            <div>
              <strong>{lang === 'en' ? 'Video Renderer (Remotion + FFmpeg)' : 'Bộ dựng video (Remotion + FFmpeg)'}</strong>
              <p className="quiet-meta">
                {rendererOk
                  ? `${state.health.renderer.browser ?? 'Chromium'} · FFmpeg & FFprobe sẵn sàng`
                  : 'Thiếu Chromium/Chrome hoặc FFmpeg'}
              </p>
            </div>
          </div>
          <div className="health-item">
            <span className="dot ok" />
            <div>
              <strong>{lang === 'en' ? 'Offline Voice Engine (Local TTS)' : 'Giọng đọc cục bộ (Local TTS)'}</strong>
              <p className="quiet-meta">VI: {voiceLabel} · EN: {state.health.voice.en}</p>
            </div>
          </div>
          <div className="health-item">
            <span className={`dot ${state.health.assets.licenseWarnings > 0 ? 'warn' : 'ok'}`} />
            <div>
              <strong>{lang === 'en' ? 'Asset Library & Rights' : 'Tài nguyên & Giấy phép'}</strong>
              <p className="quiet-meta">
                {state.health.assets.total} tài nguyên · {state.health.assets.licenseWarnings} cảnh báo giấy phép
              </p>
            </div>
          </div>
        </div>
      </section>

      {!state.settings.onboarded && (
        <section className="panel accent-border">
          <div className="panel-head">
            <h2>{lang === 'en' ? 'Quick Start Workflow' : 'Quy trình sản xuất 4 bước không cần AI API'}</h2>
            <button className="btn-ghost" onClick={onDismissOnboarding}>
              <IconCheck size={14} /> {lang === 'en' ? 'Hide guide' : 'Đã hiểu'}
            </button>
          </div>
          <div className="steps-grid">
            <div className="step-card" onClick={() => onNavigate('import')}>
              <span className="step-num">01</span>
              <strong>Lấy Bộ mẫu hoặc Nhập kịch bản</strong>
              <p>Sao chép mẫu viết JSON/Markdown cho công cụ AI ngoài của bạn hoặc dán trực tiếp kịch bản có sẵn.</p>
            </div>
            <div className="step-card" onClick={() => onNavigate('assets')}>
              <span className="step-num">02</span>
              <strong>Nhập tài nguyên hình & âm thanh</strong>
              <p>Tải nền cảnh, nhân vật tách nền, nhạc nền hoặc gói ZIP. Gắn nhân vật vào Character Bible.</p>
            </div>
            <div className="step-card" onClick={() => onNavigate('storyboard')}>
              <span className="step-num">03</span>
              <strong>Đạo diễn Storyboard & Phụ đề</strong>
              <p>Chỉnh góc máy 2.5D, biểu cảm, kiểm tra Story QC và vùng an toàn TikTok trước khi dựng.</p>
            </div>
            <div className="step-card" onClick={() => onNavigate('create')}>
              <span className="step-num">04</span>
              <strong>Dựng MP4 & Kiểm tra chất lượng</strong>
              <p>Xuất gói hoàn chỉnh: MP4 9:16, ảnh bìa, contact sheet, SRT/VTT, chú thích & báo cáo QC 4 phần.</p>
            </div>
          </div>
        </section>
      )}

      {/* Recent Episodes */}
      <section className="panel">
        <div className="panel-head">
          <h2>{lang === 'en' ? 'Recent Productions' : 'Tập phim gần đây'}</h2>
          <button className="btn-ghost" onClick={() => onNavigate('films')}>
            <IconFilms size={15} /> {lang === 'en' ? 'View all films' : 'Xem tất cả phim'}
          </button>
        </div>
        {recent.length === 0 ? (
          <div className="empty-state">
            <p>{lang === 'en' ? 'No completed films yet. Import a script or render a sample episode to inspect a full package.' : 'Chưa có phim hoàn thành nào. Hãy nhập kịch bản hoặc dựng thử tập mẫu để xem gói xuất hoàn chỉnh.'}</p>
            <div className="row-actions">
              <button className="btn-primary" onClick={() => onNavigate('import')}>Nhập kịch bản ngay</button>
              <button className="btn-secondary" onClick={() => onNavigate('assets')}>
                <IconAssets size={15} /> Mở thư viện tài nguyên
              </button>
            </div>
          </div>
        ) : (
          <div className="film-grid compact">
            {recent.map(film => (
              <button key={film.id} className="film-card" onClick={() => onOpenFilm(film)}>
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
                    {film.genre ?? 'Mystery'} · {film.resolution ?? (film.request?.preview ? '540x960' : '1080x1920')} · {film.approved ? 'Đã duyệt' : statusLabel(film.status, lang)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
