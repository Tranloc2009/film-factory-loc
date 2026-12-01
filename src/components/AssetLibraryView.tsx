import React, {useState} from 'react';
import {api, formatBytes} from './types.ts';
import type {AssetCategory, AssetRecord, CharacterBibleEntry, EnvironmentEntry} from './types.ts';
import type {UILang} from './i18n.ts';
import {IconAlert, IconCheck, IconTrash, IconUpload} from './Icons.tsx';

interface AssetLibraryViewProps {
  lang: UILang;
  assets: AssetRecord[];
  characters: CharacterBibleEntry[];
  environments: EnvironmentEntry[];
  onRefresh: () => void;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}

const categoryLabels: Record<AssetCategory, string> = {
  character: 'Nhân vật (Cutout)',
  'character-expression': 'Biểu cảm nhân vật',
  'character-pose': 'Tư thế nhân vật',
  background: 'Ảnh nền cảnh',
  foreground: 'Tiền cảnh (Foreground)',
  prop: 'Đạo cụ',
  overlay: 'Lớp phủ / Hiệu ứng',
  video: 'Video nền',
  music: 'Nhạc nền',
  sfx: 'Hiệu ứng âm thanh (SFX)',
  voice: 'Giọng thu âm',
  subtitle: 'Phụ đề (SRT/VTT)',
  font: 'Phông chữ',
};

export function AssetLibraryView({lang, assets, characters, environments, onRefresh, notify}: AssetLibraryViewProps) {
  const [tab, setTab] = useState<'assets' | 'characters' | 'environments'>('assets');
  const [filterCat, setFilterCat] = useState<string>('all');
  const [onlyWarnings, setOnlyWarnings] = useState(false);
  const [search, setSearch] = useState('');

  // Upload form
  const [uploadCat, setUploadCat] = useState<AssetCategory>('background');
  const [uploadLicense, setUploadLicense] = useState('Tự tạo / sở hữu cá nhân');
  const [uploadSource, setUploadSource] = useState('');
  const [uploadCommercial, setUploadCommercial] = useState(true);
  const [uploadAi, setUploadAi] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Selected asset for rights edit
  const [editingAsset, setEditingAsset] = useState<AssetRecord | null>(null);

  // Character Bible editing
  const [activeCharId, setActiveCharId] = useState<string>(characters[0]?.id ?? 'student');
  const activeChar = characters.find(c => c.id === activeCharId) ?? characters[0];
  const [charDraft, setCharDraft] = useState<CharacterBibleEntry | null>(activeChar ?? null);

  // Environment editing
  const [activeEnvId, setActiveEnvId] = useState<string>(environments[0]?.id ?? 'hallway');
  const activeEnv = environments.find(e => e.id === activeEnvId) ?? environments[0];
  const [envDraft, setEnvDraft] = useState<EnvironmentEntry | null>(activeEnv ?? null);

  async function handleUploadFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    setUploading(true);
    let added = 0, dupes = 0;
    try {
      for (const file of Array.from(fileList)) {
        const buf = await file.arrayBuffer();
        const meta = {
          category: uploadCat,
          license: uploadLicense.trim(),
          source: uploadSource.trim(),
          commercialConfirmed: uploadCommercial,
          aiGenerated: uploadAi,
        };
        const res = await api<{asset: AssetRecord; deduplicated: boolean}>('/api/assets', {
          method: 'POST',
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            'X-Asset-Name': encodeURIComponent(file.name),
            'X-Asset-Category': uploadCat,
            'X-Asset-Meta': encodeURIComponent(JSON.stringify(meta)),
          },
          body: buf,
        });
        if (res.deduplicated) dupes++;
        else added++;
      }
      onRefresh();
      notify(`Đã nhập ${added} tài nguyên mới${dupes ? ` (${dupes} tệp trùng SHA-256 đã tái sử dụng)` : ''}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setUploading(false);
    }
  }

  async function saveAssetRights() {
    if (!editingAsset) return;
    try {
      await api(`/api/assets/${editingAsset.id}`, {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          name: editingAsset.name,
          category: editingAsset.category,
          source: editingAsset.source,
          creator: editingAsset.creator,
          license: editingAsset.license,
          commercialConfirmed: editingAsset.commercialConfirmed,
          attribution: editingAsset.attribution,
          aiGenerated: editingAsset.aiGenerated,
        }),
      });
      setEditingAsset(null);
      onRefresh();
      notify('Đã cập nhật thông tin giấy phép & bản quyền tài nguyên.');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    }
  }

  async function handleDeleteAsset(id: string) {
    try {
      await api(`/api/assets/${id}`, {method: 'DELETE'});
      if (editingAsset?.id === id) setEditingAsset(null);
      onRefresh();
      notify('Đã xóa tài nguyên.');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    }
  }

  async function saveCharacter() {
    if (!charDraft) return;
    try {
      await api('/api/characters', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(charDraft),
      });
      onRefresh();
      notify(`Đã lưu hồ sơ nhân vật "${charDraft.displayName}".`);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    }
  }

  async function saveEnvironment() {
    if (!envDraft) return;
    try {
      await api('/api/environments', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(envDraft),
      });
      onRefresh();
      notify(`Đã lưu bối cảnh "${envDraft.name}".`);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    }
  }

  const filtered = assets.filter(a => {
    if (filterCat !== 'all' && a.category !== filterCat) return false;
    if (onlyWarnings && a.license.trim() && a.commercialConfirmed) return false;
    if (search.trim() && !`${a.name} ${a.source} ${a.tags.join(' ')}`.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const imageAssets = assets.filter(a => a.mime.startsWith('image/'));

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1 className="view-title">{lang === 'en' ? 'Asset Library, Character Bible & Environments' : 'Thư viện tài nguyên, Nhân vật & Bối cảnh'}</h1>
          <p className="view-sub">
            Quản lý ảnh nền, nhân vật tách nền, nhạc nền, SFX với kiểm tra định dạng, chống trùng SHA-256 và theo dõi giấy phép.
          </p>
        </div>
        <div className="seg-control">
          <button className={tab === 'assets' ? 'active' : ''} onClick={() => setTab('assets')}>Tài nguyên ({assets.length})</button>
          <button className={tab === 'characters' ? 'active' : ''} onClick={() => { setTab('characters'); if (activeChar) setCharDraft(structuredClone(activeChar)); }}>
            Character Bible ({characters.length})
          </button>
          <button className={tab === 'environments' ? 'active' : ''} onClick={() => { setTab('environments'); if (activeEnv) setEnvDraft(structuredClone(activeEnv)); }}>
            Bối cảnh ({environments.length})
          </button>
        </div>
      </header>

      {tab === 'assets' && (
        <>
          {/* Upload Panel */}
          <section className="panel">
            <div className="panel-head">
              <h2>Nhập tài nguyên mới (PNG, JPG, WebP, SVG tĩnh, WAV, MP3, M4A, OGG, MP4, SRT/VTT)</h2>
              <label className="btn-primary file-btn">
                <IconUpload size={15} /> {uploading ? 'Đang tải...' : 'Chọn tệp tải lên'}
                <input
                  type="file"
                  multiple
                  accept=".png,.jpg,.jpeg,.webp,.svg,.wav,.mp3,.m4a,.ogg,.mp4,.webm,.srt,.vtt,.ttf,.otf,.woff2"
                  hidden
                  onChange={e => void handleUploadFiles(e.target.files)}
                />
              </label>
            </div>
            <div className="form-grid cols-4">
              <label className="field">
                <span>Danh mục</span>
                <select value={uploadCat} onChange={e => setUploadCat(e.target.value as AssetCategory)}>
                  {Object.entries(categoryLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Giấy phép sử dụng</span>
                <input value={uploadLicense} onChange={e => setUploadLicense(e.target.value)} placeholder="CC0 / Tự tạo / Mua bản quyền..." />
              </label>
              <label className="field">
                <span>Nguồn gốc (tùy chọn)</span>
                <input value={uploadSource} onChange={e => setUploadSource(e.target.value)} placeholder="Tên họa sĩ / công cụ / thư mục" />
              </label>
              <div className="field checkboxes-stack">
                <label className="checkbox-row">
                  <input type="checkbox" checked={uploadCommercial} onChange={e => setUploadCommercial(e.target.checked)} />
                  <span>Xác nhận quyền dùng thương mại</span>
                </label>
                <label className="checkbox-row">
                  <input type="checkbox" checked={uploadAi} onChange={e => setUploadAi(e.target.checked)} />
                  <span>Tài nguyên tạo bằng công cụ AI ngoài</span>
                </label>
              </div>
            </div>
          </section>

          {/* Filter Bar */}
          <div className="filter-bar">
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Tìm tên, nguồn, thẻ..."
              className="search-input"
            />
            <select value={filterCat} onChange={e => setFilterCat(e.target.value)}>
              <option value="all">Tất cả danh mục</option>
              {Object.entries(categoryLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <label className="checkbox-row">
              <input type="checkbox" checked={onlyWarnings} onChange={e => setOnlyWarnings(e.target.checked)} />
              <span>Chỉ hiện cảnh báo giấy phép</span>
            </label>
          </div>

          <div className="asset-workspace">
            <div className="asset-grid">
              {filtered.length === 0 ? (
                <div className="panel empty-state">
                  <p>Chưa có tài nguyên phù hợp bộ lọc. Tải ảnh nền, nhân vật tách nền hoặc âm thanh ở khung trên.</p>
                </div>
              ) : (
                filtered.map(asset => {
                  const hasWarn = !asset.license.trim() || !asset.commercialConfirmed;
                  return (
                    <div
                      key={asset.id}
                      className={`asset-card ${editingAsset?.id === asset.id ? 'active' : ''}`}
                      onClick={() => setEditingAsset(structuredClone(asset))}
                    >
                      <div className="asset-preview">
                        {asset.mime.startsWith('image/') ? (
                          <img src={`/api/assets/${asset.id}/file`} alt={asset.name} loading="lazy" />
                        ) : (
                          <div className="asset-type-box">{asset.ext.replace('.', '').toUpperCase()}</div>
                        )}
                      </div>
                      <div className="asset-body">
                        <strong className="truncate">{asset.name}</strong>
                        <span className="quiet-meta">
                          {categoryLabels[asset.category]} · {formatBytes(asset.size)}
                          {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ''}
                          {asset.durationSeconds ? ` · ${asset.durationSeconds}s` : ''}
                        </span>
                        <span className={`quiet-meta ${hasWarn ? 'text-warn' : ''}`}>
                          {hasWarn ? 'Cần xác nhận giấy phép' : asset.license}
                          {asset.aiGenerated ? ' · AI ngoài' : ''}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {editingAsset && (
              <aside className="panel asset-inspector">
                <div className="panel-head">
                  <h3>Chi tiết & Giấy phép</h3>
                  <button className="btn-danger-ghost" onClick={() => void handleDeleteAsset(editingAsset.id)}>
                    <IconTrash size={14} /> Xóa
                  </button>
                </div>
                <label className="field">
                  <span>Tên hiển thị</span>
                  <input value={editingAsset.name} onChange={e => setEditingAsset({...editingAsset, name: e.target.value})} />
                </label>
                <label className="field">
                  <span>Danh mục</span>
                  <select value={editingAsset.category} onChange={e => setEditingAsset({...editingAsset, category: e.target.value as AssetCategory})}>
                    {Object.entries(categoryLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Nguồn (Source)</span>
                  <input value={editingAsset.source} onChange={e => setEditingAsset({...editingAsset, source: e.target.value})} />
                </label>
                <label className="field">
                  <span>Tác giả (Creator)</span>
                  <input value={editingAsset.creator} onChange={e => setEditingAsset({...editingAsset, creator: e.target.value})} />
                </label>
                <label className="field">
                  <span>Giấy phép (License)</span>
                  <input value={editingAsset.license} onChange={e => setEditingAsset({...editingAsset, license: e.target.value})} />
                </label>
                <label className="checkbox-row">
                  <input type="checkbox" checked={editingAsset.commercialConfirmed} onChange={e => setEditingAsset({...editingAsset, commercialConfirmed: e.target.checked})} />
                  <span>Xác nhận đủ quyền sử dụng cho xuất bản</span>
                </label>
                <label className="checkbox-row">
                  <input type="checkbox" checked={editingAsset.aiGenerated} onChange={e => setEditingAsset({...editingAsset, aiGenerated: e.target.checked})} />
                  <span>Đánh dấu tài nguyên tạo bằng AI ngoài</span>
                </label>
                <p className="quiet-meta mono">SHA-256: {editingAsset.sha256.slice(0, 18)}…</p>
                <button className="btn-primary" onClick={() => void saveAssetRights()}>
                  <IconCheck size={15} /> Lưu giấy phép
                </button>
              </aside>
            )}
          </div>
        </>
      )}

      {tab === 'characters' && (
        <div className="two-col-layout narrow-left">
          <aside className="panel list-col">
            <h2>Danh sách nhân vật</h2>
            {characters.map(ch => (
              <button
                key={ch.id}
                className={`list-item ${activeCharId === ch.id ? 'active' : ''}`}
                onClick={() => { setActiveCharId(ch.id); setCharDraft(structuredClone(ch)); }}
              >
                <strong>{ch.displayName}</strong>
                <span className="quiet-meta">{ch.id} · Giọng {ch.voiceProfile} · {ch.frontAssetId ? 'Có ảnh Cutout' : 'Rig 2D'}</span>
              </button>
            ))}
          </aside>
          {charDraft && (
            <section className="panel">
              <div className="panel-head">
                <h2>Hồ sơ nhân vật: {charDraft.displayName} ({charDraft.id})</h2>
                <button className="btn-primary" onClick={() => void saveCharacter()}>
                  <IconCheck size={15} /> Lưu Character Bible
                </button>
              </div>
              <div className="form-grid cols-2">
                <label className="field">
                  <span>Tên hiển thị</span>
                  <input value={charDraft.displayName} onChange={e => setCharDraft({...charDraft, displayName: e.target.value})} />
                </label>
                <label className="field">
                  <span>Giọng đọc mặc định</span>
                  <select value={charDraft.voiceProfile} onChange={e => setCharDraft({...charDraft, voiceProfile: e.target.value as 'narrator' | 'bright' | 'low'})}>
                    <option value="narrator">narrator</option>
                    <option value="bright">bright</option>
                    <option value="low">low</option>
                  </select>
                </label>
                <label className="field">
                  <span>Ảnh nhân vật chính diện (Cutout PNG/SVG)</span>
                  <select value={charDraft.frontAssetId ?? ''} onChange={e => setCharDraft({...charDraft, frontAssetId: e.target.value || null})}>
                    <option value="">Dùng bộ rig SVG mặc định</option>
                    {imageAssets.map(a => <option key={a.id} value={a.id}>{a.name} ({categoryLabels[a.category]})</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Trang phục & Kiểu tóc</span>
                  <input value={charDraft.clothing} onChange={e => setCharDraft({...charDraft, clothing: e.target.value})} />
                </label>
              </div>
              <label className="field">
                <span>Mô tả nhất quán ngoại hình (dùng cho Prompt & đồng bộ nhiều tập)</span>
                <textarea rows={3} value={charDraft.description} onChange={e => setCharDraft({...charDraft, description: e.target.value})} />
              </label>
              {charDraft.frontAssetId && (
                <div className="char-cutout-preview">
                  <img src={`/api/assets/${charDraft.frontAssetId}/file`} alt={charDraft.displayName} />
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {tab === 'environments' && (
        <div className="two-col-layout narrow-left">
          <aside className="panel list-col">
            <h2>Thư viện bối cảnh (12 mẫu)</h2>
            {environments.map(env => (
              <button
                key={env.id}
                className={`list-item ${activeEnvId === env.id ? 'active' : ''}`}
                onClick={() => { setActiveEnvId(env.id); setEnvDraft(structuredClone(env)); }}
              >
                <strong>{env.name}</strong>
                <span className="quiet-meta">{env.id} · {env.backgroundAssetId ? 'Có ảnh nền riêng' : 'Nền SVG'}</span>
              </button>
            ))}
          </aside>
          {envDraft && (
            <section className="panel">
              <div className="panel-head">
                <h2>Bối cảnh: {envDraft.name} ({envDraft.id})</h2>
                <button className="btn-primary" onClick={() => void saveEnvironment()}>
                  <IconCheck size={15} /> Lưu bối cảnh
                </button>
              </div>
              <div className="form-grid cols-2">
                <label className="field">
                  <span>Ảnh nền mặc định (Background)</span>
                  <select value={envDraft.backgroundAssetId ?? ''} onChange={e => setEnvDraft({...envDraft, backgroundAssetId: e.target.value || null})}>
                    <option value="">Dùng nền SVG mặc định</option>
                    {imageAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Lớp trung cảnh (Midground)</span>
                  <select value={envDraft.midgroundAssetId ?? ''} onChange={e => setEnvDraft({...envDraft, midgroundAssetId: e.target.value || null})}>
                    <option value="">Không có</option>
                    {imageAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Lớp tiền cảnh (Foreground)</span>
                  <select value={envDraft.foregroundAssetId ?? ''} onChange={e => setEnvDraft({...envDraft, foregroundAssetId: e.target.value || null})}>
                    <option value="">Không có</option>
                    {imageAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Hiệu ứng hạt môi trường</span>
                  <select value={envDraft.particles} onChange={e => setEnvDraft({...envDraft, particles: e.target.value as EnvironmentEntry['particles']})}>
                    <option value="auto">Tự động theo thời tiết</option>
                    <option value="dust">Bụi lơ lửng</option>
                    <option value="rain">Mưa</option>
                    <option value="fog">Sương mù</option>
                    <option value="none">Tắt</option>
                  </select>
                </label>
              </div>
              <p className="quiet-meta"><IconAlert size={14} /> Mọi cảnh dùng location = "{envDraft.id}" sẽ tự động kế thừa ảnh nền & lớp parallax đã gắn ở đây (trừ khi cảnh đó gắn ảnh riêng).</p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
