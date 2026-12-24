'use strict';

// Private Homepage companion. Never proxy raw session data or accept client-supplied URLs.
const http=require('node:http');
const fs=require('node:fs');

function describe(server,s){
 const item=s.NowPlayingItem,play=s.PlayState||{},trans=s.TranscodingInfo;
 if(!item||s.IsActive===false)return null;
 const episode=item.SeriesName?[item.SeriesName,item.ParentIndexNumber!=null&&item.IndexNumber!=null?'S'+item.ParentIndexNumber+'E'+item.IndexNumber:'',item.Name].filter(Boolean).join(' · '):item.Name;
 const method=play.PlayMethod;
 const selected=item.MediaSources?.find(x=>x.Id===play.MediaSourceId);
 const streams=selected?.MediaStreams||item.MediaStreams||[];
 const video=streams.find(x=>x.Type==='Video'),audio=streams.find(x=>x.Type==='Audio'&&x.Index===play.AudioStreamIndex);
 const source=selected?.Bitrate||item.Bitrate||(video?.BitRate?video.BitRate+(audio?.BitRate||0):null);
 const bitrate=trans?.Bitrate||(method==='Transcode'?null:source);
 const progress=play.PositionTicks>=0&&item.RunTimeTicks>0?Math.min(100,Math.round(100*play.PositionTicks/item.RunTimeTicks)):null;
 return {server,user:s.UserName||'Unknown viewer',title:episode||'Unknown title',device:s.DeviceName||s.Client||'',
  paused:!!play.IsPaused,method:trans?.IsVideoDirect&&trans?.IsAudioDirect?'Remux':({DirectPlay:'Direct play',Transcode:'Transcode',DirectStream:'Direct stream'})[method]||'Playing',
  mbps:bitrate>0?Math.round(bitrate/1e5)/10:null,progress}
}
async function active(name){
 const base=new URL(process.env[name.toUpperCase()+'_URL']);
 if(!['http:','https:'].includes(base.protocol)||base.href!==base.origin+'/')throw Error('Expected server origin');
 const key=fs.readFileSync('/run/keys/'+name.toLowerCase(),'utf8').trim();
 if(!/^[a-zA-Z0-9._~/+=-]{8,1024}$/.test(key))throw Error('Invalid key');
 const res=await fetch(base.origin+'/Sessions',{headers:{
  Authorization:'MediaBrowser Client="Homepage", Device="Homepage", DeviceId="homepage", Version="1.0", Token="'+key+'"'
 },redirect:'error',signal:AbortSignal.timeout(4500)});
 if(!res.ok)throw Error('Session list unavailable');
 return (await res.json()).map(s=>describe(name,s)).filter(Boolean)
}
let current,until=0;
function report(){
 if(!current||Date.now()>=until){
  until=Date.now()+7000;
  current=Promise.all(['Jellyfin','Remux'].map(async server=>{
   try{return {server,items:await active(server)}}catch{return {server,offline:true,items:[]}}
  }))
 }
 return current
}
if(require.main===module)http.createServer(async(req,res)=>{
 if(req.method!=='GET'||!['/activity','/health'].includes(req.url)){res.writeHead(404);return res.end()}
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('Content-Type','application/json');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.end(req.url==='/health'?'{}':JSON.stringify(await report()))
}).listen(3081);
module.exports={describe};
