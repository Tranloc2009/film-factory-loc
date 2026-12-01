import {extname, join} from 'node:path';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fps} from './schema.ts';
import type {Actor, AudioMixConfig, Cue, Film, Scene, Shot, Story} from './schema.ts';
import {decodeWav, encodeWav, getProvider, sampleRate, speech} from './voice.ts';
import {root} from './io.ts';

const platform = process.platform === 'win32' ? 'win32-x64-msvc' : process.platform + '-' + process.arch + '-gnu';
const bundledFfmpeg = process.env.TWIST_FFMPEG ?? join(root, 'node_modules', '@remotion', 'compositor-' + platform, 'ffmpeg' + (process.platform === 'win32' ? '.exe' : ''));

export function captionGroups(text: string, maxLine = 32): string[] {
  const limit = Math.max(18, Math.min(40, maxLine));
  const lines: string[] = [];
  let current = '';
  for (const item of text.trim().split(/\s+/u).filter(Boolean)) {
    const parts = item.match(new RegExp(`.{1,${limit}}`, 'gu')) ?? [];
    for (const word of parts) {
      if (current && current.length + word.length + 1 > limit) { lines.push(current); current = ''; }
      current += (current ? ' ' : '') + word;
    }
  }
  if (current) lines.push(current);
  return Array.from({length: Math.ceil(lines.length / 2)}, (_, i) => lines.slice(i * 2, i * 2 + 2).join('\n'));
}

function sentences(text: string) {
  return text.split('\n').flatMap(paragraph => paragraph.match(/[^.!?…]+(?:[.!?…]+[”"]?|$)/gu) ?? []).flatMap(s => {
    if (s.trim().length < 125) return [s.trim()];
    const groups = captionGroups(s);
    return groups.map(g => g.replace(/\n/g, ' '));
  }).filter(Boolean);
}

function trimNeuralSilence(samples: Float32Array) {
  let first = 0, last = samples.length - 1;
  while (first < last && Math.abs(samples[first]) < 0.009) first++;
  while (last > first && Math.abs(samples[last]) < 0.009) last--;
  return samples.subarray(
    Math.max(0, first - Math.round(sampleRate * 0.055)),
    Math.min(samples.length, last + Math.round(sampleRate * 0.10) + 1),
  );
}

function computeLevels(data: Float32Array, samplesPerFrame: number, frameCount: number): number[] {
  return Array.from({length: Math.max(1, frameCount)}, (_, i) => {
    let max = 0;
    const from = Math.floor(i * samplesPerFrame);
    const to = Math.min(data.length, Math.floor((i + 1) * samplesPerFrame));
    for (let j = from; j < to; j += 8) max = Math.max(max, Math.abs(data[j]));
    return Math.min(1, max * 4);
  });
}

function addCues(text: string, start: number, end: number, maxChars: number, speaker?: Actor['id'], levels?: number[]) {
  const groups = captionGroups(text, maxChars);
  const total = Math.max(1, groups.reduce((n, g) => n + g.length, 0));
  let weight = 0;
  return groups.flatMap(g => {
    const a = start + Math.floor((end - start) * weight / total);
    weight += g.length;
    const b = start + Math.floor((end - start) * weight / total);
    return b > a ? [{start: a, end: b, text: g, speaker, levels: levels?.slice(a - start, b - start)}] : [];
  });
}

export async function loadAnyAudioAsFloat32(filePath: string): Promise<Float32Array> {
  if (extname(filePath).toLowerCase() === '.wav') {
    return decodeWav(await readFile(filePath));
  }
  if (!existsSync(bundledFfmpeg)) {
    throw Error('Cần FFmpeg để giải mã tệp âm thanh MP3/M4A/OGG.');
  }
  const pcmWav = await new Promise<Buffer>((resolve, reject) => {
    const proc = spawn(bundledFfmpeg, ['-v', 'error', '-i', filePath, '-vn', '-c:a', 'pcm_s16le', '-ac', '1', '-ar', String(sampleRate), '-f', 'wav', '-'], {windowsHide: true});
    const out: Buffer[] = [];
    let err = '';
    proc.stdout.on('data', c => out.push(c));
    proc.stderr.on('data', c => { err = (err + String(c)).slice(-1000); });
    proc.once('error', reject);
    proc.once('close', code => code === 0 ? resolve(Buffer.concat(out)) : reject(Error('Không giải mã được âm thanh: ' + err)));
  });
  return decodeWav(pcmWav);
}

export interface PrepareAudioOptions {
  audioConfig?: AudioMixConfig;
  musicFilePath?: string;
  maxSubtitleChars?: number;
  fps?: 30 | 60;
  sceneSuspenseMs?: Record<string, number>;
}

export async function prepareAudio(
  story: Story,
  dir: string,
  cache: string,
  audioImports: Record<string, string>,
  check: () => void,
  options: PrepareAudioOptions = {},
) {
  await mkdir(dir, {recursive: true});
  const activeFps = options.fps ?? fps;
  const samplesPerFrame = sampleRate / activeFps;
  const maxChars = options.maxSubtitleChars ?? 32;
  const cfg = options.audioConfig;
  const shots: Shot[] = [];
  const provider = getProvider(story.language);
  const neural = provider.id.startsWith('piper:') || provider.id.startsWith('edge:');
  const segments: {at: number; samples: Float32Array; gain?: number; kind: 'narration' | 'dialogue'}[] = [];
  let synthesized = 0;
  let start = 0;

  for (const scene of story.scenes) {
    check();
    const cues: Cue[] = [];
    const lines: {speaker?: Actor['id']; text: string}[] = [
      ...sentences(scene.narration).map(text => ({text})),
      ...scene.dialogue.flatMap(({speaker, text}) => sentences(text).map(text => ({speaker, text}))),
    ];
    const suspenseFrames = Math.round(((options.sceneSuspenseMs?.[scene.id] ?? 0) / 1000) * activeFps);
    let cursor = start + (scene.beat === 'hook' ? Math.round(activeFps * 0.14) : Math.round(activeFps * 0.3)) + suspenseFrames;

    const importPath = audioImports[scene.id];
    if (importPath) {
      const data = await loadAnyAudioAsFloat32(importPath);
      if (!data.some(value => Math.abs(value) > 0.015)) throw Error('Cảnh ' + scene.id + ' có âm thanh nhập gần như im lặng.');
      const end = cursor + Math.ceil(data.length / samplesPerFrame);
      const levels = computeLevels(data, samplesPerFrame, end - cursor);
      segments.push({at: cursor, samples: data, gain: cfg?.narrationGain ?? 1, kind: 'narration'});
      cues.push(...addCues(scene.subtitle ?? lines.map(x => x.text).join(' '), cursor, end, maxChars, undefined, levels));
      cursor = end;
    } else {
      for (const [index, line] of lines.entries()) {
        check();
        const charCfg = line.speaker ? cfg?.characterVoices?.[line.speaker] : undefined;
        const delayFrames = charCfg?.delayMs ? Math.round((charCfg.delayMs / 1000) * activeFps) : 0;
        cursor += delayFrames;
        const raw = await speech(cache, line.text, story, line.speaker, scene.beat, provider, charCfg?.voiceProfile, charCfg?.rate ?? 1);
        const data = neural ? trimNeuralSilence(raw) : raw;
        synthesized++;
        const end = cursor + Math.ceil(data.length / samplesPerFrame);
        const levels = computeLevels(data, samplesPerFrame, end - cursor);
        const baseGain = line.speaker ? (cfg?.dialogueGain ?? 1) * (charCfg?.volume ?? 1) : (cfg?.narrationGain ?? 1);
        segments.push({at: cursor, samples: data, gain: (neural && scene.beat === 'ending' ? 0.91 : 1) * baseGain, kind: line.speaker ? 'dialogue' : 'narration'});
        if (scene.subtitle === undefined) cues.push(...addCues(line.text, cursor, end, maxChars, line.speaker, levels));
        const next = lines[index + 1];
        const dramaticPause = scene.beat === 'reveal' || scene.beat === 'ending' || /^[“"]/.test(next?.text ?? '');
        cursor = end + (next && neural ? Math.round((dramaticPause ? 0.34 : 0.17) * activeFps) : Math.round(0.1 * activeFps));
      }
      if (scene.subtitle !== undefined && (lines.length || scene.subtitle.trim())) {
        cues.push(...addCues(scene.subtitle, start + 4, lines.length ? Math.max(start + 5, cursor - 3) : start + Math.floor(scene.seconds * activeFps), maxChars));
      }
    }
    const frames = Math.max(Math.round(scene.seconds * activeFps), cursor - start + Math.round(activeFps * 0.34));
    shots.push({...scene, start, frames, cues});
    start += frames;
  }
  if (start / activeFps > 155) throw Error('Âm thanh làm phim dài trên 155 giây. Hãy rút ngắn lời thoại.');

  const musicSamples = options.musicFilePath ? await loadAnyAudioAsFloat32(options.musicFilePath).catch(() => undefined) : undefined;
  const film: Film = {story, shots, frames: start, fps: activeFps, voiceProvider: synthesized ? provider.id : undefined};
  const mix = mixAudio(film, segments, cfg, musicSamples);
  await writeFile(join(dir, 'mix.wav'), encodeWav(mix.samples));
  return {
    film,
    peakDb: mix.peakDb,
    spokenClips: segments.length,
    clippedSamples: mix.clippedSamples,
    silenceRatio: mix.silenceRatio,
  };
}

const bySound: Record<Scene['sounds'][number], {freq: number; seconds: number; gain: number; noise: number}> = {
  step: {freq: 88, seconds: 0.18, gain: 0.1, noise: 0.3}, door: {freq: 68, seconds: 0.7, gain: 0.12, noise: 0.45},
  knock: {freq: 156, seconds: 0.22, gain: 0.13, noise: 0.25}, ping: {freq: 830, seconds: 0.54, gain: 0.095, noise: 0},
  rain: {freq: 67, seconds: 4, gain: 0.032, noise: 0.9}, wind: {freq: 52, seconds: 2, gain: 0.065, noise: 0.7},
  heart: {freq: 56, seconds: 0.43, gain: 0.13, noise: 0}, rise: {freq: 91, seconds: 1.3, gain: 0.105, noise: 0.15},
  impact: {freq: 57, seconds: 0.73, gain: 0.13, noise: 0.34}, room: {freq: 51, seconds: 3, gain: 0.026, noise: 0.23},
  elevator: {freq: 525, seconds: 0.63, gain: 0.1, noise: 0.03}, cut: {freq: 225, seconds: 0.26, gain: 0.08, noise: 0.5},
};
const tau = Math.PI * 2;

function mixAudio(
  film: Film,
  segments: {at: number; samples: Float32Array; gain?: number}[],
  cfg?: AudioMixConfig,
  importedMusic?: Float32Array,
) {
  const activeFps = film.fps ?? fps;
  const samplesPerFrame = sampleRate / activeFps;
  const length = Math.ceil(film.frames * samplesPerFrame);
  const voice = new Float32Array(length), duck = new Float32Array(length), mix = new Float32Array(length);
  const duckStrength = cfg?.duckingStrength ?? 0.74;
  const musicGain = cfg?.musicGain ?? 0.85;
  const sfxGain = cfg?.sfxGain ?? 0.95;

  for (const clip of segments) {
    const from = Math.round(clip.at * samplesPerFrame), to = Math.min(length, from + clip.samples.length);
    let max = 0;
    for (let i = 0; i < clip.samples.length; i++) max = Math.max(max, Math.abs(clip.samples[i]));
    const scale = 0.65 * (clip.gain ?? 1) / Math.max(0.20, max);
    for (let i = from; i < to; i++) voice[i] += clip.samples[i - from] * scale;
    const fade = Math.round(0.16 * sampleRate);
    for (let i = Math.max(0, from - fade); i < Math.min(length, to + fade); i++) {
      const envelope = i < from ? (i - from + fade) / fade : i > to ? (to + fade - i) / fade : 1;
      duck[i] = Math.max(duck[i], envelope);
    }
  }

  let rnd = 365;
  const noise = () => { rnd = (1664525 * rnd + 1013904223) >>> 0; return rnd / 2147483648 - 1; };

  for (const scene of film.shots) {
    const from = Math.round(scene.start * samplesPerFrame), to = Math.round((scene.start + scene.frames) * samplesPerFrame);
    const harmonic = scene.music === 'soft' ? [110, 164.81, 220] : [55, 82.41, 116.54];
    if (scene.music !== 'none') {
      for (let i = from; i < Math.min(to, length); i++) {
        const envelope = Math.min(1, (i - from) / 3600, (to - i) / 7200);
        if (importedMusic && importedMusic.length > 0) {
          mix[i] += importedMusic[i % importedMusic.length] * envelope * (1 - duck[i] * duckStrength) * 0.24 * musicGain;
        } else {
          const t = i / sampleRate;
          const beat = 0.54 + 0.46 * Math.sin(t * 0.92 + Math.sin(t * 0.26)) ** 2;
          const tone = Math.sin(tau * harmonic[0] * t) * 0.47 + Math.sin(tau * harmonic[1] * t) * 0.28 + Math.sin(tau * harmonic[2] * t) * 0.22;
          mix[i] += tone * beat * envelope * (1 - duck[i] * duckStrength) * 0.104 * musicGain;
        }
      }
    }
    for (const [k, sound] of scene.sounds.entries()) {
      const seq = sound === 'step' ? [0, 0.46, 0.92, 1.38] : sound === 'knock' ? [0, 0.27, 0.61] : sound === 'heart' ? [0, 0.53, 1.15] : [0];
      const fx = bySound[sound];
      const entry = sound === 'rise' ? 0.65 : sound === 'ping' ? 0.13 : 0.27 + k * 0.38;
      for (const lag of seq) {
        const begin = from + Math.round((entry + lag) * sampleRate);
        let smoothed = 0;
        for (let j = 0; j < fx.seconds * sampleRate && begin + j < Math.min(to, length); j++) {
          const t = j / sampleRate, r = t / fx.seconds;
          smoothed = smoothed * 0.68 + noise() * 0.32;
          const envelope = Math.min(1, r * 28) * (sound === 'rise' ? Math.sin(Math.PI * r) : Math.pow(1 - r, 2));
          const phase = tau * fx.freq * t * (sound === 'rise' ? 1 + r : sound === 'impact' ? 1 - r * 0.4 : 1);
          mix[begin + j] += (Math.sin(phase) * (1 - fx.noise) + smoothed * fx.noise) * envelope * fx.gain * sfxGain * (1 - duck[begin + j] * 0.37);
        }
      }
    }
  }

  let peak = 0;
  let silent = 0;
  for (let i = 0; i < length; i++) {
    mix[i] += voice[i];
    const abs = Math.abs(mix[i]);
    peak = Math.max(peak, abs);
    if (abs < 0.004) silent++;
  }
  const maxPeakLinear = Math.pow(10, (cfg?.truePeakDb ?? -1) / 20);
  const ceiling = Math.min(0.87, maxPeakLinear);
  const gain = peak > ceiling ? ceiling / peak : 1;
  let clippedSamples = 0;
  for (let i = 0; i < length; i++) {
    if (gain !== 1) mix[i] *= gain;
    if (Math.abs(mix[i]) >= 0.995) clippedSamples++;
  }
  return {
    samples: mix,
    peakDb: 20 * Math.log10(Math.max(0.00001, peak * gain)),
    clippedSamples,
    silenceRatio: length ? Number((silent / length).toFixed(3)) : 1,
  };
}

export function subtitles(film: Film) {
  const activeFps = film.fps ?? fps;
  const timestamp = (frame: number) => {
    const ms = Math.round(frame * 1000 / activeFps);
    return [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60].map(n => String(n).padStart(2, '0')).join(':') + ',' + String(ms % 1000).padStart(3, '0');
  };
  return film.shots.flatMap(s => s.cues).map((c, i) => [i + 1, timestamp(c.start) + ' --> ' + timestamp(c.end), c.text, ''].join('\r\n')).join('\r\n');
}

export function subtitlesVtt(film: Film) {
  const activeFps = film.fps ?? fps;
  const timestamp = (frame: number) => {
    const ms = Math.round(frame * 1000 / activeFps);
    return [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60].map(n => String(n).padStart(2, '0')).join(':') + '.' + String(ms % 1000).padStart(3, '0');
  };
  const body = film.shots.flatMap(s => s.cues).map(c => `${timestamp(c.start)} --> ${timestamp(c.end)}\n${c.text}`).join('\n\n');
  return 'WEBVTT\n\n' + body + '\n';
}
