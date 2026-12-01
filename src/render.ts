import {bundle} from '@remotion/bundler';
import {makeCancelSignal,renderMedia,selectComposition} from '@remotion/renderer';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {copyFile,mkdir,readFile,rename,rm,stat,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {availableParallelism} from 'node:os';
import {root,saveJson} from './io.ts';
import {assess,buildDefaultManifest,fps,profileGuidelines} from './schema.ts';
import type {CoverConfig,Film,ProductionManifest} from './schema.ts';
import {subtitles,subtitlesVtt} from './audio.ts';
import {speechNotice} from './voice.ts';
import {analyzeStoryDirection} from './director.ts';
import {assetHasLicenseWarning,listAssets} from './asset-store.ts';
import type {AssetRecord} from './asset-store.ts';

const platform=process.platform==='win32'?'win32-x64-msvc':process.platform+'-'+process.arch+'-gnu';
const compositor=join(root,'node_modules','@remotion','compositor-'+platform);
const suffix=process.platform==='win32'?'.exe':'';
export const ffmpeg=process.env.TWIST_FFMPEG??join(compositor,'ffmpeg'+suffix);
export const ffprobe=process.env.TWIST_FFPROBE??join(compositor,'ffprobe'+suffix);
const browserCandidates=[
  process.env.TWIST_CHROME,
  process.env.PROGRAMFILES&&join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),
  process.env['ProgramFiles(x86)']&&join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),
  process.env.LOCALAPPDATA&&join(process.env.LOCALAPPDATA,'Google','Chrome','Application','chrome.exe'),
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable'
];
const browserExecutable=browserCandidates.find((file):file is string=>Boolean(file&&existsSync(file)));
export const rendererStatus=()=>({
  ready:Boolean(browserExecutable&&existsSync(ffmpeg)&&existsSync(ffprobe)),
  browser:browserExecutable?.includes('msedge')?'Microsoft Edge':browserExecutable?'Chrome / Chromium':null,
  ffmpegReady:existsSync(ffmpeg),
  ffprobeReady:existsSync(ffprobe),
});

export function renderConcurrency():number{
  const forced=Number(process.env.TWIST_CONCURRENCY);
  if(Number.isInteger(forced))return Math.max(1,Math.min(16,forced));
  return Math.max(2,Math.min(8,availableParallelism()));
}

async function mapPool<T,R>(items:readonly T[],size:number,fn:(item:T,index:number)=>Promise<R>):Promise<R[]>{
  const results=new Array<R>(items.length);
  let next=0;
  const workers=Array.from({length:Math.max(1,Math.min(size,items.length))},async()=>{
    while(next<items.length){
      const index=next++;
      results[index]=await fn(items[index],index);
    }
  });
  await Promise.all(workers);
  return results;
}

export function command(executable:string,args:string[],signal?:AbortSignal):Promise<{out:Buffer;err:string}>{
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,args,{windowsHide:true,signal});
    let err='';const out:Buffer[]=[];
    child.stdout.on('data',chunk=>out.push(chunk));
    child.stderr.on('data',chunk=>{err=(err+String(chunk)).slice(-12000);});
    child.once('error',reject);
    child.once('close',code=>code===0?resolve({out:Buffer.concat(out),err}):reject(Error(executable.split(/[\\/]/).at(-1)+' '+code+' · '+err.trim().slice(-1250))));
  });
}

let bundleUrl:Promise<string>|undefined;

export interface RenderOptions {
  previewOnly?: boolean;
  qualityPreset?: 'preview' | 'standard' | 'archival';
}

export async function renderEpisode(
  film:Film,
  dir:string,
  previewOnlyOrOpts:boolean|RenderOptions,
  progress:(value:number)=>void,
  signal:AbortSignal
){
  if(!rendererStatus().ready)throw Error('Bộ dựng cần Chrome hoặc Edge và FFmpeg đi kèm.');
  const opts:RenderOptions=typeof previewOnlyOrOpts==='boolean'
    ?{previewOnly:previewOnlyOrOpts,qualityPreset:previewOnlyOrOpts?'preview':'standard'}
    :previewOnlyOrOpts;
  const previewOnly=Boolean(opts.previewOnly||opts.qualityPreset==='preview');
  const preset=opts.qualityPreset??(previewOnly?'preview':'standard');
  const activeFps=film.fps??fps;
  const crf=preset==='archival'?16:preset==='preview'?23:19;
  const x264Preset=preset==='archival'?'slow':'veryfast';
  const audioBitrate=preset==='archival'?'192k':'128k';

  await mkdir(dir,{recursive:true});
  bundleUrl??=bundle({entryPoint:join(root,'src','remotion.tsx')}).catch(error=>{bundleUrl=undefined;throw error;});
  const serveUrl=await bundleUrl;
  signal.throwIfAborted();
  const inputProps={film};
  const cancel=makeCancelSignal();
  const onAbort=()=>cancel.cancel();
  signal.addEventListener('abort',onAbort,{once:true});
  const out=join(dir,'render-video.mp4'), final=join(dir,previewOnly?'preview.mp4':'final.mp4');
  try{
    const composition=await selectComposition({serveUrl,id:'TwistFilm',inputProps,browserExecutable,logLevel:'error'});
    signal.throwIfAborted();
    await renderMedia({
      serveUrl,composition,inputProps,browserExecutable,
      codec:'h264',pixelFormat:'yuv420p',muted:true,
      outputLocation:out,scale:previewOnly?.5:1,
      concurrency:renderConcurrency(),crf,x264Preset,
      jpegQuality:preset==='archival'?92:85,
      logLevel:'error',cancelSignal:cancel.cancelSignal,
      onProgress:({progress:value})=>progress(Math.max(0,Math.min(99,Math.floor(value*100))))
    });
    await command(ffmpeg,[
      '-hide_banner','-loglevel','error','-y',
      '-i',out,'-i',join(dir,'mix.wav'),
      '-c:v','copy','-c:a','aac',
      '-t',String(film.frames/activeFps),
      '-b:a',audioBitrate,'-ar','48000',
      '-movflags','+faststart',
      join(dir,'mux.part.mp4')
    ],signal);
    await rename(join(dir,'mux.part.mp4'),final);
    if(!previewOnly){
      await command(ffmpeg,[
        '-hide_banner','-loglevel','error','-y',
        '-i',final,'-vf','scale=540:960',
        '-c:v','libx264','-pix_fmt','yuv420p',
        '-threads',String(renderConcurrency()),'-preset','veryfast','-crf','24',
        '-c:a','copy','-movflags','+faststart',
        join(dir,'preview.part.mp4')
      ],signal);
      await rename(join(dir,'preview.part.mp4'),join(dir,'preview.mp4'));
    }
    progress(100);
  } finally {
    signal.removeEventListener('abort',onAbort);
    for(const name of ['render-video.mp4','mux.part.mp4','preview.part.mp4'])await rm(join(dir,name),{force:true}).catch(()=>{});
  }
  return final;
}

const probeStream=(file:string,signal:AbortSignal)=>command(ffprobe,['-v','error','-show_format','-show_streams','-of','json',file],signal);

export async function verifyMedia(
  file:string,
  film:Film,
  audio:{peakDb:number;spokenClips:number;clippedSamples?:number;silenceRatio?:number},
  previewOnly:boolean,
  signal:AbortSignal
){
  const activeFps=film.fps??fps;
  const metadata=JSON.parse((await probeStream(file,signal)).out.toString());
  const video=metadata.streams.find((s:{codec_type:string})=>s.codec_type==='video');
  const sound=metadata.streams.find((s:{codec_type:string})=>s.codec_type==='audio');
  const duration=Number(metadata.format.duration);
  const dim=previewOnly?[540,960]:[1080,1920];
  const actual=await command(ffmpeg,['-v','error','-threads',String(renderConcurrency()),'-i',file,'-vf','scale=16:28','-r','4','-pix_fmt','rgb24','-c:v','rawvideo','-f','image2pipe','-an','-'],signal);
  const slice=16*28*3, frames=Math.floor(actual.out.length/slice);
  let black=0, motion=0, frozen=0;
  for(let i=0;i<frames;i++){
    const offset=i*slice;let lit=0,difference=0;
    for(let j=0;j<slice;j++){
      const value=actual.out[offset+j];
      if(value>25)lit++;
      if(i>0)difference+=Math.abs(value-actual.out[offset-slice+j]);
    }
    if(lit/slice<.03)black++;
    if(i>0){
      if(difference/slice>.45)motion++;
      if(difference/slice<.08)frozen++;
    }
  }
  const pcm=await command(ffmpeg,['-v','error','-i',file,'-vn','-c:a','pcm_s16le','-ac','1','-ar','22050','-f','wav','-'],signal);
  const audioStart=pcm.out.indexOf(Buffer.from('data'),12)+8;
  let encodedPeak=0, encodedActive=0, encodedClipped=0;
  for(let i=audioStart;i<pcm.out.length-1;i+=2){
    const raw=pcm.out.readInt16LE(i);
    const amplitude=Math.abs(raw)/32768;
    encodedPeak=Math.max(encodedPeak,amplitude);
    if(amplitude>.012)encodedActive++;
    if(Math.abs(raw)>=32760)encodedClipped++;
  }
  const encodedPeakDb=20*Math.log10(Math.max(.00001,encodedPeak));
  const allCues=film.shots.flatMap(s=>s.cues);
  const cueCount=allCues.length;
  const expectsSpeech=film.story.scenes.some(s=>s.narration.trim()||s.dialogue.length);
  const targets=film.shots.every(s=>s.cues.every(c=>c.start>=s.start&&c.end<=s.start+s.frames&&c.end>c.start));
  const subtitleLinesOk=allCues.every(c=>{
    const lines=c.text.split('\n');
    return lines.length<=2 && lines.every(l=>l.length<=44);
  });
  const subY=film.subtitleConfig?.verticalPosition??725;
  const subtitleSafeZone=subY>=560&&subY<=810;
  const expectedFpsRate=`${activeFps}/1`;
  const noAudioClipping=(audio.clippedSamples??0)===0&&encodedClipped===0;
  const notExcessivelySilent=!expectsSpeech||(audio.silenceRatio??0)<0.82;
  const notFrozen=frames<=3||frozen<Math.max(2,frames*0.88);
  const audioSampleRateOk=Number(sound?.sample_rate)===48000;

  const checks={
    mp4:(await stat(file)).size>0&&String(metadata.format.format_name).includes('mp4'),
    h264:video?.codec_name==='h264',
    dimensions:video?.width===dim[0]&&video?.height===dim[1]&&dim[0]*16===dim[1]*9,
    fps:video?.avg_frame_rate===expectedFpsRate,
    duration:Math.abs(duration-film.frames/activeFps)<.15,
    aac:sound?.codec_name==='aac',
    audioSampleRate48k:audioSampleRateOk,
    audioMeasured:!expectsSpeech||audio.spokenClips>0,
    peak:audio.peakDb<-.5&&encodedPeakDb<-.15,
    noAudioClipping,
    voiceSignal:!expectsSpeech||encodedActive>2205,
    notExcessivelySilent,
    subtitles:targets&&subtitleLinesOk&&subtitleSafeZone&&(!expectsSpeech||cueCount>0),
    decodedFrames:frames>0&&!actual.err.trim(),
    noUnintendedBlack:black===0,
    motionPresent:motion>Math.max(1,frames*.10),
    notFrozen,
  };

  const structural=analyzeStoryDirection(film.story,film.profile??'tiktok-discovery',film.manifest);
  const measuredPass=Object.values(checks).every(Boolean);

  return {
    pass:measuredPass,
    checks,
    width:video?.width,
    height:video?.height,
    duration,
    fps:video?.avg_frame_rate,
    durationExpected:film.frames/activeFps,
    peakDbPreEncode:audio.peakDb,
    encodedPeakDb,
    clippedSamples:audio.clippedSamples??0,
    silenceRatio:audio.silenceRatio??0,
    spokenClips:audio.spokenClips,
    cueCount,
    samples:frames,
    blackSamples:black,
    movingSamples:motion,
    frozenSamples:frozen,
    artistic:assess(film.story),
    // 4-part honest Quality Report
    report:{
      A_measuredTechnical:{
        pass:measuredPass,
        checks,
        metrics:{
          width:video?.width,
          height:video?.height,
          codecVideo:video?.codec_name,
          codecAudio:sound?.codec_name,
          audioSampleRate:Number(sound?.sample_rate)||null,
          fps:video?.avg_frame_rate,
          durationMeasured:Number(duration.toFixed(3)),
          durationExpected:Number((film.frames/activeFps).toFixed(3)),
          peakDbPreEncode:Number(audio.peakDb.toFixed(2)),
          encodedPeakDb:Number(encodedPeakDb.toFixed(2)),
          clippedSamples:(audio.clippedSamples??0)+encodedClipped,
          silenceRatio:audio.silenceRatio??0,
          sampledFrames:frames,
          blackSamples:black,
          movingSamples:motion,
          frozenSamples:frozen,
        },
      },
      B_storyAndStructural:{
        pass:structural.pass,
        checks:structural.checks,
        findings:structural.findings,
      },
      C_humanReviewRequired:[
        ...structural.humanReviewRequired,
        'Kiểm tra ảnh bìa (cover.png) và lưới khung hình (contact-sheet.png) trước khi xuất bản.',
        'Đánh dấu nhãn công bố nội dung tổng hợp/AI trên TikTok nếu bạn dùng hình ảnh hoặc giọng tổng hợp.',
      ],
      D_limitations:[
        'Studio chỉ kiểm tra các chỉ số kỹ thuật đo được bằng FFprobe/FFmpeg và cấu trúc kịch bản tất định.',
        'Studio không chấm điểm giá trị nghệ thuật, không dự đoán lượt xem hoặc độ viral, và không khẳng định đủ điều kiện chương trình kiếm tiền.',
      ],
    },
  };
}

function escapeHtml(value:string){
  return value.replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]??ch));
}

export async function generateCoverImage(options:{
  sourceImagePath:string;
  outputPath:string;
  title?:string;
  titlePosition?:'top'|'middle'|'bottom';
  signal?:AbortSignal;
}):Promise<void>{
  const {sourceImagePath,outputPath,title,titlePosition='middle',signal}=options;
  const cleanTitle=(title??'').trim().slice(0,90);
  // First produce a crisp 1080x1920 PNG base via FFmpeg
  const basePath=outputPath+'.base.png';
  await command(ffmpeg,[
    '-hide_banner','-loglevel','error','-y',
    '-i',sourceImagePath,
    '-frames:v','1',
    '-vf','scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920',
    basePath
  ],signal);

  if(!cleanTitle||!browserExecutable){
    await rename(basePath,outputPath);
    return;
  }

  // Render crisp Vietnamese typography overlay inside headless Chromium (works identically on Linux & Windows)
  const imgBuf=await readFile(basePath);
  const dataUrl='data:image/png;base64,'+imgBuf.toString('base64');
  const align=titlePosition==='top'?'flex-start':titlePosition==='bottom'?'flex-end':'center';
  const padTop=titlePosition==='top'?'210px':'180px';
  const padBottom=titlePosition==='bottom'?'360px':'180px';
  const html=`<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{width:1080px;height:1920px;overflow:hidden;position:relative;background:#0a0b12;font-family:"Segoe UI","DejaVu Sans","Noto Sans",system-ui,sans-serif;}
    img{position:absolute;inset:0;width:1080px;height:1920px;object-fit:cover;}
    .scrim{position:absolute;inset:0;background:linear-gradient(180deg,rgba(8,10,18,0.55) 0%,rgba(8,10,18,0.18) 38%,rgba(8,10,18,0.22) 62%,rgba(8,10,18,0.78) 100%);}
    .wrap{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:${align};align-items:center;padding:${padTop} 84px ${padBottom} 84px;text-align:center;}
    .title{color:#ffffff;font-size:74px;font-weight:900;line-height:1.18;letter-spacing:-0.02em;text-shadow:0 8px 32px rgba(0,0,0,0.92),0 2px 6px rgba(0,0,0,0.95);background:rgba(10,12,22,0.52);padding:26px 38px;border-radius:18px;border:2px solid rgba(255,255,255,0.18);max-width:920px;}
  </style></head><body><img src="${dataUrl}" /><div class="scrim"></div><div class="wrap"><div class="title">${escapeHtml(cleanTitle)}</div></div></body></html>`;
  const htmlPath=outputPath+'.cover.html';
  await writeFile(htmlPath,html,'utf8');
  try{
    await command(browserExecutable,[
      '--headless','--disable-gpu','--no-sandbox','--hide-scrollbars',
      '--window-size=1080,1920',
      `--screenshot=${resolve(outputPath)}`,
      pathToFileURL(resolve(htmlPath)).href
    ],signal);
  }catch{
    await copyFile(basePath,outputPath);
  }finally{
    await rm(basePath,{force:true}).catch(()=>{});
    await rm(htmlPath,{force:true}).catch(()=>{});
  }
}

export async function contactFrames(
  file:string,
  film:Film,
  dir:string,
  signal:AbortSignal,
  coverConfig?:CoverConfig,
  coverAssetFilePath?:string,
){
  const activeFps=film.fps??fps;
  const path=join(dir,'frames');await mkdir(path,{recursive:true});
  const extract=async(at:number,out:string,scale='540:960')=>command(ffmpeg,[
    '-hide_banner','-loglevel','error','-y',
    '-ss',String(Math.max(0,at)),'-i',file,
    '-frames:v','1','-vf',`scale=${scale}`,'-threads','1',out
  ],signal);

  const jobs=film.shots.map(shot=>{
    const first=shot.cues[0];
    const frame=first?first.start+Math.floor((first.end-first.start)/2):shot.start+Math.floor(shot.frames*.45);
    return {id:shot.id,at:frame/activeFps,out:join(path,shot.id+'.png')};
  });
  await mapPool(jobs,Math.min(4,renderConcurrency()),job=>extract(job.at,job.out));

  // Generate stitched contact-sheet.png (labeled multi-scene grid of up to 12 representative frames)
  const sheetShots=jobs.slice(0,12);
  if(sheetShots.length>0){
    const sheetOut=join(dir,'contact-sheet.png');
    const cols=Math.min(4,Math.max(2,sheetShots.length));
    const rows=Math.ceil(sheetShots.length/cols);
    let renderedSheet=false;

    if(browserExecutable){
      const cardW=270,cardH=480,captionH=46,gap=16,pad=24,headerH=56;
      const totalW=pad*2+cols*cardW+(cols-1)*gap;
      const totalH=pad*2+headerH+rows*(cardH+captionH)+(rows-1)*gap;
      const cardsHtml=(await Promise.all(sheetShots.map(async(job,idx)=>{
        const buf=await readFile(job.out);
        const src='data:image/png;base64,'+buf.toString('base64');
        const shotObj=film.shots[idx];
        const label=`#${String(idx+1).padStart(2,'0')} · ${job.id}`;
        const meta=`${job.at.toFixed(1)}s${shotObj?.shot?` · ${shotObj.shot}`:''}`;
        return `<div class="card"><img src="${src}" /><div class="cap"><div class="lbl">${escapeHtml(label)}</div><div class="meta">${escapeHtml(meta)}</div></div></div>`;
      }))).join('');
      const html=`<!doctype html><html><head><meta charset="utf-8"><style>
        *{box-sizing:border-box;margin:0;padding:0}
        body{width:${totalW}px;height:${totalH}px;overflow:hidden;background:#0a0b12;color:#f3f4f8;font-family:"Segoe UI","DejaVu Sans","Noto Sans",system-ui,sans-serif;padding:${pad}px;}
        .hdr{height:${headerH}px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #232638;margin-bottom:${gap}px;padding-bottom:10px;}
        .hdr h1{font-size:20px;font-weight:800;letter-spacing:-0.01em;}
        .hdr span{font-size:13px;color:#9aa2ba;}
        .grid{display:grid;grid-template-columns:repeat(${cols},${cardW}px);gap:${gap}px;}
        .card{background:#121420;border:1px solid #262a3d;border-radius:10px;overflow:hidden;}
        .card img{display:block;width:${cardW}px;height:${cardH}px;object-fit:cover;}
        .cap{height:${captionH}px;padding:6px 10px;display:flex;flex-direction:column;justify-content:center;gap:2px;background:#121420;}
        .lbl{font-size:12px;font-weight:700;color:#eef0f8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
        .meta{font-size:11px;color:#8e96b0;font-variant-numeric:tabular-nums;}
      </style></head><body><div class="hdr"><h1>${escapeHtml(film.story?.title||'Contact Sheet')}</h1><span>${sheetShots.length} scenes · ${(film.frames/activeFps).toFixed(1)}s · ${activeFps} FPS</span></div><div class="grid">${cardsHtml}</div></body></html>`;
      const htmlPath=sheetOut+'.sheet.html';
      await writeFile(htmlPath,html,'utf8');
      try{
        await command(browserExecutable,[
          '--headless','--disable-gpu','--no-sandbox','--hide-scrollbars',
          `--window-size=${totalW},${totalH}`,
          `--screenshot=${resolve(sheetOut)}`,
          pathToFileURL(resolve(htmlPath)).href
        ],signal);
        renderedSheet=true;
      }catch{
        renderedSheet=false;
      }finally{
        await rm(htmlPath,{force:true}).catch(()=>{});
      }
    }

    if(!renderedSheet){
      try{
        const rowShots=sheetShots.slice(0,4);
        const inputs=rowShots.flatMap(j=>['-i',j.out]);
        const scaleFilters=rowShots.map((_,i)=>`[${i}:v]scale=270:480[v${i}]`).join(';');
        const hstackInputs=rowShots.map((_,i)=>`[v${i}]`).join('');
        const filter=rowShots.length===1
          ?'[0:v]scale=270:480[out]'
          :`${scaleFilters};${hstackInputs}hstack=inputs=${rowShots.length}[out]`;
        await command(ffmpeg,[
          '-hide_banner','-loglevel','error','-y',
          ...inputs,
          '-filter_complex',filter,
          '-map','[out]','-frames:v','1',
          sheetOut
        ],signal);
      }catch{
        await copyFile(sheetShots[0].out,sheetOut);
      }
    }
  }

  // Generate thumbnail.png and cover.png
  const chosenShot=coverConfig?.sceneId
    ?(film.shots.find(s=>s.id===coverConfig.sceneId)??film.shots[0])
    :film.shots[0];
  const ratio=coverConfig?.frameRatio??0.47;
  const coverAt=(chosenShot.start+Math.round(chosenShot.frames*ratio))/activeFps;
  const rawThumb=join(dir,'thumbnail.png');
  await extract(coverAt,rawThumb,'540:960');

  const coverSource=coverAssetFilePath&&existsSync(coverAssetFilePath)?coverAssetFilePath:rawThumb;
  const coverTitle=coverConfig?.titleOverride?.trim()??'';
  await generateCoverImage({
    sourceImagePath:coverSource,
    outputPath:join(dir,'cover.png'),
    title:coverTitle,
    titlePosition:coverConfig?.titlePosition??'middle',
    signal,
  });
}

export function storyToMarkdown(film:Film):string{
  const s=film.story;
  const lines:string[]=[
    `# TITLE: ${s.title}`,
    `LANGUAGE: ${s.language==='vi'?'Vietnamese':'English'}`,
    `GENRE: ${s.genre}`,
    `STYLE: ${s.style}`,
    `SUBTITLE_STYLE: ${s.subtitleStyle}`,
    `VOICE: ${s.voice}`,
    `PREMISE: ${s.premise}`,
  ];
  if(s.goal)lines.push(`GOAL: ${s.goal}`);
  if(s.mystery)lines.push(`MYSTERY: ${s.mystery}`);
  lines.push('');

  s.scenes.forEach((scene,i)=>{
    lines.push(`## SCENE ${String(i+1).padStart(2,'0')} — ${scene.location.toUpperCase()} — ${scene.light.toUpperCase()}`);
    lines.push(`DURATION: ${scene.seconds} seconds`);
    lines.push(`BEAT: ${scene.beat}`);
    if(scene.visual)lines.push(`VISUAL: ${scene.visual}`);
    if(scene.narration)lines.push(`NARRATION: ${scene.narration}`);
    for(const d of scene.dialogue)lines.push(`DIALOGUE: ${d.speaker}: ${d.text}`);
    if(scene.actors.length){
      lines.push(`CHARACTER: ${scene.actors.map(a=>a.id).join(', ')}`);
      lines.push(`ACTION: ${scene.actors[0].action}`);
      lines.push(`EXPRESSION: ${scene.actors[0].expression}`);
    }
    lines.push(`CAMERA: ${scene.shot}`);
    lines.push(`CAMERA_MOVE: ${scene.move}`);
    lines.push(`LIGHTING: ${scene.light}`);
    if(scene.weather!=='clear')lines.push(`WEATHER: ${scene.weather}`);
    if(scene.props.length)lines.push(`PROP: ${scene.props.map(p=>p.id).join(', ')}`);
    if(scene.sounds.length)lines.push(`SOUND: ${scene.sounds.join(', ')}`);
    lines.push(`MUSIC: ${scene.music}`);
    if(scene.transition!=='cut')lines.push(`TRANSITION: ${scene.transition}`);
    lines.push('');
  });

  s.twists.forEach((twist,i)=>{
    lines.push(`TWIST ${String(i+1).padStart(2,'0')}: ${twist.truth}`);
    lines.push(`SCENE: ${twist.scene}`);
    lines.push(`BELIEF: ${twist.belief}`);
    lines.push(`CAUSE: ${twist.cause}`);
    lines.push(`CLUES: ${twist.clueScenes.join(', ')}`);
    lines.push('');
  });
  return lines.join('\n');
}

function buildTikTokMetadata(film:Film,manifest:ProductionManifest){
  const s=film.story;
  const activeFps=film.fps??fps;
  const titleOptions=[s.title,...s.alternateTitles];
  for(const fallback of [
    s.language==='vi'?s.title+' · Hoạt hình ngắn 9:16':s.title+' · 9:16 Animated Short',
    s.language==='vi'?s.title+' · Cú lật phút cuối':s.title+' · The Final Twist',
  ]){
    if(titleOptions.length<3&&!titleOptions.includes(fallback))titleOptions.push(fallback);
  }
  const genreTag='#'+s.genre.replace(/[^a-zA-Z0-9]+/g,'');
  const baseTags=s.language==='vi'
    ?['#PhimHoatHinh','#TruyenNgan','#HoatHinhBiAn','#KeChuyen',genreTag]
    :['#AnimatedShort','#ShortStory','#PlotTwist','#Storytime',genreTag];
  const keywords=manifest.production.keywords.length
    ?manifest.production.keywords
    :[s.title,s.genre,s.language==='vi'?'hoạt hình bí ẩn':'animated mystery',s.language==='vi'?'truyện ngắn cú twist':'plot twist short'];

  const seriesPrefix=manifest.production.series?.seriesName
    ?`[${manifest.production.series.seriesName} · Tập ${manifest.production.series.episodeNumber}] `
    :'';
  const caption=`${seriesPrefix}${s.title}\n\n${s.premise}\n\n${baseTags.join(' ')}`;

  const disclosure=manifest.production.disclosure;
  const needsDisclosure=disclosure.usesExternalAiAssets||disclosure.usesSyntheticVoice||Boolean(film.voiceProvider);
  const syntheticDisclosure=needsDisclosure
    ?(s.language==='vi'
      ?'NHẮC CÔNG BỐ AI: Tập phim này có sử dụng giọng tổng hợp hoặc tài nguyên tạo từ công cụ AI ngoài. Hãy bật nhãn nội dung AI/tổng hợp khi đăng lên TikTok.'
      :'AI DISCLOSURE REMINDER: This episode uses synthesized voice or external AI-created assets. Enable TikTok AI-generated content disclosure when posting.')
    :(s.language==='vi'
      ?'Kiểm tra và bật nhãn công bố trên TikTok nếu tập phim có thành phần chỉnh sửa hoặc nội dung tổng hợp theo chính sách nền tảng.'
      :'Review and apply TikTok synthetic/edited media disclosure if applicable.');

  return {
    title:s.title,
    titleOptions:titleOptions.slice(0,3),
    caption,
    description:s.premise,
    summary:s.premise,
    genre:s.genre,
    language:s.language,
    profile:manifest.production.profile,
    profileNote:profileGuidelines[manifest.production.profile].noteVi,
    series:manifest.production.series??null,
    seconds:Number((film.frames/activeFps).toFixed(2)),
    hashtags:baseTags,
    searchKeywords:keywords,
    syntheticDisclosure,
    disclosureChecklist:disclosure,
    review:'Chờ người dùng duyệt',
    licenses:'licenses.json',
    assetLicenses:'asset-licenses.json',
  };
}

export async function savePackage(
  film:Film,
  dir:string,
  imported:boolean,
  renderMeta?:{
    renderSeconds?:number;
    totalSeconds?:number;
    qualityPreset?:string;
    usedAssetIds?:string[];
    previewOnly?:boolean;
  }
){
  const s=film.story;
  const activeFps=film.fps??fps;
  const manifest=film.manifest??buildDefaultManifest(s,{
    profile:film.profile??'tiktok-discovery',
    visualMode:film.visualMode??'hybrid',
    fps:activeFps,
  });

  const meta=buildTikTokMetadata(film,manifest);

  await writeFile(join(dir,'subtitles.srt'),subtitles(film),'utf8');
  await writeFile(join(dir,'subtitles.vtt'),subtitlesVtt(film),'utf8');
  await writeFile(
    join(dir,'script.txt'),
    [s.title,s.premise,...s.scenes.map((item,i)=>[String(i+1)+' · '+item.id,item.visual,item.narration,...item.dialogue.map(line=>line.speaker+' — '+line.text)].filter(Boolean).join('\n'))].join('\n\n'),
    'utf8'
  );
  await writeFile(join(dir,'script.md'),storyToMarkdown(film),'utf8');
  await writeFile(join(dir,'tiktok-caption.txt'),meta.caption,'utf8');
  await writeFile(join(dir,'hashtags.txt'),meta.hashtags.join(' '),'utf8');

  await saveJson(join(dir,'story.json'),s);
  await saveJson(join(dir,'storyboard.json'),film);
  await saveJson(join(dir,'production-manifest.json'),manifest);
  await saveJson(join(dir,'metadata.json'),meta);

  // Asset licenses report
  const allAssets=await listAssets().catch(()=>[] as AssetRecord[]);
  const usedIds=new Set(renderMeta?.usedAssetIds??[]);
  const usedAssets=allAssets.filter(a=>usedIds.has(a.id));
  const assetLicenseEntries=usedAssets.map(a=>({
    id:a.id,
    name:a.name,
    category:a.category,
    source:a.source||'Chưa ghi nguồn',
    creator:a.creator||'Chưa ghi tác giả',
    license:a.license||'Chưa ghi giấy phép',
    commercialConfirmed:a.commercialConfirmed,
    attribution:a.attribution,
    aiGenerated:a.aiGenerated,
    warning:assetHasLicenseWarning(a)?'Thiếu thông tin giấy phép hoặc chưa xác nhận quyền sử dụng thương mại':null,
  }));

  await saveJson(join(dir,'asset-licenses.json'),{
    generatedAt:new Date().toISOString(),
    totalImportedAssetsUsed:assetLicenseEntries.length,
    warningsCount:assetLicenseEntries.filter(a=>a.warning).length,
    assets:assetLicenseEntries,
  });

  await saveJson(join(dir,'licenses.json'),{
    visual:{source:'TWIST FACTORY',type:'SVG, bộ rig 2D và nền cảnh nguyên bản + tài nguyên người dùng nhập'},
    background:film.background?{source:'Ảnh nhập từ thiết bị',license:'Người nhập xác nhận có quyền sử dụng'}:undefined,
    importedAssets:assetLicenseEntries,
    musicAndEffects:{source:'TWIST FACTORY',type:'Tổng hợp bằng công thức trong src/audio.ts (và nhạc nền người dùng nhập nếu có)'},
    voices:[
      ...(film.voiceProvider||!imported&&s.scenes.some(scene=>scene.narration||scene.dialogue.length)?[speechNotice(film.voiceProvider)]:[]),
      ...(imported?[{name:'Audio nhập',license:'Người nhập xác nhận có quyền sử dụng'}]:[])
    ]
  });

  await saveJson(join(dir,'render-info.json'),{
    generatedAt:new Date().toISOString(),
    offlineMode:true,
    runtimeAiApiUsed:false,
    resolution:renderMeta?.previewOnly?'540x960':'1080x1920',
    fps:activeFps,
    durationSeconds:Number((film.frames/activeFps).toFixed(2)),
    visualMode:manifest.production.visualMode,
    profile:manifest.production.profile,
    qualityPreset:renderMeta?.qualityPreset??(renderMeta?.previewOnly?'preview':'standard'),
    voiceProvider:film.voiceProvider??'imported-or-silent',
    renderSeconds:renderMeta?.renderSeconds??null,
    totalSeconds:renderMeta?.totalSeconds??null,
    renderer:rendererStatus(),
  });
}
