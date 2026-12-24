'use strict';
// Only the optional worker can write to the library. The browser supplies
// opaque item/release IDs, never a URL, filename, destination or shell input.
const http=require('node:http');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {pipeline}=require('node:stream/promises');
const {Readable}=require('node:stream');
const GiB=1024**3;
const idOf=s=>typeof s==='string'&&/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(s)?s.toLowerCase().replace(/-/g,''):'';
const active=j=>['queued','checking','downloading','indexing'].includes(j.status);
class Problem extends Error{
 constructor(message,status=400){super(message);this.status=status}
}
function requireValue(value,message,status){if(!value)throw new Problem(message,status);return value}
function origin(url){
 const u=new URL(url);
 if(!['http:','https:'].includes(u.protocol)||u.origin!==url)throw Error('Expected a server origin without credentials or a path.');
 return url
}
function safeName(input){
 let value=Array.from(String(input||'').normalize('NFC').replace(/[:]/g,' - ').replace(/[<>"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim());
 while(Buffer.byteLength(value.join(''))>136)value.pop();
 const name=value.join('').replace(/^[. ]+|[. ]+$/g,'');
 requireValue(name,'Missing library title.');
 return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)?'_'+name:name
}
function describe(item,source,release){
 const episode=item.Type==='Episode';
 requireValue(episode||item.Type==='Movie','Only movies and individual episodes can be saved.');
 const year=Number.isInteger(item.ProductionYear)&&item.ProductionYear>1800&&item.ProductionYear<3000?' ('+item.ProductionYear+')':'';
 const name=safeName(episode?item.SeriesName:requireValue(item.Name,'Missing movie title.')+year);
 const parts=[name];
 let title=name;
 if(episode){
  const season=item.ParentIndexNumber,number=item.IndexNumber;
  requireValue([season,number].every(n=>Number.isInteger(n)&&n>=0&&n<100000),'This episode needs season and episode numbers.');
  const pad=n=>String(n).padStart(2,'0');
  parts.push('Season '+pad(season));title+=' S'+pad(season)+'E'+pad(number)
 }
 const video=(source.MediaStreams||[]).find(t=>t.Type==='Video')||{};
 const width=video.Width||0,height=video.Height||0,raw=source.Name||'';
 const quality=width>=3700||height>=2160||/\b(4k|2160p|uhd)\b/i.test(raw)?'2160p':
  width>=1800||height>=1080||/1080p/i.test(raw)?'1080p':width>=1200||height>=720||/720p/i.test(raw)?'720p':'Original';
 return {root:episode?'tv':'movies',parts,title,quality,stem:title+' - '+quality+' JB-'+release.slice(0,12)}
}
function extension(chunk,source){
 const signature=chunk.subarray(0,4).toString('hex'),brand=chunk.toString('ascii',4,8);
 if(signature==='1a45dfa3')return /^webm$/i.test(source.Container)?'webm':'mkv';
 if(['ftyp','moov','mdat','wide','free'].includes(brand))return 'mp4';
 if(signature==='52494646'&&chunk.toString('ascii',8,12)==='AVI ')return 'avi';
 if(chunk[0]===71&&chunk[188]===71&&chunk[376]===71)return 'ts';
 if(chunk[4]===71&&chunk[196]===71&&chunk[388]===71)return 'm2ts';
 throw new Problem('Remux did not return a supported video file.')
}
function directory(root,parts){
 let dir=root;
 for(const part of parts){
  requireValue(part&&part!=='.'&&part!=='..'&&!/[\\/]/.test(part),'Invalid folder.');
  dir=path.join(dir,part);
  try{fs.mkdirSync(dir,{mode:0o755})}catch(e){if(e.code!=='EEXIST')throw e}
  const stat=fs.lstatSync(dir);
  requireValue(stat.isDirectory()&&!stat.isSymbolicLink()&&fs.realpathSync.native(dir)===dir,'Unsafe library folder.')
 }
 return dir
}
function createWorker(options){
 const {roots,state,reserve=10*GiB}=options;
 const webs=new Set(String(options.web||'').split(',').map(s=>s.trim()).filter(Boolean).map(origin));
 const remux=origin(options.remux),jellyfin=origin(options.jellyfin);
 requireValue(webs.size,'Missing Jellybrid origin.');
 requireValue(Number.isSafeInteger(reserve)&&reserve>=0,'Invalid disk reserve.');
 const registry=path.join(state,'queue.json');
 const sessions=new Map();
 for(const d of [state,roots.movies,roots.tv]){
  requireValue(fs.statSync(d).isDirectory()&&fs.realpathSync.native(d)===d,'Library mount missing.');
  fs.accessSync(d,fs.constants.W_OK)
 }
 const jobs=fs.existsSync(registry)?JSON.parse(fs.readFileSync(registry,'utf8')):[];
 function save(){
  const file=registry+'.tmp';
  fs.writeFileSync(file,JSON.stringify(jobs),{mode:0o600});
  fs.renameSync(file,registry)
 }
 function partial(job){return path.join(roots[job.root],'.jellybrid-'+job.id+'.part')}
 for(const job of jobs.filter(active)){
  requireValue(idOf(job.id),'Invalid job identifier.');
  if(job.root)fs.rmSync(partial(job),{force:true});
  if(job.status==='indexing'){job.status='saved';job.message='Saved. Request a library scan.'}
  else{job.status='failed';job.message='Server restarted. Select this release to retry.'}
 }
 save();
 function space(root,remaining){
  const stat=fs.statfsSync(root);
  requireValue(stat.bavail*stat.bsize>=remaining+reserve,'Not enough free space on the library drive.',409)
 }
 async function api(server,route,token,body,signal){
  const response=await fetch(server+route,{method:body===undefined?'GET':'POST',redirect:'error',
   headers:{Authorization:'MediaBrowser Client="Jellybrid Downloads", Device="Jellybrid", DeviceId="jellybrid-downloads", Version="1.0", Token="'+token+'"','Content-Type':'application/json'},
   body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.any([AbortSignal.timeout(45000),...(signal?[signal]:[])])});
  if(!response.ok){
   await response.body?.cancel();
   if([401,403].includes(response.status))throw new Problem('Check your '+(server===jellyfin?'Jellyfin':'Remux')+' sign-in and permissions.',403);
   throw new Problem((server===jellyfin?'Jellyfin':'Remux')+' could not process this request.',502)
  }
  const text=await response.text();
  return text?JSON.parse(text):null
 }
 async function authorize(req){
  requireValue(webs.has(req.headers.origin)&&req.headers['content-type']?.split(';')[0]==='application/json','Invalid client.',403);
  const jf=req.headers['x-jellyfin-token'],rm=req.headers['x-remux-token'];
  requireValue([jf,rm].every(t=>typeof t==='string'&&/^[A-Za-z0-9._~+=/-]{8,1024}$/.test(t)),'Connect both libraries first.',401);
  const user=await api(jellyfin,'/Users/Me',jf);
  requireValue(user?.Policy?.IsAdministrator===true&&!user.Policy.IsDisabled&&idOf(user.Id),'Downloads are limited to Jellyfin administrators.',403);
  const profile=await api(remux,'/Users/Me',rm);
  requireValue(idOf(profile?.Id)&&!profile.Policy?.IsDisabled&&profile.Policy?.EnableContentDownloading!==false,'Downloads are disabled for this Remux account.',403);
  return {owner:idOf(user.Id)+':'+idOf(profile.Id),uid:profile.Id,jf,rm}
 }
 function exactSource(listing,releaseId){
  return (listing.MediaSources||[]).find(s=>idOf(/^\/remux\/([^/]+)/i.exec(s.Path||'')?.[1])===releaseId)
 }
 // Fetch only text already offered by Remux for this exact release. A
 // missing subtitle must never fail, retry or replace the media transfer.
 async function saveEnglish(source,item,session,dir,stem,releaseId){
  const signal=AbortSignal.any([session.controller.signal,AbortSignal.timeout(15000)]);
  const english=s=>(s?.MediaStreams||[]).filter(t=>t.Type==='Subtitle'&&t.IsExternal&&
   /^(en|eng|en-US)$/i.test(t.Language)&&!t.IsForced&&!/forced|signs only/i.test([t.Title,t.DisplayTitle].join(' '))&&
   /^\/Videos\/[a-f0-9-]+\/[a-f0-9-]+\/Subtitles\/\d+\/0\/Stream\.vtt(?:\?|$)/i.test(t.DeliveryUrl||''));
  let tracks=english(source);
  if(!tracks.length){
   // The initial listing can contain only filename guesses. Ask for the
   // selected release once more after the transfer, without opening playback.
   const listing=await api(remux,'/Items/'+idOf(item.Id)+'/PlaybackInfo?UserId='+session.uid+'&MediaSourceId='+releaseId,session.rm,{
    UserId:session.uid,MediaSourceId:releaseId,IsPlayback:false,MaxStreamingBitrate:120000000,
    EnableDirectPlay:true,EnableDirectStream:true,EnableTranscoding:true
   },signal);
   tracks=english(exactSource(listing,releaseId))
  }
  for(const t of tracks.slice(0,6)){
   if(signal.aborted)break;
   const route=t.DeliveryUrl.split('?')[0],parts=route.split('/');
   if(idOf(parts[2])!==idOf(item.Id)||![releaseId,idOf(item.Id)].includes(idOf(parts[3]))||Number(parts[5])!==t.Index)continue;
   let data;
   try{
    const response=await fetch(remux+route,{signal,redirect:'error',headers:{
     Authorization:'MediaBrowser Client="Jellybrid Downloads", Device="Jellybrid", DeviceId="jellybrid-downloads", Version="1.0", Token="'+session.rm+'"'}});
    const limit=4*1024*1024;
    if(!response.ok||Number(response.headers.get('content-length'))>limit){await response.body?.cancel();continue}
    const chunks=[];let bytes=0;
    for await(const chunk of response.body){
     bytes+=chunk.length;if(bytes>limit)break;chunks.push(chunk)
    }
    if(bytes>limit)continue;
    data=Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/,'');
    if(!/^WEBVTT(?:\s|$)/.test(data)||data.includes('\0'))continue;
    const times=[...data.matchAll(/^(?:(\d+):)?([0-5]\d):([0-5]\d)\.\d{3}\s+-->\s+(?:\d+:)?[0-5]\d:[0-5]\d\.\d{3}/gm)];
    const last=times.at(-1);
    if(!last)continue;
    const span=Number(last[1]||0)*3600+Number(last[2])*60+Number(last[3]);
    const runtime=(item.RunTimeTicks||source.RunTimeTicks||0)/1e7;
    if(times.length<Math.max(2,Math.max(runtime,span)/30)||runtime>600&&(span<runtime*.75||span>runtime+90))continue
   }catch(_){continue}
   const tmp=path.join(dir,'.jellybrid-'+randomUUID()+'.part');
   const file=await fs.promises.open(tmp,'wx',0o644);
   try{
    try{await file.writeFile(data)}finally{await file.close()}
    await fs.promises.link(tmp,path.join(dir,stem+'.en.vtt'));
    return true
   }finally{await fs.promises.unlink(tmp)}
  }
  return false
 }
 async function notify(job,jf){
  try{
   // A single-path notification can be ignored for a brand new directory.
   await api(jellyfin,'/Library/Refresh',jf,{});
   job.message=(job.english?'Saved with English subtitles. ':'Saved. ')+'Jellyfin library scan requested.';job.scanned=true
  }catch(_){job.message='Saved. Request a library scan.';job.scanned=false}
  job.status='saved'
 }
 async function transfer(job,session){
  const {rm,uid,controller}=session,signal=controller.signal;
  const itemRoute='/Items/'+job.itemId;
  const item=session.item;
  // The default source can have the item's ID. Verify the concrete release
  // behind /remux/{uuid} against the server list before requesting any bytes.
  const listing=await api(remux,itemRoute+'/PlaybackInfo?UserId='+uid,rm,{
   UserId:uid,IsPlayback:false,MaxStreamingBitrate:120000000,EnableDirectPlay:true,EnableDirectStream:true,EnableTranscoding:true
  },signal);
  const source=exactSource(listing,job.releaseId);
  requireValue(source&&source.Id&&!source.local&&!/^DAS (Movies|TV)$/i.test(source.Remux?.ProviderInfo?.source||source.Remux?.ProviderInfo?.Source||''),'This exact release is no longer available. Pick another stream.');
  const {root,parts,stem,title,quality}=describe(item,source,job.releaseId);
  Object.assign(job,{root,title,quality});
  const base=roots[root];
  // Catch repeated requests before opening a second large transfer.
  const existing=path.join(base,...parts);
  if(fs.existsSync(existing)){
   const dir=directory(base,parts);
   requireValue(!fs.readdirSync(dir).some(name=>name.startsWith(stem+'.')),'This release already exists on disk.',409)
  }
  const params=new URLSearchParams({MediaSourceId:job.releaseId});
  if(listing.PlaySessionId)params.set('PlaySessionId',listing.PlaySessionId);
  const resetIdle=()=>{
   clearTimeout(session.timer);
   session.timer=setTimeout(()=>{session.stalled=true;controller.abort()},120000)
  };
  resetIdle();
  const response=await fetch(remux+itemRoute+'/Download?'+params,{
   redirect:'error',headers:{Authorization:'MediaBrowser Client="Jellybrid Downloads", Device="Jellybrid", DeviceId="jellybrid-downloads", Version="1.0", Token="'+rm+'"','Accept-Encoding':'identity'},signal
  });
  requireValue(response.status===200||response.status===206,'This release is not ready for download.');
  const total=Number(response.headers.get('content-length')||source.Size);
  requireValue(Number.isSafeInteger(total)&&total>=1024,'Remux did not provide a usable file size.');
  if(response.status===206)requireValue(response.headers.get('content-range')==='bytes 0-'+(total-1)+'/'+total,'Remux provided only part of this file.');
  space(base,total);
  Object.assign(job,{status:'downloading',total,bytes:0,speed:0});save();
  let start=Date.now(),last=0,checked=0,head=Buffer.alloc(0),ext;
  const tmp=partial(job);
  const file=await fs.promises.open(tmp,'wx',0o644);
  try{
   await pipeline(Readable.fromWeb(response.body),async function* (chunks){
    for await(const chunk of chunks){
     if(!ext){
      head=Buffer.concat([head,chunk.subarray(0,512-head.length)]);
      if(head.length>=512)ext=extension(head,source)
     }
     job.bytes+=chunk.length;
     requireValue(job.bytes<=total,'The file size changed during download.');
     if(job.bytes-checked>=256*1024**2){space(base,total-job.bytes);checked=job.bytes}
     const now=Date.now();
     if(now-start>=1000){
      resetIdle();
      const speed=(job.bytes-last)*1000/(now-start);
      job.speed=Math.round(job.speed?job.speed*.7+speed*.3:speed);
      start=now;last=job.bytes
     }
     yield chunk
    }
   },file.createWriteStream(),{signal});
   clearTimeout(session.timer);
   requireValue(job.bytes===total&&ext,'The download ended early.');
   signal.throwIfAborted();
   const dir=directory(base,parts),name=stem+'.'+ext;
   // Hard-link only a completed file on this filesystem. EEXIST is a
   // conflict, never permission to replace an existing movie or episode.
   fs.linkSync(tmp,path.join(dir,name));
   job.status='indexing';save();
   job.english=await saveEnglish(source,item,session,dir,stem,job.releaseId).catch(()=>false)
  }finally{
   await file.close();fs.rmSync(tmp,{force:true})
  }
  await notify(job,session.jf)
 }
 let busy=false;
 async function pump(){
  if(busy)return;
  busy=true;
  try{
   for(let job;(job=jobs.find(j=>j.status==='queued'));){
    const session=sessions.get(job.id);
    job.status='checking';
    try{await transfer(job,session)}
    catch(error){
     if(job.status==='indexing'){job.status='saved';job.message='Saved. Request a library scan.'}
     else{
      job.status=session.controller.signal.aborted&&!session.stalled?'cancelled':'failed';
      job.message=session.stalled?'Transfer stalled. Select the release to retry.':job.status==='cancelled'?'Download cancelled.':error instanceof Problem?error.message:
       error.code==='EEXIST'?'This release already exists on disk.':error.code==='ENOSPC'?'The drive is full.':'Download interrupted. Check Remux and disk access.'
     }
    }finally{clearTimeout(session.timer);session.controller.abort();sessions.delete(job.id);job.speed=0;save()}
   }
  }finally{busy=false}
 }
 async function handle(req){
  const session=await authorize(req);
  let raw='';
  for await(const part of req){raw+=part;requireValue(raw.length<=2048,'Request too large.',413)}
  let data;
  try{data=JSON.parse(raw)}catch(_){throw new Problem('Invalid request.')}
  const own=j=>j.owner===session.owner;
  if(data?.action==='add'){
   const itemId=idOf(data.itemId),releaseId=idOf(data.releaseId);
   requireValue(itemId&&releaseId&&itemId!==releaseId,'Select a specific Remux release.');
   const item=await api(remux,'/Items/'+itemId+'?UserId='+session.uid+'&Fields=ProviderIds',session.rm);
   requireValue(idOf(item?.Id)===itemId&&['Movie','Episode'].includes(item.Type),'The requested title is no longer available.');
   const {title}=describe(item,{},releaseId);
   requireValue(!jobs.some(j=>j.releaseId===releaseId&&active(j)),'This release is already queued.',409);
   requireValue(jobs.filter(active).length<8,'The queue is full. Try again later.',409);
   const job={id:randomUUID(),owner:session.owner,itemId,releaseId,title,status:'queued',created:Date.now(),bytes:0,total:0,speed:0};
   jobs.push(job);
   if(jobs.length>60)jobs.splice(jobs.findIndex(j=>!active(j)),1);
   sessions.set(job.id,{...session,item,controller:new AbortController()});save();void pump()
  }else if(data?.action==='clear'){
   // History only. Never touch a media file or an outstanding transfer.
   for(let n=jobs.length-1;n>=0;n--){
    if(own(jobs[n])&&['saved','failed','cancelled'].includes(jobs[n].status))jobs.splice(n,1)
   }
   save()
  }else if(data?.action==='next'){
   const job=requireValue(jobs.find(j=>own(j)&&j.id===data.id),'Download not found.',404);
   requireValue(job.status==='queued','This download is no longer waiting.',409);
   const first=jobs.findIndex(j=>j.status==='queued');
   jobs.splice(jobs.indexOf(job),1);
   jobs.splice(first,0,job);
   save()
  }else if(data?.action==='cancel'||data?.action==='scan'){
   const job=requireValue(jobs.find(j=>own(j)&&j.id===data.id),'Download not found.',404);
   if(data.action==='scan'){
    requireValue(job.status==='saved','The file is not ready.');await notify(job,session.jf)
   }else{
    requireValue(['queued','downloading','checking'].includes(job.status),'This job cannot be cancelled.');
    sessions.get(job.id)?.controller.abort();
    if(job.status==='queued'){sessions.delete(job.id);job.status='cancelled';job.message='Download cancelled.'}
   }
   save()
  }else requireValue(data?.action==='list','Invalid action.');
  const visible=jobs.filter(own);
  const running=visible.filter(j=>active(j)&&j.status!=='queued');
  const waiting=visible.filter(j=>j.status==='queued');
  const history=visible.filter(j=>!active(j)).reverse();
  return {jobs:[...running,...waiting,...history].map(({owner,...job})=>job)}
 }
 const server=http.createServer(async(req,res)=>{
  if(req.method==='GET'&&req.url==='/health'){res.writeHead(200);res.end('ok');return}
  res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
  try{
   requireValue(req.method==='POST'&&req.url==='/downloads','Not found.',404);
   res.end(JSON.stringify(await handle(req)))
  }catch(e){
   res.statusCode=e instanceof Problem?e.status:502;
   res.end(JSON.stringify({error:e instanceof Problem?e.message:'Download service unavailable. Check the server connections.'}))
  }
 });
 server.requestTimeout=15000;
 return server
}
module.exports={createWorker};
if(require.main===module){
 const env=process.env;
 createWorker({web:env.JELLYBRID_ORIGIN,remux:env.REMUX_URL,jellyfin:env.JELLYFIN_URL,
  roots:{movies:'/media/movies',tv:'/media/tv'},state:'/state',reserve:Number(env.RESERVE_GIB||10)*GiB}).listen(8081)
}
