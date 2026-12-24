'use strict';

const diskFields='Overview,Genres,ProviderIds';
function itemKey(x){return (x.disk?'jf:':'rm:')+x.Id}
function availableServers(){return [true,false].filter(disk=>disk?useDisk():useStream())}
function asItems(data,disk){
 return (data.Items||[]).filter(x=>!disk||!x.IsMissing&&x.LocationType!=='Virtual').map(x=>({...x,disk}))
}
async function itemList(disk,query,start,limit){
 const result=await api('/Items?'+query+'&Recursive=true&Fields='+(disk?diskFields:fields)+
  '&UserId='+serverSession(disk).user+'&EnableUserData=true&StartIndex='+start+'&Limit='+limit,undefined,disk);
 return {items:asItems(result,disk),total:result.TotalRecordCount,count:(result.Items||[]).length}
}
async function allItems(disk,query){
 const list=[];
 for(let next=0;;){
  const page=await itemList(disk,query,next,100);
  list.push(...page.items);next+=page.count;
  if(!page.count||next>=(page.total||0))return list
 }
}
async function combined(query,limitAll=false){
 const replies=await Promise.all(availableServers().map(async disk=>{
  try{return limitAll?await allItems(disk,query):(await itemList(disk,query,0,40)).items}
  catch(error){return error}
 }));
 if(replies.every(r=>r instanceof Error))throw replies[0];
 const local=replies.filter(Array.isArray).flat().filter(x=>x.disk);
 const remote=replies.filter(Array.isArray).flat().filter(x=>!x.disk);
 const out=local.slice();
 for(const x of remote){
  const match=matchingTitle(x,local);
  if(match){match.remuxId=x.Id;match.alsoFavorite=limitAll}
  else out.push(x)
 }
 if(replies.some(r=>r instanceof Error))toast('One server could not be reached. Showing available titles.');
 if(limitAll)out.sort((a,b)=>a.Name.localeCompare(b.Name));
 return out
}
async function getResume(){
 const chunks=await Promise.all(availableServers().map(async disk=>{
  const user=serverSession(disk).user;
  const path=disk?'/UserItems/Resume?UserId='+user+'&IsMissing=false':'/Users/'+user+'/Items/Resume?EnableUserData=true';
  try{return asItems(await api(path+'&IncludeItemTypes=Movie,Episode&Limit=100&Fields='+(disk?diskFields:fields),undefined,disk),disk)}
  catch(_){return (rows.find(r=>r.resume)||{items:[]}).items.filter(x=>!!x.disk===disk)}
 }));
 return chunks.flat().sort((a,b)=>String((b.UserData||{}).LastPlayedDate||'').localeCompare(String((a.UserData||{}).LastPlayedDate||'')))
}
function chooseLibraryItem(x){
 if(!useDisk()||x.disk||!['Movie','Series'].includes(x.Type))return x;
 const shelf=rows.find(r=>r.disk&&r.name===(x.Type==='Movie'?'My Movies':'My Shows'));
 const local=shelf&&matchingTitle(x,shelf.items);
 if(!local)return x;
 return {...local,remuxId:x.Id,alsoFavorite:savedFavorite(x)}
}
function providerKeys(x){
 const ids=x.ProviderIds||{};
 return ['Imdb','Tmdb','Tvdb'].filter(key=>ids[key]).map(key=>key+'.'+ids[key])
}
async function remoteMatch(x){
 const providers=providerKeys(x);
 if(!providers.length)return;
 const query='IncludeItemTypes='+x.Type;
 const page=await itemList(false,query+'&AnyProviderIdEquals='+enc(providers.join(',')),0,8);
 const match=matchingTitle(x,page.items);
 if(match||!x.Name)return match;
 // Search can discover a title outside the Remux catalog. Still require
 // its IDs to match so a similar title never replaces a custom cut.
 const search=await itemList(false,query+'&SearchTerm='+enc(x.Name),0,30);
 return matchingTitle(x,search.items)
}
async function remoteSeries(x){
 if(!useStream())return null;
 if(!x.disk)return x.Id;
 if(x.remuxId)return x.remuxId;
 const match=await remoteMatch(x);
 return match&&match.Id
}
// Scope a source choice to this visit. Keep each server's item identity,
// playback position and selected file separate from the library shelves.
const versions=new WeakMap();
function linkVersions(local,stream){
 versions.set(local,{other:stream});
 versions.set(stream,{other:local})
}
function sourceSwitch(x){
 if(!useDisk()||!useStream())return '';
 if(!versions.has(x)){
  if(!x.disk)return '';
  const canMatch=x.Type==='Movie'?providerKeys(x).length:x.SeriesId&&!episodeContext.has(x);
  if(!x.remuxId&&!canMatch)return ''
 }
 const option=(disk,name)=>'<button data-action="version:'+name.toLowerCase()+'" aria-pressed="'+(disk===!!x.disk)+'">'+name+'</button>';
 return '<div id="sourceMode" role="group" aria-label="Playback source">'+option(true,'Local')+option(false,'Stream')+'</div>'
}
async function streamVersion(x){
 let id=x.remuxId;
 if(!id&&x.Type==='Episode'){
  const ctx=await locateEpisode(x);
  if(ctx)id=ctx.list[ctx.n].remuxId
 }
 if(!id)return x.Type==='Movie'?remoteMatch(x):null;
 const result=await fetchItem(false,id);
 if(result&&result.Id===id&&result.Type===x.Type)return {...result,disk:false}
}
async function switchVersion(disk){
 const x=current,e=epoch,control=$('#sourceMode');
 if(!control||loading||disk===!!x.disk)return;
 loading=true;control.setAttribute('aria-busy','true');
 const status=document.createElement('div');
 status.className='sourcePending';status.innerHTML=activity('Finding matching version');
 control.after(status);
 try{
  if(!versions.has(x)){
   const other=await streamVersion(x);
   if(e!==epoch)return;
   if(!other)throw Error('No matching version found on Remux. Your local file is still selected.');
   linkVersions(x,other)
  }
  const pair=versions.get(x);
  if(info)pair.sourceId=info.sources[info.index].Id;
  const target=pair.other;
  await detail(target,undefined,versions.get(target).sourceId,0,true)
 }catch(err){if(e===epoch)toast(err.message)}
 finally{if(e===epoch){loading=false;control.removeAttribute('aria-busy');status.remove()}}
}
async function seasonList(x){
 const fetchSeasons=async(disk,id)=>asItems(await api('/Shows/'+enc(id)+'/Seasons?UserId='+serverSession(disk).user+(disk?'&IsMissing=false':''),undefined,disk),disk);
 const local=x.disk?fetchSeasons(true,x.Id):Promise.resolve([]);
 const streaming=async()=>{
  const id=await remoteSeries(x);
  return id?(await fetchSeasons(false,id)).map(s=>({...s,remuxSeries:id})):[]
 };
 const [disk,remote]=await Promise.all([local,x.disk?streaming().catch(()=>[]):streaming()]);
 if(!x.disk)return remote;
 return mergeSeasons(disk,remote)
}
async function episodeList(x,season){
 const fetchEpisodes=async(disk,series,sid)=>{
  const result=await api('/Shows/'+enc(series)+'/Episodes?UserId='+serverSession(disk).user+'&SeasonId='+enc(sid)+'&Fields='+(disk?diskFields+'&IsMissing=false':fields),undefined,disk);
  return asItems(result,disk).filter(a=>!a.SeasonId||a.SeasonId===sid)
 };
 if(!x.disk)return (await fetchEpisodes(false,x.Id,season.Id)).map(ep=>({...ep,streamingOnly:useDisk()}));
 const local=season.disk?fetchEpisodes(true,x.Id,season.Id):Promise.resolve([]);
 const remote=season.remuxSeason?fetchEpisodes(false,season.remuxSeries,season.remuxSeason):Promise.resolve([]);
 const [left,right]=await Promise.all([local,season.disk?remote.catch(()=>[]):remote]);
 return mergeEpisodes(left,right)
}
// Match by provider IDs, never by title alone. A fan cut and a retail
// release can have the same name, and even the same episode numbers.
function matchingTitle(x,items){
 const ids=x.ProviderIds||{};
 for(const key of ['Imdb','Tmdb','Tvdb']){
  if(!ids[key])continue;
  const match=items.find(y=>y.Type===x.Type&&y.ProviderIds&&y.ProviderIds[key]===ids[key]&&
   !['Imdb','Tmdb','Tvdb'].some(k=>ids[k]&&y.ProviderIds[k]&&ids[k]!==y.ProviderIds[k]));
  if(match)return match
 }
}
function mergeSeasons(local,remote){
 const merged=local.map(s=>({...s,disk:true}));
 for(const season of remote){
  const found=merged.find(s=>s.IndexNumber!=null&&s.IndexNumber===season.IndexNumber);
  if(found){found.remuxSeason=season.Id;found.remuxSeries=season.remuxSeries}
  else merged.push({...season,remuxSeason:season.Id})
 }
 return merged.sort((a,b)=>(a.IndexNumber==null?Infinity:a.IndexNumber)-(b.IndexNumber==null?Infinity:b.IndexNumber))
}
function mergeEpisodes(local,remote){
 const merged=local.map(x=>({...x,disk:true}));
 for(const ep of remote){
  const found=merged.find(x=>x.IndexNumber!=null&&ep.IndexNumber>=x.IndexNumber&&
   ep.IndexNumber<=(x.IndexNumberEnd||x.IndexNumber)&&x.ParentIndexNumber===ep.ParentIndexNumber);
  if(found){if(ep.IndexNumber===found.IndexNumber)found.remuxId=ep.Id}
  else merged.push({...ep,streamingOnly:true})
 }
 return merged.sort((a,b)=>(a.IndexNumber||0)-(b.IndexNumber||0))
}
function episodeChoice(x,n){
 const local=x.disk;
 const label=local?'Local file':x.streamingOnly?'Streaming only':'';
 const played=(x.UserData||{}).Played,progress=progressOf(x);
 const thumb=x.ImageTags&&x.ImageTags.Primary?'<span class="still"><img alt="" loading="lazy" src="'+escapeHTML(image(x,'Primary',240))+'"><i class="bar" style="width:'+progress.percent+'%"></i></span>':'';
 const meta=[progress.left||runtime(x.RunTimeTicks),x.Overview].filter(Boolean).join(' · ');
 return '<button data-action="item:'+n+'" class="choice episode">'+thumb+'<span class="episodeTitle">'+escapeHTML(caption(x))+
  (label||played?'<small class="episodeStatus '+(local?'onDisk':'')+'">'+(played?icon('check'):'')+escapeHTML(label||'Watched')+'</small>':'')+(meta?'<em>'+escapeHTML(meta)+'</em>':'')+'</span></button>'
}
function provider(s){
 const meta=s.Remux&&s.Remux.ProviderInfo;
 return meta&&(meta.source||meta.Source)||''
}
function usable(s){
 return s.Id&&!/^0+$/.test(s.Id.replace(/-/g,''))&&!/no (compatible )?streams/i.test(s.Name||'')
}
function remoteSource(s){return usable(s)&&!['DAS Movies','DAS TV'].includes(provider(s))}
function playbackInfo(x,body){
 const params=new URLSearchParams({UserId:serverSession(x.disk).user});
 if(body.MediaSourceId)params.set('MediaSourceId',body.MediaSourceId);
 const request={...body,UserId:serverSession(x.disk).user};
 if(x.disk)delete request.IsPlayback;
 return api('/Items/'+enc(x.Id)+'/PlaybackInfo?'+params,request,x.disk)
}
async function titleSources(x){
 const result=await playbackInfo(x,{MaxStreamingBitrate:120000000,EnableDirectPlay:true,
  EnableDirectStream:true,EnableTranscoding:true,DeviceProfile:profile(),IsPlayback:false});
 const sources=(result.MediaSources||[]).filter(x.disk?usable:remoteSource).map(s=>({...s,local:!!x.disk}));
 return {sources,session:result.PlaySessionId}
}
function browseSources(){
 if(!loading&&info&&!$('#streams'))openStreams()
}
function sourceLabel(){
 const s=info.sources[info.index],label=info.labels[info.index];
 const type=s.local?'Local file':info.streamingOnly?'Streaming only':'Stream '+(info.index+1)+' of '+info.sources.length;
 const title=s.local?label.title.replace(/^Local file( · )?/,''):label.title;
 const details=s.local?[label.quality==='Other'?'':label.quality,title,(s.Container||'').toUpperCase(),label.size||label.rate]:[label.quality,title,label.size||label.rate];
 $('#source').innerHTML='<span><small>'+type+'</small>'+escapeHTML(details.filter(Boolean).join(' · ')||s.Name||'Jellyfin')+'</span>'+($('#source').tagName==='BUTTON'?'<b>›</b>':'')
}

const heartIcon='<svg class="heartIcon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21 3.9 13A5.8 5.8 0 0 1 12 4.7 5.8 5.8 0 0 1 20.1 13Z"/></svg>';
function savedFavorite(x){return !!(x.alsoFavorite||x.UserData&&x.UserData.IsFavorite)}
function paintFavorite(button,x){
 const saved=savedFavorite(x);
 button.setAttribute('aria-pressed',String(saved));
 button.setAttribute('aria-label',saved?'Remove from Favorites':'Add to Favorites');
 button.innerHTML=onTV||button.classList.contains('heroHeart')?icon('favorites'):heartIcon+(saved?'Saved':'Favorite')
}
function favoriteControl(x){
 if(!['Movie','Series'].includes(x.Type))return;
 const title=$('.page h1'),wrap=document.createElement('div'),button=document.createElement('button');
 wrap.className='titleLine';button.id='favorite';button.dataset.action='favorite';
 title.before(wrap);wrap.appendChild(title);wrap.appendChild(button);
 paintFavorite(button,x)
}
async function toggleFavorite(item=current,button=$('#favorite')){
 const user=primarySession();
 if(!button||button.hasAttribute('aria-busy'))return;
 const save=!savedFavorite(item);
 button.setAttribute('aria-busy','true');
 try{
  if(item.disk){
   if(!save&&item.alsoFavorite&&item.remuxId)await api('/UserItems/'+enc(item.remuxId)+'/UserData',{IsFavorite:false});
   if(save||item.UserData&&item.UserData.IsFavorite)
    await api('/UserFavoriteItems/'+enc(item.Id),undefined,true,save?'POST':'DELETE')
  }else{
   const result=await api('/UserItems/'+enc(item.Id)+'/UserData',{IsFavorite:save});
   if(result&&result.IsFavorite!=null&&result.IsFavorite!==save)throw Error('Remux did not save this change.')
  }
  if(primarySession()!==user)return;
  const update=x=>{
   if(itemKey(x)===itemKey(item)||item.disk&&!x.disk&&x.Id===item.remuxId){
    x.alsoFavorite=false;x.UserData={...x.UserData,IsFavorite:save}
   }
  };
  update(item);for(const r of rows)r.items.forEach(update);
  if(screen==='home'){
   for(const card of document.querySelectorAll('.shelf .poster')){
    const x=rows[card.closest('.shelf').dataset.row].items[card.dataset.n];
    const heart=card.querySelector('.savedHeart');
    if(!x)continue;
    if(heart&&!savedFavorite(x))heart.remove();
    if(!heart&&savedFavorite(x))card.querySelector('.cover').insertAdjacentHTML('beforeend','<i class="savedHeart" aria-label="Favorite">'+heartIcon+'</i>')
   }
   const hero=$('#hero');
   if(hero&&$('.heroHeart')){
    const [i,j]=hero.dataset.key.split(':');
    paintFavorite($('.heroHeart'),rows[i].items[j])
   }
   return
  }
  if(button.isConnected){
   if(statusBox.textContent.startsWith('Could not update Favorites.'))statusBox.hidden=true;
   paintFavorite(button,item)
  }
  else if($('#favorite')&&itemKey(current)===itemKey(item)){update(current);paintFavorite($('#favorite'),current)}
  else if($('#favoritesGrid'))favorites(favoriteRow.pos,favoriteRow.filter)
 }catch(err){if(button.isConnected)toast('Could not update Favorites. '+err.message)}
 finally{button.removeAttribute('aria-busy')}
}
let favoriteRow;
function gridRow(){
 const discover=$('#discoverGrid');
 return discover?discover.catalog:$('#favoritesGrid')?favoriteRow:rows[row]
}
async function favorites(position=0,filter='Movie,Series'){

 const r=favoriteRow={favorites:true,filter,pos:0,items:[],total:0};
 const tabs=[['Movie,Series','All favorites'],['Movie','Movies'],['Series','Shows']];
 const e=reset('grid','<section class="collection" id="favoritesGrid"><div class="collectionBar">'+pageBack()+'<div id="tabs">'+tabs.map(([id,title])=>btn(title,'favorites:'+id,id===filter?'picked':'')).join('')+'</div></div><div id="gridCount"></div><div id="window"><div id="tiles">'+placeholders+'</div></div></section>','favorites');
 focus($('#tabs .picked'));
 try{
  do{await load(r);if(epoch!==e)return}while(!r.complete&&r.items.length<=position);
  r.pos=Math.min(position,Math.max(0,r.items.length-1));renderGrid()
 }catch(err){if(epoch===e){$('#tiles').innerHTML='<p>Could not load favorites. Select the tab to retry.</p>';toast(err.message)}}
}
