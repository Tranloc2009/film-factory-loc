import {createHash, randomUUID} from 'node:crypto';
import {access, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {extname, join, resolve, sep} from 'node:path';
import {inflateRawSync} from 'node:zlib';
import {z} from 'zod';
import {dataDir, loadJson, saveJson} from './io.ts';
import {castLibrary, locationsLibrary} from './assets.ts';

export const assetCategories = [
  'character', 'character-expression', 'character-pose',
  'background', 'foreground', 'prop', 'overlay',
  'video', 'music', 'sfx', 'voice', 'subtitle', 'font',
] as const;
export type AssetCategory = typeof assetCategories[number];

export const assetRecordSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  category: z.enum(assetCategories),
  mime: z.string().min(3).max(80),
  ext: z.string().min(2).max(10),
  fileName: z.string().min(3).max(140),
  sha256: z.string().length(64),
  size: z.number().int().positive(),
  width: z.number().int().positive().nullable().default(null),
  height: z.number().int().positive().nullable().default(null),
  durationSeconds: z.number().positive().nullable().default(null),
  hasTransparency: z.boolean().default(false),
  tags: z.array(z.string().max(40)).max(20).default([]),
  characterId: z.string().max(40).nullable().default(null),
  source: z.string().max(160).default(''),
  creator: z.string().max(120).default(''),
  license: z.string().max(160).default(''),
  commercialConfirmed: z.boolean().default(false),
  attribution: z.string().max(200).default(''),
  aiGenerated: z.boolean().default(false),
  createdAt: z.string(),
});
export type AssetRecord = z.infer<typeof assetRecordSchema>;

export const characterBibleEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,32}$/),
  displayName: z.string().min(1).max(80),
  description: z.string().max(400).default(''),
  appearance: z.string().max(300).default(''),
  hair: z.string().max(120).default(''),
  face: z.string().max(160).default(''),
  clothing: z.string().max(200).default(''),
  proportions: z.string().max(120).default('Chuẩn 2D hoạt hình dọc'),
  palette: z.array(z.string().max(24)).max(6).default([]),
  voiceProfile: z.enum(['narrator', 'bright', 'low']).default('narrator'),
  frontAssetId: z.string().uuid().nullable().default(null),
  sideAssetId: z.string().uuid().nullable().default(null),
  referenceAssetIds: z.array(z.string().uuid()).max(8).default([]),
  expressionAssets: z.record(z.string(), z.string().uuid()).default({}),
  poseAssets: z.record(z.string(), z.string().uuid()).default({}),
  builtIn: z.boolean().default(false),
});
export type CharacterBibleEntry = z.infer<typeof characterBibleEntrySchema>;

export const environmentEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,32}$/),
  name: z.string().min(1).max(80),
  description: z.string().max(300).default(''),
  backgroundAssetId: z.string().uuid().nullable().default(null),
  midgroundAssetId: z.string().uuid().nullable().default(null),
  foregroundAssetId: z.string().uuid().nullable().default(null),
  lighting: z.enum(['night', 'day', 'neon', 'flicker', 'window', 'phone']).default('night'),
  weather: z.enum(['clear', 'rain', 'fog']).default('clear'),
  particles: z.enum(['auto', 'none', 'dust', 'rain', 'fog']).default('auto'),
  depthPreset: z.object({
    bg: z.number().min(0).max(1).default(0.15),
    mid: z.number().min(0).max(1.5).default(0.4),
    fg: z.number().min(0).max(2).default(1.1),
  }).default({bg: 0.15, mid: 0.4, fg: 1.1}),
  props: z.array(z.string().max(40)).max(8).default([]),
  cameraLimits: z.object({
    minZoom: z.number().min(0.6).max(2).default(0.85),
    maxZoom: z.number().min(1).max(3).default(2.1),
  }).default({minZoom: 0.85, maxZoom: 2.1}),
  builtIn: z.boolean().default(false),
});
export type EnvironmentEntry = z.infer<typeof environmentEntrySchema>;

export const assetsRoot = join(dataDir, 'assets');
export const assetsFilesDir = join(assetsRoot, 'files');
const assetsIndexFile = join(assetsRoot, 'index.json');
const characterBibleFile = join(dataDir, 'character-bible.json');
const environmentsFile = join(dataDir, 'environments.json');

export const maxAssetBytes = 24 * 1024 * 1024;
export const maxImageBytes = 8 * 1024 * 1024;

export function sanitizeSvgBuffer(file: Buffer): {width: number | null; height: number | null; clean: Buffer} {
  if (file.length > 2 * 1024 * 1024) throw Error('Tệp SVG vượt quá giới hạn 2 MB.');
  const svg = file.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (
    !/^(?:<\?xml[\s\S]*?\?>\s*)?<svg(?:\s|>)/i.test(svg) ||
    !/<\/svg>\s*$/i.test(svg) ||
    /<!|<\?xml-stylesheet|<(?:[\w.-]+:)?(?:script|style|foreignObject|iframe|image|a|video|audio|animate|set)\b|\bon[a-z]+\s*=/i.test(svg) ||
    /url\(\s*['"]?[^#]/i.test(svg) ||
    [...svg.matchAll(/\b(?:xlink:)?href\s*=\s*(["'])(.*?)\1/gi)].some(m => !m[2].startsWith('#'))
  ) {
    throw Error('SVG không an toàn hoặc có phần tử động/liên kết ngoài. Chỉ nhận SVG tĩnh tự chứa.');
  }
  let width: number | null = null;
  let height: number | null = null;
  const vb = svg.match(/viewBox\s*=\s*["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
  if (vb) {
    width = Math.round(Number(vb[1])) || null;
    height = Math.round(Number(vb[2])) || null;
  } else {
    const w = svg.match(/\bwidth\s*=\s*["']([\d.]+)/i);
    const h = svg.match(/\bheight\s*=\s*["']([\d.]+)/i);
    if (w) width = Math.round(Number(w[1])) || null;
    if (h) height = Math.round(Number(h[1])) || null;
  }
  return {width, height, clean: Buffer.from(svg, 'utf8')};
}

function inspectPng(buf: Buffer): {width: number; height: number; hasTransparency: boolean} {
  const magic = Buffer.from('89504e470d0a1a0a', 'hex');
  if (buf.length < 33 || !buf.subarray(0, 8).equals(magic) || buf.toString('ascii', 12, 16) !== 'IHDR') {
    throw Error('Tệp PNG không hợp lệ.');
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const colorType = buf[25];
  if (width < 1 || height < 1 || width > 8192 || height > 8192) {
    throw Error('Kích thước PNG phải nằm trong 1–8192 pixel.');
  }
  const hasTransparency = colorType === 4 || colorType === 6 || buf.includes(Buffer.from('tRNS'));
  return {width, height, hasTransparency};
}

function inspectJpeg(buf: Buffer): {width: number | null; height: number | null} {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw Error('Tệp JPEG không hợp lệ.');
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker === 0xd9 || marker === 0xda) break;
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) break;
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)) {
      const height = buf.readUInt16BE(i + 5);
      const width = buf.readUInt16BE(i + 7);
      return {width, height};
    }
    i += 2 + len;
  }
  return {width: null, height: null};
}

function inspectWebp(buf: Buffer): {width: number | null; height: number | null; hasTransparency: boolean} {
  if (buf.length < 24 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    throw Error('Tệp WebP không hợp lệ.');
  }
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X' && buf.length >= 30) {
    const flags = buf[20];
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return {width, height, hasTransparency: Boolean(flags & 0x10)};
  }
  if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2f) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    const hasTransparency = Boolean((bits >> 28) & 1);
    return {width, height, hasTransparency};
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return {width, height, hasTransparency: false};
  }
  return {width: null, height: null, hasTransparency: false};
}

function inspectWavDuration(buf: Buffer): number | null {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw Error('Tệp WAV không hợp lệ.');
  }
  let rate = 0, channels = 0, bit = 0, dataLen = 0;
  for (let i = 12; i + 8 <= buf.length;) {
    const n = buf.readUInt32LE(i + 4);
    const tag = buf.toString('ascii', i, i + 4);
    const start = i + 8;
    if (start + n > buf.length) break;
    if (tag === 'fmt ' && n >= 16) {
      channels = buf.readUInt16LE(start + 2);
      rate = buf.readUInt32LE(start + 4);
      bit = buf.readUInt16LE(start + 14);
    }
    if (tag === 'data') dataLen = n;
    i = start + n + (n % 2);
  }
  if (!rate || !channels || !bit || !dataLen) return null;
  return Number((dataLen / (rate * channels * (bit / 8))).toFixed(2));
}

const allowedByExt: Record<string, {mime: string; kind: 'image' | 'audio' | 'video' | 'subtitle' | 'font'}> = {
  '.png': {mime: 'image/png', kind: 'image'},
  '.jpg': {mime: 'image/jpeg', kind: 'image'},
  '.jpeg': {mime: 'image/jpeg', kind: 'image'},
  '.webp': {mime: 'image/webp', kind: 'image'},
  '.svg': {mime: 'image/svg+xml', kind: 'image'},
  '.wav': {mime: 'audio/wav', kind: 'audio'},
  '.mp3': {mime: 'audio/mpeg', kind: 'audio'},
  '.m4a': {mime: 'audio/mp4', kind: 'audio'},
  '.ogg': {mime: 'audio/ogg', kind: 'audio'},
  '.mp4': {mime: 'video/mp4', kind: 'video'},
  '.webm': {mime: 'video/webm', kind: 'video'},
  '.srt': {mime: 'application/x-subrip', kind: 'subtitle'},
  '.vtt': {mime: 'text/vtt', kind: 'subtitle'},
  '.ttf': {mime: 'font/ttf', kind: 'font'},
  '.otf': {mime: 'font/otf', kind: 'font'},
  '.woff2': {mime: 'font/woff2', kind: 'font'},
};

export function validateAssetBuffer(file: Buffer, fileName: string, mimeHint?: string) {
  if (!file.length) throw Error('Tệp tải lên đang rỗng.');
  if (file.length > maxAssetBytes) throw Error('Tệp vượt quá giới hạn 24 MB.');
  let ext = extname(fileName).toLowerCase();
  if (!ext && mimeHint) {
    const found = Object.entries(allowedByExt).find(([, v]) => mimeHint.startsWith(v.mime));
    if (found) ext = found[0];
  }
  const spec = allowedByExt[ext];
  if (!spec) throw Error(`Định dạng tệp "${ext || fileName}" không được hỗ trợ.`);
  if (spec.kind === 'image' && file.length > maxImageBytes) throw Error('Ảnh vượt quá giới hạn 8 MB.');

  let width: number | null = null;
  let height: number | null = null;
  let durationSeconds: number | null = null;
  let hasTransparency = false;
  let cleanBuffer = file;

  if (ext === '.png') {
    const info = inspectPng(file);
    width = info.width; height = info.height; hasTransparency = info.hasTransparency;
  } else if (ext === '.jpg' || ext === '.jpeg') {
    const info = inspectJpeg(file);
    width = info.width; height = info.height;
  } else if (ext === '.webp') {
    const info = inspectWebp(file);
    width = info.width; height = info.height; hasTransparency = info.hasTransparency;
  } else if (ext === '.svg') {
    const info = sanitizeSvgBuffer(file);
    width = info.width; height = info.height; hasTransparency = true; cleanBuffer = info.clean;
  } else if (ext === '.wav') {
    durationSeconds = inspectWavDuration(file);
  } else if (ext === '.mp3') {
    const isId3 = file.toString('ascii', 0, 3) === 'ID3';
    const isFrame = file.length >= 2 && file[0] === 0xff && (file[1] & 0xe0) === 0xe0;
    if (!isId3 && !isFrame) throw Error('Tệp MP3 không đúng chữ ký định dạng.');
  } else if (ext === '.m4a' || ext === '.mp4') {
    if (file.length < 12 || file.toString('ascii', 4, 8) !== 'ftyp') throw Error(`Tệp ${ext.toUpperCase()} không hợp lệ.`);
  } else if (ext === '.ogg') {
    if (file.length < 4 || file.toString('ascii', 0, 4) !== 'OggS') throw Error('Tệp OGG không hợp lệ.');
  } else if (ext === '.webm') {
    if (file.length < 4 || file[0] !== 0x1a || file[1] !== 0x45 || file[2] !== 0xdf || file[3] !== 0xa3) {
      throw Error('Tệp WebM không hợp lệ.');
    }
  } else if (ext === '.vtt') {
    if (!/^WEBVTT\b/i.test(file.toString('utf8').replace(/^\uFEFF/, '').trim())) throw Error('Tệp VTT phải bắt đầu bằng WEBVTT.');
  } else if (ext === '.srt') {
    if (!file.toString('utf8').includes('-->')) throw Error('Tệp SRT không có mốc thời gian hợp lệ.');
  }

  const sha256 = createHash('sha256').update(cleanBuffer).digest('hex');
  return {
    ext,
    mime: spec.mime,
    kind: spec.kind,
    width,
    height,
    durationSeconds,
    hasTransparency,
    sha256,
    cleanBuffer,
  };
}

export async function listAssets(): Promise<AssetRecord[]> {
  return loadJson<AssetRecord[]>(assetsIndexFile, []);
}

export async function getAsset(id: string): Promise<AssetRecord | undefined> {
  if (!/^[a-f0-9-]{36}$/.test(id)) return undefined;
  const list = await listAssets();
  return list.find(a => a.id === id);
}

export function assetHasLicenseWarning(asset: AssetRecord): boolean {
  return !asset.license.trim() || !asset.commercialConfirmed;
}

export interface SaveAssetMeta {
  name?: string;
  category: AssetCategory;
  tags?: string[];
  characterId?: string | null;
  source?: string;
  creator?: string;
  license?: string;
  commercialConfirmed?: boolean;
  attribution?: string;
  aiGenerated?: boolean;
}

export async function importAsset(
  buffer: Buffer,
  originalName: string,
  meta: SaveAssetMeta,
  mimeHint?: string,
): Promise<{asset: AssetRecord; deduplicated: boolean}> {
  const checked = validateAssetBuffer(buffer, originalName, mimeHint);
  const existing = await listAssets();
  const dup = existing.find(a => a.sha256 === checked.sha256);
  if (dup) {
    return {asset: dup, deduplicated: true};
  }
  const id = randomUUID();
  const safeBase = originalName.replace(/[/\\]/g, '_').replace(/[^\p{L}\p{N}._ -]/gu, '').slice(0, 90) || ('asset' + checked.ext);
  const storedName = id + checked.ext;
  await mkdir(assetsFilesDir, {recursive: true});
  await writeFile(join(assetsFilesDir, storedName), checked.cleanBuffer);

  const record = assetRecordSchema.parse({
    id,
    name: (meta.name?.trim() || safeBase.replace(/\.[^.]+$/, '')).slice(0, 120),
    category: meta.category,
    mime: checked.mime,
    ext: checked.ext,
    fileName: storedName,
    sha256: checked.sha256,
    size: checked.cleanBuffer.length,
    width: checked.width,
    height: checked.height,
    durationSeconds: checked.durationSeconds,
    hasTransparency: checked.hasTransparency,
    tags: (meta.tags ?? []).map(t => t.trim()).filter(Boolean).slice(0, 20),
    characterId: meta.characterId ?? null,
    source: meta.source?.trim() ?? '',
    creator: meta.creator?.trim() ?? '',
    license: meta.license?.trim() ?? '',
    commercialConfirmed: Boolean(meta.commercialConfirmed),
    attribution: meta.attribution?.trim() ?? '',
    aiGenerated: Boolean(meta.aiGenerated),
    createdAt: new Date().toISOString(),
  });

  existing.unshift(record);
  await saveJson(assetsIndexFile, existing);
  return {asset: record, deduplicated: false};
}

export async function updateAssetMeta(
  id: string,
  patch: Partial<Pick<AssetRecord, 'name' | 'category' | 'tags' | 'characterId' | 'source' | 'creator' | 'license' | 'commercialConfirmed' | 'attribution' | 'aiGenerated'>>,
): Promise<AssetRecord> {
  const list = await listAssets();
  const idx = list.findIndex(a => a.id === id);
  if (idx < 0) throw Error('Không tìm thấy tài nguyên.');
  const updated = assetRecordSchema.parse({...list[idx], ...patch, id: list[idx].id});
  list[idx] = updated;
  await saveJson(assetsIndexFile, list);
  return updated;
}

export async function deleteAsset(id: string): Promise<void> {
  const list = await listAssets();
  const idx = list.findIndex(a => a.id === id);
  if (idx < 0) throw Error('Không tìm thấy tài nguyên.');
  const [removed] = list.splice(idx, 1);
  await saveJson(assetsIndexFile, list);
  const fullPath = resolve(assetsFilesDir, removed.fileName);
  if (fullPath.startsWith(resolve(assetsFilesDir) + sep)) {
    await rm(fullPath, {force: true});
  }
}

export async function getAssetFilePath(id: string): Promise<{path: string; asset: AssetRecord}> {
  const asset = await getAsset(id);
  if (!asset) throw Error('Không tìm thấy tài nguyên.');
  const fullPath = resolve(assetsFilesDir, asset.fileName);
  if (!fullPath.startsWith(resolve(assetsFilesDir) + sep)) {
    throw Error('Đường dẫn tài nguyên không hợp lệ.');
  }
  await access(fullPath);
  return {path: fullPath, asset};
}

export async function readAssetDataUrl(id: string): Promise<string | undefined> {
  try {
    const {path, asset} = await getAssetFilePath(id);
    if (!asset.mime.startsWith('image/')) return undefined;
    const buf = await readFile(path);
    return `data:${asset.mime};base64,${buf.toString('base64')}`;
  } catch {
    return undefined;
  }
}

// --- Safe ZIP Production Package Extractor (zero third-party deps) -----------

export interface ExtractedZipEntry {
  name: string;
  data: Buffer;
}

export function parseSafeZip(zipBuffer: Buffer, limits = {maxEntries: 64, maxTotalBytes: 64 * 1024 * 1024, maxEntryBytes: 24 * 1024 * 1024}): ExtractedZipEntry[] {
  if (zipBuffer.length < 22) throw Error('Tệp ZIP quá ngắn hoặc bị hỏng.');
  // Locate End of Central Directory (0x06054b50)
  let eocd = -1;
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw Error('Không tìm thấy cấu trúc tệp ZIP hợp lệ.');

  const totalEntries = zipBuffer.readUInt16LE(eocd + 10);
  const cdSize = zipBuffer.readUInt32LE(eocd + 12);
  const cdOffset = zipBuffer.readUInt32LE(eocd + 16);
  if (totalEntries > limits.maxEntries) throw Error(`Gói ZIP có quá nhiều tệp (tối đa ${limits.maxEntries}).`);
  if (cdOffset + cdSize > eocd) throw Error('Mục lục ZIP vượt quá kích thước tệp.');

  const entries: ExtractedZipEntry[] = [];
  let cursor = cdOffset;
  let totalDecompressed = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > zipBuffer.length || zipBuffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw Error('Mục lục ZIP bị hỏng.');
    }
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const compSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const extAttrs = zipBuffer.readUInt32LE(cursor + 38);
    const localOffset = zipBuffer.readUInt32LE(cursor + 42);
    const name = zipBuffer.toString('utf8', cursor + 46, cursor + 46 + nameLen);
    cursor += 46 + nameLen + extraLen + commentLen;

    // Path traversal & symlink protection
    if (
      name.includes('\0') ||
      name.startsWith('/') ||
      name.startsWith('\\') ||
      /^[a-zA-Z]:/.test(name) ||
      name.split(/[/\\]/).some(seg => seg === '..')
    ) {
      throw Error(`Phát hiện đường dẫn không an toàn trong ZIP: "${name}".`);
    }
    const unixMode = (extAttrs >>> 16) & 0o170000;
    if (unixMode === 0o120000) throw Error(`Không cho phép liên kết mềm (symlink) trong ZIP: "${name}".`);
    if (name.endsWith('/')) continue;

    if (uncompSize > limits.maxEntryBytes) throw Error(`Tệp "${name}" trong ZIP vượt quá giới hạn dung lượng.`);
    totalDecompressed += uncompSize;
    if (totalDecompressed > limits.maxTotalBytes) throw Error('Tổng dung lượng giải nén ZIP vượt quá giới hạn an toàn.');

    if (localOffset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(localOffset) !== 0x04034b50) {
      throw Error(`Đầu mục cục bộ của "${name}" bị hỏng.`);
    }
    const localNameLen = zipBuffer.readUInt16LE(localOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > zipBuffer.length) throw Error(`Dữ liệu tệp "${name}" trong ZIP bị cắt.`);

    const raw = zipBuffer.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = inflateRawSync(raw, {maxOutputLength: limits.maxEntryBytes});
    else throw Error(`Phương thức nén ZIP (${method}) không được hỗ trợ cho "${name}".`);

    entries.push({name, data});
  }
  return entries;
}

function guessCategoryFromZipPath(name: string): AssetCategory {
  const lower = name.toLowerCase();
  if (lower.includes('character') || lower.includes('nhan-vat')) return 'character';
  if (lower.includes('foreground')) return 'foreground';
  if (lower.includes('prop')) return 'prop';
  if (lower.includes('overlay')) return 'overlay';
  if (lower.includes('music') || lower.includes('nhac')) return 'music';
  if (lower.includes('sfx') || lower.includes('sound')) return 'sfx';
  if (lower.includes('voice') || lower.includes('audio')) return 'voice';
  const ext = extname(lower);
  if (['.mp4', '.webm'].includes(ext)) return 'video';
  if (['.wav', '.mp3', '.m4a', '.ogg'].includes(ext)) return 'voice';
  if (['.srt', '.vtt'].includes(ext)) return 'subtitle';
  if (['.ttf', '.otf', '.woff2'].includes(ext)) return 'font';
  return 'background';
}

export async function importZipProductionPackage(zipBuffer: Buffer) {
  const entries = parseSafeZip(zipBuffer);
  let scriptText: string | undefined;
  let scriptFileName: string | undefined;
  const importedAssets: {asset: AssetRecord; deduplicated: boolean; zipPath: string}[] = [];
  const skipped: string[] = [];

  for (const entry of entries) {
    const ext = extname(entry.name).toLowerCase();
    if (!scriptText && ['.json', '.md', '.txt'].includes(ext) && !entry.name.toLowerCase().includes('license')) {
      scriptText = entry.data.toString('utf8');
      scriptFileName = entry.name;
      continue;
    }
    if (allowedByExt[ext]) {
      const cat = guessCategoryFromZipPath(entry.name);
      const res = await importAsset(entry.data, entry.name.split('/').at(-1) ?? entry.name, {
        category: cat,
        source: 'ZIP package: ' + entry.name,
      });
      importedAssets.push({...res, zipPath: entry.name});
      if (!scriptText && (ext === '.srt' || ext === '.vtt')) {
        scriptText = entry.data.toString('utf8');
        scriptFileName = entry.name;
      }
    } else {
      skipped.push(entry.name);
    }
  }
  return {scriptText, scriptFileName, importedAssets, skipped};
}

// --- Character Bible & Environment Library -----------------------------------

const defaultCharacterBible: CharacterBibleEntry[] = Object.entries(castLibrary).map(([id, c]) => ({
  id,
  displayName: c.name,
  description: `Nhân vật mặc định (${id}) trong bộ rig 2D TWIST FACTORY.`,
  appearance: `Tỉ lệ ${c.width}×${c.height}, kiểu tóc ${c.hair}`,
  hair: `${c.hair} (${c.hairColor})`,
  face: `Tông da ${c.skin}, hỗ trợ 10 biểu cảm`,
  clothing: `Trang phục chính ${c.clothing}, viền nhấn ${c.trim}`,
  proportions: `Rộng ${c.width}, cao ${c.height}`,
  palette: [c.skin, c.hairColor, c.clothing, c.trim],
  voiceProfile: c.voice,
  frontAssetId: null,
  sideAssetId: null,
  referenceAssetIds: [],
  expressionAssets: {},
  poseAssets: {},
  builtIn: true,
}));

const defaultEnvironments: EnvironmentEntry[] = Object.entries(locationsLibrary).map(([id, loc]) => ({
  id,
  name: loc.name,
  description: `Bối cảnh mặc định (${loc.label}, loại ${loc.kind}).`,
  backgroundAssetId: null,
  midgroundAssetId: null,
  foregroundAssetId: null,
  lighting: 'night',
  weather: 'clear',
  particles: 'auto',
  depthPreset: {bg: 0.15, mid: 0.4, fg: 1.1},
  props: [],
  cameraLimits: {minZoom: 0.85, maxZoom: 2.1},
  builtIn: true,
}));

export async function listCharacterBible(): Promise<CharacterBibleEntry[]> {
  const saved = await loadJson<CharacterBibleEntry[] | null>(characterBibleFile, null);
  if (!saved) {
    await saveJson(characterBibleFile, defaultCharacterBible);
    return defaultCharacterBible;
  }
  return saved;
}

export async function saveCharacterBibleEntry(entry: unknown): Promise<CharacterBibleEntry> {
  const parsed = characterBibleEntrySchema.parse(entry);
  const list = await listCharacterBible();
  const idx = list.findIndex(c => c.id === parsed.id);
  if (idx >= 0) list[idx] = {...parsed, builtIn: list[idx].builtIn};
  else list.push({...parsed, builtIn: false});
  await saveJson(characterBibleFile, list);
  return idx >= 0 ? list[idx] : list.at(-1)!;
}

export async function deleteCharacterBibleEntry(id: string): Promise<void> {
  const list = await listCharacterBible();
  const target = list.find(c => c.id === id);
  if (!target) throw Error('Không tìm thấy nhân vật.');
  if (target.builtIn) throw Error('Không thể xóa nhân vật mặc định của Studio.');
  await saveJson(characterBibleFile, list.filter(c => c.id !== id));
}

export async function listEnvironments(): Promise<EnvironmentEntry[]> {
  const saved = await loadJson<EnvironmentEntry[] | null>(environmentsFile, null);
  if (!saved) {
    await saveJson(environmentsFile, defaultEnvironments);
    return defaultEnvironments;
  }
  return saved;
}

export async function saveEnvironmentEntry(entry: unknown): Promise<EnvironmentEntry> {
  const parsed = environmentEntrySchema.parse(entry);
  const list = await listEnvironments();
  const idx = list.findIndex(e => e.id === parsed.id);
  if (idx >= 0) list[idx] = {...parsed, builtIn: list[idx].builtIn};
  else list.push({...parsed, builtIn: false});
  await saveJson(environmentsFile, list);
  return idx >= 0 ? list[idx] : list.at(-1)!;
}

export async function deleteEnvironmentEntry(id: string): Promise<void> {
  const list = await listEnvironments();
  const target = list.find(e => e.id === id);
  if (!target) throw Error('Không tìm thấy bối cảnh.');
  if (target.builtIn) throw Error('Không thể xóa bối cảnh mặc định.');
  await saveJson(environmentsFile, list.filter(e => e.id !== id));
}
