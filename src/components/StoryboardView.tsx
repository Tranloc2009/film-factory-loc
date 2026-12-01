import React, {useEffect, useState} from 'react';
import {
  actions, emotions, locations, moves, people, props as propNames,
  shots, sounds, transitions
} from '../schema.ts';
import {ScenePreview} from './ScenePreview.tsx';
import {api} from './types.ts';
import type {
  AssetRecord, CharacterBibleEntry, ProductionManifest, ProductionProject,
  Scene, Story, StoryQCResult
} from './types.ts';
import type {UILang} from './i18n.ts';
import {IconAlert, IconCheck, IconClapper} from './Icons.tsx';

interface StoryboardViewProps {
  lang: UILang;
  projects: ProductionProject[];
  selectedProjectId: string | null;
  assets: AssetRecord[];
  characters: CharacterBibleEntry[];
  onSelectProject: (id: string) => void;
  onProjectUpdated: (project: ProductionProject) => void;
  onSendToProduce: (project: ProductionProject) => void;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function StoryboardView({
  lang, projects, selectedProjectId, assets, characters,
  onSelectProject, onProjectUpdated, onSendToProduce, notify,
}: StoryboardViewProps) {
  const project = projects.find(p => p.id === selectedProjectId) ?? projects[0];
  const [draft, setDraft] = useState<ProductionManifest | null>(project?.manifest ?? null);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [showSafeZone, setShowSafeZone] = useState<boolean>(true);
  const [qc, setQc] = useState<StoryQCResult | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(project ? structuredClone(project.manifest) : null);
    setSelectedIdx(0);
  }, [project?.id]);

  useEffect(() => {
    if (!draft) { setQc(null); return; }
    void api<StoryQCResult>('/api/director/analyze', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({story: draft.story, profile: draft.production.profile, manifest: draft}),
    }).then(setQc).catch(() => {});
  }, [draft]);

  if (!project || !draft) {
    return (
      <div className="view-stack">
        <header className="view-header">
          <div>
            <h1 className="view-title">{lang === 'en' ? 'Storyboard Editor' : 'Kịch bản cảnh (Storyboard)'}</h1>
            <p className="view-sub">Chọn hoặc nhập một dự án kịch bản để chỉnh sửa từng cảnh, góc máy 2.5D và tài nguyên.</p>
          </div>
        </header>
        <section className="panel empty-state">
          <p>Chưa có dự án kịch bản nào trong không gian làm việc. Hãy vào mục <strong>Nhập kịch bản</strong> để tạo dự án đầu tiên.</p>
        </section>
      </div>
    );
  }

  const scenes = draft.story.scenes;
  const safeIdx = Math.min(selectedIdx, Math.max(0, scenes.length - 1));
  const scene = scenes[safeIdx];
  const comp = draft.production.scenes.find(c => c.sceneId === scene.id);
  const bgAssets = assets.filter(a => ['background', 'overlay', 'foreground'].includes(a.category));
  const charAssets = assets.filter(a => ['character', 'character-expression', 'character-pose'].includes(a.category));

  function updateScene(patch: Partial<Scene>) {
    if (!draft) return;
    const nextScenes = draft.story.scenes.map((s, i) => (i === safeIdx ? {...s, ...patch} : s));
    setDraft({...draft, story: {...draft.story, scenes: nextScenes}});
  }

  function updateComp(patch: Record<string, unknown>) {
    if (!draft) return;
    const exists = draft.production.scenes.some(c => c.sceneId === scene.id);
    const nextComps = exists
      ? draft.production.scenes.map(c => (c.sceneId === scene.id ? {...c, ...patch} : c))
      : [...draft.production.scenes, {sceneId: scene.id, ...patch} as ProductionManifest['production']['scenes'][number]];
    setDraft({...draft, production: {...draft.production, scenes: nextComps}});
  }

  async function handleBalanceShots() {
    if (!draft) return;
    try {
      const res = await api<{story: Story}>('/api/director/balance', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({story: draft.story}),
      });
      setDraft({...draft, story: res.story});
      notify('Đã cân bằng góc máy và chuyển động camera (giữ nguyên 100% nội dung lời thoại).');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    }
  }

  async function handleSave() {
    if (!draft || !project) return;
    setSaving(true);
    try {
      const saved = await api<ProductionProject>('/api/projects', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          id: project.id,
          name: draft.story.title,
          sourceFormat: project.sourceFormat,
          manifest: draft,
        }),
      });
      onProjectUpdated(saved);
      notify('Đã lưu thay đổi Storyboard.');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setSaving(false);
    }
  }

  function resolveBgUrl(sceneId: string): string | undefined {
    const c = draft?.production.scenes.find(x => x.sceneId === sceneId);
    return c?.backgroundAssetId ? `/api/assets/${c.backgroundAssetId}/file` : undefined;
  }

  function resolveCutouts(s: Scene): Record<string, string> {
    const c = draft?.production.scenes.find(x => x.sceneId === s.id);
    const out: Record<string, string> = {};
    for (const actor of s.actors) {
      const bible = characters.find(ch => ch.id === actor.id);
      const id = c?.characterAssets?.[actor.id] ?? bible?.expressionAssets?.[actor.expression] ?? bible?.frontAssetId;
      if (id) out[actor.id] = `/api/assets/${id}/file`;
    }
    return out;
  }

  const twistScenes = new Set(draft.story.twists.map(tw => tw.scene));
  const clueScenes = new Set(draft.story.twists.flatMap(tw => tw.clueScenes));

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1 className="view-title">{lang === 'en' ? 'Storyboard & Scene Director' : 'Kịch bản cảnh (Storyboard)'}</h1>
          <p className="view-sub">
            {draft.story.title} · {scenes.length} cảnh · {scenes.reduce((n, s) => n + s.seconds, 0).toFixed(1)}s ước tính
          </p>
        </div>
        <div className="header-actions">
          <select value={project.id} onChange={e => onSelectProject(e.target.value)} className="header-select">
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className="btn-secondary" onClick={() => void handleBalanceShots()}>Cân bằng góc máy</button>
          <button className="btn-secondary" disabled={saving} onClick={() => void handleSave()}>
            <IconCheck size={15} /> {saving ? 'Đang lưu...' : 'Lưu Storyboard'}
          </button>
          <button className="btn-primary" onClick={() => { void handleSave().then(() => onSendToProduce({...project, manifest: draft})); }}>
            <IconClapper size={15} /> Dựng phim
          </button>
        </div>
      </header>

      {/* Director QC Strip */}
      {qc && (
        <section className={`notice ${qc.pass ? 'info' : 'warn'}`}>
          <div className="panel-head">
            <strong>
              <IconAlert size={15} /> Đạo diễn & Kiểm tra cấu trúc: {qc.pass ? 'Đạt chuẩn cơ bản' : 'Có lỗi cấu trúc cần sửa'} · {qc.totalEstimatedSeconds}s (gợi ý {qc.profileRange.min}–{qc.profileRange.max}s)
            </strong>
            <span className="quiet-meta">{qc.findings.length} ghi chú</span>
          </div>
          {qc.findings.length > 0 && (
            <ul className="qc-list">
              {qc.findings.slice(0, 5).map((f, i) => (
                <li key={i}><strong>[{f.severity.toUpperCase()}]</strong> {f.message}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Visual Scene Strip */}
      <section className="storyboard-strip">
        {scenes.map((s, idx) => {
          const hasBg = Boolean(draft.production.scenes.find(c => c.sceneId === s.id)?.backgroundAssetId);
          return (
            <button
              key={s.id}
              className={`sb-card ${idx === safeIdx ? 'active' : ''}`}
              onClick={() => setSelectedIdx(idx)}
            >
              <div className="sb-thumb-wrap">
                <ScenePreview
                  scene={s}
                  style={draft.story.style}
                  backgroundUrl={resolveBgUrl(s.id)}
                  characterCutouts={resolveCutouts(s)}
                  compact
                />
                <span className="thumb-time tabular">{s.seconds}s</span>
              </div>
              <div className="sb-card-info">
                <strong>#{idx + 1} · {s.id}</strong>
                <span className="quiet-meta">
                  {s.beat} · {s.shot} · {hasBg ? 'Ảnh riêng' : s.location}
                  {twistScenes.has(s.id) ? ' · TWIST' : clueScenes.has(s.id) ? ' · Manh mối' : ''}
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {/* Scene Inspector */}
      <div className="inspector-layout">
        <section className="panel preview-col">
          <div className="panel-head">
            <strong>Xem trước cảnh #{safeIdx + 1} ({scene.id})</strong>
            <label className="checkbox-row">
              <input type="checkbox" checked={showSafeZone} onChange={e => setShowSafeZone(e.target.checked)} />
              <span>Vùng an toàn TikTok</span>
            </label>
          </div>
          <ScenePreview
            scene={scene}
            style={draft.story.style}
            backgroundUrl={resolveBgUrl(scene.id)}
            characterCutouts={resolveCutouts(scene)}
            subtitleConfig={draft.production.subtitles}
            showSafeZone={showSafeZone}
          />
          <p className="quiet-meta center-text">
            Góc máy: {scene.shot} · Chuyển động: {scene.move} · Ánh sáng: {scene.light} · Chuyển cảnh: {scene.transition}
          </p>
        </section>

        <section className="panel">
          <h2>Biên tập chi tiết cảnh {scene.id}</h2>
          <div className="form-grid cols-3">
            <label className="field">
              <span>Thời lượng (giây)</span>
              <input
                type="number"
                min={1.5}
                max={24}
                step={0.5}
                value={scene.seconds}
                onChange={e => updateScene({seconds: Math.max(1.5, Math.min(24, Number(e.target.value) || 4))})}
              />
            </label>
            <label className="field">
              <span>Nhịp truyện (Beat)</span>
              <select value={scene.beat} onChange={e => updateScene({beat: e.target.value as Scene['beat']})}>
                <option value="hook">hook</option>
                <option value="setup">setup</option>
                <option value="escalation">escalation</option>
                <option value="reveal">reveal</option>
                <option value="ending">ending</option>
              </select>
            </label>
            <label className="field">
              <span>Bối cảnh mặc định</span>
              <select value={scene.location} onChange={e => updateScene({location: e.target.value as Scene['location']})}>
                {locations.map(l => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Góc máy (Shot)</span>
              <select value={scene.shot} onChange={e => updateScene({shot: e.target.value as Scene['shot']})}>
                {shots.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Chuyển động camera</span>
              <select value={scene.move} onChange={e => updateScene({move: e.target.value as Scene['move']})}>
                {moves.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Chuyển cảnh</span>
              <select value={scene.transition} onChange={e => updateScene({transition: e.target.value as Scene['transition']})}>
                {transitions.map(tr => <option key={tr} value={tr}>{tr}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Ánh sáng</span>
              <select value={scene.light} onChange={e => updateScene({light: e.target.value as Scene['light']})}>
                {['night', 'day', 'neon', 'flicker', 'window', 'phone'].map(l => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Thời tiết</span>
              <select value={scene.weather} onChange={e => updateScene({weather: e.target.value as Scene['weather']})}>
                {['clear', 'rain', 'fog'].map(w => <option key={w} value={w}>{w}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Nhạc nền cảnh</span>
              <select value={scene.music} onChange={e => updateScene({music: e.target.value as Scene['music']})}>
                <option value="tense">tense (căng thẳng)</option>
                <option value="soft">soft (nhẹ nhàng)</option>
                <option value="none">none (tắt nhạc)</option>
              </select>
            </label>
          </div>

          <div className="form-grid cols-2">
            <label className="field">
              <span>Ảnh nền nhập riêng cho cảnh này</span>
              <select
                value={comp?.backgroundAssetId ?? ''}
                onChange={e => updateComp({backgroundAssetId: e.target.value || null})}
              >
                <option value="">Không dùng (dùng SVG / Environment Library)</option>
                {bgAssets.map(a => <option key={a.id} value={a.id}>{a.name} ({a.category})</option>)}
              </select>
            </label>
            <label className="field">
              <span>Khoảng dừng kịch tính đầu cảnh (ms)</span>
              <input
                type="number"
                min={0}
                max={2000}
                step={100}
                value={comp?.suspensePauseMs ?? 0}
                onChange={e => updateComp({suspensePauseMs: Math.max(0, Math.min(2000, Number(e.target.value) || 0))})}
              />
            </label>
          </div>

          <label className="field">
            <span>Mô tả hình ảnh cảnh (Visual direction)</span>
            <input value={scene.visual} onChange={e => updateScene({visual: e.target.value})} />
          </label>
          <label className="field">
            <span>Lời kể (Narration)</span>
            <textarea rows={3} value={scene.narration} onChange={e => updateScene({narration: e.target.value})} />
          </label>
          <label className="field">
            <span>Ghi đè phụ đề (để trống để tự đồng bộ từ lời kể)</span>
            <input
              value={scene.subtitle ?? ''}
              onChange={e => updateScene({subtitle: e.target.value.trim() ? e.target.value : undefined})}
              placeholder="Tùy chọn..."
            />
          </label>

          {/* Primary Actor Editor */}
          {scene.actors[0] && (
            <div className="sub-panel">
              <h3>Nhân vật chính trong cảnh</h3>
              <div className="form-grid cols-4">
                <label className="field">
                  <span>Nhân vật</span>
                  <select
                    value={scene.actors[0].id}
                    onChange={e => {
                      const next = [...scene.actors];
                      next[0] = {...next[0], id: e.target.value as Scene['actors'][number]['id']};
                      updateScene({actors: next});
                    }}
                  >
                    {people.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Hành động</span>
                  <select
                    value={scene.actors[0].action}
                    onChange={e => {
                      const next = [...scene.actors];
                      next[0] = {...next[0], action: e.target.value as Scene['actors'][number]['action']};
                      updateScene({actors: next});
                    }}
                  >
                    {actions.map(a => <option key={a} value={a}>{a}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Biểu cảm</span>
                  <select
                    value={scene.actors[0].expression}
                    onChange={e => {
                      const next = [...scene.actors];
                      next[0] = {...next[0], expression: e.target.value as Scene['actors'][number]['expression']};
                      updateScene({actors: next});
                    }}
                  >
                    {emotions.map(em => <option key={em} value={em}>{em}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Ảnh tách nền nhân vật (Cutout)</span>
                  <select
                    value={comp?.characterAssets?.[scene.actors[0].id] ?? ''}
                    onChange={e => {
                      const nextMap = {...(comp?.characterAssets ?? {})};
                      if (e.target.value) nextMap[scene.actors[0].id] = e.target.value;
                      else delete nextMap[scene.actors[0].id];
                      updateComp({characterAssets: nextMap});
                    }}
                  >
                    <option value="">Dùng Rig 2D / Character Bible</option>
                    {charAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
              </div>
            </div>
          )}

          {/* Props & SFX quick toggles */}
          <div className="form-grid cols-2">
            <label className="field">
              <span>Đạo cụ chính</span>
              <select
                value={scene.props[0]?.id ?? ''}
                onChange={e => {
                  const val = e.target.value as Scene['props'][number]['id'] | '';
                  updateScene({props: val ? [{id: val, x: 360, y: 490}] : []});
                }}
              >
                <option value="">Không có</option>
                {propNames.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Hiệu ứng âm thanh (SFX)</span>
              <select
                value={scene.sounds[0] ?? ''}
                onChange={e => {
                  const val = e.target.value as Scene['sounds'][number] | '';
                  updateScene({sounds: val ? [val] : []});
                }}
              >
                <option value="">Không có</option>
                {sounds.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>
        </section>
      </div>
    </div>
  );
}
