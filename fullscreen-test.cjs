'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
if(fs.existsSync('dist/browsers'))process.env.PLAYWRIGHT_BROWSERS_PATH=path.resolve('dist/browsers');
const {webkit,chromium,devices}=require('playwright-core');

// Windows WebKit has real TextTracks and VTTCue, but no iOS video view.
// Reproduce the OS transition with the media events and inspect the cues
// available to the video itself, independently of Jellybrid's DOM overlay.
async function run(engine,device,options){
 const b=await engine.launch(options);
 try{
  const p=await b.newPage(devices[device]);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',route=>{
   const file=new URL(route.request().url()).pathname.slice(1)||'index.html';
   if(file==='test.mp4')return route.fulfill({path:'dist/clip.mp4',contentType:'video/mp4'});
   if(file==='test.vtt')return route.fulfill({contentType:'text/vtt',headers:{'Access-Control-Allow-Origin':'*'},
    body:'WEBVTT\n\n00:00.000 --> 00:00.100\nEarly\n\n00:00.100 --> 00:03.000\nOne &amp; &lt;two&gt;\nLine two\n\n00:02.000 --> 00:04.000\nOverlap\n'});
   if(!/^(?:vendor\/)?[\w.-]+\.(?:html|js|css)$/.test(file))return route.abort();
   return route.fulfill({path:'web/'+file})
  });
  await p.goto('https://jellybrid.test/');
  await p.evaluate(async()=>{
   jelly={token:'fixture',user:'demo'};mode='local';
   const item={Id:'movie',Type:'Movie',Name:'Test',disk:true};
   Object.defineProperties(document,{fullscreenEnabled:{value:false},webkitFullscreenEnabled:{value:false}});
   Object.defineProperty(HTMLVideoElement.prototype,'webkitEnterFullscreen',{configurable:true,value(){
    window.tracksOnEntry=Array.from(this.textTracks).filter(t=>t.mode==='showing').length;
    this.dispatchEvent(new Event('webkitbeginfullscreen'))
   }});
   app.innerHTML=playerView(item);
   const v=$('video'),s={Index:1,Language:'eng',Type:'Subtitle',IsExternal:true,DeliveryUrl:'/test.vtt',Codec:'webvtt'};
   player={item,source:{Id:'source'},video:v,streams:[s],sub:-1};
   wirePlayer(player);offerEpisodes(player);
   player.delays.set('source:1',-200);
   await setCaption(player,s)
  });
  // The Windows WebKit build exposes TextTrack but cannot decode this H.264 fixture.
  const clip=engine===chromium&&fs.existsSync('dist/clip.mp4');
  if(clip){
   await p.evaluate(async()=>{
    const v=player.video;
    v.autoplay=false;v.muted=true;v.preload='auto';
    v.src=URL.createObjectURL(await (await fetch('/test.mp4')).blob())
   });
   await p.waitForFunction(()=>player.video.readyState>=2||player.video.error,null,{timeout:10000});
   assert.equal(await p.evaluate(()=>player.video.error?.code||null),null)
  }
  assert.equal(await p.textContent('#captions'),'One & <two>\nLine two');
  await p.evaluate(()=>$('#expand').click());
  assert.equal(await p.evaluate(()=>window.tracksOnEntry),1,'Video must have captions before WebKit takes over');
  assert.deepEqual(await p.evaluate(()=>{
   const t=player.video.textTracks[0];
   return [t.mode,t.cues.length,t.cues[0].startTime,t.cues[0].endTime,t.cues[0].getCueAsHTML().textContent,
    t.cues[1].startTime,$('#captions').hidden,tvCaptions(player).length]
  }),['showing',2,0,2.8,'One & <two>\nLine two',1.8,true,0]);
  if(clip){
   for(const [pos,n] of [[2.3,2],[3.1,1],[.2,1]]){
    await p.evaluate(t=>{player.video.currentTime=t},pos);
    await p.waitForFunction(n=>!player.video.seeking&&player.video.textTracks[0].activeCues.length===n,n,{timeout:5000})
   }
   console.log('PASS',engine.name(),'native cue activation during forward and backward seeks')
  }
  assert.deepEqual(await p.evaluate(()=>{
   const v=player.video;
   v.dispatchEvent(new Event('webkitendfullscreen'));
   return [v.textTracks[0].mode,$('#captions').hidden,$('#captions').textContent]
  }),['disabled',false,'One & <two>\nLine two']);
  assert.deepEqual(await p.evaluate(async()=>{
   const v=player.video;
   player.delays.set('source:1',300);
   v.dispatchEvent(new Event('webkitbeginfullscreen'));
   const t=v.textTracks[0],result=[v.textTracks.length,t.cues.length,t.cues[0].startTime];
   await setCaption(player,null);
   result.push(t.mode,$('#captions').hidden);
   await setCaption(player,player.streams[0]);
   return result.concat([t.mode,t.cues.length,$('#captions').hidden])
  }),[1,3,.3,'disabled',true,'showing',3,true]);
  assert.deepEqual(await p.evaluate(async()=>{
   const v=player.video;
   v.dispatchEvent(new Event('webkitendfullscreen'));
   Object.defineProperty(v,'webkitEnterFullscreen',{value(){throw Error('Denied')}});
   await toggleFullscreen();
   const result=[v.textTracks[0].mode];
   await setCaption(player,null);
   v.dispatchEvent(new Event('webkitbeginfullscreen'));
   return result.concat([v.textTracks[0].mode,$('#captions').hidden])
  }),['disabled','disabled',true]);
  assert.deepEqual(errors,[]);
  console.log('PASS',engine.name(),device,'native video captions, delayed and overlapping lines, Off, late delivery, exit and denied entry')
 }finally{await b.close()}
}
(async()=>{
 await run(webkit,'iPhone 13');
 await run(chromium,'Pixel 5',{channel:'msedge'})
})().catch(e=>{console.error(e);process.exitCode=1});
