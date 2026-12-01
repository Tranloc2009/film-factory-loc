import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {detectScriptFormat, inspectScriptImport, requestSchema} from '../src/story.ts';
import {buildExternalWriterToolkit} from '../src/toolkit.ts';
import {
  assetHasLicenseWarning, parseSafeZip, sanitizeSvgBuffer, validateAssetBuffer
} from '../src/asset-store.ts';
import {analyzeStoryDirection, balanceShotSequence} from '../src/director.ts';
import {buildAnalyticsDashboard, computeMetrics, generateImprovementSuggestions} from '../src/analytics.ts';
import {subtitlesVtt} from '../src/audio.ts';
import {tomorrow} from '../src/examples.ts';
import {buildDefaultManifest, productionManifestSchema} from '../src/schema.ts';
import {storyToMarkdown} from '../src/render.ts';

// Helper to build a minimal uncompressed ZIP archive in memory (method = 0 store)
function buildZip(entries: {name: string; data: Buffer}[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(entry.data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    localParts.push(local, nameBuf, entry.data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(entry.data.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += 30 + nameBuf.length + entry.data.length;
  }
  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cdBuf, eocd]);
}

// 1. Markdown Screenplay import + warnings
test('Markdown screenplay import parses scenes, twists, camera, and warns on unknown keys', () => {
  const md = `# TITLE: Căn phòng số 404
LANGUAGE: Vietnamese
GENRE: Mystery
CUSTOM_META: ignored-with-warning

## SCENE 01 — APARTMENT — NIGHT
DURATION: 5 seconds
BEAT: hook
VISUAL: Minh nhìn đồng hồ dừng ở 00:04.
NARRATION: Đồng hồ trong phòng Minh dừng đúng lúc không giờ bốn phút.
CHARACTER: student
ACTION: read-message
EXPRESSION: surprised
CAMERA: close
CAMERA_MOVE: dolly-in
PROP: clock
SOUND: ping
MUSIC: tense
UNKNOWN_TAG: something

## SCENE 02 — HALLWAY — FLICKER
DURATION: 6 seconds
BEAT: ending
VISUAL: Cửa hành lang khép lại từ bên trong.
NARRATION: Cậu nhận ra tiếng bước chân không đến từ bên ngoài mà từ chiếc loa cũ.
CHARACTER: student
ACTION: turn
EXPRESSION: afraid
CAMERA: medium
CAMERA_MOVE: reveal
SOUND: impact
MUSIC: soft

TWIST 01: Tiếng bước chân phát từ chiếc loa ghi âm cũ trong phòng
SCENE: scene-2
BELIEF: Có người đứng ngoài hành lang
CAUSE: Loa cũ tự phát lại đoạn thu âm hôm qua
CLUES: scene-1
`;
  assert.equal(detectScriptFormat(md), 'markdown');
  const res = inspectScriptImport(md);
  assert.equal(res.ok, true);
  assert.equal(res.format, 'markdown');
  assert.equal(res.story?.title, 'Căn phòng số 404');
  assert.equal(res.story?.scenes.length, 2);
  assert.equal(res.story?.twists.length, 1);
  assert(res.warnings.some(w => w.field === 'UNKNOWN_TAG'));
  assert(res.manifest?.schemaVersion === 1);
});

// 2. SRT & VTT import
test('SRT and VTT subtitle scripts import cleanly into valid scenes', () => {
  const srt = `1
00:00:00,000 --> 00:00:04,500
Tôi mở cửa phòng và thấy bức ảnh rơi dưới sàn.

2
00:00:04,500 --> 00:00:09,000
Nhưng trong ảnh lại có bóng người đứng ngay sau lưng tôi.
`;
  assert.equal(detectScriptFormat(srt), 'srt');
  const srtRes = inspectScriptImport(srt);
  assert.equal(srtRes.ok, true);
  assert.equal(srtRes.story?.scenes.length, 2);
  assert.equal(srtRes.story?.scenes[0].seconds, 4.5);

  const vtt = `WEBVTT

00:00:00.000 --> 00:00:03.500
The elevator stopped on floor thirteen.

00:00:03.500 --> 00:00:08.000
My building only has twelve floors.
`;
  assert.equal(detectScriptFormat(vtt), 'vtt');
  const vttRes = inspectScriptImport(vtt, {language: 'en'});
  assert.equal(vttRes.ok, true);
  assert.equal(vttRes.story?.scenes.length, 2);
});

// 3. Invalid JSON & enum errors produce structured errors + Repair Prompt
test('invalid JSON and enum errors generate structured error list and copyable repair prompt', () => {
  const badSyntax = inspectScriptImport('{"title":"Broken"');
  assert.equal(badSyntax.ok, false);
  assert(badSyntax.errors.length >= 1);
  assert(badSyntax.repairPrompt?.includes('CÁC LỖI CẦN SỬA'));

  const badEnum = inspectScriptImport(
    JSON.stringify({...tomorrow, scenes: [tomorrow.scenes[0], {...tomorrow.scenes[1], location: 'mars-base'}]}),
  );
  assert.equal(badEnum.ok, false);
  assert(badEnum.errors.some(e => e.field === 'location'));
  assert(badEnum.repairPrompt?.includes('hallway'));
});

// 4. External Writer Toolkit generates all 8 templates synced with live schema enums
test('External Writer Toolkit produces 8 complete templates for every profile', () => {
  for (const profile of ['tiktok-discovery', 'tiktok-story', 'creator-rewards', 'serialized-mystery', 'psychological-thriller'] as const) {
    const bundle = buildExternalWriterToolkit(profile, 'vi', 'Chiếc đồng hồ chạy ngược');
    assert.equal(Object.keys(bundle.templates).length, 8);
    assert(bundle.fullExportMarkdown.includes('Chiếc đồng hồ chạy ngược'));
    assert(bundle.templates.schema.includes('dutch-angle'));
    assert(bundle.templates.characterBible.includes('student'));
  }
});

// 5. Asset validation, SVG XSS sanitization, SHA-256 deduplication, License warnings
test('asset validation rejects XSS SVG and accepts clean SVG with deterministic SHA-256', () => {
  const xssSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.throws(() => sanitizeSvgBuffer(xssSvg), /SVG không an toàn/);

  const onclickSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="fetch(1)"></svg>');
  assert.throws(() => sanitizeSvgBuffer(onclickSvg), /SVG không an toàn/);

  const extRefSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>');
  assert.throws(() => sanitizeSvgBuffer(extRefSvg), /SVG không an toàn/);

  const cleanSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 960"><rect width="540" height="960" fill="#121420"/></svg>');
  const a = validateAssetBuffer(cleanSvg, 'bg-room.svg', 'image/svg+xml');
  const b = validateAssetBuffer(cleanSvg, 'copy.svg', 'image/svg+xml');
  assert.equal(a.sha256, b.sha256);
  assert.equal(a.width, 540);
  assert.equal(a.height, 960);
  assert.equal(a.hasTransparency, true);

  assert.equal(assetHasLicenseWarning({license: '', commercialConfirmed: false} as never), true);
  assert.equal(assetHasLicenseWarning({license: 'CC0', commercialConfirmed: true} as never), false);
});

// 6. Safe ZIP extraction & path traversal blocking
test('parseSafeZip extracts valid archives and blocks path traversal attacks', () => {
  const safeZip = buildZip([
    {name: 'script.md', data: Buffer.from('# TITLE: Test')},
    {name: 'backgrounds/bg1.svg', data: Buffer.from('<svg viewBox="0 0 540 960"></svg>')},
  ]);
  const entries = parseSafeZip(safeZip);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].name, 'script.md');

  const evilZip = buildZip([{name: '../../../etc/passwd', data: Buffer.from('x')}]);
  assert.throws(() => parseSafeZip(evilZip), /không an toàn/);

  const absZip = buildZip([{name: '/etc/shadow', data: Buffer.from('x')}]);
  assert.throws(() => parseSafeZip(absZip), /không an toàn/);
});

// 7. Camera Director & Story QC + deterministic shot balancer
test('director detects repetitive shots and balanceShotSequence preserves 100% of narration', () => {
  const repetitive = {
    ...tomorrow,
    scenes: tomorrow.scenes.map(s => ({...s, shot: 'medium' as const, move: 'pan' as const})),
  };
  const qcBefore = analyzeStoryDirection(repetitive, 'tiktok-discovery');
  assert.equal(qcBefore.checks.shotVariety, false);
  assert(qcBefore.findings.some(f => f.code === 'repetitive-shot'));

  const balanced = balanceShotSequence(repetitive);
  assert.deepEqual(balanced.scenes.map(s => s.narration), repetitive.scenes.map(s => s.narration));
  const qcAfter = analyzeStoryDirection(balanced, 'tiktok-discovery');
  assert.equal(qcAfter.checks.shotVariety, true);
});

// 8. ProductionManifest backward compatibility & VTT / Markdown export
test('ProductionManifest builds valid defaults and exports WebVTT & Markdown', () => {
  const manifest = buildDefaultManifest(tomorrow, {profile: 'tiktok-story', visualMode: 'hybrid', fps: 30});
  assert.equal(productionManifestSchema.parse(manifest).schemaVersion, 1);
  const film = {
    story: tomorrow,
    fps: 30 as const,
    frames: 300,
    shots: [{...tomorrow.scenes[0], start: 0, frames: 150, cues: [{start: 10, end: 90, text: 'Điện thoại tôi rung.'}]}],
  };
  const vtt = subtitlesVtt(film);
  assert(vtt.startsWith('WEBVTT'));
  assert(vtt.includes('00:00:00.333 --> 00:00:03.000'));
  const mdOut = storyToMarkdown(film);
  assert(mdOut.includes('# TITLE: Tin nhắn từ ngày mai'));
  assert(mdOut.includes('## SCENE 01'));
});

// 9. Manual Analytics math & transparent deterministic suggestions
test('manual TikTok analytics computes transparent KPIs and rule-based suggestions', () => {
  const input = {
    episodeId: 'ep-1', title: 'Tập 1', genre: 'Mystery' as const, hookType: 'Câu hỏi',
    openingShot: 'close' as const, subtitleStyle: 'cinematic' as const, visualMode: 'hybrid' as const,
    storyStructure: '2-twist', checkpoint: '24h' as const,
    views: 10000, likes: 800, comments: 50, shares: 220, favorites: 150, newFollowers: 90,
    avgWatchSeconds: 18, completionRate: 19, videoDuration: 50, searchTrafficPct: 18, retentionNotes: 'Tụt nhẹ ở giây 3',
  };
  const m = computeMetrics(input);
  assert.equal(m.likeRate, 8);
  assert.equal(m.shareRate, 2.2);
  assert.equal(m.avgWatchPct, 36);

  const dash = buildAnalyticsDashboard([{...input, id: '1', recordedAt: new Date().toISOString(), metrics: m}]);
  assert.equal(dash.summary.totalViews, 10000);
  const rules = generateImprovementSuggestions(dash.records).map(s => s.rule);
  assert(rules.includes('low-watch-pct'));
  assert(rules.includes('low-completion'));
  assert(rules.includes('strong-shares'));
  assert(rules.includes('strong-search'));
});

// 10. Zero runtime AI API / LLM / Ollama static compliance scan
test('ZERO runtime AI API, Gemini, OpenAI, Anthropic, or Ollama references exist in src/', async () => {
  const forbidden = /\b(GEMINI_API_KEY|GEMINI_MODEL|@google\/genai|OPENAI_API_KEY|ANTHROPIC_API_KEY|ollamaProvider|11434|api\.openai\.com|api\.anthropic\.com)\b/i;
  async function scan(dir: string): Promise<string[]> {
    const entries = await readdir(dir, {withFileTypes: true});
    const hits: string[] = [];
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) hits.push(...await scan(full));
      else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
        const text = await readFile(full, 'utf8');
        if (forbidden.test(text)) hits.push(full);
      }
    }
    return hits;
  }
  const srcHits = await scan(join(process.cwd(), 'src'));
  assert.deepEqual(srcHits, [], 'Found forbidden runtime AI API / Ollama reference in: ' + srcHits.join(', '));
});
