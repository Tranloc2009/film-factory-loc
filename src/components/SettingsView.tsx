import React, {useEffect, useState} from 'react';
import {api} from './types.ts';
import type {StudioState} from './types.ts';
import type {UILang} from './i18n.ts';
import {IconCheck, IconShield} from './Icons.tsx';

interface SettingsViewProps {
  lang: UILang;
  state: StudioState;
  onRefresh: () => void;
  notify: (msg: string, kind?: 'ok' | 'err') => void;
}

export function SettingsView({lang, state, onRefresh, notify}: SettingsViewProps) {
  const [outputDir, setOutputDir] = useState(state.settings.outputDir);
  const [language, setLanguage] = useState<'vi' | 'en'>(state.settings.language);
  const [backups, setBackups] = useState<{id: string; created: string; count: number}[]>([]);
  const [saving, setSaving] = useState(false);
  const [busyBackup, setBusyBackup] = useState(false);

  useEffect(() => {
    setOutputDir(state.settings.outputDir);
    setLanguage(state.settings.language);
  }, [state.settings.outputDir, state.settings.language]);

  async function loadBackups() {
    const list = await api<{id: string; created: string; count: number}[]>('/api/backups').catch(() => []);
    setBackups(list);
  }

  useEffect(() => { void loadBackups(); }, []);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/api/settings', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({outputDir: outputDir.trim(), language}),
      });
      onRefresh();
      notify('Đã lưu cài đặt Studio.');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setSaving(false);
    }
  }

  async function runBackup() {
    setBusyBackup(true);
    try {
      await api('/api/backups', {method: 'POST'});
      await loadBackups();
      notify('Đã tạo bản sao lưu đầy đủ (phim, dự án, tài nguyên, Character Bible, thống kê).');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setBusyBackup(false);
    }
  }

  async function runRestore(id: string) {
    setBusyBackup(true);
    try {
      const res = await api<{count: number}>('/api/restore', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({id}),
      });
      onRefresh();
      notify(`Đã khôi phục ${res.count} tập phim từ bản sao lưu.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setBusyBackup(false);
    }
  }

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <h1 className="view-title">{lang === 'en' ? 'Studio Settings & Environment' : 'Cài đặt Studio & Môi trường'}</h1>
          <p className="view-sub">Cấu hình thư mục lưu phim, ngôn ngữ giao diện, sao lưu dữ liệu và kiểm tra môi trường dựng offline.</p>
        </div>
      </header>

      <div className="two-col-layout">
        <form className="panel" onSubmit={e => void saveSettings(e)}>
          <h2>Cài đặt chung</h2>
          <label className="field">
            <span>Ngôn ngữ giao diện</span>
            <select value={language} onChange={e => setLanguage(e.target.value as 'vi' | 'en')}>
              <option value="vi">Tiếng Việt (Mặc định)</option>
              <option value="en">English</option>
            </select>
          </label>
          <label className="field">
            <span>Thư mục lưu gói phim xuất bản</span>
            <input value={outputDir} onChange={e => setOutputDir(e.target.value)} />
            <span className="quiet-meta">Phải là đường dẫn đầy đủ nằm ngoài thư mục dữ liệu nội bộ của Studio.</span>
          </label>
          <button className="btn-primary" type="submit" disabled={saving}>
            <IconCheck size={15} /> {saving ? 'Đang lưu...' : 'Lưu cài đặt'}
          </button>
        </form>

        <section className="panel">
          <h2>Kiểm tra môi trường Offline</h2>
          <dl className="summary-list">
            <div><dt>Chế độ vận hành</dt><dd>100% Offline-First · Không dùng AI API hay LLM runtime</dd></div>
            <div><dt>Trình duyệt dựng (Remotion)</dt><dd>{state.health.renderer.browser ?? 'Chưa tìm thấy'}</dd></div>
            <div><dt>FFmpeg / FFprobe</dt><dd>{state.health.renderer.ffmpegReady && state.health.renderer.ffprobeReady ? 'Sẵn sàng' : 'Thiếu tệp thực thi'}</dd></div>
            <div><dt>Giọng đọc tiếng Việt</dt><dd>{state.health.voice.viDetail ?? state.health.voice.vi}</dd></div>
            <div><dt>Giọng đọc tiếng Anh</dt><dd>{state.health.voice.enDetail ?? state.health.voice.en}</dd></div>
          </dl>
          <div className="notice info">
            <IconShield size={15} />
            <strong> Tuân thủ & Bản quyền:</strong> Studio không lưu tài khoản, không tự động đăng bài lên TikTok, không tích hợp bot tương tác và không khẳng định đủ điều kiện kiếm tiền. Người dùng tự chịu trách nhiệm xác minh quyền tài nguyên và bật nhãn công bố nội dung tổng hợp/AI khi đăng tải.
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Sao lưu & Khôi phục dự án</h2>
            <p className="quiet-meta">Sao lưu toàn bộ danh sách tập phim, dự án, tài nguyên, Character Bible và dữ liệu thống kê (chỉ chạy khi hàng đợi rảnh).</p>
          </div>
          <button className="btn-secondary" disabled={busyBackup} onClick={() => void runBackup()}>
            {busyBackup ? 'Đang xử lý...' : 'Tạo bản sao lưu mới'}
          </button>
        </div>
        {backups.length === 0 ? (
          <p className="quiet-meta">Chưa có bản sao lưu nào.</p>
        ) : (
          <table className="data-table">
            <thead>
              <tr><th>Thời gian tạo</th><th>Mã sao lưu</th><th>Số tập phim</th><th /></tr>
            </thead>
            <tbody>
              {backups.map(b => (
                <tr key={b.id}>
                  <td>{new Date(b.created).toLocaleString('vi-VN')}</td>
                  <td className="mono">{b.id.slice(0, 14)}…</td>
                  <td className="tabular">{b.count}</td>
                  <td>
                    <button className="btn-secondary" disabled={busyBackup} onClick={() => void runRestore(b.id)}>Khôi phục</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
