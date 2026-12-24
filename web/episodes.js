'use strict';

function autoplayEnabled(){return localStorage.getItem('auto:'+profileKey())!=='off'}
function autoplayLabel(){return 'Autoplay next episode · '+(autoplayEnabled()?'On':'Off')}
async function getNextShelf(){
 await pendingStop;
 const groups=await Promise.all(availableServers().map(async disk=>{
  try{
   const path='/Shows/NextUp?UserId='+enc(serverSession(disk).user)+'&EnableResumable=false&EnableUserData=true&Limit=24&Fields=Overview,ProviderIds';
   const data=await api(path,undefined,disk);
   return asItems(data,disk).filter(x=>x.Type==='Episode'&&!(x.UserData||{}).Played&&!progressOf(x).ticks)
  }catch(_){return []}
 }));
 const items=[];
 for(const x of groups.flat()){
  if(!items.some(y=>itemKey(y)===itemKey(x)||matchingTitle(x,[y])))items.push(x)
 }
 return items.length?{name:'Next Up',upNext:true,complete:true,items,total:items.length,pos:0}:null
}
// Retain the exact season and folder context, even for unmatched cuts with no IDs at providers.
const episodeContext=new WeakMap();
async function episodesIn(series,seasons,index){
 const list=await episodeList(series,seasons[index]);
 list.forEach((ep,n)=>{
  ep.SeriesName=ep.SeriesName||series.Name;
  if(!ep.SeriesId&&ep.disk===series.disk)ep.SeriesId=series.Id;
  episodeContext.set(ep,{series,seasons,index,list,n})
 });
 return list
}
async function locateEpisode(x){
 if(episodeContext.has(x))return episodeContext.get(x);
 if(!x.SeriesId)return;
 let series=chooseLibraryItem({Type:'Series',Id:x.SeriesId,Name:x.SeriesName,disk:x.disk});
 if(x.disk&&useStream()){
  const shelf=rows.find(r=>r.disk&&r.name==='My Shows');
  const local=shelf&&shelf.items.find(item=>item.Id===x.SeriesId);
  if(local)series=local;
  else{
   const data=await fetchItem(true,x.SeriesId).catch(()=>null);
   if(data&&data.Id===x.SeriesId)series={...data,disk:true}
  }
 }
 if(!x.disk&&useDisk()){
  const remote=await fetchItem(false,x.SeriesId).catch(()=>null);
  if(remote&&remote.Id)series=chooseLibraryItem({...remote,disk:false})
 }
 const seasons=await seasonList(series);
 let index=seasons.findIndex(s=>s.Id===x.SeasonId||x.SeasonId&&s.remuxSeason===x.SeasonId);
 if(index<0&&x.ParentIndexNumber!=null)index=seasons.findIndex(s=>s.IndexNumber===x.ParentIndexNumber);
 if(index<0)return;
 const list=await episodesIn(series,seasons,index);
 const found=list.find(y=>itemKey(y)===itemKey(x)||!x.disk&&y.remuxId===x.Id);
 if(found){const ctx=episodeContext.get(found);episodeContext.set(x,ctx);return ctx}
}
async function openCard(x,quick=false){
 const e=epoch;
 // A streaming resume position belongs to that release. Keep Local
 // available without replacing the stream the viewer is resuming.
 if(x.Type==='Movie'&&!x.disk&&useDisk()&&progressOf(x).ticks){
  const local=chooseLibraryItem(x);
  if(local.disk)linkVersions(local,x)
 }
 if(x.Type==='Episode'&&!x.disk&&useDisk()){
  const ctx=await locateEpisode(x).catch(()=>null);
  if(epoch!==e)return;
  if(ctx){
   const found=ctx.list[ctx.n];
   if(found.disk&&progressOf(x).ticks)linkVersions(found,x);
   else if(!progressOf(x).ticks)x=found
  }
 }
 return detail(x,undefined,undefined,0,false,quick)
}
async function nextEpisode(x){
 const c=await locateEpisode(x);
 if(!c)return;
 const {list,n,seasons,index,series}=c;
 const next=list[n+1];
 if(next){
  if(x.IndexNumber!=null&&next.IndexNumber!=null&&(x.IndexNumberEnd||x.IndexNumber)+1!==next.IndexNumber)return;
  return next
 }
 const season=seasons[index],after=seasons[index+1];
 if(!after||season.IndexNumber==null||season.IndexNumber<1||after.IndexNumber!==season.IndexNumber+1)return;
 const episodes=await episodesIn(series,seasons,index+1);
 if(episodes.length&&episodes[0].IndexNumber===1)return episodes[0]
}
function episodeActions(x){
 if(x.Type!=='Episode')return '';
 return '<div class="episodeTools">'+btn((x.UserData||{}).Played?'Mark unwatched':'Mark watched','watched')+
 (x.SeriesId||episodeContext.has(x)?btn('All episodes','allEpisodes'):'')+btn(autoplayLabel(),'autoplay','autoPref')+'</div>'
}
async function markWatched(){
 const item=current,b=$('[data-action=watched]');
 if(!b||b.disabled)return;
 b.disabled=true;
 const played=!(item.UserData||{}).Played;
 try{
  await pendingStop;
  await api('/UserPlayedItems/'+enc(item.Id)+'?UserId='+enc(serverSession(item.disk).user),undefined,item.disk,played?'POST':'DELETE');
  if(current!==item||!b.isConnected)return;
  item.UserData={...item.UserData,Played:played,PlaybackPositionTicks:0,PlayedPercentage:played?100:0};
  detail(item,undefined,info&&info.sources[info.index].Id)
 }catch(_){if(b.isConnected){b.disabled=false;toast('The server could not update the watched status.')}}
}
async function allEpisodes(){
 const x=current,e=epoch;
 const c=await locateEpisode(x).catch(()=>null);
 if(e!==epoch)return;
 if(!c){toast('The series is unavailable.');return}
 detail(c.series,c.seasons[c.index].Id,undefined,c.n)
}
function markersFor(item,segments){
 const markers=[];
 const kind=name=>/^(intro|opening|opening credits|opening theme)$/i.test(name)?'intro':/^recap$/i.test(name)?'recap':/^(outro|credits|end credits|closing credits)$/i.test(name)?'credits':null;
 function add(label,start,end){
  if(!label||!Number.isFinite(start)||start<0||!(end>start))return;
  markers.push({label,start:start/1e7,end:end/1e7})
 }
 for(const segment of segments)add(kind(segment.Type),segment.StartTicks,segment.EndTicks);
 const chapters=item.Chapters||[];
 chapters.forEach((chapter,i)=>{
  const label=kind((chapter.Name||'').trim()),next=chapters[i+1];
  if(!markers.some(m=>m.label===label))add(label,chapter.StartPositionTicks,next?next.StartPositionTicks:label==='credits'?item.RunTimeTicks:0)
 });
 return markers
}
function offerEpisodes(p){
 const x=p.item;
 p.markers=[];
 if(x.Type!=='Episode')return;
 api('/MediaSegments/'+enc(x.Id),undefined,x.disk).catch(()=>({})).then(data=>{
  p.markers=markersFor(x,Array.isArray(data)?data:data&&data.Items||[])
 });
 p.nextReady=nextEpisode(x).then(ep=>{
  if(player!==p||!ep)return;
  p.next=ep;
  $('#advance').hidden=false
 }).catch(()=>{});
}
function promptEpisode(p){
 const prompt=$('#episodePrompt');
 if(!prompt||p.counting||p.preview!=null)return;
 const now=p.video.currentTime;
 const marker=p.markers.find(m=>m.start<=now&&now<m.end&&m.end<=durationOf(p)+1);
 const kind=marker&&marker.label;
 if(p.prompt===kind)return;
 p.prompt=kind;prompt.hidden=!marker;
 if(!marker)return;
 prompt.innerHTML='<button id="skipPart">Skip '+kind+'</button>';
 prompt.onclick=ev=>{ev.stopPropagation();skipPart(p,marker)}
}
function skipPart(p,m){
 if(player!==p||!m||guestControl('seek',m.end))return;
 p.video.currentTime=Math.min(durationOf(p),m.end);
 report(p,'/Progress');promptEpisode(p);controls()
}
async function advanceEpisode(p,auto){
 if(player!==p||!p.next||p.advancing||isGuest())return;
 p.advancing=true;
 const next=p.next;
 stopPlayer(true);
 const open=detail(next),stamp=epoch;
 await open;
 if(epoch!==stamp||!info||current!==next)return;
 if(!next.disk&&useDisk()){browseSources();return}
 if(auto&&autoplayEnabled()&&info.sources.length&&(!next.disk||info.sources.length===1)){
  play(progressOf(next).ticks>0)
 }
}
function resumeCountdown(p){
 if(!p||player!==p||!p.pendingNext||p.menu||$('#connection,#subtitleEditor')||p.failed)return;
 p.pendingNext=false;
 episodeEnded(p)
}
async function episodeEnded(p){
 if(isGuest())return;
 if(p.item.Type!=='Episode')return stopPlayer();
 await p.nextReady;
 if(player!==p||isGuest()||p.failed||p.counting)return;
 if(p.menu||$('#connection,#subtitleEditor')){p.pendingNext=true;return}
 if(!p.next||!autoplayEnabled()){stopPlayer();return}
 const box=$('#episodePrompt'),choice=!p.next.disk&&useDisk();
 p.counting=true;
 box.hidden=false;box.innerHTML='<button id="playNext"></button><button id="cancelNext">Cancel</button>';
 let seconds=8;
 const tick=()=>{$('#playNext').textContent=(choice?'Choose stream':'Next')+' · '+caption(p.next)+' ('+seconds+'s)'};
 tick();go(p,'playNext');
 box.onclick=e=>{
  e.stopPropagation();
  if(e.target.id==='cancelNext')stopPlayer();
  else if(e.target.id==='playNext')advanceEpisode(p,true)
 };
 p.countdown=setInterval(()=>{
  if(player!==p)return clearInterval(p.countdown);
  if($('#connection,#subtitleEditor')||p.menu){seconds=8;tick();return}
  if(--seconds>0)tick();else advanceEpisode(p,true)
 },1000)
}
