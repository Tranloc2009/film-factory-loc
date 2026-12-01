import {createServer} from 'node:http';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {createReadStream} from 'node:fs';
import {access,mkdir,readdir,stat,writeFile} from 'node:fs/promises';
import {extname,join,resolve,sep} from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {root,dataDir,defaultOutput} from './io.ts';
import {
  actionJob,backupList,createBackup,restoreBackup,changeSettings,closeQueue,
  enqueue,findJob,health,importsDir,packaged,queueView,regenerateCover,
  resumeStartup,revise,setPause
} from './queue.ts';
import {inspectScriptImport,promptTemplate,requestSchema} from './story.ts';
import {decodeWav} from './voice.ts';
import {maxBackgroundBytes,storeBackground} from './background.ts';
import {contentSecurityPolicy,isAllowedHost,isAllowedOrigin,parseServerOptions} from './server-config.ts';
import {
  assetCategories,deleteAsset,deleteCharacterBibleEntry,deleteEnvironmentEntry,
  getAssetFilePath,importAsset,importZipProductionPackage,listAssets,
  listCharacterBible,listEnvironments,maxAssetBytes,saveCharacterBibleEntry,
  saveEnvironmentEntry,updateAssetMeta
} from './asset-store.ts';
import {deleteProject,listProjects,saveProject} from './projects.ts';
import {analyzeStoryDirection,balanceShotSequence} from './director.ts';
import {buildExternalWriterToolkit} from './toolkit.ts';
import type {ToolkitProfile} from './toolkit.ts';
import {addAnalyticsSnapshot,buildAnalyticsDashboard,deleteAnalyticsSnapshot,listAnalytics} from './analytics.ts';
import {coverConfigSchema,productionManifestSchema,productionProfiles,storySchema,subtitleStyles,visualModes} from './schema.ts';

const serverOpts=parseServerOptions();
const {port,host,site}=serverOpts;
const dist=join(root,'dist');
const hasDist=await access(join(dist,'index.html')).then(()=>true,()=>false);
const useViteMiddleware=serverOpts.devMode||!hasDist;
const vite=useViteMiddleware?await (await import('vite')).createServer({root,server:{middlewareMode:true,hmr:false,allowedHosts:true},appType:'spa'}):undefined;

const exportFiles=new Set([
  'final.mp4','preview.mp4','cover.png','thumbnail.png','contact-sheet.png',
  'subtitles.srt','subtitles.vtt','script.txt','script.md',
  'story.json','storyboard.json','production-manifest.json',
  'metadata.json','tiktok-caption.txt','hashtags.txt',
  'licenses.json','asset-licenses.json','render-info.json','quality-report.json'
]);

const mediaTypes:Record<string,string>={
  '.mp4':'video/mp4','.webm':'video/webm',
  '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml',
  '.wav':'audio/wav','.mp3':'audio/mpeg','.m4a':'audio/mp4','.ogg':'audio/ogg',
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.json':'application/json; charset=utf-8','.txt':'text/plain; charset=utf-8','.md':'text/markdown; charset=utf-8',
  '.srt':'application/x-subrip; charset=utf-8','.vtt':'text/vtt; charset=utf-8',
  '.ttf':'font/ttf','.otf':'font/otf','.woff2':'font/woff2'
};

function json(res:ServerResponse,value:unknown,status=200){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(value));
}

async function body(req:IncomingMessage,max=512000){
  const chunks:Buffer[]=[];let length=0;
  for await(const chunk of req){
    length+=chunk.length;
    if(length>max)throw Error('Dữ liệu gửi lên vượt quá giới hạn cho phép.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function requestJSON(req:IncomingMessage,max=512000){
  return JSON.parse((await body(req,max)).toString('utf8')) as unknown;
}

async function sendFile(req:IncomingMessage,res:ServerResponse,path:string,download=false,overrideMime?:string){
  const info=await stat(path).catch(()=>undefined);
  if(!info?.isFile())return json(res,{error:'Không tìm thấy tệp.'},404);
  const mime=overrideMime??mediaTypes[extname(path).toLowerCase()]??'application/octet-stream';
  const safeName=(path.split(sep).at(-1)??'file').replace(/"/g,'');
  const disposition=download?{'Content-Disposition':`attachment; filename="${safeName}"`}:{};
  const range=typeof req.headers.range==='string'&&(mime==='video/mp4'||mime==='audio/wav'||mime==='audio/mpeg')
    ?req.headers.range.match(/^bytes=(\d*)-(\d*)$/):null;
  if(range){
    const start=range[1]?Number(range[1]):Math.max(0,info.size-Number(range[2]));
    const end=range[1]&&range[2]?Math.min(Number(range[2]),info.size-1):info.size-1;
    if(start>=info.size||end<start){res.writeHead(416,{'Content-Range':'bytes */'+info.size});res.end();return;}
    res.writeHead(206,{'Content-Type':mime,'Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+end+'/'+info.size,'Content-Length':end-start+1,...disposition});
    if(req.method==='HEAD'){res.end();return;}
    const stream=createReadStream(path,{start,end});
    stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);return;
  }
  res.writeHead(200,{'Content-Type':mime,'Content-Length':info.size,'Cache-Control':'no-cache',...disposition});
  if(req.method==='HEAD'){res.end();return;}
  const stream=createReadStream(path);
  stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
}

async function diskUsage(){
  const state=queueView();
  const dirs=new Set([...state.jobs.filter(j=>j.status==='completed').map(j=>j.dir),
    ...['episode-0001','episode-0002'].map(id=>join(defaultOutput,id))]);
  let bytes=0;
  for(const dir of dirs){
    const entries=await readdir(dir,{withFileTypes:true}).catch(()=>[]);
    for(const entry of entries)if(entry.isFile()&&exportFiles.has(entry.name))bytes+=(await stat(join(dir,entry.name)).catch(()=>undefined))?.size??0;
  }
  return bytes;
}

const jobAction=z.object({action:z.enum(['cancel','retry','skip','approve'])});
const settingsInput=z.object({
  language:z.enum(['vi','en']).optional(),
  outputDir:z.string().min(3).max(240).optional(),
  onboarded:z.boolean().optional()
});
const revisionInput=z.object({
  script:z.string().max(120000).optional(),
  voice:z.enum(['narrator','bright','low']).optional(),
  subtitleStyle:z.enum(subtitleStyles).optional(),
  visualMode:z.enum(visualModes).optional(),
  preview:z.boolean().optional(),
  manifest:productionManifestSchema.optional(),
});
const inspectInput=z.object({
  script:z.string().min(1).max(120000),
  language:z.enum(['vi','en']).default('vi'),
  genre:z.string().optional(),
  style:z.string().optional(),
  subtitleStyle:z.string().optional(),
  voice:z.string().optional(),
  seconds:z.number().min(15).max(150).default(45),
  profile:z.enum(productionProfiles).default('tiktok-discovery'),
  visualMode:z.enum(visualModes).default('hybrid'),
});
const assetPatchSchema=z.object({
  name:z.string().min(1).max(120).optional(),
  category:z.enum(assetCategories).optional(),
  tags:z.array(z.string().max(40)).max(20).optional(),
  characterId:z.string().max(40).nullable().optional(),
  source:z.string().max(160).optional(),
  creator:z.string().max(120).optional(),
  license:z.string().max(160).optional(),
  commercialConfirmed:z.boolean().optional(),
  attribution:z.string().max(200).optional(),
  aiGenerated:z.boolean().optional(),
});
const projectInputSchema=z.object({
  id:z.string().uuid().optional(),
  name:z.string().max(120).optional(),
  sourceFormat:z.enum(['json','markdown','srt','vtt','txt','zip','sample']).optional(),
  manifest:productionManifestSchema,
});
const directorAnalyzeSchema=z.object({
  story:storySchema,
  profile:z.enum(productionProfiles).default('tiktok-discovery'),
  manifest:productionManifestSchema.optional(),
});

const server=createServer(async (req,res)=>{
  try{
    if(!isAllowedHost(req.headers.host,serverOpts))return json(res,{error:'Studio chỉ mở trên máy này.'},403);
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',contentSecurityPolicy(serverOpts,Boolean(vite)));
    const method=req.method??'GET';
    const url=new URL(req.url??'/',site);

    if(method==='POST'||method==='PATCH'||method==='DELETE'){
      const forwardedHost=typeof req.headers['x-forwarded-host']==='string'?req.headers['x-forwarded-host']:undefined;
      if(!isAllowedOrigin(req.headers.origin,req.headers.host,serverOpts,forwardedHost))return json(res,{error:'Nguồn yêu cầu không hợp lệ.'},403);
      const fetchSite=req.headers['sec-fetch-site'];
      const allowedFetchSite=serverOpts.loopbackOnly?fetchSite==='same-origin':(fetchSite==='same-origin'||fetchSite==='same-site');
      if(fetchSite&&!allowedFetchSite)return json(res,{error:'Hành động phải đến từ Studio.'},403);
    }

    // Core identity, health & lifecycle
    if(method==='GET'&&url.pathname==='/api/health')return json(res,{ok:true,offlineOnly:true,devMode:serverOpts.devMode});
    if(method==='GET'&&url.pathname==='/api/identity')return json(res,{name:'Twist Factory',project:root,offlineOnly:true});
    if(method==='POST'&&url.pathname==='/api/shutdown'){
      const token=process.env.TWIST_LAUNCHER_TOKEN;
      if(!token||req.headers['x-studio-launcher']!==token)return json(res,{error:'Cần khởi chạy bằng launcher.'},403);
      json(res,{ok:true});
      void shutdown();
      return;
    }

    // Main studio state
    if(method==='GET'&&url.pathname==='/api/state'){
      const [service,examples,bytes,projects,assets]=await Promise.all([
        health(),packaged(),diskUsage(),listProjects(),listAssets()
      ]);
      return json(res,{...queueView(),health:service,examples,bytes,projectsCount:projects.length,assetsCount:assets.length});
    }

    // Backups & restore
    if(method==='GET'&&url.pathname==='/api/backups')return json(res,await backupList());
    if(method==='POST'&&url.pathname==='/api/backups')return json(res,await createBackup(),201);
    if(method==='POST'&&url.pathname==='/api/restore'){
      const restore=z.object({id:z.uuid()}).parse(await requestJSON(req));
      return json(res,await restoreBackup(restore.id));
    }

    // External Writer Toolkit & legacy prompt
    if(method==='GET'&&url.pathname==='/api/prompt')return json(res,{template:promptTemplate});
    if(method==='GET'&&url.pathname==='/api/toolkit'){
      const profile=(url.searchParams.get('profile')||'tiktok-discovery') as ToolkitProfile;
      const validProfiles:ToolkitProfile[]=['tiktok-discovery','tiktok-story','creator-rewards','serialized-mystery','psychological-thriller'];
      const chosen=validProfiles.includes(profile)?profile:'tiktok-discovery';
      const lang=url.searchParams.get('language')==='en'?'en':'vi';
      const topic=(url.searchParams.get('topic')||'').slice(0,140);
      return json(res,buildExternalWriterToolkit(chosen,lang,topic));
    }

    // Multi-format Script Import Inspector & Safe ZIP Package Importer
    if(method==='POST'&&url.pathname==='/api/import/inspect'){
      const raw=inspectInput.parse(await requestJSON(req,300000));
      return json(res,inspectScriptImport(raw.script,{
        language:raw.language,
        seconds:raw.seconds,
        profile:raw.profile,
        visualMode:raw.visualMode,
      }));
    }

    if(method==='POST'&&url.pathname==='/api/import/zip'){
      const buf=await body(req,40*1024*1024);
      const extracted=await importZipProductionPackage(buf);
      const inspection=extracted.scriptText
        ?inspectScriptImport(extracted.scriptText)
        :null;
      return json(res,{...extracted,inspection},201);
    }

    // Projects (saved storyboards / production manifests)
    if(method==='GET'&&url.pathname==='/api/projects')return json(res,await listProjects());
    if(method==='POST'&&url.pathname==='/api/projects'){
      const input=projectInputSchema.parse(await requestJSON(req,600000));
      return json(res,await saveProject(input),201);
    }
    const projectDelete=url.pathname.match(/^\/api\/projects\/([a-f0-9-]{36})$/);
    if(method==='DELETE'&&projectDelete){
      await deleteProject(projectDelete[1]);
      return json(res,{ok:true});
    }

    // Asset Library
    if(method==='GET'&&url.pathname==='/api/assets')return json(res,await listAssets());
    if(method==='POST'&&url.pathname==='/api/assets'){
      const ct=String(req.headers['content-type']??'');
      if(ct.includes('application/json')){
        const payload=z.object({
          fileName:z.string().min(1).max(160),
          mime:z.string().optional(),
          dataBase64:z.string().min(4),
          name:z.string().max(120).optional(),
          category:z.enum(assetCategories).default('background'),
          tags:z.array(z.string().max(40)).optional(),
          characterId:z.string().max(40).nullable().optional(),
          source:z.string().max(160).optional(),
          creator:z.string().max(120).optional(),
          license:z.string().max(160).optional(),
          commercialConfirmed:z.boolean().optional(),
          attribution:z.string().max(200).optional(),
          aiGenerated:z.boolean().optional(),
        }).parse(await requestJSON(req,34*1024*1024));
        const buf=Buffer.from(payload.dataBase64,'base64');
        const result=await importAsset(buf,payload.fileName,payload,payload.mime);
        return json(res,result,201);
      }
      const buf=await body(req,maxAssetBytes);
      const rawName=decodeURIComponent(String(req.headers['x-asset-name']??'asset.bin'));
      const rawCat=String(req.headers['x-asset-category']??'background');
      const category=assetCategories.includes(rawCat as typeof assetCategories[number])
        ?(rawCat as typeof assetCategories[number]):'background';
      let extraMeta:Record<string,unknown>={};
      if(typeof req.headers['x-asset-meta']==='string'){
        try{extraMeta=JSON.parse(decodeURIComponent(req.headers['x-asset-meta'])) as Record<string,unknown>;}catch{extraMeta={};}
      }
      const parsedMeta=assetPatchSchema.parse(extraMeta);
      const result=await importAsset(buf,rawName,{...parsedMeta,category},ct);
      return json(res,result,201);
    }

    const assetFileRoute=url.pathname.match(/^\/api\/assets\/([a-f0-9-]{36})\/file$/);
    if((method==='GET'||method==='HEAD')&&assetFileRoute){
      const {path,asset}=await getAssetFilePath(assetFileRoute[1]);
      return await sendFile(req,res,path,url.searchParams.has('download'),asset.mime);
    }
    const assetRoute=url.pathname.match(/^\/api\/assets\/([a-f0-9-]{36})$/);
    if(method==='PATCH'&&assetRoute){
      const patch=assetPatchSchema.parse(await requestJSON(req));
      return json(res,await updateAssetMeta(assetRoute[1],patch));
    }
    if(method==='DELETE'&&assetRoute){
      await deleteAsset(assetRoute[1]);
      return json(res,{ok:true});
    }

    // Character Bible & Environment Library
    if(method==='GET'&&url.pathname==='/api/characters')return json(res,await listCharacterBible());
    if(method==='POST'&&url.pathname==='/api/characters')return json(res,await saveCharacterBibleEntry(await requestJSON(req)),201);
    const charDelete=url.pathname.match(/^\/api\/characters\/([a-z0-9-]{2,32})$/);
    if(method==='DELETE'&&charDelete){await deleteCharacterBibleEntry(charDelete[1]);return json(res,{ok:true});}

    if(method==='GET'&&url.pathname==='/api/environments')return json(res,await listEnvironments());
    if(method==='POST'&&url.pathname==='/api/environments')return json(res,await saveEnvironmentEntry(await requestJSON(req)),201);
    const envDelete=url.pathname.match(/^\/api\/environments\/([a-z0-9-]{2,32})$/);
    if(method==='DELETE'&&envDelete){await deleteEnvironmentEntry(envDelete[1]);return json(res,{ok:true});}

    // Camera Director & Story QC
    if(method==='POST'&&url.pathname==='/api/director/analyze'){
      const input=directorAnalyzeSchema.parse(await requestJSON(req,400000));
      return json(res,analyzeStoryDirection(input.story,input.profile,input.manifest));
    }
    if(method==='POST'&&url.pathname==='/api/director/balance'){
      const input=z.object({story:storySchema}).parse(await requestJSON(req,400000));
      return json(res,{story:balanceShotSequence(input.story)});
    }

    // Manual TikTok Analytics
    if(method==='GET'&&url.pathname==='/api/analytics'){
      return json(res,buildAnalyticsDashboard(await listAnalytics()));
    }
    if(method==='POST'&&url.pathname==='/api/analytics'){
      const created=await addAnalyticsSnapshot(await requestJSON(req));
      return json(res,created,201);
    }
    const analyticsDelete=url.pathname.match(/^\/api\/analytics\/([a-f0-9-]{36})$/);
    if(method==='DELETE'&&analyticsDelete){
      await deleteAnalyticsSnapshot(analyticsDelete[1]);
      return json(res,{ok:true});
    }

    // Production Queue & Settings
    if(method==='POST'&&url.pathname==='/api/jobs')return json(res,{ids:await enqueue(requestSchema.parse(await requestJSON(req,600000)))},201);
    if(method==='POST'&&url.pathname==='/api/settings'){await changeSettings(settingsInput.parse(await requestJSON(req)));return json(res,{ok:true});}
    if(method==='POST'&&url.pathname==='/api/pause'){
      const update=z.object({paused:z.boolean()}).parse(await requestJSON(req));await setPause(update.paused);return json(res,{ok:true});
    }

    // Legacy background & WAV endpoints (preserved for compatibility)
    if(method==='POST'&&url.pathname==='/api/background'){
      const mime=req.headers['content-type']??'';
      return json(res,{id:await storeBackground(await body(req,maxBackgroundBytes),mime)},201);
    }
    if(method==='POST'&&url.pathname==='/api/audio'){
      const buffer=await body(req,8*1024*1024);
      decodeWav(buffer);
      const id=randomUUID();await mkdir(importsDir,{recursive:true});
      await writeFile(join(importsDir,id+'.wav'),buffer);
      return json(res,{id},201);
    }

    const jobRoute=url.pathname.match(/^\/api\/jobs\/([a-z0-9-]{10,40})\/(action|revision|folder|cover)$/);
    if(method==='POST'&&jobRoute){
      const [,id,route]=jobRoute;
      if(route==='action'){const input=jobAction.parse(await requestJSON(req));await actionJob(id,input.action);return json(res,{ok:true});}
      if(route==='revision')return json(res,{ids:await revise(id,revisionInput.parse(await requestJSON(req,600000)))},201);
      if(route==='cover'){
        const input=coverConfigSchema.partial().parse(await requestJSON(req));
        return json(res,await regenerateCover(id,input));
      }
      const dir=findJob(id)?.dir??(/^episode-000[12]$/.test(id)?join(defaultOutput,id):undefined);
      if(!dir)throw Error('Không tìm thấy thư mục phim.');
      await access(dir);
      if(process.platform!=='win32')return json(res,{error:'Mở thư mục chỉ hỗ trợ khi chạy trực tiếp trên máy Windows.'},400);
      const explorer=spawn(join(process.env.SystemRoot??'C:\\Windows','explorer.exe'),[dir],{detached:true,windowsHide:true,stdio:'ignore'});
      explorer.on('error',console.error);explorer.unref();
      return json(res,{ok:true});
    }

    // Episode Media & Export Package Files (including frames/<sceneId>.png)
    const frameMedia=url.pathname.match(/^\/media\/([a-z0-9-]{10,40})\/frames\/([a-z0-9-]{1,25}\.png)$/);
    if((method==='GET'||method==='HEAD')&&frameMedia){
      const [,id,frameFile]=frameMedia;
      const job=findJob(id);
      const dir=job?.status==='completed'?job.dir:!job&&/^episode-000[12]$/.test(id)?join(defaultOutput,id):undefined;
      if(!dir)return json(res,{error:'Không tìm thấy tệp.'},404);
      const full=resolve(dir,'frames',frameFile);
      if(!full.startsWith(resolve(dir,'frames')+sep))return json(res,{error:'Đường dẫn không hợp lệ.'},403);
      return await sendFile(req,res,full,url.searchParams.has('download'));
    }

    const media=url.pathname.match(/^\/media\/([a-z0-9-]{10,40})\/([a-z0-9.-]+)$/);
    if((method==='GET'||method==='HEAD')&&media){
      const [,id,file]=media;
      const job=findJob(id);
      const dir=job?.status==='completed'?job.dir:!job&&/^episode-000[12]$/.test(id)?join(defaultOutput,id):undefined;
      if(!dir||!exportFiles.has(file))return json(res,{error:'Không tìm thấy tệp.'},404);
      return await sendFile(req,res,join(dir,file),url.searchParams.has('download'));
    }

    if(url.pathname==='/api'||url.pathname.startsWith('/api/'))return json(res,{error:'Không tìm thấy chức năng API: '+url.pathname},404);
    if(method==='GET'||method==='HEAD'){
      if(vite){
        if(method==='HEAD'&&url.pathname==='/'){
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});
          res.end();
          return;
        }
        await new Promise<void>((resolveVite,rejectVite)=>vite.middlewares(req,res,(err:unknown)=>err?rejectVite(err):resolveVite()));
        return;
      }
      const asset=resolve(dist,'.'+url.pathname);
      if(url.pathname.startsWith('/assets/')&&asset.startsWith(dist+sep))return await sendFile(req,res,asset);
      return await sendFile(req,res,join(dist,'index.html'));
    }
    return json(res,{error:'Yêu cầu không hợp lệ.'},405);
  }catch(error){
    if(res.headersSent){res.end();return;}
    const isSyntax=error instanceof SyntaxError;
    const detail=error instanceof z.ZodError
      ?error.issues.slice(0,3).map(i=>i.path.join('.')+' · '+i.message).join(' / ')
      :isSyntax?'Dữ liệu JSON gửi lên không hợp lệ.'
      :error instanceof Error?error.message:'Lỗi xử lý máy chủ nội bộ.';
    json(res,{error:detail},400);
  }
});

await mkdir(dataDir,{recursive:true});
server.on('error',(error)=>{console.error(error.message);process.exitCode=1;});
server.listen(port,host,()=>{
  try{resumeStartup();}catch(err){console.error('resumeStartup error:',err);}
  console.log('TWIST FACTORY '+site);
});

async function shutdown(){
  server.close();
  if(vite)await vite.close();
  await closeQueue();
  process.exit(0);
}
process.once('SIGINT',()=>void shutdown());
process.once('SIGTERM',()=>void shutdown());
if(process.platform==='win32')process.once('SIGBREAK',()=>void shutdown());
