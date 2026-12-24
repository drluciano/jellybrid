'use strict';

const links={party:null,remote:null};
let returnFocus=null,pendingInvite=null;
function isGuest(){return links.party&&!links.party.owner&&!!links.party.following}
function sendLink(link,data){
 if(link&&link.ws.readyState===WebSocket.OPEN)link.ws.send(JSON.stringify(data))
}
function dropLink(link){
 if(!link)return;
 links[link.mode]=null;
 clearInterval(link.timer);clearTimeout(link.retry);clearTimeout(link.waitTimer);
 if(link.held&&player===link.held)player.video.play().catch(()=>{});
 link.ws.close();paintLinks()
}
function endParty(){dropLink(links.party)}
function disconnectAll(){endParty();dropLink(links.remote);closeConnect()}
function paintLinks(){
 for(const b of document.querySelectorAll('[data-action=connect],#linkPlayer'))b.classList.toggle('connectedNow',!!(links.party||links.remote))
}
function readInvite(){
 const match=location.hash.match(/^#(party|remote)=(\d{8})$/);
 if(match){
  pendingInvite={mode:match[1],code:match[2]};
  history.replaceState(history.state,'',location.pathname)
 }
 if(!pendingInvite)return;
 if(pendingInvite.mode==='party'&&!connected()){toast('Sign in to join the watch party.');return}
 const target=pendingInvite;pendingInvite=null;
 openConnect(target.mode,target.code)
}
window.addEventListener('hashchange',readInvite);
function openConnect(mode,code){
 clearPointer();
 let panel=$('#connection');
 if(!panel){
  returnFocus=document.activeElement;
  panel=document.createElement('div');panel.id='connection';
  panel.innerHTML='<section role="dialog" aria-modal="true" aria-labelledby="connectHeading"></section>';
  document.body.appendChild(panel);app.setAttribute('inert','');
  panel.onclick=event=>{
   if(event.target===panel)return closeConnect();
   const b=event.target.closest('button');if(!b)return;
   const a=b.dataset.do,target=b.dataset.mode||panel.dataset.mode;
   if(a==='close')closeConnect();
   if(a==='menu')openConnect();
   if(a==='view')openConnect(target);
   if(a==='create')startLink(target);
   if(a==='join'){
    const value=$('#joinCode').value.replace(/\s/g,'');
    if(!/^\d{8}$/.test(value))return toast('Enter the eight digits shown on the other screen.');
    if(target==='party'&&!connected()){pendingInvite={mode:target,code:value};closeConnect();toast('Sign in to join the party.');return}
    startLink(target,value)
   }
   if(a==='end'){dropLink(links[target]);closeConnect()}
   if(a==='lock')sendLink(links.party,{type:'lock',locked:!links.party.locked});
   if(a==='chat'){
    const input=$('#chatInput');
    if(input.value.trim())sendLink(links.party,{type:'chat',text:input.value});
    input.value=''
   }
   if(a==='react')sendLink(links.party,{type:'chat',text:b.textContent});
   if(a==='watch'){closeConnect();joinTitle(links.party,true)}
   if(a==='command')sendLink(links.remote,{type:'control',action:b.dataset.cmd})
  }
 }
 panel.dataset.mode=mode||'';
 const section=panel.firstChild,link=links[mode];
 const button=(text,action,which='',extra='')=>'<button data-do="'+action+'" data-mode="'+which+'" '+extra+'>'+text+'</button>';
 const heading=mode==='party'?'Watch Together':mode==='remote'?'Phone remote':'Connect';
 let body='';
 if(!mode){
  body='<p>Choose how to connect on your home network.</p>'+
   button('Watch Together<small>'+(links.party?'Show party and messages':'Watch in sync on separate screens')+'</small>','view','party')+
   button('Phone remote<small>'+(links.remote?'Manage paired screens':'Control this screen with your phone')+'</small>','view','remote')
 }else if(!link){
  const party=mode==='party';
  body=(party&&!player?'<p>Start a movie or episode, then open Connect in the player to host.</p>':
   (connected()?button(party?'Start a watch party':'Pair a phone to this screen','create',mode,'class="emphasis"'):''))+
   '<label for="joinCode">'+(party?'Join a party':'Control another screen')+'</label><div class="joinRow"><input id="joinCode" autocomplete="off" inputmode="numeric" placeholder="8-digit code" maxlength="9" value="'+escapeHTML(code||'')+'">'+button('Join','join',mode)+'</div>'+
   '<p>'+(party?'Each screen plays from its own signed-in library.':'Enter the code shown on the screen you want to control.')+'</p>'
 }else if(!link.code)body=activity('Connecting');
 else if(link.owner){
  const url=location.origin+location.pathname+'#'+mode+'='+link.code;
  body='<div class="invite"><div><div class="eyebrow">Join code</div><strong>'+link.code.slice(0,4)+' '+link.code.slice(4)+'</strong><p>'+(mode==='remote'?'Pair within five minutes. Anyone with the code can control this screen.':'Scan to join or enter this code under Connect.')+'</p></div><div id="qr"></div></div>'+
   '<input aria-label="Invite link" class="inviteLink" readonly value="'+escapeHTML(url)+'"><p id="roster"></p>';
  asset('qrcode').then(()=>{
   if(links[mode]!==link||!$('#qr')||panel.dataset.mode!==mode)return;
   const qr=qrcode(0,'M');qr.addData(url);qr.make();$('#qr').innerHTML=qr.createSvgTag({scalable:true,margin:8})
  }).catch(()=>{})
 }else if(mode==='remote'){
  const cmd=(id,label,content)=>button(content,'command','remote','aria-label="'+label+'" data-cmd="'+id+'"');
  body='<div class="controller"><h3 id="remoteTitle"></h3><div class="directionPad">'+
   cmd('up','Up','↑')+cmd('left','Left','←')+cmd('ok','Select','OK')+cmd('right','Right','→')+cmd('down','Down','↓')+'</div>'+
   '<div class="remoteRow">'+cmd('back','Back',icon('back'))+cmd('rewind','Back 10 seconds',icon('prev'))+cmd('toggle','Play or pause',icon('play'))+cmd('forward','Forward 10 seconds',icon('next'))+'</div>'+
   '<input type="range" aria-label="Playback position" id="remoteSeek" step="1" min="0" max="1"><p id="remoteTime"></p><div class="remoteRow">'+cmd('sound','Audio','Audio')+cmd('subs','Subtitles','Subtitles')+cmd('skip','Skip intro','Skip')+cmd('next','Next episode','Next')+'</div></div>'
 }else body='<p id="roster"></p><p id="partyTitle"></p>'+button('Watch along','watch','party','class="emphasis"');
 if(link&&link.code){
  if(mode==='party'){
   if(link.owner)body+=button('Everyone can control playback','lock');
   body+='<div id="messages" aria-live="polite"></div><div class="joinRow"><input id="chatInput" maxlength="220" aria-label="Message" placeholder="Message the party">'+button('Send','chat')+'</div><div class="remoteRow">'+['❤️','😂','👏','😮'].map(t=>button(t,'react')).join('')+'</div>'
  }
  body+=button(link.owner?(mode==='party'?'End party':'Stop pairing'):'Disconnect','end',mode,'class="danger"')
 }
 section.innerHTML=(mode?button(icon('back')+'Back','menu','','aria-label="Back to Connect"'):'')+
  '<div class="connectTitle"><h2 id="connectHeading">'+heading+'</h2>'+button(icon('close'),'close','','aria-label="Close"')+'</div>'+body;
 section.scrollTop=0;
 if($('#remoteSeek'))$('#remoteSeek').onchange=e=>sendLink(link,{type:'control',action:'seek',time:Number(e.target.value)});
 if(link)refreshPanel(link);
 focus(code?$('[data-do=join]'):section.querySelector('.emphasis,[data-do=view],[data-cmd=ok]')||section.querySelector('[data-do=close]'))
}
function closeConnect(){
 const panel=$('#connection');if(!panel)return;
 clearPointer();panel.remove();app.removeAttribute('inert');
 if(returnFocus&&returnFocus.isConnected)focus(returnFocus);
 returnFocus=null;if(player){controls();resumeCountdown(player)}
}
document.addEventListener('keydown',e=>{
 const panel=$('#connection');if(!panel)return;
 const k=e.keyCode,el=document.activeElement;
 if(k===27||k===461||k===8&&el.tagName!=='INPUT'){e.preventDefault();closeConnect();return}
 if(k===13&&el.tagName==='BUTTON'){e.preventDefault();if(!e.repeat)el.click();return}
 if(k===13&&el.tagName==='INPUT'){
  const b=el.parentElement.querySelector('button');if(b){e.preventDefault();b.click()}return
 }
 if(el.tagName==='INPUT'&&(k===37||k===39))return;
 if(k===9||k>=37&&k<=40){
  e.preventDefault();
  const nodes=Array.from(panel.querySelectorAll('input,button'));
  const next=nodes[(nodes.indexOf(el)+(k===37||k===38||k===9&&e.shiftKey?-1:1)+nodes.length)%nodes.length];
  webFocus(next)
 }
});
function refreshPanel(link){
 if(!$('#connection')||$('#connection').dataset.mode!==link.mode)return;
 if($('#roster'))$('#roster').textContent=(link.people||[]).map((s,i)=>s.name+(i===0?' (host)':'')+(s.waiting?' · buffering':'')).join('  ·  ');
 if($('[data-do=lock]'))$('[data-do=lock]').textContent=link.locked?'Only I control playback':'Everyone can control playback';
 if($('#partyTitle')&&link.state)$('#partyTitle').textContent=link.state.title+(link.locked?' · Host controls playback':'');
 if($('#messages')){
  $('#messages').textContent=link.messages.join('\n');
  $('#messages').scrollTop=$('#messages').scrollHeight
 }
 if($('#remoteTitle')&&link.state){
  const s=link.state;
  $('#remoteTitle').textContent=s.title;
  $('#remoteTime').textContent=s.duration?clock(s.time)+' / '+clock(s.duration):'Use the arrows to browse';
  $('[data-cmd=toggle]').innerHTML=icon(s.paused?'play':'pause');
  const seek=$('#remoteSeek');
  seek.disabled=!s.duration;
  if(!seek.matches(':active')){seek.max=s.duration||1;seek.value=s.time}
 }
}
function startLink(mode,code,previous){
 if(!previous)dropLink(links[mode]);
 const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/connect');
 const link=links[mode]=previous||{mode,owner:!code,messages:[],attempts:0};
 link.ws=ws;
 if(!previous)openConnect(mode);
 ws.onopen=()=>sendLink(link,{type:code?'join':'create',mode,code,name:connected()?primarySession().name:'Phone'});
 ws.onclose=e=>{
  if(links[mode]!==link||ws!==link.ws)return;
  clearInterval(link.timer);
  if(!link.owner&&link.code&&e.code<4000&&link.attempts++<4){
   toast('Reconnecting…');link.retry=setTimeout(()=>startLink(mode,code,link),1200*link.attempts);return
  }
  dropLink(link);
  if($('#connection')&&$('#connection').dataset.mode===mode)openConnect(mode);
  toast(e.code===4001?'Invite unavailable. Check the code and try again.':e.code===4002?'The host disconnected.':e.code===4003?'Pairing expired.':'Connection unavailable.')
 };
 ws.onmessage=ev=>{
  if(links[mode]!==link||ws!==link.ws)return;
  const m=JSON.parse(ev.data);
  if(m.type==='welcome'){
   link.code=m.code;link.attempts=0;
   if(link.owner){sendState(link);link.timer=setInterval(()=>sendState(link),1000)}
   if($('#connection')&&$('#connection').dataset.mode===mode)openConnect(mode);
   paintLinks()
  }
  if(m.type==='state'){
   link.state=m;link.received=performance.now();
   if(mode==='party'&&link.following){
    if(link.following!==stateKey(m))joinTitle(link);
    else applyState(link)
   }
  }
  if(m.type==='control'&&link.owner)receiveCommand(m,mode);
  if(m.type==='roster'){
   link.people=m.people;link.locked=m.locked;
   if(mode==='remote'&&link.owner&&m.people.length>1){
    if($('#connection')&&$('#connection').dataset.mode==='remote')closeConnect();
    toast('Phone remote connected.')
   }
   if(mode==='party'&&link.owner)waitForGuests(link)
  }
  if(m.type==='chat'){
   const line=m.name+' · '+m.text;
   link.messages.push(line);link.messages=link.messages.slice(-15);
   if(!$('#messages'))toast(line)
  }
  refreshPanel(link)
 }
}
function stateKey(s){return (s.disk?'jf:':'rm:')+s.id}
function sendState(link){
 if(!link||!link.owner)return;
 const p=player;
 if(!p&&link.mode==='party')return;
 const v=p&&p.video;
 sendLink(link,{type:'state',title:p?caption(p.item):'Jellybrid',id:p&&p.item.Id,disk:!!(p&&p.item.disk),source:p&&p.source.Id,
  time:p?v.currentTime:0,duration:p?durationOf(p):0,paused:!p||v.paused,waiting:!!(p&&!v.paused&&v.readyState<3)})
}
function waitForGuests(link){
 const stalled=link.people.some(s=>s.waiting);
 const resume=()=>{
  if(link.held&&player===link.held)player.video.play().catch(()=>{});
  link.held=null
 };
 clearTimeout(link.waitTimer);
 if(!stalled)return resume();
 link.waitTimer=setTimeout(()=>{
  if(!player||player.video.paused||links.party!==link)return;
  link.held=player;player.video.pause();toast('Waiting for the other screen…');
  link.waitTimer=setTimeout(resume,10000)
 },3000)
}
async function joinTitle(link,manual=false){
 if(!link||!link.state||link.owner||link.joining)return;
 const state=link.state,key=stateKey(state);
 if(!manual&&link.failed===key)return;
 if(!availableServers().includes(state.disk)){toast('Connect '+(state.disk?'Jellyfin':'Remux')+' in Library setup first.');link.failed=key;return}
 link.joining=true;
 try{
  if(player&&itemKey(player.item)===key){link.following=key;applyState(link);return}
  const x=await fetchItem(state.disk,state.id);
  if(links.party!==link)return;
  if(!x||x.Id!==state.id||!['Movie','Episode'].includes(x.Type))throw Error();
  if(player)stopPlayer(true);
  link.following=key;
  const opening=detail({...x,disk:state.disk},undefined,state.source,0,true),stamp=epoch;
  await opening;
  if(links.party!==link||epoch!==stamp)return;
  if(!info)throw Error();
  if(info.sources[info.index].Id!==state.source&&(info.sources.length>1||!state.disk&&useDisk()&&x.Type==='Episode')){
   browseSources();toast('Choose a matching version, then press Play to sync.');return
  }
  await play(false)
 }catch(_){link.failed=key;toast('This title is unavailable for your account.')}
 finally{link.joining=false}
}
function applyState(link){
 const p=player,s=link.state;
 if(!p||p.failed||!s||!link.following||itemKey(p.item)!==stateKey(s)||p.preview!=null||p.switching||p.video.readyState<1)return;
 const v=p.video,paused=s.paused||s.waiting;
 const target=s.time+(paused?0:Math.min(2,(performance.now()-link.received)/1000));
 if(!v.seeking&&Math.abs(v.currentTime-target)>(paused ? .35 : 1.15))v.currentTime=Math.min(durationOf(p),target);
 if(paused&&!v.paused)v.pause();
 else if(!paused&&v.paused&&!v.ended&&!link.blocked)v.play().catch(()=>{link.blocked=true;toast('Press Play to join playback.')})
}
function syncPlayback(p){
 paintLinks();
 const publish=()=>{if(player===p){sendState(links.remote);sendState(links.party)}};
 const v=p.video;
 for(const event of ['playing','pause','seeked','waiting','loadedmetadata'])v.addEventListener(event,()=>{
  if(player!==p)return;
  publish();
  if(isGuest()){
   if(event==='playing'||event==='waiting')sendLink(links.party,{type:'buffer',waiting:event==='waiting'});
   if(event==='loadedmetadata')applyState(links.party)
  }
 });
 publish()
}
function guestControl(action,time){
 const link=links.party;
 if(!link||link.owner||!player||link.following!==itemKey(player.item))return false;
 if(link.blocked){link.blocked=false;applyState(link);return true}
 if(link.locked){toast('The host controls playback.');applyState(link);return true}
 sendLink(link,{type:'control',action,time,id:player.item.Id});return true
}
function receiveCommand(m,mode){
 if($('#connection')&&mode==='remote')return;
 const p=player,keys={left:37,right:39,up:38,down:40,ok:13,back:27};
 if(keys[m.action]&&connected()&&!['login','setup'].includes(screen)){
  if(mode==='remote'&&m.action==='ok'&&document.activeElement.matches('[data-action=logout],[data-action=askLogout],[data-action=setup],[data-action=connect],#linkPlayer'))return;
  document.dispatchEvent(new KeyboardEvent('keydown',{keyCode:keys[m.action],which:keys[m.action],bubbles:true,cancelable:true}));return
 }
 if(!p||p.counting)return;
 if(p.failed){
  if(mode==='remote'&&(m.action==='play'||m.action==='toggle'))retryPlayback(p);
  return
 }
 const v=p.video;
 if(m.action==='toggle')toggle();
 if(m.action==='play')v.play().catch(()=>{});
 if(m.action==='pause')v.pause();
 if(['seek','forward','rewind'].includes(m.action)){
  const t=m.action==='seek'?m.time:v.currentTime+(m.action==='forward'?10:-10);
  if(!guestControl('seek',t))v.currentTime=Math.max(0,Math.min(durationOf(p),t))
 }
 if(m.action==='sound'||m.action==='subs'){if(p.menu)closeMenu(p);menu(p,m.action)}
 if(m.action==='next')advanceEpisode(p,true);
 if(m.action==='skip'&&p.prompt)$('#skipPart').click();
 controls()
}
