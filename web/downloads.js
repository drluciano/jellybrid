'use strict';

function downloadsEnabled(){return window.JELLYBRID_SERVERS.downloads===true&&useDisk()&&useStream()}
function releaseId(source){
 const path=/^\/remux\/([a-f0-9-]{32,36})(?:\/|$)/i.exec(source.Path||'');
 return path&&path[1].replace(/-/g,'')
}
function downloadControl(){
 if(!downloadsEnabled()||current.disk||!['Movie','Episode'].includes(current.Type))return '';
 return '<button class="restart saveRelease" data-action="download">'+icon('download')+'Download to library</button>'
}
// Keep a long-running client up to date after leaving the queue. No
// background traffic on profiles that haven't started a transfer.
let downloadTimer;
const waitingForFiles=new Set();
function followDownloads(jobs){
 clearTimeout(downloadTimer);
 const owner=jelly,profile=auth;
 let running=false,refresh=false;
 for(const j of jobs){
  if(['queued','checking','downloading','indexing'].includes(j.status)){
   waitingForFiles.add(j.id);running=true
  }else if(waitingForFiles.delete(j.id)&&j.status==='saved')refresh=true
 }
 if(refresh){
  for(const ms of [8000,45000])setTimeout(async()=>{
   if(owner!==jelly||profile!==auth||!downloadsEnabled())return;
   const shelves=rows;
   for(const row of shelves.filter(r=>r.disk&&!r.loading)){
    row.complete=false;
    await load(row).catch(()=>{})
   }
   if(rows===shelves&&screen==='home')renderRows(true)
  },ms)
 }
 if(running)downloadTimer=setTimeout(()=>{
  if(owner===jelly&&profile===auth&&downloadsEnabled())downloadRequest({action:'list'}).catch(()=>{})
 },30000)
}
async function downloadRequest(data){
 const owner=jelly,profile=auth;
 const signal=new AbortController(),timer=setTimeout(()=>signal.abort(),60000);
 try{
  const r=await fetch('/downloads',{method:'POST',redirect:'error',signal:signal.signal,
   headers:{'Content-Type':'application/json','X-Jellyfin-Token':jelly.token,'X-Remux-Token':auth.token},body:JSON.stringify(data)});
  const result=await r.json();
  if(!r.ok)throw Error(result.error||'Unable to reach Downloads.');
  if(owner===jelly&&profile===auth)followDownloads(result.jobs);
  return result.jobs
 }finally{clearTimeout(timer)}
}
function jobView(j,position){
 const progress=j.total?Math.min(100,100*j.bytes/j.total):0;
 const size=n=>n<1e9?(n/1e6).toFixed(1)+' MB':(n/1e9).toFixed(2)+' GB';
 const stats=j.status==='downloading'?[Math.floor(progress)+'%',size(j.bytes)+' of '+size(j.total),
  j.speed?size(j.speed)+'/s':'',j.speed?clock(Math.ceil((j.total-j.bytes)/j.speed))+' left':''].filter(Boolean).join(' · '):'';
 const note=j.message||({checking:'Checking release…',queued:position===1?'Up next':'Queued · '+position,indexing:'Updating Jellyfin…'})[j.status]||stats;
 const cancel=['queued','checking','downloading'].includes(j.status);
 const scan=j.status==='saved'&&!j.scanned;
 const title=escapeHTML(j.title||'Checking release'),label=title+(j.quality?' · '+escapeHTML(j.quality):'');
 const action=(op,text)=>'<button data-job="'+j.id+'" data-op="'+op+'" aria-label="'+text+' · '+label+'">'+text+'</button>';
 return '<article tabindex="-1" data-row="'+j.id+'" class="downloadJob '+j.status+'" aria-label="'+label+' · '+escapeHTML(note)+'"><strong>'+title+'</strong>'+
  (j.quality?'<span>'+escapeHTML(j.quality)+'</span>':'')+
  (stats?'<progress aria-label="Download progress · '+label+'" max="100" value="'+progress+'"></progress>':'')+
  '<p>'+escapeHTML(note)+'</p>'+
  (position>1?action('next','Download next'):'')+
  (cancel?action('cancel','Cancel download'):scan?action('scan','Request scan'):'')+'</article>'
}
function openDownloads(confirm){
 if(!downloadsEnabled()||loading||$('#trackDialog'))return;
 const trigger=$(confirm?'[data-action=download]':'[data-action=downloads]');
 const overlay=document.createElement('div');
 overlay.id='trackDialog';overlay.className='downloads';
 overlay.innerHTML='<section role="dialog" aria-modal="true" aria-labelledby="downloadsTitle"><div class="streamHeading"><h2 id="downloadsTitle">Downloads</h2><button aria-label="Close" data-close>'+icon('close')+'</button></div><div role="status" id="downloadStatus"></div><div id="downloadBody"></div></section>';
 presentLayer(overlay);clearPointer();
 const body=$('#downloadBody');
 let timer,stamp=0;
 function close(){
  clearTimeout(timer);clearPointer();dismissLayer(overlay);focus(trigger)
 }
 function render(jobs,moved,restoreId){
  const active=document.activeElement,previous=active.dataset,scroll=body.scrollTop;
  const history=jobs.some(j=>['saved','failed','cancelled'].includes(j.status));
  let queued=0;
  body.innerHTML=(history?'<button data-clear>Clear finished</button>':'')+
   '<p class="downloadHint">Transfers run on your server, even when you close Jellybrid.</p>'+
   (jobs.length?jobs.map(j=>jobView(j,j.status==='queued'?++queued:0)).join(''):'<p>No downloads yet. Select a streaming release to save it.</p>')+
   (jobs.some(j=>j.status==='saved')?'<button data-refresh>Refresh libraries</button>':'');
  body.scrollTop=scroll;
  const target=moved||restoreId||previous.row;
  const row=target&&body.querySelector('[data-row="'+target+'"]');
  const restore=previous.job?'[data-job="'+previous.job+'"][data-op="'+previous.op+'"]':
   active.hasAttribute('data-clear')?'[data-clear]':active.hasAttribute('data-refresh')?'[data-refresh]':null;
  if(row){
   if(moved)$('#downloadStatus').textContent=row.querySelector('strong').textContent+' · '+row.querySelector('p').textContent;
   const control=restoreId&&row.querySelector('[data-op=cancel]');
   if(control||moved)focusTrack(control||row);else focus(row)
  }else if(restore&&body.querySelector(restore))focus(body.querySelector(restore));
  else if(!overlay.contains(document.activeElement))focus(overlay.querySelector('[data-close]'));
  if(jobs.some(j=>['queued','checking','downloading','indexing'].includes(j.status)))timer=setTimeout(()=>update(),2000)
 }
 async function update(data={action:'list'},restoreId=null){
  clearTimeout(timer);
  const n=++stamp;
  if(!overlay.isConnected)return;
  const moving=data.action==='next';
  if(moving)body.setAttribute('aria-busy','true');
  else if(data.action!=='list'||!body.children.length){
   body.innerHTML=activity(data.action==='add'?'Adding to queue':'Checking downloads');focus(overlay.querySelector('[data-close]'))
  }
  try{
   const jobs=await downloadRequest(data);
   if(overlay.isConnected&&stamp===n)render(jobs,moving&&data.id,restoreId)
  }catch(err){
   if(!overlay.isConnected||stamp!==n)return;
   body.innerHTML='<p>'+escapeHTML(err.message)+'</p><button data-list>View downloads</button>';
   focus(body.querySelector('button'))
  }finally{if(moving)body.removeAttribute('aria-busy')}
 }
 let request;
 overlay.onclick=e=>{
  e.stopPropagation();
  const b=e.target.closest('button');
  if(e.target===overlay||b&&b.hasAttribute('data-close')){close();return}
  if(!b||body.hasAttribute('aria-busy'))return;
  if(b.hasAttribute('data-refresh')){close();home(true);return}
  if(b.hasAttribute('data-list')){update(undefined,request&&request.action==='cancel'?request.id:null);return}
  if(b.hasAttribute('data-confirm')){update(request);return}
  if(b.dataset.op==='scan'||b.dataset.op==='next'){
   update({action:b.dataset.op,id:b.dataset.job});return
  }
  if(b.hasAttribute('data-clear')){
   clearTimeout(timer);stamp++;
   request={action:'clear'};
   body.innerHTML='<h3>Clear finished downloads?</h3><p>This removes completed, failed and cancelled entries from your history. Your files, active transfer and queue stay in place.</p><button data-list>Keep history</button><button data-confirm>Clear finished</button>';
   focus(body.querySelector('button'));return
  }
  if(b.dataset.op==='cancel'){
   clearTimeout(timer);stamp++;
   request={action:'cancel',id:b.dataset.job};
   const row=b.closest('article'),label=Array.from(row.querySelectorAll('strong,span'),n=>n.textContent).join(' · ');
   body.innerHTML='<h3>Cancel this download?</h3><p>'+escapeHTML(label)+'</p><p>The unfinished file will be removed.</p><button data-list>Keep downloading</button><button class="danger" data-confirm>Cancel download</button>';
   focus(body.querySelector('button'))
  }
 };
 if(!confirm){update();return}
 const s=info.sources[info.index],label=info.labels[info.index],release=releaseId(s);
 if(!release){close();toast('This stream has no downloadable file. Choose a different release.');return}
 request={action:'add',itemId:current.Id,releaseId:release};
 const description=[label.quality,label.title,label.details,label.size].filter(Boolean).join(' · ');
 const filename=(s.Path||'').split('/').slice(3).join('/');
 body.innerHTML='<div class="eyebrow">'+(current.Type==='Movie'?'Movies':'TV shows')+'</div><h3>'+escapeHTML(caption(current))+'</h3>'+
  '<div class="downloadRelease">'+escapeHTML(description)+(filename?'<small>'+escapeHTML(filename)+'</small>':'')+'</div>'+
  '<p>Save the original file to your server and add it to Jellyfin. Existing files will be kept.</p>'+
  '<button class="primaryPlay" data-confirm>Download to library</button><button data-close>Cancel</button>';
 focus(body.querySelector('[data-confirm]'))
}
function downloadsKey(k,el){
 const panel=$('#trackDialog'),buttons=Array.from(panel.querySelectorAll('button'));
 if([461,27,8,37].includes(k)){panel.querySelector('[data-close]').click();return}
 if(k===13&&buttons.includes(el)){el.click();return}
 if(k===38||k===40||k===9){
  const items=el.matches('article')?Array.from(panel.querySelectorAll('button,article:focus')):buttons;
  const next=items[items.indexOf(el)+(k===38?-1:1)];
  if(next)focusTrack(next);
  else $('#downloadBody').scrollTop+=k===38?-140:140
 }
}
