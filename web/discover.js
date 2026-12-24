'use strict';

symbols.discover='<circle cx="12" cy="12" r="9.5"/><path d="M16.8 7.2 14 14l-6.8 2.8L10 10z"/>';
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
async function discoverPage(r){
 const type=r.kind.replace(/^local/,'');
 let query='IncludeItemTypes='+type;
 if(r.local)query+='&IsMissing=false&CollapseBoxSetItems=false';
 if(r.genre)query+='&Genres='+enc(r.genre);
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
 const buttons=Object.keys(discoverFields).map(key=>{
  const val=escapeHTML(discoverOption(r,key));
  return '<button class="'+(r.active===key?'picked':'')+'" data-action="filter:'+key+'" aria-haspopup="dialog" aria-label="'+discoverFields[key]+', '+val+'"><span>'+val+'</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>'
 }).join('');
 const e=reset('grid','<section id="discoverGrid" class="collection" aria-label="Discover"><div class="collectionBar">'+
  pageBack()+'<h1>Discover</h1><div id="tabs">'+buttons+'</div><div id="gridCount" role="status"></div></div>'+
  '<div id="window"><div id="tiles">'+placeholders+'</div></div></section>','discover');
 $('#discoverGrid').catalog=r;
 for(const b of document.querySelectorAll('#tabs button'))b.removeAttribute('aria-pressed');
 const control=$('#tabs .picked');
 focus(control);
 try{
  if(!r.items.length&&!r.complete)await load(r);
  if(epoch!==e)return;
  if(r.items.length)renderGrid(!restore);
  else{
   $('#gridCount').textContent='0 titles';
   $('#tiles').innerHTML='<p class="discoverEmpty">No matching titles. Try a different genre or sort order.</p>'
  }
 }catch(_){
  if(epoch!==e)return;
  $('#tiles').innerHTML='<p class="discoverEmpty">Could not load titles. Select a filter to retry.</p>'
 }
}
async function discoverGenres(r){
 const names=new Set(),type=r.kind.replace(/^local/,'');
 const path='/Genres?Recursive=true&UserId='+enc(serverSession(r.local).user)+'&IncludeItemTypes='+type;
 for(let offset=0;;){
  const page=await api(path+'&Limit=100&StartIndex='+offset,undefined,r.local);
  const list=page.Items||[],size=names.size;
  for(const g of list)if(g.Name)names.add(g.Name);
  offset+=list.length;
  if(size===names.size||offset>=(page.TotalRecordCount||0))break
 }
 for(const title of r.items)for(const name of title.Genres||[])names.add(name);
 if(r.genre)names.add(r.genre);
 return [['','All genres'],...Array.from(names).sort((a,b)=>a.localeCompare(b)).map(name=>[name,name])]
}
async function discoverMenu(key){
 const r=gridRow(),control=$('[data-action="filter:'+key+'"]');
 const overlay=document.createElement('div');
 overlay.id='trackDialog';overlay.className='discoverMenu '+key;
 overlay.innerHTML='<section role="dialog" aria-modal="true" aria-labelledby="trackHeading"><div class="streamHeading"><h2 id="trackHeading">'+discoverFields[key]+'</h2><button aria-label="Close" data-close>'+icon('close')+'</button></div><div class="trackList">'+activity('Loading genres')+'</div></section>';
 presentLayer(overlay);focus(overlay.querySelector('[data-close]'));
 let options=[];
 overlay.onclick=e=>{
  e.stopPropagation();
  const b=e.target.closest('button');
  if(!b&&e.target!==overlay)return;
  clearPointer();dismissLayer(overlay);
  if(b&&b.dataset.index!=null){
   const value=options[Number(b.dataset.index)][0];
   if(value!==r[key]||!r.items.length){
    const next=discoveryRow({...r,[key]:value},key);
    if(next.local!==r.local)next.genre='';
    discover(next);return
   }
  }
  focus(control)
 };
 const list=overlay.querySelector('.trackList');
 try{
  options=key==='kind'?discoverTypes():key==='sort'?discoverSorts(r.local):await discoverGenres(r);
  if(!overlay.isConnected)return;
  list.innerHTML=options.map(([value,label],i)=>'<button data-index="'+i+'" aria-pressed="'+(r[key]===value)+'">'+
   escapeHTML(label)+(r[key]===value?icon('check'):'')+'</button>').join('');
  focusTrack(list.querySelector('[aria-pressed=true]')||list.firstElementChild)
 }catch(_){
  list.textContent='Genres are unavailable. Close and try again.'
 }
}
function discoverMenuKey(k,el){
 const panel=$('#trackDialog'),close=panel.querySelector('[data-close]'),list=panel.querySelector('.trackList');
 if([461,27,8].includes(k)){close.click();return}
 if(k===13){el.click();return}
 const index=Number(el.dataset.index),cols=getComputedStyle(list).gridTemplateColumns.split(' ').length;
 if(el===close){if(k===40)focusTrack(list.querySelector('[aria-pressed=true]')||list.firstElementChild);return}
 if(k===38)focusTrack(list.children[index-cols]||close);
 if(k===40)focusTrack(list.children[Math.min(index+cols,list.children.length-1)]);
 if(k===37&&index%cols)focusTrack(el.previousElementSibling);
 if(k===39&&index%cols<cols-1)focusTrack(el.nextElementSibling)
}
