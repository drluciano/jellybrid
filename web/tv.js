'use strict';
const host=mediaOrigin('remux',8097), app=document.getElementById('app'), statusBox=document.getElementById('status');
const names=['My Movies','My Shows','Trending Movies','Trending Shows','New Movies','New Shows'];
const id=localStorage.device||(localStorage.device='jb'+Date.now()+Math.random().toString(36).slice(2));
let auth=storedSession('session',host),epoch=0,screen='',stack=[],rows=[],row=0,focusIndex=0,loading=false,player=null,toastTimer,heroTimer;
const enc=encodeURIComponent, $=s=>document.querySelector(s);
const escapeHTML=x=>String(x==null?'':x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brand='<div class="brand"><img src="jellybrid.svg" alt="">Jellybrid</div>';
const btn=(text,action,cls='')=>'<button class="'+cls+'" data-action="'+escapeHTML(action)+'">'+escapeHTML(text)+'</button>';
function toast(t){clearTimeout(toastTimer);statusBox.textContent=t;statusBox.hidden=!t;toastTimer=setTimeout(()=>statusBox.hidden=true,5500)}
function activity(label){
 return '<span class="activity"><i class="activityRing" aria-hidden="true"></i>'+escapeHTML(label)+'</span>'
}
async function api(path,body,disk=false,method){
 const server=disk?'Jellyfin':'Remux',session=serverSession(disk);
 const origin=disk?jellyHost:host;
 const headers={Authorization:'MediaBrowser Client="Jellybrid", Device="'+(onTV?'Jellybrid TV':'Jellybrid Web')+'", DeviceId="'+id+'", Version="0.2.0"'+(session?', Token="'+session.token+'"':'')};
 const options={headers,method:method||'GET'};if(body!==undefined){options.method='POST';headers['Content-Type']='application/json';options.body=JSON.stringify(body)}
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),30000);options.signal=ctrl.signal;
 try{
  const res=await fetch(origin+path,options);
  if(!res.ok){if(res.status===401&&session&&session===serverSession(disk)&&!['player','setup','login'].includes(screen)){forget(disk);setup();throw Error(server+' session expired. Please reconnect.')}
   throw Error(res.status===401?'Check your '+server+' username and password.':server+' returned '+res.status+'. Try again.')}
  const t=await res.text();return t?JSON.parse(t):null;
 }finally{clearTimeout(timer)}
}
function focus(el){if(el){el.focus({preventScroll:true});if(el.closest('#tabs'))el.scrollIntoView({block:'nearest',inline:'nearest'});if(el.closest('.page')&&!onTV&&el.matches('button,input,select')&&!el.matches(':hover'))el.scrollIntoView({block:'nearest'});const page=el.closest('.page');if(page&&onTV){const b=el.getBoundingClientRect();if(el.classList.contains('pageBack'))page.scrollTop=0;else if(b.bottom>innerHeight*.93||b.top<page.getBoundingClientRect().top+4)page.scrollTop+=b.top-innerHeight*.42}}}
function viewAll(i){return '<button class="viewAll" data-action="grid:'+i+'" aria-label="View all '+escapeHTML(rows[i].name)+'">'+icon('right')+'</button>'}
function image(x,type,w){return (x.disk?jellyHost:host)+'/Items/'+enc(x.Id)+'/Images/'+type+'?maxWidth='+w+'&quality=88&tag='+enc(type==='Primary'?(x.ImageTags||{}).Primary||'':(x.BackdropImageTags||[])[0]||'')}
function runtime(ticks){
 const m=Math.round((ticks||0)/6e8);
 return m>=60?Math.floor(m/60)+'h'+(m%60?' '+m%60+'m':''):m?m+'m':''
}
function facts(x){return [x.ProductionYear,x.OfficialRating,x.Type==='Series'?'Series':runtime(x.RunTimeTicks),x.CommunityRating?'★ '+Number(x.CommunityRating).toFixed(1):'',(x.Genres||[]).slice(0,2).join(' / ')].filter(Boolean).join('   ·   ')}
function art(x){const el=$('#art');if(!el||el.dataset.item===itemKey(x))return;const img=new Image();img.className='backdrop';img.alt='';el.dataset.item=el.dataset.wanted=itemKey(x);
 img.onload=()=>{if(el.dataset.wanted===itemKey(x)&&el.isConnected){const old=el.lastChild;el.appendChild(img);if(old)setTimeout(()=>old.remove(),260)}};img.onerror=()=>{if(el.dataset.wanted===itemKey(x)){el.innerHTML='';delete el.dataset.item}};img.src=image(x.Type==='Episode'&&x.SeriesId&&!(x.BackdropImageTags||[]).length?{Id:x.SeriesId,disk:x.disk}:x,'Backdrop',onTV?(compactTV?1600:1280):Math.min(1920,Math.max(800,innerWidth)))}
const skeleton='<div class="bones" role="status" aria-label="Loading"><i></i><i></i><i></i></div>';
const placeholders='<div class="ghosts" aria-hidden="true">'+('<i></i>'.repeat(7))+'</div>';
function page(title,html,x){
 const series=x&&x.Type==='Episode'&&x.SeriesName?'<div class="eyebrow">'+escapeHTML(x.SeriesName)+'</div>':'';
 reset('page','<div class="page">'+pageBack()+series+'<h1>'+escapeHTML(title)+'</h1>'+html+'</div>',x?null:title.toLowerCase(),x);
 if(x){
  const heading=$('.page h1');
  if(x.Type!=='Episode'&&title.length<=13)heading.classList.add('shortTitle');
  art(x)
 }
 focus($('.page input,.page button:not(.pageBack),.page select,#options')||$('header button'));
 return epoch
}
const fields='Overview,Genres,ProductionYear,RunTimeTicks,UserData,ProviderIds';
let pendingStop=Promise.resolve(),lastStopped=null;
function progressOf(x){
 const data=x.UserData||{},ticks=data.PlaybackPositionTicks||0;
 const percent=x.RunTimeTicks?ticks*100/x.RunTimeTicks:data.PlayedPercentage||0;
 const left=ticks&&x.RunTimeTicks?Math.ceil((x.RunTimeTicks-ticks)/6e8):0;
 return {ticks,percent:Math.min(100,Math.max(0,percent)),left:left>0?left+' min left':''}
}
async function resumeShelf(){
 await pendingStop;
 const items=(await getResume()).filter(x=>progressOf(x).ticks>0);
 return items.length?{name:'Continue Watching',resume:true,complete:true,items,total:items.length,pos:0}:null
}
async function home(reload=false){
 if(reload)resetTrail();
 const selected=rows[row]&&rows[row].items[rows[row].pos];
 const e=reset('home','<section id="hero"><p>Opening your libraries…</p></section><div id="shelves"></div>','home',reload?null:selected);focusSection();
 if(pendingInvite)readInvite();
 const previous=rows[row],recent=resumeShelf().catch(()=>rows.find(r=>r.resume)),next=getNextShelf();
 if(reload||!rows.length){
  $('#hero').innerHTML=skeleton;$('#shelves').innerHTML='<div id="ghost">'+placeholders+'</div>';
  try{
   const [result,resume,upcoming]=await Promise.all([useStream()?api('/UserViews').catch(error=>{if(!useDisk())throw error;return {Items:[],offline:true}}):{Items:[]},recent,next]);if(e!==epoch)return;
   const views=result.Items;
   if(result.offline)toast('Remux is unavailable. Showing local files.');
   rows=names.slice(2).map(n=>views.find(v=>v.Name===n)).filter(Boolean).map(v=>({name:v.Name,id:v.Id,items:[],pos:0,total:0}));
   if(useDisk())rows.unshift(...names.slice(0,2).map(name=>({name,disk:true,items:[],pos:0,total:0})));
   if(upcoming)rows.unshift(upcoming);
   if(resume)rows.unshift(resume);
   if(!rows.length)throw Error('No matching libraries for this account.');
   row=0;
   const shelves=rows;
   for(let i=0;i<shelves.length;i++){
    if(rows!==shelves)return;
    try{await load(shelves[i])}catch(err){if(e===epoch)toast(err.message);continue}
    if(screen==='home'&&(!onTV||i===0||i===row+1||!rows[row].items.length))renderRows(true);
    if(screen==='grid'&&i===row)renderGrid(true)
   }
  }catch(err){if(e===epoch){$('#hero').innerHTML='<h2>Could not open libraries</h2>'+btn('Retry','refresh');focus($('#hero button'));toast(err.message)}return}
 }else{
  // Paint cached rows before the network refresh. Do not move a browsing user.
  renderRows(true);
  const savedRow=row,first=rows[row],pos=first&&first.pos;
  const [resume,upcoming]=await Promise.all([recent,next]);if(e!==epoch)return;
  if(row!==savedRow||first&&pos!==first.pos||!document.activeElement.closest('.poster'))return;
  const top=app.scrollTop;
  $('#shelves').innerHTML='';delete $('#shelves').dataset.ready;homeOffset=top;
  while(wideRow(rows[0]))rows.shift();
  if(upcoming)rows.unshift(upcoming);
  if(resume){
   const old=previous&&previous.items[previous.pos];
   resume.pos=Math.max(0,resume.items.findIndex(x=>itemKey(x)===(lastStopped||(old&&itemKey(old)))));
   rows.unshift(resume)
  }
  row=lastStopped&&resume?0:Math.max(0,rows.findIndex(r=>r===previous||previous&&r.name===previous.name));
  lastStopped=null
 }
 if(e===epoch){renderRows(true);paintLinks()}
}
async function load(r){
 if(!r||r.complete)return;
 if(r.discover){
  if(!r.loading)r.loading=discoverPage(r).finally(()=>{r.loading=null});
  return r.loading
 }
 if(r.loading)return;
 r.loading=true;
 try{
  const kind=r.name&&r.name.endsWith('Shows')?'Series':'Movie';
  if(r.favorites||r.disk){
   r.items=r.favorites?await combined('Filters=IsFavorite&SortBy=SortName&SortOrder=Ascending&IncludeItemTypes='+r.filter,true):
    await allItems(true,'IncludeItemTypes='+kind+'&IsMissing=false&CollapseBoxSetItems=false&SortBy=SortName&SortOrder=Ascending');
   r.total=r.items.length;r.complete=true;return
  }
  const v=await itemList(false,'ParentId='+enc(r.id)+'&IncludeItemTypes='+kind,r.items.length,32);
  r.items.push(...v.items);r.total=v.total||r.items.length;r.complete=!v.count||r.items.length>=r.total
 }finally{r.loading=false}
}
function poster(x,i,j){
 const card=document.createElement('button');card.className='poster';card.dataset.n=j;card.dataset.action='card:'+i+':'+j;
 card.innerHTML='<span class="cover pending"><span class="fallback" hidden>'+escapeHTML(x.Name)+'</span><img alt=""><span class="bar" style="width:'+Math.min(100,Number((x.UserData||{}).PlayedPercentage)||0)+'%"></span></span><span class="caption">'+escapeHTML(x.Name)+'</span>';
 const img=card.querySelector('img');if(!onTV)img.loading='lazy';
 if(savedFavorite(x))card.querySelector('.cover').insertAdjacentHTML('beforeend','<i class="savedHeart" aria-label="Favorite">'+heartIcon+'</i>');
 img.onload=()=>img.parentNode.classList.remove('pending');
 img.onerror=()=>{img.parentNode.classList.remove('pending');img.previousElementSibling.hidden=false;img.remove()};
 const progress=progressOf(x);
 card.querySelector('.bar').style.width=progress.percent+'%';
 if(progress.left&&rows[i]&&rows[i].resume&&screen!=='home'){
  const badge=document.createElement('span');badge.className='remaining';badge.textContent=progress.left;
  card.querySelector('.cover').appendChild(badge)
 }
 const episode=x.Type==='Episode'?episodeNumber(x)||(x.SeriesName&&x.SeriesName!==x.Name?x.Name:''):'';
 if(x.Type==='Episode')card.querySelector('.caption').textContent=[x.SeriesName||x.Name,episode].filter(Boolean).join(' · ');
 if(wideRow(rows[i])&&screen==='home'){
  card.querySelector('.caption').textContent=x.SeriesName||x.Name;
  const remaining=progress.left?'<span class="remaining">'+escapeHTML(progress.left)+'</span>':'';
  card.insertAdjacentHTML('beforeend','<span class="cardMeta">'+
   ([escapeHTML(episode),remaining].filter(Boolean).join(' · ')||escapeHTML(facts(x)))+'</span>');
  if(progress.percent)card.querySelector('.cover').classList.add('inProgress');
  img.src=image(x,x.Type==='Episode'?'Primary':'Backdrop',600)
 }else if(x.discovery){
  if(x.poster)img.src='https://image.tmdb.org/t/p/w342'+x.poster;
  else img.onerror()
 }else img.src=image(x.Type==='Episode'&&x.SeriesId?{Id:x.SeriesId,disk:x.disk,ImageTags:{Primary:x.SeriesPrimaryImageTag}}:x,'Primary',360);return card
}
function shelfSymbol(r){
 if(r.resume)return 'resume';
 if(r.upNext)return 'advance';
 if(r.name.startsWith('Trending'))return 'trending';
 if(r.name.startsWith('New'))return 'recent';
 return r.name.endsWith('Shows')?'show':'movie'
}
// Measure the actual labels, font and remaining space after the count.
// Narrow layouts keep every shelf available from a single picker.
function fitLibrary(){
 const tabs=$('#libraryGrid #tabs');
 if(!tabs)return;
 const selected=tabs.querySelector('.picked'),hadFocus=tabs.contains(document.activeElement);
 tabs.classList.remove('condensed');
 if(tabs.scrollWidth>tabs.clientWidth+1){
  tabs.classList.add('condensed');
  selected.setAttribute('aria-haspopup','dialog');
  selected.setAttribute('aria-label','Collection, '+rows[row].name);
  selected.removeAttribute('aria-pressed');
  if(hadFocus)focus(selected)
 }else{
  selected.removeAttribute('aria-haspopup');
  selected.removeAttribute('aria-label');
  selected.setAttribute('aria-pressed','true')
 }
}
const librarySize=window.ResizeObserver?new ResizeObserver(fitLibrary):null;
if(!librarySize)window.addEventListener('resize',fitLibrary);
function grid(i){
 if(!rows[i])return;
 row=i;if(!wideRow(rows[i]))libraryName=rows[i].name;
 const buttons=rows.map((r,n)=>collectionButton(r.name,'grid:'+n,shelfSymbol(r),n===i)).join('');
 collectionGrid('library','Library',buttons,'');
 renderGrid();
 fitLibrary();
 if(librarySize)librarySize.observe($('#tabs'))
}
function renderGrid(background=false){
 if(!onTV)return webGrid(background);
 const r=gridRow(),tiles=$('#tiles');if(!tiles)return;
 const tab=$('#tabs .picked');
 if(!r.items.length){$('#gridCount').textContent=r.complete?'0 titles':'';tiles.innerHTML=r.complete?(r.favorites?'<p>Choose the heart on a movie or show to save it here.</p>':'<p>No titles in this library.</p>'):placeholders;focus(tab);return}
 if(tiles.querySelector('.ghosts'))tiles.innerHTML='';
 const cols=columns(),pitch=compactTV?10.98:12.55,rowHeight=compactTV?33.25:37.5;
 const start=Math.max(0,Math.min(Math.floor(r.pos/cols),Math.ceil(r.items.length/cols)-2));
 $('#gridCount').textContent=r.discover?discoverCount(r):(r.pos+1)+' / '+r.total;
 for(const card of Array.from(tiles.children)){const y=Math.floor(+card.dataset.n/cols);if(y<start-1||y>start+3)card.remove()}
 for(let n=Math.max(0,(start-1)*cols);n<Math.min(r.items.length,(start+4)*cols);n++){
  if(tiles.querySelector('[data-n="'+n+'"]'))continue;
  const card=gridPoster(r,row,n);
  card.style.left=pitch*(n%cols)+'vw';card.style.top=Math.floor(n/cols)*rowHeight+'vh';tiles.appendChild(card)
 }
 tiles.style.transform='translate3d(0,'+(-rowHeight*start)+'vh,0)';
 if(!background||!document.activeElement.closest('header,#tabs,#trackDialog'))focus(tiles.querySelector('[data-n="'+r.pos+'"]'));
 if(r.pos+3*cols>=r.items.length&&!r.loading&&!r.complete&&!r.paused)load(r).then(()=>{if(screen==='grid'&&gridRow()===r)renderGrid(true)}).catch(()=>toast('Unable to load the next page.'))
}
function renderRows(background=false){
 if(rows[row]&&!rows[row].items.length){
  const first=rows.findIndex(r=>r.items.length);
  if(first>=0)row=first
 }
 if(!onTV)return webRows(background);
 const r=rows[row];if(!r||!$('#shelves'))return;
 const shelves=$('#shelves');
 app.classList.toggle('resumeHome',!!wideRow(r));
 if($('#ghost'))$('#ghost').remove();
 if(shelves.dataset.active!==String(row)){
  const dir=Number(shelves.dataset.active)>row?-1:1;
  if(!reducedMotion.matches&&shelves.dataset.active!==undefined&&shelves.animate)shelves.animate([{transform:'translateY('+(dir*5)+'vh)',opacity:.7},{transform:'translateY(0)',opacity:1}],{duration:180,easing:'ease-out'});
  shelves.dataset.active=row
 }
 // Keep DOM and decoded artwork for the active shelf and its two neighbors.
 for(const section of Array.from(shelves.children))if(Math.abs(Number(section.dataset.row)-row)>1)section.remove();
 for(let i=Math.max(0,row-1);i<=Math.min(rows.length-1,row+1);i++){
  let section=$('#row'+i);const rr=rows[i];
  if(!section){section=document.createElement('section');section.id='row'+i;section.dataset.row=i;section.className='shelf';section.innerHTML='<h2></h2><div class="rail"></div>';shelves.appendChild(section)}
  section.classList.toggle('wide',!!wideRow(rr));section.hidden=i<row;section.style.order=i;
  const heading=section.querySelector('h2');
  if(!heading.firstChild)heading.innerHTML=escapeHTML(rr.name)+viewAll(i)+'<span class="count"></span>';
  heading.querySelector('.count').textContent=rr.items.length?(rr.pos+1)+' / '+rr.total:'';
  const wide=wideRow(rr),visible=wide?(compactTV?5:4):columns(),step=88.48/visible;
  const rail=section.lastChild, offset=Math.max(0,Math.min(rr.pos-(wide?1:2),rr.items.length-visible));
  rail.style.transform='translate3d('+(-step*offset)+'vw,0,0)';
  for(const card of Array.from(rail.children)){const n=Number(card.dataset.n);if(n<offset-4||n>offset+10)card.remove()}
  for(let j=Math.max(0,offset-4);j<Math.min(rr.items.length,offset+11);j++){
   if(rail.querySelector('[data-n="'+j+'"]'))continue;
   const card=poster(rr.items[j],i,j);card.style.position='absolute';card.style.left=step*j+'vw';card.style.width=(step-1)+'vw';rail.appendChild(card)
  }
 }
 const item=r.items[r.pos];if(!item){$('#hero').innerHTML='<h2>'+escapeHTML(r.name)+'</h2><p>'+ (r.loading?'Loading…':'No titles here yet.')+'</p>';focus($('header button'));return}
 const keepFocus=background&&document.activeElement.closest('header,.viewAll,#hero')&&shelves.dataset.ready;
 if(!keepFocus)focus($('#row'+row+' [data-n="'+r.pos+'"]'));
 shelves.dataset.ready='true';
 showHero(r,item);
 if(r.pos+9>=r.items.length&&!r.complete&&!r.loading)load(r).then(()=>{if(screen==='home'&&rows[row]===r)renderRows(true)}).catch(()=>toast('Could not load the next titles.'))
}
function showHero(r,item){
 const hero=$('#hero'),i=rows.indexOf(r),n=r.items.indexOf(item);
 if(!hero||i<0||n<0)return;
 const index=i+':'+n;
 if(hero.dataset.key===index&&hero.dataset.item===itemKey(item))return;
 hero.dataset.key=index;hero.dataset.item=itemKey(item);
 const title=item.SeriesName||item.Name||'Untitled',episode=item.Type==='Episode',series=item.Type==='Series';
 const label=series?'Episodes':progressOf(item).ticks?'Resume':'Play';
 const duration=runtime(item.RunTimeTicks);
 const meta=[episode?caption(item):item.ProductionYear,series?'Series':duration,!episode&&(item.Genres||[])[0],item.OfficialRating].filter(Boolean);
 // Only show formats the library has identified. Never guess HDR from a title.
 const video=(item.MediaStreams||[]).find(t=>t.Type==='Video');
 const fmt=video&&videoFormat({MediaStreams:[video]});
 const badges=video?[video.Width>=3700||video.Height>=2160?'4K':null,fmt.hdr?fmt.range:null].filter(Boolean):[];
 hero.innerHTML='<h1 class="'+(title.length<=13?'shortTitle':title.length>42?'longTitle':'')+'">'+escapeHTML(title)+'</h1>'+
  '<div class="facts"><span>'+escapeHTML(meta.join('   ·   '))+'</span>'+badges.map(b=>'<small>'+escapeHTML(b)+'</small>').join('')+'</div>'+
  '<p class="desc">'+escapeHTML(item.Overview)+'</p><div class="heroActions">'+
  '<button class="heroAction" data-action="quickPlay:'+index+'">'+icon(series?'library':'play')+label+'</button>'+
  (!episode?'<button class="heroHeart" data-action="heroSave:'+index+'"></button>':'')+
  '<button class="heroInfo" aria-label="View details" data-action="card:'+index+'">'+icon('info')+'</button></div>';
 if(!episode)paintFavorite($('.heroHeart'),item);
 const heading=hero.querySelector('.shortTitle');
 if(heading&&heading.offsetHeight>parseFloat(getComputedStyle(heading).lineHeight)*1.5)heading.classList.remove('shortTitle');
 clearTimeout(heroTimer);
 const backdrop=$('#art');
 if(backdrop)backdrop.dataset.wanted=itemKey(item);
 heroTimer=setTimeout(()=>art(item),110)
}

let choices=[],current,info;
function search(query='',position=0,cached=null){
 const e=page('Search','<form class="line" id="find"><input aria-label="Movie or show" placeholder="Movie or show" value="'+escapeHTML(query)+'"><button>Search</button></form><div id="resultCount" role="status"></div><div class="choices" id="results"></div>');
 const grid=$('#results'),count=$('#resultCount');
 let request=0;
 $('#find').onsubmit=async ev=>{
  ev.preventDefault();
  const term=$('#find input').value.trim(),stamp=++request;
  grid.textContent='';count.textContent='';if(!term)return;
  count.innerHTML=activity('Searching');
  try{
   const results=cached||await combined('IncludeItemTypes=Movie,Series&SearchTerm='+enc(term));
   cached=null;
   if(epoch!==e||stamp!==request)return;
   choices=results;$('#find input').dataset.resultsFor=term;
   count.textContent=results.length?results.length+(results.length===1?' result':' results'):'No matches. Try another title.';
   const cards=document.createDocumentFragment();
   results.forEach((x,n)=>{
    const card=poster(x,-1,n),img=card.querySelector('img');
    card.dataset.action='item:'+n;card.classList.add('choice');
    if(n>11)img.loading='lazy';
    const label=x.disk?x.remuxId?'Local + Stream':'Local':'Stream';
    const meta=[x.ProductionYear,x.Type==='Series'?'Series':'Movie'].filter(Boolean).join('  ·  ');
    card.querySelector('.cover').insertAdjacentHTML('beforeend','<span class="resultSource '+(x.disk?'local':'')+'">'+label+'</span>');
    card.insertAdjacentHTML('beforeend','<span class="resultMeta">'+escapeHTML(meta)+'</span>');
    cards.appendChild(card)
   });
   grid.appendChild(cards);focus(grid.children[position]||grid.firstElementChild||$('#find input'));position=0
  }catch(err){if(epoch===e&&stamp===request)count.textContent=err.message}
 };
 if(query)$('#find').dispatchEvent(new Event('submit',{cancelable:true}))
}
function account(confirm=false){
 const group=t=>'<h2 class="groupLabel">'+t+'</h2>';
 const actions=confirm?btn('Cancel','cancelLogout')+btn('Sign out','logout','danger'):
  group('Playback')+btn(autoplayLabel(),'autoplay','autoPref')+btn('Subtitle settings','subtitleSettings')+
  group('Library')+btn('Refresh libraries','refresh')+(downloadsEnabled()?btn('Downloads','downloads'):'')+btn('Library setup','setup')+
  group('Session')+btn('Sign out','askLogout','danger');
 const accounts=availableServers().map(d=>(d?'Jellyfin':'Remux')+' · '+escapeHTML(serverSession(d).name)).join(' &nbsp; / &nbsp; ');
 const credits=window.JELLYBRID_SERVERS.discover&&!confirm?'<aside class="tmdbCredit" aria-label="Credits"><img src="tmdb.svg" alt="TMDB">This product uses the TMDB API but is not endorsed or certified by TMDB.</aside>':'';
 page('Account','<p>'+accounts+'</p><div id="account">'+(confirm?'<h2>Sign out of '+(auth&&jelly?'both accounts':'this device')+'?</h2>':'')+actions+'</div>'+credits);
 if(confirm)$('#account').dataset.confirm='true';
 else{
  const pref=$('#account .autoPref');
  pref.setAttribute('role','switch');pref.setAttribute('aria-checked',autoplayEnabled());
  pref.setAttribute('aria-label','Autoplay next episode')
 }
}
function exit(){if(window.webOS&&window.webOS.platformBack)window.webOS.platformBack();else if(/Web0S|WebOS/i.test(navigator.userAgent))window.close();else focus($('header button'))}
function opt(v,t,sel=false){return '<option value="'+escapeHTML(v)+'"'+(sel?' selected':'')+'>'+escapeHTML(t)+'</option>'}
function episodeNumber(x){
 return [x.ParentIndexNumber!=null?'S'+x.ParentIndexNumber:'',x.IndexNumber!=null?'E'+x.IndexNumber:''].filter(Boolean).join(' ')
}
function caption(x){return x.Type==='Episode'?[episodeNumber(x),x.Name].filter(Boolean).join('  ·  '):x.Name}
const removeButton=()=>btn('Remove from Continue Watching','removeResume','removeResume');
function confirmRemoval(){
 if(loading||!current||!progressOf(current).ticks||$('#trackDialog'))return;
 const item=current,overlay=document.createElement('div');
 overlay.id='trackDialog';
 overlay.innerHTML='<section role="alertdialog" aria-modal="true" aria-labelledby="removeHeading" aria-describedby="removeHint">'+
  '<h2 id="removeHeading">Remove from Continue Watching?</h2><p id="removeHint">This clears the saved position for <strong>'+escapeHTML(caption(item))+'</strong> on all devices using this profile. Your library and watched status stay the same.</p>'+
  '<div class="trackList"><button data-close>Cancel</button><button class="danger" data-remove>Remove</button></div></section>';
 presentLayer(overlay);focus(overlay.querySelector('[data-close]'));
 overlay.onclick=async event=>{
  event.stopPropagation();
  if(loading)return;
  const button=event.target.closest('button');
  if(!button&&event.target!==overlay)return;
  clearPointer();
  if(!button||button.hasAttribute('data-close')){dismissLayer(overlay);focus($('.removeResume'));return}
  button.innerHTML=activity('Removing');loading=true;
  try{
   await pendingStop;
   if(!overlay.isConnected)return;
   const result=await api('/UserItems/'+enc(item.Id)+'/UserData',{PlaybackPositionTicks:0},item.disk);
   if(!overlay.isConnected)return;
   if(result&&result.PlaybackPositionTicks>0)throw Error('The server kept the saved position.');
   const clear=x=>{if(itemKey(x)===itemKey(item))x.UserData={...x.UserData,PlaybackPositionTicks:0,PlayedPercentage:0}};
   clear(item);
   for(const r of rows){
    r.items.forEach(clear);
    if(r.resume){
     r.items=r.items.filter(x=>itemKey(x)!==itemKey(item));r.total=r.items.length;
     r.pos=Math.max(0,Math.min(r.pos,r.total-1))
    }
   }
   if(lastStopped===itemKey(item))lastStopped=null;
   previousPlays.delete(itemKey(item));
   dismissLayer(overlay);
   if($('.watchActions')){
    $('.watchActions').innerHTML='<button class="primaryPlay" data-action="play">'+icon('play')+'Play</button>'+downloadControl();
    focus($('.primaryPlay'))
   }else{$('.removeResume').remove();focus($('#options button'))}
   toast('Removed from Continue Watching')
  }catch(err){
   if(overlay.isConnected){button.textContent='Retry';toast(err.message);focus(overlay.querySelector('[data-close]'))}
  }finally{if(item===current)loading=false}
 }
}
// Keep only version identifiers and track preferences, never signed media URLs.
const previousPlays=new Map();
function releaseSummary(s){
 const l=streamLabel(s,0);
 return [l.quality==='Other'?'':l.quality,l.title,l.size||l.rate].filter(Boolean).join(' · ')
}
function versionKey(s){
 const release=releaseId(s);
 return {Id:s.Id,Path:release?'/remux/'+release+'/':''}
}
function recordVersion(p){
 const key=itemKey(p.item);
 const track=t=>t&&({Index:t.Index,Language:t.Language,Codec:t.Codec,Channels:t.Channels,IsForced:t.IsForced});
 previousPlays.delete(key);
 if(p.video.ended&&!p.failed)return;
 if(previousPlays.size>=32)previousPlays.delete(previousPlays.keys().next().value);
 previousPlays.set(key,{
  actual:versionKey(p.source),requested:p.requested,summary:releaseSummary(p.source),
  audio:track(p.streams.find(t=>t.Type==='Audio'&&t.Index===p.audio)),
  subtitle:track(p.desiredSub),off:!p.desiredSub&&!p.autoTV,burn:p.burn
 })
}
function versionNotice(previous,source){
 const notice=$('.versionNotice')||document.createElement('p');
 notice.className='versionNotice';notice.setAttribute('role','status');
 notice.textContent='Previous version unavailable ('+previous+'). Review this replacement before playing ('+releaseSummary(source)+').';
 $('.watch').before(notice)
}
async function detail(x,season,sourceId,position=0,exact=false,quick=false,failedSource=null,prepared=null){
 if(!exact&&!versions.has(x))x=chooseLibraryItem(x);
 current=x;info=null;
 const e=page(caption(x),'<div id="detail" class="facts">'+escapeHTML(facts(x))+'</div><p class="desc">'+escapeHTML(x.Overview)+'</p><div id="options" tabindex="-1" aria-label="Playback options">'+skeleton+'</div>',x);
 const options=$('#options');
 favoriteControl(x);enrichTitle(x,e);
 try{
  if(x.Type==='Series'){
   const seasons=await seasonList(x);if(e!==epoch)return;
   if(!seasons.length)throw Error('No seasons available.');
   $('#options').innerHTML='<select id="season" aria-label="Season">'+seasons.map(s=>opt(s.Id,s.Name,s.Id===season)).join('')+'</select><div class="choices"></div>';
   const select=$('#season');if(document.activeElement===options)focus(select);
   async function episodes(){
    const sid=select.value;$('.choices').innerHTML=skeleton;
    try{const result=await episodesIn(x,seasons,select.selectedIndex);
     if(epoch!==e||sid!==select.value)return;
     choices=result;
     $('.choices').innerHTML=choices.map(episodeChoice).join('')||'<p>No episodes available.</p>'
    }catch(err){if(e===epoch&&sid===select.value){$('.choices').innerHTML=btn('Retry','retry','choice');toast(err.message)}}
   }
   select.onchange=episodes;await episodes();
   if(e===epoch&&season&&document.activeElement===select)focus($('.choices').children[position]);
   return
  }
  const preferences=prepared?prepared.config:api('/Users/Me',undefined,x.disk).then(user=>user.Configuration||{}).catch(()=>({}));
  const result=prepared?prepared.listing:await titleSources(x);
  if(e!==epoch)return;
  const sources=result.sources;
  if(!sources.length)throw Error(x.disk?'Jellyfin could not open this file.':'No streams available for this title.');
  const config=await preferences;if(e!==epoch)return;
  const streamingOnly=useDisk()&&!x.disk&&x.Type==='Episode'&&!versions.has(x);
  const prior=previousPlays.get(itemKey(x));
  const previous=prior&&(!sourceId||sourceId===prior.actual.Id||sourceId===prior.requested.Id)?prior:null;
  let index=sources.findIndex(s=>previous?sameRelease(s,previous.actual):s.Id===sourceId);
  // Remux can give the selected listing a different playback ID.
  if(index<0&&previous)index=sources.findIndex(s=>sameRelease(s,previous.requested));
  info={...result,config,index:Math.max(0,index),previous:index<0?null:previous,labels:sources.map(streamLabel),streamingOnly};
  const resume=Math.floor(((x.UserData||{}).PlaybackPositionTicks||0)/1e7);
  const progress=progressOf(x);
  const saved=resume>0;
  const main='<button class="primaryPlay" data-action="'+(saved?'resume':'play')+'">'+icon('play')+(saved?'Resume':'Play')+'</button>';
  const time=saved?'<div class="playProgress"><span>'+clock(resume)+' elapsed</span><span>'+progress.left+'</span></div>'+(progress.percent?'<div class="progressLine"><i style="width:'+progress.percent+'%"></i></div>':''):'';
  const source=x.disk&&sources.length===1?'<div id="source" class="diskFile"></div>':'<button id="source" aria-haspopup="dialog" data-action="streams"></button>';
  options.innerHTML='<div class="watch"><div class="watchActions">'+time+main+(saved?btn('Start over','play','restart'):'')+downloadControl()+(saved?removeButton():'')+'</div><div class="settings">'+sourceSwitch(x)+source+'<div id="tracks"></div></div></div>'+episodeActions(x);
  tracks();
  if(previous&&index<0)versionNotice(previous.summary,sources[0]);
  else if(!previous&&failedSource&&!sources.some(s=>sameRelease(s,failedSource)))versionNotice(releaseSummary(failedSource),sources[0]);
  if(streamingOnly&&!sourceId||$('.versionNotice')&&!x.disk){
   const button=$('.primaryPlay');
   button.dataset.action='streams';button.textContent='Choose stream'
  }
  if(document.activeElement===options){
   focus($('.primaryPlay'));
   if(quick&&!$('.versionNotice'))await play(saved)
  }
 }catch(err){if(e===epoch){
  options.innerHTML='<p>'+escapeHTML(err.message)+'</p>'+btn('Retry','retry')+(x.Type!=='Series'&&progressOf(x).ticks?removeButton():'')+(x.Type!=='Series'?sourceSwitch(x):'');
  if(document.activeElement===options)focus($('#options button'))
 }}
}
function profile(){if(!onTV)return browserProfile();return {Name:'Jellybrid webOS',MaxStreamingBitrate:120000000,MaxStaticBitrate:120000000,
 DirectPlayProfiles:[{Type:'Video',Container:'mkv,mp4,m4v,ts',VideoCodec:'hevc,h264,vp9,av1',AudioCodec:'aac,ac3,eac3,mp3,flac,opus'}],
 TranscodingProfiles:[{Type:'Video',Container:'ts',Protocol:'hls',Context:'Streaming',VideoCodec:'h264,hevc',AudioCodec:'aac,ac3,eac3',MaxAudioChannels:'6'}],
 SubtitleProfiles:[{Format:'vtt',Method:'External'}]}}
const audioOK=t=>(onTV?/^(aac|ac3|eac3|mp3|flac|opus)$/i:/^(aac|mp3|opus|vorbis)$/i).test(t.Codec);
function language(code){
 const key=String(code||'').trim().toLowerCase().split(/[-_]/)[0];
 return ({en:'eng',english:'eng',ru:'rus',russian:'rus',fr:'fra',fre:'fra',de:'deu',ger:'deu',es:'spa',it:'ita',ja:'jpn',pt:'por',ko:'kor',zh:'zho',chi:'zho',nl:'nld',dut:'nld'})[key]||key
}
function preferredTrack(list,config,subtitle,serverIndex,local=false){
 const target=language(subtitle?config.SubtitleLanguagePreference:config.AudioLanguagePreference)||'eng';
 if(subtitle&&config.SubtitleMode==='None')return;
 function score(t){
  const name=[t.Title,t.DisplayTitle].join(' ');
  const lang=language(t.Language);
  const match=lang===target||((!lang||lang==='und')&&target==='eng'&&/\b(english|eng)\b/i.test(name));
  if(subtitle&&(!match||config.SubtitleMode==='OnlyForced'&&!t.IsForced))return -1;
  return (match?100:0)+(local&&subtitle&&t.IsExternal&&textSub(t)&&!forcedCaption(t)?6:0)+(/commentary|audio description/i.test(name)?0:40)+
   ((subtitle?textSub(t):audioOK(t))?20:0)+(subtitle&&(t.IsForced||/forced/i.test(name))?0:10)+
   (/sdh|hearing impaired/i.test(name)||t.IsHearingImpaired?0:5)+(t.Index===serverIndex?2:0)+(t.IsDefault?1:0)
 }
 let best,high=-1;
 for(const t of list){const rank=score(t);if(rank>high){high=rank;best=t}}
 return best
}
function streamLabel(s,i){
 const name=String(s.Name||'').replace(/\s+/g,' ');
 const video=(s.MediaStreams||[]).find(t=>t.Type==='Video')||{};
 const width=video.Width||0;
 const height=video.Height||0;
 const quality=width>=3700||height>=2160?'4K':width>=1800||height>=1080?'1080p':width>=1200||height>=720?'720p':width||height?'Other':
  /\b(2160p?|4k|uhd)\b/i.test(name)?'4K':/\b1080[pi]?\b/i.test(name)?'1080p':/\b720p?\b/i.test(name)?'720p':'Other';
 const format=/\bremux\b/i.test(name)?'Remux':/blu[ -]?ray|bdrip/i.test(name)?'Blu-ray':/web[ .-]?dl/i.test(name)?'WEB-DL':/web[ .-]?rip/i.test(name)?'WEBRip':'';
 const hdr=videoFormat(s).range;
 const codecs=(video.Codec||'')+' '+name;
 const codec=/hevc|[hx]\.?265/i.test(codecs)?'HEVC':/av1/i.test(codecs)?'AV1':/[hx]\.?264|avc/i.test(codecs)?'H.264':'';
 const audio=/atmos/i.test(name)?'Atmos':/truehd/i.test(name)?'TrueHD':/dts-hd/i.test(name)?'DTS-HD':/DD\+|EAC3/i.test(name)?'DD+':/AAC/i.test(name)?'AAC':'';
 const sizeMatch=name.match(/\b(\d+(?:[.,]\d+)?)\s*([GMT]i?B)\b/i);
 const rateMatch=name.match(/\b(\d+(?:[.,]\d+)?)\s*M(?:bps|b\/s)\b/i);
 const size=sizeMatch?sizeMatch[1]+' '+sizeMatch[2]:s.Size>0?(s.Size/1e9).toFixed(1)+' GB':'';
 const rate=rateMatch?rateMatch[1]+' Mbps':s.Bitrate>0?(s.Bitrate/1e6).toFixed(1)+' Mbps':'';
 const provider=(name.match(/\b(Comet|Torrentio|MediaFusion|StremThru|Jackettio|TorBox|Prowlarr|Zilean)\b/ig)||[]).pop();
 const fallback=name.replace(/[^\w\u00c0-\u2fff .-]/g,' ').replace(/\s+/g,' ').trim();
 const title=[s.local?'Local file':'',format,hdr].filter(Boolean).join(' · ')||fallback.slice(0,48)||s.Container||'Stream '+(i+1);
 return {quality,title,size,rate,details:[(s.MediaStreams||[]).some(t=>availableSub(t)&&language(t.Language)==='eng')?'EN CC':'',codec,audio,provider].filter(Boolean).join(' · ')||'Stream '+(i+1)}
}
function guessed(source){
 return source.Remux&&source.Remux.Source==='filename_guess'
}
function needsCheck(source){
 return guessed(source)||!(source.MediaStreams||[]).some(t=>t.Type==='Audio')
}
// A source-specific PlaybackInfo request asks Remux to inspect that release.
// Keep one in flight and discard queued checks when focus moves.
function scheduleCheck(i){
 const state=info,p=state.picker;
 clearTimeout(p.timer);
 p.pending=null;
 if(current.disk||!needsCheck(state.sources[i])||p.results.has(i))return;
 p.timer=setTimeout(()=>{
  if(info!==state||state.picker!==p)return;
  p.pending=i;checkFocused(state,p)
 },900)
}
async function checkFocused(state,p){
 if(p.pending==null||state.picker!==p||info!==state)return;
 if(state.checking!=null){showChecks(p.pending,p.filters[p.filter]);return}
 const i=p.pending,source=state.sources[i];
 p.pending=null;state.checking=i;
 const redraw=()=>{if(info===state&&state.picker===p&&p.ids[p.pos]===i)showChecks(i,p.filters[p.filter])};
 redraw();
 try{
  const result=await api('/Items/'+current.Id+'/PlaybackInfo?UserId='+auth.user+'&MediaSourceId='+enc(source.Id),{
   UserId:auth.user,MediaSourceId:source.Id,DeviceProfile:profile(),MaxStreamingBitrate:120000000,
   IsPlayback:false,EnableDirectPlay:true,EnableDirectStream:true,EnableTranscoding:true
  });
  if(info!==state||screen!=='page')return;
  const exact=(result.MediaSources||[]).find(s=>s.Id===source.Id);
  const file=t=>(t.Path||'').match(/^\/remux\/([^/]+)/);
  if(!exact||file(source)&&file(exact)&&file(source)[1]!==file(exact)[1])p.results.set(i,'Remux could not verify this exact release.');
  else if(needsCheck(exact))p.results.set(i,'No track details returned by Remux.');
  else{
   state.sources[i]={...exact,local:!!current.disk};
   state.labels[i]=streamLabel(state.sources[i],i);
   if(state.index===i&&!loading)tracks();
   const row=$('#streamList [data-stream="'+i+'"] small');
   if(row)row.textContent=state.labels[i].details
  }
 }catch(_){p.results.set(i,'Check failed. Reopen the list to retry.')}
 finally{
  state.checking=null;
  if(info===state&&state.picker){
   const active=state.picker;
   if(active.ids[active.pos]===i)showChecks(i,active.filters[active.filter]);
   if(state.picker.pending===i)state.picker.pending=null;
   checkFocused(state,state.picker)
  }
 }
}
function filterChecks(source,quality,filter,config){
 const all=source.MediaStreams||[];
 const audio=all.filter(t=>t.Type==='Audio'),subs=all.filter(availableSub);
 const known=!needsCheck(source);
 const checks=[];
 const qualityKnown=quality!=='Other'||all.some(t=>t.Type==='Video'&&(t.Width||t.Height));
 checks.push({name:'Quality',value:qualityKnown?quality:'Unknown',ok:qualityKnown?filter==='All'||filter===quality:null});
 function addLanguage(name,tracks,preference,forced){
  const target=language(preference)||'eng';
  const names={eng:'English',rus:'Russian',spa:'Spanish',fra:'French',deu:'German',jpn:'Japanese',ita:'Italian',por:'Portuguese',kor:'Korean',zho:'Chinese',nld:'Dutch'};
  const candidates=tracks.filter(t=>!forced||t.IsForced);
  const match=candidates.some(t=>language(t.Language)===target);
  const unknown=candidates.some(t=>!t.Language||language(t.Language)==='und');
  checks.push({name,value:(names[target]||target.toUpperCase())+(forced?' · Forced':''),ok:!known?null:match?true:unknown?null:false})
 }
 addLanguage('Audio',audio,config.AudioLanguagePreference,false);
 if(config.SubtitleMode!=='None')addLanguage('Subtitles',subs,config.SubtitleLanguagePreference,config.SubtitleMode==='OnlyForced');
 return checks
}
function showChecks(i,filter){
 const checks=filterChecks(info.sources[i],info.labels[i].quality,filter,info.config);
 const count=checks.filter(c=>c.ok).length;
 const full=count===checks.length;
 const heading=full?'All '+checks.length+' match':count+' of '+checks.length+' confirmed';
 const rows=checks.map(c=>{
  const state=c.ok?'yes':c.ok===false?'no':'unknown';
  return '<div class="checkRow"><span>'+c.name+'</span><strong>'+escapeHTML(c.value)+'</strong><b class="'+state+'" aria-label="'+(c.ok?'Match':c.ok===false?'Unavailable':'Unknown')+'">'+(c.ok?'✓':c.ok===false?'×':'?')+'</b></div>'
 }).join('');
 const notes=[];
 if(checks.some(c=>c.ok===false))notes.push('×  Unavailable on this stream');
 if(needsCheck(info.sources[i])){
  notes.push(current.disk?'Jellyfin has no track details for this file.':info.picker.results.get(i)||(info.checking===i?activity('Checking tracks with Remux'):info.picker.pending===i?activity('Waiting for Remux'):'Pause here to check tracks'))
 }else if(checks.some(c=>c.ok===null))notes.push('?  Missing language or quality information');
 $('#streamChecks').innerHTML='<div class="checkTitle">'+escapeHTML(caption(current))+'</div><div class="eyebrow">Stream '+(i+1)+' of '+info.sources.length+'</div><h2'+(full?' class="matched"':'')+'>'+heading+'</h2>'+rows+'<p>'+notes.join('<br>')+'</p>'
}
function openStreams(){
 if(loading)return;
 const overlay=document.createElement('div');overlay.id='streams';
 const heading=current.disk?'Choose local file':'Choose stream';
 overlay.innerHTML='<section role="dialog" aria-modal="true" aria-label="'+heading+'"><div class="streamHeading"><h2>'+heading+'</h2><button data-close aria-label="Close">'+icon('close')+'</button></div><div id="qualities"></div><div id="streamList"></div><footer><span>← → Quality &nbsp; · &nbsp; ↑ ↓ Browse &nbsp; · &nbsp; OK Select</span><b></b></footer></section>';
 overlay.insertAdjacentHTML('afterbegin','<aside id="streamChecks" aria-live="polite"></aside>');
 presentLayer(overlay);
 const filters=['All','4K','1080p','720p','Other'].filter(q=>q==='All'||info.labels.some(s=>s.quality===q));
 info.picker={filters,filter:0,ids:info.labels.map((s,i)=>i),pos:info.index,results:new Map()};
 overlay.onclick=e=>{
  e.stopPropagation();
  const b=e.target.closest('button');
  if(e.target===overlay||b&&b.hasAttribute('data-close'))closeStreams();
  else if(b&&b.dataset.filter!=null)filterStreams(Number(b.dataset.filter));
  else if(b&&b.dataset.stream!=null)closeStreams(Number(b.dataset.stream))
 };
 drawStreams()
}
function filterStreams(filter){
 const p=info.picker;
 p.filter=(filter+p.filters.length)%p.filters.length;
 p.ids=info.labels.map((s,i)=>i).filter(i=>!p.filter||info.labels[i].quality===p.filters[p.filter]);
 p.pos=Math.max(0,p.ids.indexOf(info.index));drawStreams()
}
function drawStreams(){
 clearPointer();
 const p=info.picker,start=Math.max(0,Math.min(p.pos-2,p.ids.length-5));
 $('#qualities').innerHTML=p.filters.map((q,i)=>'<button data-filter="'+i+'" aria-pressed="'+(p.filter===i)+'">'+q+'</button>').join('');
 $('#streamList').innerHTML=(onTV?p.ids.slice(start,start+5):p.ids).map(i=>{
  const s=info.labels[i];
  return '<button data-stream="'+i+'" aria-pressed="'+(i===info.index)+'"><b>'+(s.quality==='Other'?'#'+(i+1):s.quality)+'</b><span>'+escapeHTML(s.title)+'<small>'+escapeHTML(s.details)+'</small></span><span>'+escapeHTML(s.size)+'<small>'+escapeHTML(s.rate)+'</small></span><i>'+(i===info.index?'✓':'')+'</i></button>'
 }).join('');
 highlightStream(p.pos)
}
// Preview the row under the cursor without rebuilding or shifting the list.
function highlightStream(pos,move=true){
 const p=info.picker;
 p.pos=pos;
 $('#streams footer b').textContent=(p.pos+1)+' / '+p.ids.length;
 showChecks(p.ids[p.pos],p.filters[p.filter]);
 scheduleCheck(p.ids[p.pos]);
 const target=$('#streamList [data-stream="'+p.ids[p.pos]+'"]');
 if(!move)return;
 if(onTV)focus(target);else webFocus(target,!target.matches(':hover'))
}
function closeStreams(index){
 clearTimeout(info.picker.timer);dismissLayer($('#streams'));delete info.picker;
 if(index!=null&&$('.primaryPlay[data-action=streams]')){
  if($('.versionNotice'))$('.versionNotice').remove();
  const resume=!!$('.playProgress'),button=$('.primaryPlay');
  button.dataset.action=resume?'resume':'play';button.innerHTML=icon('play')+(resume?'Resume':'Play')
 }
 if(index!=null&&index!==info.index){info.previous=null;info.index=index;tracks()}
 focus($('#source'))
}
function streamKey(k){
 const p=info.picker;
 if([461,27,8].includes(k))closeStreams();
 else if(k===13){const active=document.activeElement;if(active.closest('#streams')&&active.matches('button'))active.click();else closeStreams(p.ids[p.pos])}
 else if(k===37||k===39)filterStreams(p.filter+(k===37?-1:1));
 else if([38,40,33,34].includes(k)){
  p.pos=Math.max(0,Math.min(p.ids.length-1,p.pos+({38:-1,40:1,33:-5,34:5})[k]));if(onTV)drawStreams();else highlightStream(p.pos)
 }
}
function tracks(){
 const s=info.sources[info.index],all=guessed(s)?[]:s.MediaStreams||[],audio=all.filter(t=>t.Type==='Audio');
 sourceLabel();
 const sub=all.filter(availableSub);
 const prior=info.previous;
 const preferred=prior&&prior.audio?resolveTrack(s,prior.audio,'Audio',info.config):preferredTrack(audio,info.config,false,s.DefaultAudioStreamIndex);
 const selected=prior&&prior.off?null:prior&&prior.subtitle?resolveTrack(s,prior.subtitle,'Subtitle',info.config,prior.burn):preferredTrack(automaticSubs(s),info.config,true,s.DefaultSubtitleStreamIndex,s.local);
 info.explicitSubtitle=!!(prior&&(prior.off||prior.burn));
 info.trackChoices={audio,sub:sub.length?[{Title:'Off',Index:-1},...sub]:[]};
 const row=(key,label,track)=>{
  const value=track?track.Index:-1;
  if(!info.trackChoices[key].length)return '<div class="setting missing"><span>'+label+'</span><strong>'+(all.length?'Unavailable':'Checked at playback')+'</strong></div>';
  return '<button class="setting" id="'+key+'" value="'+Number(value)+'" data-action="pick:'+key+'" aria-haspopup="dialog"><span>'+label+'</span><strong>'+escapeHTML(track?trackName(track):'Off')+'</strong><b>›</b></button>'
 };
 $('#tracks').innerHTML=row('audio','Audio',preferred)+row('sub','Subtitles',selected);
}
function trackName(t){
 if(t.Index===-1)return 'Off';
 const label=trackLabel(t),warning=trackNumber(t,info.trackChoices.sub)+burnLabel(info.sources[info.index],t);
 if(t.DisplayTitle)return label+warning;
 const name=!t.Title&&language(t.Language)==='eng'?'English':label;
 return [name,trackDetail(t)].filter(Boolean).join(' · ')+warning
}
function openTrackMenu(key){
 if(loading)return;
 const control=$('#'+key),list=info.trackChoices[key];
 const overlay=document.createElement('div');overlay.id='trackDialog';
 overlay.innerHTML='<section role="dialog" aria-modal="true" aria-labelledby="trackHeading"><div class="streamHeading"><h2 id="trackHeading">'+(key==='audio'?'Audio':'Subtitles')+'</h2><button aria-label="Close" data-close>'+icon('close')+'</button></div><div class="trackList">'+list.map(t=>{
  const selected=t.Index===Number(control.value);
  return '<button data-index="'+Number(t.Index)+'" aria-pressed="'+selected+'">'+escapeHTML(trackName(t))+(selected?icon('check'):'')+'</button>'
 }).join('')+'</div></section>';
 presentLayer(overlay);
 overlay.onclick=e=>{
  e.stopPropagation();
  const button=e.target.closest('button');
  if(!button&&e.target!==overlay)return;
  if(button&&button.dataset.index!=null){
   const t=list.find(t=>t.Index===Number(button.dataset.index));
   if(key==='sub')info.explicitSubtitle=true;
   control.value=t.Index;control.querySelector('strong').textContent=trackName(t)
  }
  dismissLayer(overlay);focus(control)
 };
 focusTrack(overlay.querySelector('[aria-pressed=true]')||overlay.querySelector('[data-index]'))
}
function focusTrack(button){
 if(!button)return;
 focus(button);button.scrollIntoView({block:'nearest'})
}
function trackDialogKey(k,el){
 if($('#trackDialog.discoverMenu')){collectionMenuKey(k,el);return}
 if($('#trackDialog.downloads')){downloadsKey(k,el);return}
 if([461,27,8,37].includes(k))$('#trackDialog [data-close]').click();
 else if(k===13)el.click();
 else if(k===38)focusTrack(el.previousElementSibling);
 else if(k===40)focusTrack(el.nextElementSibling)
}
function mediaUrl(path,item){
 const disk=item&&item.disk,origin=disk?jellyHost:host,u=new URL(path,origin);
 if(u.origin!==origin)throw Error('Unexpected media server');
 // Video elements and native HLS requests don't carry our API headers.
 // Jellyfin Web uses ApiKey. Remux accepts its own api_key format.
 for(const key of Array.from(u.searchParams.keys()))if(/^api_?key$/i.test(key))u.searchParams.delete(key);
 u.searchParams.set(disk?'ApiKey':'api_key',serverSession(disk).token);return u.href
}
function report(p,kind){
 if(!p.started||p.failed&&kind!=='/Stopped')return;
 const v=p.video;
 return api('/Sessions/Playing'+kind,{ItemId:p.item.Id,MediaSourceId:p.source.Id,PlaySessionId:p.sid,PositionTicks:Math.round((p.failed||v.seeking||v.error?p.last:v.currentTime)*1e7),IsPaused:v.paused,PlayMethod:p.method,AudioStreamIndex:p.audio,SubtitleStreamIndex:Math.max(-1,p.sub)},p.item.disk).catch(()=>{})
}
function stopPlayer(moving=false,continuingSession=false){
 const p=player;if(!p)return;
 player=null;document.body.classList.remove('playing');if(!continuingSession)pendingStop=report(p,'/Stopped');clearInterval(p.interval);clearTimeout(p.hide);
 if(p.started)lastStopped=itemKey(p.item);
 if(p.started||p.failed)recordVersion(p);
 const ended=p.video.ended&&!p.failed;clearInterval(p.countdown);detachHls(p);clearSub(p);p.video.pause();p.video.removeAttribute('src');p.video.load();
 if(!p.item.UserData)p.item.UserData={};
 p.item.UserData.PlaybackPositionTicks=ended?0:Math.round(p.last*1e7);
 if(ended)p.item.UserData.Played=true;
 if(!moving){playbackHistory(false);returning=true;endParty();return detail(p.item,undefined,p.source.Id,0,true,false,p.failed?p.source:null)}
}
async function play(resume,retry=null,continuing=false){
 if(!info||loading)return;loading=true;
 if(!continuing&&$('.primaryPlay[data-action=streams]')){loading=false;browseSources();return}
 const e=epoch,s=retry?retry.source:info.sources[info.index];
 const audio=retry?retry.audio:$('#audio')?Number($('#audio').value):undefined;
 const sub=retry?retry.sub:$('#sub')?Number($('#sub').value):-1;
 const selected=retry?retry.desiredSub:(s.MediaStreams||[]).find(t=>t.Type==='Subtitle'&&t.Index===sub);
 const manualBurn=retry?retry.burn:info.explicitSubtitle&&!!selected&&!textSub(selected);
 const requestedBurn=retry?retry.burn:!!selected&&!textSub(selected)&&(manualBurn||!onTV||videoFormat(s).range==='SDR');
 const start=retry?retry.last:resume?Math.floor(((current.UserData||{}).PlaybackPositionTicks||0)/1e7):0;
 try{
  const waiting=document.createElement('div');
  waiting.id='opening';waiting.setAttribute('role','status');
  if(continuing)waiting.className='openingNext';
  waiting.innerHTML=activity(current.disk?'Opening local file':'Opening stream');if(!retry)app.appendChild(waiting);
  const result=await playbackInfo(current,{MediaSourceId:s.Id,AudioStreamIndex:audio,SubtitleStreamIndex:requestedBurn?sub:-1,DeviceProfile:profile(),MaxStreamingBitrate:120000000,EnableDirectPlay:true,EnableDirectStream:true,EnableTranscoding:true,IsPlayback:true});
  if(e!==epoch)return;
  const source=resolvedSource(result,s),sid=result.PlaySessionId||info.session;
  const changed=!retry&&info.previous&&!sameRelease(info.previous.actual,source);
  if(changed||!sameRelease(s,source)&&(retry||s.local||releaseId(s)||!s.Name||s.Name!==source.Name||s.Size&&s.Size!==source.Size)){
   if(retry)throw Error('This version is no longer available. Choose another version.');
   // A different release must be selected explicitly, even when it is the only fallback.
   const previous=changed?info.previous.summary:releaseSummary(s);
   info.sources[info.index]=source;info.labels[info.index]=streamLabel(source,info.index);
   info.previous=null;tracks();
   versionNotice(previous,source);focus($('.primaryPlay'));return
  }
  const direct=mediaUrl('/Videos/'+current.Id+'/stream?Static=true&MediaSourceId='+enc(source.Id)+'&PlaySessionId='+enc(sid)+'&DeviceId='+enc(id),current);
  const streams=source.MediaStreams||[];
  const chosen=resolveTrack(source,(s.MediaStreams||[]).find(t=>t.Type==='Audio'&&t.Index===audio),'Audio',info.config);
  const index=chosen&&chosen.Index;
  const captionsOff=retry?!selected&&!retry.autoTV:
   (!!$('#sub')&&sub===-1&&info.explicitSubtitle)||(continuing&&!selected&&info.config.SubtitleMode==='None');
  const captionTrack=captionsOff||selected&&selected.native?null:selected&&selected.online?selected:resolveTrack(source,selected,'Subtitle',info.config,manualBurn);
  const burn=!!captionTrack&&!textSub(captionTrack);
  const audioTracks=streams.filter(t=>t.Type==='Audio');
  const needsSelection=audioTracks.some(t=>t.Index!==index&&(t===audioTracks[0]||t.IsDefault))||audioTracks.some(t=>t.Index===index&&!audioOK(t));
  const trans=trackUrl(current,source,sid,index,burn?captionTrack.Index:-1);
  if(retry){
   if(player!==retry)return;
   const priorAudio=retry.streams.find(t=>t.Type==='Audio'&&t.Index===audio);
   if(retry.burn!==burn||priorAudio&&(!chosen||language(priorAudio.Language)!==language(chosen.Language))||
      selected&&!selected.native&&(!captionTrack||language(selected.Language)!==language(captionTrack.Language)))
    throw Error('This version’s tracks changed. Review your audio and subtitles in details.');
   stopPlayer(true,!!sid&&sid===retry.sid)
  }
  playbackHistory(true);
  reset('player',playerView(current));
  const v=$('video');
  const useHls=retry&&retry.method==='Transcode'||burn||source.SupportsDirectPlay===false||needsSelection||browserNeedsHls(source);
  const p=player={video:v,source,requested:retry?retry.requested:versionKey(s),item:current,sid,audio:index,streams,trans,start,burn,sub:burn?captionTrack.Index:-1,method:useHls?'Transcode':'DirectPlay',last:start,started:false};
  p.autoTV=!captionsOff&&!captionTrack;p.desiredSub=captionTrack;
  p.autoSubtitles=!info.explicitSubtitle&&info.config.SubtitleMode!=='OnlyForced';
  wirePlayer(p);
  if(retry){p.onlineTracks=retry.onlineTracks;p.delays=retry.delays;p.autoSubtitles=retry.autoSubtitles;if(selected&&selected.native)p.restoreNative=selected.Language}
  offerEpisodes(p);syncPlayback(p);
  if(onTV&&videoFormat(source).hdr&&burn)toast('Burned-in subtitles use SDR. Select a text track or Off to restore original video.');
  else if(!captionsOff&&!captionTrack&&onTV&&videoFormat(source).hdr&&preferredTrack(streams.filter(availableSub),info.config,true,source.DefaultSubtitleStreamIndex))toast('Keeping HDR. Only burn-in subtitles matched your preference.');
  else if(selected&&!captionTrack)toast('This version has no matching subtitles.')
  attachVideo(p,useHls?trans:direct,useHls);
  if(captionTrack&&!burn)setCaption(p,captionTrack).catch(err=>{if(player===p)toast(err.message)});

 }catch(err){
  if(epoch===e){
   if(retry&&$('#failureMessage'))$('#failureMessage').textContent=err.message;
   else toast(err.message)
  }
 }finally{
  if(epoch===e){loading=false;if($('#opening'))$('#opening').remove()}
 }
}
function action(a){
 const [op,i,j]=a.split(':');
 switch(op){
 case 'fullscreen':toggleFullscreen();break;
 case 'watched':markWatched();break;
 case 'allEpisodes':allEpisodes();break;
 case 'autoplay':localStorage.setItem('auto:'+profileKey(),autoplayEnabled()?'off':'on');$('.autoPref').textContent=autoplayLabel();if($('#account'))$('.autoPref').setAttribute('aria-checked',autoplayEnabled());break;
 case 'rail':scrollRail(Number(i),j);break;
 case 'pairRemote':openConnect('remote');break;
 case 'connect':openConnect();break;
 case 'setup':remember();setup(true);break;
 case 'mode':draft=i;advanceSetup();break;
 case 'setupBack':setup(changingSetup);break;
 case 'cancelSetup':back();break;
 case 'streams':browseSources();break;
 case 'version':switchVersion(i==='local');break;
 case 'download':openDownloads(true);break;
 case 'downloads':openDownloads(false);break;
 case 'favorite':toggleFavorite();break;
 case 'heroSave':toggleFavorite(rows[i].items[j],$('.heroHeart'));break;
 case 'quickPlay':row=Number(i);rows[row].pos=Number(j);remember();openCard(rows[row].items[j],true);break;
 case 'library':enterLibrary();break;
 case 'discover':if($('#discoverGrid'))focusContent();else{remember();discover()}break;
 case 'filter':discoverMenu(i);break;
 case 'discoverCard':{
  openDiscovery(gridRow(),Number(i));break
 }
 case 'moreTrending':{
  const r=gridRow();r.paused=false;
  if(!r.items.length)discover(r);
  else{
   const more=$('#tiles .discoverEmpty');if(more)more.remove();
   pageMore(r,$('#tiles'),renderGrid)
  }
  break
 }
 case 'favorites':if(!$('#favoritesGrid'))remember();favorites(0,i);break;
 case 'favoriteCard':favoriteRow.pos=Number(i);remember();detail(favoriteRow.items[Number(i)]);break;
 case 'quick':login();break;case 'manual':login(true);break;
 case 'home':if(screen!=='home')remember();home();break;case 'refresh':home(true);break;
 case 'search':if($('#find'))focus($('#find input'));else{remember();search()}break;
 case 'account':if(!$('#account')){remember();account()}break;
 case 'subtitleSettings':openSubtitleSettings();break;
 case 'removeResume':confirmRemoval();break;
 case 'askLogout':account(true);break;case 'cancelLogout':back();break;
 case 'pick':openTrackMenu(i);break;
 case 'logout':signout();break;case 'back':back();break;
 case 'grid':{
  const control=$('#libraryGrid #tabs.condensed .picked');
  if(control)collectionMenu('shelf',control,'Collection',row,()=>rows.map((r,n)=>[n,r.name]),grid);
  else{if(screen!=='grid')remember();grid(Number(i))}
  break
 }
 case 'card':row=Number(i);rows[row].pos=Number(j);remember();openCard(rows[row].items[j]);break;
 case 'item':remember(Number(i));detail(choices[i]);break;
 case 'retry':detail(current,$('#season')&&$('#season').value);break;
 case 'resume':case 'play':play(op==='resume');break;
 case 'stop':stopPlayer();break;case 'pause':toggle();break
 }
}
app.onclick=e=>{if(e.target.matches('.desc.expandable'))e.target.classList.toggle('expanded');const b=e.target.closest('[data-action]');if(b)action(b.dataset.action);else if(player)toggle()};
// Hover has a target only over a control. Pointer mode also spans gaps,
// screen changes and dialogs, while DOM focus stays ready for the D-pad.
let pointed=null;
function clearPointer(){
 if(pointed)pointed.classList.remove('pointed');
 pointed=null
}
function showNavigationFocus(){
 clearPointer();
 document.body.classList.remove('usingCursor')
}
function pointAt(e){
 if(e.pointerType==='touch'||e.sourceCapabilities&&e.sourceCapabilities.firesTouchEvents)return;
 const target=e.target.closest('button,select,input,#seek');
 document.body.classList.toggle('usingCursor',true);
 if(pointed===target)return;
 clearPointer();
 if(!target)return;
 pointed=target;target.classList.add('pointed');
 if(target.hasAttribute('data-stream')){
  const p=info.picker,pos=p.ids.indexOf(Number(target.dataset.stream));
  if(pos>=0&&pos!==p.pos)highlightStream(pos)
 }else if(screen==='home'&&target.classList.contains('poster')){
  const r=rows[Number(target.closest('.shelf').dataset.row)];
  showHero(r,r.items[Number(target.dataset.n)])
 }
}
// Connect lives outside #app. Handle both layers, including a click after
// using the D-pad with the cursor stationary over a button.
for(const type of ['mousemove','pointermove','pointerdown'])document.addEventListener(type,pointAt);
document.addEventListener('mouseleave',clearPointer);
if(onTV)document.addEventListener('cursorStateChange',e=>{
 if(e.detail&&e.detail.visibility)document.body.classList.add('usingCursor');
 else showNavigationFocus()
});
function stepShelf(step,allowHeader){
 let next=row+step;
 while(rows[next]&&!rows[next].items.length)next+=step;
 if(next<0&&allowHeader){focusHero();return}
 if(!rows[next])return;
 row=next;renderRows()
}
function stepGrid(step){
 const r=gridRow();
 if(!r||!r.items.length)return;
 const width=columns(),next=Math.floor(r.pos/width)+step;
 if(r.discover&&step>0&&!r.complete&&r.pos+width>=r.items.length){
  const pos=r.pos,anchor=document.activeElement;
  r.paused=false;
  if(!r.advancing)r.advancing=load(r).then(()=>{
   if(gridRow()!==r||r.pos!==pos||document.activeElement!==anchor||next*width>=r.items.length)return;
   r.pos=Math.min(r.items.length-1,pos+width);renderGrid()
  }).catch(()=>toast('Could not load more. Scroll to retry.')).finally(()=>{r.advancing=null});
  return
 }
 if(next<0||next*width>=r.items.length)return;
 r.pos=Math.min(r.items.length-1,r.pos+step*width);
 renderGrid()
}
// Resolve the visible surface first. A wheel turn never confirms a choice,
// changes the season, or seeks the video underneath a menu.
let lastWheel;
function wheelNavigate(e){
 if(!onTV||$('#connection'))return;
 if(e.ctrlKey||e.metaKey||e.defaultPrevented)return;
 const delta=e.type==='wheel'?e.deltaY:-(e.wheelDeltaY||e.wheelDelta);
 if(!delta)return;
 const step=delta>0?1:-1,k=step>0?40:38;
 const streams=$('#streams'),tracks=$('#trackDialog'),choices=$('.choices .choice');
 const editor=$('#subtitleEditor');
 if(!editor&&!streams&&!tracks&&!(player&&player.menu)&&screen!=='home'&&screen!=='grid'&&!choices&&!$('#account')&&screen!=='setup')return;
 e.preventDefault();
 // Some engines dispatch both event types for one physical detent.
 const time=performance.now();
 if(lastWheel&&lastWheel.type!==e.type&&lastWheel.step===step&&time-lastWheel.time<45)return;
 lastWheel={type:e.type,step,time};
 showNavigationFocus();
 const el=document.activeElement;
 if(screen==='setup'){focus(step>0?el.nextElementSibling:el.previousElementSibling);return}
 if(editor){subtitleKey(k);return}
 if(streams){streamKey(k);return}
 if(tracks){trackDialogKey(k,el);return}
 if(player){playerKey(player,k);return}
 if(screen==='home'){if($('#shelves').dataset.ready)stepShelf(step,false);return}
 if(screen==='grid'){stepGrid(step);return}
 if($('#account')){if(el.closest('#account'))pageKey(k,el);else if(step>0)focus($('#account button'));return}
 if(el.closest('.choices'))pageKey(k,el);
 else if(step>0)focus(choices);
 else $('.page').scrollTop=0
}
if(onTV)for(const event of ['wheel','mousewheel']){
 window.addEventListener(event,wheelNavigate,{capture:true,passive:false})
}
// Each direction follows the visible group. A boundary keeps focus in place.
function focusHero(){
 const r=rows[row];
 if(r&&r.items[r.pos])showHero(r,r.items[r.pos]);
 const target=$('#hero button')||$('header button');
 if(onTV)focus(target);else webFocus(target)
}
function pageKey(k,el){
 if(el.closest('#account')){
  const list=Array.from(document.querySelectorAll('#account button')),i=list.indexOf(el);
  if(k===38)focus(list[i-1]||$('.pageBack'));else if(k===40)focus(list[i+1]);
  return
 }
 if(el.closest('.episodeTools')){
  if(k===38)focus($('.primaryPlay'));
  else if(k===37||k===39)focus(k===37?el.previousElementSibling:el.nextElementSibling);
  return
 }
 if(el.id==='favorite'){
  if(k===38)focus($('.pageBack'));
  if(k===40)focus($('.primaryPlay,#season,#options button')||$('#options'));
  return
 }
 if(k===38&&$('#favorite')&&el.matches('.primaryPlay,#season,[data-action=retry]')){focus($('#favorite'));return}
 if(el.closest('#sourceMode')){
  if(k===37)focus(el.previousElementSibling||$('.primaryPlay,[data-action=retry]'));
  if(k===39)focus(el.nextElementSibling);
  if(k===38)focus($('#options > .removeResume')||$('[data-action=retry]')||$('.pageBack'));
  if(k===40)focus($('button#source,#tracks button,.episodeTools button'));
  return
 }
 if(k===40&&el.matches('#options > button')&&el.nextElementSibling&&el.nextElementSibling.id==='sourceMode'){
  focus($('#sourceMode [aria-pressed=true]'));return
 }
 if(el.closest('.watch')){
  const primary=$('.primaryPlay'),stream=$('.settings button');
  const settings=Array.from(document.querySelectorAll('.settings > button,#tracks button'));
  const n=settings.indexOf(el);
  if(n>=0){
   if(k===37)focus(primary);
   if(k===38)focus(n?settings[n-1]:$('#sourceMode [aria-pressed=true]')||$('.pageBack'));
   if(k===40)focus(settings[n+1]||$('.episodeTools button'))
  }else if(k===39)focus($('#sourceMode [aria-pressed=true]')||stream);
  else if(k===38)focus(el===primary?$('.pageBack'):el.previousElementSibling);
  else if(k===40)focus(el.nextElementSibling||$('.episodeTools button'));
  return
 }
 if(el.closest('#find')){
  if(k===38)focus($('.pageBack'));
  if(k===40)focus($('.choice')||$('#find button'));
  if(k===37){if(el.tagName==='INPUT'&&verticalNav())focusSection();else focus($('#find input'))}
  if(k===39)focus($('#find button'));
  return
 }
 if(el.classList.contains('choice')){
  if(el.closest('#results')){
   const grid=$('#results'),cols=getComputedStyle(grid).gridTemplateColumns.split(' ').length;
   const i=Number(el.dataset.n),items=grid.children;
   if(k===37&&i%cols)focus(items[i-1]);
   else if(k===37&&verticalNav())focusSection();
   if(k===39&&i%cols!==cols-1)focus(items[i+1]);
   if(k===38)focus(i<cols?$('#find input'):items[i-cols]);
   if(k===40&&(Math.floor(i/cols)+1)*cols<items.length)focus(items[Math.min(i+cols,items.length-1)]);
   return
  }
  if(k===38)focus(el.previousElementSibling||$('#season')||$('#find input'));
  if(k===40)focus(el.nextElementSibling);
  return
 }
 if(k===38)focus(el.matches('#options button + .removeResume')?el.previousElementSibling:$('.pageBack'));
 if(k===40)focus($('#season')?$('.choice'):el.nextElementSibling)
}
document.addEventListener('keydown',e=>{
 showNavigationFocus();
 const k=e.keyCode,el=document.activeElement;
 if(!onTV&&k===27&&fullscreenActive()){e.preventDefault();toggleFullscreen();return}
 if($('#connection'))return;
 const dialog=$('#subtitleEditor')||$('#streams')||$('#trackDialog')||$('#playFailure')||$('#picker:not([hidden])')||$('#episodePrompt.upNext:not([hidden])');
 if(k===9&&dialog){e.preventDefault();cycleFocus(dialog,e.shiftKey);return}
 if($('#subtitleEditor')){e.preventDefault();subtitleKey(k,e.repeat);return}
 if($('#streams')){e.preventDefault();streamKey(k);return}
 if($('#trackDialog')){e.preventDefault();trackDialogKey(k,el);return}
 if(player){
  if(!onTV&&k===9)player.keyboard=true;
  if(!onTV&&k===13&&!player.failed&&!player.menu&&!player.counting&&el.matches('#hud button')){
   e.preventDefault();if(!e.repeat)el.click();return
  }
  if([461,27,8,13,32,415,19,37,39,412,417,413,38,40].includes(k)){
   e.preventDefault();playerKey(player,k)
  }
  return
 }
 if(k===461||k===27||k===8&&el.tagName!=='INPUT'){e.preventDefault();back();return}
 if(el.tagName==='SELECT'&&(k===37||k===39)){
  e.preventDefault();el.selectedIndex=Math.max(0,Math.min(el.length-1,el.selectedIndex+(k===37?-1:1)));
  el.dispatchEvent(new Event('change'));return
 }
 if(el.tagName==='INPUT'&&![38,40].includes(k)){
  if(!(k===39&&el.closest('#find')&&el.selectionStart===el.value.length))return
 }
 if(k===13&&el.tagName==='BUTTON'){e.preventDefault();if(!e.repeat)el.click();return}
 if(screen==='home'&&(k===405||k===71)){remember();grid(row);return}
 if(k<37||k>40)return;e.preventDefault();
 if(el.closest('header')){headerKey(k,el);return}
 if(el.classList.contains('pageBack')){
  if(k===37||k===38)focusSection();
  else if(screen==='grid')focus($('#tabs .picked'));
  else focusContent();
  return
 }
 if(k===37&&verticalNav()&&(el.matches('.primaryPlay,#favorite,#account button,.choice:not(.poster)')||
  el.closest('#tabs')&&(!el.previousElementSibling||el.closest('#tabs.condensed'))||el.closest('#tiles')&&gridRow().pos%columns()===0)){focusSection();return}
 if(screen==='page'){pageKey(k,el);return}
 if(screen==='setup'){if(changingSetup&&k===37){focusSection();return}focus([37,38].includes(k)?el.previousElementSibling:el.nextElementSibling);return}
 if(screen==='login'){
  if(changingSetup&&k===37&&!el.closest('.panel')){focusSection();return}
  if(el.closest('.panel')){
   const inputs=Array.from(document.querySelectorAll('.panel input,.panel button')),index=inputs.indexOf(el);
   if(k===38||k===37)focus(inputs[index-1]||$('.login [data-action]'));
   else if(k===40)focus(inputs[index+1])
  }else if(k===39||k===40)focus(el.nextElementSibling||$('.panel input,.panel button'));
  else if(el.classList.contains('setupBack'))focus(el.previousElementSibling);
  return
 }
 if(screen==='grid'){
  const r=gridRow();
  if(el.closest('#tabs')){
   if(k===40){if(r.discover){if(r.items.length)renderGrid()}else if(el.classList.contains('picked'))renderGrid();else el.click()}
   else if(k===38)focus($('.pageBack'));
   else if(el.closest('#tabs.condensed')){if(k===39)el.click()}
   else focus(k===37?el.previousElementSibling:el.nextElementSibling);
  }else if(k===38&&r.pos<columns())focus($('#tabs .picked'));
  else if(k===38||k===40)stepGrid(k===38?-1:1);
  else{
   if(k===37&&r.pos%columns()===0||k===39&&r.pos%columns()===columns()-1)return;
   r.pos=Math.max(0,Math.min(r.items.length-1,r.pos+(k===37?-1:1)));renderGrid()
  }
  return
 }
 if(screen==='home'&&el.classList.contains('viewAll')){
  row=Number(el.closest('.shelf').dataset.row);
  if(k===37)focus($('header button'));
  else if(k===38)focusHero();
  else if(k===40||k===39)focus($('#row'+row+' [data-n="'+rows[row].pos+'"]'));return
 }
 if(screen==='home'&&el.closest('.heroActions')){
  if(k===38)focus($('header button'));
  if(k===37)focus(el.previousElementSibling||$('header button'));
  if(k===39)focus(el.nextElementSibling);
  if(k===40)renderRows();
  return
 }
 if(screen==='home'&&rows.length&&el.closest('.poster')){
  row=Number(el.closest('.shelf').dataset.row);rows[row].pos=Number(el.dataset.n);
  if(k===37&&rows[row].pos===0||k===39&&rows[row].pos===rows[row].items.length-1){focus($('#row'+row+' .viewAll'));return}
  if(k===38||k===40){stepShelf(k===38?-1:1,true);return}
  const r=rows[row];r.pos=Math.max(0,Math.min(r.items.length-1,r.pos+(k===37?-1:1)));
  renderRows();return
 }
 if(k===38)focus($('header button'))
});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&player)player.video.pause()});
window.addEventListener('pagehide',()=>{if(player)report(player,'/Stopped')});
if(connected())home(true);else setup();
 readInvite();
