import {z} from 'zod';

export const locations = ['hallway','apartment','elevator','bedroom','street','school','stairs','office','warehouse','security','rooftop','station'] as const;
export const people = ['student','young-man','young-woman','adult','elder','stranger'] as const;
export const actions = ['idle','walk','run','look-left','look-right','turn','blink','talk','reach','pick-up','hold-phone','read-message','open-door','knock','sit','stand','step-back','shock','fear','fall','point','gesture'] as const;
export const emotions = ['neutral','happy','sad','afraid','alarm','doubt','angry','surprised','confused','tense'] as const;
export const shots = ['establishing','wide','medium','close','extreme','over-shoulder','pov','insert','reaction','profile','low-angle','high-angle','dutch-angle'] as const;
export const moves = ['hold','dolly-in','dolly-out','pan','tilt','track','shake','focus','dutch','reveal','slow-zoom'] as const;
export const props = ['phone','clock','door','key','box','letter','photo','camera','tv','computer','mirror','desk'] as const;
export const sounds = ['step','door','knock','ping','rain','wind','heart','rise','impact','room','elevator','cut'] as const;
export const themes = ['Mystery','Psychological Thriller','Science Fiction','Horror Mystery','Emotional Drama','Time Travel','School Mystery','Urban Legends','Supernatural','Detective','Unexpected Comedy'] as const;
export const styles = ['cinematic','mystery','depth','cartoon'] as const;
export const subtitleStyles = ['cinematic','minimal','karaoke','bold','kinetic','dialogue'] as const;
export const profiles = ['narrator','bright','low'] as const;
export const transitions = ['cut','flash','fade','match','directional','light','audio-bridge'] as const;
export const visualModes = ['procedural','cinematic-25d','artwork','hybrid'] as const;
export const productionProfiles = ['tiktok-discovery','tiktok-story','creator-rewards','serialized-mystery'] as const;
export const lipSyncModes = ['envelope','manual','hidden'] as const;
export const blendModes = ['normal','multiply','screen','overlay','soft-light'] as const;
export const layerAnimations = ['none','fade','slide-left','slide-right','slide-up','zoom'] as const;

export type VisualMode = typeof visualModes[number];
export type ProductionProfile = typeof productionProfiles[number];
export type LipSyncMode = typeof lipSyncModes[number];

export const profileGuidelines: Record<ProductionProfile, {
  nameVi: string;
  nameEn: string;
  minSeconds: number;
  maxSeconds: number;
  targetSeconds: number;
  summaryVi: string;
  summaryEn: string;
  noteVi?: string;
}> = {
  'tiktok-discovery': {
    nameVi: 'TikTok Khám phá',
    nameEn: 'TikTok Discovery',
    minSeconds: 30,
    maxSeconds: 60,
    targetSeconds: 45,
    summaryVi: '30–60 giây · Hook mở mạnh 1–3 giây, nhịp nhanh dễ đọc, một xung đột trung tâm và cú chốt rõ.',
    summaryEn: '30–60s · Strong 1–3s hook, brisk readable pacing, clear conflict and sharp ending.',
  },
  'tiktok-story': {
    nameVi: 'TikTok Kể chuyện',
    nameEn: 'TikTok Story',
    minSeconds: 60,
    maxSeconds: 90,
    targetSeconds: 75,
    summaryVi: '65–90 giây · Phát triển nhân vật, nhiều lớp hé lộ tăng tiến, tài nguyên hình ảnh nguyên bản.',
    summaryEn: '65–90s · Deeper character arc, escalating reveals, original visual assets.',
  },
  'creator-rewards': {
    nameVi: 'Ứng viên Creator Rewards',
    nameEn: 'Creator Rewards Candidate',
    minSeconds: 65,
    maxSeconds: 120,
    targetSeconds: 75,
    summaryVi: '65–120 giây · Kể chuyện nguyên bản, phát triển cảnh thực sự, không lặp filler dạng slideshow.',
    summaryEn: '65–120s · Original storytelling with coherent scene progression; no slideshow filler.',
    noteVi: 'Hồ sơ này chỉ hỗ trợ chuẩn bị thời lượng và tính nguyên bản nội dung; không khẳng định tài khoản đủ điều kiện chương trình Creator Rewards.',
  },
  'serialized-mystery': {
    nameVi: 'Bí ẩn nhiều tập',
    nameEn: 'Serialized Mystery',
    minSeconds: 60,
    maxSeconds: 120,
    targetSeconds: 80,
    summaryVi: '60–120 giây · Nhân vật và bối cảnh nhất quán qua các tập, có liên kết tập trước và cliffhanger.',
    summaryEn: '60–120s · Recurring cast and locations across episodes, continuity links and cliffhanger.',
  },
};

const actor = z.object({
  id:z.enum(people), x:z.number().min(65).max(475), action:z.enum(actions),
  expression:z.enum(emotions), facing:z.enum(['left','right']).default('right'),
  speed:z.number().min(.4).max(2.5).default(1), intensity:z.number().min(.2).max(1.5).default(1),
  seconds:z.number().min(.3).max(20).default(4), delay:z.number().min(0).max(15).default(0)
});
const prop = z.object({id:z.enum(props), x:z.number().min(45).max(495), y:z.number().min(165).max(670), label:z.string().max(70).optional()});

export const sceneSchema = z.object({
  id:z.string().regex(/^[a-z0-9-]+$/).max(25), seconds:z.number().min(1.5).max(24),
  location:z.enum(locations), actors:z.array(actor).max(3), props:z.array(prop).max(5),
  shot:z.enum(shots), move:z.enum(moves),
  light:z.enum(['night','day','neon','flicker','window','phone']).default('night'),
  weather:z.enum(['clear','rain','fog']).default('clear'),
  narration:z.string().max(440), dialogue:z.array(z.object({speaker:z.enum(people),text:z.string().min(1).max(260)})).max(3).default([]),
  sounds:z.array(z.enum(sounds)).max(5).default([]), music:z.enum(['tense','soft','none']).default('tense'),
  transition:z.enum(transitions).default('cut'), beat:z.enum(['hook','setup','escalation','reveal','ending']).default('setup'),
  subtitle:z.string().max(440).optional(), visual:z.string().max(260).default('')
});

const twist = z.object({
  scene:z.string(), belief:z.string().min(4).max(240), truth:z.string().min(4).max(240),
  clueScenes:z.array(z.string()).min(1).max(4), cause:z.string().min(4).max(240)
});

export const storySchema = z.object({
  title:z.string().min(2).max(90), language:z.enum(['vi','en']), genre:z.enum(themes),
  style:z.enum(styles).default('cinematic'), subtitleStyle:z.enum(subtitleStyles).default('cinematic'),
  voice:z.enum(profiles).default('narrator'),
  premise:z.string().min(3).max(400), goal:z.string().max(200).default(''), mystery:z.string().max(200).default(''),
  alternateTitles:z.array(z.string().min(3).max(90)).max(2).default([]),
  twists:z.array(twist).max(3).default([]), scenes:z.array(sceneSchema).min(2).max(16)
});

export const layerTransformSchema = z.object({
  assetId: z.string().min(1).max(80),
  x: z.number().min(-400).max(940).default(270),
  y: z.number().min(-400).max(1360).default(480),
  scale: z.number().min(0.1).max(4).default(1),
  rotation: z.number().min(-180).max(180).default(0),
  opacity: z.number().min(0).max(1).default(1),
  depth: z.number().min(0).max(2).default(0.4),
  blendMode: z.enum(blendModes).default('normal'),
  enter: z.enum(layerAnimations).default('none'),
  exit: z.enum(layerAnimations).default('none'),
  durationSeconds: z.number().min(0.2).max(30).optional(),
});

export const sceneCompositionSchema = z.object({
  sceneId: z.string().regex(/^[a-z0-9-]+$/).max(25),
  title: z.string().max(90).optional(),
  backgroundAssetId: z.string().nullable().default(null),
  midgroundLayers: z.array(layerTransformSchema).max(6).default([]),
  foregroundLayers: z.array(layerTransformSchema).max(6).default([]),
  characterAssets: z.record(z.string(), z.string()).default({}),
  propAssets: z.array(layerTransformSchema).max(6).default([]),
  videoAssetId: z.string().nullable().default(null),
  voiceAssetId: z.string().nullable().default(null),
  camera: z.object({
    preset: z.enum(moves).optional(),
    shot: z.enum(shots).optional(),
    parallaxBg: z.number().min(0).max(1).default(0.15),
    parallaxMid: z.number().min(0).max(1.5).default(0.4),
    parallaxChar: z.number().min(0).max(1.8).default(0.8),
    parallaxFg: z.number().min(0).max(2).default(1.1),
  }).default({parallaxBg:0.15,parallaxMid:0.4,parallaxChar:0.8,parallaxFg:1.1}),
  effects: z.object({
    filmGrain: z.number().min(0).max(1).default(0.12),
    vignette: z.number().min(0).max(1).default(0.68),
    volumetricLight: z.boolean().default(true),
    backgroundBlur: z.number().min(0).max(12).default(0),
    foregroundBlur: z.number().min(0).max(12).default(0),
    particles: z.enum(['auto','none','dust','rain','fog']).default('auto'),
  }).default({filmGrain:0.12,vignette:0.68,volumetricLight:true,backgroundBlur:0,foregroundBlur:0,particles:'auto'}),
  lipSyncMode: z.enum(lipSyncModes).default('envelope'),
  suspensePauseMs: z.number().min(0).max(2000).default(0),
});

export const characterAudioSchema = z.object({
  voiceProfile: z.enum(profiles).default('narrator'),
  volume: z.number().min(0).max(2).default(1),
  rate: z.number().min(0.75).max(1.35).default(1),
  delayMs: z.number().min(0).max(1500).default(0),
});

export const audioMixConfigSchema = z.object({
  narrationGain: z.number().min(0).max(2).default(1),
  dialogueGain: z.number().min(0).max(2).default(1),
  musicGain: z.number().min(0).max(2).default(0.85),
  ambientGain: z.number().min(0).max(2).default(0.8),
  sfxGain: z.number().min(0).max(2).default(0.95),
  duckingStrength: z.number().min(0).max(0.95).default(0.74),
  targetLufs: z.number().min(-24).max(-10).default(-14),
  truePeakDb: z.number().min(-3).max(-0.5).default(-1),
  musicAssetId: z.string().nullable().default(null),
  characterVoices: z.record(z.string(), characterAudioSchema).default({}),
  soundEffectOverrides: z.record(z.string(), z.string()).default({}),
});

export const subtitleConfigSchema = z.object({
  style: z.enum(subtitleStyles).default('cinematic'),
  maxCharsPerLine: z.number().min(18).max(40).default(30),
  verticalPosition: z.number().min(560).max(800).default(725),
  lineSpacing: z.number().min(20).max(36).default(27),
  showSafeZonePreview: z.boolean().default(true),
  highlightKeywords: z.boolean().default(true),
});

export const disclosureSchema = z.object({
  usesExternalAiAssets: z.boolean().default(false),
  usesSyntheticVoice: z.boolean().default(true),
  aiDisclosureConfirmed: z.boolean().default(false),
  notes: z.string().max(400).default(''),
});

export const coverConfigSchema = z.object({
  sceneId: z.string().optional(),
  frameRatio: z.number().min(0).max(1).default(0.45),
  coverAssetId: z.string().nullable().default(null),
  titleOverride: z.string().max(90).default(''),
  titlePosition: z.enum(['top','middle','bottom']).default('middle'),
});

export const seriesMetaSchema = z.object({
  seriesName: z.string().max(90).default(''),
  seasonNumber: z.number().int().min(1).max(99).default(1),
  episodeNumber: z.number().int().min(1).max(999).default(1),
  previousEpisodeRef: z.string().max(160).default(''),
  nextEpisodeHook: z.string().max(200).default(''),
});

export const productionManifestSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  story: storySchema,
  production: z.object({
    profile: z.enum(productionProfiles).default('tiktok-discovery'),
    visualMode: z.enum(visualModes).default('hybrid'),
    aspectRatio: z.literal('9:16').default('9:16'),
    fps: z.union([z.literal(30), z.literal(60)]).default(30),
    qualityPreset: z.enum(['preview','standard','archival']).default('standard'),
    scenes: z.array(sceneCompositionSchema).default([]),
    audio: audioMixConfigSchema.default(() => audioMixConfigSchema.parse({})),
    subtitles: subtitleConfigSchema.default(() => subtitleConfigSchema.parse({})),
    series: seriesMetaSchema.optional(),
    cover: coverConfigSchema.default(() => coverConfigSchema.parse({})),
    disclosure: disclosureSchema.default(() => disclosureSchema.parse({})),
    keywords: z.array(z.string().max(40)).max(12).default([]),
  }),
});

export type Story = z.infer<typeof storySchema>;
export type Scene = Story['scenes'][number];
export type Actor = Scene['actors'][number];
export type Prop = Scene['props'][number];
export type LayerTransform = z.infer<typeof layerTransformSchema>;
export type SceneComposition = z.infer<typeof sceneCompositionSchema>;
export type AudioMixConfig = z.infer<typeof audioMixConfigSchema>;
export type SubtitleConfig = z.infer<typeof subtitleConfigSchema>;
export type DisclosureMeta = z.infer<typeof disclosureSchema>;
export type CoverConfig = z.infer<typeof coverConfigSchema>;
export type SeriesMeta = z.infer<typeof seriesMetaSchema>;
export type ProductionManifest = z.infer<typeof productionManifestSchema>;

export type ResolvedLayer = LayerTransform & { dataUrl: string };
export type ResolvedSceneVisuals = {
  backgroundDataUrl?: string;
  midgroundLayers: ResolvedLayer[];
  foregroundLayers: ResolvedLayer[];
  characterCutouts: Record<string, string>;
  propLayers: ResolvedLayer[];
  composition: SceneComposition;
};

export type Cue = {start:number;end:number;text:string;speaker?:Actor['id']; levels?:number[]};
export type Shot = Scene & {start:number;frames:number;cues:Cue[];visuals?:ResolvedSceneVisuals};
export type Film = {
  story:Story;
  shots:Shot[];
  frames:number;
  fps?:30|60;
  background?:string;
  voiceProvider?:string;
  visualMode?:VisualMode;
  profile?:ProductionProfile;
  subtitleConfig?:SubtitleConfig;
  manifest?:ProductionManifest;
};
export const fps = 30;

export function buildDefaultManifest(
  story: Story,
  overrides?: Partial<ProductionManifest['production']>,
): ProductionManifest {
  const existingMap = new Map((overrides?.scenes ?? []).map(s => [s.sceneId, s]));
  const scenes: SceneComposition[] = story.scenes.map(scene => {
    const existing = existingMap.get(scene.id);
    return sceneCompositionSchema.parse({
      ...(existing ?? {}),
      sceneId: scene.id,
      camera: {
        preset: existing?.camera?.preset ?? scene.move,
        shot: existing?.camera?.shot ?? scene.shot,
        parallaxBg: existing?.camera?.parallaxBg ?? 0.15,
        parallaxMid: existing?.camera?.parallaxMid ?? 0.4,
        parallaxChar: existing?.camera?.parallaxChar ?? 0.8,
        parallaxFg: existing?.camera?.parallaxFg ?? 1.1,
      },
    });
  });
  return productionManifestSchema.parse({
    schemaVersion: 1,
    story,
    production: {
      profile: overrides?.profile ?? 'tiktok-discovery',
      visualMode: overrides?.visualMode ?? 'hybrid',
      aspectRatio: '9:16',
      fps: overrides?.fps ?? 30,
      qualityPreset: overrides?.qualityPreset ?? 'standard',
      scenes,
      audio: overrides?.audio ?? {},
      subtitles: overrides?.subtitles ?? { style: story.subtitleStyle },
      series: overrides?.series,
      cover: overrides?.cover ?? {},
      disclosure: overrides?.disclosure ?? {},
      keywords: overrides?.keywords ?? [],
    },
  });
}

export function validateStory(input:unknown, strict=false):Story {
  const story = storySchema.parse(input);
  const ids = story.scenes.map(scene=>scene.id);
  if (new Set(ids).size !== ids.length) throw Error('Mỗi cảnh cần mã riêng.');
  for (const twist of story.twists) {
    const index = ids.indexOf(twist.scene);
    if (index < 1 || twist.clueScenes.some(clue=>!ids.slice(0,index).includes(clue))) {
      throw Error('Mỗi cú twist cần chỉ đến cảnh có thật và manh mối xuất hiện trước đó.');
    }
  }
  if (strict && (story.scenes[0].beat!=='hook' || story.scenes.at(-1)?.beat!=='ending' ||
      story.twists.length<2 || new Set(story.twists.map(t=>t.scene)).size!==story.twists.length ||
      story.twists.some((t,i)=>i>0 && ids.indexOf(t.scene)<=ids.indexOf(story.twists[i-1].scene)) ||
      !story.goal || !story.mystery)) {
    throw Error('Thiếu hook, mục tiêu, bí ẩn, kết thúc hoặc hai cú twist theo thứ tự.');
  }
  return story;
}

export function assess(story:Story) {
  const spoken = story.scenes.filter(s=>s.narration||s.dialogue.length).length;
  const actionsUsed = new Set(story.scenes.flatMap(s=>s.actors.map(a=>a.action))).size;
  const shotsUsed = new Set(story.scenes.map(s=>s.shot)).size;
  const score = (n:number)=>Math.max(0,Math.min(100,n));
  return {method:'Kiểm tra cấu trúc tất định (không dự đoán lượt xem hay chấm điểm nghệ thuật)',
    originality:null, hookStrength:story.scenes[0].beat==='hook'?80:30,
    narrativeLogic:story.twists.length?65:null, suspense:score(story.scenes.filter(s=>s.beat==='escalation').length*28+40),
    foreshadowing:score(story.twists.reduce((n,t)=>n+t.clueScenes.length,0)*20),
    twistImpact:null, characterMotivation:story.goal?75:null,
    endingSatisfaction:null, visualFeasibility:score(55+actionsUsed*4+shotsUsed*3),
    rewatchPotential:story.twists.length>=2?65:null, narratedScenes:spoken,
    review:[
      'Độ nguyên bản, logic nhân quả và tác động cảm xúc của cú twist (cần người duyệt)',
      'Bố cục nhân vật, tài nguyên hình ảnh, đọc rõ phụ đề trong vùng an toàn TikTok',
      'Xác nhận quyền sử dụng tài nguyên và nhãn công bố AI khi đăng tải'
    ]};
}
