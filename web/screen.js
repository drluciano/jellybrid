'use strict';

// Only the TV uses a fixed viewport and moves focus for each wheel detent.
const onTV=/Web0S|WebOS|NetCast|SmartTV/i.test(navigator.userAgent);
document.documentElement.classList.add(onTV?'tv':'web');
Object.assign(symbols,{
 home:'<path d="M3 10 12 3l9 7v10h-6v-7H9v7H3Z"/>',
 search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
 favorites:'<path d="M12 21 3.9 13A5.8 5.8 0 0 1 12 4.7 5.8 5.8 0 0 1 20.1 13Z"/>',
 account:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 7 0 0 1 16 0"/>',
 connect:'<rect x="2" y="4" width="20" height="14" rx="3"/><path d="M8 21h8M9 8l6 3-6 3Z"/>',
 expand:'<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
 advance:'<path d="m5 5 11 7-11 7ZM19 5v14"/>',
 right:'<path d="m9 5 7 7-7 7"/>',left:'<path d="m15 5-7 7 7 7"/>'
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
function addCards(r,i,rail,grid,more=false){
 const cursor=rail.children.length;
 const limit=grid?r.items.length:Math.min(r.items.length,Math.max(18,Math.ceil((r.pos+1)/12)*12+6,cursor+(more?12:0)));
 for(let j=cursor;j<limit;j++){
  const card=poster(r.items[j],i,j);
  if(r.favorites)card.dataset.action='favoriteCard:'+j;
  card.querySelector('img').loading='lazy';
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
  tiles.innerHTML=r.complete?'<p>'+(r.favorites?'Save a movie or show with the heart on its title page.':'No titles in this library.')+'</p>':placeholders;
  focus($('#tabs .picked'));return
 }
 if(!tiles.firstChild||!tiles.firstChild.matches('.poster'))tiles.innerHTML='';
 addCards(r,r.favorites?-1:row,tiles,true);
 $('#gridCount').textContent=r.total+' titles';
 viewport.onscroll=()=>{
  if(viewport.scrollTop+viewport.clientHeight>viewport.scrollHeight-viewport.clientHeight)pageMore(r,tiles,renderGrid)
 };
 if(!background){$('#tabs .picked').scrollIntoView({inline:'nearest',block:'nearest'});webFocus(tiles.children[r.pos])}
 if(viewport.scrollHeight<=viewport.clientHeight)pageMore(r,tiles,renderGrid)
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
   section.innerHTML='<h2>'+escapeHTML(s.name)+btn('View all','grid:'+i,'viewAll')+'<span class="railControls">'+arrow('left','Previous')+arrow('right','More')+'</span></h2><div class="rail"></div>';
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
 rail.scrollBy({left:rail.clientWidth*.82*(dir==='left'?-1:1),behavior:'smooth'})
}
function columns(){
 if(onTV)return 7;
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
async function attachVideo(p,url,hls,autoplay=true){
 detachHls(p);
 if(onTV&&hls){
  const codec=new URL(url).searchParams.get('VideoCodec');
  p.videoRoute=codec==='copy'?'HLS · Video copy':p.burn?'HLS · Subtitle burn-in':codec?'HLS · Video conversion':'HLS'
 }
 const v=p.video,stamp=p.mediaChange;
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
 if(player!==p)return;
 $('#spinner').hidden=true;controls();
 toast('Playback failed. '+(onTV?'Press Back to select another source.':'The server could not supply a compatible video. Try another version.'))
}
