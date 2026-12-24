'use strict';

// Only the content pane changes while browsing. The player owns its own surface.
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const verticalNav=()=>innerWidth>=1101;
const pageBack=()=>'<button class="pageBack" data-action="back">'+icon('back')+'Back</button>';
// All poster grids share the same two rows and count placement.
Object.assign(symbols,{
 movie:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 9 5 3-5 3z"/>',
 show:'<rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8"/>',
 resume:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 trending:'<path d="m3 17 6-6 4 4 8-9m-6 0h6v6"/>',
 recent:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-14 5h3"/>'
});
function collectionButton(label,action,symbol,picked,prompt=''){
 const dialog=prompt?' aria-haspopup="dialog" aria-label="'+escapeHTML(prompt+', '+label)+'"':'';
 return '<button class="'+(picked?'picked':'')+'" data-action="'+escapeHTML(action)+'"'+dialog+'>'+
  icon(symbol)+'<span>'+escapeHTML(label)+'</span></button>'
}
function collectionGrid(section,title,buttons,content=placeholders){
 return reset('grid','<section class="collection" id="'+section+'Grid" aria-labelledby="gridTitle">'+pageBack()+
  '<div class="collectionBar"><h1 id="gridTitle">'+escapeHTML(title)+'</h1>'+
  '<div id="tabs">'+buttons+'</div><div id="gridCount" role="status"></div></div>'+
  '<div id="window"><div id="tiles">'+content+'</div></div></section>',section)
}
async function collectionMenu(key,control,heading,selected,choices,select){
 const overlay=document.createElement('div');
 overlay.id='trackDialog';overlay.className='discoverMenu '+key;
 overlay.innerHTML='<section role="dialog" aria-modal="true" aria-labelledby="trackHeading"><div class="streamHeading"><h2 id="trackHeading">'+escapeHTML(heading)+'</h2><button aria-label="Close" data-close>'+icon('close')+'</button></div><div class="trackList">'+activity('Loading options')+'</div></section>';
 presentLayer(overlay);focus(overlay.querySelector('[data-close]'));
 let options=[];
 overlay.onclick=e=>{
  e.stopPropagation();
  const b=e.target.closest('button');
  if(!b&&e.target!==overlay)return;
  dismissLayer(overlay);
  if(b&&b.dataset.index!=null){
   const value=options[Number(b.dataset.index)][0];
   if(value!==selected||!gridRow().items.length){select(value);return}
  }
  focus(control.isConnected?control:$('#tabs .picked'))
 };
 const list=overlay.querySelector('.trackList');
 try{
  options=await choices();
  if(!overlay.isConnected)return;
  list.innerHTML=options.map(([value,label],i)=>'<button data-index="'+i+'" aria-pressed="'+(selected===value)+'">'+
   escapeHTML(label)+(selected===value?icon('check'):'')+'</button>').join('');
  focusTrack(list.querySelector('[aria-pressed=true]')||list.firstElementChild)
 }catch(_){
  list.textContent='Options are unavailable. Close and try again.'
 }
}
function collectionMenuKey(k,el){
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

let section='home',returning=false,libraryName='';
let motion,shellProfile;
function cancelMotion(){
 if(motion)motion.cancel();
 motion=null
}
function motionPreference(){
 if(!reducedMotion.matches)return;
 cancelMotion();
 const shelves=$('#shelves');
 if(shelves&&shelves.getAnimations)for(const a of shelves.getAnimations())a.cancel()
}
if(reducedMotion.addEventListener)reducedMotion.addEventListener('change',motionPreference);
else reducedMotion.addListener(motionPreference);

function header(){
 const actions=[['home','Home'],['search','Search'],['discover','Discover'],['library','Library'],['favorites','Favorites'],['connect','Connect']];
 return '<header>'+brand+'<nav aria-label="Main">'+actions.map(([key,title])=>navButton(key,title,false)).join('')+
  '</nav>'+fullscreenButton()+navButton('account',primarySession().name,false)+'</header>'
}
function createShell(){
 shellProfile=primarySession();
 app.innerHTML=header()+'<div id="surface"></div>';
 const user=primarySession();
 if(user.avatar){
  const picture=new Image(),account=$('header [data-action=account]');
  picture.className='profilePic';picture.alt='';
  picture.onload=()=>account.prepend(picture);
  picture.src=(useStream()?host:jellyHost)+'/Users/'+enc(user.user)+'/Images/Primary?maxWidth=128&tag='+enc(user.avatar)
 }
 $('header [data-action=connect]').setAttribute('aria-haspopup','dialog');
 paintLinks()
}
function reset(mode,html,destination,artItem=null){
 if(librarySize)librarySize.disconnect();
 const insideSetup=changingSetup&&['setup','login'].includes(mode);
 const previous=screen,isBrowse=insideSetup||['home','grid','page'].includes(mode);
 if(insideSetup)destination='account';
 else if(isBrowse)changingSetup=false;
 const reverse=returning;
 returning=false;
 cancelMotion();
 if(!onTV&&screen==='home'&&mode!=='home')homeOffset=app.scrollTop;
 app.dataset.screen=mode;
 app.classList.toggle('webHome',mode==='home'&&!onTV);
 app.classList.remove('scrolled');app.onscroll=null;
 epoch++;loading=false;clearPointer();clearTimeout(heroTimer);toast('');screen=mode;
 if(!isBrowse){
  shellProfile=null;app.innerHTML=html;app.scrollTop=0;
  if(mode!=='player'&&!changingSetup)resetTrail();
  return epoch
 }
 if(!$('#surface')||shellProfile!==primarySession())createShell();
 for(const el of app.querySelectorAll('header,#surface'))el.removeAttribute('inert');
 for(const el of app.querySelectorAll(':scope > :not(header):not(#surface):not(#art)'))el.remove();
 const pane=$('#surface'),sameSection=!destination||section===destination;
 // The image can stay decoded and visible as the selected title opens and closes.
 const backdrop=$('#art');
 if(backdrop&&(!artItem||backdrop.dataset.item!==itemKey(artItem)))backdrop.remove();
 if(artItem||mode==='home'){
  if(!$('#art'))pane.insertAdjacentHTML('beforebegin','<div id="art"></div>');
  else backdrop.dataset.wanted=itemKey(artItem)
 }
 if(destination)section=destination;
 for(const b of app.querySelectorAll('header [data-action]')){
  const active=b.dataset.action===section;
  b.classList.toggle('active',active);
  if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')
 }
 pane.innerHTML=html;app.scrollTop=0;
 for(const tab of pane.querySelectorAll('#tabs button:not([aria-haspopup])'))tab.setAttribute('aria-pressed',tab.classList.contains('picked'));
 const filter=pane.querySelector('#tabs .picked');
 if(filter){
  filter.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 if(previous&&!reducedMotion.matches&&pane.animate){
  const distance=reverse?-16:sameSection?16:0;
  const duration=parseFloat(getComputedStyle(app).getPropertyValue('--jb-duration-190'))||190;
  motion=pane.animate([{opacity:.15,transform:'translateX('+distance+'px)'},{opacity:1,transform:'translateX(0)'}],
   {duration,easing:'cubic-bezier(.18,.75,.28,1)'})
 }
 return epoch
}
function focusSection(){focus($('header [aria-current=page]')||$('header button'))}
function focusContent(){
 if(screen==='setup'||screen==='login'){
  focus($('.setupModes [aria-current],.login [data-action]')||$('.setupModes button'));return
 }
 if(screen==='grid'){if(!$('#discoverGrid')&&gridRow().items.length)renderGrid();else focus($('#tabs .picked'));return}
 if(screen==='home'){
  if(rows[row]&&rows[row].items.length)renderRows();
  else focus($('#hero button'));
  return
 }
 focus($('.primaryPlay,#season,#options button')||$('.page input,.page select,.page button:not(.pageBack)')||$('.pageBack'))
}
function headerKey(k,el){
 const nav=Array.from(document.querySelectorAll('header button'));
 const vertical=verticalNav(),prev=vertical?38:37,next=vertical?40:39;
 if(k===prev||k===next)focus(nav[nav.indexOf(el)+(k===prev?-1:1)]);
 if(k===(vertical?39:40)){
  if(!vertical&&screen==='home'&&$('#hero button'))focusHero();
  else focusContent()
 }
}
function enterLibrary(){
 if(!rows.length){toast('Your libraries are still loading.');return}
 let n=rows.findIndex(r=>r.name===libraryName);
 if(n<0)n=rows.findIndex(r=>!wideRow(r));
 if(n<0){toast('No collections are available.');return}
 if(screen!=='grid'||$('#favoritesGrid,#discoverGrid'))remember();
 grid(n)
}

// Only an opaque index is stored in browser history. Profile and media stay in memory.
let cursor=0,trailId=Date.now(),canUseHistory=!onTV;
function recordRoute(push){
 if(!canUseHistory)return;
 try{history[push?'pushState':'replaceState']({jb:trailId,step:cursor},'')}
 catch(_){canUseHistory=false}
}
function resetTrail(){
 stack=[];cursor=0;trailId++;libraryName='';homeOffset=0;
 if(!connected())previousPlays.clear();
 recordRoute(false)
}
function captureRoute(position){
 const parent=section,where=screen,r=rows[row],selected=r&&r.pos;
 const scroller=$('#window,.page'),offset=scroller?scroller.scrollTop:app.scrollTop;
 const term=$('#find input'),season=$('#season');
 let restore;
 if(where==='setup'||where==='login')restore=()=>setup(true);
 else if($('#discoverGrid')){
  const catalog=gridRow();
  restore=()=>discover(catalog,true)
 }else if($('#favoritesGrid')){
  const {pos,filter}=favoriteRow;
  restore=()=>favorites(pos,filter)
 }else if(where==='grid'){
  restore=()=>{
   const idx=rows.findIndex(entry=>entry===r||entry.name===r.name);
   if(idx<0)return home();
   rows[idx].pos=Math.max(0,Math.min(selected,rows[idx].items.length-1));grid(idx)
  }
 }else if(term){
  const query=term.value,entries=term.dataset.resultsFor===query.trim()?choices:null;
  const card=document.querySelector('#results :focus');
  const index=position!=null?position:card?Number(card.dataset.n):0;
  restore=()=>search(query,index,entries)
 }else if($('#account')){
  const active=document.querySelector('#account :focus'),target=active&&active.dataset.action;
  restore=()=>{account();if(target)focus($('#account [data-action="'+target+'"]'))}
 }
 else if($('#detail')||player){
  const item=current,sid=season&&season.value,source=player?player.source.Id:info&&info.sources[info.index].Id;
  const active=document.querySelector('.episode:focus');
  const index=position!=null?position:active?Number(active.dataset.action.split(':')[1]):0;
  restore=()=>detail(item,sid,source,index,true)
 }else restore=()=>{
  if(r&&rows.includes(r)){row=rows.indexOf(r);r.pos=Math.max(0,Math.min(selected,r.items.length-1))}
  homeOffset=offset;return home()
 };
 return ()=>{
  section=parent;
  const pending=restore(),stamp=epoch;
  const scroll=()=>{const pane=$('#window,.page');if(stamp===epoch&&pane&&offset)pane.scrollTop=offset};
  scroll();if(pending)Promise.resolve(pending).then(scroll)
 }
}
function remember(position){
 stack.length=cursor;
 stack[cursor++]=captureRoute(position);
 recordRoute(true)
}
function revisit(index){
 const render=stack[index];if(!render)return;
 stack[cursor]=captureRoute();
 returning=index<cursor;cursor=index;
 if(player){endParty();stopPlayer(true)}
 render()
}
window.addEventListener('popstate',e=>{
 if(!canUseHistory||!connected())return;
 const state=e.state;
 if(!state||state.jb!==trailId)return;
 if(state.step===cursor){
  if(player&&!state.playback)stopPlayer();
  return
 }
 if($('#connection'))closeConnect();
 revisit(state.step)
});
// Playback is a temporary entry. Forward to an old entry must never start a video.
function playbackHistory(open){
 if(!canUseHistory)return;
 try{
  const state=history.state;
  if(!state||state.jb!==trailId)return;
  if(open&&!state.playback)history.pushState({...state,playback:true},'');
  if(!open&&state.playback)history.back()
 }catch(_){canUseHistory=false}
}
function back(){
 if($('#account[data-confirm]')){account();focus($('[data-action=askLogout]'));return}
 if(player){stopPlayer();return}
 if(screen==='setup'&&!changingSetup){exit();return}
 if(screen==='login'){if($('#login'))login();else setup(changingSetup);return}
 if(cursor){
  if(canUseHistory)history.back();else revisit(cursor-1)
 }else if(screen!=='home')home();else exit()
}

function presentLayer(panel){
 clearPointer();app.appendChild(panel);
 for(const el of app.querySelectorAll('header,#surface'))el.setAttribute('inert','')
}
function dismissLayer(panel){
 clearPointer();panel.remove();
 for(const el of app.querySelectorAll('header,#surface'))el.removeAttribute('inert')
}
function cycleFocus(root,reverse){
 const nodes=Array.from(root.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]'))
  .filter(el=>el.getClientRects().length&&!el.closest('[hidden],[inert]'));
 if(!nodes.length)return;
 const at=nodes.indexOf(document.activeElement);
 const i=at<0?(reverse?nodes.length-1:0):(at+(reverse?-1:1)+nodes.length)%nodes.length;
 focus(nodes[i]);
 if(nodes[i].dataset.stream!=null)highlightStream(info.picker.ids.indexOf(+nodes[i].dataset.stream),false);
 nodes[i].scrollIntoView({block:'nearest',inline:'nearest'})
}
