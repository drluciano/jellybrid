'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {createWorker}=require('./downloads.cjs');
const itemId='1'.repeat(32),releaseId='2'.repeat(32);
const web='http://jellybrid.test';
const fakeVideo=Buffer.alloc(512*1024);
fakeVideo.write('1a45dfa3',0,'hex');
async function listen(server){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return 'http://127.0.0.1:'+server.address().port
}
async function fixture(t,opts={}){
 const temp=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'jb-fixture-')));
 const roots={movies:path.join(temp,'movies'),tv:path.join(temp,'tv')};
 for(const folder of Object.values(roots))fs.mkdirSync(folder);
 const servers=[],updates=[],requests=[];
 const server=async fn=>{const s=http.createServer(fn);servers.push(s);return listen(s)};
 t.after(()=>{
  for(const s of servers){s.close();s.closeAllConnections()}
  fs.rmSync(temp,{recursive:true,force:true})
 });
 const jellyfin=await server(async(req,res)=>{
  assert(req.headers.authorization.includes('Token="jf-sample"'));
  if(req.url==='/Users/Me')return res.end(JSON.stringify({Id:'3'.repeat(32),Policy:{IsAdministrator:!opts.denied}}));
  assert.equal(req.url,'/Library/Refresh');assert.equal(req.method,'POST');
  let body='';for await(const chunk of req)body+=chunk;
  updates.push(JSON.parse(body));res.writeHead(opts.noScan?403:204);res.end()
 });
 const remux=await server(async(req,res)=>{
  assert(req.headers.authorization.includes('Token="rm-sample"'));
  const u=new URL(req.url,web);
  if(u.pathname==='/Users/Me')return res.end(JSON.stringify({Id:opts.profile||'4'.repeat(32),Policy:{EnableContentDownloading:true}}));
  if(u.pathname==='/Items/'+itemId)return res.end(JSON.stringify({Id:itemId,Name:opts.name||'Winter Tide',Type:opts.tv?'Episode':'Movie',SeriesName:'Long Road',ProductionYear:2026,ParentIndexNumber:2,IndexNumber:4}));
  if(u.pathname.endsWith('PlaybackInfo'))return res.end(JSON.stringify({PlaySessionId:'test-session',MediaSources:[
   ...(opts.releases||[opts.changed?itemId:releaseId]).map(id=>({Id:itemId,Name:'4K UHD',Path:'/remux/'+id+'/Winter Tide',Container:'mkv',MediaStreams:(u.searchParams.get('MediaSourceId')===releaseId?opts.laterTracks:opts.tracks)||[]}))
  ]}));
  if(u.pathname.includes('/Subtitles/')){
   assert.equal(u.pathname,'/Videos/'+itemId+'/'+releaseId+'/Subtitles/9/0/Stream.vtt');
   assert.equal(u.search,'');
   return res.end(opts.caption)
  }
  assert.equal(u.pathname,'/Items/'+itemId+'/Download');
  assert((opts.releases||[releaseId]).includes(u.searchParams.get('MediaSourceId')));
  assert.equal(u.searchParams.get('PlaySessionId'),'test-session');
  requests.push(u.searchParams.get('MediaSourceId'));
  if(opts.redirect){res.writeHead(302,{Location:web});res.end();return}
  res.writeHead(200,{'Content-Type':'video/x-matroska','Content-Length':fakeVideo.length});
  if(opts.invalid)return res.end(Buffer.alloc(fakeVideo.length));
  res.write(fakeVideo.subarray(0,1024));
  if(opts.hold)return;
  if(opts.truncated){setTimeout(()=>res.destroy(),50);return}
  res.end(fakeVideo.subarray(1024))
 });
 const config={web,jellyfin,remux,roots,state:temp,reserve:opts.reserve??0};
 const service=createWorker(config);servers.push(service);
 const url=await listen(service)+'/downloads';
 async function send(action,data={},origin=web){
  const res=await fetch(url,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Jellyfin-Token':'jf-sample','X-Remux-Token':'rm-sample'},body:JSON.stringify({action,...data})});
  return {status:res.status,...await res.json()}
 }
 async function waitFor(status){
  for(let n=0;n<100;n++){
   const {jobs}=await send('list');
   if(jobs[0]?.status===status)return jobs[0];
   if(jobs[0]?.status==='failed')assert.fail(jobs[0].message);
   await delay(25)
  }
  assert.fail('Timed out waiting for '+status)
 }
 const add=()=>send('add',{itemId,releaseId});
 return {send,waitFor,add,updates,requests,roots,config,temp}
}
for(const tv of [false,true])test('publishes the original '+(tv?'episode':'movie')+' once and updates Jellyfin',async t=>{
 const {add,waitFor,updates,requests,roots,temp,send}=await fixture(t,{tv});
 assert.equal((await add()).status,200);
 const job=await waitFor('saved');
 const relative=tv?'Long Road/Season 02/Long Road S02E04 - 2160p JB-222222222222.mkv':'Winter Tide (2026)/Winter Tide (2026) - 2160p JB-222222222222.mkv';
 const root=tv?'tv':'movies';
 assert.equal(job.total,fakeVideo.length);assert.equal(job.bytes,job.total);
 assert.deepEqual(fs.readFileSync(path.join(roots[root],relative)),fakeVideo);
 assert.deepEqual(updates,[{}]);
 assert.equal(requests.length,1);
 assert.doesNotMatch(fs.readFileSync(path.join(temp,'queue.json'),'utf8'),/rm-sample|jf-sample|https?:/);
 fs.writeFileSync(path.join(roots[root],relative),'keep me');
 await add();assert.match((await waitFor('failed')).message,/already exists/);
 assert.deepEqual((await send('clear')).jobs,[]);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(temp,'queue.json'))),[]);
 assert.equal(requests.length,1);
 assert.equal(fs.readFileSync(path.join(roots[root],relative),'utf8'),'keep me');
 assert.equal(updates.length,1)
});
test('Download next preserves the active transfer, queue order and profile boundaries',async t=>{
 const releases=[releaseId,'5'.repeat(32),'6'.repeat(32),'7'.repeat(32)];
 const opts={hold:true,releases},f=await fixture(t,opts);
 await f.add();const running=await f.waitFor('downloading');
 for(const id of releases.slice(1))await f.send('add',{itemId,releaseId:id});
 const [,a,b,c]=(await f.send('list')).jobs;
 assert.equal((await f.send('next',{id:running.id})).status,409);
 opts.profile='9'.repeat(32);
 assert.equal((await f.send('next',{id:c.id})).status,404);
 opts.profile=null;
 const after=await f.send('next',{id:c.id});
 assert.deepEqual(after.jobs.map(j=>j.id),[running.id,c.id,a.id,b.id]);
 await f.send('cancel',{id:b.id});
 opts.profile='9'.repeat(32);await f.send('clear');opts.profile=null;
 assert.equal((await f.send('list')).jobs.length,4);
 assert.deepEqual((await f.send('clear')).jobs.map(j=>j.id),[running.id,c.id,a.id]);
 assert.deepEqual(f.requests,[releaseId]);
 opts.hold=false;await f.send('cancel',{id:running.id});await f.waitFor('saved');
 assert.deepEqual(f.requests,[releaseId,c.releaseId,a.releaseId])
});
test('rejects untrusted callers, paths and non-admin accounts',async t=>{
 const f=await fixture(t);
 assert.equal((await f.send('add',{},'http://other.test')).status,403);
 assert.equal((await f.send('add',{itemId,releaseId:'../../file'})).status,400);
 assert.equal((await f.send('add',{itemId,releaseId:itemId})).status,400);
 assert.equal((await (await fixture(t,{denied:true})).add()).status,403)
});
test('cancel removes hidden partial and never publishes or rescans',async t=>{
 const f=await fixture(t,{hold:true});await f.add();
 const j=await f.waitFor('downloading');
 assert.equal((await f.add()).status,409);
 assert.equal((await f.send('cancel',{id:j.id})).status,200);await f.waitFor('cancelled');
 assert.deepEqual(fs.readdirSync(f.roots.movies),[]);assert.deepEqual(f.updates,[])
});
for(const opts of [{changed:true},{invalid:true},{redirect:true},{truncated:true},{reserve:Number.MAX_SAFE_INTEGER}]){
 test('no media or partial on '+Object.keys(opts)[0],async t=>{
  const f=await fixture(t,opts);await f.add();await f.waitFor('failed');
  assert.deepEqual(fs.readdirSync(f.roots.movies),[]);assert.deepEqual(f.updates,[]);
  if(opts.changed)assert.deepEqual(f.requests,[])
 })
}
test('retries a failed scan without downloading again',async t=>{
 const opts={noScan:true},f=await fixture(t,opts);await f.add();
 const j=await f.waitFor('saved');assert.equal(j.scanned,false);opts.noScan=false;
 assert.equal((await f.send('scan',{id:j.id})).jobs[0].scanned,true);assert.equal(f.requests.length,1)
})

for(const scenario of ['save beside the video','appear after transfer','fail independently of the video','reject mismatched release'])test('exact-release captions '+scenario,async t=>{
 const valid=scenario.startsWith('save')||scenario.startsWith('appear');
 const url='/Videos/'+itemId+'/'+releaseId+'/Subtitles/9/0/Stream.vtt?api_key=discard';
 const track={Type:'Subtitle',Language:'eng',IsExternal:true,Index:9,Codec:'webvtt',DeliveryUrl:url};
 const tracks=[{...track,Language:'ita',DeliveryUrl:url.replace('/9/','/8/')},{...track,DeliveryUrl:'https://invalid.test/'+url},track];
 const caption=valid?'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOne\n\n00:00:03.000 --> 00:00:04.000\nTwo\n':'not captions';
 const options=scenario.startsWith('appear')?{laterTracks:tracks}:scenario.startsWith('reject')?
  {tracks:[{...track,DeliveryUrl:url.replace(releaseId,'3'.repeat(32))}]}:{tracks};
 const {add,waitFor,roots,updates}=await fixture(t,{...options,caption});
 await add();const job=await waitFor('saved');
 const stem=path.join(roots.movies,'Winter Tide (2026)','Winter Tide (2026) - 2160p JB-222222222222');
 assert.equal(job.english,valid);assert.equal(fs.existsSync(stem+'.en.vtt'),valid);
 if(valid)assert.equal(fs.readFileSync(stem+'.en.vtt','utf8'),caption);
 assert.deepEqual(fs.readFileSync(stem+'.mkv'),fakeVideo);
 assert.deepEqual(updates,[{}])
});
