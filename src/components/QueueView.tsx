import React from 'react';
import {api, formatSeconds} from './types.ts';
import type {JobSummary} from './types.ts';
import {statusLabel, type UILang} from './i18n.ts';
import {IconPause, IconPlay} from './Icons.tsx';

interface QueueViewProps {
  lang: UILang;
  paused: boolean;
  jobs: JobSummary[];
  onRefresh: () => void;
  onOpenFilm: (job: JobSummary) => void;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}

const pipelineStages = ['validating', 'planning', 'assets', 'audio', 'animation', 'rendering', 'quality', 'completed'];

export function QueueView({lang, paused, jobs, onRefresh, onOpenFilm, notify}: QueueViewProps) {
  const ordered = [...jobs].reverse();

  async function togglePause() {
    try {
      await api('/api/pause', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({paused: !paused}),
      });
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    }
  }

  async function doAction(id: string, action: 'cancel' | 'retry' | 'skip') {
    try {
      await api(`/api/jobs/${id}/action`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action}),
      });
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    }
  }

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1 className="view-title">{lang === 'en' ? 'Sequential Render Queue' : 'Hàng đợi dựng tuần tự'}</h1>
          <p className="view-sub">
            Mỗi tập phim chạy lần lượt theo checkpoint để đảm bảo ổn định CPU/RAM, tái sử dụng WAV khi chỉ sửa phụ đề hoặc hình ảnh.
          </p>
        </div>
        <button className={paused ? 'btn-primary' : 'btn-secondary'} onClick={() => void togglePause()}>
          {paused ? <><IconPlay size={15} /> Tiếp tục hàng đợi</> : <><IconPause size={15} /> Tạm dừng hàng đợi</>}
        </button>
      </header>

      {ordered.length === 0 ? (
        <section className="panel empty-state">
          <p>Hàng đợi đang trống. Vào <strong>Tạo phim mới</strong> để xếp tác vụ dựng đầu tiên.</p>
        </section>
      ) : (
        <div className="queue-list">
          {ordered.map(job => {
            const isRunning = !['queued', 'paused', 'completed', 'failed', 'canceled', 'skipped'].includes(job.status);
            const stageIdx = pipelineStages.indexOf(job.stage ?? job.status);
            return (
              <article key={job.id} className="panel queue-card">
                <div className="panel-head">
                  <div>
                    <strong>{job.title ?? job.episodeId}</strong>
                    <div className="quiet-meta">
                      {job.episodeId} · {job.resolution ?? (job.request?.preview ? '540x960' : '1080x1920')} · {job.fps ?? 30} FPS · {job.visualMode ?? 'hybrid'} · {formatSeconds(job.duration)}
                      {job.renderSeconds ? ` · Dựng ${job.renderSeconds}s` : ''}
                    </div>
                  </div>
                  <div className="row-actions">
                    <span className={`status-text st-${job.status}`}>{statusLabel(job.status, lang)}</span>
                    {job.status === 'completed' && (
                      <button className="btn-primary" onClick={() => onOpenFilm(job)}>Mở kiểm duyệt</button>
                    )}
                    {['queued', 'paused'].includes(job.status) || isRunning ? (
                      <button className="btn-secondary" onClick={() => void doAction(job.id, 'cancel')}>Hủy</button>
                    ) : null}
                    {['failed', 'canceled', 'skipped'].includes(job.status) && (
                      <button className="btn-secondary" onClick={() => void doAction(job.id, 'retry')}>Thử lại</button>
                    )}
                    {job.status === 'failed' && (
                      <button className="btn-ghost" onClick={() => void doAction(job.id, 'skip')}>Bỏ qua</button>
                    )}
                  </div>
                </div>

                {/* Stage progress */}
                <div className="stage-track">
                  {pipelineStages.map((st, idx) => (
                    <div
                      key={st}
                      className={`stage-step ${idx < stageIdx || job.status === 'completed' ? 'done' : idx === stageIdx && isRunning ? 'active' : ''}`}
                    >
                      {statusLabel(st, lang)}
                    </div>
                  ))}
                </div>

                {typeof job.progress === 'number' && isRunning && (
                  <div className="progress-bar">
                    <div className="progress-fill" style={{width: `${job.progress}%`}} />
                  </div>
                )}

                {job.error && <div className="notice err">{job.error}</div>}

                {job.logs && job.logs.length > 0 && (
                  <details className="log-box">
                    <summary>Nhật ký công đoạn ({job.logs.length})</summary>
                    <ul>
                      {job.logs.slice(-8).map((l, i) => (
                        <li key={i}>
                          <span className="mono">{l.time.slice(11, 19)}</span> · {l.text}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
