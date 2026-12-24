'use strict';

symbols.discover='<circle cx="12" cy="12" r="9.5"/><path d="M16.8 7.2 14 14l-6.8 2.8L10 10z"/>';
Object.assign(symbols,{
 kind:symbols.movie,
 genre:'<path d="M3 4h9l9 9-8 8-10-10z"/><circle cx="8" cy="9" r="1"/>',
 sort:'<path d="M4 6h16M4 12h11M4 18h6"/>'
});
const discoverFields={kind:'Type',genre:'Genre',sort:'Sort by'};
function discoverTypes(){
 const choices=[];
 if(useStream())choices.push(['Movie','Movies'],['Series','Shows']);
 if(useDisk())choices.push(['localMovie',useStream()?'My Movies':'Movies'],['localSeries',useStream()?'My Shows':'Shows']);
 return choices
}
function discoverSorts(local){
 const common=[['New','New'],['CommunityRating','Top rated'],['SortName','A–Z']];
 return local?[...common,['PlayCount','Most played']]:
  [['PopularityDay','Popular'],common[0],['TrendingWeek','Trending'],...common.slice(1)]
}
function discoveryRow(filters={},active='kind'){
 const kind=filters.kind||discoverTypes()[0][0],local=kind.startsWith('local'),sorts=discoverSorts(local);
 const sort=sorts.some(([key])=>key===filters.sort)?filters.sort:sorts[0][0];
 return {discover:true,kind,local,sort,active,genre:filters.genre||'',pos:0,items:[],total:0,offset:0}
}
function liveDiscover(r){
 return window.JELLYBRID_SERVERS.discover===true&&!r.local&&r.sort!=='New'&&!r.indexed
}
function discoverCount(r){
 if(!r.discover)return r.total;
 const total=r.total.toLocaleString('en-US')+(r.capped?'+':'');
 return (r.local?'Jellyfin':r.live?'TMDB':'Remux')+' · '+(onTV&&r.items.length?(r.pos+1)+' / ':'')+total
}
async function livePage(r){
 const seen=new Set(r.items.map(x=>x.ProviderIds.Tmdb)),start=r.items.length;
 r.paused=false;
 // Weekly trending is a ranked feed. Walk it in order until the genre
 // matches, limiting each request for more results to ten upstream pages.
 for(let scanned=0;scanned<10;scanned++){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),22000);
  try{
   const response=await fetch('/discover',{method:'POST',redirect:'error',signal:ctrl.signal,
    headers:{'Content-Type':'application/json','X-Remux-Token':serverSession(false).token},
    body:JSON.stringify({kind:r.kind,genre:r.genre,sort:r.sort,page:r.offset+1})});
   if(!response.ok)throw Error('Catalog unavailable');
   const data=await response.json();
   if(data.indexed){
    if(r.offset)throw Error('Catalog changed');
    r.indexed=true;return false
   }
   r.live=true;r.types=data.genres;
   r.genres=new Map(data.genres[r.kind].map(g=>[g,g]));
   // Resolve a whole page of already-indexed titles at once. Their real
   // Remux IDs preserve saved hearts and playback progress in the grid.
   const ids=data.items.map(x=>'Tmdb.'+x.ProviderIds.Tmdb);
   const known=ids.length?await itemList(false,'IncludeItemTypes='+r.kind+'&AnyProviderIdEquals='+enc(ids.join(',')),0,ids.length).catch(()=>null):null;
   for(const x of data.items){
    const id=x.ProviderIds.Tmdb;
    if(seen.has(id))continue;
    seen.add(id);
    const match=known&&matchingTitle(x,known.items);
    r.items.push(match||x)
   }
   r.offset++;r.complete=!data.more;
   r.total=r.complete||data.total==null?r.items.length:data.total;
   r.capped=data.capped||(!r.complete&&data.total==null);
   if(r.complete||r.items.length>start||!$('#discoverGrid')||gridRow()!==r)return true
  }finally{clearTimeout(timer)}
 }
 r.paused=true;
 return true
}
async function openDiscovery(r,n){
 const x=r.items[n],e=epoch;
 r.pos=n;
 if(!x.discovery){remember();return openCard(x)}
 if(r.opening===n)return;
 r.opening=n;
 const card=$('#tiles [data-n="'+n+'"]');
 if(card)card.setAttribute('aria-busy','true');
 try{
  const match=await remoteMatch(x).catch(()=>null);
  if(e!==epoch||r.opening!==n||r.pos!==n||$('#trackDialog'))return;
  const target=match||chooseLibraryItem({...x,Id:undefined});
  if(!match&&!target.disk){toast('Remux could not match this title. Check remote search or try again.');return}
  if(match)r.items[n]=match;
  remember();openCard(target)
 }finally{
  if(r.opening===n)r.opening=null;
  if(card)card.removeAttribute('aria-busy')
 }
}
async function discoverPage(r){
 if(liveDiscover(r)){
  try{if(await livePage(r))return}
  catch(error){
   if(r.offset)throw error;
   r.indexed=true;
   if($('#discoverGrid')&&gridRow()===r)toast('Live Discover is unavailable. Showing the Remux catalog.')
  }
 }
 const type=r.kind.replace(/^local/,'');
 let query='IncludeItemTypes='+type;
 if(r.local)query+='&IsMissing=false&CollapseBoxSetItems=false';
 if(r.genre&&!r.genres){
  r.genres=await genreQueries(r);
  r.genre=relatedGenre(r.genre,r.genres)
 }
 if(r.genre)query+='&Genres='+enc(r.genres.get(r.genre));
 // Preserve the server's release windows and the order of verified premieres.
 const recent=!r.local&&r.sort==='New'&&rows.find(x=>!x.disk&&x.id&&x.name===(type==='Movie'?'New Movies':'New Shows'));
 if(recent)query+='&ParentId='+enc(recent.id);
 else{
  const sort=r.sort==='New'?(!r.local&&type==='Movie'?'DigitalReleaseDate':'PremiereDate'):r.sort;
  query+='&SortBy='+sort+'&SortOrder='+(sort==='SortName'?'Ascending':'Descending')
 }
 const page=await itemList(r.local,query,r.offset,48);
 const seen=new Set(r.items.map(x=>x.Id)),before=r.items.length;
 for(const item of page.items)if(!seen.has(item.Id)){seen.add(item.Id);r.items.push(item)}
 r.offset+=page.count;
 r.total=page.total==null?r.items.length:page.total;
 r.complete=!page.count||before===r.items.length||(page.total!=null?r.offset>=page.total:page.count<48);
 if(r.complete)r.total=r.items.length
}
function discoverOption(r,key){
 if(key==='kind')return discoverTypes().find(([k])=>k===r.kind)[1];
 if(key==='sort')return discoverSorts(r.local).find(([k])=>k===r.sort)[1];
 return r.genre||'All genres'
}
async function discover(r=discoveryRow(),restore=false){
 const buttons=Object.keys(discoverFields).map(key=>
  collectionButton(discoverOption(r,key),'filter:'+key,key,r.active===key,discoverFields[key])
 ).join('');
 const e=collectionGrid('discover','Discover',buttons);
 $('#discoverGrid').catalog=r;
 const control=$('#tabs .picked');
 focus(control);
 try{
  if(!r.items.length&&!r.complete)await load(r);
  if(epoch!==e)return;
  const genre=$('[data-action="filter:genre"]'),label=discoverOption(r,'genre');
  genre.querySelector('span').textContent=label;genre.setAttribute('aria-label','Genre, '+label);
  if(r.items.length)renderGrid(!restore);
  else{
   $('#gridCount').textContent=discoverCount(r)+' titles';
   $('#tiles').innerHTML=r.paused?btn('Check more trending titles','moreTrending','discoverEmpty'):'<p class="discoverEmpty">No matching titles. Try a different genre or sort order.</p>';
   if(r.paused)focus($('.discoverEmpty'))
  }
 }catch(_){
  if(epoch!==e)return;
  $('#tiles').innerHTML='<p class="discoverEmpty">Could not load titles. Select a filter to retry.</p>'
 }
}
// Remux's /Genres mixes movie and series names, even with IncludeItemTypes.
// Filters2 supplies the tags that actually match the selected type. Keep
// the individual tags, and translate combined choices into a server-side OR.
const genreGroups=[
 ['Sci-Fi & Fantasy','Science Fiction','Sci-Fi','Fantasy'],
 ['Action & Adventure','Action','Adventure'],
 ['War & Politics','War','Politics']
];
function genreOptions(names){
 const queries=new Map(Array.from(names,n=>[n,n]));
 for(const [label,...parts] of genreGroups){
  const present=parts.filter(n=>names.has(n));
  if(names.has(label))present.unshift(label);
  if(present.length>1)queries.set(label,present.join('|'))
 }
 return queries
}
function relatedGenre(name,queries){
 if(queries.has(name))return name;
 const family=genreGroups.find(g=>g.includes(name));
 return (family&&family.find(n=>queries.has(n)))||''
}
async function genreQueries(r){
 const type=r.kind.replace(/^local/,''),names=new Set();
 const params='?Recursive=true&UserId='+enc(serverSession(r.local).user)+'&IncludeItemTypes='+type;
 const filters=await api('/Items/Filters2'+params,undefined,r.local).catch(()=>null);
 if(filters&&Array.isArray(filters.Genres)){
  for(const g of filters.Genres){
   const name=typeof g==='string'?g:g.Name;
   if(name)names.add(name)
  }
 }else{
  // Older servers expose genre records with separate movie/series counts.
  for(let offset=0;;){
   const page=await api('/Genres'+params+'&Fields=ItemCounts&Limit=100&StartIndex='+offset,undefined,r.local);
   const list=page.Items||[];
   for(const g of list)if(g.Name&&g[type+'Count']!==0)names.add(g.Name);
   offset+=list.length;
   if(!list.length||offset>=(page.TotalRecordCount||0))break
  }
 }
 if(!names.size)for(const title of r.items)for(const name of title.Genres||[])names.add(name);
 return genreOptions(names)
}
async function discoverGenres(r){
 if(r.loading&&!r.genres)await r.loading;
 if(!r.live)r.genres=await genreQueries(r);
 return [['','All genres'],...Array.from(r.genres.keys()).sort((a,b)=>a.localeCompare(b)).map(name=>[name,name])]
}
function discoverMenu(key){
 const r=gridRow(),control=$('[data-action="filter:'+key+'"]');
 const choices=()=>key==='kind'?discoverTypes():key==='sort'?discoverSorts(r.local):discoverGenres(r);
 collectionMenu(key,control,discoverFields[key],r[key],choices,value=>{
  const next=discoveryRow({...r,[key]:value},key);
  if(next.local!==r.local)next.genre='';
  else if(r.live&&liveDiscover(next)){
   next.genre=relatedGenre(next.genre,new Set(r.types[next.kind]))
  }else if(next.kind===r.kind&&!r.live&&!liveDiscover(next))next.genres=r.genres;
  else if(liveDiscover(next)&&next.genre){
   const group=genreGroups.find(g=>g.includes(next.genre));
   if(group)next.genre=next.kind==='Series'?group[0]:group[0]==='War & Politics'?'War':next.genre
  }
  discover(next)
 })
}
