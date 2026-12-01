import React, {useCallback, useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import {api} from './components/types.ts';
import type {
  AnalyticsDashboardData, AssetRecord, CharacterBibleEntry, EnvironmentEntry,
  JobSummary, NavSection, ProductionProject, StudioState
} from './components/types.ts';
import {t, type UILang} from './components/i18n.ts';
import {
  IconAnalytics, IconAssets, IconAudio, IconClapper, IconDashboard,
  IconFilms, IconImport, IconQueue, IconSettings, IconStoryboard
} from './components/Icons.tsx';
import {Dashboard} from './components/Dashboard.tsx';
import {ImportWizard} from './components/ImportWizard.tsx';
import {CreateProduction} from './components/CreateProduction.tsx';
import {StoryboardView} from './components/StoryboardView.tsx';
import {AssetLibraryView} from './components/AssetLibraryView.tsx';
import {AudioStudioView} from './components/AudioStudioView.tsx';
import {QueueView} from './components/QueueView.tsx';
import {FilmsView} from './components/FilmsView.tsx';
import {AnalyticsView} from './components/AnalyticsView.tsx';
import {SettingsView} from './components/SettingsView.tsx';

function App() {
  const [tab, setTab] = useState<NavSection>('dashboard');
  const [state, setState] = useState<StudioState | null>(null);
  const [projects, setProjects] = useState<ProductionProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [characters, setCharacters] = useState<CharacterBibleEntry[]>([]);
  const [environments, setEnvironments] = useState<EnvironmentEntry[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsDashboardData | null>(null);
  const [selectedFilm, setSelectedFilm] = useState<JobSummary | null>(null);
  const [toast, setToast] = useState<{msg: string; kind: 'ok' | 'err'} | null>(null);
  const [loadErr, setLoadErr] = useState<string>('');

  const notify = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({msg, kind});
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshState = useCallback(async () => {
    try {
      const next = await api<StudioState>('/api/state');
      setState(next);
      setLoadErr('');
    } catch (err) {
      setLoadErr(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const refreshLibrary = useCallback(async () => {
    try {
      const [p, a, c, e] = await Promise.all([
        api<ProductionProject[]>('/api/projects'),
        api<AssetRecord[]>('/api/assets'),
        api<CharacterBibleEntry[]>('/api/characters'),
        api<EnvironmentEntry[]>('/api/environments'),
      ]);
      setProjects(p);
      setAssets(a);
      setCharacters(c);
      setEnvironments(e);
      setSelectedProjectId(prev => prev ?? p[0]?.id ?? null);
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshAnalytics = useCallback(async () => {
    try {
      const data = await api<AnalyticsDashboardData>('/api/analytics');
      setAnalytics(data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void refreshState();
    void refreshLibrary();
    void refreshAnalytics();
    const timer = window.setInterval(() => { void refreshState(); }, 2800);
    return () => window.clearInterval(timer);
  }, [refreshState, refreshLibrary, refreshAnalytics]);

  const lang: UILang = state?.settings.language === 'en' ? 'en' : 'vi';
  const copy = t(lang);

  const completedFilms = state ? [...state.jobs.filter(j => j.status === 'completed').reverse(), ...state.examples] : [];
  const activeCount = state
    ? state.jobs.filter(j => !['completed', 'failed', 'canceled', 'skipped'].includes(j.status)).length
    : 0;

  const navItems: {id: NavSection; label: string; icon: React.ReactNode; count?: number}[] = [
    {id: 'dashboard', label: copy.nav.dashboard, icon: <IconDashboard />},
    {id: 'import', label: copy.nav.import, icon: <IconImport />},
    {id: 'create', label: copy.nav.create, icon: <IconClapper />},
    {id: 'storyboard', label: copy.nav.storyboard, icon: <IconStoryboard />, count: projects.length || undefined},
    {id: 'assets', label: copy.nav.assets, icon: <IconAssets />, count: assets.length || undefined},
    {id: 'audio', label: copy.nav.audio, icon: <IconAudio />},
    {id: 'queue', label: copy.nav.queue, icon: <IconQueue />, count: activeCount || undefined},
    {id: 'films', label: copy.nav.films, icon: <IconFilms />, count: completedFilms.length || undefined},
    {id: 'analytics', label: copy.nav.analytics, icon: <IconAnalytics />},
    {id: 'settings', label: copy.nav.settings, icon: <IconSettings />},
  ];

  async function dismissOnboarding() {
    try {
      await api('/api/settings', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({onboarded: true}),
      });
      void refreshState();
    } catch {
      // ignore
    }
  }

  return (
    <div className="studio-shell">
      <aside className="sidebar" aria-label="Điều hướng chính">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">TF</div>
          <div>
            <div className="brand-name">TWIST FACTORY</div>
            <div className="brand-sub">{copy.brandSub}</div>
          </div>
        </div>

        <nav className="nav-list">
          {navItems.map(item => (
            <button
              key={item.id}
              className={`nav-item ${tab === item.id ? 'active' : ''}`}
              onClick={() => {
                setTab(item.id);
                if (item.id !== 'films') setSelectedFilm(null);
              }}
            >
              <span className="nav-icon">{item.icon}</span>
              <span className="nav-label">{item.label}</span>
              {item.count !== undefined && <span className="nav-count tabular">{item.count}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="quiet-meta">{copy.offlineBadge}</div>
          {state && (
            <div className="quiet-meta">
              {state.health.renderer.ready ? 'Renderer sẵn sàng' : 'Thiếu Renderer'} · TTS: {state.health.voice.vi}
            </div>
          )}
        </div>
      </aside>

      <main className="studio-main">
        {toast && (
          <div className={`toast ${toast.kind}`} role="status">
            <span>{toast.msg}</span>
            <button className="btn-ghost" onClick={() => setToast(null)}>Đóng</button>
          </div>
        )}

        {loadErr && !state && (
          <div className="panel notice err">Không thể kết nối máy chủ Studio: {loadErr}</div>
        )}

        {!state ? (
          <div className="panel empty-state">Đang tải không gian sản xuất TWIST FACTORY...</div>
        ) : (
          <>
            {tab === 'dashboard' && (
              <Dashboard
                state={state}
                lang={lang}
                onNavigate={next => setTab(next)}
                onOpenFilm={film => { setSelectedFilm(film); setTab('films'); }}
                onDismissOnboarding={() => void dismissOnboarding()}
              />
            )}

            {tab === 'import' && (
              <ImportWizard
                lang={lang}
                assets={assets}
                onProjectSaved={(saved, openTab) => {
                  void refreshLibrary();
                  void refreshState();
                  setSelectedProjectId(saved.id);
                  if (openTab) setTab(openTab);
                }}
                onAssetsChanged={() => { void refreshLibrary(); void refreshState(); }}
                notify={notify}
              />
            )}

            {tab === 'create' && (
              <CreateProduction
                lang={lang}
                projects={projects}
                selectedProjectId={selectedProjectId}
                onSelectProject={id => setSelectedProjectId(id)}
                onJobQueued={() => { void refreshState(); setTab('queue'); }}
                notify={notify}
              />
            )}

            {tab === 'storyboard' && (
              <StoryboardView
                lang={lang}
                projects={projects}
                selectedProjectId={selectedProjectId}
                assets={assets}
                characters={characters}
                onSelectProject={id => setSelectedProjectId(id)}
                onProjectUpdated={updated => {
                  setProjects(prev => prev.map(p => (p.id === updated.id ? updated : p)));
                }}
                onSendToProduce={proj => {
                  setSelectedProjectId(proj.id);
                  setTab('create');
                }}
                notify={notify}
              />
            )}

            {tab === 'assets' && (
              <AssetLibraryView
                lang={lang}
                assets={assets}
                characters={characters}
                environments={environments}
                onRefresh={() => { void refreshLibrary(); void refreshState(); }}
                notify={notify}
              />
            )}

            {tab === 'audio' && (
              <AudioStudioView
                lang={lang}
                health={state.health}
                projects={projects}
                selectedProjectId={selectedProjectId}
                assets={assets}
                onSelectProject={id => setSelectedProjectId(id)}
                onProjectUpdated={updated => {
                  setProjects(prev => prev.map(p => (p.id === updated.id ? updated : p)));
                }}
                notify={notify}
              />
            )}

            {tab === 'queue' && (
              <QueueView
                lang={lang}
                paused={state.paused}
                jobs={state.jobs}
                onRefresh={() => void refreshState()}
                onOpenFilm={job => { setSelectedFilm(job); setTab('films'); }}
                notify={notify}
              />
            )}

            {tab === 'films' && (
              <FilmsView
                lang={lang}
                films={completedFilms}
                selectedFilm={selectedFilm}
                assets={assets}
                onSelectFilm={setSelectedFilm}
                onRefresh={() => void refreshState()}
                onRevisionQueued={() => { void refreshState(); setTab('queue'); }}
                notify={notify}
              />
            )}

            {tab === 'analytics' && (
              <AnalyticsView
                lang={lang}
                data={analytics}
                films={completedFilms}
                onRefresh={() => void refreshAnalytics()}
                notify={notify}
              />
            )}

            {tab === 'settings' && (
              <SettingsView
                lang={lang}
                state={state}
                onRefresh={() => void refreshState()}
                notify={notify}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
