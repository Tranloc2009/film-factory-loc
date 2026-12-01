import React, {useEffect, useState} from 'react';
import {AbsoluteFill, Composition, registerRoot, useCurrentFrame, delayRender, continueRender, cancelRender} from 'remotion';
import {ActorArt, Atmosphere, clamp, PropArt, SetArt} from './art.tsx';
import {camera, parallaxOffset} from './camera.ts';
import {palettes} from './assets.ts';
import {tomorrow} from './examples.ts';
import {fps} from './schema.ts';
import type {Film, ResolvedLayer} from './schema.ts';

function collectImageSources(film: Film): string[] {
  const urls = new Set<string>();
  if (film.background) urls.add(film.background);
  for (const shot of film.shots) {
    const v = shot.visuals;
    if (!v) continue;
    if (v.backgroundDataUrl) urls.add(v.backgroundDataUrl);
    for (const l of [...v.midgroundLayers, ...v.foregroundLayers, ...v.propLayers]) {
      if (l.dataUrl) urls.add(l.dataUrl);
    }
    for (const c of Object.values(v.characterCutouts)) {
      if (c) urls.add(c);
    }
  }
  return [...urls];
}

function LayerImage({
  layer, cam, local, frames, blur,
}: {
  layer: ResolvedLayer;
  cam: ReturnType<typeof camera>;
  local: number;
  frames: number;
  blur?: number;
}) {
  const p = parallaxOffset(cam, layer.depth);
  const enterProgress = clamp(local / 12);
  const exitProgress = clamp((frames - local) / 10);
  let opacity = layer.opacity;
  let animDx = 0;
  let animDy = 0;
  let animScale = 1;
  if (layer.enter === 'fade') opacity *= enterProgress;
  if (layer.exit === 'fade') opacity *= exitProgress;
  if (layer.enter === 'slide-left') animDx += (1 - enterProgress) * 80;
  if (layer.enter === 'slide-right') animDx -= (1 - enterProgress) * 80;
  if (layer.enter === 'slide-up') animDy += (1 - enterProgress) * 60;
  if (layer.enter === 'zoom') animScale *= 0.88 + 0.12 * enterProgress;

  const totalScale = layer.scale * p.scale * animScale;
  const tx = layer.x + p.dx + animDx;
  const ty = layer.y + p.dy + animDy;
  return (
    <g
      transform={`translate(${tx} ${ty}) rotate(${layer.rotation}) scale(${totalScale})`}
      opacity={opacity}
      style={{
        mixBlendMode: layer.blendMode !== 'normal' ? (layer.blendMode as React.CSSProperties['mixBlendMode']) : undefined,
        filter: blur && blur > 0 ? `blur(${blur}px)` : undefined,
      }}
    >
      <image href={layer.dataUrl} x="-270" y="-480" width="540" height="960" preserveAspectRatio="xMidYMid meet"/>
    </g>
  );
}

const FilmComposition = ({film}: {film: Film}) => {
  const imageSources = collectImageSources(film);
  const [assetsHandle] = useState(() => (imageSources.length ? delayRender('Đợi tài nguyên hình ảnh của phim') : undefined));

  useEffect(() => {
    if (assetsHandle === undefined || !imageSources.length) return;
    let alive = true;
    void Promise.all(
      imageSources.map(src => new Promise<void>((resolve, reject) => {
        const img = new Image();
        img.src = src;
        void img.decode().then(() => resolve(), () => reject(Error('Không giải mã được tài nguyên hình ảnh.')));
      })),
    ).then(
      () => { if (alive) continueRender(assetsHandle); },
      err => { if (alive) cancelRender(err instanceof Error ? err : Error(String(err))); },
    );
    return () => { alive = false; };
  }, [assetsHandle]);

  const frame = useCurrentFrame();
  const activeFps = film.fps ?? fps;
  const shot = film.shots.find(s => frame < s.start + s.frames) ?? film.shots.at(-1)!;
  const local = frame - shot.start;
  const t = local / activeFps;
  const p = palettes[film.story.style];
  const c = camera(shot, local, activeFps);
  const cue = shot.cues.find(s => frame >= s.start && frame < s.end);
  const visualMode = film.visualMode ?? film.manifest?.production.visualMode ?? 'hybrid';
  const preset = film.subtitleConfig?.style ?? film.story.subtitleStyle;
  const subY = film.subtitleConfig?.verticalPosition ?? 725;
  const lineGap = film.subtitleConfig?.lineSpacing ?? 27;

  const visuals = shot.visuals;
  const comp = visuals?.composition;
  const bgDataUrl = visuals?.backgroundDataUrl ?? film.background;
  const useCustomBg = visualMode !== 'procedural' && Boolean(bgDataUrl);
  const bgParallax = parallaxOffset(c, comp?.camera?.parallaxBg ?? 0.15);
  const charParallax = parallaxOffset(c, comp?.camera?.parallaxChar ?? 0.8);

  const opens = shot.actors.some(a => a.action === 'open-door') ? clamp((t - 0.75) / 2) : 0;

  // Transitions (7 modes)
  const tr = shot.transition;
  const transitionOpacity =
    tr === 'flash' ? Math.max(0, 0.64 - local * 0.15) :
    tr === 'fade' ? Math.max(0, 0.85 - local * 0.06) :
    tr === 'light' ? Math.max(0, 0.52 - local * 0.08) :
    0;
  const directionalShift = tr === 'directional' && local < 10 ? (1 - local / 10) * 90 : 0;

  const rackBlur = shot.move === 'focus' && local < 19 ? (19 - local) / 14 : 0;
  const bgBlur = (comp?.effects?.backgroundBlur ?? 0) + rackBlur;
  const fgBlur = comp?.effects?.foregroundBlur ?? 0;

  // Artwork-only Ken Burns gentle drift
  const kenBurnsScale = visualMode === 'artwork' ? 1.04 + 0.06 * c.progress : 1;

  const lines = cue?.text.split('\n') ?? [];
  const scale = c.zoom;
  const cueProgress = cue ? clamp((frame - cue.start) / Math.max(1, cue.end - cue.start)) : 0;
  const kineticScale = preset === 'kinetic' ? 0.94 + 0.08 * Math.sin(Math.min(1, cueProgress * 5) * Math.PI * 0.5) : 1;

  return <AbsoluteFill style={{background: p.ink, fontFamily: 'Arial, sans-serif'}}>
    <svg viewBox="0 0 540 960" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <g transform={'translate(' + (270 + c.x + directionalShift) + ' ' + (462 + c.y) + ') rotate(' + c.angle + ') scale(' + scale + ') translate(-270 -462)'}>
        {/* Background Layer */}
        <g
          transform={`translate(${bgParallax.dx} ${bgParallax.dy}) scale(${bgParallax.scale * kenBurnsScale})`}
          style={{filter: bgBlur > 0.05 ? `blur(${bgBlur.toFixed(2)}px)` : undefined}}
        >
          <SetArt shot={shot} p={p} t={t} offset={c.x}/>
          {useCustomBg && bgDataUrl && (
            <image href={bgDataUrl} x="-172" y="-244" width="884" height="1448" preserveAspectRatio="xMidYMid slice"/>
          )}
        </g>

        {/* Midground Imported Layers (2.5D / Hybrid) */}
        {visualMode !== 'procedural' && visuals?.midgroundLayers.map((layer, i) => (
          <LayerImage key={'mid-' + i} layer={layer} cam={c} local={local} frames={shot.frames}/>
        ))}

        {/* Back Props */}
        {visualMode !== 'artwork' && shot.props.filter(a => ['door', 'clock', 'tv', 'computer', 'mirror', 'desk'].includes(a.id)).map((prop, i) => (
          <PropArt key={i} prop={prop} t={t} opens={opens}/>
        ))}

        {/* Characters (Imported Cutouts or SVG Rigs) */}
        {visualMode !== 'artwork' && shot.actors.map((actor, i) => (
          <ActorArt
            key={actor.id + '-' + i}
            actor={actor}
            frame={local}
            talk={actor.action === 'talk' || cue?.speaker === actor.id}
            level={cue?.levels?.[frame - cue.start] ?? (0.25 + 0.15 * Math.sin(local * 0.55))}
            offset={charParallax.dx + c.x * 0.13}
            cutoutDataUrl={visualMode !== 'procedural' ? visuals?.characterCutouts?.[actor.id] : undefined}
            light={shot.light}
            hideMouth={comp?.lipSyncMode === 'hidden'}
          />
        ))}

        {/* Front Props & Imported Prop Layers */}
        {visualMode !== 'artwork' && shot.props.filter(a => !['door', 'clock', 'tv', 'computer', 'mirror', 'desk'].includes(a.id)).map((prop, i) => (
          <PropArt key={i} prop={prop} t={t} opens={opens}/>
        ))}
        {visualMode !== 'procedural' && visuals?.propLayers.map((layer, i) => (
          <LayerImage key={'prop-' + i} layer={layer} cam={c} local={local} frames={shot.frames}/>
        ))}

        {/* Foreground Depth Layers */}
        {visualMode !== 'procedural' && visuals?.foregroundLayers.map((layer, i) => (
          <LayerImage key={'fg-' + i} layer={layer} cam={c} local={local} frames={shot.frames} blur={fgBlur}/>
        ))}
      </g>

      {/* Atmospheric Lighting, Particles, Film Grain & Vignette */}
      <Atmosphere shot={shot} p={p} t={t} effects={comp?.effects}/>

      {/* Transition Overlay */}
      {transitionOpacity > 0 && (
        <rect width="540" height="960" fill={tr === 'flash' || tr === 'light' ? p.rim : '#0b1022'} opacity={transitionOpacity}/>
      )}

      {/* Professional Subtitle Layer (6 Presets, TikTok Safe Zone aware) */}
      {lines.length > 0 && (
        <g transform={preset === 'kinetic' ? `translate(270 ${subY}) scale(${kineticScale}) translate(-270 ${-subY})` : undefined}>
          <rect
            x={preset === 'minimal' ? 54 : preset === 'dialogue' ? 46 : 36}
            y={subY - 26 - (lines.length - 1) * (lineGap * 0.5)}
            width={preset === 'minimal' ? 432 : preset === 'dialogue' ? 448 : 468}
            height={lines.length === 1 ? 46 : 46 + lineGap}
            rx={preset === 'bold' ? 6 : 10}
            fill={preset === 'dialogue' ? '#171329' : '#0f1120'}
            stroke={preset === 'dialogue' ? p.rim : 'none'}
            strokeOpacity={preset === 'dialogue' ? 0.42 : 0}
            strokeWidth={1.5}
            opacity={preset === 'minimal' ? 0.36 : 0.82}
          />
          {preset === 'cinematic' && <path d={`M52 ${subY - 24 - (lines.length - 1) * (lineGap * 0.5)}h36`} stroke={p.rim} strokeWidth="3" opacity=".82"/>}
          {lines.map((line, i) => (
            <text
              key={i}
              x="270"
              y={subY + 3 + i * lineGap - (lines.length - 1) * (lineGap * 0.5)}
              textAnchor="middle"
              fontFamily="Arial, sans-serif"
              fontSize={preset === 'bold' || preset === 'kinetic' ? 24 : preset === 'minimal' ? 19 : 21.5}
              stroke="#080b18"
              strokeWidth={preset === 'bold' ? 3 : 2.4}
              paintOrder="stroke"
              fontWeight={preset === 'minimal' ? 500 : 700}
              fill="#fffdf7"
            >
              {(preset === 'karaoke' || preset === 'kinetic') && cue ? line.split(' ').map((word, j) => {
                const previous = lines.slice(0, i).reduce((n, item) => n + item.split(' ').length, 0);
                const totalWords = Math.max(1, lines.join(' ').split(' ').length);
                const active = Math.floor(cueProgress * totalWords);
                return <tspan key={j} fill={active === previous + j ? p.rim : undefined}>{j ? ' ' : ''}{word}</tspan>;
              }) : line}
            </text>
          ))}
        </g>
      )}
    </svg>
  </AbsoluteFill>;
};

let start = 0;
const exampleFilm: Film = {
  story: tomorrow,
  shots: tomorrow.scenes.map(s => {
    const frames = Math.round(s.seconds * fps);
    const result = {...s, start, frames, cues: []};
    start += frames;
    return result;
  }),
  frames: Math.round(tomorrow.scenes.reduce((n, s) => n + s.seconds * fps, 0)),
};

const Root = () => (
  <Composition
    id="TwistFilm"
    width={1080}
    height={1920}
    fps={fps}
    durationInFrames={exampleFilm.frames}
    component={FilmComposition}
    defaultProps={{film: exampleFilm}}
    calculateMetadata={({props}) => ({
      durationInFrames: props.film.frames,
      fps: props.film.fps ?? fps,
    })}
  />
);
registerRoot(Root);
