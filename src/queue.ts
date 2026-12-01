import {createHash,randomUUID} from 'node:crypto';
import {access,copyFile,cp,mkdir,readFile,readdir,rm,stat} from 'node:fs/promises';
import {isAbsolute,join,resolve,sep} from 'node:path';
import {performance} from 'node:perf_hooks';
import {prepareAudio} from './audio.ts';
import {dataDir,defaultOutput,loadJson,saveJson} from './io.ts';
import {station,tomorrow,tomorrowDirected} from './examples.ts';
import {contactFrames,generateCoverImage,rendererStatus,renderEpisode,savePackage,verifyMedia} from './render.ts';
import {importStory,requestSchema} from './story.ts';
import type {Request} from './story.ts';
import {assess,buildDefaultManifest,fps as defaultFps,validateStory} from './schema.ts';
import type {CoverConfig,Film,ProductionManifest,ResolvedLayer,ResolvedSceneVisuals,Story} from './schema.ts';
import {getProvider} from './voice.ts';
import {backgroundsDir,readBackground} from './background.ts';
import {
  assetHasLicenseWarning,assetsRoot,getAssetFilePath,listAssets,
  listCharacterBible,listEnvironments,readAssetDataUrl
} from './asset-store.ts';
import {getProject} from './projects.ts';
import {analyzeStoryDirection} from './director.ts';

export type Status=
  |'imported'|'queued'|'validating'|'planning'|'assets'|'audio'
  |'animation'|'rendering'|'quality'|'completed'|'failed'|'paused'|'canceled'|'skipped';

const running=new Set<string>(['imported','writing','validating','planning','storyboarding','assets','audio','compiling','animation','rendering','quality']);

export type Job={
  id:string;episodeId:string;dir:string;created:string;completed?:string;
  status:Status;stage:Status;
  title?:string;genre?:string;language?:Story['language'];duration?:number;
  fps?:30|60;resolution?:string;visualMode?:string;profile?:string;renderSeconds?:number;
  approved?:boolean;progress?:number;error?:string;
  logs:{time:string;text:string}[];
  request:Request;overrideVoice?:boolean;revisionOf?:string;
};

export type Settings={language:'vi'|'en';outputDir:string;onboarded:boolean};
type State={paused:boolean;next:number;settings:Settings;jobs:Job[]};
const stateFile=join(dataDir,'state.json');
const initial:State={paused:false,next:3,settings:{language:'vi',outputDir:defaultOutput,onboarded:false},jobs:[]};
const loaded=await loadJson<Record<string,unknown>>(stateFile,initial as unknown as Record<string,unknown>);
const rawSettings=(loaded.settings??{}) as Record<string,unknown>;
const state:State={
  paused:Boolean(loaded.paused),
  next:typeof loaded.next==='number'&&loaded.next>=3?loaded.next:3,
  settings:{
    language:rawSettings.language==='en'?'en':'vi',
    outputDir:typeof rawSettings.outputDir==='string'&&rawSettings.outputDir.trim()?rawSettings.outputDir:defaultOutput,
    onboarded:Boolean(rawSettings.onboarded),
  },
  jobs:Array.isArray(loaded.jobs)?(loaded.jobs as Job[]):[],
};

for(const job of state.jobs) if(running.has(job.status)){
  job.status='queued'; job.stage='queued'; job.progress=undefined; append(job,'Tiếp tục từ checkpoint sau khi mở lại studio.');
}
const now=()=>new Date().toISOString();
function append(job:Job,text:string){
  job.logs.push({time:new Date().toISOString(),text});
  job.logs=job.logs.slice(-60);
}
let pending=Promise.resolve();
function persist(){
  const snapshot=structuredClone(state);
  const saving=pending.catch(()=>{}).then(()=>saveJson(stateFile,snapshot));
  pending=saving;
  return saving;
}
await persist();

let working=false;
let active:Job|undefined;
let controller:AbortController|undefined;
let closing=false;
let maintenance=false;

const checkpoint=(job:Job)=>join(dataDir,'checkpoints',job.id);
export const importsDir=join(dataDir,'audio-imports');
export const findJob=(id:string)=>state.jobs.find(job=>job.id===id);
export const queueView=()=>({
  ...state,
  jobs:state.jobs.map(job=>({
    ...job,
    request:{...job.request,script:undefined,audioImports:undefined,manifest:undefined}
  }))
});

export async function health(){
  const assets=await listAssets().catch(()=>[]);
  const viProv=getProvider('vi').id;
  const enProv=getProvider('en').id;
  return {
    offlineOnly:true,
    runtimeAiApiRequired:false,
    renderer:rendererStatus(),
    voice:{
      vi:viProv.split(':')[0],
      en:enProv.split(':')[0],
      viDetail:viProv,
      enDetail:enProv,
      piperInstalled:viProv.startsWith('piper:'),
    },
    assets:{
      total:assets.length,
      licenseWarnings:assets.filter(assetHasLicenseWarning).length,
    },
  };
}

export async function changeSettings(update:Partial<Settings>){
  if(update.outputDir){
    if(!isAbsolute(update.outputDir))throw Error('Nhập đường dẫn đầy đủ đến một thư mục trên máy.');
    update.outputDir=resolve(update.outputDir);
    const normalizedData=resolve(dataDir).toLowerCase();
    const normalizedOutput=update.outputDir.toLowerCase();
    if(normalizedOutput===normalizedData||normalizedOutput.startsWith(normalizedData+sep))
      throw Error('Chọn thư mục lưu phim bên ngoài thư mục dữ liệu Studio.');
    await mkdir(update.outputDir,{recursive:true});
  }
  Object.assign(state.settings,update);
  await persist();
}

function sampleStory(source:Request['source']){
  if(source==='station')return station;
  return getProvider('vi').id.startsWith('piper:')?tomorrowDirected:tomorrow;
}

async function resolveStoryAndManifest(request:Request,overrideVoice?:boolean):Promise<{story:Story;manifest:ProductionManifest}>{
  let baseManifest:ProductionManifest|undefined=request.manifest;
  if(!baseManifest&&request.projectId){
    const proj=await getProject(request.projectId);
    if(!proj)throw Error('Không tìm thấy dự án sản xuất đã chọn.');
    baseManifest=proj.manifest;
  }

  let story:Story;
  if(baseManifest){
    story=validateStory(baseManifest.story);
    if(overrideVoice)story={...story,voice:request.voice};
  }else if(request.mode==='import'){
    story=importStory(request,overrideVoice);
  }else{
    story=sampleStory(request.source);
  }

  const manifest=baseManifest
    ?buildDefaultManifest(story,{
      ...baseManifest.production,
      profile:request.profile??baseManifest.production.profile,
      visualMode:request.visualMode??baseManifest.production.visualMode,
      fps:request.fps??baseManifest.production.fps,
      qualityPreset:request.preview?'preview':(request.qualityPreset??baseManifest.production.qualityPreset),
      audio:request.audioConfig??baseManifest.production.audio,
      subtitles:request.subtitleConfig??{...baseManifest.production.subtitles,style:request.subtitleStyle??baseManifest.production.subtitles.style},
    })
    :buildDefaultManifest(story,{
      profile:request.profile,
      visualMode:request.visualMode,
      fps:request.fps,
      qualityPreset:request.preview?'preview':request.qualityPreset,
      audio:request.audioConfig,
      subtitles:request.subtitleConfig??{style:request.subtitleStyle,maxCharsPerLine:30,verticalPosition:725,lineSpacing:27,showSafeZonePreview:true,highlightKeywords:true},
    });
  return {story,manifest};
}

export async function enqueue(request:Request,options:{overrideVoice?:boolean;revisionOf?:string}={}){
  if(!rendererStatus().ready)throw Error('Bộ dựng chưa sẵn sàng. Kiểm tra Chrome/Chromium hoặc Edge và FFmpeg.');
  const {story,manifest}=await resolveStoryAndManifest(request,options.overrideVoice);
  if(request.background)await readBackground(request.background);
  for(const [scene,id] of Object.entries(request.audioImports)){
    if(!story.scenes.some(s=>s.id===scene))throw Error('Không tìm thấy mã cảnh '+scene+'.');
    await access(join(importsDir,id+'.wav')).catch(()=>{throw Error('Không tìm thấy audio đã tải của cảnh '+scene+'.');});
  }

  const id=randomUUID();
  const episodeId='episode-'+String(state.next++).padStart(4,'0')+'-'+id.slice(0,6);
  const previewOnly=Boolean(request.preview||manifest.production.qualityPreset==='preview');
  const job:Job={
    id,episodeId,
    dir:join(state.settings.outputDir,episodeId),
    created:now(),
    status:state.paused?'paused':'queued',
    stage:'queued',
    request:{...request,manifest},
    title:story.title,
    genre:story.genre,
    language:story.language,
    fps:manifest.production.fps,
    resolution:previewOnly?'540x960':'1080x1920',
    visualMode:manifest.production.visualMode,
    profile:manifest.production.profile,
    logs:[],
    ...options
  };
  append(job,'Đã nhận kịch bản và thêm vào hàng đợi sản xuất offline.');
  state.jobs.push(job);
  await persist();
  kick();
  return [job.id];
}

class QueuePause extends Error {}
async function stage(job:Job,status:Status,message:string,signal:AbortSignal){
  signal.throwIfAborted();
  if(state.paused||closing)throw new QueuePause();
  job.status=job.stage=status;
  job.progress=undefined;
  append(job,message);
  await persist();
}

async function resolveLayers(layers:ProductionManifest['production']['scenes'][number]['midgroundLayers'],usedIds:Set<string>):Promise<ResolvedLayer[]>{
  const out:ResolvedLayer[]=[];
  for(const layer of layers){
    const dataUrl=await readAssetDataUrl(layer.assetId);
    if(dataUrl){
      usedIds.add(layer.assetId);
      out.push({...layer,dataUrl});
    }
  }
  return out;
}

async function resolveFilmVisuals(film:Film,manifest:ProductionManifest,legacyBgId?:string):Promise<{usedAssetIds:string[];coverAssetPath?:string}>{
  const usedIds=new Set<string>();
  const [characters,environments]=await Promise.all([listCharacterBible(),listEnvironments()]);
  const charMap=new Map(characters.map(c=>[c.id,c]));
  const envMap=new Map(environments.map(e=>[e.id,e]));
  const compMap=new Map(manifest.production.scenes.map(s=>[s.sceneId,s]));

  if(legacyBgId){
    film.background=await readBackground(legacyBgId);
  }

  for(const shot of film.shots){
    const comp=compMap.get(shot.id)??buildDefaultManifest(film.story).production.scenes.find(s=>s.sceneId===shot.id)!;
    const env=envMap.get(shot.location);

    let bgAssetId=comp.backgroundAssetId??env?.backgroundAssetId??null;
    let backgroundDataUrl:string|undefined;
    if(bgAssetId){
      backgroundDataUrl=await readAssetDataUrl(bgAssetId);
      if(backgroundDataUrl)usedIds.add(bgAssetId);
    }

    const midgroundLayers=await resolveLayers(comp.midgroundLayers,usedIds);
    const foregroundLayers=await resolveLayers(comp.foregroundLayers,usedIds);
    const propLayers=await resolveLayers(comp.propAssets,usedIds);

    if(!midgroundLayers.length&&env?.midgroundAssetId){
      const midUrl=await readAssetDataUrl(env.midgroundAssetId);
      if(midUrl){
        usedIds.add(env.midgroundAssetId);
        midgroundLayers.push({assetId:env.midgroundAssetId,x:270,y:480,scale:1,rotation:0,opacity:1,depth:0.4,blendMode:'normal',enter:'none',exit:'none',dataUrl:midUrl});
      }
    }
    if(!foregroundLayers.length&&env?.foregroundAssetId){
      const fgUrl=await readAssetDataUrl(env.foregroundAssetId);
      if(fgUrl){
        usedIds.add(env.foregroundAssetId);
        foregroundLayers.push({assetId:env.foregroundAssetId,x:270,y:480,scale:1,rotation:0,opacity:1,depth:1.1,blendMode:'normal',enter:'none',exit:'none',dataUrl:fgUrl});
      }
    }

    // Character cutouts: explicit per-scene assignment -> Character Bible expression -> Character Bible front
    const characterCutouts:Record<string,string>={};
    for(const actor of shot.actors){
      const bible=charMap.get(actor.id);
      const assetId=comp.characterAssets[actor.id]??bible?.expressionAssets?.[actor.expression]??bible?.frontAssetId??null;
      if(assetId){
        const url=await readAssetDataUrl(assetId);
        if(url){
          usedIds.add(assetId);
          characterCutouts[actor.id]=url;
        }
      }
    }

    const visuals:ResolvedSceneVisuals={
      backgroundDataUrl,
      midgroundLayers,
      foregroundLayers,
      characterCutouts,
      propLayers,
      composition:comp,
    };
    shot.visuals=visuals;
  }

  let coverAssetPath:string|undefined;
  if(manifest.production.cover?.coverAssetId){
    try{
      const info=await getAssetFilePath(manifest.production.cover.coverAssetId);
      coverAssetPath=info.path;
      usedIds.add(info.asset.id);
    }catch{
      // ignore missing cover asset
    }
  }
  return {usedAssetIds:[...usedIds],coverAssetPath};
}

function hashObject(value:unknown){
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,20);
}

async function run(job:Job,signal:AbortSignal){
  const dir=checkpoint(job);
  await mkdir(dir,{recursive:true});
  await mkdir(job.dir,{recursive:true});
  const start=performance.now();
  const manifestFile=join(dir,'manifest.json');
  const audioFile=join(dir,'audio.json');
  const renderedFile=join(dir,'render.json');

  let manifest=await loadJson<ProductionManifest|null>(manifestFile,null);
  if(!manifest){
    await stage(job,'validating','Kiểm tra cấu trúc kịch bản, cảnh, nhân vật và manh mối.',signal);
    const resolved=await resolveStoryAndManifest(job.request,job.overrideVoice);
    manifest=resolved.manifest;
    await saveJson(manifestFile,manifest);
    await saveJson(join(dir,'story.json'),manifest.story);
  }
  const story=manifest.story;
  const activeFps=manifest.production.fps;
  const previewOnly=Boolean(job.request.preview||manifest.production.qualityPreset==='preview');
  job.title=story.title;
  job.language=story.language;
  job.genre=story.genre;
  job.fps=activeFps;
  job.resolution=previewOnly?'540x960':'1080x1920';
  job.visualMode=manifest.production.visualMode;
  job.profile=manifest.production.profile;

  // Stage: Planning + Asset Binding
  await stage(job,'planning','Lập kế hoạch cảnh, phân tích nhịp và kiểm tra tính liên tục.',signal);
  const direction=analyzeStoryDirection(story,manifest.production.profile,manifest);
  await saveJson(join(dir,'scene-plan.json'),{scenes:story.scenes,direction,review:assess(story)});

  await stage(job,'assets','Liên kết tài nguyên nền, nhân vật, đạo cụ và âm thanh nhập.',signal);
  // Build audio import map (legacy audioImports + per-scene voiceAssetId from Asset Library)
  const audioImports:Record<string,string>={};
  const usedAudioAssets:string[]=[];
  for(const [sceneId,wavId] of Object.entries(job.request.audioImports??{})){
    audioImports[sceneId]=join(importsDir,wavId+'.wav');
  }
  for(const comp of manifest.production.scenes){
    if(comp.voiceAssetId){
      try{
        const info=await getAssetFilePath(comp.voiceAssetId);
        audioImports[comp.sceneId]=info.path;
        usedAudioAssets.push(info.asset.id);
      }catch{
        // fallback to TTS
      }
    }
  }
  let musicFilePath:string|undefined;
  if(manifest.production.audio.musicAssetId){
    try{
      const info=await getAssetFilePath(manifest.production.audio.musicAssetId);
      musicFilePath=info.path;
      usedAudioAssets.push(info.asset.id);
    }catch{
      // fallback to procedural music
    }
  }

  // Hash-based audio checkpoint: skip audio synthesis if narration/dialogue/audio config unchanged
  const audioSignature=hashObject({
    voice:story.voice,
    language:story.language,
    fps:activeFps,
    audioImports,
    musicFilePath,
    audioConfig:manifest.production.audio,
    maxChars:manifest.production.subtitles.maxCharsPerLine,
    scenes:story.scenes.map(s=>({
      id:s.id,seconds:s.seconds,narration:s.narration,dialogue:s.dialogue,
      subtitle:s.subtitle,sounds:s.sounds,music:s.music,beat:s.beat
    })),
    suspense:manifest.production.scenes.map(s=>[s.sceneId,s.suspensePauseMs]),
  });

  type CachedAudio=Awaited<ReturnType<typeof prepareAudio>>&{signature?:string};
  let audio=await loadJson<CachedAudio|null>(audioFile,null);
  if(audio&&(audio.signature!==audioSignature||!await access(join(dir,'mix.wav')).then(()=>true,()=>false))){
    audio=null;
  }
  if(!audio){
    await stage(job,'audio','Tổng hợp giọng đọc offline, trộn nhạc nền, hiệu ứng và chuẩn hóa âm lượng.',signal);
    const sceneSuspenseMs=Object.fromEntries(manifest.production.scenes.map(s=>[s.sceneId,s.suspensePauseMs]));
    const prepared=await prepareAudio(story,dir,join(dataDir,'audio-cache'),audioImports,()=>signal.throwIfAborted(),{
      audioConfig:manifest.production.audio,
      musicFilePath,
      maxSubtitleChars:manifest.production.subtitles.maxCharsPerLine,
      fps:activeFps,
      sceneSuspenseMs,
    });
    audio={...prepared,signature:audioSignature};
    await saveJson(audioFile,audio);
  }

  // Attach visual mode, subtitle config, manifest & resolved per-scene visual assets
  const film:Film={
    ...audio.film,
    story,
    fps:activeFps,
    visualMode:manifest.production.visualMode,
    profile:manifest.production.profile,
    subtitleConfig:manifest.production.subtitles,
    manifest,
  };
  const {usedAssetIds:usedVisualAssets,coverAssetPath}=await resolveFilmVisuals(film,manifest,job.request.background);
  const usedAssetIds=[...new Set([...usedVisualAssets,...usedAudioAssets])];
  job.duration=Number((film.frames/activeFps).toFixed(2));

  let rendered=await loadJson<{name:string;seconds:number}|null>(renderedFile,null);
  if(rendered&&!await access(join(job.dir,rendered.name)).then(()=>true,()=>false))rendered=null;
  if(!rendered){
    await stage(job,'animation','Chốt timeline khung hình, góc máy 2.5D và phụ đề vùng an toàn.',signal);
    const audioName=join(job.dir,'mix.wav');
    await copyFile(join(dir,'mix.wav'),audioName);
    await stage(job,'rendering','Dựng và mã hóa video H.264/AAC bằng Remotion & FFmpeg.',signal);
    const renderStart=performance.now();
    let lastSave=0;
    try{
      await renderEpisode(film,job.dir,{previewOnly,qualityPreset:manifest.production.qualityPreset},progress=>{
        job.progress=progress;
        if(Date.now()-lastSave>2200){
          lastSave=Date.now();
          void persist().catch(console.error);
        }
      },signal);
    }finally{await rm(audioName,{force:true});}
    rendered={name:previewOnly?'preview.mp4':'final.mp4',seconds:Number(((performance.now()-renderStart)/1000).toFixed(2))};
    await saveJson(renderedFile,rendered);
  }
  job.renderSeconds=rendered.seconds;

  await stage(job,'quality','Đo luồng hình và tiếng bằng FFprobe/FFmpeg, tạo lưới khung và ảnh bìa.',signal);
  const file=join(job.dir,rendered.name);
  const quality=await verifyMedia(file,film,audio,previewOnly,signal);
  const totalSeconds=Number(((performance.now()-start)/1000).toFixed(2));
  await saveJson(join(job.dir,'quality-report.json'),{...quality,renderSeconds:rendered.seconds,totalSeconds});
  if(!quality.pass){
    throw Error('Video chưa qua kiểm tra kỹ thuật: '+Object.entries(quality.checks).filter(([,pass])=>!pass).map(([name])=>name).join(', '));
  }
  await contactFrames(file,film,job.dir,signal,manifest.production.cover,coverAssetPath);
  await savePackage(film,job.dir,Boolean(Object.keys(audioImports).length),{
    renderSeconds:rendered.seconds,
    totalSeconds,
    qualityPreset:manifest.production.qualityPreset,
    usedAssetIds,
    previewOnly,
  });
  signal.throwIfAborted();
  job.completed=now();job.stage=job.status='completed';job.progress=100;
  append(job,`Hoàn tất kiểm tra kỹ thuật (${rendered.seconds}s dựng). Chờ bạn xem và duyệt phim.`);
}

function kick(){
  if(working||state.paused||closing||maintenance)return;
  working=true;
  void (async()=>{
    try{
      while(!state.paused&&!closing){
        const job=state.jobs.find(j=>j.status==='queued'||j.status==='paused');
        if(!job)break;
        active=job; controller=new AbortController();
        try {await run(job,controller.signal);}
        catch(error){
          if(closing||error instanceof QueuePause){job.status=closing?'queued':'paused';job.progress=undefined;append(job,'Đã giữ các công đoạn có checkpoint.');}
          else if(controller.signal.aborted){job.status='canceled';job.progress=undefined;append(job,'Đã hủy tác vụ.');}
          else {job.status='failed';job.error=error instanceof Error?error.message:String(error);append(job,job.error);}
        }finally{active=undefined; controller=undefined; await persist();}
      }
    }catch(error){console.error(error);}
    finally{working=false;}
  })();
}
export const resumeStartup=kick;

export async function setPause(paused:boolean){
  state.paused=paused;
  for(const job of state.jobs){
    if(paused&&job.status==='queued'&&job!==active)job.status='paused';
    else if(!paused&&job.status==='paused')job.status='queued';
  }
  await persist();
  if(!paused)kick();
}

export async function actionJob(id:string,action:'cancel'|'retry'|'skip'|'approve'){
  const job=findJob(id);
  if(!job)throw Error('Không tìm thấy tập phim.');
  if(action==='approve'&&job.status==='completed'){
    const meta=join(job.dir,'metadata.json');
    const current=await loadJson<Record<string,unknown>>(meta);
    await saveJson(meta,{...current,review:'Đã duyệt',approvedAt:now()});
    job.approved=true;append(job,'Người dùng đã duyệt phim.');
  }else if(action==='cancel'&&job===active){controller?.abort();}
  else if(action==='cancel'&&(job.status==='queued'||job.status==='paused')){job.status='canceled';append(job,'Đã hủy tác vụ.');}
  else if(action==='skip'&&job.status==='failed'){job.status='skipped';append(job,'Đã bỏ qua lỗi của tập này.');}
  else if(action==='retry'&&['failed','skipped','canceled'].includes(job.status)){
    job.status=state.paused?'paused':'queued'; job.error=undefined;job.progress=undefined;
    if(job.stage==='quality'&&job.logs.at(-1)?.text.includes('chưa qua kiểm tra')){
      await rm(join(checkpoint(job),'render.json'),{force:true});
    }
    append(job,'Thử lại từ checkpoint gần nhất.');
  }else throw Error('Tác vụ không phù hợp với trạng thái phim.');
  await persist();
  kick();
}

export async function regenerateCover(id:string,cover:Partial<CoverConfig>){
  const job=findJob(id);
  const dir=job?.status==='completed'?job.dir:(!job&&/^episode-000[12]$/.test(id)?join(defaultOutput,id):undefined);
  if(!dir)throw Error('Không tìm thấy tập phim đã hoàn thành.');
  const board=await loadJson<Film>(join(dir,'storyboard.json'));
  const activeFps=board.fps??defaultFps;
  let sourceImagePath=join(dir,'thumbnail.png');
  if(cover.coverAssetId){
    const info=await getAssetFilePath(cover.coverAssetId);
    sourceImagePath=info.path;
  }else if(cover.sceneId){
    const candidate=join(dir,'frames',cover.sceneId+'.png');
    if(await access(candidate).then(()=>true,()=>false)){
      sourceImagePath=candidate;
    }else{
      const videoFile=await access(join(dir,'final.mp4')).then(()=>join(dir,'final.mp4'),()=>join(dir,'preview.mp4'));
      const shot=board.shots.find(s=>s.id===cover.sceneId)??board.shots[0];
      const at=(shot.start+Math.round(shot.frames*(cover.frameRatio??0.45)))/activeFps;
      const tmpFrame=join(dir,'cover-frame.tmp.png');
      const {command,ffmpeg}=await import('./render.ts');
      await command(ffmpeg,['-hide_banner','-loglevel','error','-y','-ss',String(at),'-i',videoFile,'-frames:v','1',tmpFrame]);
      sourceImagePath=tmpFrame;
    }
  }
  await generateCoverImage({
    sourceImagePath,
    outputPath:join(dir,'cover.png'),
    title:cover.titleOverride??'',
    titlePosition:cover.titlePosition??'middle',
  });
  await rm(join(dir,'cover-frame.tmp.png'),{force:true}).catch(()=>{});
  return {ok:true,coverUrl:`/media/${id}/cover.png?t=${Date.now()}`};
}

export async function revise(
  id:string,
  changes:{
    script?:string;
    voice?:Story['voice'];
    subtitleStyle?:Story['subtitleStyle'];
    visualMode?:ProductionManifest['production']['visualMode'];
    preview?:boolean;
    manifest?:ProductionManifest;
  }
){
  const job=findJob(id);
  const dir=job?.dir??(/^episode-000[12]$/.test(id)?join(defaultOutput,id):undefined);
  if(!dir)throw Error('Không tìm thấy bản gốc.');
  const board=await loadJson<Film>(join(dir,'storyboard.json'));
  const existingManifest=await loadJson<ProductionManifest|null>(join(dir,'production-manifest.json'),null);

  if(changes.manifest){
    return enqueue({
      ...initialRequest,
      mode:'import',
      manifest:changes.manifest,
      preview:changes.preview??false,
      voice:changes.voice??changes.manifest.story.voice,
      subtitleStyle:changes.subtitleStyle??changes.manifest.story.subtitleStyle,
      visualMode:changes.visualMode??changes.manifest.production.visualMode,
      profile:changes.manifest.production.profile,
      fps:changes.manifest.production.fps,
      qualityPreset:changes.preview?'preview':changes.manifest.production.qualityPreset,
      audioImports:job?.request.audioImports??{},
      background:job?.request.background,
    },{revisionOf:id,overrideVoice:Boolean(changes.voice)});
  }

  const nextStory:Story={
    ...board.story,
    voice:changes.voice??board.story.voice,
    subtitleStyle:changes.subtitleStyle??board.story.subtitleStyle,
  };
  const script=changes.script??JSON.stringify(nextStory);
  return enqueue({
    ...initialRequest,
    mode:'import',
    script,
    preview:changes.preview??false,
    voice:nextStory.voice,
    subtitleStyle:nextStory.subtitleStyle,
    visualMode:changes.visualMode??existingManifest?.production.visualMode??'hybrid',
    profile:existingManifest?.production.profile??'tiktok-discovery',
    fps:existingManifest?.production.fps??30,
    audioImports:job?.request.audioImports??{},
    background:job?.request.background,
  },{revisionOf:id,overrideVoice:Boolean(changes.voice)});
}

const initialRequest:Request={
  mode:'import',script:'',genre:'Mystery',style:'cinematic',language:'vi',seconds:45,
  voice:'narrator',subtitleStyle:'cinematic',preview:false,source:'tomorrow',
  profile:'tiktok-discovery',visualMode:'hybrid',fps:30,qualityPreset:'standard',audioImports:{}
};

export const packaged=async()=>{
  const results=[];
  for(const [id,story] of [['episode-0001',tomorrow],['episode-0002',station]] as const){
    const dir=join(defaultOutput,id);
    const preview=id.endsWith('2');
    const quality=await loadJson<{pass:boolean;duration:number}|null>(join(dir,'quality-report.json'),null);
    if(quality?.pass && await stat(join(dir,preview?'preview.mp4':'final.mp4')).then(()=>true,()=>false))
      results.push({id,title:story.title,genre:story.genre,language:story.language,duration:quality.duration,request:{preview},status:'completed',sample:true});
  }
  return results;
};

export async function closeQueue(){
  closing=true;controller?.abort();
  const until=Date.now()+8000;
  while(working&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,125));
  await pending;
}

export async function readCheckpoint(id:string){
  const job=findJob(id);
  if(!job)return;
  return readFile(join(checkpoint(job),'story.json'),'utf8');
}

const backupsDir=join(dataDir,'backups');
export const backupList=async()=>{
  const entries=await readdir(backupsDir,{withFileTypes:true}).catch(()=>[]);
  const result:{id:string;created:string;count:number}[]=[];
  for(const entry of entries){
    if(!entry.isDirectory()||!/^[a-f0-9-]{36}$/.test(entry.name))continue;
    const snapshot=await loadJson<{created:string;jobs:Job[]}|null>(join(backupsDir,entry.name,'snapshot.json'),null).catch(()=>null);
    if(snapshot&&Array.isArray(snapshot.jobs))result.push({id:entry.name,created:snapshot.created,count:snapshot.jobs.length});
  }
  return result.sort((a,b)=>b.created.localeCompare(a.created));
};

async function copyPresent(src:string,dst:string,force=false){
  if(!await access(src).then(()=>true,()=>false))return;
  await mkdir(join(dst,'..'),{recursive:true});
  await cp(src,dst,{recursive:true,force,errorOnExist:false});
}

async function whileIdle<T>(task:()=>Promise<T>){
  if(working||maintenance||closing)throw Error('Chờ công đoạn hiện tại kết thúc rồi thử lại.');
  maintenance=true;
  try{return await task();}finally{maintenance=false;kick();}
}

export const createBackup=()=>whileIdle(async()=>{
  const project=structuredClone(state);
  const id=randomUUID(),dir=join(backupsDir,id);
  await mkdir(dir,{recursive:true});
  await copyPresent(importsDir,join(dir,'audio-imports'));
  await copyPresent(backgroundsDir,join(dir,'backgrounds'));
  await copyPresent(assetsRoot,join(dir,'assets'));
  await copyPresent(join(dataDir,'projects.json'),join(dir,'projects.json'));
  await copyPresent(join(dataDir,'character-bible.json'),join(dir,'character-bible.json'));
  await copyPresent(join(dataDir,'environments.json'),join(dir,'environments.json'));
  await copyPresent(join(dataDir,'analytics.json'),join(dir,'analytics.json'));
  for(const job of project.jobs){
    await copyPresent(job.dir,join(dir,'episodes',job.episodeId));
    await copyPresent(checkpoint(job),join(dir,'checkpoints',job.id));
  }
  await saveJson(join(dir,'snapshot.json'),{created:now(),jobs:project.jobs});
  return {id,dir};
});

export const restoreBackup=(id:string)=>whileIdle(async()=>{
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Mã sao lưu không hợp lệ.');
  const dir=join(backupsDir,id);
  const snapshot=await loadJson<{jobs:Job[]}>(join(dir,'snapshot.json'));
  if(!Array.isArray(snapshot.jobs))throw Error('Tệp sao lưu không hợp lệ.');
  const jobs:Job[]=[];
  for(const value of snapshot.jobs){
    const job=structuredClone(value);
    if(!/^[a-f0-9-]{36}$/.test(job.id)||!/^episode-\d{4,}-[a-f0-9]{6}$/.test(job.episodeId))throw Error('Mã tập trong bản sao lưu không hợp lệ.');
    if(state.jobs.some(j=>j.id===job.id)||jobs.some(j=>j.id===job.id))continue;
    job.request=requestSchema.parse(job.request);
    job.logs=Array.isArray(job.logs)?job.logs.slice(-60):[];
    job.dir=join(state.settings.outputDir,job.episodeId);
    job.status=running.has(job.status)||job.status==='queued'?'paused':job.status;
    append(job,'Đã khôi phục từ bản sao lưu.');
    jobs.push(job);
  }
  if(!jobs.length)return {count:0};
  await copyPresent(join(dir,'audio-imports'),importsDir);
  await copyPresent(join(dir,'backgrounds'),backgroundsDir);
  await copyPresent(join(dir,'assets'),assetsRoot);
  for(const job of jobs){
    const dirExists=await access(job.dir).then(()=>true,()=>false);
    if(dirExists){
      const rev=randomUUID().slice(0,6);
      job.dir=join(state.settings.outputDir,job.episodeId+'-restore-'+rev);
    }
    await copyPresent(join(dir,'episodes',job.episodeId),job.dir);
    await copyPresent(join(dir,'checkpoints',job.id),checkpoint(job));
  }
  state.jobs.push(...jobs);
  state.next=Math.max(state.next,...jobs.map(job=>Number(job.episodeId.split('-')[1])+1));
  if(jobs.some(job=>job.status==='paused'))state.paused=true;
  await persist();
  return {count:jobs.length};
});
