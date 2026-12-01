import React, {useEffect, useState} from 'react';
import {api} from './types.ts';
import type {
  AssetRecord, ImportErrorDetail, ImportWarning, ProductionManifest,
  ProductionProfile, ProductionProject, ScriptFormat, Story, ToolkitBundle
} from './types.ts';
import type {UILang} from './i18n.ts';
import {IconAlert, IconCheck, IconCopy, IconDownload, IconUpload} from './Icons.tsx';

interface ImportWizardProps {
  lang: UILang;
  assets: AssetRecord[];
  onProjectSaved: (project: ProductionProject, openTab?: 'storyboard' | 'create') => void;
  onAssetsChanged: () => void;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}

const sampleMarkdown = `# TITLE: Cuộc gọi lúc 00:05
LANGUAGE: Vietnamese
GENRE: Mystery
PREMISE: Minh nhận được tin nhắn nhắc khóa cửa đúng 5 phút sau nửa đêm — từ chính số điện thoại của mình.

## SCENE 01 — APARTMENT — PHONE
DURATION: 5 seconds
BEAT: hook
VISUAL: Minh ngồi bên bàn học tối, màn hình điện thoại bật sáng rọi lên gương mặt.
NARRATION: Nửa đêm, Minh nhận được tin nhắn từ chính số điện thoại của mình: Đừng mở cửa khi có tiếng gõ.
CHARACTER: student
ACTION: read-message
EXPRESSION: surprised
CAMERA: close
CAMERA_MOVE: dolly-in
PROP: phone
SOUND: ping
MUSIC: tense

## SCENE 02 — HALLWAY — NIGHT
DURATION: 6 seconds
BEAT: escalation
VISUAL: Ngoài hành lang tối om có tiếng bước chân chậm rồi ba tiếng gõ nhẹ vào cánh cửa gỗ.
NARRATION: Ba giây sau, có tiếng gõ vang lên ngoài hành lang vắng. Nhưng ống nhòm cửa lại hoàn toàn trống rỗng.
CHARACTER: student
ACTION: step-back
EXPRESSION: afraid
CAMERA: over-shoulder
CAMERA_MOVE: track
PROP: door
SOUND: knock, heart
MUSIC: tense

## SCENE 03 — APARTMENT — WINDOW
DURATION: 6 seconds
BEAT: ending
VISUAL: Minh quay lại nhìn bàn học và thấy chiếc điện thoại dự phòng đã bật chế độ hẹn giờ gửi từ chiều.
NARRATION: Hóa ra người hẹn giờ gửi tin nhắn chính là Minh của buổi chiều — trước khi cậu xóa đoạn ghi âm trong phòng.
CHARACTER: student
ACTION: turn
EXPRESSION: shock
CAMERA: medium
CAMERA_MOVE: reveal
PROP: phone, clock
SOUND: impact
MUSIC: soft

TWIST 01: Chính Minh đã tự hẹn giờ gửi tin nhắn cảnh báo từ buổi chiều
SCENE: scene-3
BELIEF: Có kẻ lạ ngoài hành lang đang giả mạo số điện thoại của Minh
CAUSE: Điện thoại dự phòng đặt lịch gửi tin từ buổi chiều để đánh thức ký ức bị xóa
CLUES: scene-1, scene-2
`;

export function ImportWizard({lang, assets, onProjectSaved, onAssetsChanged, notify}: ImportWizardProps) {
  const [subTab, setSubTab] = useState<'wizard' | 'toolkit'>('wizard');
  const [step, setStep] = useState<number>(1);
  const [rawScript, setRawScript] = useState<string>('');
  const [sourceFormat, setSourceFormat] = useState<ScriptFormat | 'zip'>('markdown');
  const [profile, setProfile] = useState<ProductionProfile>('tiktok-discovery');
  const [language, setLanguage] = useState<'vi' | 'en'>('vi');
  const [inspecting, setInspecting] = useState(false);

  const [manifest, setManifest] = useState<ProductionManifest | null>(null);
  const [warnings, setWarnings] = useState<ImportWarning[]>([]);
  const [errors, setErrors] = useState<ImportErrorDetail[]>([]);
  const [repairPrompt, setRepairPrompt] = useState<string>('');
  const [projectName, setProjectName] = useState<string>('');
  const [saving, setSaving] = useState(false);

  // External Writer Toolkit state
  const [tkProfile, setTkProfile] = useState<string>('tiktok-discovery');
  const [tkLang, setTkLang] = useState<'vi' | 'en'>('vi');
  const [tkTopic, setTkTopic] = useState<string>('');
  const [toolkit, setToolkit] = useState<ToolkitBundle | null>(null);
  const [activeTemplateId, setActiveTemplateId] = useState<string>('screenplay');

  useEffect(() => {
    if (subTab !== 'toolkit') return;
    const qs = new URLSearchParams({profile: tkProfile, language: tkLang, topic: tkTopic});
    void api<ToolkitBundle>('/api/toolkit?' + qs.toString()).then(setToolkit).catch(() => {});
  }, [subTab, tkProfile, tkLang, tkTopic]);

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(`Đã sao chép ${label}.`);
    } catch {
      notify('Trình duyệt không cho phép sao chép tự động; hãy bôi đen và nhấn Ctrl+C.', 'err');
    }
  }

  function downloadText(content: string, fileName: string) {
    const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function runInspect(scriptOverride?: string) {
    const text = (scriptOverride ?? rawScript).trim();
    if (!text) {
      notify('Hãy dán kịch bản hoặc tải tệp lên trước khi kiểm tra.', 'err');
      return;
    }
    setInspecting(true);
    try {
      const res = await api<{
        ok: boolean;
        format: ScriptFormat;
        story?: Story;
        manifest?: ProductionManifest;
        warnings: ImportWarning[];
        errors: ImportErrorDetail[];
        repairPrompt?: string;
      }>('/api/import/inspect', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({script: text, language, profile}),
      });
      setSourceFormat(res.format);
      setWarnings(res.warnings ?? []);
      setErrors(res.errors ?? []);
      setRepairPrompt(res.repairPrompt ?? '');
      if (res.ok && res.manifest) {
        setManifest(res.manifest);
        setProjectName(res.manifest.story.title);
        setStep(2);
        notify(`Đã nhận diện định dạng ${res.format.toUpperCase()} (${res.manifest.story.scenes.length} cảnh).`);
      } else {
        setManifest(null);
        notify('Kịch bản có lỗi định dạng — xem chi tiết và sao chép Prompt Sửa lỗi bên dưới.', 'err');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setInspecting(false);
    }
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.zip')) {
      setInspecting(true);
      try {
        const buf = await file.arrayBuffer();
        const res = await api<{
          scriptText?: string;
          scriptFileName?: string;
          importedAssets: {asset: AssetRecord; deduplicated: boolean; zipPath: string}[];
          skipped: string[];
          inspection?: {
            ok: boolean;
            format: ScriptFormat;
            manifest?: ProductionManifest;
            warnings: ImportWarning[];
            errors: ImportErrorDetail[];
            repairPrompt?: string;
          } | null;
        }>('/api/import/zip', {
          method: 'POST',
          headers: {'Content-Type': 'application/zip'},
          body: buf,
        });
        onAssetsChanged();
        if (res.scriptText) setRawScript(res.scriptText);
        setSourceFormat('zip');
        if (res.inspection?.ok && res.inspection.manifest) {
          setManifest(res.inspection.manifest);
          setProjectName(res.inspection.manifest.story.title);
          setWarnings(res.inspection.warnings ?? []);
          setErrors([]);
          setStep(2);
          notify(`Đã giải nén gói ZIP: ${res.importedAssets.length} tài nguyên + kịch bản (${res.scriptFileName}).`);
        } else {
          setErrors(res.inspection?.errors ?? []);
          setRepairPrompt(res.inspection?.repairPrompt ?? '');
          notify(`Đã nhập ${res.importedAssets.length} tài nguyên từ ZIP.${res.scriptText ? ' Kiểm tra lỗi kịch bản bên dưới.' : ''}`);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'err');
      } finally {
        setInspecting(false);
      }
      return;
    }

    const text = await file.text();
    setRawScript(text);
    await runInspect(text);
  }

  function updateSceneField(idx: number, patch: Partial<Story['scenes'][number]>) {
    if (!manifest) return;
    const scenes = manifest.story.scenes.map((s, i) => (i === idx ? {...s, ...patch} : s));
    setManifest({...manifest, story: {...manifest.story, scenes}});
  }

  function assignSceneBackground(sceneId: string, assetId: string | null) {
    if (!manifest) return;
    const scenes = manifest.production.scenes.map(sc =>
      sc.sceneId === sceneId ? {...sc, backgroundAssetId: assetId || null} : sc,
    );
    setManifest({...manifest, production: {...manifest.production, scenes}});
  }

  async function handleSaveProject(openTab?: 'storyboard' | 'create') {
    if (!manifest) return;
    setSaving(true);
    try {
      const saved = await api<ProductionProject>('/api/projects', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          name: projectName.trim() || manifest.story.title,
          sourceFormat,
          manifest,
        }),
      });
      notify(`Đã lưu dự án "${saved.name}".`);
      onProjectSaved(saved, openTab);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setSaving(false);
    }
  }

  const bgAssets = assets.filter(a => ['background', 'overlay', 'foreground'].includes(a.category));
  const totalSec = manifest ? manifest.story.scenes.reduce((n, s) => n + s.seconds, 0) : 0;
  const uniqueChars = manifest ? [...new Set(manifest.story.scenes.flatMap(s => s.actors.map(a => a.id)))] : [];
  const uniqueLocs = manifest ? [...new Set(manifest.story.scenes.map(s => s.location))] : [];

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1 className="view-title">{lang === 'en' ? 'Import Script & External Writer Toolkit' : 'Nhập kịch bản & Bộ mẫu biên kịch ngoài'}</h1>
          <p className="view-sub">
            {lang === 'en'
              ? 'Supports JSON, Markdown Screenplay, TXT, SRT, VTT, and ZIP production bundles — completely offline.'
              : 'Hỗ trợ JSON, Markdown Screenplay, văn bản thường (TXT), phụ đề SRT/VTT và gói sản xuất ZIP — chạy hoàn toàn offline.'}
          </p>
        </div>
        <div className="seg-control">
          <button className={subTab === 'wizard' ? 'active' : ''} onClick={() => setSubTab('wizard')}>
            Trình nhập kịch bản
          </button>
          <button className={subTab === 'toolkit' ? 'active' : ''} onClick={() => setSubTab('toolkit')}>
            Bộ mẫu cho AI ngoài (8 mẫu)
          </button>
        </div>
      </header>

      {subTab === 'toolkit' ? (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Bộ mẫu cho công cụ viết bên ngoài (External Writer Toolkit)</h2>
              <p className="quiet-meta">
                Sao chép mẫu này sang ChatGPT, Claude, Gemini hoặc công cụ viết ưa thích của bạn, sau đó dán kết quả quay lại Studio. Studio không gọi bất kỳ AI API nào.
              </p>
            </div>
            {toolkit && (
              <div className="row-actions">
                <button className="btn-secondary" onClick={() => copyText(toolkit.fullExportMarkdown, 'toàn bộ 8 mẫu')}>
                  <IconCopy size={15} /> Sao chép tất cả
                </button>
                <button className="btn-primary" onClick={() => downloadText(toolkit.fullExportMarkdown, `twist-factory-toolkit-${tkProfile}.md`)}>
                  <IconDownload size={15} /> Tải tệp .MD
                </button>
              </div>
            )}
          </div>

          <div className="form-grid cols-3">
            <label className="field">
              <span>Hồ sơ nội dung</span>
              <select value={tkProfile} onChange={e => setTkProfile(e.target.value)}>
                <option value="tiktok-discovery">TikTok Khám phá (30–60s)</option>
                <option value="tiktok-story">TikTok Kể chuyện (65–90s)</option>
                <option value="creator-rewards">Ứng viên Creator Rewards (65–120s)</option>
                <option value="serialized-mystery">Bí ẩn nhiều tập (60–120s)</option>
                <option value="psychological-thriller">Tâm lý kịch tính (60–90s)</option>
              </select>
            </label>
            <label className="field">
              <span>Ngôn ngữ kịch bản</span>
              <select value={tkLang} onChange={e => setTkLang(e.target.value as 'vi' | 'en')}>
                <option value="vi">Tiếng Việt</option>
                <option value="en">English</option>
              </select>
            </label>
            <label className="field">
              <span>Chủ đề / Ý tưởng (tùy chọn)</span>
              <input
                value={tkTopic}
                onChange={e => setTkTopic(e.target.value)}
                placeholder="VD: Chiếc đồng hồ chạy ngược trong thang máy..."
              />
            </label>
          </div>

          {toolkit && (() => {
            const templateMeta: {id: keyof ToolkitBundle['templates']; title: string; description: string}[] = [
              {id: 'screenplay', title: '1. Mẫu viết Kịch bản JSON', description: 'Hướng dẫn biên kịch tạo Story JSON đầy đủ hook, 2–3 twist và manh mối.'},
              {id: 'storyboard', title: '2. Mẫu chia Cảnh Storyboard', description: 'Tách kịch bản chi tiết từng cảnh, góc máy 13 loại, ánh sáng và đạo cụ.'},
              {id: 'schema', title: '3. JSON Schema đầy đủ', description: 'Schema Zod trích xuất trực tiếp từ src/schema.ts để kiểm chứng đầu ra.'},
              {id: 'characterBible', title: '4. Mẫu Character Bible', description: 'Giữ nhất quán ngoại hình, trang phục và giọng nhân vật qua nhiều tập.'},
              {id: 'sceneVisual', title: '5. Mẫu Mô tả Hình ảnh 9:16', description: 'Hướng dẫn viết mô tả cảnh chi tiết cho họa sĩ hoặc công cụ vẽ ngoài.'},
              {id: 'assetGeneration', title: '6. Mẫu Tạo Tài nguyên Tách nền', description: 'Quy chuẩn nền 9:16, nhân vật tách nền trong suốt và lớp parallax.'},
              {id: 'repair', title: '7. Mẫu Sửa lỗi JSON', description: 'Gửi kèm báo lỗi để sửa đúng định dạng mà không đổi cốt truyện.'},
              {id: 'markdownTemplate', title: '8. Mẫu Markdown Screenplay', description: 'Định dạng văn bản có cấu trúc dễ viết bằng tay hoặc công cụ ngoài.'},
            ];
            const active = templateMeta.find(x => x.id === activeTemplateId) ?? templateMeta[0];
            const content = toolkit.templates[active.id];
            return (
              <div className="toolkit-layout">
                <div className="toolkit-list">
                  {templateMeta.map(item => (
                    <button
                      key={item.id}
                      className={`toolkit-item ${active.id === item.id ? 'active' : ''}`}
                      onClick={() => setActiveTemplateId(item.id)}
                    >
                      <strong>{item.title}</strong>
                      <span className="quiet-meta">{item.description}</span>
                    </button>
                  ))}
                </div>
                <div className="toolkit-preview">
                  <div className="panel-head">
                    <div>
                      <strong>{active.title}</strong>
                      <p className="quiet-meta">{active.description}</p>
                    </div>
                    <div className="row-actions">
                      <button className="btn-secondary" onClick={() => copyText(content, active.title)}>
                        <IconCopy size={15} /> Sao chép mẫu
                      </button>
                      <button className="btn-ghost" onClick={() => downloadText(content, `twist-factory-${active.id}.txt`)}>
                        <IconDownload size={15} /> Tải .TXT
                      </button>
                    </div>
                  </div>
                  <pre className="code-block">{content}</pre>
                </div>
              </div>
            );
          })()}
        </section>
      ) : (
        <>
          {/* Stepper */}
          <div className="wizard-steps">
            {[
              {id: 1, label: '1. Nguồn kịch bản'},
              {id: 2, label: '2. Kiểm tra cảnh & nhân vật'},
              {id: 3, label: '3. Gắn tài nguyên & Lưu dự án'},
            ].map(item => (
              <button
                key={item.id}
                className={`wizard-step ${step === item.id ? 'active' : ''} ${step > item.id ? 'done' : ''}`}
                disabled={item.id > 1 && !manifest}
                onClick={() => setStep(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {step === 1 && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Dán kịch bản hoặc tải tệp lên (.json, .md, .txt, .srt, .vtt, .zip)</h2>
                  <p className="quiet-meta">Studio tự nhận diện định dạng, chuẩn hóa tên tiếng Việt và báo rõ từng lỗi nếu có.</p>
                </div>
                <div className="row-actions">
                  <button
                    className="btn-ghost"
                    onClick={() => { setRawScript(sampleMarkdown); void runInspect(sampleMarkdown); }}
                  >
                    Thử kịch bản Markdown mẫu
                  </button>
                  <label className="btn-secondary file-btn">
                    <IconUpload size={15} /> Tải tệp / gói ZIP
                    <input
                      type="file"
                      accept=".json,.md,.txt,.srt,.vtt,.zip"
                      hidden
                      onChange={e => void handleFileUpload(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>

              <div className="form-grid cols-2">
                <label className="field">
                  <span>Hồ sơ mục tiêu</span>
                  <select value={profile} onChange={e => setProfile(e.target.value as ProductionProfile)}>
                    <option value="tiktok-discovery">TikTok Khám phá (30–60s)</option>
                    <option value="tiktok-story">TikTok Kể chuyện (65–90s)</option>
                    <option value="creator-rewards">Ứng viên Creator Rewards (65–120s)</option>
                    <option value="serialized-mystery">Bí ẩn nhiều tập (60–120s)</option>
                  </select>
                </label>
                <label className="field">
                  <span>Ngôn ngữ mặc định (nếu kịch bản không ghi rõ)</span>
                  <select value={language} onChange={e => setLanguage(e.target.value as 'vi' | 'en')}>
                    <option value="vi">Tiếng Việt</option>
                    <option value="en">English</option>
                  </select>
                </label>
              </div>

              <textarea
                className="script-editor"
                rows={14}
                value={rawScript}
                onChange={e => setRawScript(e.target.value)}
                placeholder={'Dán JSON theo schema, Markdown Screenplay (# TITLE: ... / ## SCENE 01 — ...), truyện văn bản thường, hoặc phụ đề SRT/VTT vào đây...'}
              />

              <div className="panel-foot">
                <span className="quiet-meta">{rawScript.length} ký tự · Chạy kiểm tra 100% cục bộ</span>
                <button className="btn-primary" disabled={inspecting} onClick={() => void runInspect()}>
                  {inspecting ? 'Đang phân tích...' : 'Phân tích & Kiểm tra kịch bản'}
                </button>
              </div>

              {errors.length > 0 && (
                <div className="error-panel">
                  <div className="panel-head">
                    <h3><IconAlert size={16} /> Phát hiện {errors.length} lỗi cần sửa</h3>
                    {repairPrompt && (
                      <button className="btn-secondary" onClick={() => copyText(repairPrompt, 'Prompt sửa lỗi cho AI ngoài')}>
                        <IconCopy size={15} /> Sao chép Prompt Sửa lỗi (Copy Repair Prompt)
                      </button>
                    )}
                  </div>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Vị trí</th>
                        <th>Trường</th>
                        <th>Chi tiết & Gợi ý sửa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {errors.map((err, i) => (
                        <tr key={i}>
                          <td>{err.sceneId ?? (err.sceneIndex !== undefined ? `Cảnh ${err.sceneIndex + 1}` : 'Toàn kịch bản')}</td>
                          <td><code>{err.field}</code></td>
                          <td>
                            <div>{err.message}</div>
                            <div className="quiet-meta">{err.suggestion}</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {step === 2 && manifest && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Kiểm tra cấu trúc đã phân tích ({sourceFormat.toUpperCase()})</h2>
                  <p className="quiet-meta">
                    {manifest.story.scenes.length} cảnh · Ước tính {totalSec.toFixed(1)}s · {uniqueChars.length} nhân vật ({uniqueChars.join(', ')}) · {uniqueLocs.length} bối cảnh ({uniqueLocs.join(', ')}) · {manifest.story.twists.length} cú twist
                  </p>
                </div>
                <div className="row-actions">
                  <button className="btn-secondary" onClick={() => setStep(1)}>Quay lại sửa nguồn</button>
                  <button className="btn-primary" onClick={() => setStep(3)}>Tiếp theo: Gắn tài nguyên & Lưu</button>
                </div>
              </div>

              {warnings.length > 0 && (
                <div className="notice warn">
                  <strong>{warnings.length} lưu ý khi nhập kịch bản:</strong>
                  <ul>
                    {warnings.slice(0, 8).map((w, i) => (
                      <li key={i}>{w.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="form-grid cols-2">
                <label className="field">
                  <span>Tên dự án / Tập phim</span>
                  <input value={projectName} onChange={e => setProjectName(e.target.value)} />
                </label>
                <label className="field">
                  <span>Tóm tắt (Premise)</span>
                  <input
                    value={manifest.story.premise}
                    onChange={e => setManifest({...manifest, story: {...manifest.story, premise: e.target.value}})}
                  />
                </label>
              </div>

              <div className="scene-list-compact">
                {manifest.story.scenes.map((scene, idx) => (
                  <div key={scene.id} className="scene-row-edit">
                    <div className="scene-row-head">
                      <strong>#{idx + 1} · {scene.id}</strong>
                      <span className="quiet-meta">
                        {scene.beat} · {scene.location} · {scene.shot} / {scene.move} · {scene.actors.map(a => a.id).join(', ')}
                      </span>
                      <label className="inline-num">
                        <span>Giây</span>
                        <input
                          type="number"
                          min={1.5}
                          max={24}
                          step={0.5}
                          value={scene.seconds}
                          onChange={e => updateSceneField(idx, {seconds: Math.max(1.5, Math.min(24, Number(e.target.value) || 4))})}
                        />
                      </label>
                    </div>
                    <textarea
                      rows={2}
                      value={scene.narration}
                      onChange={e => updateSceneField(idx, {narration: e.target.value})}
                      placeholder="Lời kể của cảnh..."
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          {step === 3 && manifest && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Gắn tài nguyên ảnh nền cho từng cảnh (tùy chọn) & Lưu dự án</h2>
                  <p className="quiet-meta">Cảnh chưa chọn ảnh nền sẽ tự động dùng nền 2D/2.5D dựng sẵn hoặc bối cảnh trong Environment Library.</p>
                </div>
                <button className="btn-secondary" onClick={() => setStep(2)}>Quay lại bước 2</button>
              </div>

              <div className="scene-asset-bind-grid">
                {manifest.story.scenes.map((scene, idx) => {
                  const comp = manifest.production.scenes.find(c => c.sceneId === scene.id);
                  return (
                    <div key={scene.id} className="bind-row">
                      <div>
                        <strong>Cảnh {idx + 1} ({scene.id})</strong>
                        <div className="quiet-meta">{scene.location} · {scene.narration.slice(0, 72)}</div>
                      </div>
                      <select
                        value={comp?.backgroundAssetId ?? ''}
                        onChange={e => assignSceneBackground(scene.id, e.target.value || null)}
                      >
                        <option value="">Dùng nền SVG / Environment mặc định</option>
                        {bgAssets.map(a => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({a.category}{a.width ? ` · ${a.width}×${a.height}` : ''})
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              <div className="panel-foot">
                <span className="quiet-meta">Lưu thành ProductionProject để chỉnh sâu trong Storyboard hoặc dựng nhiều phiên bản.</span>
                <div className="row-actions">
                  <button className="btn-secondary" disabled={saving} onClick={() => void handleSaveProject('storyboard')}>
                    Lưu & Mở Storyboard
                  </button>
                  <button className="btn-primary" disabled={saving} onClick={() => void handleSaveProject('create')}>
                    <IconCheck size={15} /> Lưu & Chuyển sang Tạo phim
                  </button>
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
