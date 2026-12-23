'use strict';

// WebVTT stays in hidden mode. Leave the browser's cue list unmodified so
// seeking, negative offsets and resetting to zero never lose the first cue.
function delayKey(p){return p.source.Id+':'+p.sub}
function delayOf(p){return p.delays.get(delayKey(p))||0}
function delayLabel(p){
 const ms=delayOf(p);
 return (ms<0?'−':ms>0?'+':'')+(Math.abs(ms)/1000).toFixed(1)+' s'
}
function renderCaptions(p){
 if(player!==p||!p.track||p.track.readyState!==2)return;
 clearTimeout(p.cueTimer);
 const track=p.track.track,delay=delayOf(p);
 let active;
 if(!delay){
  p.cueIndex=null;active=Array.from(track.activeCues||[])
 }else{
  // Find all overlapping cues at the shifted time. The running maximum
  // lets the backwards scan stop even when a long cue spans shorter ones.
  if(!p.cueIndex){
   let end=0;
   p.cueIndex=Array.from(track.cues,c=>({cue:c,lastEnd:end=Math.max(end,c.endTime)}))
  }
  const list=p.cueIndex,v=p.video,t=v.currentTime-delay/1000;
  let lo=0,hi=list.length;
  while(lo<hi){
   const mid=(lo+hi)>>1;
   if(list[mid].cue.startTime<=t)lo=mid+1;else hi=mid
  }
  let next=lo<list.length?list[lo].cue.startTime:Infinity;
  active=[];
  for(let i=lo-1;i>=0&&list[i].lastEnd>t;i--){
   const c=list[i].cue;
   if(c.endTime>t){active.unshift(c);next=Math.min(next,c.endTime)}
  }
  // timeupdate also resynchronizes after buffering and changes in playback rate.
  if(!v.paused&&!v.seeking&&v.playbackRate>0&&next-t<1){
   p.cueTimer=setTimeout(()=>renderCaptions(p),Math.max(16,Math.ceil(1000*(next-t)/v.playbackRate)))
  }
 }
 const text=active.map(c=>c.getCueAsHTML?c.getCueAsHTML().textContent:c.text).join('\n');
 if(p.overlay.textContent!==text)p.overlay.textContent=text;
 p.overlay.hidden=!text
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
 set('size',1.64*parseInt(s.size,10)/100+'rem');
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
 app.appendChild(panel);
 panel.onclick=e=>{
  e.stopPropagation();
  const button=e.target.closest('button');
  if(!button)return;
  focus(button);
  if(button.hasAttribute('data-done')){
   clearPointer();panel.remove();
   if(p){$('#cinema').classList.remove(kind);controls()}
   focusTrack($(trigger));return
  }
  const step=e.target.closest('[data-step]');
  panel.adjust(button,step?Number(step.dataset.step):1)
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
  p&&p.sub<=-2?'The TV controls this track. Settings apply to text tracks.':'Saved for your profile on this TV.';
 const panel=editorPanel(p,'appearance','Subtitle settings',
  '<div id="sampleStage"><div id="sampleText">Look at those stars.</div></div>'+
  '<div class="stylePanel"><div class="eyebrow">Captions</div><h2>Subtitle settings</h2>'+
  '<p>Use ← and → to change a setting.</p>'+rows+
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
 if(!p.track||p.track.readyState!==2)return;
 const panel=editorPanel(p,'timing','Subtitle delay',
  '<div class="delayPanel"><div class="delayTitle"><h2>Subtitle delay</h2><strong aria-live="polite"></strong></div>'+
  '<button data-shift><span data-step="-1">‹ &nbsp; Earlier</span><b>0.1 s</b><span data-step="1">Later &nbsp; ›</span></button>'+
  '<div class="editorActions"><button data-reset>Reset to zero</button><button data-done>Done</button></div></div>','#editTiming');
 const refresh=()=>{
  const delay=delayOf(p);
  panel.querySelector('.delayTitle strong').textContent=delayLabel(p)+(delay<0?' earlier':delay>0?' later':'');
  $('#editTiming b').textContent=delayLabel(p)
 };
 panel.adjust=(button,step)=>{
  const delay=button.hasAttribute('data-shift')?Math.min(600000,Math.max(-600000,delayOf(p)+step*100)):0;
  p.delays.set(delayKey(p),delay);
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
  else panel.adjust(el,k===37?-1:1)
 }
 if(k===38||k===40){
  const i=buttons.indexOf(el);
  focus(k===38?buttons[el.closest('.editorActions')?buttons.length-3:i-1]:buttons[i+1])
 }
}
