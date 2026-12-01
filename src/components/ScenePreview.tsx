import React from 'react';
import {ActorArt, Atmosphere, PropArt, SetArt} from '../art.tsx';
import {palettes} from '../assets.ts';
import type {Shot} from '../schema.ts';
import type {Scene, Story, SubtitleConfig} from './types.ts';

interface ScenePreviewProps {
  scene: Scene;
  style?: Story['style'];
  backgroundUrl?: string;
  characterCutouts?: Record<string, string>;
  subtitleText?: string;
  subtitleConfig?: Partial<SubtitleConfig>;
  showSafeZone?: boolean;
  compact?: boolean;
}

export function ScenePreview({
  scene,
  style = 'cinematic',
  backgroundUrl,
  characterCutouts,
  subtitleText,
  subtitleConfig,
  showSafeZone = false,
  compact = false,
}: ScenePreviewProps) {
  const palette = palettes[style] ?? palettes.cinematic;
  const subY = subtitleConfig?.verticalPosition ?? 725;
  const subStyle = subtitleConfig?.style ?? 'cinematic';
  const caption = (subtitleText ?? scene.subtitle ?? scene.narration ?? scene.dialogue[0]?.text ?? '').trim();
  const shortLines = caption
    ? caption.slice(0, 62).split(/\s+/).reduce<string[]>((acc, w) => {
        if (!acc.length || (acc[acc.length - 1] + ' ' + w).length > 26) acc.push(w);
        else acc[acc.length - 1] += ' ' + w;
        return acc;
      }, []).slice(0, 2)
    : [];

  const mockShot: Shot = {
    ...scene,
    start: 0,
    frames: Math.round(scene.seconds * 30),
    cues: [],
  };

  return (
    <div className={`scene-preview ${compact ? 'compact' : ''}`}>
      <svg viewBox="0 0 540 960" className="scene-preview-svg" aria-label={`Xem trước cảnh ${scene.id}`}>
        {backgroundUrl ? (
          <g>
            <rect width="540" height="960" fill={palette.shadow} />
            <image href={backgroundUrl} width="540" height="960" preserveAspectRatio="xMidYMid slice" />
            <rect width="540" height="960" fill="#060812" opacity="0.22" />
          </g>
        ) : (
          <SetArt shot={mockShot} p={palette} offset={0} t={1.2} />
        )}

        {scene.props.map((prop, i) => (
          <PropArt key={prop.id + i} prop={prop} t={1.2} opens={0} />
        ))}

        {scene.actors.map((actor, i) => (
          <ActorArt
            key={actor.id + i}
            actor={actor}
            frame={36}
            talk={false}
            level={0}
            offset={0}
            cutoutDataUrl={characterCutouts?.[actor.id]}
            light={scene.light}
          />
        ))}

        <Atmosphere shot={mockShot} p={palette} t={1.2} />

        {shortLines.length > 0 && (
          <g>
            {subStyle !== 'minimal' && (
              <rect
                x={46}
                y={subY - 28}
                width={448}
                height={shortLines.length * 26 + 22}
                rx={10}
                fill={subStyle === 'bold' ? '#07080e' : '#090b13'}
                opacity={0.78}
              />
            )}
            {shortLines.map((line, idx) => (
              <text
                key={idx}
                x={270}
                y={subY + idx * 26}
                textAnchor="middle"
                fill={subStyle === 'karaoke' ? '#ffe566' : '#f7f8ff'}
                fontSize={subStyle === 'bold' ? 23 : 20}
                fontWeight={subStyle === 'bold' ? 900 : 700}
                stroke="#05070e"
                strokeWidth="3.2"
                paintOrder="stroke"
              >
                {line}
              </text>
            ))}
          </g>
        )}

        {showSafeZone && (
          <g className="safe-zone-guide">
            <rect x="0" y="0" width="540" height="125" fill="#ef4444" opacity="0.22" />
            <line x1="0" y1="125" x2="540" y2="125" stroke="#ef4444" strokeWidth="2" strokeDasharray="8 6" />
            <text x="16" y="34" fill="#fecaca" fontSize="16" fontWeight="700">Vùng thanh trên TikTok</text>

            <rect x="444" y="420" width="96" height="390" fill="#f59e0b" opacity="0.22" />
            <line x1="444" y1="420" x2="444" y2="810" stroke="#f59e0b" strokeWidth="2" strokeDasharray="8 6" />
            <circle cx="492" cy="500" r="20" fill="#ffffff" opacity="0.3" />
            <circle cx="492" cy="568" r="20" fill="#ffffff" opacity="0.3" />
            <circle cx="492" cy="636" r="20" fill="#ffffff" opacity="0.3" />
            <circle cx="492" cy="704" r="20" fill="#ffffff" opacity="0.3" />

            <rect x="0" y="810" width="540" height="150" fill="#ef4444" opacity="0.24" />
            <line x1="0" y1="810" x2="540" y2="810" stroke="#ef4444" strokeWidth="2" strokeDasharray="8 6" />
            <text x="16" y="846" fill="#fecaca" fontSize="16" fontWeight="700">Vùng mô tả & nhạc TikTok</text>

            <rect x="28" y="135" width="406" height="665" fill="none" stroke="#4fd1c5" strokeWidth="2" strokeDasharray="10 6" opacity="0.8" />
          </g>
        )}
      </svg>
    </div>
  );
}
