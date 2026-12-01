import React, {useEffect, useState} from 'react';
import {people, profiles, subtitleStyles} from '../schema.ts';
import {ScenePreview} from './ScenePreview.tsx';
import {api} from './types.ts';
import type {AssetRecord, ProductionManifest, ProductionProject, StudioHealth} from './types.ts';
import type {UILang} from './i18n.ts';
import {IconCheck} from './Icons.tsx';

interface AudioStudioViewProps {
  lang: UILang;
  health: StudioHealth;
  projects: ProductionProject[];
  selectedProjectId: string | null;
  assets: AssetRecord[];
  onSelectProject: (id: string) => void;
  onProjectUpdated: (p: ProductionProject) => void;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function AudioStudioView({
  lang, health, projects, selectedProjectId, assets, onSelectProject, onProjectUpdated, notify,
}: AudioStudioViewProps) {
  const project = projects.find(p => p.id === selectedProjectId) ?? projects[0];
  const [draft, setDraft] = useState<ProductionManifest | null>(project ? structuredClone(project.manifest) : null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(project ? structuredClone(project.manifest) : null);
  }, [project?.id]);

  const audioAssets = assets.filter(a => ['music', 'voice', 'sfx'].includes(a.category) || a.mime.startsWith('audio/'));

  async function save() {
    if (!project || !draft) return;
    setSaving(true);
    try {
      const saved = await api<ProductionProject>('/api/projects', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          id: project.id,
          name: project.name,
          sourceFormat: project.sourceFormat,
          manifest: draft,
        }),
      });
      onProjectUpdated(saved);
      notify('Đã lưu cấu hình âm thanh, trộn nhạc và phụ đề.');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1 className="view-title">{lang === 'en' ? 'Audio Studio & Subtitle Designer' : 'Phòng thu âm thanh & Thiết kế phụ đề'}</h1>
          <p className="view-sub">
            Giọng đọc cục bộ ưu tiên offline (Piper Neural / eSpeak NG), trộn nhạc nền, auto-ducking và căn vùng an toàn phụ đề TikTok.
          </p>
        </div>
        {project && draft && (
          <div className="header-actions">
            <select value={project.id} onChange={e => onSelectProject(e.target.value)} className="header-select">
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button className="btn-primary" disabled={saving} onClick={() => void save()}>
              <IconCheck size={15} /> {saving ? 'Đang lưu...' : 'Lưu cài đặt phòng thu'}
            </button>
          </div>
        )}
      </header>

      <section className="panel">
        <div className="panel-head">
          <h2>Động cơ giọng đọc cục bộ (Offline-First TTS)</h2>
          <span className="quiet-meta">
            Tiếng Việt: <strong>{health.voice.viDetail ?? health.voice.vi}</strong> · Tiếng Anh: <strong>{health.voice.enDetail ?? health.voice.en}</strong>
          </span>
        </div>
        <p className="quiet-meta">
          Studio mặc định sử dụng giọng cục bộ (Piper nếu đã cài, hoặc eSpeak NG tích hợp) và không tự mở kết nối mạng. Bạn cũng có thể gắn tệp WAV/MP3/M4A/OGG thu âm thật cho từng cảnh bên dưới.
        </p>
      </section>

      {!project || !draft ? (
        <section className="panel empty-state">
          <p>Hãy nhập ít nhất một dự án kịch bản để tùy chỉnh mixer âm thanh và vị trí phụ đề cho dự án đó.</p>
        </section>
      ) : (
        <div className="two-col-layout">
          <div className="view-stack">
            <section className="panel">
              <h2>Mixer âm thanh & Tự động hạ nhạc (Auto-Ducking)</h2>
              <div className="form-grid cols-2">
                <label className="field">
                  <span>Nhạc nền nhập từ Thư viện tài nguyên</span>
                  <select
                    value={draft.production.audio.musicAssetId ?? ''}
                    onChange={e => setDraft({
                      ...draft,
                      production: {...draft.production, audio: {...draft.production.audio, musicAssetId: e.target.value || null}},
                    })}
                  >
                    <option value="">Dùng nhạc nền tổng hợp mặc định</option>
                    {audioAssets.map(a => <option key={a.id} value={a.id}>{a.name} ({a.ext})</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Giọng người kể chính (Narrator)</span>
                  <select
                    value={draft.story.voice}
                    onChange={e => setDraft({...draft, story: {...draft.story, voice: e.target.value as 'narrator' | 'bright' | 'low'}})}
                  >
                    {profiles.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
              </div>

              <div className="slider-grid">
                {[
                  {key: 'narrationGain', label: 'Âm lượng lời kể', min: 0, max: 1.8, step: 0.05},
                  {key: 'dialogueGain', label: 'Âm lượng lời thoại', min: 0, max: 1.8, step: 0.05},
                  {key: 'musicGain', label: 'Âm lượng nhạc nền', min: 0, max: 1.8, step: 0.05},
                  {key: 'sfxGain', label: 'Âm lượng hiệu ứng SFX', min: 0, max: 1.8, step: 0.05},
                  {key: 'duckingStrength', label: 'Độ nén nhạc khi có giọng nói (Ducking)', min: 0, max: 0.92, step: 0.02},
                ].map(item => {
                  const val = draft.production.audio[item.key as keyof typeof draft.production.audio] as number;
                  return (
                    <label key={item.key} className="slider-row">
                      <span>{item.label}</span>
                      <input
                        type="range"
                        min={item.min}
                        max={item.max}
                        step={item.step}
                        value={val}
                        onChange={e => setDraft({
                          ...draft,
                          production: {
                            ...draft.production,
                            audio: {...draft.production.audio, [item.key]: Number(e.target.value)},
                          },
                        })}
                      />
                      <strong className="tabular">{Math.round(val * 100)}%</strong>
                    </label>
                  );
                })}
              </div>
            </section>

            <section className="panel">
              <h2>Giọng đọc đa nhân vật (Multi-Speaker)</h2>
              <div className="speaker-grid">
                {people.map(person => {
                  const cur = draft.production.audio.characterVoices[person] ?? {voiceProfile: 'narrator', volume: 1, rate: 1, delayMs: 0};
                  return (
                    <div key={person} className="speaker-row">
                      <strong>{person}</strong>
                      <select
                        value={cur.voiceProfile}
                        onChange={e => setDraft({
                          ...draft,
                          production: {
                            ...draft.production,
                            audio: {
                              ...draft.production.audio,
                              characterVoices: {
                                ...draft.production.audio.characterVoices,
                                [person]: {...cur, voiceProfile: e.target.value as 'narrator' | 'bright' | 'low'},
                              },
                            },
                          },
                        })}
                      >
                        {profiles.map(p => <option key={p} value={p}>{p}</option>)}
                      </select>
                      <label className="inline-num">
                        <span>Tốc độ</span>
                        <input
                          type="number"
                          min={0.75}
                          max={1.35}
                          step={0.05}
                          value={cur.rate}
                          onChange={e => setDraft({
                            ...draft,
                            production: {
                              ...draft.production,
                              audio: {
                                ...draft.production.audio,
                                characterVoices: {
                                  ...draft.production.audio.characterVoices,
                                  [person]: {...cur, rate: Math.max(0.75, Math.min(1.35, Number(e.target.value) || 1))},
                                },
                              },
                            },
                          })}
                        />
                      </label>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="panel">
              <h2>Gắn tệp giọng thu âm riêng cho từng cảnh (WAV/MP3/M4A/OGG)</h2>
              <div className="scene-asset-bind-grid">
                {draft.story.scenes.map((scene, idx) => {
                  const comp = draft.production.scenes.find(c => c.sceneId === scene.id);
                  return (
                    <div key={scene.id} className="bind-row">
                      <div>
                        <strong>#{idx + 1} · {scene.id}</strong>
                        <div className="quiet-meta">{scene.narration.slice(0, 64)}</div>
                      </div>
                      <select
                        value={comp?.voiceAssetId ?? ''}
                        onChange={e => {
                          const nextComps = draft.production.scenes.map(c =>
                            c.sceneId === scene.id ? {...c, voiceAssetId: e.target.value || null} : c,
                          );
                          setDraft({...draft, production: {...draft.production, scenes: nextComps}});
                        }}
                      >
                        <option value="">Tự tạo bằng Local TTS</option>
                        {audioAssets.map(a => <option key={a.id} value={a.id}>{a.name} ({a.ext})</option>)}
                      </select>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          <aside className="panel preview-col">
            <h2>Thiết kế phụ đề & Vùng an toàn TikTok</h2>
            <div className="form-grid cols-2">
              <label className="field">
                <span>Kiểu phụ đề (6 mẫu)</span>
                <select
                  value={draft.production.subtitles.style}
                  onChange={e => {
                    const style = e.target.value as typeof subtitleStyles[number];
                    setDraft({
                      ...draft,
                      story: {...draft.story, subtitleStyle: style},
                      production: {...draft.production, subtitles: {...draft.production.subtitles, style}},
                    });
                  }}
                >
                  {subtitleStyles.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Ký tự tối đa / dòng</span>
                <input
                  type="number"
                  min={18}
                  max={40}
                  value={draft.production.subtitles.maxCharsPerLine}
                  onChange={e => setDraft({
                    ...draft,
                    production: {
                      ...draft.production,
                      subtitles: {...draft.production.subtitles, maxCharsPerLine: Math.max(18, Math.min(40, Number(e.target.value) || 30))},
                    },
                  })}
                />
              </label>
            </div>
            <label className="slider-row">
              <span>Vị trí dọc Y (vùng an toàn: 560–785)</span>
              <input
                type="range"
                min={560}
                max={785}
                value={draft.production.subtitles.verticalPosition}
                onChange={e => setDraft({
                  ...draft,
                  production: {
                    ...draft.production,
                    subtitles: {...draft.production.subtitles, verticalPosition: Number(e.target.value)},
                  },
                })}
              />
              <strong className="tabular">{draft.production.subtitles.verticalPosition}px</strong>
            </label>
            <ScenePreview
              scene={draft.story.scenes[0]}
              style={draft.story.style}
              subtitleConfig={draft.production.subtitles}
              showSafeZone={true}
            />
          </aside>
        </div>
      )}
    </div>
  );
}
