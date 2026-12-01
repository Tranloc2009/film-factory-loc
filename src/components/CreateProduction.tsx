import React, {useState} from 'react';
import {profileGuidelines} from '../schema.ts';
import {api} from './types.ts';
import type {ProductionProfile, ProductionProject, Story, VisualMode} from './types.ts';
import type {UILang} from './i18n.ts';
import {IconClapper, IconShield} from './Icons.tsx';

interface CreateProductionProps {
  lang: UILang;
  projects: ProductionProject[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onJobQueued: () => void;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function CreateProduction({
  lang, projects, selectedProjectId, onSelectProject, onJobQueued, notify,
}: CreateProductionProps) {
  const [sourceMode, setSourceMode] = useState<'project' | 'sample'>(projects.length ? 'project' : 'sample');
  const [sampleId, setSampleId] = useState<'tomorrow' | 'station'>('tomorrow');
  const [profile, setProfile] = useState<ProductionProfile>('tiktok-discovery');
  const [visualMode, setVisualMode] = useState<VisualMode>('hybrid');
  const [voice, setVoice] = useState<Story['voice']>('narrator');
  const [subtitleStyle, setSubtitleStyle] = useState<Story['subtitleStyle']>('cinematic');
  const [qualityPreset, setQualityPreset] = useState<'preview' | 'standard' | 'archival'>('standard');
  const [fps, setFps] = useState<30 | 60>(30);
  const [usesExternalAi, setUsesExternalAi] = useState(false);
  const [disclosureAck, setDisclosureAck] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const activeProject = projects.find(p => p.id === selectedProjectId) ?? projects[0];
  const guide = profileGuidelines[profile];

  async function produce() {
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        mode: sourceMode === 'project' && activeProject ? 'import' : 'sample',
        source: sampleId,
        profile,
        visualMode,
        voice,
        subtitleStyle,
        qualityPreset,
        preview: qualityPreset === 'preview',
        fps,
      };
      if (sourceMode === 'project' && activeProject) {
        const nextManifest = {
          ...activeProject.manifest,
          story: {...activeProject.manifest.story, voice, subtitleStyle},
          production: {
            ...activeProject.manifest.production,
            profile,
            visualMode,
            fps,
            qualityPreset,
            subtitles: {...activeProject.manifest.production.subtitles, style: subtitleStyle},
            disclosure: {
              ...activeProject.manifest.production.disclosure,
              usesExternalAiAssets: usesExternalAi,
              usesSyntheticVoice: true,
              aiDisclosureConfirmed: disclosureAck,
            },
          },
        };
        payload.manifest = nextManifest;
        payload.projectId = activeProject.id;
      }
      await api('/api/jobs', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      notify('Đã đưa tập phim vào hàng đợi sản xuất tuần tự.');
      onJobQueued();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1 className="view-title">{lang === 'en' ? 'Create Production' : 'Tạo phim mới'}</h1>
          <p className="view-sub">
            {lang === 'en'
              ? 'Select a saved script project or built-in sample, pick visual mode and TikTok output profile, then queue an offline render.'
              : 'Chọn dự án kịch bản đã nhập hoặc phim mẫu có sẵn, chọn chế độ hình ảnh 2.5D và hồ sơ xuất TikTok, sau đó bắt đầu dựng offline.'}
          </p>
        </div>
      </header>

      <div className="two-col-layout">
        <div className="view-stack">
          <section className="panel">
            <h2>1. Nguồn kịch bản</h2>
            <div className="seg-control">
              <button className={sourceMode === 'project' ? 'active' : ''} onClick={() => setSourceMode('project')}>
                Dự án đã lưu ({projects.length})
              </button>
              <button className={sourceMode === 'sample' ? 'active' : ''} onClick={() => setSourceMode('sample')}>
                Kịch bản mẫu có sẵn (2)
              </button>
            </div>

            {sourceMode === 'project' ? (
              projects.length === 0 ? (
                <div className="notice info">
                  Chưa có dự án kịch bản nào. Hãy vào mục <strong>Nhập kịch bản</strong> để nhập tệp JSON/Markdown/TXT/ZIP hoặc chọn <strong>Kịch bản mẫu có sẵn</strong>.
                </div>
              ) : (
                <label className="field">
                  <span>Chọn dự án sản xuất</span>
                  <select
                    value={activeProject?.id ?? ''}
                    onChange={e => onSelectProject(e.target.value)}
                  >
                    {projects.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.manifest.story.scenes.length} cảnh · {p.manifest.story.language.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </label>
              )
            ) : (
              <div className="option-cards cols-2">
                <button
                  className={`option-card ${sampleId === 'tomorrow' ? 'active' : ''}`}
                  onClick={() => setSampleId('tomorrow')}
                >
                  <strong>Tin nhắn từ ngày mai</strong>
                  <span className="quiet-meta">Tiếng Việt · Mystery · 6 cảnh · 2 cú twist</span>
                </button>
                <button
                  className={`option-card ${sampleId === 'station' ? 'active' : ''}`}
                  onClick={() => setSampleId('station')}
                >
                  <strong>The 11:47 Platform</strong>
                  <span className="quiet-meta">English · Time Travel · 6 cảnh · 2 twists</span>
                </button>
              </div>
            )}
          </section>

          <section className="panel">
            <h2>2. Hồ sơ TikTok & Chế độ hình ảnh</h2>
            <div className="option-cards cols-2">
              {(['tiktok-discovery', 'tiktok-story', 'creator-rewards', 'serialized-mystery'] as ProductionProfile[]).map(p => {
                const g = profileGuidelines[p];
                return (
                  <button
                    key={p}
                    className={`option-card ${profile === p ? 'active' : ''}`}
                    onClick={() => setProfile(p)}
                  >
                    <strong>{lang === 'en' ? g.nameEn : g.nameVi}</strong>
                    <span className="quiet-meta">{lang === 'en' ? g.summaryEn : g.summaryVi}</span>
                  </button>
                );
              })}
            </div>
            {guide.noteVi && <div className="notice info">{guide.noteVi}</div>}

            <div className="form-grid cols-2">
              <label className="field">
                <span>Chế độ hình ảnh (Visual Mode)</span>
                <select value={visualMode} onChange={e => setVisualMode(e.target.value as VisualMode)}>
                  <option value="hybrid">Hybrid 2.5D + Nhân vật (Khuyên dùng)</option>
                  <option value="cinematic-25d">2.5D Đa lớp Parallax (Cinematic 2.5D)</option>
                  <option value="artwork">Ảnh cảnh nhập (Imported Artwork)</option>
                  <option value="procedural">Hoạt hình SVG tự dựng (Procedural)</option>
                </select>
              </label>
              <label className="field">
                <span>Giọng đọc cục bộ</span>
                <select value={voice} onChange={e => setVoice(e.target.value as Story['voice'])}>
                  <option value="narrator">Người kể (Narrator)</option>
                  <option value="bright">Giọng sáng (Bright)</option>
                  <option value="low">Giọng trầm (Low)</option>
                </select>
              </label>
              <label className="field">
                <span>Phong cách phụ đề TikTok</span>
                <select value={subtitleStyle} onChange={e => setSubtitleStyle(e.target.value as Story['subtitleStyle'])}>
                  <option value="cinematic">Cinematic Story</option>
                  <option value="minimal">Clean Minimal</option>
                  <option value="karaoke">Karaoke Highlight</option>
                  <option value="bold">Bold High-Contrast</option>
                  <option value="kinetic">Kinetic Emphasis</option>
                  <option value="dialogue">Dialogue Speaker Focus</option>
                </select>
              </label>
              <label className="field">
                <span>Chất lượng & Tốc độ khung hình</span>
                <div className="inline-pair">
                  <select value={qualityPreset} onChange={e => setQualityPreset(e.target.value as 'preview' | 'standard' | 'archival')}>
                    <option value="preview">Xem nhanh (540×960)</option>
                    <option value="standard">Chuẩn TikTok (1080×1920)</option>
                    <option value="archival">Chất lượng cao (CRF 16)</option>
                  </select>
                  <select value={fps} onChange={e => setFps(Number(e.target.value) as 30 | 60)}>
                    <option value={30}>30 FPS</option>
                    <option value={60}>60 FPS</option>
                  </select>
                </div>
              </label>
            </div>
          </section>
        </div>

        <aside className="view-stack">
          <section className="panel sticky-summary">
            <h2>Tóm tắt xuất bản</h2>
            <dl className="summary-list">
              <div><dt>Nguồn</dt><dd>{sourceMode === 'project' && activeProject ? activeProject.name : sampleId === 'tomorrow' ? 'Tin nhắn từ ngày mai' : 'The 11:47 Platform'}</dd></div>
              <div><dt>Khung hình</dt><dd>{qualityPreset === 'preview' ? '540 × 960 (9:16)' : '1080 × 1920 (9:16)'} · {fps} FPS</dd></div>
              <div><dt>Định dạng</dt><dd>MP4 (H.264 yuv420p) · AAC 48 kHz</dd></div>
              <div><dt>Chế độ hình</dt><dd>{visualMode}</dd></div>
              <div><dt>Hồ sơ</dt><dd>{guide.nameVi}</dd></div>
              <div><dt>Gói xuất kèm</dt><dd>Cover, Contact Sheet, SRT/VTT, Caption, QC 4 phần</dd></div>
            </dl>

            <div className="disclosure-box">
              <div className="quiet-meta"><IconShield size={14} /> Nhắc công bố & quyền tài nguyên</div>
              <label className="checkbox-row">
                <input type="checkbox" checked={usesExternalAi} onChange={e => setUsesExternalAi(e.target.checked)} />
                <span>Tập phim có sử dụng hình ảnh/tài nguyên tạo bởi công cụ AI ngoài</span>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={disclosureAck} onChange={e => setDisclosureAck(e.target.checked)} />
                <span>Tôi sẽ tự kiểm tra nhãn công bố AI và bản quyền trước khi đăng TikTok</span>
              </label>
            </div>

            <button
              className="btn-primary btn-lg"
              disabled={submitting || (sourceMode === 'project' && !activeProject)}
              onClick={() => void produce()}
            >
              <IconClapper size={18} />
              {submitting ? 'Đang xếp hàng đợi...' : 'DỰNG PHIM (PRODUCE FILM)'}
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}
