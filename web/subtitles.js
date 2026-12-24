'use strict';

// Read delivered text directly. Some TV players never fire cuechange for a
// hidden <track>. Keep the same video clock for normal and delayed captions.
function parseCaptions(text){
 const cues=[],entities={amp:'&',lt:'<',gt:'>',nbsp:'\u00a0',lrm:'\u200e',rlm:'\u200f',quot:'"',apos:"'"};
 const stamp=/^(?:(\d+):)?([0-5]?\d):([0-5]\d)[.,](\d{3})$/;
 function seconds(s){
  const parts=stamp.exec(s);
  return parts?Number(parts[1]||0)*3600+Number(parts[2])*60+Number(parts[3])+Number(parts[4])/1000:NaN
 }
 for(const block of text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split(/\n[ \t]*\n+/)){
  const lines=block.trim().split('\n');
  if(/^(NOTE|STYLE|REGION)(\s|$)/.test(lines[0]))continue;
  const i=lines[0].includes('-->')?0:1;
  const timing=/^\s*(\S+)\s*-->\s*(\S+)/.exec(lines[i]||'');
  if(!timing)continue;
  const startTime=seconds(timing[1]),endTime=seconds(timing[2]);
  if(!(endTime>startTime)||!Number.isFinite(endTime))continue;
  // Decode after removing formatting. Only write plain text to the overlay.
  const content=lines.slice(i+1).join('\n').replace(/<br\s*\/?>/gi,'\n')
   .replace(/<\/?(?:[a-z][^<>\n]*|\d[\d:.]*)>/gi,'')
   .replace(/&(amp|lt|gt|nbsp|lrm|rlm|quot|apos|#\d+|#x[\da-fA-F]+);/g,(all,key)=>{
    if(key[0]!=='#')return entities[key];
    const n=key[1]==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
    return n>0&&n<=0x10ffff?String.fromCodePoint(n):all
   }).trim();
  if(content)cues.push({startTime,endTime,text:content})
 }
 cues.sort((a,b)=>a.startTime-b.startTime);
 // A running maximum keeps long, overlapping lines visible after a seek.
 let end=0;
 for(const cue of cues)cue.lastEnd=end=Math.max(end,cue.endTime);
 return cues
}
function sparseCaptions(p,cues){
 // Short clips and quiet scenes alone are poor evidence. Check the entire
 // track against the title runtime, falling back to its last timestamp.
 const runtime=durationOf(p),span=Math.max(runtime,cues[cues.length-1].lastEnd);
 return span>=600?cues.length<span/30:!runtime&&cues.length===1
}
function delayKey(p){return p.source.Id+':'+p.sub}
function delayOf(p){return p.delays.get(delayKey(p))||0}
function delayLabel(p){
 const ms=delayOf(p);
 return (ms<0?'−':ms>0?'+':'')+(Math.abs(ms)/1000).toFixed(1)+' s'
}
// In native video fullscreen the page overlay is outside the visible surface.
// Hand the already parsed text to the video clock. Reuse one track per video
// because addTextTrack has no matching removeTextTrack method.
function syncVideoCaptions(p){
 const v=p.video;
 const active=p.videoOnly&&p.cueIndex;
 if(!active&&!p.fullscreenTrack)return;
 try{
  const track=p.fullscreenTrack||(p.fullscreenTrack=v.addTextTrack('subtitles','Jellybrid'));
  const delay=delayOf(p)/1000;
  if(p.fullscreenCues!==p.cueIndex||p.fullscreenDelay!==delay){
   track.mode='hidden';
   const cues=track.cues;
   for(let i=cues.length-1;i>=0;i--)track.removeCue(cues[i]);
   if(active)for(const cue of p.cueIndex){
    const start=Math.max(0,cue.startTime+delay),end=cue.endTime+delay;
    if(end<=start)continue;
    // The parser already removed formatting and decoded entities. Prevent
    // literal brackets and ampersands from becoming WebVTT markup.
    const text=cue.text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    track.addCue(new VTTCue(start,end,text))
   }
   p.fullscreenCues=active?p.cueIndex:null;p.fullscreenDelay=delay
  }
  track.mode=active?'showing':'disabled'
 }catch(_){
  if(p.fullscreenTrack)p.fullscreenTrack.mode='disabled';
  p.fullscreenCues=null
 }
}
function videoFullscreen(p,active){
 if(player!==p||!!p.videoOnly===active)return;
 p.videoOnly=active;
 syncVideoCaptions(p);renderCaptions(p)
}
function renderCaptions(p){
 if(player!==p||!p.cueIndex)return;
 clearTimeout(p.cueTimer);
 if(p.videoOnly&&p.fullscreenCues){p.overlay.hidden=true;return}
 const list=p.cueIndex,v=p.video,t=v.currentTime-delayOf(p)/1000;
 let lo=0,hi=list.length;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(list[mid].startTime<=t)lo=mid+1;else hi=mid
 }
 let next=lo<list.length?list[lo].startTime:Infinity;
 const active=[];
 for(let i=lo-1;i>=0&&list[i].lastEnd>t;i--){
  const c=list[i];
  if(c.endTime>t){active.unshift(c.text);next=Math.min(next,c.endTime)}
 }
 const text=active.join('\n');
 if(p.overlay.textContent!==text)p.overlay.textContent=text;
 p.overlay.hidden=!text;
 // Bound the wait in case the TV buffers or rarely sends timeupdate.
 if(!v.paused&&!v.seeking&&v.playbackRate>0&&Number.isFinite(next)){
  p.cueTimer=setTimeout(()=>renderCaptions(p),Math.max(16,Math.min(500,Math.ceil(1000*(next-t)/v.playbackRate))))
 }
}

const styleChoices={
 color:['White','Yellow','Cyan','Green','Pink','Black'],
 size:['75%','90%','100%','115%','130%','150%','175%'],
 position:['Bottom','Raised','High','Top'],
 background:['None','25%','50%','82%','Solid'],
 edge:['None','Shadow','Outline','Thick outline'],
 weight:['Regular','Bold']
};
const styleLabels={color:'Color',size:'Size',position:'Position',background:'Background',edge:'Text edge',weight:'Weight'};
const styleDefaults={color:'White',size:'100%',position:'Bottom',background:'82%',edge:'None',weight:'Regular'};
const profileStyles=new Map();
function captionStyle(){
 if(profileStyles.has(profileKey()))return profileStyles.get(profileKey());
 const style={...styleDefaults};
 try{
  const saved=JSON.parse(localStorage.getItem('captions:'+profileKey())||'{}');
  for(const key in styleChoices)if(styleChoices[key].includes(saved[key]))style[key]=saved[key]
 }catch(_){}
 profileStyles.set(profileKey(),style);return style
}
function applyCaptionStyle(root,s){
 const set=(name,value)=>root.style.setProperty('--sub-'+name,value);
 set('color',({White:'#fff',Yellow:'#ffe34d',Cyan:'#75faff',Green:'#84ff94',Pink:'#ffaddc',Black:'#000'})[s.color]);
 // TV captions retain their original size independently of the app's menu density.
 const size=1.64*parseInt(s.size,10)/100;
 set('size',onTV?size*1.45+'vw':size+'rem');
 set('background','rgba(0,0,0,'+({None:0,'25%':.25,'50%':.5,'82%':.82,Solid:1})[s.background]+')');
 set('weight',s.weight==='Bold'?700:400);
 set('bottom',({Bottom:'7%',Raised:'14%',High:'23%',Top:'auto'})[s.position]);
 root.dataset.position=s.position;
 const stroke=s.edge==='Thick outline'?.085:.047,ink=s.color==='Black'?'#fff':'#000';
 const ring=Array.from({length:8},(_,i)=>{
  const angle=i*Math.PI/4;
  return (stroke*Math.cos(angle)).toFixed(3)+'em '+(stroke*Math.sin(angle)).toFixed(3)+'em 0 '+ink
 });
 set('shadow',s.edge==='None'?'none':s.edge==='Shadow'?'0 .08em .12em '+ink:ring.join(','))
}

function editorPanel(p,kind,heading,html,trigger){
 clearPointer();
 const panel=document.createElement('section');
 panel.id='subtitleEditor';panel.className=kind;panel.setAttribute('role','dialog');
 panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label',heading);
 panel.innerHTML=html;
 if(p)$('#cinema').classList.add(kind);
 presentLayer(panel);
 panel.onclick=e=>{
  e.stopPropagation();
  const button=e.target.closest('button');
  if(!button)return;
  focus(button);
  if(button.hasAttribute('data-done')){
   clearPointer();dismissLayer(panel);
   if(p){$('#cinema').classList.remove(kind);controls()}
   focusTrack($(trigger));return
  }
  const step=e.target.closest('[data-step]');
  panel.adjust(button,step?Number(step.dataset.step):Number(button.dataset.shift)||1)
 };
 focus(panel.querySelector('button'));
 return panel
}
function openSubtitleSettings(p){
 if($('#subtitleEditor'))return;
 const style=captionStyle(),trigger=p?'#editStyle':'[data-action=subtitleSettings]';
 const rows=Object.keys(styleChoices).map(key=>
  '<button data-pref="'+key+'"><span>'+styleLabels[key]+'</span><b data-step="-1" aria-hidden="true">‹</b><strong aria-live="polite"></strong><b data-step="1" aria-hidden="true">›</b></button>'
 ).join('');
 const hint=p&&p.burn?'These subtitles are part of the video. Settings apply to text tracks.':
  p&&p.desiredSub&&p.desiredSub.native?'The TV controls this track. Settings apply to text tracks.':onTV?'Saved for your profile on this TV.':'Saved for your profile in this browser.';
 const panel=editorPanel(p,'appearance','Subtitle settings',
  '<div id="sampleStage"><div id="sampleText">Look at those stars.</div></div>'+
  '<div class="stylePanel"><div class="eyebrow">Captions</div><h2>Subtitle settings</h2>'+
  '<p>'+(onTV?'Use ← and → to change a setting.':'Use the arrows to adjust each setting.')+'</p>'+rows+
  '<div class="editorActions"><button data-reset>Restore defaults</button><button data-done>Done</button></div>'+
  '<p class="styleHint">'+hint+'</p></div>',trigger);
 const refresh=()=>{
  applyCaptionStyle(panel,style);
  if(p)applyCaptionStyle($('#cinema'),style);
  for(const b of panel.querySelectorAll('[data-pref]'))b.querySelector('strong').textContent=style[b.dataset.pref]
 };
 panel.adjust=(button,step)=>{
  const key=button.dataset.pref;
  if(key){
   const list=styleChoices[key];
   style[key]=list[(list.indexOf(style[key])+step+list.length)%list.length]
  }else if(button.hasAttribute('data-reset'))Object.assign(style,styleDefaults);
  refresh();
  try{localStorage.setItem('captions:'+profileKey(),JSON.stringify(style))}
  catch(_){panel.querySelector('.styleHint').textContent='Storage unavailable. Changes apply until you close Jellybrid.'}
 };
 refresh()
}
function openSubtitleDelay(p){
 if(!p.cueIndex)return;
 const panel=editorPanel(p,'timing','Subtitle delay',
  '<div class="delayPanel"><div class="delayTitle"><h2>Subtitle delay</h2><strong aria-live="polite"></strong></div>'+
  '<div class="offsetControls"><button data-shift="-1" aria-label="Earlier by 0.1 seconds"><span data-step="-1">‹ Earlier</span></button><b>0.1 s</b><button data-shift="1" aria-label="Later by 0.1 seconds"><span data-step="1">Later ›</span></button></div>'+
  '<div class="editorActions"><button data-reset>Reset to zero</button><button data-done>Done</button></div></div>','#editTiming');
 const refresh=()=>{
  const delay=delayOf(p);
  panel.querySelector('.delayTitle strong').textContent=delayLabel(p)+(delay<0?' earlier':delay>0?' later':'');
  $('#editTiming b').textContent=delayLabel(p)
 };
 panel.adjust=(button,step)=>{
  const delay=button.hasAttribute('data-shift')?Math.min(600000,Math.max(-600000,delayOf(p)+step*100)):0;
  p.delays.set(delayKey(p),delay);
  if(p.videoOnly)syncVideoCaptions(p);
  renderCaptions(p);refresh()
 };
 refresh()
}
function subtitleKey(k,repeat=false){
 const panel=$('#subtitleEditor'),el=document.activeElement;
 const buttons=Array.from(panel.querySelectorAll('button'));
 if([461,27,8].includes(k)){panel.querySelector('[data-done]').click();return}
 if(player&&k===413){stopPlayer();return}
 if(player&&[32,19,415].includes(k)){
  if(k===19)player.video.pause();else if(k===415)player.video.play().catch(()=>{});else toggle();
  return
 }
 if(!buttons.includes(el)){focus(buttons[0]);return}
 if(k===13&&!repeat){el.click();return}
 if(k===37||k===39){
  if(el.closest('.editorActions'))focus(k===37?el.previousElementSibling:el.nextElementSibling);
  else if(el.hasAttribute('data-shift')){
   const dir=k===37?-1:1,control=panel.querySelector('[data-shift="'+dir+'"]');
   focus(control);panel.adjust(control,dir)
  }else panel.adjust(el,k===37?-1:1)
 }
 if(k===38||k===40){
  if(el.hasAttribute('data-shift')){if(k===40)focus(panel.querySelector('[data-reset]'));return}
  const i=buttons.indexOf(el);
  focus(k===38?buttons[el.closest('.editorActions')?buttons.length-3:i-1]:buttons[i+1])
 }
}
