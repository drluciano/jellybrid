const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict');
fs.mkdirSync('dist',{recursive:true});
const names=['My Movies','My Shows','Trending Movies','Trending Shows','New Movies','New Shows'];
(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER||'msedge'});
 try{
 const p=await b.newPage({viewport:{width:1280,height:720},userAgent:'Mozilla/5.0 (Web0S; LG SmartTV) JellybridTest'});p.setDefaultTimeout(3800);
 async function audit(step){
  if(!process.env.JB_AUDIT)return;
  const dir='dist/audit/'+process.env.JB_AUDIT;
  fs.mkdirSync(dir,{recursive:true});
  await p.waitForTimeout(300);
  await p.screenshot({path:dir+'/'+step+'.png'})
 }
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await require('./icons.cjs')(p);
 const movie={Id:'movie',Type:'Movie',Name:'Winter Tide',ProductionYear:2026,Overview:'On the far edge of the coast, a lighthouse keeper discovers a message from the future.',Genres:['Drama','Adventure'],CommunityRating:8.1};
 const show={...movie,Id:'show',Type:'Series',Name:'The Long Road'};
 let progress=false,stopped=0,checks=[],holdCheck,holdPlay,differentRelease=false,removals=[],noSources=false;
 const favorites=new Set();
 let failSave=false;
 let checkLibrary=false,fileUnavailable=false,download,moreJobs=[];
 const release='2'.repeat(32),discoveries=[],liveQueries=[];
 const localId='11111111111111111111111111111111',sourceRequests=[],network=[],localHearts=new Set();
 // Reproduce the ratio of a partial listing to full dialogue, without using
 // any real subtitles. Keep the first two minutes free for timing checks.
 const stamp=seconds=>new Date(seconds*1000).toISOString().slice(11,23);
 const tail=(count,interval)=>Array.from({length:count},(_,i)=>{
  const t=120+i*interval;
  return '\n\n'+stamp(t)+' --> '+stamp(t+2)+'\nSample '+i
 }).join('');
 const partialText='WEBVTT'+tail(60,105),fullText='WEBVTT\n\n00:00:00.000 --> 00:01:12.050\nSubtitle test\n\n00:01:12.050 --> 00:01:12.900\nNext line\n\n00:01:12.500 --> 00:01:13.000\nOverlap\n\n00:01:13.000 --> 00:01:55.000\nSubtitle test'+tail(1861,4);
 await p.route('**/*',async r=>{
  const url=new URL(r.request().url()),path=url.pathname;
  if(url.origin==='http://test.local'&&path==='/discover'){
   const req=r.request(),data=req.postDataJSON();
   assert.equal(req.headers()['x-remux-token'],'mock');
   liveQueries.push(data);
   const items=Array.from({length:20},(_,i)=>({...movie,Id:'tmdb-Movie-'+(20*(data.page-1)+i),discovery:true,ProviderIds:{Tmdb:String(700+20*(data.page-1)+i)}}));
   return r.fulfill({json:{items,total:368,more:data.page<19,genres:{Movie:['War','Sci-Fi & Fantasy','Action & Adventure'],Series:['War & Politics']}}})
  }
  if(url.origin==='http://test.local'&&path==='/downloads'){
   const req=r.request(),data=req.postDataJSON();
   assert.equal(req.headers()['x-jellyfin-token'],'jf-token');assert.equal(req.headers()['x-remux-token'],'mock');
   if(data.action==='add'){
    assert.deepEqual(data,{action:'add',itemId:'movie',releaseId:release});
    download={title:'Winter Tide (2026)',id:'job',quality:'2160p',status:'downloading',bytes:2e9,total:8e9,speed:50e6}
   }
   if(data.action==='cancel'){assert.equal(data.id,'job');download.status='cancelled';download.message='Download cancelled.'}
   if(data.action==='clear'){download=null;moreJobs=moreJobs.filter(j=>j.status==='queued')}
   if(data.action==='next'){
    assert.equal(data.id,'last');moreJobs.reverse()
   }
   return r.fulfill({json:{jobs:[...download?[download]:[],...moreJobs]}})
  }
  if(url.origin==='http://test.local')return r.fulfill({path:'web/'+(path==='/'?'index.html':path.slice(1))});
  let json={};const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'*','Access-Control-Allow-Headers':'*'};
  if(r.request().method()==='OPTIONS')return r.fulfill({headers,status:204});
  const disk=url.port==='8096';
  const keys=[...url.searchParams].filter(([name])=>/^api_?key$/i.test(name));
  network.push({port:url.port,path,wrong:(r.request().headers().authorization||'').includes(disk?'Token="mock"':'Token="jf-token"')||keys.some(([name,value])=>name!==(disk?'ApiKey':'api_key')||value!==(disk?'jf-token':'mock'))});
  if(path.includes('Backdrop'))return r.fulfill({headers,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="white"/></svg>'});
  if(path.includes('Images'))return r.fulfill({headers,path:'web/jellybrid.svg'});
  if(path.includes('Initiate'))json={Code:'482319',Secret:'test'};
  if(path.includes('AuthenticateByName')||path.includes('AuthenticateWithQuickConnect'))json=disk?{AccessToken:'jf-token',User:{Id:'localUser',Name:'Local'}}:{AccessToken:'mock',User:{Id:'a',Name:'Test'}};
  if(disk&&path==='/QuickConnect/Connect')json={Authenticated:true};
  if(disk&&path.startsWith('/UserFavoriteItems/')){
   const item=path.split('/')[2];
   if(r.request().method()==='POST')localHearts.add(item);else localHearts.delete(item);
   return r.fulfill({headers,json:{IsFavorite:localHearts.has(item)}})
  }
  if(path==='/UserViews')json={Items:names.map((Name,i)=>({Name,Id:String(i)}))};
  if(!disk&&path==='/Sessions/Playing/Stopped')stopped=r.request().postDataJSON().PositionTicks;
  if(disk&&path==='/UserItems/Resume')json={Items:[]};
  if(path.endsWith('/UserData')&&r.request().postDataJSON().IsFavorite!=null){
   if(failSave)return r.fulfill({status:500,headers});
   const id=path.split('/')[2],value=r.request().postDataJSON().IsFavorite;
   if(value)favorites.add(id);else favorites.delete(id);
   return r.fulfill({headers,json:{IsFavorite:value}})
  }
  if(path==='/UserItems/movie/UserData'){
   removals.push(r.request().postDataJSON());
   if(removals.length===1)return r.fulfill({status:503,headers});
   stopped=0;json={PlaybackPositionTicks:0}
  }
  if(path.endsWith('/Items/Resume'))json={Items:stopped?[{...movie,Type:'Episode',SeriesId:'show',SeriesName:show.Name,ParentIndexNumber:2,IndexNumber:1,RunTimeTicks:120e7,UserData:{PlaybackPositionTicks:stopped}}]:[]};
  if(path==='/Items/Filters2')json={Genres:(url.searchParams.get('IncludeItemTypes')==='Movie'?['Science Fiction','Fantasy','Action','Adventure','War']:['Sci-Fi & Fantasy','Action & Adventure','Western']).map(Name=>({Name}))};
  if(path==='/Genres')json={Items:['Action & Adventure','Drama','Western'].map(Name=>({Name})),TotalRecordCount:3};
  if(path==='/Items'&&url.searchParams.get('Limit')==='48'){
   const params=url.searchParams,start=Number(params.get('StartIndex')),source=params.get('IncludeItemTypes')==='Movie'?movie:show;
   const total=params.get('Genres')==='Western'?0:68;
   discoveries.push(params);
   if(start)await new Promise(done=>setTimeout(done,250));
   const Items=Array.from({length:Math.min(48,total-start)},(_,i)=>({...source,Id:source.Id+(i+start)}));
   return r.fulfill({headers,json:{Items,TotalRecordCount:total}})
  }
  if(path==='/Items')json={Items:Array(32).fill(Number(url.searchParams.get('ParentId'))%2?show:movie),TotalRecordCount:32};
  if(path==='/Items'&&url.searchParams.get('Filters')==='IsFavorite'){
   const Items=[movie,show].filter(x=>favorites.has(x.Id)&&url.searchParams.get('IncludeItemTypes').includes(x.Type)).map(x=>({...x,UserData:{IsFavorite:true}}));
   json={Items,TotalRecordCount:Items.length}
  }
  if(path==='/Items'&&url.searchParams.get('AnyProviderIdEquals')==='Tmdb.700')json={Items:[{...movie,ProviderIds:{Tmdb:'700'}}],TotalRecordCount:1};
  if(checkLibrary&&path==='/Items'&&disk){
   const Items=[{...movie,Id:'diskmovie',Name:'Private movie',ProviderIds:{Tmdb:'42'}},{...show,Id:'localshow',ProviderIds:{Imdb:'tt123'}},{...show,Id:'custom',Name:'Winter Tide Recut'}]
    .filter(x=>url.searchParams.get('IncludeItemTypes').includes(x.Type)&&(!url.searchParams.has('Filters')||localHearts.has(x.Id)))
    .map(x=>({...x,UserData:{IsFavorite:localHearts.has(x.Id)}}));
   json={Items,TotalRecordCount:Items.length}
  }
  if(checkLibrary&&path==='/Items'&&url.searchParams.has('AnyProviderIdEquals'))json={Items:[{...show,ProviderIds:{Imdb:'tt123'}}],TotalRecordCount:1};
  if(checkLibrary&&path==='/Items'&&url.searchParams.get('AnyProviderIdEquals')==='Tmdb.42')json={Items:[{...movie,ProviderIds:{Tmdb:'42'}}],TotalRecordCount:1};
  if(checkLibrary&&!disk&&path==='/Items/episode')json={...movie,Type:'Episode',Id:'episode',SeriesId:'show',ParentIndexNumber:1,IndexNumber:1};
  if(path.endsWith('/Seasons'))json={Items:[{Name:'Season 1',Id:'s'}]};
  if(path.endsWith('/Episodes'))json={Items:[{...movie,Type:'Episode',ParentIndexNumber:1,IndexNumber:1}]};
  if(checkLibrary&&path.endsWith('/Seasons'))json.Items=[{Id:disk?'local-season':'remote-season',Name:'Season 1',IndexNumber:1}];
  if(checkLibrary&&path.endsWith('/Episodes'))json.Items=disk?[{...json.Items[0],Id:'diskepisode'}]:[{...json.Items[0],Id:'episode'},{...json.Items[0],Id:'stream-episode',IndexNumber:2}];
  if(path.endsWith('/PlaybackInfo'))json={PlaySessionId:'ps',MediaSources:[{Id:'s',Name:'4K HDR',SupportsDirectPlay:true,MediaStreams:[{Type:'Audio',Codec:'ac3',Index:0,Language:'rus',IsDefault:true},{Type:'Audio',Codec:'dts',Index:1,Language:'eng',Channels:6},{Type:'Audio',Codec:'eac3',Index:2,Language:'eng',Channels:6},{Type:'Subtitle',Index:3,Codec:'srt',Language:'en-US'}]}]};
  if(json.MediaSources){
   if(checkLibrary){
    const data=r.request().postDataJSON();
    sourceRequests.push(url.port);
    if(!disk&&data.IsPlayback===false)for(let i=42;i<48;i++)json.MediaSources[0].MediaStreams.push({Type:'Subtitle',Language:'eng',Codec:'webvtt',Index:i,IsExternal:true,DeliveryUrl:'/Videos/1111/2222/Subtitles/'+i+'/0/Stream.vtt'});
    if(disk){
     const local={...json.MediaSources[0],Id:localId,Name:'On disk',Path:'/media/tv/example.mkv',MediaStreams:[{Type:'Audio',Index:1,Language:'eng',Codec:'aac'}]};
     if(path.includes('/diskmovie/')){
      if(data.AudioStreamIndex!=null){
       local.MediaStreams=[{Type:'Video',Index:0,Codec:'hevc',Width:3840,Height:2160,VideoRangeType:'HDR10'},{Type:'Audio',Index:1,Codec:'ac3',Language:'eng'},{Type:'Audio',Index:2,Codec:'eac3',Language:'ita',IsDefault:true}];
       json.MediaSources=[local];return r.fulfill({headers,json})
      }
      local.SupportsDirectPlay=false;local.MediaStreams[0].Codec='dts';
      local.TranscodingUrl='/Videos/diskmovie/master.m3u8?VideoCodec=h264&AudioCodec=aac&ApiKey=old&AudioStreamIndex=1'
     }
     if(!fileUnavailable)json.MediaSources=[local];
     return r.fulfill({headers,json})
    }
   }
   for(let i=1;i<=26;i++)json.MediaSources.push({Id:'source'+i,Name:'🔥 '+(i>18?'1080p':'4K UHD')+' 🎬 Winter Tide (2026) 🎥 '+(i<4?'BluRay REMUX':'WEB-DL')+' 📺 '+(i%2?'DV | HDR10':'HDR10+')+' | 10bit HEVC DD+ | Atmos 5.1 📦 '+(72-i*2)+'.6 GB 📊 '+(68-i*2)+'.8 Mbps StremThru Ready (AD) Comet'});
   json.MediaSources[1].Path='/remux/'+release+'/Winter.Tide.2026';
   json.MediaSources[0].Name=json.MediaSources[1].Name.replace('70.6','71.6').replace('66.8','67.8').replace('Comet','Torrentio')
   json.MediaSources[2].MediaStreams=[{Type:'Audio',Language:'rus',Codec:'ac3',Index:1},{Type:'Data',Language:'eng',Codec:'srt',Index:2}];
   json.MediaSources[1].Remux={Source:'filename_guess'};
   json.MediaSources[1].MediaStreams=[{Type:'Audio',Codec:'ac3',Index:1}];
   if(r.request().postDataJSON().IsPlayback===false&&url.searchParams.has('MediaSourceId')){
    const id=url.searchParams.get('MediaSourceId');checks.push(id);
    if(holdCheck)await holdCheck;
    json.MediaSources=[{...json.MediaSources[0],Id:id==='source3'?'alternate':id,Remux:{Source:'ffprobe'}}]
   }
   if(r.request().postDataJSON().IsPlayback){
    if(holdPlay)await holdPlay;
    const replacement=json.MediaSources[0];
    replacement.Id=differentRelease?'unexpected':'replacement';
    replacement.MediaStreams.forEach(t=>t.Index+=5);
    // A sparse, unmarked English default followed by a complete sidecar.
    const full=replacement.MediaStreams.find(t=>t.Type==='Subtitle');
    Object.assign(full,{DeliveryMethod:'External',IsExternal:true,DeliveryUrl:'/Videos/movie/full/Stream.vtt'});
    replacement.MediaStreams.unshift({...full,Language:'eng',Index:9,DeliveryUrl:'/Videos/movie/partial/Stream.vtt'});
    replacement.DefaultSubtitleStreamIndex=9;
    // A prebuilt Remux URL can describe a previous burn-in selection.
    replacement.TranscodingUrl='/videos/movie/master.m3u8?MediaSourceId=replacement&PlaySessionId=ps&VideoCodec=h264&AudioCodec=aac&SubtitleStreamIndex=9&SubtitleMethod=Encode&TranscodeReasons=SubtitleCodecNotSupported';
    json.MediaSources=[replacement]
   }
  }
  if(noSources&&json.MediaSources)json.MediaSources=[];
  if(disk&&path.endsWith('/master.m3u8')){
   assert.equal(url.searchParams.get('VideoCodec'),'hevc');assert.equal(url.searchParams.get('VideoBitrate'),'119360000');
   return r.fulfill({headers,contentType:'application/vnd.apple.mpegurl',body:'#EXTM3U\n#EXT-X-STREAM-INF:CODECS="avc1.42,mp4a"\nmain.m3u8?VideoCodec=h264\n#EXT-X-STREAM-INF:CODECS="hvc1.2.4.L153.B0,ac-3"\nmain.m3u8?VideoCodec=hevc&AudioStreamIndex=1'})
  }
  if(path.endsWith('/Stream.vtt'))return r.fulfill({headers,contentType:'text/vtt',body:path.includes('/partial/')?partialText:fullText});
  if(path.endsWith('/stream')||path.endsWith('/fixture.mp4')){
   if(path.endsWith('/stream'))progress=url.searchParams.get('Static')==='true';
   if(!fs.existsSync('dist/clip.mp4'))return r.fulfill({status:404,headers});
   const file=fs.readFileSync('dist/clip.mp4'),range=r.request().headers.range;
   const start=range?Number(range.split('=')[1].split('-')[0]):0;
   headers['Accept-Ranges']='bytes';
   if(range)headers['Content-Range']='bytes '+start+'-'+(file.length-1)+'/'+file.length;
   return r.fulfill({headers,status:range?206:200,contentType:'video/mp4',body:file.subarray(start)})
  }
  await r.fulfill({headers,json})
 });
 // Edge can't decode HLS here. Verify the requested route, then play our MP4 fixture.
 await p.addInitScript(()=>{
  const descriptor=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'src');
  Object.defineProperty(HTMLMediaElement.prototype,'src',{...descriptor,set(value){
   this.dataset.request=value;
   descriptor.set.call(this,value.replace(/\/(?:main|master)\.m3u8/,'/fixture.mp4'))
  }})
 });
 await p.goto('http://test.local/');
 assert.deepEqual(await p.evaluate(()=>{
  const list=[{Language:'rus',Codec:'aac',Index:1},{Language:'eng',Codec:'truehd',Index:2}];
  const subs=[{Language:'eng',Codec:'srt',IsForced:true,Index:3},{Language:'eng',Codec:'srt',Index:4}];
  return [preferredTrack(list,{},false,1).Index,preferredTrack(list,{AudioLanguagePreference:'ru'},false,2).Index,
   preferredTrack(subs,{},true,3).Index,!!preferredTrack(subs,{SubtitleMode:'None'},true),
   !!preferredTrack(subs,{SubtitleLanguagePreference:'es'},true)]
 }),[2,1,4,false,false]);
 assert.deepEqual(await p.evaluate(()=>{
  const item={Id:'test-item'},disk='11111111111111111111111111111111';
  const remote={Id:'remote',IsRemote:false,Protocol:'File',Remux:{ProviderInfo:{source:'AIOStreams'}}};
  const local={Id:item.Id,Path:'/remux/11111111-1111-1111-1111-111111111111/release',Remux:{ProviderInfo:{source:'DAS Movies'}}};
  const marked={...local,local:true,Id:disk};
  let refused=false;
  try{resolvedSource({MediaSources:[remote]},marked)}catch(_){refused=true}
  return [remoteSource(local),remoteSource(remote),marked.local,refused]
 }),[false,true,true,true]);
 assert.deepEqual(await p.evaluate(()=>{
  const a={Type:'Series',Name:'Winter Tide',ProviderIds:{Imdb:'tt1230001'}};
  const b={...a,ProviderIds:{Imdb:'tt1230002'}};
  const seasons=mergeSeasons([{Id:'l',IndexNumber:2},{Id:'extra',Name:'Extended'}],[{Id:'remote',IndexNumber:2},{Id:'s1',IndexNumber:1}]);
  const ep={ParentIndexNumber:2,IndexNumber:1};
  const episodes=mergeEpisodes([{...ep,Id:'l1'},{...ep,Id:'cut'}],[{...ep,Id:'r1'},{...ep,IndexNumber:2,Id:'r2'}]);
  return [!!matchingTitle(a,[b]),seasons.map(s=>s.Id),episodes.map(x=>[x.Id,!!x.disk,!!x.streamingOnly])]
 }),[false,['s1','l','extra'],[['l1',true,false],['cut',true,false],['r2',false,true]]]);
 await p.waitForSelector('.setupModes button:focus');await audit('00-setup');
 await p.click('[data-action="mode:stream"]');
 await p.getByText('482 319').waitFor();await p.screenshot({path:'dist/sign-in.png'});
 await audit('01-connect');
 await p.getByText('Use a password').click();await p.fill('[name=user]','test');await p.fill('[name=pw]','test');
 await p.click('button[type=submit]');await p.waitForSelector('.poster:focus');await p.waitForTimeout(350);
 await p.screenshot({path:'dist/home-test.png'});
 await audit('02-home');
 assert(await p.locator('.brand img').evaluate(img=>img.src.endsWith('/jellybrid.svg')&&img.naturalWidth>0));
 assert.equal(await p.locator('.fullPage').count(),0);
 assert.equal(await p.evaluate(()=>playerView(rows[0].items[0]).includes('id="expand"')),false);
 assert(await p.evaluate(()=>document.querySelector('.caption').getBoundingClientRect().bottom<document.querySelector('#row1 h2').getBoundingClientRect().top));
 const key=k=>p.keyboard.press(k);
 const value=selector=>p.locator(selector).evaluate(el=>el.value);
 const focused=async selector=>assert(await p.locator(selector+':focus').count(),selector+' should have focus');
 async function wheel(delta,selector){
  await p.mouse.wheel(0,delta);
  await p.waitForSelector(selector+':focus')
 }
 async function hover(selector){
  await p.hover(selector);
  await p.waitForSelector(selector+'.pointed');
 }
 async function spinning(selector){
  const ring=p.locator(selector+' .activityRing');
  await ring.waitFor();
  const first=await ring.evaluate(el=>getComputedStyle(el).transform);
  await p.waitForTimeout(125);
  assert.notEqual(await ring.evaluate(el=>getComputedStyle(el).transform),first);
  assert(await ring.evaluate(el=>{
   const box=el.getBoundingClientRect(),line=el.parentElement.getBoundingClientRect();
   return Math.abs(box.y+box.height/2-line.y-line.height/2)<1
  }));
 }
 await p.click('header [data-action=discover]');await p.waitForSelector('#discoverGrid .poster');
 assert.equal(discoveries.at(-1).get('SortBy'),'PopularityDay');
 await focused('[data-action="filter:kind"]');
 const selectFilter=async(k,label)=>{
  await p.click('[data-action="filter:'+k+'"]');
  await p.locator('.discoverMenu .trackList button').filter({hasText:new RegExp('^'+label+'$')}).click();
  await p.waitForSelector('#discoverGrid .poster')
 };
 await selectFilter('genre','Sci-Fi & Fantasy');
 assert.equal(discoveries.at(-1).get('Genres'),'Science Fiction|Fantasy');
 await selectFilter('genre','Action & Adventure');
 assert.equal(discoveries.at(-1).get('Genres'),'Action|Adventure');
 // Crossing a gap must not flash the focused option behind the pointer.
 await p.click('[data-action="filter:genre"]');
 const genre='.discoverMenu .trackList button',selectedGenre=genre+'[aria-pressed=true]';
 await p.waitForSelector(selectedGenre+':focus');
 const selectionStyle=()=>p.locator(selectedGenre).evaluate(el=>{
  const style=getComputedStyle(el);return [style.backgroundColor,style.color,style.boxShadow]
 });
 const firstGenre=genre+'[data-index="0"]',secondGenre=genre+'[data-index="1"]';
 await hover(firstGenre);
 const selectedStyle=await selectionStyle();
 assert.equal(selectedStyle[2],'none');
 const left=await p.locator(firstGenre).boundingBox(),right=await p.locator(secondGenre).boundingBox();
 assert(right.x>left.x+left.width);
 await p.mouse.move((left.x+left.width+right.x)/2,left.y+left.height/2);
 assert.equal(await p.locator('.pointed').count(),0);
 await focused(selectedGenre);
 assert.deepEqual(await selectionStyle(),selectedStyle,'selected genre flashed in the gap');
 await hover(secondGenre);
 await key('ArrowUp');
 assert.equal(await p.locator('.pointed').count(),0);
 assert(await p.locator('.discoverMenu :focus').evaluate(el=>getComputedStyle(el).boxShadow!=='none'));
 await key('Escape');
 await selectFilter('genre','All genres');
 await key('ArrowLeft');
 await key('Enter');await key('ArrowDown');await key('Enter');await p.waitForSelector('#discoverGrid .poster');
 assert.equal(discoveries.at(-1).get('IncludeItemTypes'),'Series');
 await key('ArrowRight');await key('Enter');await p.waitForSelector('.discoverMenu [data-index="0"]:focus');
 await key('ArrowRight');await key('Enter');await p.waitForSelector('#discoverGrid .poster');
 assert.equal(discoveries.at(-1).get('Genres'),'Action & Adventure');
 await key('ArrowRight');await key('Enter');await key('ArrowDown');await key('Enter');await p.waitForSelector('#discoverGrid .poster');
 assert.equal(discoveries.at(-1).get('ParentId'),'5');assert(!discoveries.at(-1).has('SortBy'));
 await key('ArrowDown');await focused('#tiles [data-n="0"]');
 for(let j=0;j<7;j++)await key('ArrowDown');
 await p.waitForSelector('#tiles [data-n="49"]:focus');
 assert.equal(discoveries.at(-1).get('StartIndex'),'48');
 await key('Enter');await p.waitForSelector('#season');await key('Escape');await p.waitForSelector('#tiles [data-n="49"]:focus');
 assert.equal(await p.locator('#tabs .picked').textContent(),'New');
 await p.click('[data-action="filter:genre"]');
 await p.locator('.discoverMenu button').filter({hasText:'Western'}).click();await p.waitForSelector('#discoverGrid .discoverEmpty');
 await key('Escape');await p.waitForSelector('#row0 .poster:focus');
 await p.evaluate(()=>{window.JELLYBRID_SERVERS.discover=true});
 await p.click('header [data-action=discover]');await p.waitForSelector('#discoverGrid .poster');
 await selectFilter('genre','War');await selectFilter('sort','Top rated');
 await p.waitForFunction(()=>gridRow().items.length===40);
 assert.deepEqual(liveQueries.filter(x=>x.sort==='CommunityRating'),[1,2].map(page=>({kind:'Movie',genre:'War',sort:'CommunityRating',page})));
 assert.match(await p.textContent('#gridCount'),/368/);
 await key('ArrowDown');await key('Enter');await p.waitForSelector('#favorite');
 assert.equal(await p.evaluate(()=>current.Id),'movie');
 await key('Escape');await p.waitForSelector('#tiles [data-n="0"]:focus');
 assert.equal(await p.textContent('[data-action="filter:genre"]'),'War');
 await key('Escape');await p.waitForSelector('#row0 .poster:focus');
 await p.evaluate(()=>{window.JELLYBRID_SERVERS.discover=false});
 console.log('PASS: Discover remote navigation, server genre filter, verified new shows, paging, title return and empty results');
 await hover('header [data-action=search]');
 await hover('#row0 .viewAll');
 await hover('#row0 [data-n="2"]');
 assert(await p.locator('#row0 [data-n="2"] .cover').evaluate(el=>getComputedStyle(el).boxShadow!=='none'));
 assert(await p.locator('#row0 [data-n="0"] .cover').evaluate(el=>getComputedStyle(el).boxShadow==='none'));
 await focused('#row0 [data-n="0"]');
 const cursorVisibility=visibility=>p.evaluate(visibility=>document.dispatchEvent(new CustomEvent('cursorStateChange',{detail:{visibility}})),visibility);
 const firstRing=()=>p.locator('#row0 [data-n="0"] .cover').evaluate(el=>getComputedStyle(el).boxShadow);
 await p.mouse.move(20,20);
 assert.equal(await firstRing(),'none');
 await cursorVisibility(false);
 assert.notEqual(await firstRing(),'none');
 await cursorVisibility(true);
 assert.equal(await firstRing(),'none');
 await hover('#row0 [data-n="2"]');
 await wheel(120,'#row1 [data-n="0"]');
 assert.equal(await p.locator('.pointed,body.usingCursor').count(),0);
 await p.mouse.move(20,20);
 await wheel(-120,'#row0 [data-n="0"]');
 await p.evaluate(()=>{
  const turn=()=>window.dispatchEvent(Object.assign(new Event('mousewheel',{cancelable:true}),{wheelDelta:-120}));
  turn();window.dispatchEvent(new WheelEvent('wheel',{deltaY:120,cancelable:true}))
 });
 await focused('#row1 [data-n="0"]');
 await wheel(-120,'#row0 [data-n="0"]');
 await key('ArrowLeft');await key('Enter');await p.waitForSelector('#tiles .poster:focus');
 await hover('#tabs [data-action="grid:1"]');
 await hover('#tiles [data-n="4"]');
 await wheel(120,'#tiles [data-n="7"]');await wheel(-120,'#tiles [data-n="0"]');
 await key('ArrowLeft');await focused('header [data-action=library][aria-current=page]');
 await key('ArrowRight');await focused('#tiles [data-n="0"]');
 for(let i=0;i<7;i++)await key('ArrowRight');
 await focused('#tiles [data-n="6"]');
 for(let i=0;i<6;i++)await key('ArrowLeft');
 await key('ArrowDown');await key('ArrowDown');await key('ArrowRight');await p.waitForTimeout(300);
 assert.equal(await p.locator('#tiles .poster:focus').getAttribute('data-n'),'15');
 await p.screenshot({path:'dist/grid-test.png'});
 await audit('03-grid');
 await key('Enter');await p.waitForSelector('#audio');
 await audit('04-title');
 await hover('#source');await hover('#audio');await hover('#sub');
 assert(await p.locator('#sub').evaluate(el=>getComputedStyle(el).backgroundColor==='rgb(165, 255, 235)'));
 assert.equal(await p.locator('.primaryPlay').evaluate(el=>getComputedStyle(el).boxShadow),'none');
 await focused('.primaryPlay');await key('ArrowUp');await focused('#favorite');await key('ArrowUp');await focused('.pageBack');
 assert.equal(await p.locator('.pointed').count(),0);
 assert(await p.locator('.pageBack').evaluate(el=>getComputedStyle(el).boxShadow!=='none'));
 await key('ArrowDown');await focused('.primaryPlay');await key('ArrowRight');await focused('#source');
 await key('ArrowDown');await focused('#audio');await key('Enter');await focused('[data-index="2"]');
 await audit('11-tracks');
 await key('Tab');assert(!await p.locator('[data-index="2"]:focus').count());
 await p.keyboard.press('Shift+Tab');await focused('[data-index="2"]');
 await wheel(-120,'.trackList [data-index="1"]');await wheel(120,'.trackList [data-index="2"]');
 await hover('#trackDialog [data-close]');
 await hover('.trackList [data-index="0"]');
 await key('ArrowUp');await key('Escape');await focused('#audio');assert.equal(await value('#audio'),'2');
 await key('ArrowDown');await focused('#sub');await key('ArrowLeft');await focused('.primaryPlay');
 assert.deepEqual(await p.evaluate(()=>{
  const item={Id:'fixture'},picture={Type:'Subtitle',DeliveryMethod:'Encode',Codec:'pgssub',Language:'eng',Index:3};
  const english={Type:'Audio',Index:1,Language:'eng',Codec:'truehd'};
  const hevc={Type:'Video',Codec:'hevc',BitDepth:10,VideoRangeType:'HDR10'};
  const src={Id:'clip',MediaStreams:[hevc,english,picture],DefaultSubtitleStreamIndex:3,
   TranscodingUrl:'/videos/fixture/master.m3u8?MediaSourceId=clip&VideoCodec=h264&AllowVideoStreamCopy=false&AudioCodec=copy&SubtitleStreamIndex=3&SubtitleMethod=Encode&MaxWidth=1920&VideoBitRate=16000000'};
  const q=new URL(trackUrl(item,src,'sid',1)).searchParams;
  const burn=new URL(trackUrl(item,src,'sid',1,3)).searchParams;
  const pgsonly=resolveTrack(src,picture,'Subtitle',{});
  const manual=resolveTrack(src,picture,'Subtitle',{},true);
  src.MediaStreams.push({Type:'Subtitle',Index:4,Codec:'vtt',Language:'eng',DeliveryMethod:'External'});
  const safe=resolveTrack(src,picture,'Subtitle',{});
  const check=fields=>videoFormat({MediaStreams:[{Type:'Video',Codec:'hevc',...fields}]}).hdr;
  const sdr={...src,MediaStreams:[{...hevc,VideoRangeType:'SDR'},english,picture]};
  return [q.get('VideoCodec'),q.get('AudioCodec'),q.get('AudioStreamIndex'),q.get('SubtitleStreamIndex'),
   q.has('SubtitleMethod')||q.has('MaxWidth')||q.has('VideoBitRate'),burn.get('VideoCodec'),burn.get('SubtitleMethod'),
   !!pgsonly,manual.Index,safe.Index,burnLabel(src,picture).includes('HDR'),
   check({BitDepth:10,Width:3840}),check({ColorTransfer:'smpte2084'}),check({ColorTransfer:'arib-std-b67'}),
   check({VideoRangeType:'DOVIWithHDR10'}),resolveTrack(sdr,picture,'Subtitle',{}).Index,
   new URL(trackUrl(item,sdr,'sid',1)).searchParams.get('VideoCodec')]
 }),['copy','aac','1','-1',false,'h264','Encode',false,3,4,true,false,true,true,true,3,'h264']);
 console.log('PASS: TV HDR video copy, TrueHD audio conversion, automatic text tracks and explicit image subtitles');
 await key('ArrowRight');await key('Enter');await p.waitForTimeout(220);
 assert.equal(await p.locator('#streamChecks .yes').count(),3);
 assert.equal(await p.textContent('#streamChecks h2'),'All 3 match');
 assert.deepEqual(await p.evaluate(()=>{
  const source={MediaStreams:[{Type:'Audio',Language:'rus'},{Type:'Subtitle',Language:'eng',Codec:'srt',IsForced:false}]};
  return [filterChecks(source,'1080p','4K',{AudioLanguagePreference:'ru',SubtitleMode:'OnlyForced'}).map(t=>t.ok),
   filterChecks(source,'1080p','All',{SubtitleMode:'None'}).map(t=>t.ok)]
 }),[[false,true,false],[true,false]]);
 await p.screenshot({path:'dist/match-test.png'});
 await audit('05-streams');
 const streamFocus=await p.evaluate(()=>document.activeElement.dataset.stream);
 await key('Tab');assert.notEqual(await p.evaluate(()=>document.activeElement.dataset.stream),streamFocus);
 await p.keyboard.press('Shift+Tab');assert.equal(await p.evaluate(()=>document.activeElement.dataset.stream),streamFocus);
 await wheel(120,'[data-stream="1"]');await wheel(-120,'[data-stream="0"]');
 await key('ArrowDown');
 assert.equal(await p.locator('#streamChecks .unknown').count(),2);
 await key('ArrowDown');assert.equal(await p.locator('#streamChecks .no').count(),2);
 let releaseCheck;
 holdCheck=new Promise(resolve=>{releaseCheck=resolve});
 await hover('#qualities [data-filter="1"]');
 await hover('#streamList [data-stream="1"]');
 await focused('#streamList [data-stream="1"]');
 await spinning('#streamChecks');
 await p.screenshot({path:'dist/checking-tracks.png'});
 releaseCheck();holdCheck=null;
 await p.waitForFunction(()=>document.querySelectorAll('#streamChecks .yes').length===3);
 assert.deepEqual(checks,['source1']);
 await key('ArrowDown');await key('ArrowDown');
 await p.waitForFunction(()=>document.querySelector('#streamChecks p').textContent.includes('exact release'));
 assert.equal(await p.locator('#streamChecks .unknown').count(),2);
 await key('ArrowUp');await key('ArrowUp');
 assert.equal(await p.locator('#streamChecks .yes').count(),3);
 assert.deepEqual(checks,['source1','source3']);
 console.log('PASS: delayed metadata check, cached result, fallback isolation');
 assert.equal(await p.locator('#streamList button').count(),5);
 await p.screenshot({path:'dist/streams-test.png'});
 await p.focus('#streams [data-close]');await key('Shift+Tab');
 await focused('#streamList button:last-child');await key('Tab');await focused('#streams [data-close]');
 assert(await p.locator('header').evaluate(el=>el.hasAttribute('inert')));
 await key('ArrowRight');await key('ArrowRight');
 assert.equal(await p.locator('#streamList button:focus').getAttribute('data-stream'),'19');
 await key('Escape');await focused('#source');assert.equal(await value('#audio'),'2');
 await key('Enter');await key('PageDown');await key('ArrowDown');await key('Enter');
 assert((await p.textContent('#source')).includes('Stream 7 of 27'));assert.equal(await p.locator('#audio').count(),0);
 await key('Enter');await key('PageUp');await key('ArrowUp');await key('Enter');
 assert.equal(await value('#audio'),'2');await key('Escape');
 console.log('PASS: stream filtering, paging, cancel, source selection and track refresh');
 assert.equal(await p.locator('#tiles .poster:focus').getAttribute('data-n'),'15');
 await key('ArrowUp');await key('ArrowUp');await key('ArrowUp');await key('ArrowRight');await key('Enter');
 await p.waitForSelector('#tiles .poster:focus');assert.equal(await p.locator('#tabs .picked').textContent(),'Trending Shows');
 await key('Escape');await key('ArrowUp');
 await p.locator('header button').last().click();await audit('06-account');
 await wheel(120,'[data-action=subtitleSettings]');await key('Enter');
 await focused('[data-pref=color]');await key('ArrowRight');
 await wheel(120,'[data-pref=size]');await key('ArrowRight');
 await p.click('[data-pref=position] [data-step="1"]');
 await p.click('[data-pref=background] [data-step="-1"]');
 await p.click('[data-pref=edge] [data-step="1"]');await key('ArrowRight');
 await hover('[data-pref=weight]');await key('ArrowDown');await key('ArrowRight');
 await audit('13-appearance');
 assert(await p.locator('.styleHint').evaluate(el=>el.getBoundingClientRect().bottom<innerHeight));
 await key('Escape');await focused('[data-action=subtitleSettings]');
 assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('captions:a'))),
  {color:'Yellow',size:'115%',position:'Raised',background:'50%',edge:'Outline',weight:'Bold'});
 await p.evaluate(()=>profileStyles.clear());
 assert.equal(await p.evaluate(()=>{auth.user='b';const color=captionStyle().color;auth.user='a';return color}),'White');
 await key('ArrowDown');await focused('[data-action=refresh]');await key('ArrowDown');await focused('[data-action=setup]');await key('ArrowDown');await focused('[data-action=askLogout]');await key('Enter');await focused('[data-action=cancelLogout]');
 await audit('12-confirm');
 await key('Escape');await focused('[data-action=askLogout]');await key('ArrowUp');await key('ArrowUp');await focused('[data-action=refresh]');await key('Enter');await p.waitForSelector('.poster:focus');
 for(let i=0;i<16;i++)await key('ArrowRight');
 assert.equal(await p.locator('.poster:focus').getAttribute('data-n'),'16');
 await key('ArrowDown');await key('Enter');await p.waitForSelector('#season');await p.waitForSelector('.choice');
 await audit('07-series');
 await key('ArrowDown');await key('Enter');await p.waitForSelector('#audio');
 assert.equal(await value('#audio'),'2');assert.equal(await value('#sub'),'3');
 let releasePlay;
 holdPlay=new Promise(resolve=>{releasePlay=resolve});
 await key('Enter');await spinning('#opening');
 assert(await p.locator('#opening').evaluate(el=>Math.abs(el.getBoundingClientRect().left+el.offsetWidth/2-innerWidth/2)<1));
 await p.screenshot({path:'dist/opening-stream.png'});
 releasePlay();holdPlay=null;
 await p.waitForSelector('video');await p.waitForTimeout(150);assert.equal(await p.locator('#opening').count(),0);
 if(fs.existsSync('dist/clip.mp4')){
  await p.waitForFunction(()=>document.querySelector('video').currentTime>0);
  await p.waitForSelector('#captions:visible');
  assert.deepEqual(await p.evaluate(()=>[player.sub,player.desiredSub.Index,player.cueIndex.length]),[8,8,1865]);
  assert.deepEqual(network.filter(r=>r.path.endsWith('/Stream.vtt')).map(r=>r.path),['/Videos/movie/partial/Stream.vtt','/Videos/movie/full/Stream.vtt']);
  assert(await p.locator('video').evaluate(v=>v.dataset.request.includes('master.m3u8')&&v.currentSrc.includes('AudioStreamIndex=7')&&v.currentSrc.includes('MediaSourceId=replacement')&&v.currentSrc.includes('VideoCodec=copy')));
  assert.match(await p.textContent('#format'),/Video copy/);
  assert(!await p.locator('video').evaluate(v=>/SubtitleMethod|TranscodeReasons/.test(v.dataset.request)));
  assert.equal(await p.locator('#captions:visible').textContent(),'Subtitle test');
  assert(await p.locator('#captions').evaluate(el=>{
   const s=getComputedStyle(el);
   return s.color==='rgb(255, 227, 77)'&&s.backgroundColor==='rgba(0, 0, 0, 0.5)'&&s.fontWeight==='700'&&s.textShadow!=='none'
  }));
  for(const control of ['#prev','#next'])assert(await p.locator(control+' svg').evaluate(svg=>{
   const box=svg.getBBox(),r=svg.getBoundingClientRect(),b=svg.parentNode.getBoundingClientRect();
   return box.y>1&&box.y+box.height<23&&Math.abs(r.x+r.width/2-b.x-b.width/2)<1&&Math.abs(r.y+r.height/2-b.y-b.height/2)<1
  }));
  await key('Space');await p.waitForSelector('#toggle[aria-label=Play]');
  for(const control of ['#prev','#next','#sound','#subs','#leave','#toggle']){
   await hover(control);await p.waitForTimeout(170);
   assert(await p.locator(control).evaluate(el=>getComputedStyle(el).backgroundColor==='rgb(118, 244, 213)'),control);
  }
  await hover('#next');await p.waitForTimeout(180);await p.screenshot({path:'dist/seek-hover.png'});
  await p.mouse.move(5,5);
  for(const control of ['#prev','#next'])assert(await p.locator(control).evaluate(el=>{
   const style=getComputedStyle(el);return style.borderTopWidth==='0px'&&style.outlineStyle==='none'&&style.boxShadow==='none'
  }));
  console.log('PASS: pointer previews, hover fills, borderless skip controls and animated load states');
  await key('ArrowRight');await key('ArrowRight');assert((await p.textContent('#bubble')).includes('+00:20'));
  await key('Escape');assert(await p.locator('video').evaluate(v=>v.currentTime<5));
  await key('ArrowRight');await key('Enter');
  assert(await p.locator('video').evaluate(v=>v.currentTime>=10&&v.currentTime<15));
  const box=await p.locator('#seek').boundingBox();
  await p.mouse.move(box.x+8,box.y+10);await p.mouse.down();await p.mouse.move(box.x+box.width*.6,box.y+8);
  await p.screenshot({path:'dist/seek-test.png'});await p.mouse.up();
  assert(await p.locator('video').evaluate(v=>Math.abs(v.currentTime-72)<1));
  await p.screenshot({path:'dist/player-test.png'});
  await audit('08-player');
  await key('ArrowUp');await focused('#toggle');await key('ArrowUp');await focused('#leave');
  await key('ArrowDown');await focused('#toggle');await key('ArrowLeft');await focused('#prev');
  assert.equal(await p.locator('#prev').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
  await hover('#next');await p.waitForTimeout(180);
  await focused('#prev');
  assert.equal(await p.locator('#prev').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  await key('ArrowRight');await key('ArrowDown');await focused('#seek');
  await key('ArrowDown');await key('ArrowRight');await key('Enter');
  await p.waitForSelector('#picker');await audit('14-subtitles');
  assert.match(await p.textContent('[data-track="9"]'),/Track 1.*60 cues/);
  assert.match(await p.textContent('[data-track="8"].selected'),/Track 2.*1\D?865 cues/);
  await wheel(-120,'[data-track="9"]');await key('Enter');
  await p.waitForFunction(()=>player.sub===9&&player.cueIndex.length===60&&document.querySelector('#captions').hidden);
  await key('Enter');await focused('[data-track="9"]');await key('ArrowDown');await key('Enter');
  await p.waitForFunction(()=>player.sub===8&&!document.querySelector('#captions').hidden);
  await key('Enter');await focused('[data-track="8"]');await wheel(-120,'[data-track="9"]');
  console.log('PASS: sparse English default, automatic full text, numbered tracks and manual override');
  await wheel(-120,'[data-track="-1"]');await wheel(-120,'#editTiming');
  await key('ArrowUp');await focused('#editStyle');await key('Enter');
  await p.click('[data-pref=position] [data-step="-1"]');
  await p.click('[data-pref=position] [data-step="-1"]');
  assert.equal(await p.getAttribute('#cinema','data-position'),'Top');
  await audit('15-style-player');
  await p.click('[data-reset]');await p.click('[data-done]');await focused('#editStyle');
  assert.equal(await p.getAttribute('#cinema','data-position'),'Bottom');
  assert.equal(await p.locator('#captions').evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
  await key('ArrowDown');await key('Enter');await focused('[data-shift]');
  assert.equal(await p.locator('[data-shift]').count(),2);
  const jumpTo=async t=>p.locator('video').evaluate((v,t)=>new Promise(resolve=>{
   v.addEventListener('seeked',()=>resolve(),{once:true});v.currentTime=t
  }),t);
  await jumpTo(72);
  await key('ArrowLeft');assert.equal(await p.textContent('#captions'),'Next line');
  await key('ArrowRight');assert.equal(await p.textContent('#captions'),'Subtitle test');
  await key('ArrowRight');await jumpTo(72.1);assert.equal(await p.textContent('#captions'),'Subtitle test');
  await jumpTo(72.7);assert.equal(await p.textContent('#captions'),'Next line\nOverlap');
  await p.click('[data-shift] [data-step="-1"]');
  assert.equal(await p.textContent('.delayTitle strong'),'0.0 s');
  await p.click('[data-shift] [data-step="1"]');
  assert.equal(await p.textContent('.delayTitle strong'),'+0.1 s later');
  for(let i=0;i<10;i++)await key('ArrowLeft');
  assert.equal(await p.textContent('.delayTitle strong'),'−0.9 s earlier');
  await audit('16-delay');await key('Escape');await focused('#editTiming');
  await key('Enter');assert.equal(await p.textContent('.delayTitle strong'),'−0.9 s earlier');
  await jumpTo(70.85);await key('Space');
  await p.waitForFunction(()=>document.querySelector('#captions').textContent==='Next line');
  await key('Space');
  assert(await p.locator('video').evaluate(v=>v.paused&&v.currentTime>=71.14&&v.currentTime<72));
  await p.click('[data-reset]');await jumpTo(72);
  await p.click('[data-done]');await wheel(120,'[data-track="-1"]');await key('Enter');
  console.log('PASS: profile styles, in-player preview, earlier/later cues, overlap, seek and reset');
  await p.waitForFunction(()=>!player.cueIndex&&player.sub===-1&&document.querySelector('#captions').hidden);
  assert(await p.evaluate(async()=>{
   const pending=setCaption(player,player.streams.find(t=>t.Index===8));
   await setCaption(player,null);await pending;
   return !player.cueIndex&&!player.desiredSub&&player.sub===-1&&document.querySelector('#captions').hidden
  }));
  await key('Enter');await key('ArrowDown');await key('ArrowDown');await key('Enter');
  await p.waitForFunction(()=>player.sub===8&&player.cueIndex?.length===1865);
  await key('ArrowLeft');await key('Enter');await p.waitForSelector('#picker');
  await p.screenshot({path:'dist/audio-test.png'});await key('ArrowUp');await key('ArrowUp');await key('Enter');
  await p.waitForFunction(()=>document.querySelector('video').currentSrc.includes('AudioStreamIndex=5')&&document.querySelector('video').currentTime>71);
  await key('Enter');await key('ArrowDown');await key('ArrowDown');await key('Enter');
  await p.waitForFunction(()=>document.querySelector('video').currentSrc.includes('AudioStreamIndex=7')&&document.querySelector('video').currentTime>71);
  assert.equal(await p.locator('#captions:visible').textContent(),'Subtitle test');
  await key('Space');await p.waitForSelector('#toggle[aria-label=Pause]');
  console.log('PASS: real video, play state, preview, cancel, seek, drag, captions, audio fallback and position');
  const failedAt=await p.evaluate(()=>{
   const v=player.video;v.dataset.broken='true';v.dispatchEvent(new Event('error'));return player.last
  });
  assert(failedAt>70);await focused('[data-retry]');await audit('24-playback-failed');
  differentRelease=true;await key('Enter');
  await p.waitForSelector('#failureMessage:has-text("no longer available")');
  assert(await p.evaluate(()=>player.failed&&player.video.dataset.broken));
  differentRelease=false;await key('Space');
  await p.waitForFunction(t=>player?.started&&!player.failed&&!player.video.dataset.broken&&player.video.currentTime>=t-.3,failedAt);
  await p.waitForSelector('#captions:visible');
  assert.deepEqual(await p.evaluate(()=>[player.source.Id,player.audio,player.sub]),['replacement',7,8]);
  assert(await p.evaluate(t=>player.video.currentTime<t+5,failedAt));
  console.log('PASS: failed playback refuses a replacement and reopens the chosen version, position and tracks');
 }
 await key('Escape');await p.waitForSelector('#audio');await key('Escape');await p.waitForSelector('.choice:focus');await key('Escape');await p.waitForSelector('.poster:focus');
 if(fs.existsSync('dist/clip.mp4')){
  await p.waitForSelector('#row0 .remaining');assert((await p.textContent('#row0 h2')).includes('Continue Watching'));
  assert.deepEqual(await p.evaluate(()=>{
   const custom={Type:'Episode',Name:'Prologue',SeriesName:'Community cut',Id:'custom'};
   return [poster(custom,0,0).querySelector('.cardMeta').textContent,caption(custom),
    caption({...custom,IndexNumber:2}),caption({...custom,ParentIndexNumber:0,IndexNumber:1})]
  }),['Prologue','Prologue','E2  ·  Prologue','S0 E1  ·  Prologue']);
  assert.equal(await p.textContent('#row0 .remaining'),'1 min left');
  await key('Enter');await p.waitForSelector('[data-action=resume]:focus');
  await audit('09-resume');
  assert.equal(await p.textContent('[data-action=play]'),'Start over');
  await key('ArrowDown');await focused('.restart');await key('ArrowUp');await focused('.primaryPlay');
  await key('ArrowDown');await key('ArrowDown');await focused('.removeResume');await key('Enter');
  await focused('#trackDialog [data-close]');await audit('17-remove');
  await key('Escape');await focused('.removeResume');assert.equal(removals.length,0);
  await key('Enter');await key('ArrowDown');await key('Enter');
  await p.getByText('Retry',{exact:true}).waitFor();await key('Escape');
  assert(stopped>0);await key('ArrowUp');await key('ArrowUp');await focused('.primaryPlay');
  await key('ArrowRight');await focused('#source');await key('ArrowDown');await key('Enter');
  await key('ArrowUp');await key('ArrowUp');await key('Enter');assert.equal(await value('#audio'),'0');
  await key('ArrowDown');await key('Enter');await key('ArrowUp');await key('Enter');assert.equal(await value('#sub'),'-1');
  await key('ArrowLeft');await focused('[data-action=resume]');await key('Enter');await p.waitForFunction(()=>document.querySelector('video')?.currentTime>71);assert(progress);
  assert(await p.evaluate(()=>!player.cueIndex&&!player.desiredSub&&player.sub===-1&&document.querySelector('#captions').hidden));
  await p.evaluate(()=>{player.streams=player.streams.filter(t=>t.Type!=='Subtitle')});
  await p.click('#subs');await p.waitForSelector('#picker p');
  assert((await p.textContent('#picker')).includes('No captions delivered'));
  await key('Escape');
  await p.locator('video').evaluate(v=>v.addTextTrack('subtitles','TV English','en').mode='disabled');
  await p.click('#subs');await p.click('[data-track="-2"]');
  assert.equal(await p.locator('video').evaluate(v=>v.textTracks[0].mode),'showing');
  await p.click('#subs');assert.equal(await p.locator('#editTiming').count(),0);await key('Escape');
  console.log('PASS: no delivered captions message and native TV track selection');
  await key('Escape');await p.waitForSelector('#audio');
  await p.click('.removeResume');await key('ArrowDown');await key('Enter');
  await p.waitForSelector('[data-action=play]:focus');assert.equal(await p.locator('.removeResume').count(),0);
  assert.deepEqual(removals,[{PlaybackPositionTicks:0},{PlaybackPositionTicks:0}]);
  await key('Escape');await p.waitForSelector('#row0 .poster:focus');
  assert(!(await p.textContent('#row0 h2')).includes('Continue Watching'));
  stopped=51e7;noSources=true;await p.click('header [data-action=home]');await p.waitForSelector('#row1 .poster:focus');
  await wheel(-120,'#row0 .poster');await p.waitForSelector('#row0 .remaining');
  await key('Enter');await p.waitForSelector('[data-action=retry]:focus');await key('ArrowDown');await focused('.removeResume');
  await key('Enter');await key('ArrowDown');await key('Enter');await p.waitForSelector('[data-action=retry]:focus');
  assert.equal(stopped,0);noSources=false;await key('Escape');await p.waitForSelector('.poster:focus');
  console.log('PASS: removal cancellation, retry, clear position only, unavailable stream and shelf refresh');
  console.log('PASS: Continue Watching, episode context, remaining time, resume from saved position')
 }
 await p.click('[data-action=search]');await p.fill('#find input','winter');await key('Enter');await p.waitForSelector('.choice');
 await audit('10-search');
 assert.match(await p.textContent('#results .resultMeta'),/2026.*Movie/);
 assert.equal(await p.textContent('#results .resultSource'),'Stream');
 await p.waitForSelector('#results .cover:not(.pending) img');
 await p.screenshot({path:'dist/search-posters.png'});
 await wheel(120,'[data-action="item:6"]');await wheel(-120,'[data-action="item:0"]');
 await key('ArrowRight');await key('ArrowRight');await focused('[data-action="item:2"]');await key('Enter');
 await p.waitForSelector('.primaryPlay:focus');await key('ArrowUp');await key('ArrowUp');await key('Enter');
 await p.waitForSelector('[data-action="item:2"]:focus');await key('ArrowUp');await focused('#find input');
 await key('ArrowDown');await focused('[data-action="item:0"]');
 await key('Enter');await p.waitForSelector('.primaryPlay:focus');
 await p.evaluate(()=>{
  $('.page h1').textContent='A very long movie title with several parts and a subtitle longer than the width of the screen';
  $('.desc').textContent='An unusually long description. '.repeat(24);
  $('#audio strong').textContent='A very long track name '.repeat(15)
 });
 await key('ArrowRight');await key('ArrowDown');await key('ArrowDown');await focused('#sub');
 assert(await p.evaluate(()=>$('#sub').getBoundingClientRect().bottom<innerHeight&&$('.settings').getBoundingClientRect().right<innerWidth));
 await key('Escape');await p.waitForSelector('.choice:focus');
 await key('Enter');await p.waitForSelector('.primaryPlay:focus');await key('ArrowUp');await focused('#favorite');
 failSave=true;await key('Enter');await p.waitForSelector('#favorite:not([aria-busy])');assert.equal(favorites.size,0);
 failSave=false;await key('Enter');await p.waitForSelector('#favorite[aria-pressed=true]');await audit('18-favorite-movie');
 await p.click('header [data-action=home]');await p.waitForSelector('#row0 .poster:focus');
 await key('ArrowDown');await key('Enter');await p.waitForSelector('#season:focus');await key('ArrowUp');await focused('#favorite');
 await key('Enter');await p.waitForSelector('#favorite[aria-pressed=true]');
 await p.click('header [data-action=favorites]');await p.waitForSelector('#favoritesGrid .poster:focus');
 assert.equal(await p.locator('#tiles .savedHeart').count(),2);await audit('19-favorites');
 await p.click('[data-action="favorites:Series"]');await p.waitForSelector('#tiles .poster:focus');
 assert.equal(await p.locator('#tiles .poster').count(),1);
 await key('Enter');await p.waitForSelector('#season:focus');await p.click('#favorite');await p.waitForSelector('#favorite[aria-pressed=false]');
 await key('Escape');await p.waitForSelector('#favoritesGrid #tiles p');assert.deepEqual([...favorites],['movie']);
 console.log('PASS: movie and series hearts, failed save, profile Favorites, filtering, unsave and empty state');
 checkLibrary=true;
 assert(network.every(x=>x.port==='8097'));
 await p.evaluate(()=>localStorage.removeItem('libraryMode'));await p.reload();
 await p.waitForSelector('.setupModes button:focus');
 assert((await p.textContent('.connected')).includes('Remux connected'));
 await audit('23-migration');await key('Enter');
 await p.getByText('Connect Jellyfin').waitFor();await audit('22-link');
 await p.waitForSelector('#row0 .poster:focus',{timeout:8000});
 await key('ArrowDown');await key('Enter');await p.waitForSelector('.episode');
 assert.deepEqual(await p.locator('.episode small').allTextContents(),['Local file','Streaming only']);
 await audit('20-episodes');
 await key('ArrowDown');await key('Enter');await p.waitForSelector('.primaryPlay:focus');
 assert.equal(await p.textContent('#source small'),'Local file');assert.deepEqual(sourceRequests,['8096']);
 assert.equal(await p.locator('button#source').count(),0);
 await key('ArrowRight');await focused('#sourceMode [aria-pressed=true]');await key('ArrowDown');await focused('#audio');await key('ArrowLeft');await focused('.primaryPlay');
 await audit('21-local');
 fileUnavailable=true;await key('Enter');await p.getByText(/Local file unavailable/).waitFor();
 assert.equal(await p.locator('video').count(),0);
 await key('ArrowRight');await key('ArrowRight');await focused('[data-action="version:stream"]');await key('Enter');
 await p.waitForSelector('[data-action="version:stream"][aria-pressed=true]');await focused('.primaryPlay');
 assert.match(await p.textContent('#source small'),/Stream 1 of/);
 assert.equal(await p.evaluate(()=>current.Id),'episode');
 assert.deepEqual(sourceRequests,['8096','8096','8097']);
 fileUnavailable=false;
 await key('ArrowRight');await key('ArrowLeft');await key('Enter');await p.waitForSelector('#source.diskFile');
 assert.equal(await p.evaluate(()=>current.Id),'diskepisode');
 assert.deepEqual(await p.evaluate(()=>{
  const source=(name,lang)=>({Name:name,MediaStreams:[{Type:'Audio',Language:lang,Codec:'aac'}]});
  const prior=source('1080p WEB-DL','eng');
  return [continuationIndex(prior,[source('4K UHD','eng'),source('1080p WEB-DL','eng')],{}),
   continuationIndex(prior,[source('1080p WEB-DL','rus'),source('4K UHD','eng')],{}),
   continuationIndex(prior,[source('1080p','eng'),source('1080p','eng')],{})]
 }),[1,1,0]);
 if(fs.existsSync('dist/clip.mp4')){
  const finish=async()=>{
   await p.click('.primaryPlay');await p.waitForFunction(()=>player&&player.next&&player.video.currentTime>0);
   await p.evaluate(()=>{player.video.currentTime=player.video.duration-.2})
  };
  await p.click('.autoPref');await finish();await p.waitForSelector('#source.diskFile');
  assert.equal(await p.locator('#playNext').count(),0);assert.equal(await p.evaluate(()=>current.Id),'diskepisode');
  await p.click('.autoPref');await finish();await p.waitForSelector('#playNext:focus');
  await key('ArrowRight');await focused('#chooseNext');await key('ArrowRight');await focused('#cancelNext');
  await key('Enter');await p.waitForSelector('#source.diskFile');
  assert.equal(await p.evaluate(()=>current.Id),'diskepisode');
  await finish();await p.waitForSelector('#chooseNext');await p.click('#chooseNext');await p.waitForSelector('#streams');
  assert.equal(await p.evaluate(()=>current.Id),'stream-episode');
  await key('Escape');await key('Escape');await p.waitForSelector('.choice:focus');await p.click('.episode');await p.waitForSelector('#source.diskFile');
  const count=()=>network.filter(x=>x.path==='/Items/stream-episode/PlaybackInfo').length;
  const initial=count();
  await finish();await p.waitForSelector('#playNext:focus');
  await p.waitForTimeout(350);await p.screenshot({path:'dist/next-episode.png'});
  assert.match(await p.textContent('#playNext'),/Play next.*[78]s/);
  assert.equal(count(),initial+1);
  await p.waitForFunction(()=>player&&player.item.Id==='stream-episode'&&player.video.currentTime>0,null,{timeout:15000});
  assert.equal(count(),initial+2);
  assert.equal(await p.locator('#streams').count(),0);
  await key('Escape');await p.waitForSelector('.primaryPlay');
  await p.evaluate(()=>pendingStop);stopped=0;
  console.log('PASS: autoplay off, cancel, manual stream override and timed local-to-Remux continuation without a picker')
 }
 await key('Escape');await p.waitForSelector('.choice:focus');await key('ArrowDown');await key('Enter');
 await p.waitForSelector('.primaryPlay:focus');assert.equal(await p.textContent('.primaryPlay'),'Choose stream');
 assert.equal(await p.locator('#sourceMode').count(),0);
 await key('Enter');await p.waitForSelector('#streams');await key('ArrowDown');await key('Enter');
 assert.equal(await p.textContent('.primaryPlay'),'Play');
 console.log('PASS: explicit local source, no silent stream replacement, episode availability, manual streaming');
 await p.click('header [data-action=home]');await p.waitForSelector('#row1 .poster:focus');await key('ArrowUp');await focused('#row0 .poster');await key('Enter');
 await p.waitForSelector('#source.diskFile');
 assert.equal(await p.evaluate(()=>current.Id),'diskmovie');
 assert.deepEqual(await p.evaluate(()=>{
  const media={Id:'test',local:true,MediaStreams:[{Type:'Video',Codec:'hevc',Width:3840,VideoRangeType:'HDR10'},
   {Type:'Audio',Codec:'ac3',Language:'eng',Index:1},{Type:'Audio',Codec:'truehd',Language:'eng',Index:2}]};
  const direct=new URL(trackUrl(current,media,'test',1)),convert=new URL(trackUrl(current,media,'test',2));
  const variant=localHevcVariant(direct.href,'#EXTM3U\n#EXT-X-STREAM-INF:CODECS="avc1.42,mp4a"\nmain.m3u8?VideoCodec=h264\n#EXT-X-STREAM-INF:CODECS="hvc1.2.4.L153.B0,ac-3"\nmain.m3u8?VideoCodec=hevc&AudioStreamIndex=1');
  const invalid=localHevcVariant(direct.href,'#EXTM3U\n#EXT-X-STREAM-INF:CODECS="hvc1.2"\nhttps://invalid.test/main.m3u8?VideoCodec=hevc');
  const audio=q=>[q.get('VideoCodec'),q.get('VideoBitrate'),q.get('AudioCodec'),q.get('AudioStreamIndex')];
  return [audio(direct.searchParams),audio(convert.searchParams),new URL(variant).searchParams.get('ApiKey'),!invalid]
 }),[['hevc','119360000','ac3','1'],['hevc','119360000','aac','2'],'jf-token',true]);
 assert.equal(await p.evaluate(()=>preferredTrack([
  {Type:'Subtitle',Codec:'subrip',Index:3,Language:'eng',IsDefault:true},
  {Type:'Subtitle',Codec:'webvtt',Index:4,Language:'eng',IsExternal:true}
 ],{},true,3,true).Index),4);
 console.log('PASS: local 4K HEVC playlist, video budget, English AC3, TrueHD audio conversion and external subtitle preference');
 await p.evaluate(()=>window.JELLYBRID_SERVERS.downloads=true);
 assert.equal(await p.locator('.saveRelease').count(),0);
 await p.screenshot({path:'dist/source-local.png'});
 await p.click('[data-action="version:stream"]');await p.waitForSelector('button#source');
 assert.equal(await p.evaluate(()=>current.Id),'movie');
 await p.screenshot({path:'dist/source-stream.png'});
 await p.click('button#source');await key('ArrowDown');await key('Enter');
 const selected=await p.textContent('#source small');
 await p.click('.saveRelease');await p.waitForSelector('[data-confirm]:focus');
 assert.match(await p.textContent('.downloadRelease'),/Winter.Tide.2026/);assert(!download);
 await p.waitForTimeout(300);
 await p.screenshot({path:'dist/download-release.png'});
 await key('Enter');await p.waitForSelector('.downloadJob progress');
 assert.match(await p.textContent('.downloadJob'),/25%.*50.0 MB\/s.*02:00 left/);
 await p.screenshot({path:'dist/download-progress.png'});
 await key('Escape');await focused('.saveRelease');
 await p.click('header [data-action=account]');await p.click('[data-action=downloads]');
 await p.waitForSelector('.downloadJob progress');await key('ArrowDown');await focused('[data-op=cancel]');await key('Enter');
 await focused('[data-list]');assert.match(await p.textContent('#downloadBody'),/Winter Tide .*2160p/);
 await key('Enter');await p.waitForSelector('[data-op=cancel]:focus');await key('Enter');
 await focused('[data-list]');await key('ArrowDown');await key('Enter');await p.waitForSelector('.downloadJob.cancelled');
 moreJobs=[{id:'waiting',title:'Oldest',status:'queued'},{id:'last',title:'Most recent',status:'queued'},{id:'err',status:'failed'}];
 await p.click('[data-clear]');await focused('[data-list]');await key('ArrowDown');await key('Enter');
 await p.waitForSelector('[data-op=next]');assert.equal(await p.locator('.downloadJob').count(),2);
 await p.click('[data-op=next]');await p.waitForSelector('[data-job="waiting"][data-op="next"]');
 assert.equal(await p.locator('.downloadJob strong').first().textContent(),'Most recent');
 await focused('.downloadJob[data-row="last"]');
 assert.match(await p.textContent('#downloadStatus'),/Most recent.*up next/i);
 moreJobs=[];
 await key('Escape');await key('Escape');await p.waitForSelector('button#source');
 await p.click('[data-action="version:local"]');await p.waitForSelector('#source.diskFile');
 await p.click('[data-action="version:stream"]');await p.waitForSelector('button#source');
 assert.equal(await p.textContent('#source small'),selected);
 await p.click('[data-action="version:local"]');await p.waitForSelector('#source.diskFile');
 assert.deepEqual(await p.evaluate(()=>[current.Id,current.disk]),['diskmovie',true]);
 if(fs.existsSync('dist/clip.mp4')){
  await key('Enter');await p.waitForFunction(()=>document.querySelector('video')?.currentTime>0);
  const hls=new URL(await p.locator('video').getAttribute('data-request'));
  assert.equal(hls.port,'8096');assert.equal(hls.pathname,'/videos/diskmovie/main.m3u8');assert.equal(hls.searchParams.get('VideoCodec'),'hevc');
  assert.deepEqual(hls.searchParams.getAll('ApiKey'),['jf-token']);assert(!hls.searchParams.has('api_key'));
  await p.click('#subs');await p.click('#findSubs');await p.waitForSelector('[data-track="-10000"]');
  assert.equal(await p.locator('#picker [data-track]').count(),7);
  await key('ArrowDown');await focused('[data-track="-10001"]');await key('ArrowUp');
  await key('Enter');await p.waitForSelector('#captions:visible');
  assert(await p.evaluate(()=>player.item.disk&&player.desiredSub.online&&player.video.dataset.request.includes(':8096/')));
  assert(network.some(x=>x.port==='8097'&&x.path.endsWith('/42/0/Stream.vtt')&&!x.wrong));
  await p.click('#subs');await p.waitForSelector('#editTiming');
  assert(await p.evaluate(()=>$('#optionsList').clientHeight>40&&$('#picker').scrollHeight<=$('#picker').clientHeight+1));
  await key('Escape');await key('Escape');await p.waitForSelector('#source.diskFile');
  console.log('PASS: local playback stays on Jellyfin while six online subtitle choices use Remux and remain keyboard accessible')
 }
 await p.evaluate(()=>openCard({...current,Id:'movie',disk:false,UserData:{PlaybackPositionTicks:32e7}}));
 await p.waitForSelector('[data-action="version:stream"][aria-pressed=true]');assert.equal(await p.textContent('.primaryPlay'),'Resume');
 await p.click('[data-action="version:local"]');await p.waitForSelector('#source.diskFile');
 assert.equal(await p.textContent('.primaryPlay'),'Play');
 noSources=true;await p.click('[data-action="version:stream"]');await p.waitForSelector('[data-action=retry]:focus');
 noSources=false;await key('ArrowDown');await key('ArrowDown');await focused('[data-action="version:stream"]');
 await key('ArrowLeft');await key('Enter');await p.waitForSelector('#source.diskFile');
 console.log('PASS: local and stream switch for movies and episodes, keyboard, cursor and independent source selection');
 await p.click('header [data-action=account]');await p.click('[data-action=setup]');
 assert(network.every(x=>!x.wrong));
 await p.waitForSelector('header [data-action=account][aria-current=page]');
 assert.equal(await p.textContent('.setupModes [aria-current] strong'),'Both · Current');await audit('25-change-library');
 network.length=0;await p.click('[data-action="mode:local"]');await p.waitForSelector('#row0 .poster:focus');
 await key('ArrowDown');await key('ArrowRight');await key('Enter');await p.waitForSelector('#season');await p.waitForSelector('.episode');
 assert.equal(await p.textContent('h1'),'Winter Tide Recut');await p.click('#favorite');await p.waitForSelector('#favorite[aria-pressed=true]');
 assert(localHearts.has('custom'));await p.click('.episode');await p.waitForSelector('.primaryPlay:focus');await key('Enter');
 await p.waitForSelector('video');
 if(fs.existsSync('dist/clip.mp4'))await p.waitForFunction(()=>document.querySelector('video').currentTime>0);
 assert.equal(await p.locator('#sourceMode').count(),0);
 assert(await p.locator('video').evaluate(v=>v.src.includes(':8096/Videos/diskepisode/stream?')&&v.src.includes('ApiKey=jf-token')));
 await key('Escape');await p.waitForSelector('#audio');assert(network.every(x=>x.port==='8096'&&!x.wrong));
 await p.reload();await p.waitForSelector('#row0 .poster:focus');assert(network.every(x=>x.port==='8096'));
 await p.click('header [data-action=favorites]');await p.waitForSelector('#tiles .poster:focus');
 await key('Enter');await p.waitForSelector('#season');await p.click('#favorite');await p.waitForSelector('#favorite[aria-pressed=false]');
 assert.equal(localHearts.size,0);
 console.log('PASS: guided setup, both servers, local-only mode, custom series, local favorite and direct playback');
 await p.click('header [data-action=home]');await p.waitForSelector('.poster:focus');
 await p.evaluate(()=>{rows[0].items=[];row=0;renderRows()});
 await focused('#row1 .poster');await key('ArrowUp');await focused('.heroAction');
 await key('ArrowRight');await focused('.heroHeart');await key('ArrowRight');await focused('.heroInfo');
 await key('ArrowUp');await focused('header [data-action=home]');
 await key('ArrowDown');await focused('header [data-action=search]');
 await key('ArrowDown');await focused('header [data-action=discover]');
 await key('ArrowDown');await focused('header [data-action=library]');
 await key('ArrowRight');await focused('#row1 .poster');
 await p.click('header [data-action=account]');await p.click('[data-action=askLogout]');await p.click('[data-action=logout]');
 await p.waitForSelector('.setupModes');assert(await p.evaluate(()=>!localStorage.session&&!localStorage.jellySession&&!localStorage.libraryMode));
 network.length=0;await key('ArrowDown');await key('Enter');await p.getByText('Connect Jellyfin').waitFor();
 await p.click('[data-action=manual]');await p.fill('[name=user]','local');await p.fill('[name=pw]','test');
 await p.click('button[type=submit]');await p.waitForSelector('#row0 .poster:focus');assert(network.every(x=>x.port==='8096'&&!x.wrong));
 await p.click('header [data-action=account]');await p.click('[data-action=subtitleSettings]');await key('ArrowRight');
 assert(await p.evaluate(()=>JSON.parse(localStorage.getItem('captions:jf-localUser')).color==='Yellow'));
 console.log('PASS: playback hierarchy, directional navigation, track dialog, safe sign-out and search return');
 assert.deepEqual(errors,[]);console.log('PASS: sign-in, shelves, focus, seasons, sources, direct request, back stack, search')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
