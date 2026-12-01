import {z} from 'zod';
import {
  storySchema, themes, styles, subtitleStyles, profiles, validateStory,
  people, locations, actions, emotions, shots, moves, props, sounds,
  transitions, visualModes, productionProfiles, productionManifestSchema,
  buildDefaultManifest, subtitleConfigSchema, audioMixConfigSchema,
} from './schema.ts';
import type {Story, Scene, ProductionManifest} from './schema.ts';

export const requestSchema = z.object({
  mode: z.enum(['import', 'sample']),
  script: z.string().max(120000).default(''),
  language: z.enum(['vi', 'en']).default('vi'),
  genre: z.enum(themes).default('Mystery'),
  style: z.enum(styles).default('cinematic'),
  seconds: z.number().min(15).max(150).default(45),
  subtitleStyle: z.enum(subtitleStyles).default('cinematic'),
  voice: z.enum(profiles).default('narrator'),
  preview: z.boolean().default(false),
  source: z.enum(['tomorrow', 'station']).default('tomorrow'),
  profile: z.enum(productionProfiles).default('tiktok-discovery'),
  visualMode: z.enum(visualModes).default('hybrid'),
  fps: z.union([z.literal(30), z.literal(60)]).default(30),
  qualityPreset: z.enum(['preview', 'standard', 'archival']).default('standard'),
  background: z.string().uuid().optional(),
  audioImports: z.record(z.string().regex(/^[a-z0-9-]{1,25}$/), z.string().uuid()).default({}),
  manifest: productionManifestSchema.optional(),
  projectId: z.string().max(64).optional(),
  subtitleConfig: subtitleConfigSchema.optional(),
  audioConfig: audioMixConfigSchema.optional(),
});
export type Request = z.infer<typeof requestSchema>;

export type ScriptFormat = 'json' | 'markdown' | 'srt' | 'vtt' | 'txt';

export interface ImportWarning {
  sceneId?: string;
  field?: string;
  message: string;
}

export interface ImportErrorDetail {
  sceneIndex?: number;
  sceneId?: string;
  field: string;
  invalidValue?: string;
  expected?: string[];
  suggestion: string;
  message: string;
}

export interface ScriptInspection {
  ok: boolean;
  format: ScriptFormat;
  story?: Story;
  manifest?: ProductionManifest;
  warnings: ImportWarning[];
  errors: ImportErrorDetail[];
  repairPrompt?: string;
}

const schemaJson = z.toJSONSchema(storySchema, {io: 'input'});
export const promptTemplate =
  'Viết một phim hoạt hình ngắn dọc 9:16 nguyên bản với lời kể tự nhiên. Trả về duy nhất một object JSON theo schema bên dưới (không kèm chữ giải thích ngoài JSON). ' +
  'Bắt đầu bằng hook trong 1–3 giây đầu, có mục tiêu và bí ẩn rõ ràng. Xây dựng 2 cú twist có quan hệ nhân quả và chỉ rõ ID cảnh cài manh mối trước mỗi twist. ' +
  'Giữ nhân vật nhất quán giữa các cảnh. Đa dạng hóa góc máy và chuyển động. ' +
  'Mỗi cảnh có mô tả hình ảnh, lời kể ngắn và hành động cụ thể. Dùng x trong khoảng 100–430, props y khoảng 420–560. ' +
  'Chỉ dùng đúng ID nhân vật, bối cảnh, góc máy, chuyển động, đạo cụ và âm thanh có trong schema.\n' +
  JSON.stringify(schemaJson);

const inferLocation = (text: string, fallback: Scene['location']): Scene['location'] => {
  const t = text.toLowerCase();
  const names: [RegExp, Scene['location']][] = [
    [/bến xe|nhà ga|platform|train station/, 'station'],
    [/cầu thang|stairs/, 'stairs'],
    [/phòng giám sát|control room|security/, 'security'],
    [/thang máy|elevator/, 'elevator'],
    [/sân thượng|rooftop/, 'rooftop'],
    [/trường|lớp học|school|classroom/, 'school'],
    [/hành lang|hallway|corridor/, 'hallway'],
    [/phòng ngủ|bedroom/, 'bedroom'],
    [/văn phòng|office/, 'office'],
    [/nhà kho|warehouse/, 'warehouse'],
    [/đường phố|phố đêm|street|road/, 'street'],
    [/căn hộ|apartment/, 'apartment'],
  ];
  return names.find(([re]) => re.test(t))?.[1] ?? fallback;
};

const stripDiacritics = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const slugKey = (value: string) =>
  stripDiacritics(String(value)).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const clampNum = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;

function normalizeEnum<const T extends readonly string[]>(
  value: unknown,
  allowed: T,
  aliases: Record<string, T[number]>,
): T[number] | undefined {
  if (typeof value !== 'string') return undefined;
  const key = slugKey(value);
  if ((allowed as readonly string[]).includes(key)) return key as T[number];
  return aliases[key];
}

const locationAliases: Record<string, Scene['location']> = {
  truong: 'school', 'truong-hoc': 'school', 'lop-hoc': 'school',
  'ben-xe': 'station', 'nha-ga': 'station', 'cau-thang': 'stairs',
  'phong-giam-sat': 'security', 'security-room': 'security', 'control-room': 'security',
  'thang-may': 'elevator', 'san-thuong': 'rooftop', 'hanh-lang': 'hallway',
  'phong-ngu': 'bedroom', 'van-phong': 'office', 'nha-kho': 'warehouse',
  kho: 'warehouse', 'duong-pho': 'street', 'can-ho': 'apartment',
};
const peopleAliases: Record<string, Scene['actors'][number]['id']> = {
  'hoc-sinh': 'student', 'nam-sinh': 'student', minh: 'student',
  'nam-thanh-nien': 'young-man', an: 'young-man',
  'nu-sinh': 'young-woman', 'nu-thanh-nien': 'young-woman', 'co-gai': 'young-woman', lan: 'young-woman', vy: 'young-woman',
  'nguoi-lon': 'adult', ha: 'adult',
  'ong-gia': 'elder', 'nguoi-gia': 'elder', 'ong-lam': 'elder',
  'nguoi-la': 'stranger',
};
const shotAliases: Record<string, Scene['shot']> = {
  'close-up': 'close', closeup: 'close', 'can-canh': 'close',
  'extreme-close-up': 'extreme', 'cuc-can': 'extreme', 'dac-ta': 'extreme',
  'wide-shot': 'wide', 'toan-canh': 'wide',
  'medium-shot': 'medium', 'trung-canh': 'medium',
  'establishing-shot': 'establishing', 'toan-canh-mo-dau': 'establishing',
  'over-the-shoulder': 'over-shoulder', 'over-shoulder': 'over-shoulder', 'qua-vai': 'over-shoulder',
  pov: 'pov', 'goc-nhin': 'pov',
  'insert-shot': 'insert', 'can-chi-tiet': 'insert',
  'reaction-shot': 'reaction', 'phan-ung': 'reaction',
  'profile-shot': 'profile', 'goc-nghieng-mat': 'profile',
  'low-angle': 'low-angle', 'goc-thap': 'low-angle',
  'high-angle': 'high-angle', 'goc-cao': 'high-angle',
  'dutch-angle': 'dutch-angle', 'khung-nghieng': 'dutch-angle',
};
const moveAliases: Record<string, Scene['move']> = {
  'dolly-in': 'dolly-in', 'tien-lai': 'dolly-in', 'tien-vao': 'dolly-in',
  'dolly-out': 'dolly-out', 'lui-lai': 'dolly-out', 'lui-ra': 'dolly-out',
  pan: 'pan', 'lia-may': 'pan', 'quet-ngang': 'pan',
  tilt: 'tilt', 'nghieng-may': 'tilt', 'lia-doc': 'tilt',
  track: 'track', tracking: 'track', 'theo-doi': 'track', 'bam-theo': 'track',
  shake: 'shake', 'camera-shake': 'shake', rung: 'shake',
  focus: 'focus', 'rack-focus': 'focus', 'lay-net': 'focus', 'doi-net': 'focus',
  dutch: 'dutch', reveal: 'reveal', 'he-lo': 'reveal',
  'slow-zoom': 'slow-zoom', 'zoom-cham': 'slow-zoom',
  hold: 'hold', 'static-hold': 'hold', 'giu-nguyen': 'hold', 'giu-may': 'hold',
};
const actionAliases: Record<string, Scene['actors'][number]['action']> = {
  di: 'walk', 'di-bo': 'walk', chay: 'run', noi: 'talk',
  'nhin-trai': 'look-left', 'nhin-phai': 'look-right', quay: 'turn', 'quay-nguoi': 'turn',
  'chop-mat': 'blink', voi: 'reach', 'vuon-tay': 'reach', nhat: 'pick-up', 'nhat-vat': 'pick-up',
  'cam-dien-thoai': 'hold-phone', 'doc-tin-nhan': 'read-message',
  'mo-cua': 'open-door', 'go-cua': 'knock', ngoi: 'sit', dung: 'stand',
  'lui-lai': 'step-back', soc: 'shock', 'giat-minh': 'shock', 'so-hai': 'fear',
  nga: 'fall', chi: 'point', 'chi-tay': 'point', 'cu-chi': 'gesture', 'ra-hieu': 'gesture', 'dung-yen': 'idle',
};
const emotionAliases: Record<string, Scene['actors'][number]['expression']> = {
  'binh-thuong': 'neutral', vui: 'happy', buon: 'sad', so: 'afraid', 'so-hai': 'afraid',
  'hoang-hot': 'alarm', 'nghi-ngo': 'doubt', 'tuc-gian': 'angry',
  'ngac-nhien': 'surprised', 'bat-ngo': 'surprised', 'bo-roi': 'confused', 'boi-roi': 'confused', 'cang-thang': 'tense',
};
const lightAliases: Record<string, Scene['light']> = {
  dem: 'night', ngay: 'day', neon: 'neon', 'nhap-nhay': 'flicker', 'cua-so': 'window', 'dien-thoai': 'phone',
};
const weatherAliases: Record<string, Scene['weather']> = {
  'tro-quang': 'clear', mua: 'rain', 'suong-mu': 'fog',
};
const musicAliases: Record<string, Scene['music']> = {
  'cang-thang': 'tense', 'nhe-nhang': 'soft', khong: 'none',
};
const transitionAliases: Record<string, Scene['transition']> = {
  'hard-cut': 'cut', 'match-cut': 'match', 'audio-bridge': 'audio-bridge',
  'light-based': 'light', 'light-transition': 'light', 'directional-transition': 'directional',
};
const styleAliases: Record<string, Story['style']> = {
  'dien-anh': 'cinematic', 'bi-an': 'mystery', 'chieu-sau': 'depth', 'hoat-hinh': 'cartoon',
};
const themeAliases: Record<string, Story['genre']> = {
  'bi-an': 'Mystery', mystery: 'Mystery',
  'tam-ly': 'Psychological Thriller', 'psychological-thriller': 'Psychological Thriller',
  'khoa-hoc-vien-tuong': 'Science Fiction', 'science-fiction': 'Science Fiction', 'sci-fi': 'Science Fiction',
  'kinh-di': 'Horror Mystery', 'horror-mystery': 'Horror Mystery',
  'cam-dong': 'Emotional Drama', 'tinh-cam': 'Emotional Drama', 'emotional-drama': 'Emotional Drama',
  'du-hanh-thoi-gian': 'Time Travel', 'time-travel': 'Time Travel',
  'bi-an-hoc-duong': 'School Mystery', 'school-mystery': 'School Mystery',
  'truyen-do-thi': 'Urban Legends', 'urban-legends': 'Urban Legends',
  'sieu-nhien': 'Supernatural', supernatural: 'Supernatural',
  'trinh-tham': 'Detective', detective: 'Detective',
  'hai-huoc': 'Unexpected Comedy', 'unexpected-comedy': 'Unexpected Comedy',
};
const subtitleStyleAliases: Record<string, Story['subtitleStyle']> = {
  'dien-anh': 'cinematic', 'toi-gian': 'minimal', karaoke: 'karaoke', 'word-highlight': 'karaoke',
  dam: 'bold', 'chu-dam': 'bold', kinetic: 'kinetic', 'dialogue-focus': 'dialogue',
};
const voiceAliases: Record<string, Story['voice']> = {
  'nguoi-ke': 'narrator', 'giong-ke': 'narrator', sang: 'bright', 'giong-sang': 'bright', tram: 'low', 'giong-tram': 'low',
};
const beatAliases: Record<string, Scene['beat']> = {
  'mo-dau': 'hook', 'thiet-lap': 'setup', 'leo-thang': 'escalation', 'he-lo': 'reveal', 'tiet-lo': 'reveal', 'ket-thuc': 'ending',
};
const soundAliases: Record<string, Scene['sounds'][number]> = {
  'buoc-chan': 'step', footsteps: 'step', cua: 'door', 'go-cua': 'knock',
  'tin-nhan': 'ping', notification: 'ping', mua: 'rain', gio: 'wind',
  'tim-dap': 'heart', heartbeat: 'heart', 'dang-cao': 'rise', suspense: 'rise',
  'va-cham': 'impact', phong: 'room', ambience: 'room', 'thang-may': 'elevator', cat: 'cut',
};
const propAliases: Record<string, Scene['props'][number]['id']> = {
  'dien-thoai': 'phone', 'dong-ho': 'clock', cua: 'door', 'chia-khoa': 'key',
  hop: 'box', thu: 'letter', anh: 'photo', 'may-anh': 'camera',
  tivi: 'tv', 'may-tinh': 'computer', guong: 'mirror', ban: 'desk',
};

const fieldNames: Record<string, string> = {
  title: 'tiêu đề', language: 'ngôn ngữ', genre: 'thể loại', style: 'phong cách',
  subtitleStyle: 'kiểu phụ đề', voice: 'giọng đọc', premise: 'tóm tắt', goal: 'mục tiêu',
  mystery: 'bí ẩn', alternateTitles: 'tiêu đề phụ', twists: 'cú twist', scenes: 'danh sách cảnh',
  id: 'mã cảnh', seconds: 'thời lượng', location: 'bối cảnh', actors: 'nhân vật',
  props: 'đạo cụ', shot: 'góc máy', move: 'chuyển động', light: 'ánh sáng',
  weather: 'thời tiết', narration: 'lời kể', dialogue: 'lời thoại', sounds: 'âm thanh',
  music: 'nhạc nền', transition: 'chuyển cảnh', beat: 'nhịp truyện', subtitle: 'phụ đề',
  visual: 'mô tả hình ảnh', speaker: 'người nói', text: 'nội dung', x: 'vị trí x',
  y: 'vị trí y', action: 'hành động', expression: 'biểu cảm', facing: 'hướng mặt',
  speed: 'tốc độ', intensity: 'cường độ', delay: 'độ trễ', scene: 'cảnh twist',
  belief: 'niềm tin ban đầu', truth: 'sự thật', clueScenes: 'manh mối', cause: 'nguyên nhân',
};

export function extractStructuredErrors(error: unknown, story?: unknown): ImportErrorDetail[] {
  if (error instanceof z.ZodError) {
    const scenes = (story as {scenes?: {id?: string}[]} | undefined)?.scenes;
    return error.issues.slice(0, 8).map(issue => {
      const path = issue.path;
      let sceneIndex: number | undefined;
      let sceneId: string | undefined;
      let where = 'Kịch bản';
      if (path[0] === 'scenes' && typeof path[1] === 'number') {
        sceneIndex = path[1];
        sceneId = scenes?.[path[1]]?.id;
        where = `Cảnh ${path[1] + 1}` + (sceneId ? ` (${sceneId})` : '');
      } else if (path[0] === 'twists' && typeof path[1] === 'number') {
        where = `Cú twist ${path[1] + 1}`;
      }
      const last = String(path.at(-1) ?? '');
      const field = fieldNames[last] ?? last;
      const anyIssue = issue as unknown as Record<string, unknown>;
      const expected = Array.isArray(anyIssue.values) ? (anyIssue.values as unknown[]).map(String) : undefined;
      let detail = '';
      let suggestion = `Kiểm tra lại trường "${last}".`;
      if (issue.code === 'invalid_type') {
        detail = `thiếu trường ${field}`;
        suggestion = `Bổ sung trường "${last}" đúng kiểu dữ liệu theo schema.`;
      } else if (issue.code === 'invalid_value') {
        detail = `${field} có giá trị “${String(anyIssue.input)}” không hợp lệ. Giá trị đúng: ${(expected ?? []).join(', ')}`;
        suggestion = expected?.length ? `Đổi "${last}" thành một trong: ${expected.join(', ')}.` : suggestion;
      } else if (issue.code === 'too_small') {
        detail = `${field} quá ngắn (tối thiểu ${String(anyIssue.minimum)})`;
        suggestion = `Tăng độ dài hoặc giá trị của "${last}" tối thiểu ${String(anyIssue.minimum)}.`;
      } else if (issue.code === 'too_big') {
        detail = `${field} quá dài (tối đa ${String(anyIssue.maximum)})`;
        suggestion = `Rút gọn "${last}" xuống tối đa ${String(anyIssue.maximum)}.`;
      } else if (issue.code === 'invalid_format') {
        detail = `${field} sai định dạng (mã cảnh chỉ dùng chữ thường, số và dấu gạch ngang)`;
        suggestion = 'Đổi mã cảnh thành dạng chữ thường không dấu, ví dụ: scene-1.';
      } else {
        detail = issue.message;
      }
      return {
        sceneIndex,
        sceneId,
        field: last || 'story',
        invalidValue: anyIssue.input !== undefined ? String(anyIssue.input) : undefined,
        expected,
        suggestion,
        message: `${where} · ${detail}`,
      };
    });
  }
  if (error instanceof SyntaxError) {
    return [{
      field: 'json',
      suggestion: 'Kiểm tra dấu phẩy, ngoặc kép, ngoặc nhọn hoặc dán vào công cụ sửa JSON bằng AI ngoài.',
      message: `JSON không hợp lệ: ${error.message} — kiểm tra dấu phẩy, ngoặc nhọn hoặc ngoặc vuông gần chỗ đó.`,
    }];
  }
  const msg = error instanceof Error ? error.message : String(error);
  return [{
    field: 'story',
    suggestion: 'Kiểm tra danh sách cảnh, mã cảnh và thứ tự manh mối của cú twist.',
    message: msg,
  }];
}

export function explainImportError(error: unknown, story?: unknown): string {
  const details = extractStructuredErrors(error, story);
  if (error instanceof z.ZodError) {
    return 'Kịch bản chưa hợp lệ:\n- ' + details.slice(0, 3).map(d => d.message).join('\n- ');
  }
  return details[0]?.message ?? String(error);
}

export function buildRepairPrompt(originalScript: string, errors: ImportErrorDetail[]): string {
  const errorLines = errors.map((e, i) =>
    `${i + 1}. ${e.message}` +
    (e.expected?.length ? ` (Giá trị hợp lệ: ${e.expected.join(', ')})` : '') +
    ` — Gợi ý: ${e.suggestion}`,
  );
  return [
    'Hãy sửa kịch bản JSON sau cho khớp hoàn toàn với schema TWIST FACTORY. Không thay đổi cốt truyện hay lời thoại gốc của tác giả, chỉ sửa các lỗi định dạng/trường bên dưới và trả về duy nhất JSON hợp lệ.',
    '',
    'CÁC LỖI CẦN SỬA:',
    ...errorLines,
    '',
    'ENUM HỢP LỆ:',
    `- locations: ${locations.join(', ')}`,
    `- actors (people): ${people.join(', ')}`,
    `- actions: ${actions.join(', ')}`,
    `- expressions: ${emotions.join(', ')}`,
    `- shots: ${shots.join(', ')}`,
    `- moves: ${moves.join(', ')}`,
    `- props: ${props.join(', ')}`,
    `- sounds: ${sounds.join(', ')}`,
    `- transitions: ${transitions.join(', ')}`,
    `- subtitleStyles: ${subtitleStyles.join(', ')}`,
    '',
    'KỊCH BẢN GỐC:',
    originalScript.slice(0, 24000),
  ].join('\n');
}

function extractBalancedJson(text: string): string | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const cand = text.slice(start, i + 1);
        return cand.includes('"scenes"') || cand.includes('"story"') ? cand : null;
      }
    }
  }
  return null;
}

function extractJsonText(input: string): string | null {
  let text = input.replace(/^\uFEFF/, '').trim();
  const fence = text.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fence) text = fence[1].replace(/^\uFEFF/, '').trim();
  if (text.startsWith('{') || text.startsWith('[')) return text;
  return extractBalancedJson(text);
}

export function detectScriptFormat(input: string): ScriptFormat {
  const clean = input.replace(/^\uFEFF/, '').trim();
  if (!clean) return 'txt';
  if (/^WEBVTT\b/i.test(clean)) return 'vtt';
  if (/^\d+\s*\r?\n\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/m.test(clean)) return 'srt';
  if (extractJsonText(clean)) return 'json';
  if (/^#\s*(?:TITLE|TIÊU ĐỀ|TỰA)\s*:/im.test(clean) || /^##\s*(?:SCENE|CẢNH)\s*\d+/im.test(clean)) return 'markdown';
  return 'txt';
}

function splitSentences(text: string): string[] {
  const parts = text.match(/[^.!?…]+(?:[.!?…]+["”']?|$)/gu)?.map(s => s.trim()).filter(Boolean) ?? [];
  return parts.length ? parts : [text];
}

function packSentences(text: string, max = 430): string[] {
  const out: string[] = [];
  let cur = '';
  const flush = () => { if (cur) { out.push(cur); cur = ''; } };
  for (const sentence of splitSentences(text)) {
    if (sentence.length > max) {
      flush();
      let chunk = '';
      for (const word of sentence.split(/\s+/u)) {
        if (chunk && chunk.length + word.length + 1 > max) { out.push(chunk); chunk = ''; }
        chunk += (chunk ? ' ' : '') + word;
      }
      if (chunk) out.push(chunk);
      continue;
    }
    if (cur && cur.length + sentence.length + 1 > max) flush();
    cur += (cur ? ' ' : '') + sentence;
  }
  flush();
  return out.length ? out : [text];
}

function splitLongScene(scene: Record<string, unknown>): Record<string, unknown>[] {
  const narration = typeof scene.narration === 'string' ? scene.narration : '';
  const dialogue = Array.isArray(scene.dialogue) ? [...(scene.dialogue as Record<string, unknown>[])] : [];
  const narrationChunks = packSentences(narration, 430);
  const dialogueChunks: Record<string, unknown>[][] = [];
  for (const line of dialogue) {
    const text = typeof line.text === 'string' ? line.text : '';
    for (const chunk of packSentences(text, 250)) dialogueChunks.push([{...line, text: chunk}]);
  }
  const flatDialogue = dialogueChunks.flat();
  if (narrationChunks.length <= 1 && flatDialogue.length <= 3) return [scene];
  const totalSeconds = typeof scene.seconds === 'number' ? scene.seconds : 5;
  const baseId = String(scene.id ?? 'scene').slice(0, 23);
  const suffixes = 'abcdefghijklmnopqrstuvwxyz';
  const count = Math.max(narrationChunks.length, flatDialogue.length > 3 ? 2 : 1);
  const shares = narrationChunks.map(chunk => chunk.length / Math.max(1, narration.length));
  const shareSum = shares.reduce((n, s) => n + s, 0);
  return narrationChunks.map((chunk, i) => {
    const share = i === narrationChunks.length - 1
      ? Math.max(0, 1 - shares.slice(0, i).reduce((n, s) => n + s, 0))
      : shares[i] / shareSum;
    const lines = i === 0 ? flatDialogue.slice(0, 3) : [];
    const extra = i === 0 ? flatDialogue.slice(3) : [];
    return {
      ...scene,
      id: count === 1 ? scene.id : `${baseId}-${suffixes[i] ?? ('x' + i)}`,
      narration: chunk + (extra.length && i === narrationChunks.length - 1 ? ' ' + extra.map(l => String(l.text ?? '')).join(' ') : ''),
      dialogue: lines,
      seconds: Math.max(1.5, Math.min(18, totalSeconds * share)),
    };
  });
}

function mergeScenes(scenes: Record<string, unknown>[], max = 12): {scenes: Record<string, unknown>[]; absorbed: Map<string, string>} {
  const list = [...scenes];
  const absorbed = new Map<string, string>();
  while (list.length > max) {
    let best = 0, bestLen = Infinity;
    for (let i = 0; i < list.length - 1; i++) {
      const len = String((list[i] as {narration?: string}).narration ?? '').length + String((list[i + 1] as {narration?: string}).narration ?? '').length;
      if (len < bestLen) { bestLen = len; best = i; }
    }
    const a = list[best] as Record<string, unknown>, b = list[best + 1] as Record<string, unknown>;
    const dialogue = [...(a.dialogue as unknown[] ?? []), ...(b.dialogue as unknown[] ?? [])];
    const extra = dialogue.slice(3);
    absorbed.set(String(b.id), String(a.id));
    list.splice(best, 2, {
      ...a,
      narration: [String(a.narration ?? ''), String(b.narration ?? ''), ...extra.map(l => String((l as Record<string, unknown>).text ?? ''))].filter(Boolean).join(' '),
      dialogue: dialogue.slice(0, 3),
      seconds: Math.max(1.5, Math.min(18, Number(a.seconds ?? 5) + Number(b.seconds ?? 5))),
    });
  }
  return {scenes: list, absorbed};
}

function normalizeImported(raw: unknown, request: Request): {story: unknown; manifestProduction?: ProductionManifest['production']} {
  let input: any = raw;
  let manifestProduction: ProductionManifest['production'] | undefined;
  if (input && typeof input === 'object' && !Array.isArray(input) && input.schemaVersion === 1 && input.story && input.production) {
    manifestProduction = input.production;
    input = input.story;
  } else {
    for (let i = 0; i < 3; i++) {
      if (input && typeof input === 'object' && !Array.isArray(input)) {
        if (input.story && typeof input.story === 'object') { input = input.story; continue; }
        if (input.data && typeof input.data === 'object' && input.data.story && typeof input.data.story === 'object') { input = input.data.story; continue; }
      }
      break;
    }
  }
  if (Array.isArray(input)) input = {scenes: input};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {story: input};
  const story: any = {...input};
  if (typeof story.title !== 'string' || !story.title.trim()) {
    const firstNarration = Array.isArray(story.scenes) ? String(story.scenes[0]?.narration ?? '').trim() : '';
    story.title = firstNarration ? firstNarration.slice(0, 60) : 'Phim nhập từ kịch bản';
  } else story.title = story.title.trim();
  if (typeof story.premise !== 'string' || !story.premise.trim()) {
    story.premise = Array.isArray(story.scenes) ? String(story.scenes[0]?.narration ?? story.title).slice(0, 400) : String(story.title);
  } else story.premise = story.premise.trim();
  story.language = normalizeEnum(story.language, ['vi', 'en'], {tiengviet: 'vi', 'tieng-viet': 'vi', vietnamese: 'vi', tienganh: 'en', 'tieng-anh': 'en', english: 'en'}) ?? request.language;
  story.genre = normalizeEnum(story.genre, themes, themeAliases) ?? request.genre;
  story.style = normalizeEnum(story.style, styles, styleAliases) ?? request.style;
  story.subtitleStyle = normalizeEnum(story.subtitleStyle, subtitleStyles, subtitleStyleAliases) ?? request.subtitleStyle;
  story.voice = normalizeEnum(story.voice, profiles, voiceAliases) ?? request.voice;
  if (typeof story.goal === 'string') story.goal = story.goal.trim();
  if (typeof story.mystery === 'string') story.mystery = story.mystery.trim();
  if (Array.isArray(story.alternateTitles)) story.alternateTitles = story.alternateTitles.filter((t: unknown) => typeof t === 'string').map((t: string) => t.trim()).slice(0, 2);
  if (!Array.isArray(story.scenes)) return {story, manifestProduction};
  const idMap = new Map<string, string>();
  const usedIds = new Set<string>();
  const slugId = (rawId: unknown, index: number) => {
    let id = slugKey(typeof rawId === 'string' && rawId.trim() ? rawId : 'scene-' + (index + 1)) || 'scene-' + (index + 1);
    if (id.length > 25) id = id.slice(0, 25);
    let unique = id, suffix = 2;
    while (usedIds.has(unique)) unique = `${id.slice(0, 25 - String(suffix).length - 1)}-${suffix++}`;
    usedIds.add(unique);
    return unique;
  };
  let scenes: Record<string, unknown>[] = (story.scenes as unknown[]).map((rawScene, index) => {
    if (!rawScene || typeof rawScene !== 'object') return rawScene as Record<string, unknown>;
    const scene: any = {...(rawScene as Record<string, unknown>)};
    const oldId = typeof scene.id === 'string' ? scene.id : '';
    scene.id = slugId(scene.id, index);
    if (oldId) idMap.set(oldId, scene.id);
    idMap.set('scene-' + (index + 1), scene.id);
    scene.seconds = clampNum(Number(scene.seconds), 1.5, 18);
    scene.location = normalizeEnum(scene.location, locations, locationAliases) ?? scene.location;
    scene.shot = normalizeEnum(scene.shot, shots, shotAliases) ?? scene.shot;
    scene.move = normalizeEnum(scene.move, moves, moveAliases) ?? scene.move;
    scene.light = normalizeEnum(scene.light, ['night', 'day', 'neon', 'flicker', 'window', 'phone'], lightAliases) ?? scene.light;
    scene.weather = normalizeEnum(scene.weather, ['clear', 'rain', 'fog'], weatherAliases) ?? scene.weather;
    scene.music = normalizeEnum(scene.music, ['tense', 'soft', 'none'], musicAliases) ?? scene.music;
    scene.transition = normalizeEnum(scene.transition, transitions, transitionAliases) ?? scene.transition;
    scene.beat = normalizeEnum(scene.beat, ['hook', 'setup', 'escalation', 'reveal', 'ending'], beatAliases) ?? scene.beat;
    if (typeof scene.narration === 'string') scene.narration = scene.narration.trim();
    if (typeof scene.subtitle === 'string') scene.subtitle = scene.subtitle.trim();
    if (typeof scene.visual === 'string') scene.visual = scene.visual.trim();
    if (Array.isArray(scene.actors)) scene.actors = scene.actors.map((rawActor: unknown) => {
      if (!rawActor || typeof rawActor !== 'object') return rawActor;
      const actor: any = {...(rawActor as Record<string, unknown>)};
      actor.id = normalizeEnum(actor.id, people, peopleAliases) ?? actor.id;
      actor.action = normalizeEnum(actor.action, actions, actionAliases) ?? actor.action;
      actor.expression = normalizeEnum(actor.expression, emotions, emotionAliases) ?? actor.expression;
      actor.x = clampNum(Number(actor.x), 65, 475);
      if (typeof actor.speed === 'number') actor.speed = clampNum(actor.speed, .4, 2.5);
      if (typeof actor.intensity === 'number') actor.intensity = clampNum(actor.intensity, .2, 1.5);
      if (typeof actor.seconds === 'number') actor.seconds = clampNum(actor.seconds, .3, 20);
      if (typeof actor.delay === 'number') actor.delay = clampNum(actor.delay, 0, 15);
      return actor;
    });
    if (Array.isArray(scene.props)) scene.props = scene.props.map((rawProp: unknown) => {
      if (!rawProp || typeof rawProp !== 'object') return rawProp;
      const prop: any = {...(rawProp as Record<string, unknown>)};
      prop.id = normalizeEnum(prop.id, props, propAliases) ?? prop.id;
      prop.x = clampNum(Number(prop.x), 45, 495);
      prop.y = clampNum(Number(prop.y), 165, 670);
      if (typeof prop.label === 'string') prop.label = prop.label.trim().slice(0, 70);
      return prop;
    });
    if (Array.isArray(scene.sounds)) scene.sounds = scene.sounds.map((s: unknown) => normalizeEnum(s, sounds, soundAliases) ?? s);
    if (Array.isArray(scene.dialogue)) scene.dialogue = scene.dialogue.map((rawLine: unknown) => {
      if (!rawLine || typeof rawLine !== 'object') return rawLine;
      const line: any = {...(rawLine as Record<string, unknown>)};
      line.speaker = normalizeEnum(line.speaker, people, peopleAliases) ?? line.speaker;
      if (typeof line.text === 'string') line.text = line.text.trim();
      return line;
    });
    return scene;
  });

  let absorbed = new Map<string, string>();
  scenes = scenes.flatMap(splitLongScene);
  if (scenes.length > 12) {
    const merged = mergeScenes(scenes, 12);
    scenes = merged.scenes;
    absorbed = merged.absorbed;
  }
  const sceneIds = new Set(scenes.map(s => String(s.id)));
  const resolveSceneId = (oldId: string): string => {
    if (sceneIds.has(oldId)) return oldId;
    const mapped = idMap.get(oldId);
    if (mapped && sceneIds.has(mapped)) return mapped;
    if (mapped && absorbed.has(mapped)) return absorbed.get(mapped)!;
    if (absorbed.has(oldId)) return absorbed.get(oldId)!;
    const firstPiece = scenes.find(s => String(s.id).startsWith(oldId + '-') || (mapped && String(s.id).startsWith(mapped + '-')));
    if (firstPiece) return String(firstPiece.id);
    return oldId;
  };
  if (Array.isArray(story.twists)) story.twists = story.twists.map((rawTwist: unknown) => {
    if (!rawTwist || typeof rawTwist !== 'object') return rawTwist;
    const twist: any = {...(rawTwist as Record<string, unknown>)};
    twist.scene = resolveSceneId(String(twist.scene ?? ''));
    if (Array.isArray(twist.clueScenes)) twist.clueScenes = twist.clueScenes.map((c: unknown) => resolveSceneId(String(c)));
    for (const key of ['belief', 'truth', 'cause']) if (typeof twist[key] === 'string') twist[key] = twist[key].trim();
    return twist;
  });
  story.scenes = scenes;
  return {story, manifestProduction};
}

function parseSecondsValue(raw: string, fallback: number): number {
  const m = raw.match(/(\d+(?:\.\d+)?)/);
  if (!m) return fallback;
  return clampNum(Number(m[1]), 1.5, 24);
}

/**
 * Parse Markdown screenplay format:
 * # TITLE: ...
 * LANGUAGE: English | Vietnamese
 * GENRE: Mystery
 * ## SCENE 01 — APARTMENT — NIGHT
 * DURATION: 6 seconds
 * VISUAL: ...
 * NARRATION: ...
 * CHARACTER: student
 * ACTION: read-message
 * EXPRESSION: surprised
 * CAMERA: close-up
 * CAMERA_MOVE: dolly-in
 * LIGHTING: phone
 * SOUND: ping
 * MUSIC: tense
 * TWIST 01: ...
 * CLUES: scene-1, scene-2
 */
function parseMarkdownScreenplay(input: string, request: Request): {story: Story; warnings: ImportWarning[]} {
  const warnings: ImportWarning[] = [];
  const lines = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  let title = '';
  let language: Story['language'] = request.language;
  let genre: Story['genre'] = request.genre;
  let style: Story['style'] = request.style;
  let subtitleStyle: Story['subtitleStyle'] = request.subtitleStyle;
  let voice: Story['voice'] = request.voice;
  let premise = '';
  let goal = '';
  let mystery = '';

  type RawSceneBlock = {
    heading: string;
    index: number;
    fields: Map<string, string[]>;
  };
  type RawTwistBlock = {
    truth: string;
    belief: string;
    cause: string;
    scene: string;
    clues: string[];
  };

  const sceneBlocks: RawSceneBlock[] = [];
  const twistBlocks: RawTwistBlock[] = [];
  let currentScene: RawSceneBlock | null = null;
  let currentTwist: RawTwistBlock | null = null;
  let currentField = '';

  const knownHeaderKeys = new Set(['TITLE', 'TIÊU ĐỀ', 'LANGUAGE', 'NGÔN NGỮ', 'GENRE', 'THỂ LOẠI', 'DURATION', 'THỜI LƯỢNG', 'STYLE', 'PHONG CÁCH', 'SUBTITLE_STYLE', 'VOICE', 'PREMISE', 'TÓM TẮT', 'GOAL', 'MỤC TIÊU', 'MYSTERY', 'BÍ ẨN']);
  const knownSceneKeys = new Set(['DURATION', 'SECONDS', 'THỜI LƯỢNG', 'VISUAL', 'HÌNH ẢNH', 'NARRATION', 'LỜI KỂ', 'DIALOGUE', 'THOẠI', 'CHARACTER', 'CHARACTERS', 'ACTOR', 'NHÂN VẬT', 'ACTION', 'HÀNH ĐỘNG', 'EXPRESSION', 'EMOTION', 'BIỂU CẢM', 'CAMERA', 'SHOT', 'GÓC MÁY', 'CAMERA_MOVE', 'MOVE', 'CHUYỂN ĐỘNG', 'LIGHTING', 'LIGHT', 'ÁNH SÁNG', 'WEATHER', 'THỜI TIẾT', 'SOUND', 'SOUNDS', 'ÂM THANH', 'MUSIC', 'NHẠC NỀN', 'TRANSITION', 'CHUYỂN CẢNH', 'PROP', 'PROPS', 'ĐẠO CỤ', 'BEAT', 'NHỊP', 'LOCATION', 'BỐI CẢNH', 'SUBTITLE', 'PHỤ ĐỀ']);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const titleMatch = line.match(/^#\s*(?:TITLE|TIÊU ĐỀ|TỰA)\s*:\s*(.+)$/i);
    if (titleMatch) {
      title = titleMatch[1].trim();
      currentScene = null;
      currentTwist = null;
      currentField = '';
      continue;
    }

    const sceneHeading = line.match(/^##\s*(?:SCENE|CẢNH)\s*(\d+)\s*(?:[—–:-]\s*(.+))?$/i);
    if (sceneHeading) {
      currentTwist = null;
      currentField = '';
      currentScene = {
        index: Number(sceneHeading[1]),
        heading: (sceneHeading[2] ?? '').trim(),
        fields: new Map(),
      };
      sceneBlocks.push(currentScene);
      continue;
    }

    const twistHeading = line.match(/^(?:##\s*)?TWIST\s*\d*\s*:\s*(.*)$/i);
    if (twistHeading) {
      currentScene = null;
      currentField = 'TWIST_TRUTH';
      currentTwist = {
        truth: twistHeading[1].trim(),
        belief: '',
        cause: '',
        scene: '',
        clues: [],
      };
      twistBlocks.push(currentTwist);
      continue;
    }

    const fieldMatch = line.match(/^([A-ZÀ-Ỹ_ ]{2,24})\s*:\s*(.*)$/u);
    if (fieldMatch) {
      const key = fieldMatch[1].trim().toUpperCase().replace(/\s+/g, '_');
      const val = fieldMatch[2].trim();
      if (currentTwist) {
        if (key === 'CLUES' || key === 'CLUE_SCENES' || key === 'MANH_MỐI') {
          currentField = 'TWIST_CLUES';
          if (val) currentTwist.clues.push(...val.split(/[,;]/).map(s => slugKey(s)).filter(Boolean));
        } else if (key === 'SCENE' || key === 'CẢNH') {
          currentField = 'TWIST_SCENE';
          currentTwist.scene = slugKey(val);
        } else if (key === 'BELIEF' || key === 'NIỀM_TIN') {
          currentField = 'TWIST_BELIEF';
          currentTwist.belief = val;
        } else if (key === 'CAUSE' || key === 'NGUYÊN_NHÂN') {
          currentField = 'TWIST_CAUSE';
          currentTwist.cause = val;
        } else if (key === 'TRUTH' || key === 'SỰ_THẬT') {
          currentField = 'TWIST_TRUTH';
          if (val) currentTwist.truth = val;
        } else {
          warnings.push({field: key, message: `Trường "${key}" trong khối TWIST không được hỗ trợ và đã được ghi nhận cảnh báo.`});
        }
        continue;
      }
      if (currentScene) {
        if (!knownSceneKeys.has(key) && !knownSceneKeys.has(key.replace(/_/g, ' '))) {
          warnings.push({sceneId: `scene-${sceneBlocks.length}`, field: key, message: `Cảnh ${sceneBlocks.length}: trường "${key}" chưa có trong schema chuẩn.`});
        }
        currentField = key;
        const arr = currentScene.fields.get(key) ?? [];
        if (val) arr.push(val);
        currentScene.fields.set(key, arr);
        continue;
      }
      // Header metadata
      if (!knownHeaderKeys.has(key) && !knownHeaderKeys.has(key.replace(/_/g, ' '))) {
        warnings.push({field: key, message: `Trường tiêu đề "${key}" không chuẩn, đã bỏ qua kèm cảnh báo.`});
      }
      if (key === 'LANGUAGE' || key === 'NGÔN_NGỮ') {
        const l = normalizeEnum(val, ['vi', 'en'], {english: 'en', vietnamese: 'vi', 'tieng-viet': 'vi', 'tieng-anh': 'en'});
        if (l) language = l;
        else warnings.push({field: 'language', message: `Ngôn ngữ "${val}" không hợp lệ; giữ mặc định ${language}.`});
      } else if (key === 'GENRE' || key === 'THỂ_LOẠI') {
        const g = normalizeEnum(val, themes, themeAliases);
        if (g) genre = g;
        else warnings.push({field: 'genre', message: `Thể loại "${val}" không có trong danh sách; giữ mặc định ${genre}.`});
      } else if (key === 'STYLE' || key === 'PHONG_CÁCH') {
        const s = normalizeEnum(val, styles, styleAliases);
        if (s) style = s;
      } else if (key === 'SUBTITLE_STYLE') {
        const st = normalizeEnum(val, subtitleStyles, subtitleStyleAliases);
        if (st) subtitleStyle = st;
      } else if (key === 'VOICE') {
        const v = normalizeEnum(val, profiles, voiceAliases);
        if (v) voice = v;
      } else if (key === 'PREMISE' || key === 'TÓM_TẮT') premise = val;
      else if (key === 'GOAL' || key === 'MỤC_TIÊU') goal = val;
      else if (key === 'MYSTERY' || key === 'BÍ_ẨN') mystery = val;
      continue;
    }

    // Continuation line for active field
    if (currentTwist) {
      if (currentField === 'TWIST_CLUES') currentTwist.clues.push(...line.split(/[,;]/).map(s => slugKey(s)).filter(Boolean));
      else if (currentField === 'TWIST_BELIEF') currentTwist.belief = [currentTwist.belief, line].filter(Boolean).join(' ');
      else if (currentField === 'TWIST_CAUSE') currentTwist.cause = [currentTwist.cause, line].filter(Boolean).join(' ');
      else currentTwist.truth = [currentTwist.truth, line].filter(Boolean).join(' ');
    } else if (currentScene && currentField) {
      const arr = currentScene.fields.get(currentField) ?? [];
      arr.push(line);
      currentScene.fields.set(currentField, arr);
    }
  }

  if (sceneBlocks.length < 2) {
    throw Error('Kịch bản Markdown cần ít nhất 2 khối cảnh (ví dụ: ## SCENE 01 — APARTMENT — NIGHT).');
  }

  let lastLocation: Scene['location'] = 'hallway';
  const parsedScenes: Scene[] = sceneBlocks.map((block, idx) => {
    const id = `scene-${idx + 1}`;
    const get = (...keys: string[]) => keys.flatMap(k => block.fields.get(k) ?? []).join(' ').trim();
    const getList = (...keys: string[]) =>
      keys.flatMap(k => block.fields.get(k) ?? [])
        .flatMap(item => item.split(/[,;]/))
        .map(s => s.trim())
        .filter(Boolean);

    const headingParts = block.heading.split(/[—–-]/).map(s => s.trim()).filter(Boolean);
    const rawLocation = get('LOCATION', 'BỐI_CẢNH') || headingParts[0] || '';
    const locEnum = normalizeEnum(rawLocation, locations, locationAliases) ?? inferLocation(rawLocation + ' ' + get('VISUAL', 'HÌNH_ẢNH'), lastLocation);
    if (rawLocation && !normalizeEnum(rawLocation, locations, locationAliases) && inferLocation(rawLocation, 'hallway') === 'hallway' && !/hallway|hành lang/i.test(rawLocation)) {
      warnings.push({sceneId: id, field: 'location', message: `Cảnh ${idx + 1}: bối cảnh "${rawLocation}" không khớp chính xác, tạm ánh xạ sang "${locEnum}".`});
    }
    lastLocation = locEnum;

    const rawLight = get('LIGHTING', 'LIGHT', 'ÁNH_SÁNG') || headingParts[1] || 'night';
    const light = normalizeEnum(rawLight, ['night', 'day', 'neon', 'flicker', 'window', 'phone'], lightAliases) ?? 'night';
    const weather = normalizeEnum(get('WEATHER', 'THỜI_TIẾT'), ['clear', 'rain', 'fog'], weatherAliases) ?? 'clear';

    const rawShot = get('CAMERA', 'SHOT', 'GÓC_MÁY');
    const shot = normalizeEnum(rawShot, shots, shotAliases) ?? (['close', 'wide', 'medium'][idx % 3] as Scene['shot']);
    if (rawShot && !normalizeEnum(rawShot, shots, shotAliases)) {
      warnings.push({sceneId: id, field: 'shot', message: `Cảnh ${idx + 1}: góc máy "${rawShot}" không chuẩn, dùng "${shot}".`});
    }

    const rawMove = get('CAMERA_MOVE', 'MOVE', 'CHUYỂN_ĐỘNG');
    const move = normalizeEnum(rawMove, moves, moveAliases) ?? (['dolly-in', 'pan', 'track', 'reveal'][idx % 4] as Scene['move']);
    if (rawMove && !normalizeEnum(rawMove, moves, moveAliases)) {
      warnings.push({sceneId: id, field: 'move', message: `Cảnh ${idx + 1}: chuyển động "${rawMove}" không chuẩn, dùng "${move}".`});
    }

    const rawAction = get('ACTION', 'HÀNH_ĐỘNG');
    const action = normalizeEnum(rawAction, actions, actionAliases) ?? 'idle';
    if (rawAction && !normalizeEnum(rawAction, actions, actionAliases)) {
      warnings.push({sceneId: id, field: 'action', message: `Cảnh ${idx + 1}: hành động "${rawAction}" không chuẩn, dùng "${action}".`});
    }

    const rawExpr = get('EXPRESSION', 'EMOTION', 'BIỂU_CẢM');
    const expression = normalizeEnum(rawExpr, emotions, emotionAliases) ?? (idx === 0 ? 'surprised' : 'tense');
    if (rawExpr && !normalizeEnum(rawExpr, emotions, emotionAliases)) {
      warnings.push({sceneId: id, field: 'expression', message: `Cảnh ${idx + 1}: biểu cảm "${rawExpr}" không chuẩn, dùng "${expression}".`});
    }

    const charList = getList('CHARACTER', 'CHARACTERS', 'ACTOR', 'NHÂN_VẬT');
    const actorIds = charList
      .map(c => {
        const m = normalizeEnum(c, people, peopleAliases);
        if (!m) warnings.push({sceneId: id, field: 'actors', message: `Cảnh ${idx + 1}: nhân vật "${c}" chưa chuẩn, ánh xạ sang "student".`});
        return m ?? 'student';
      })
      .slice(0, 3);
    const finalActorIds = actorIds.length ? actorIds : (['student'] as Scene['actors'][number]['id'][]);

    const dialogueLines = (block.fields.get('DIALOGUE') ?? block.fields.get('THOẠI') ?? []).map(line => {
      const m = line.match(/^([^:]{1,24}):\s*(.+)$/);
      const spk = m ? (normalizeEnum(m[1], people, peopleAliases) ?? finalActorIds[0]) : finalActorIds[0];
      const text = (m ? m[2] : line).trim().slice(0, 260);
      return {speaker: spk, text};
    }).filter(d => d.text.length > 0).slice(0, 3);

    const soundList = getList('SOUND', 'SOUNDS', 'ÂM_THANH')
      .map(s => {
        const m = normalizeEnum(s, sounds, soundAliases);
        if (!m) warnings.push({sceneId: id, field: 'sounds', message: `Cảnh ${idx + 1}: âm thanh "${s}" không có trong thư viện mặc định.`});
        return m;
      })
      .filter((s): s is Scene['sounds'][number] => Boolean(s))
      .slice(0, 5);

    const propList = getList('PROP', 'PROPS', 'ĐẠO_CỤ')
      .map((p, k) => {
        const m = normalizeEnum(p, props, propAliases);
        if (!m) {
          warnings.push({sceneId: id, field: 'props', message: `Cảnh ${idx + 1}: đạo cụ "${p}" không có trong danh mục chuẩn.`});
          return undefined;
        }
        return {id: m, x: clampNum(180 + k * 140, 60, 480), y: 485};
      })
      .filter((p): p is {id: Scene['props'][number]['id']; x: number; y: number} => Boolean(p))
      .slice(0, 5);

    if (!propList.length && (action === 'read-message' || action === 'hold-phone')) {
      propList.push({id: 'phone', x: 365, y: 485});
    } else if (!propList.length && action === 'open-door') {
      propList.push({id: 'door', x: 365, y: 490});
    }

    const music = normalizeEnum(get('MUSIC', 'NHẠC_NỀN'), ['tense', 'soft', 'none'], musicAliases) ?? 'tense';
    const transition = normalizeEnum(get('TRANSITION', 'CHUYỂN_CẢNH'), transitions, transitionAliases) ?? 'cut';
    const rawBeat = get('BEAT', 'NHỊP');
    const beat = normalizeEnum(rawBeat, ['hook', 'setup', 'escalation', 'reveal', 'ending'], beatAliases) ??
      (idx === 0 ? 'hook' : idx === sceneBlocks.length - 1 ? 'ending' : idx === sceneBlocks.length - 2 ? 'reveal' : 'escalation');

    const seconds = parseSecondsValue(get('DURATION', 'SECONDS', 'THỜI_LƯỢNG'), Math.max(3, Math.min(10, request.seconds / sceneBlocks.length)));
    const narration = get('NARRATION', 'LỜI_KỂ').slice(0, 440);
    const visual = get('VISUAL', 'HÌNH_ẢNH').slice(0, 260);
    const subtitle = get('SUBTITLE', 'PHỤ_ĐỀ') || undefined;

    return {
      id,
      seconds,
      location: locEnum,
      actors: finalActorIds.map((actorId, k) => ({
        id: actorId,
        x: finalActorIds.length === 1 ? 260 : 165 + k * 115,
        action,
        expression,
        facing: k % 2 === 0 ? 'right' : 'left',
        speed: 1,
        intensity: 1,
        seconds: Math.min(seconds, 6),
        delay: 0,
      })),
      props: propList,
      shot,
      move,
      light,
      weather,
      narration,
      dialogue: dialogueLines,
      sounds: soundList,
      music,
      transition,
      beat,
      subtitle,
      visual,
    };
  });

  const sceneIds = parsedScenes.map(s => s.id);
  const twists = twistBlocks.slice(0, 3).map((tw, idx) => {
    const targetScene = tw.scene && sceneIds.includes(tw.scene)
      ? tw.scene
      : sceneIds[Math.max(1, sceneIds.length - (twistBlocks.length - idx))];
    const targetIndex = sceneIds.indexOf(targetScene);
    const validClues = tw.clues.filter(c => sceneIds.includes(c) && sceneIds.indexOf(c) < targetIndex);
    const clues = validClues.length ? validClues : [sceneIds[0]];
    if (tw.clues.length && !validClues.length) {
      warnings.push({sceneId: targetScene, field: 'twists', message: `Twist ${idx + 1}: các cảnh manh mối (${tw.clues.join(', ')}) chưa đứng trước cảnh tiết lộ ${targetScene}.`});
    }
    return {
      scene: targetScene,
      belief: (tw.belief || 'Giả định ban đầu của người xem.').slice(0, 240),
      truth: (tw.truth || 'Sự thật được hé lộ ở cảnh twist.').slice(0, 240),
      clueScenes: clues.slice(0, 4),
      cause: (tw.cause || 'Chi tiết đã cài sẵn từ các cảnh trước.').slice(0, 240),
    };
  });

  const story = validateStory({
    title: (title || 'Kịch bản Markdown').slice(0, 90),
    language,
    genre,
    style,
    subtitleStyle,
    voice,
    premise: (premise || parsedScenes[0].narration || parsedScenes[0].visual || title || 'Phim ngắn dọc 9:16').slice(0, 400),
    goal,
    mystery,
    twists,
    scenes: parsedScenes,
  });

  return {story, warnings};
}

function parseTimestampMs(raw: string): number {
  const m = raw.trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{3})/);
  if (!m) return 0;
  return ((Number(m[1] ?? 0) * 3600) + (Number(m[2]) * 60) + Number(m[3])) * 1000 + Number(m[4]);
}

/** Parse SRT or VTT subtitle file into timed scenes without rewriting text. */
function parseSubtitleScreenplay(input: string, request: Request): {story: Story; warnings: ImportWarning[]} {
  const warnings: ImportWarning[] = [];
  const cleaned = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/^WEBVTT[^\n]*\n+/i, '').trim();
  const blocks = cleaned.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
  const cues: {startMs: number; endMs: number; text: string}[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    const timeIdx = lines.findIndex(l => l.includes('-->'));
    if (timeIdx < 0) continue;
    const [a, b] = lines[timeIdx].split('-->');
    const startMs = parseTimestampMs(a);
    const endMs = parseTimestampMs(b.trim().split(/\s+/)[0]);
    const text = lines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (text) cues.push({startMs, endMs: Math.max(startMs + 800, endMs), text});
  }

  if (cues.length < 2) {
    throw Error('Tệp phụ đề SRT/VTT cần ít nhất 2 đoạn thoại có mốc thời gian hợp lệ.');
  }

  // Group cues into 2..12 scenes preserving chronological order and measured duration
  const targetScenes = Math.min(12, Math.max(2, Math.ceil(cues.length / Math.ceil(cues.length / 8))));
  const perScene = Math.ceil(cues.length / targetScenes);
  const grouped: {startMs: number; endMs: number; text: string}[] = [];
  for (let i = 0; i < cues.length; i += perScene) {
    const slice = cues.slice(i, i + perScene);
    grouped.push({
      startMs: slice[0].startMs,
      endMs: slice.at(-1)!.endMs,
      text: slice.map(c => c.text).join(' ').slice(0, 430),
    });
  }

  let currentLoc: Scene['location'] = 'hallway';
  const scenes: Scene[] = grouped.map((g, i) => {
    currentLoc = inferLocation(g.text, currentLoc);
    const secs = clampNum((g.endMs - g.startMs) / 1000, 1.5, 18);
    return {
      id: `scene-${i + 1}`,
      seconds: secs,
      location: currentLoc,
      actors: [{id: 'student', x: 260, action: i === 0 ? 'look-right' : 'talk', expression: i === 0 ? 'surprised' : 'tense', facing: 'right', speed: 1, intensity: 1, seconds: Math.min(secs, 5), delay: 0}],
      props: [],
      shot: (['close', 'medium', 'wide'][i % 3] as Scene['shot']),
      move: (['dolly-in', 'pan', 'track', 'reveal'][i % 4] as Scene['move']),
      light: 'night',
      weather: 'clear',
      narration: g.text,
      dialogue: [],
      sounds: i === 0 ? ['ping'] : [],
      music: 'tense',
      transition: 'cut',
      beat: i === 0 ? 'hook' : i === grouped.length - 1 ? 'ending' : 'escalation',
      visual: '',
    };
  });

  warnings.push({message: `Đã nhập ${cues.length} đoạn phụ đề thành ${scenes.length} cảnh giữ nguyên lời và thời lượng.`});
  const story = validateStory({
    title: scenes[0].narration.slice(0, 56) || 'Phim nhập từ phụ đề',
    language: request.language,
    genre: request.genre,
    style: request.style,
    subtitleStyle: request.subtitleStyle,
    voice: request.voice,
    premise: scenes[0].narration.slice(0, 240),
    scenes,
  });
  return {story, warnings};
}

function parsePlainTextScreenplay(input: string, request: Request): Story {
  const blocks = input.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
  const possibleTitle = blocks[0]?.split('\n')[0] ?? '';
  const hasTitle = /^(?:tựa(?: phim)?|tiêu đề|title)\s*:/i.test(possibleTitle) ||
    (blocks.length > 2 && blocks[0] === possibleTitle && possibleTitle.length < 75 && !/[.!?…]$/.test(possibleTitle));
  const first = hasTitle ? possibleTitle.replace(/^(?:tựa(?: phim)?|tiêu đề|title)\s*:\s*/i, '').trim() : 'Phim nhập từ kịch bản';
  const locationTitle = hasTitle ? blocks[0].slice(possibleTitle.length).trim() : '';
  const body = hasTitle ? [locationTitle, ...blocks.slice(1)].filter(Boolean).join('\n\n') : input;
  let parts = body.split(/\n\s*\n|\n(?=(?:cảnh|scene)\s*\d)/iu).filter(Boolean);
  if (parts.length < 2) parts = body.match(/[^.!?…]+(?:[.!?…]+|$)/gu)?.map(x => x.trim()).filter(Boolean) ?? [body];
  if (parts.length < 2) {
    const words = body.split(/\s+/u);
    if (words.length < 5) throw Error('Hãy nhập ít nhất hai cảnh hoặc một đoạn kể có từ năm từ.');
    const middle = Math.ceil(words.length / 2);
    parts = [words.slice(0, middle).join(' '), words.slice(middle).join(' ')];
  }
  while (parts.length > 12) {
    let best = 0, bestLen = Infinity;
    for (let i = 0; i < parts.length - 1; i++) {
      const len = parts[i].length + parts[i + 1].length;
      if (len < bestLen) { bestLen = len; best = i; }
    }
    parts.splice(best, 2, parts[best] + '\n\n' + parts[best + 1]);
  }
  const scriptLength = parts.reduce((n, p) => n + p.length, 0);
  if (scriptLength > 5100) throw Error('Kịch bản quá dài. Hãy chia thành từng tập ngắn.');
  const castNames = new Map<string, Scene['actors'][number]['id']>();
  let current: Scene['location'] = 'hallway';
  const scenes = parts.map((p, i) => {
    current = inferLocation(p, current);
    const dialogue: Scene['dialogue'] = [];
    const paragraphs = p.split(/\n/u).filter(line => !/^\s*(?:cảnh|scene)\s*\d/i.test(line));
    const narration = paragraphs.flatMap(line => {
      const match = line.match(/^\s*([\p{L}][\p{L} ]{0,20}):\s*(.+)$/u);
      if (!match || dialogue.length >= 3 || match[2].length > 260) return [line.trim()];
      const label = match[1].toLowerCase();
      if (/^(?:lời kể|kể chuyện|narrator)$/.test(label)) return [match[2]];
      if (!castNames.has(label)) castNames.set(label, people[castNames.size % people.length]);
      dialogue.push({speaker: castNames.get(label)!, text: match[2]});
      return [];
    }).filter(Boolean).join(' ');
    const action = /điện thoại|tin nhắn|phone|message/i.test(p) ? 'read-message' : /chạy|run/i.test(p) ? 'run' : /mở cửa|open.*door/i.test(p) ? 'open-door' : i % 2 === 0 ? 'walk' : 'look-right';
    const ids = [...new Set(dialogue.map(x => x.speaker))];
    const actorIds = ids.length ? ids : ['student' as const];
    return {
      id: 'scene-' + (i + 1),
      seconds: Math.max(2, Math.min(17, request.seconds / parts.length)),
      location: current,
      actors: actorIds.map((id, k) => ({id, x: actorIds.length === 1 ? 251 : 154 + k * 110, expression: i === 0 ? 'surprised' : 'tense', action: ids.length ? 'talk' : action})),
      props: action === 'read-message' ? [{id: 'phone', x: 365, y: 485}] : action === 'open-door' ? [{id: 'door', x: 365, y: 490}] : [],
      shot: ['close', 'wide', 'medium'][i % 3],
      move: ['dolly-in', 'track', 'pan', 'reveal'][i % 4],
      narration,
      dialogue,
      beat: i === 0 ? 'hook' : i === parts.length - 1 ? 'ending' : 'escalation',
      sounds: action === 'read-message' ? ['ping'] : action === 'open-door' ? ['door'] : i % 2 === 0 ? ['step'] : [],
    };
  });
  let finalScenes = scenes.flatMap(s => splitLongScene(s as unknown as Record<string, unknown>)) as unknown as Scene[];
  if (finalScenes.length > 12) finalScenes = mergeScenes(finalScenes as unknown as Record<string, unknown>[], 12).scenes as unknown as Scene[];
  finalScenes[0].beat = 'hook';
  finalScenes[finalScenes.length - 1].beat = 'ending';
  for (let i = 1; i < finalScenes.length - 1; i++) {
    if (finalScenes[i].beat === 'hook' || finalScenes[i].beat === 'ending') finalScenes[i].beat = 'escalation';
  }
  try {
    return validateStory({
      title: first,
      language: request.language,
      genre: request.genre,
      style: request.style,
      voice: request.voice,
      subtitleStyle: request.subtitleStyle,
      premise: body.trim().slice(0, 280),
      scenes: finalScenes,
    });
  } catch (error) {
    throw Error(explainImportError(error, {scenes: finalScenes}));
  }
}

export function inspectScriptImport(input: string, defaults?: Partial<Request>): ScriptInspection {
  const req = requestSchema.parse({mode: 'import', script: input, ...(defaults ?? {})});
  const trimmed = input.trim();
  const format = detectScriptFormat(trimmed);
  if (!trimmed) {
    const errors: ImportErrorDetail[] = [{field: 'script', suggestion: 'Dán kịch bản JSON, Markdown, TXT, SRT hoặc VTT.', message: 'Hãy dán kịch bản, lời thoại hoặc JSON.'}];
    return {ok: false, format, warnings: [], errors};
  }
  try {
    if (format === 'json') {
      const jsonText = extractJsonText(trimmed);
      if (!jsonText) throw new SyntaxError('Không tìm thấy JSON hợp lệ.');
      const parsed = JSON.parse(jsonText);
      const {story: normalized, manifestProduction} = normalizeImported(parsed, req);
      try {
        const story = validateStory(normalized);
        const manifest = buildDefaultManifest(story, {
          profile: req.profile,
          visualMode: req.visualMode,
          fps: req.fps,
          qualityPreset: req.qualityPreset,
          ...(manifestProduction ?? {}),
        });
        return {ok: true, format, story, manifest, warnings: [], errors: []};
      } catch (err) {
        const errors = extractStructuredErrors(err, normalized);
        return {ok: false, format, warnings: [], errors, repairPrompt: buildRepairPrompt(trimmed, errors)};
      }
    }
    if (format === 'markdown') {
      const {story, warnings} = parseMarkdownScreenplay(trimmed, req);
      const manifest = buildDefaultManifest(story, {profile: req.profile, visualMode: req.visualMode, fps: req.fps, qualityPreset: req.qualityPreset});
      return {ok: true, format, story, manifest, warnings, errors: []};
    }
    if (format === 'srt' || format === 'vtt') {
      const {story, warnings} = parseSubtitleScreenplay(trimmed, req);
      const manifest = buildDefaultManifest(story, {profile: req.profile, visualMode: req.visualMode, fps: req.fps, qualityPreset: req.qualityPreset});
      return {ok: true, format, story, manifest, warnings, errors: []};
    }
    const story = parsePlainTextScreenplay(trimmed, req);
    const manifest = buildDefaultManifest(story, {profile: req.profile, visualMode: req.visualMode, fps: req.fps, qualityPreset: req.qualityPreset});
    return {ok: true, format, story, manifest, warnings: [], errors: []};
  } catch (err) {
    const errors = extractStructuredErrors(err);
    return {ok: false, format, warnings: [], errors, repairPrompt: buildRepairPrompt(trimmed, errors)};
  }
}

export function importStory(request: Request, override = false): Story {
  const input = request.script.trim();
  if (!input) throw Error('Hãy dán kịch bản, lời thoại hoặc JSON.');
  const format = detectScriptFormat(input);
  if (format === 'json') {
    const jsonText = extractJsonText(input)!;
    let parsed: unknown;
    try { parsed = JSON.parse(jsonText); }
    catch (error) { throw Error(explainImportError(error)); }
    const {story: normalized} = normalizeImported(parsed, request);
    try {
      return validateStory(override ? {...(normalized as Record<string, unknown>), voice: request.voice, subtitleStyle: request.subtitleStyle} : normalized);
    } catch (error) { throw Error(explainImportError(error, normalized)); }
  }
  if (format === 'markdown') {
    const {story} = parseMarkdownScreenplay(input, request);
    return override ? {...story, voice: request.voice, subtitleStyle: request.subtitleStyle} : story;
  }
  if (format === 'srt' || format === 'vtt') {
    const {story} = parseSubtitleScreenplay(input, request);
    return override ? {...story, voice: request.voice, subtitleStyle: request.subtitleStyle} : story;
  }
  return parsePlainTextScreenplay(input, request);
}
