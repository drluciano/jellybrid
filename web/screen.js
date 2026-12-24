'use strict';

// Only the TV uses a fixed viewport and moves focus for each wheel detent.
const onTV=/Web0S|WebOS|NetCast|SmartTV/i.test(navigator.userAgent);
document.documentElement.classList.add(onTV?'tv':'web');
// webOS exposes a fixed graphics viewport for the lifetime of the app.
const compactTV=onTV&&innerWidth>=1600&&innerHeight>=900;
if(compactTV)document.documentElement.classList.add('compactTV');
Object.assign(symbols,{
 advance:'<path d="m5 5 11 7-11 7ZM19 5v14"/>'
});
function fullscreenActive(){
 return !!(document.fullscreenElement||document.webkitFullscreenElement||player&&(player.videoOnly||player.video.webkitDisplayingFullscreen))
}
function canExpandPage(){
 return !!(document.fullscreenEnabled||document.webkitFullscreenEnabled)
}
function fullscreenButton(inPlayer=false){
 if(onTV||!canExpandPage()&&!(inPlayer&&'webkitEnterFullscreen' in HTMLVideoElement.prototype))return '';
 const exit=fullscreenActive(),label=exit?'Exit fullscreen':'Enter fullscreen';
 return '<button '+(inPlayer?'id="expand" data-player="expand"':'class="navButton fullPage" data-action="fullscreen"')+
  ' aria-label="'+label+'" title="'+label+'">'+icon(exit?'collapse':'expand')+'</button>'
}
function syncFullscreen(){
 const b=$('.fullPage,#expand');
 if(!b)return;
 const exit=fullscreenActive();
 b.title=exit?'Exit fullscreen':'Enter fullscreen';
 b.setAttribute('aria-label',b.title);
 b.innerHTML=icon(exit?'collapse':'expand')
}
async function toggleFullscreen(){
 if(onTV)return;
 try{
  const root=document.documentElement,v=player&&player.video;
  if(v&&v.webkitDisplayingFullscreen)v.webkitExitFullscreen();
  else if(fullscreenActive())await (document.exitFullscreen||document.webkitExitFullscreen).call(document);
  else if(canExpandPage())await (root.requestFullscreen||root.webkitRequestFullscreen).call(root);
  else if(v&&v.webkitEnterFullscreen){
   // Install the text track synchronously, before WebKit takes the video.
   const p=player;
   videoFullscreen(p,true);
   try{await v.webkitEnterFullscreen()}catch(err){videoFullscreen(p,false);throw err}
  }
  syncFullscreen()
 }catch(_){toast('Fullscreen is unavailable in this browser.')}
}
if(!onTV)for(const event of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(event,()=>{
 const element=document.fullscreenElement||document.webkitFullscreenElement;
 if(player)videoFullscreen(player,element===player.video||!element&&!!player.video.webkitDisplayingFullscreen);
 syncFullscreen()
});
function navButton(action,title,selected){
 return '<button data-action="'+action+'" aria-label="'+escapeHTML(title)+'" class="navButton'+(selected?' active':'')+'">'+icon(action)+'<span>'+escapeHTML(title)+'</span></button>'
}
function wideRow(r){return r&&(r.resume||r.upNext)}
function webFocus(el,scroll=true){
 if(!el)return;
 focus(el);
 if(scroll)el.scrollIntoView({block:'nearest',inline:'nearest'})
}
function gridPoster(r,i,n){
 const card=poster(r.items[n],r.favorites||r.discover?-1:i,n);
 if(r.favorites)card.dataset.action='favoriteCard:'+n;
 if(r.discover)card.dataset.action='discoverCard:'+n;
 return card
}
function addCards(r,i,rail,grid,more=false){
 const cursor=rail.children.length;
 const limit=grid?r.items.length:Math.min(r.items.length,Math.max(18,Math.ceil((r.pos+1)/12)*12+6,cursor+(more?12:0)));
 for(let j=cursor;j<limit;j++){
  const card=grid?gridPoster(r,i,j):poster(r.items[j],i,j);
  const img=card.querySelector('img');if(img)img.loading='lazy';
  rail.appendChild(card)
 }
}
function pageMore(r,rail,render){
 if(!r.complete&&!r.loading&&rail.isConnected){
  load(r).then(()=>{if(rail.isConnected)render(true)}).catch(()=>toast('Could not load more. Scroll to retry.'))
 }
}
function webGrid(background){
 const r=gridRow(),tiles=$('#tiles'),viewport=$('#window');
 if(!r||!tiles)return;
 if(!r.items.length){
  $('#gridCount').textContent=r.complete?'0 titles':'';
  tiles.innerHTML=r.complete?'<p>'+(r.favorites?'Save a movie or show with the heart on its title page.':'No titles in this library.')+'</p>':placeholders;
  focus($('#tabs .picked'));return
 }
 if(!tiles.firstChild||!tiles.firstChild.matches('.poster'))tiles.innerHTML='';
 addCards(r,r.favorites?-1:row,tiles,true);
 $('#gridCount').textContent=discoverCount(r)+(r.total===1&&!r.capped?' title':' titles');
 viewport.onscroll=()=>{
  if(viewport.scrollTop+viewport.clientHeight>viewport.scrollHeight-viewport.clientHeight)pageMore(r,tiles,renderGrid)
 };
 if(!background){$('#tabs .picked').scrollIntoView({inline:'nearest',block:'nearest'});webFocus(tiles.children[r.pos])}
 if(r.paused&&viewport.scrollHeight<=viewport.clientHeight){
  if(!tiles.querySelector('.discoverEmpty'))tiles.insertAdjacentHTML('beforeend',btn('Check more trending titles','moreTrending','discoverEmpty'))
 }else if(viewport.scrollHeight<=viewport.clientHeight)pageMore(r,tiles,renderGrid)
}
function webRows(background){
 const shelves=$('#shelves'),r=rows[row];
 if(!shelves||!r)return;
 const fresh=!shelves.dataset.ready;
 if(fresh){
  shelves.innerHTML='';
  app.onscroll=()=>app.classList.toggle('scrolled',app.scrollTop>32);
  rows.forEach((s,i)=>{
   const section=document.createElement('section');
   section.id='row'+i;section.dataset.row=i;section.className='shelf'+(wideRow(s)?' wide':'');
   const arrow=(symbol,label)=>'<button tabindex="-1" aria-label="'+label+' '+escapeHTML(s.name)+'" data-action="rail:'+i+':'+symbol+'">'+icon(symbol)+'</button>';
   section.innerHTML='<h2>'+escapeHTML(s.name)+viewAll(i)+'<span class="railControls">'+arrow('left','Previous')+arrow('right','More')+'</span></h2><div class="rail"></div>';
   const rail=section.lastChild;
   rail.onscroll=()=>{
    s.scroll=rail.scrollLeft;
    if(rail.scrollLeft+rail.clientWidth>=rail.scrollWidth-rail.clientWidth*.6){
     if(rail.children.length<s.items.length)addCards(s,i,rail,false,true);
     else pageMore(s,rail,()=>{
      if(rail.isConnected)addCards(s,i,rail,false,true)
     })
    }
   };
   shelves.appendChild(section)
  })
 }
 rows.forEach((s,i)=>{
  const section=$('#row'+i),rail=section.lastChild;
  section.hidden=s.complete&&!s.items.length;
  if(!s.items.length)return;
  addCards(s,i,rail,false);
  if(fresh)rail.scrollLeft=s.scroll||0;
  section.querySelector('.railControls').hidden=rail.scrollWidth<=rail.clientWidth
 });
 const item=r.items[r.pos];
 if(!item){$('#hero').innerHTML=skeleton;return}
 if(fresh||!background){
  showHero(r,item);
  const rail=$('#row'+row+' .rail');
  webFocus(rail.children[r.pos],!fresh);
  if(fresh){app.scrollTop=homeOffset;homeOffset=0}
 }
 shelves.dataset.ready='true'
}
let homeOffset=0;
function scrollRail(i,dir){
 const rail=$('#row'+i+' .rail');
 rail.scrollBy({left:rail.clientWidth*.82*(dir==='left'?-1:1),behavior:reducedMotion.matches?'auto':'smooth'})
}
function columns(){
 if(onTV)return compactTV?8:7;
 const tiles=$('#tiles');
 return tiles?Math.max(1,getComputedStyle(tiles).gridTemplateColumns.split(' ').length):1
}
function enrichTitle(item,e){
 const credits=document.createElement('section');credits.className='credits';
 $('.page').appendChild(credits);
 const render=x=>{
  const people=x.People||[],cast=people.filter(p=>p.Type==='Actor').slice(0,14);
  const director=people.filter(p=>p.Type==='Director').map(p=>p.Name).slice(0,3).join(', ');
  const studios=(x.Studios||[]).slice(0,3).map(s=>s.Name).join(', ');
  const full=x.Overview||item.Overview;
  const summary=$('.page .desc');
  if(full&&summary){summary.textContent=full;summary.classList.toggle('expandable',summary.scrollHeight>summary.clientHeight+3)}
  credits.innerHTML=(director?'<p><strong>Directed by</strong>'+escapeHTML(director)+'</p>':'')+
   (studios?'<p><strong>Studio</strong>'+escapeHTML(studios)+'</p>':'')+
   (cast.length?'<h2>Cast</h2><div class="cast">'+cast.map(person=>{
    const pic=person.PrimaryImageTag&&person.Id?'<img loading="lazy" alt="" src="'+escapeHTML(image({...person,disk:item.disk,ImageTags:{Primary:person.PrimaryImageTag}},'Primary',150))+'">':'';
    return '<div><i>'+escapeHTML(String(person.Name||'?').charAt(0))+pic+'</i><b>'+escapeHTML(person.Name)+'</b><p>'+escapeHTML(person.Role)+'</p></div>'
   }).join('')+'</div>':'')
 };
 render(item);
 fetchItem(item.disk,item.Id).then(data=>{
  if(epoch!==e||data.Id!==item.Id)return;
  if(data.Chapters)item.Chapters=data.Chapters;
  if(data.SeriesId&&!item.SeriesId)item.SeriesId=data.SeriesId;
  if(data.SeasonId&&!item.SeasonId)item.SeasonId=data.SeasonId;
  render({...item,...data})
 }).catch(()=>{})
}
async function fetchItem(disk,key){
 return api('/Items/'+enc(key)+'?UserId='+enc(serverSession(disk).user)+'&Fields=Overview,People,Studios,Genres,Chapters,ProviderIds',undefined,disk)
}
const assets=new Map();
function asset(name){
 if(!assets.has(name))assets.set(name,new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.onload=resolve;s.onerror=()=>{assets.delete(name);reject(Error('Could not load '+name))};
  s.src='vendor/'+name+'.js';document.head.appendChild(s)
 }));
 return assets.get(name)
}
function browserProfile(){
 const video=document.createElement('video');
 const profiles=[{Type:'Video',Container:'mp4,m4v',VideoCodec:'h264',AudioCodec:'aac,mp3'}];
 if(video.canPlayType('video/webm; codecs="vp9,opus"'))profiles.push({Type:'Video',Container:'webm',VideoCodec:'vp9,vp8',AudioCodec:'opus,vorbis'});
 if(video.canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"'))profiles[0].VideoCodec+=',hevc';
 return {Name:'Jellybrid Browser',MaxStreamingBitrate:120000000,MaxStaticBitrate:120000000,
  DirectPlayProfiles:profiles,
  TranscodingProfiles:[{Type:'Video',Container:'ts',Protocol:'hls',Context:'Streaming',VideoCodec:'h264',AudioCodec:'aac',MaxAudioChannels:'2',MinSegments:2,BreakOnNonKeyFrames:true}],
  SubtitleProfiles:[{Format:'vtt',Method:'External'}]}
}
function browserNeedsHls(s){
 if(onTV)return false;
 const container=(s.Container||'').split(',')[0].toLowerCase();
 const video=(s.MediaStreams||[]).find(t=>t.Type==='Video');
 if(!video&&!container)return false;
 return !browserProfile().DirectPlayProfiles.some(p=>(!container||p.Container.split(',').includes(container))&&
  (!video||!video.Codec||p.VideoCodec.split(',').includes(video.Codec.toLowerCase())))
}
function detachHls(p){
 p.mediaChange=(p.mediaChange||0)+1;
 if(p.hls){p.hls.destroy();p.hls=null}
}
// Jellyfin can advertise HEVC and a converted AVC fallback at the same
// resolution. Give webOS the HEVC media playlist when it is available.
function localHevcVariant(master,body){
 const lines=body.split(/\r?\n/).map(l=>l.trim());
 let hevc=false;
 for(const line of lines){
  if(line.startsWith('#EXT-X-STREAM-INF:')){hevc=/CODECS="[^"]*\b(?:hvc1|hev1)\b/i.test(line);continue}
  if(!line||line.startsWith('#'))continue;
  if(hevc){
   const candidate=new URL(line,master);
   if(candidate.origin===jellyHost&&!candidate.username&&!candidate.password&&
    candidate.searchParams.get('AllowVideoStreamCopy')!=='false'&&/^(hevc|copy)$/i.test(candidate.searchParams.get('VideoCodec'))){
    return mediaUrl(candidate.href,{disk:true})
   }
  }
  hevc=false
 }
}
async function localHevcPlaylist(url){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
 try{
  const res=await fetch(url,{signal:controller.signal,redirect:'error'});
  if(res.ok)return localHevcVariant(url,await res.text())
 }finally{clearTimeout(timer)}
}
async function attachVideo(p,url,hls,autoplay=true){
 detachHls(p);
 const v=p.video,stamp=p.mediaChange;
 if(onTV&&hls){
  const params=new URL(url).searchParams,codec=params.get('VideoCodec');
  p.videoRoute=codec==='copy'?'HLS · Video copy':p.burn?'HLS · Subtitle burn-in':'HLS';
  if(p.item.disk&&!p.burn&&videoFormat(p.source).hevc&&params.get('AllowVideoStreamCopy')!=='false'&&
     /master\.m3u8$/i.test(new URL(url).pathname)){
   const original=await localHevcPlaylist(url).catch(()=>null);
   if(player!==p||stamp!==p.mediaChange)return;
   if(original){url=original;p.videoRoute='HLS · HEVC'}
   else toast('Original HEVC playlist unavailable. Using Jellyfin’s playback options.')
  }
 }
 v.autoplay=autoplay;
 if(hls&&!onTV&&!v.canPlayType('application/vnd.apple.mpegurl')){
  try{
   await asset('hls.min');
   if(player!==p||stamp!==p.mediaChange)return;
   if(!Hls.isSupported())throw Error('HLS unavailable');
   const client=p.hls=new Hls({enableWorker:true,backBufferLength:45,maxBufferLength:32});
   client.on(Hls.Events.ERROR,(_,data)=>{
    if(!data.fatal||p.hls!==client||player!==p)return;
    if(data.type===Hls.ErrorTypes.MEDIA_ERROR&&!p.recovered){p.recovered=true;client.recoverMediaError();return}
    detachHls(p);playError(p)
   });
   client.attachMedia(v);client.loadSource(url)
  }catch(_){if(player===p&&stamp===p.mediaChange)playError(p);return}
 }else v.src=url;
 if(autoplay)v.play().catch(()=>{if(player===p&&v.paused)controls()})
}
function playError(p){
 if(player!==p||p.failed)return;
 p.failed=true;
 clearInterval(p.interval);clearInterval(p.countdown);clearTimeout(p.hide);
 p.counting=false;p.pendingNext=false;p.preview=null;
 if($('#subtitleEditor'))$('#subtitleEditor').remove();
 if(p.menu)closeMenu(p);
 if($('#connection'))closeConnect();
 $('#episodePrompt').hidden=true;$('#spinner').hidden=true;
 $('#hud').setAttribute('inert','');$('#hud').classList.add('asleep');
 p.video.pause();
 const code=p.video.error&&p.video.error.code;
 const message=code===2?'The media connection was interrupted.':code===3?'The device could not decode the video.':
  code===4?'The device could not open this source.':'The stream was interrupted.';
 const panel=document.createElement('section');
 panel.id='playFailure';panel.setAttribute('role','alertdialog');panel.setAttribute('aria-modal','true');
 panel.setAttribute('aria-labelledby','failureTitle');panel.setAttribute('aria-describedby','failureMessage');
 panel.innerHTML='<div><div class="eyebrow">'+escapeHTML(caption(p.item))+' · '+clock(p.last)+'</div>'+
  '<h2 id="failureTitle">Playback failed</h2><p id="failureMessage" role="status">'+message+'</p>'+
  '<button data-retry>Retry this version</button><button data-other>Choose another version</button><button data-return>Back to details</button></div>';
 app.appendChild(panel);
 panel.onclick=async event=>{
  event.stopPropagation();
  const button=event.target.closest('button');
  if(!button||player!==p)return;
  if(button.hasAttribute('data-retry')){retryPlayback(p);return}
  const other=button.hasAttribute('data-other');
  const closed=stopPlayer();
  const stamp=epoch;
  await closed;
  if(other&&stamp===epoch&&info&&$('#source')){
   if($('button#source'))browseSources();
   else if($('#sourceMode'))focus($('#sourceMode [aria-pressed=false]'));
   else toast('Only one local file is available.')
  }
 };
 focus(panel.querySelector('button'))
}
function retryPlayback(p){
 if(player!==p||!p.failed||loading)return;
 $('#failureMessage').innerHTML=activity('Reopening this version');
 play(true,p)
}
