import {fps} from './schema.ts';
import type {Shot} from './schema.ts';

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

const zoomByShot: Record<Shot['shot'], number> = {
  establishing: 0.89,
  wide: 1.0,
  medium: 1.16,
  close: 1.58,
  extreme: 2.22,
  'over-shoulder': 1.29,
  pov: 1.39,
  insert: 1.85,
  reaction: 1.64,
  profile: 1.32,
  'low-angle': 1.14,
  'high-angle': 1.06,
  'dutch-angle': 1.24,
};

/** Bán kính (đơn vị khung hình) dùng để giữ đạo cụ có chữ luôn lọt trong khung. */
export const propRadius: Record<string, number> = {
  door: 65, phone: 58, tv: 88, computer: 88, letter: 65, photo: 65,
  clock: 39, key: 48, camera: 40, box: 55, mirror: 43, desk: 78,
};

/**
 * Tính zoom, độ dịch chuyển và góc nghiêng của camera cho một khung hình.
 * Giữ nhân vật chính và đạo cụ có chữ luôn nằm gọn trong vùng an toàn 540px.
 */
export function camera(shot: Shot, local: number, frameRate = fps) {
  const time = local / frameRate;
  const r = clamp01(local / Math.max(1, shot.frames - 1));
  const eased = 0.5 - 0.5 * Math.cos(r * Math.PI);
  const move = shot.move;
  const magnification =
    move === 'dolly-in' ? 0.13 * eased :
    move === 'slow-zoom' ? 0.065 * eased :
    move === 'dolly-out' || move === 'reveal' ? 0.18 * (1 - eased) :
    0;

  const prioritizeProp = shot.shot === 'extreme' || shot.shot === 'pov' || shot.shot === 'insert';
  const anchor = prioritizeProp ? shot.props[0]?.x : shot.actors[0]?.x;
  const xWeight =
    shot.shot === 'close' || shot.shot === 'reaction' ? 0.7 :
    shot.shot === 'extreme' || shot.shot === 'insert' ? 0.95 :
    shot.shot === 'profile' || shot.shot === 'over-shoulder' ? 0.52 :
    0.24;

  const profileOffset = shot.shot === 'profile' ? (shot.actors[0]?.facing === 'left' ? 32 : -32) : 0;
  const x =
    (270 - (anchor ?? 270)) * xWeight +
    profileOffset +
    (move === 'pan' ? (eased - 0.5) * 61 :
     move === 'track' ? (eased - 0.5) * -38 :
     move === 'shake' ? Math.sin(time * 31) * 5 * (1 - r) : 0);

  const shotYOffset =
    shot.shot === 'extreme' || shot.shot === 'insert' ? -(shot.props[0]?.y ?? 425) + 425 :
    shot.shot === 'low-angle' ? 36 :
    shot.shot === 'high-angle' ? -38 :
    0;
  const y = shotYOffset + (move === 'tilt' ? (eased - 0.5) * 85 : 0);

  const feature = shot.props.find(prop => prop.label);
  const principal = shot.actors[0]?.x;
  let zoom = (zoomByShot[shot.shot] ?? 1.1) + magnification;
  let safeX = x;

  if (feature) {
    const radius = propRadius[feature.id] ?? 60;
    const min = prioritizeProp || principal === undefined ? feature.x - radius : Math.min(feature.x - radius, principal - 64);
    const max = prioritizeProp || principal === undefined ? feature.x + radius : Math.max(feature.x + radius, principal + 64);
    zoom = Math.min(zoom, 474 / Math.max(1, max - min));
    safeX = Math.max(33 - 270 - (min - 270) * zoom, Math.min(507 - 270 - (max - 270) * zoom, x));
  }

  const angle =
    shot.shot === 'dutch-angle' || move === 'dutch' ? -6 :
    shot.shot === 'low-angle' ? 1.5 :
    shot.shot === 'high-angle' ? -1.5 :
    0;

  return {zoom, x: safeX, y, angle, progress: eased};
}

/** Tính độ dịch chuyển parallax theo chiều sâu (bg 0.15, mid 0.4, char 0.8, fg 1.1). */
export function parallaxOffset(cam: ReturnType<typeof camera>, depth: number) {
  const clampedDepth = Math.max(0, Math.min(2, depth));
  return {
    dx: Number((cam.x * (clampedDepth - 0.5) * 0.42).toFixed(2)),
    dy: Number((cam.y * (clampedDepth - 0.5) * 0.25).toFixed(2)),
    scale: Number((1 + (clampedDepth - 0.5) * (cam.zoom - 1) * 0.18).toFixed(4)),
  };
}

/** Vị trí x trên màn hình (khung 540px) của một điểm x trong khung hình gốc. */
export function screenX(pointX: number, cam: ReturnType<typeof camera>): number {
  return 270 + cam.x + (pointX - 270) * cam.zoom;
}
