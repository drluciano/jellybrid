'use strict';

const symbols={
 close:'<path d="M5.5 5.5l13 13M18.5 5.5l-13 13"/>',
 back:'<path d="M21 12H3m8-8-8 8 8 8"/>',
 play:'<path class="solid" d="M6 4a1 1 0 0 1 1.5-.87l13 8a1 1 0 0 1 0 1.74l-13 8A1 1 0 0 1 6 20Z"/>',
 pause:'<rect class="solid" x="5" y="4" width="5" height="16" rx="1.2"/><rect class="solid" x="14" y="4" width="5" height="16" rx="1.2"/>',
 sound:'<path d="M3 10v4h4l5 5V5l-5 5H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
 subs:'<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M6 12h4m4 0h4M6 16h1m4 0h7"/>',
 check:'<path d="m5 12 4 4L19 6"/>'
};
function icon(which){
 const jump='<path transform="'+(which==='next'?'translate(24 0) scale(-1 1)':'translate(0 0)')+'" d="M5.64 1.9V5.64H9.38M5.64 5.64A9 9 0 1 1 3.54 15.08"/><text x="12" y="15.2" font-size="9" font-family="Arial" fill="currentColor" stroke="none" font-weight="bold" text-anchor="middle">10</text>';
 return '<svg aria-hidden="true" viewBox="0 0 24 24">'+(symbols[which]||jump)+'</svg>'
}
function control(id,label,symbol,text=''){
 return '<button id="'+id+'" aria-label="'+label+'" data-player="'+id+'">'+icon(symbol)+text+'</button>'
}
function clock(t){
 const s=Math.max(0,Math.floor(Number.isFinite(t)?t:0)),pad=n=>String(n).padStart(2,'0');
 return (s>=3600?Math.floor(s/3600)+':':'')+pad(Math.floor(s/60)%60)+':'+pad(s%60)
}
function playerView(x){
 const episode=x.Type==='Episode';
 return '<div id="cinema"><video autoplay playsinline></video><div id="captions" hidden></div><div id="hud">'+
 '<div id="topline">'+control('leave','Back to details','back')+'<div id="now"><div class="eyebrow">'+escapeHTML(episode?x.SeriesName||'Episode':'Now playing')+'</div><h2>'+escapeHTML(caption(x))+'</h2></div><button id="advance" class="extra" data-player="advance" hidden aria-label="Next episode">'+icon('advance')+'</button><button class="extra" id="linkPlayer" data-player="linkPlayer" aria-label="Connect">'+icon('connect')+'</button></div>'+
 '<div id="transport">'+control('prev','Back 10 seconds','prev')+control('toggle','Play','play')+control('next','Forward 10 seconds','next')+'</div>'+
 '<div id="lower"><div id="timeline"><span id="elapsed">00:00</span><div id="seek" tabindex="0" role="slider" aria-label="Seek" aria-valuemin="0"><div id="seekline"><i id="buffered"></i><i id="played"></i><i id="previewFill"></i><i id="thumb"></i></div><div id="bubble" hidden></div></div><span id="duration">--:--</span></div>'+
 '<div id="bottomline"><div id="format"></div><span id="tips" hidden>←  → &nbsp; Adjust &nbsp; &nbsp; OK &nbsp; Jump here &nbsp; &nbsp; Back &nbsp; Cancel</span><div id="soundbuttons">'+control('sound','Choose audio','sound','Audio')+control('subs','Choose subtitles','subs','Subtitles')+fullscreenButton(true)+'</div></div></div>'+
 '<div id="picker" role="dialog" hidden></div></div><div id="episodePrompt" hidden></div><div id="spinner" class="activityRing" role="status" aria-label="Loading video" hidden></div></div>'
}
function durationOf(p){return Number.isFinite(p.video.duration)?p.video.duration:(p.source.RunTimeTicks||p.item.RunTimeTicks||0)/1e7}
function paintTime(p){
 const v=p.video,d=durationOf(p),pos=v.currentTime||0,target=p.preview==null?pos:p.preview;
 const percent=n=>Math.min(100,Math.max(0,n*100/(d||1)));
 let buffer=pos;
 for(let i=0;i<v.buffered.length;i++)if(v.buffered.start(i)<=pos+1)buffer=v.buffered.end(i);
 $('#elapsed').textContent=clock(pos);$('#duration').textContent=d?clock(d):'--:--';
 $('#buffered').style.width=percent(buffer)+'%';$('#played').style.width=percent(pos)+'%';
 $('#thumb').style.left=percent(target)+'%';
 $('#previewFill').style.left=percent(Math.min(pos,target))+'%';
 $('#previewFill').style.width=percent(Math.abs(target-pos))+'%';
 const seek=$('#seek');seek.setAttribute('aria-valuenow',Math.round(target));seek.setAttribute('aria-valuemax',Math.round(d));seek.setAttribute('aria-valuetext',clock(target));
 const bubble=$('#bubble');bubble.hidden=p.preview==null;$('#tips').hidden=bubble.hidden;
 $('#hud').classList.toggle('preview',!bubble.hidden);
 if(!bubble.hidden){
  const delta=Math.round(target-pos);
  bubble.innerHTML=clock(target)+'<small>'+(delta>=0?'+':'−')+clock(Math.abs(delta))+'</small>';
  bubble.style.left=Math.max(11,Math.min(89,percent(target)))+'%'
 }
}
function controls(){
 const p=player;if(!p)return;
 $('#cinema').classList.add('showControls');
 $('#hud').classList.remove('asleep');clearTimeout(p.hide);
 p.hide=setTimeout(()=>{
  if(player===p&&!p.failed&&!p.video.paused&&!p.menu&&p.preview==null&&!p.switching&&
     !(p.keyboard&&document.activeElement.closest('#hud'))){
   $('#cinema').classList.remove('showControls');$('#hud').classList.add('asleep');$('#hud').classList.remove('navmode');p.nav=false;
   if(document.activeElement.closest('#hud'))document.activeElement.blur()
  }
 },3800)
}
function playState(p){
 const v=p.video,b=$('#toggle');
 b.innerHTML=icon(v.paused?'play':'pause');b.setAttribute('aria-label',v.paused?'Play':'Pause');
 const height=v.videoHeight,quality=v.videoWidth>=3700||height>=1800?'4K':height?height+'p':'';
 // Describe the requested path. Only the display can confirm its picture mode.
 const method=p.method==='DirectPlay'?'Direct Play':onTV&&p.videoRoute?p.videoRoute:'HLS';
 $('#format').textContent=[quality,p.item.disk?'Local file':'',method].filter(Boolean).join('   ·   ');
 paintTime(p);controls()
}
function go(p,id){
 p.nav=true;$('#hud').classList.add('navmode');focus($('#'+id));controls()
}
function preview(p,to){
 const d=durationOf(p);if(!d)return;
 if(p.preview==null){p.wasPlaying=!p.video.paused;p.preview=p.video.currentTime;p.video.pause()}
 p.preview=Math.max(0,Math.min(d,to));go(p,'seek');paintTime(p)
}
function finishSeek(p,commit){
 if(p.preview==null)return;
 const target=p.preview;p.preview=null;p.drag=false;
 if(commit&&!guestControl('seek',target)){p.video.currentTime=target}
 paintTime(p);p.nav=false;$('#hud').classList.remove('navmode');focus($('#toggle'));
 if(p.wasPlaying)p.video.play().catch(()=>{});controls()
}
function toggle(){
 const p=player;
 if(p.failed){retryPlayback(p);return}
 if(p.preview!=null){finishSeek(p,true);return}
 if(guestControl(p.video.paused?'play':'pause'))return;
 if(p.video.paused)p.video.play().catch(()=>toast('Unable to play'));else p.video.pause();controls()
}
function trackLabel(s){
 const lang={eng:'English',en:'English',rus:'Russian',ru:'Russian',spa:'Spanish',fra:'French',deu:'German',ita:'Italian',jpn:'Japanese',kor:'Korean',por:'Portuguese'};
 return s.DisplayTitle||s.Title||lang[s.Language]||s.Language||'Track '+s.Index
}
function trackDetail(s){
 return [(s.Codec||'').toUpperCase(),({2:'Stereo',6:'5.1',8:'7.1'})[s.Channels],s.IsForced?'Forced':''].filter(Boolean).join('  ·  ')
}
function trackNumber(t,tracks){
 if(t.Type!=='Subtitle'||t.native||t.online)return '';
 const same=tracks.filter(s=>s.Type==='Subtitle'&&!s.native&&!s.online&&language(s.Language)===language(t.Language));
 return same.length>1?' · Track '+(same.indexOf(t)+1):''
}
// Searches run only on request. Keep the media and session on Jellyfin.
function onlineCaptionButton(p){
 if(!p.item.disk||!useStream())return '';
 const label=p.searchingSubs?'Looking for subtitles…':p.onlineTracks?'Search again':'Find online subtitles';
 return '<button id="findSubs" aria-busy="'+!!p.searchingSubs+'">'+label+'<b>Remux</b></button>'+
  (p.subtitleStatus?'<p role="status">'+escapeHTML(p.subtitleStatus)+'</p>':'')
}
function subtitleTracks(p){
 return p.streams.filter(availableSub).concat(p.onlineTracks||[],tvCaptions(p))
}
async function findOnlineCaptions(p){
 if(p.searchingSubs||!p.item.disk||!useStream())return;
 p.searchingSubs=true;p.subtitleStatus='';
 const button=$('#findSubs');
 button.textContent='Looking for subtitles…';button.setAttribute('aria-busy','true');
 try{
  const other=versions.get(p.item);
  const item=other&&other.other||await streamVersion(p.item);
  if(player!==p)return;
  if(!item||item.disk)throw Error('Remux could not match this local title.');
  const listing=await titleSources(item);
  if(player!==p)return;
  const key=/\bJB-([a-f0-9]{12})\b/i.exec(p.source.Path||p.source.Name||'');
  const exact=key&&listing.sources.find(s=>(releaseId(s)||'').toLowerCase().startsWith(key[1].toLowerCase()));
  const english=s=>(s.MediaStreams||[]).filter(t=>t.Type==='Subtitle'&&t.IsExternal&&textSub(t)&&language(t.Language)==='eng'&&
   /^\/Videos\/[a-f0-9-]+\/[a-f0-9-]+\/Subtitles\/\d+\/0\/Stream\.(?:vtt|srt)(?:\?|$)/i.test(t.DeliveryUrl||''));
  const fallback=listing.sources.find(s=>english(s).length);
  let source=exact||fallback||listing.sources[0];
  if(source&&!english(source).length){
   const result=await playbackInfo(item,{MediaSourceId:releaseId(source)||source.Id,IsPlayback:false,DeviceProfile:profile(),MaxStreamingBitrate:120000000}).catch(()=>null);
   source=result&&(result.MediaSources||[]).find(s=>sameRelease(s,source)&&english(s).length)||fallback
  }
  if(player!==p)return;
  const tracks=source?english(source).slice(0,6):[];
  if(!tracks.length)throw Error('No English subtitles returned by Remux for this title.');
  p.onlineTracks=tracks.map((t,i)=>({...t,Index:-10000-i,online:true,DisplayTitle:'English · Online '+(i+1)}));
  p.subtitleStatus=exact&&sameRelease(exact,source)?'Matched the downloaded release.':'Matched the title. Check timing for this cut.'
 }catch(err){p.subtitleStatus=err.message}
 finally{
  p.searchingSubs=false;
  if(player===p&&p.menu==='subs'&&!$('#subtitleEditor')&&!p.failed){
   menu(p,'subs');focusTrack($('#picker [data-track="-10000"]')||$('#findSubs'))
  }
 }
}
function menu(p,kind){
 clearPointer();
 const audio=kind==='sound',active=audio?p.audio:p.sub;
 p.menu=kind;controls();$('#cinema').classList.add('choosing');$('#hud').classList.add('menu');$('#'+kind).classList.add('chosen');
 const tracks=audio?p.streams.filter(t=>t.Type==='Audio'):subtitleTracks(p);
 if(!audio)tracks.unshift({Index:-1,Title:'Off'});
 const box=$('#picker');box.hidden=false;box.setAttribute('aria-label',audio?'Audio':'Subtitles');box.setAttribute('aria-modal','true');
 const tools=audio?'':onlineCaptionButton(p)+'<button id="editStyle">Subtitle settings <b>›</b></button>'+
  (p.cueIndex?'<button id="editTiming">Subtitle delay <b>'+delayLabel(p)+'</b></button>':'');
 box.innerHTML='<div class="streamHeading"><h2>'+(audio?'Audio':'Subtitles')+'</h2><button data-close aria-label="Close">'+icon('close')+'</button></div>'+tools+(!audio&&tracks.length===1?'<p>No captions delivered by '+(p.item.disk?'Jellyfin':'Remux')+' or the TV.</p>':'')+'<div id="optionsList">' +(tracks.map(s=>{
  const selected=active===s.Index;
  const count=p.cueCounts.get(s),details=count==null?'':count?' · '+count.toLocaleString()+(count===1?' cue':' cues'):' · Unreadable';
  return '<button aria-pressed="'+selected+'" data-track="'+Number(s.Index)+'" class="'+(selected?'selected':'')+'"><span class="trackName">'+escapeHTML(trackLabel(s)+trackNumber(s,tracks))+'<small>'+escapeHTML(trackDetail(s)+burnLabel(p.source,s)+details)+'</small></span>'+(selected?icon('check'):'')+'</button>'
 }).join('')||'<p>No alternate tracks available.</p>')+'</div>';
 const selected=box.querySelector('.selected')||box.querySelector('button:not([data-close])')||box.querySelector('[data-close]');if(selected){focus(selected);selected.scrollIntoView({block:'nearest'})}
}
function closeMenu(p){
 clearPointer();
 $('#cinema').classList.remove('choosing');
 const kind=p.menu;p.menu=null;$('#picker').hidden=true;$('#hud').classList.remove('menu');$('#'+kind).classList.remove('chosen');go(p,kind);resumeCountdown(p)
}
function availableSub(t){
 return t.Type==='Subtitle'&&(t.DeliveryMethod==='Encode'||(t.DeliveryMethod!=='Embed'&&textSub(t)))
}
function videoFormat(s){
 const video=(s.MediaStreams||[]).find(t=>t.Type==='Video')||{};
 const type=String(video.VideoRangeType||''),transfer=String(video.ColorTransfer||'');
 const classify=value=>/\bDV\b|Dolby[ ._-]?Vision|DOVI/i.test(value)?'Dolby Vision':
  /HDR10\+|HDR10Plus/i.test(value)?'HDR10+':/HDR10/i.test(value)?'HDR10':
  /HLG/i.test(value)?'HLG':/HDR/i.test(value)?'HDR':/SDR/i.test(value)?'SDR':'';
 // Prefer probed video metadata. Resolution and bit depth alone do not imply HDR.
 const range=classify(type)||(video.DvProfile?'Dolby Vision':'')||
  (/smpte.?2084|^pq$/i.test(transfer)?'HDR':/arib.?std.?b67|hlg/i.test(transfer)?'HLG':'')||
  classify(video.VideoRange)||classify(s.Name);
 const hevc=video.Codec?/^(hevc|h\.?265|hvc1|hev1)$/i.test(video.Codec):/hevc|[hx]\.?265/i.test(s.Name||'');
 return {range,hevc,hdr:!!range&&range!=='SDR'}
}
function burnLabel(source,t){
 return onTV&&t.Type==='Subtitle'&&!t.native&&!textSub(t)&&videoFormat(source).hdr?' · Burn-in turns off HDR':''
}
function automaticSubs(source){
 const keepHDR=onTV&&videoFormat(source).hdr;
 return (source.MediaStreams||[]).filter(t=>availableSub(t)&&(!keepHDR||textSub(t)))
}
function sameRelease(a,b){
 const first=releaseId(a),second=releaseId(b);
 return first&&second?first===second:a.Id===b.Id
}
function resolvedSource(result,requested){
 const sources=(result.MediaSources||[]).filter(t=>t.Id&&!/^0+$/.test(t.Id));
 if(requested.local){
  const exact=sources.find(s=>usable(s)&&s.Id===requested.Id);
  if(!exact)throw Error('Local file unavailable. Check that Jellyfin can still read it.');
  return {...exact,local:true,Id:requested.Id}
 }
 const source=sources.find(t=>remoteSource(t)&&sameRelease(requested,t))||sources.find(remoteSource);
 if(!source)throw Error('Remux could not open this stream. Choose another source.');
 return source
}
function resolveTrack(source,previous,type,config,allowBurn=false){
 const subtitle=type==='Subtitle';
 const list=subtitle&&!allowBurn?automaticSubs(source):(source.MediaStreams||[]).filter(t=>subtitle?availableSub(t):t.Type===type);
 if(previous){
  const matches=list.filter(t=>language(t.Language)===language(previous.Language));
  const same=matches.find(t=>t.Index===previous.Index&&t.Codec===previous.Codec&&t.IsForced===previous.IsForced);
  if(same)return same;
  if(matches.length)return matches.find(t=>t.Codec===previous.Codec&&t.Channels===previous.Channels&&!!t.IsForced===!!previous.IsForced)||matches[0]
 }
 return preferredTrack(list,config,subtitle,subtitle?source.DefaultSubtitleStreamIndex:source.DefaultAudioStreamIndex,source.local)
}
function tvCaptions(p){
 return Array.from(p.video.textTracks).filter(t=>t!==p.fullscreenTrack&&['subtitles','captions'].includes(t.kind)).map((t,i)=>({
  Type:'Subtitle',Language:t.language,Title:t.label,Index:-2-i,Codec:'TV',native:t
 }))
}
function clearSub(p){
 if(p.captionRequest)p.captionRequest.abort();
 p.captionRequest=null;
 clearTimeout(p.cueTimer);p.cueIndex=null;
 syncVideoCaptions(p);
 if(p.overlay){p.overlay.hidden=true;p.overlay.textContent=''}
 for(const t of Array.from(p.video.textTracks))if(t.kind==='subtitles'||t.kind==='captions')t.mode='disabled'
}
function textSub(s){return s&&s.DeliveryMethod!=='Encode'&&(/^(subrip|srt|vtt|webvtt|ass|ssa|mov_text|text)$/i.test(s.Codec)||/\.vtt/i.test(s.DeliveryUrl||''))}
function forcedCaption(t){return t.IsForced||/\bforced\b/i.test([t.Title,t.DisplayTitle].join(' '))}
function captionChoices(p,s){
 const lang=language(s.Language);
 if(!p.autoSubtitles||forcedCaption(s)||!lang||lang==='und')return [s];
 // Only probe delivered sidecars. Never request extraction, burned-in video
 // or another language to replace a signs-only or broken default.
 const others=p.streams.filter(t=>t.Index!==s.Index&&availableSub(t)&&textSub(t)&&
  t.IsExternal&&t.DeliveryUrl&&language(t.Language)===lang&&!forcedCaption(t));
 return [s,...others.slice(0,5)]
}
async function readCaptions(p,s,request){
 const path=/\.(vtt|srt)(?:\?|$)/i.test(s.DeliveryUrl||'')?s.DeliveryUrl:'/Videos/'+p.item.Id+'/'+p.source.Id+'/Subtitles/'+s.Index+'/0/Stream.vtt';
 const timeout=setTimeout(()=>request.abort(),p.item.disk&&!s.online&&!s.IsExternal?20000:7000);
 try{
  const res=await fetch(mediaUrl(path,s.online?{disk:false}:p.item),{signal:request.signal,redirect:s.online?'error':'follow'});
  if(!res.ok)throw Error('Subtitle download failed');
  return parseCaptions(await res.text())
 }finally{clearTimeout(timeout)}
}
async function setCaption(p,s){
 if(p.captionRequest)p.captionRequest.abort();
 const previous=subtitleTracks(p).find(t=>t.Index===p.sub);
 p.desiredSub=s;
 if(!s){p.autoTV=false;clearSub(p);p.sub=-1;return}
 if(s.native){clearSub(p);s.native.mode='showing';p.sub=s.Index;return}
 let best;
 for(const track of captionChoices(p,s)){
  const request=p.captionRequest=new AbortController();
  let cues;
  try{cues=await readCaptions(p,track,request)}catch(_){cues=[]}
  if(player!==p||request!==p.captionRequest)return;
  p.cueCounts.set(track,cues.length);
  if(!cues.length)continue;
  const sparse=sparseCaptions(p,cues);
  if(!best||(!sparse&&cues.length>=2*best.cues.length))best={track,cues,sparse};
  if(!best.sparse)break
 }
 p.captionRequest=null;
 if(!best){
  p.desiredSub=previous;
  throw Error('No readable captions. Select another subtitle track.')
 }
 clearSub(p);
 p.desiredSub=best.track;p.sub=best.track.Index;p.cueIndex=best.cues;
 p.overlay=$('#captions');syncVideoCaptions(p);renderCaptions(p);report(p,'/Progress');
 if(p.menu==='subs'&&!$('#subtitleEditor'))menu(p,'subs');
 if(p.autoSubtitles&&best.sparse&&!forcedCaption(best.track))toast('This subtitle track has very few lines. Check Subtitles for other tracks.')
}
// Static playback sends every audio track unchanged. Ask Remux to map one
// explicitly when the TV cannot expose the full track list.
function trackUrl(item,source,sid,audio,burn=-1){
 const url=new URL(mediaUrl(source.TranscodingUrl||'/videos/'+enc(item.Id)+'/master.m3u8',item));
 const q=url.searchParams;
 if(!source.TranscodingUrl){
  q.set('VideoCodec',burn>=0?'h264':'copy');
  q.set('AudioCodec','aac');q.set('SegmentContainer','ts');
  q.set('MediaSourceId',source.Id);q.set('PlaySessionId',sid);q.set('DeviceId',id)
 }
 // A direct-playable Jellyfin file has no TranscodingUrl. When changing
 // audio, supply a real video budget even if the preferred route is a remux.
 // Without one Jellyfin's alternate H.264 rendition can be just 416x234.
 if(item.disk&&!source.TranscodingUrl){
  q.set('VideoBitrate','119360000');q.set('AudioBitrate','640000');
  if(onTV&&burn<0){
   const streams=source.MediaStreams||[];
   const video=streams.find(t=>t.Type==='Video');
   const sound=streams.find(t=>t.Type==='Audio'&&t.Index===audio);
   const copyAudio=!!sound&&/^(aac|ac3|eac3)$/i.test(sound.Codec);
   if(video&&/^(hevc|h264)$/i.test(video.Codec)){
    q.set('VideoCodec',video.Codec.toLowerCase());q.set('AllowVideoStreamCopy','true')
   }
   q.set('AudioCodec',copyAudio?sound.Codec.toLowerCase():'aac');
   q.set('AllowAudioStreamCopy',String(copyAudio));
   if(!copyAudio)q.set('MaxAudioChannels','6')
  }
 }
 if(!onTV){
  q.set('VideoCodec','h264');q.set('AudioCodec','aac');q.set('MaxAudioChannels','2');
  const streams=source.MediaStreams||[];
  const video=streams.find(t=>t.Type==='Video'),sound=streams.find(t=>t.Type==='Audio'&&t.Index===audio);
  q.set('AllowVideoStreamCopy',String(burn<0&&!!video&&/^h264$/i.test(video.Codec)&&!(video.BitDepth>8)));
  q.set('AllowAudioStreamCopy',String(!!sound&&/^aac$/i.test(sound.Codec)&&sound.Channels<=2));
  q.set('SegmentContainer','ts')
 }
 // Remux can return a video-encoding URL for its default subtitle or audio
 // selection. Reconcile it with the final tracks, including on a mid-film switch.
 // Jellyfin's own HLS API and browser compatibility profiles stay independent.
 const format=videoFormat(source);
 if(onTV&&!item.disk&&format.hdr&&format.hevc&&burn<0){
  for(const key of Array.from(q.keys())){
   if(/^(VideoCodec|VideoBitrate|MaxWidth|MaxHeight|SubtitleMethod|SubtitleStreamIndex|AllowVideoStreamCopy|AudioStreamIndex|TranscodeReasons)$/i.test(key))q.delete(key)
  }
  q.set('VideoCodec','copy');q.set('AllowVideoStreamCopy','true');
  const sound=(source.MediaStreams||[]).find(t=>t.Type==='Audio'&&t.Index===audio);
  if(!q.has('AudioCodec')||sound&&!audioOK(sound))q.set('AudioCodec','aac')
 }
 if(audio!=null)q.set('AudioStreamIndex',audio);
 q.set('SubtitleStreamIndex',burn);
 if(burn>=0){q.set('SubtitleMethod','Encode');if(!q.get('VideoCodec')||q.get('VideoCodec')==='copy')q.set('VideoCodec','h264')}
 return url.href
}
async function chooseTrack(p,index){
 if(p.switching)return;
 const audio=p.menu==='sound';closeMenu(p);
 if(!audio){p.autoSubtitles=false;p.autoTV=false}
 if(index===(audio?p.audio:p.sub)&&!(index===-1&&!audio&&p.desiredSub))return;
 const a=audio?index:p.audio,sub=audio&&p.desiredSub?p.desiredSub.Index:audio?p.sub:index;
 const s=subtitleTracks(p).find(t=>t.Index===sub);
 p.switching=true;$('#spinner').hidden=false;
 try{
  if(!audio&&!p.burn&&(!s||textSub(s)||s.native))await setCaption(p,s);
  else{
   const burn=!!s&&!s.native&&!textSub(s);
   const result=await playbackInfo(p.item,{
    MediaSourceId:p.source.Id,DeviceProfile:profile(),AudioStreamIndex:a,SubtitleStreamIndex:burn?sub:-1,
    MaxStreamingBitrate:120000000,EnableDirectPlay:false,EnableDirectStream:false,EnableTranscoding:true,IsPlayback:true
   });
   if(player!==p||p.failed)return;
   const source=resolvedSource(result,p.source);
   if(!sameRelease(p.source,source))throw Error('This version is unavailable. Choose another version before changing tracks.');
   const requested=p.streams.find(t=>t.Type==='Audio'&&t.Index===a);
   const chosen=resolveTrack(source,requested,'Audio',info.config);
   if(requested&&(!chosen||language(chosen.Language)!==language(requested.Language)))throw Error('That audio language is unavailable on the returned stream.');
   const nextAudio=chosen&&chosen.Index;
   const candidate=s&&s.online?s:s&&resolveTrack(source,s,'Subtitle',info.config,burn);
   const caption=candidate&&language(s.Language)===language(candidate.Language)?candidate:null;
   if(s&&!audio&&!caption)throw Error('That subtitle language is unavailable on the returned stream.');
   const nextBurn=!!caption&&!textSub(caption);
   const url=trackUrl(p.item,source,result.PlaySessionId||p.sid,nextAudio,nextBurn?caption.Index:-1);
   const pos=p.video.currentTime,paused=p.video.paused;
   if(result.PlaySessionId&&result.PlaySessionId!==p.sid)report(p,'/Stopped');
   clearInterval(p.interval);p.started=false;
   clearSub(p);p.desiredSub=caption;p.audio=nextAudio;p.sub=nextBurn?caption.Index:-1;p.burn=nextBurn;
   p.source=source;p.streams=source.MediaStreams||[];p.sid=result.PlaySessionId||p.sid;
   p.method='Transcode';p.start=pos;attachVideo(p,url,true,!paused);
   if(onTV&&nextBurn&&videoFormat(source).hdr)toast('Burned-in subtitles use SDR. Select a text track or Off to restore original video.');
   if(caption&&!nextBurn)await setCaption(p,caption)
   else if(s&&!caption)toast('Subtitles unavailable after switching audio.')
  }
  if(player===p)report(p,'/Progress')
 }catch(error){if(player===p)toast(error.message)}
 finally{if(player===p){p.switching=false;$('#spinner').hidden=true;controls()}}
}
function playerKey(p,k){
 const active=document.activeElement;
 if(p.failed){
  if([461,27,8,413].includes(k))stopPlayer();
  else if(k===13&&active.closest('#playFailure'))active.click();
  else if([13,32,415].includes(k))retryPlayback(p);
  else if(k>=37&&k<=40)cycleFocus($('#playFailure'),k===37||k===38);
  return
 }
 controls();
 if(p.counting){
  if([461,27,8,413].includes(k))stopPlayer();
  else if(k===13&&active.closest('#episodePrompt'))active.click();
  else if(k>=37&&k<=40)cycleFocus($('#episodePrompt'),k===37||k===38);
  return
 }
 if(!p.menu&&p.preview==null&&p.prompt&&k===38&&!p.nav){go(p,'skipPart');return}
 if(active.id==='skipPart'&&k===13){active.click();return}
 if([461,27,8].includes(k)){
  if(p.preview!=null)finishSeek(p,false);else if(p.menu)closeMenu(p);else stopPlayer();
  return
 }
 if(k===413){stopPlayer();return}
 if(p.menu){
  if(k===13&&active.matches('#picker button'))active.click();
  else if(k===37||k===39)closeMenu(p);
  else if(k===38||k===40){
   const list=Array.from(document.querySelectorAll('#picker button'));
   focusTrack(list[list.indexOf(active)+(k===38?-1:1)])
  }
  return
 }
 if(k===19||k===415||k===32){
  if(p.preview!=null)finishSeek(p,true);
  if(k===19){if(!guestControl('pause'))p.video.pause()}else if(k===415){if(!guestControl('play'))p.video.play().catch(()=>{})}else toggle();return
 }
 if(k===13){if(p.preview!=null)finishSeek(p,true);else if(p.nav&&active.id==='seek')preview(p,p.video.currentTime);else if(p.nav&&active.dataset.player)active.click();else toggle();return}
 if(k===412||k===417||([37,39].includes(k)&&(!p.nav||active.id==='seek'||p.preview!=null))){
  preview(p,(p.preview==null?p.video.currentTime:p.preview)+([37,412].includes(k)?-10:10));return
 }
 if(p.preview!=null)return;
 const adv=$('#advance').hidden?'linkPlayer':'advance';
 const moves={leave:['leave','leave',adv,'toggle'],advance:['leave','advance','linkPlayer','toggle'],linkPlayer:[adv==='advance'?'advance':'leave','linkPlayer','linkPlayer','toggle'],prev:['prev','leave','toggle','seek'],toggle:['prev','leave','next','seek'],next:['toggle','leave','next','seek'],seek:['seek','toggle','seek','sound'],sound:['sound','seek','subs','sound'],subs:['sound','seek','subs','subs']};
 if($('#expand')){moves.subs[2]='expand';moves.expand=['subs','seek','expand','expand']}
 if(k>=37&&k<=40)go(p,p.nav&&moves[active.id]?moves[active.id][k-37]:k===38?'toggle':'sound')
}
function wirePlayer(p){
 const v=p.video,seek=$('#seek'),root=$('#cinema');
 if(!onTV)for(const event of ['webkitbeginfullscreen','webkitendfullscreen','webkitpresentationmodechanged']){
  v.addEventListener(event,()=>{
   if(player!==p)return;
   videoFullscreen(p,event==='webkitbeginfullscreen'||event==='webkitpresentationmodechanged'&&v.webkitPresentationMode==='fullscreen');
   syncFullscreen()
  })
 }
 p.delays=new Map();p.cueCounts=new WeakMap();
 applyCaptionStyle(root,captionStyle());
 v.onratechange=()=>renderCaptions(p);
 v.onseeked=()=>{
  if(player!==p||p.failed||v.error)return;
  if(v.readyState>=2){p.last=v.currentTime;report(p,'/Progress')}
  renderCaptions(p)
 };
 root.addEventListener('focusin',ev=>{
  if(player!==p||!p.keyboard||!ev.target.closest('#hud'))return;
  p.nav=true;$('#hud').classList.add('navmode');controls()
 });
 root.addEventListener('pointerdown',()=>{p.keyboard=false});
 document.body.classList.add('playing');
 const point=e=>{const box=seek.getBoundingClientRect();return (e.clientX-box.left)*durationOf(p)/box.width};
 seek.onpointerdown=e=>{
  if(!durationOf(p))return;
  e.preventDefault();seek.setPointerCapture(e.pointerId);p.drag=true;preview(p,point(e))
 };
 seek.onpointermove=e=>{if(p.drag)preview(p,point(e))};
 seek.onpointerup=e=>{if(p.drag){preview(p,point(e));finishSeek(p,true)}};
 seek.onpointercancel=()=>finishSeek(p,false);
 root.onmousemove=()=>{if(!p.failed)controls()};
 root.onclick=e=>{
  e.stopPropagation();
  if(p.failed)return;
  controls();
  const b=e.target.closest('button');
  if(p.counting)return;
  if(p.menu==='subs'&&b&&b.id==='findSubs'){findOnlineCaptions(p);return}
  if(p.menu==='subs'&&b&&b.id==='editStyle'){openSubtitleSettings(p);return}
  if(p.menu==='subs'&&b&&b.id==='editTiming'){openSubtitleDelay(p);return}
  if(p.menu){if(b&&b.hasAttribute('data-track'))chooseTrack(p,Number(b.dataset.track));else closeMenu(p);return}
  if(e.target.closest('#seek')){if(!window.PointerEvent){preview(p,point(e));finishSeek(p,true)}return}
  if(p.preview!=null){finishSeek(p,false);return}
  if(!b||b.id==='toggle'){p.nav=false;$('#hud').classList.remove('navmode');toggle();return}
  if(b.id==='linkPlayer'){openConnect();return}
  if(b.id==='advance'){advanceEpisode(p,true);return}
  if(b.id==='expand'){
   toggleFullscreen();return
  }
  if(b.id==='leave'){stopPlayer();return}
  if(b.id==='prev'||b.id==='next'){preview(p,v.currentTime+(b.id==='prev'?-10:10));finishSeek(p,true);return}
  if(b.id==='sound'||b.id==='subs')menu(p,b.id)
 };
 v.onwaiting=()=>{if(player===p&&!p.failed&&p.preview==null)$('#spinner').hidden=false};
 v.oncanplay=()=>{if(player===p)$('#spinner').hidden=true};
 v.onloadedmetadata=()=>{
  if(player!==p)return;
  if(p.autoTV&&!p.desiredSub&&!p.burn){
   const tv=p.restoreNative?tvCaptions(p).find(t=>language(t.Language)===language(p.restoreNative)):preferredTrack(tvCaptions(p),info.config,true);
   if(tv)setCaption(p,tv).catch(()=>toast('Unable to enable TV captions.'))
  }
  if(p.start&&p.start<durationOf(p)){v.currentTime=p.start;p.start=0}
  playState(p)
 };
 v.onplaying=()=>{if(player!==p||p.failed)return;$('#spinner').hidden=true;renderCaptions(p);
  if(!p.started){p.started=true;report(p,'');p.interval=setInterval(()=>report(p,'/Progress'),10000)}playState(p)};
 v.onpause=()=>{if(player===p&&!p.failed&&!v.error){renderCaptions(p);playState(p);report(p,'/Progress')}};
 v.ontimeupdate=()=>{if(player!==p||p.failed||v.error)return;
  if(!v.seeking&&v.readyState>=2&&!p.start)p.last=v.currentTime;paintTime(p);promptEpisode(p);if(p.cueIndex)renderCaptions(p)};
 v.onended=()=>{if(player===p&&!p.failed)episodeEnded(p)};
 v.onerror=()=>{
  if(player!==p)return;
  if(!p.started&&p.method==='DirectPlay'&&p.trans){p.method='Transcode';attachVideo(p,p.trans,true);return}
  playError(p)
 };
 playState(p);$('#spinner').hidden=false
}
