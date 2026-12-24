'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
if(fs.existsSync('dist/browsers'))process.env.PLAYWRIGHT_BROWSERS_PATH=path.resolve('dist/browsers');
const {firefox,chromium}=require('playwright-core');
const {createRelay}=require('./rooms.cjs');
const live=process.env.TEST_DEPLOYED==='1';
const origin=live?new URL(process.env.JELLYBRID_ORIGIN).origin:'http://127.0.0.1:'+(process.env.TEST_EDGE?18744:18743),relay=createRelay(origin);
relay.removeAllListeners('request');
relay.on('request',(req,res)=>{
 const file=req.url==='/'?'index.html':req.url.slice(1);
 const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'};
 const type=mime[path.extname(file)];
 if(!type||!/^[a-zA-Z0-9./-]+$/.test(file)||file.includes('..')||!fs.existsSync('web/'+file)){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':type});
 res.end(fs.readFileSync('web/'+file))
});
const backend=port=>{const u=new URL(origin);u.port=port;return u.origin};
const api=process.env.JELLYFIN_URL||backend(8096);
const item={Type:'Movie',Name:'Winter Tide',Id:'winter',ProductionYear:2026,Overview:'On the far edge of the coast, a lighthouse keeper discovers a message from the future.',Genres:['Drama','Adventure'],CommunityRating:8.1,ImageTags:{Primary:'test'}};
const series={...item,Type:'Series',Name:'Northern Lights',Id:'aurora'};
const episodes=['First light','Into the night','Daybreak'].map((Name,i)=>({...item,Type:'Episode',Id:'ep'+i,Name,SeriesName:series.Name,SeriesId:series.Id,SeasonId:'s1',ParentIndexNumber:1,IndexNumber:i+1,RunTimeTicks:280000000}));
const errors=[],requests=[],played=[],captions=[];
async function fixture(route){
 const req=route.request(),u=new URL(req.url()),p=u.pathname;
 const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'*','Access-Control-Allow-Headers':'*'};
 if(u.origin===origin)return route.continue();
 if(u.origin!==api)return route.abort();
 if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
 let json={};
 if(p==='/Shows/NextUp')json={Items:[episodes[0]]};
 if(p==='/Genres')json={Items:['Action & Adventure','Adventure','Animation','Comedy','Crime','Drama','Fantasy','Horror','Kids','Music','Mystery','News','Reality','Romance','Sci-Fi & Fantasy','Science Fiction','Soap','Talk','Thriller','War','War & Politics','Western'].map(Name=>({Name}))};
 if(p==='/Items'){
  const x=u.searchParams.get('IncludeItemTypes')==='Series'?series:item;
  json={Items:Array.from({length:40},(_,i)=>i?{...x,Id:x.Id+i,Name:x.Name+' '+(i+1)}:x),TotalRecordCount:40}
 }
 if(p.endsWith('/Seasons'))json={Items:[{Name:'Season 1',Id:'s1',IndexNumber:1}]};
 if(p.endsWith('/Episodes'))json={Items:episodes};
 if(p.startsWith('/MediaSegments/'))json={Items:[{Type:'Intro',StartTicks:0,EndTicks:90e6}]};
 if(p.startsWith('/UserPlayedItems/'))played.push(req.method());
 if(p.startsWith('/Items/')){
  const x=[...episodes,item,series].find(x=>x.Id===p.split('/')[2]);
  if(x)json={...x,People:[{Type:'Actor',Name:'Ellis Adams',Role:'Alex'},{Name:'Emma Black',Type:'Director'}],Studios:[{Name:'Winter Films'}]};
 }
 if(p.includes('/Images/')){
  if(p.endsWith('Backdrop'))return route.fulfill({headers,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><defs><linearGradient id="a" x2="1" y2=".9"><stop stop-color="#01656f"/><stop offset="1" stop-color="#d09673"/></linearGradient></defs><rect width="1600" height="900" fill="url(#a)"/><circle cx="970" cy="410" r="235" fill="#e2ae84"/></svg>'});
  return route.fulfill({path:'web/jellybrid.svg',headers})
 }
 if(p.endsWith('/PlaybackInfo')){
  const body=req.postDataJSON();
  assert(!JSON.stringify(body.DeviceProfile.DirectPlayProfiles).includes('mkv'));
  const tracks=[2,3,4,5].map(Index=>({Type:'Subtitle',Language:'eng',Index,IsExternal:true,DeliveryMethod:'External',Codec:'webvtt',DeliveryUrl:'/captions/'+Index+'.vtt'}));
  tracks[1].IsForced=true;
  json={PlaySessionId:'play',MediaSources:[{Id:'version1',Container:'mkv',Name:'Winter Tide 1080p',SupportsDirectPlay:false,MediaStreams:[{Type:'Video',Codec:'hevc',Index:0},{Type:'Audio',Codec:'ac3',Language:'eng',Index:1},...tracks]}]}
 }
 if(p.startsWith('/captions/')){
  assert(u.searchParams.has('ApiKey')&&!u.searchParams.has('api_key'));
  captions.push(p);
  const body=p.endsWith('/2.vtt')?'WEBVTT\n\nNOTE bad --> data\n\n00:02.000 --> 00:01.000\nInvalid':
   '\uFEFFWEBVTT\r\n\r\nid-1\r\n00:00.000 --> 00:09.000 align:start\r\n<v First><i>One &amp; two</i></v>\r\n\r\n2\r\n00:00:09,000 --> 00:00:27,900\r\nSecond line<br>After seek';
  return route.fulfill({headers,contentType:'text/vtt',body})
 }
 if(p.endsWith('.m3u8')||p.endsWith('.ts')){
  if(p.endsWith('/master.m3u8')&&(!u.searchParams.has('ApiKey')||u.searchParams.has('api_key')))return route.fulfill({status:401,headers});
  requests.push(u);
  return route.fulfill({headers,contentType:p.endsWith('.ts')?'video/mp2t':'application/vnd.apple.mpegurl',path:'dist/test-hls/'+path.basename(p)})
 }
 return route.fulfill({headers,json})
}
async function page(b,w,h){
 const p=await b.newPage({viewport:{width:w,height:h}});
 p.setDefaultTimeout(10000);
 p.on('console',msg=>{if(msg.type()==='error')console.log(msg.text().slice(0,140))});
 p.on('pageerror',err=>{errors.push(err.message);console.error('page error',err.message)});
 await p.route(api+'/**',fixture);
 await p.route((process.env.REMUX_URL||backend(8097))+'/**',route=>route.abort());
 await p.goto(origin);
 await p.waitForSelector('.setupModes');
 await p.evaluate(()=>{
  localStorage.libraryMode='local';
  localStorage.jellySession=JSON.stringify({origin:window.JELLYBRID_SERVERS.jellyfin||undefined,name:'Test',token:'fixture',user:'one'})
 });
 await p.reload();await p.waitForSelector('#row2 .poster');
 return p
}
async function checkConnectionFocus(p){
  // Connect sits outside #app. The stationary mouse must not compete with
  // the keyboard, or let a modal's initial focus flash between buttons.
  await click(p,'header [data-action=connect]');
  const party=p.locator('#connection [data-do=view][data-mode=party]');
  const remote=p.locator('#connection [data-do=view][data-mode=remote]');
  const ring=button=>button.evaluate(el=>getComputedStyle(el).boxShadow!=='none');
  await party.hover();assert(await ring(party));
  await p.hover('#connectHeading');
  assert(await party.evaluate(el=>el.matches(':focus')));
  assert(!await ring(party));
  await remote.hover();assert(await ring(remote)&&!await ring(party));
  await p.keyboard.press('ArrowUp');
  assert(await ring(p.locator('#connection [data-do=close]'))&&!await ring(remote));
  await p.keyboard.press('Escape');
  await p.waitForSelector('#connection',{state:'detached'});
  console.log('PASS Connect pointer and keyboard handoff');
}
async function shot(p,name){
 await p.waitForTimeout(300);
 await p.screenshot({path:'dist/'+name+'.png'})
}
const click=(p,s)=>p.locator(s).first().click();
const playing=p=>p.waitForFunction(()=>document.querySelector('video')?.currentTime>.2&&document.querySelector('video').videoWidth>0);
async function run(){
 if(!fs.existsSync('dist/test-hls/master.m3u8')){
  fs.mkdirSync('dist/test-hls',{recursive:true});
  require('node:child_process').execFileSync(process.env.FFMPEG||'ffmpeg',[
   '-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=320x180:rate=24','-f','lavfi','-i','sine=frequency=440',
   '-t','28','-c:v','libx264','-preset','ultrafast','-g','48','-c:a','aac','-f','hls','-hls_list_size','0','-hls_time','2','dist/test-hls/master.m3u8'
  ])
 }
 if(!live)await new Promise(done=>relay.listen(Number(new URL(origin).port),'127.0.0.1',done));
 const browser=process.env.TEST_EDGE?await chromium.launch({channel:'msedge'}):await firefox.launch();
 try{
  const p=await page(browser,1440,900);
  await shot(p,'web-check');
  await click(p,'.fullPage');
  await p.waitForSelector('.fullPage[aria-label="Exit fullscreen"]');
  await click(p,'.fullPage');
  await p.waitForSelector('.fullPage[aria-label="Enter fullscreen"]');
  console.log('PASS browser fullscreen entry and exit');
  await checkConnectionFocus(p);
  const phone=await page(browser,390,844);
  await shot(phone,'mobile-check');await phone.waitForSelector('.fullPage');
  assert.equal(await phone.locator('#app').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  const start=await p.locator('#app').evaluate(el=>el.scrollTop);
  await p.evaluate(()=>window.addEventListener('wheel',e=>{window.wheelState=[e.target.className,e.deltaY,e.defaultPrevented,document.querySelector('#app').scrollHeight,document.querySelector('#app').clientHeight]}));
  await p.mouse.move(425,600);await p.mouse.wheel(0,55);await p.waitForTimeout(500);
  const moved=await p.locator('#app').evaluate(el=>el.scrollTop)-start;
  console.log('Browser wheel delta',moved,await p.evaluate(()=>window.wheelState));
  assert(moved>0&&moved<150);
  for(let i=0;i<10;i++)await p.mouse.wheel(0,3);
  await p.waitForTimeout(350);
  const after=await p.locator('#app').evaluate(el=>el.scrollTop);
  assert(after>moved&&after<start+150);
  console.log('PASS high frequency wheel events, total travel',after-start);
  await p.mouse.wheel(0,-120);await p.waitForTimeout(400);
  const navigation=await phone.locator('header nav').elementHandle();
  const slots=el=>Array.from(el.children,b=>[b.getBoundingClientRect().x,b.getBoundingClientRect().y]);
  const positions=await navigation.evaluate(slots);assert.equal(positions.length,6);
  await click(phone,'header [data-action=discover]');await phone.waitForSelector('#discoverGrid .poster');
  assert.equal(await phone.textContent('[data-action="filter:sort"]'),'New');
  await click(phone,'[data-action="filter:genre"]');await phone.waitForSelector('.discoverMenu [data-index="1"]');
  await phone.waitForTimeout(250);await shot(phone,'discover-genre');
  await click(phone,'.discoverMenu [data-index="1"]');await phone.waitForSelector('#tiles .poster');await phone.waitForTimeout(230);await shot(phone,'discover-mobile');
  await click(phone,'#tiles .poster');await phone.waitForSelector('#detail');await phone.goBack();await phone.waitForSelector('#tiles .poster:focus');
  assert.equal(await phone.textContent('[data-action="filter:genre"]'),'Action & Adventure');
  await click(phone,'header [data-action=account]');
  await click(phone,'header [data-action=search]');await phone.waitForSelector('#find');
  await phone.goBack();await phone.waitForSelector('#account');
  assert.equal(await phone.locator('header [aria-current=page]').getAttribute('data-action'),'account');
  await click(phone,'header [data-action=search]');await phone.fill('#find input','winter');
  await click(phone,'#find button');await phone.waitForSelector('#results .cover:not(.pending) img');
  await shot(phone,'search-phone');
  assert.equal(await phone.evaluate(()=>getComputedStyle(document.querySelector('#results')).gridTemplateColumns.split(' ').length),2);
  assert(await phone.locator('#results').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.equal(await phone.textContent('#results .resultSource'),'Local');
  await click(phone,'header [data-action=home]');await phone.waitForSelector('#row1 .poster');
  await click(phone,'#row1 .viewAll');await phone.waitForSelector('#tiles .poster');await shot(phone,'phone-grid');
  assert.equal(await phone.evaluate(()=>columns()),3);await click(phone,'header [data-action=home]');
  await click(phone,'#row0 .poster');await phone.waitForSelector('.primaryPlay');await shot(phone,'mobile-detail');
  assert(await phone.locator('.settings').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  assert(await navigation.evaluate(el=>el.isConnected));
  assert.deepEqual(await navigation.evaluate(slots),positions);
  assert.equal(await phone.locator('header [aria-current=page]').getAttribute('data-action'),'home');
  console.log('PASS persistent phone navigation and browser Back to Account');
  await click(phone,'[data-action=watched]');await phone.waitForFunction(()=>document.querySelector('[data-action=watched]')?.textContent==='Mark unwatched');
  assert.equal(played[0],'POST');await click(phone,'header [data-action=home]');
  console.log('PASS mobile, grid, title, watched, Next Up');
  await p.waitForSelector('#art .backdrop');const image=await p.locator('#art .backdrop').last().elementHandle();
  await click(p,'.heroInfo');await p.waitForSelector('.primaryPlay');
  assert(await image.evaluate(el=>el.isConnected));await shot(p,'desktop-detail');
  await click(p,'.pageBack');await p.waitForSelector('.heroAction');
  await click(p,'.heroAction');
  try{await playing(p)}catch(err){
   console.log('decode diagnostics',await p.evaluate(()=>[document.querySelector('#status').textContent,typeof Hls,typeof MediaSource,document.querySelector('video')?.error?.message,document.querySelector('video')?.readyState]),requests.length);throw err
  }
  assert(requests.some(u=>u.searchParams.get('VideoCodec')==='h264'&&u.searchParams.get('AudioCodec')==='aac'));
  await p.waitForSelector('#captions:visible');
  assert.equal(await p.textContent('#captions'),'One & two');
  assert.deepEqual(captions,['/captions/2.vtt','/captions/4.vtt']);
  await click(p,'#skipPart');await p.waitForFunction(()=>document.querySelector('video').currentTime>=9);
  await p.waitForFunction(()=>document.querySelector('#captions').textContent==='Second line\nAfter seek');
  console.log('PASS invalid subtitle recovery, forced track exclusion, formatted text and caption timing after seek');
  console.log('PASS HLS playback, seek and marker-based intro skipping');
  await click(p,'#expand');await p.waitForSelector('#expand[aria-label="Exit fullscreen"]');
  assert.equal(await p.isVisible('#captions'),true);
  assert.equal(await p.evaluate(()=>Array.from(player.video.textTracks).some(t=>t.mode==='showing')),false);
  await click(p,'#expand');await p.waitForSelector('#expand[aria-label="Enter fullscreen"]');
  await click(p,'#linkPlayer');await click(p,'[data-mode=remote]');await click(p,'[data-do=create]');try{await p.waitForSelector('#qr svg')}catch(e){console.log('pair state',await p.evaluate(()=>[typeof qrcode,document.querySelector('#connection')?.textContent?.slice(0,130),document.querySelector('#status').textContent]));throw e}
  const remote=await p.inputValue('.inviteLink');await shot(p,'pair-check');
  await phone.evaluate(()=>localStorage.clear());await phone.reload();await phone.waitForSelector('.remoteSetup');
  await phone.goto(remote);await click(phone,'[data-do=join]');await phone.waitForSelector('.controller');
  await phone.waitForFunction(()=>!document.querySelector('#remoteSeek').disabled);
  await click(phone,'[data-cmd=toggle]');await p.waitForFunction(()=>document.querySelector('video').paused);
  await shot(phone,'remote-check');
  await click(phone,'[data-cmd=rewind]');await p.waitForFunction(()=>document.querySelector('video').currentTime<7);
  await click(phone,'[data-cmd=sound]');await p.waitForSelector('#picker button');
  await click(phone,'[data-cmd=back]');await p.waitForSelector('#picker[hidden]',{state:'attached'});
  await click(phone,'[data-do=end]');
  await phone.evaluate(()=>{localStorage.libraryMode='local';localStorage.jellySession=JSON.stringify({origin:window.JELLYBRID_SERVERS.jellyfin||undefined,name:'Guest',token:'guest-fixture',user:'two'})});
  await phone.reload();await phone.waitForSelector('#row0 .poster');
  console.log('PASS unsigned phone remote, QR, pause, seek, audio, navigation');
  await p.mouse.move(100,200);await click(p,'#linkPlayer');await click(p,'[data-mode=party]');await click(p,'[data-do=create]');
  const party=await p.inputValue('.inviteLink');
  await phone.goto(party);await click(phone,'[data-do=join]');await click(phone,'[data-do=watch]');
  await phone.waitForSelector('video');await phone.waitForFunction(()=>document.querySelector('video').readyState>=2);
  await click(p,'[data-do=close]');await click(p,'#toggle');
  await playing(phone);
  await click(phone,'#next');
  await p.waitForFunction(()=>document.querySelector('video').currentTime>=9);
  await p.mouse.move(200,200);await click(p,'#toggle');
  await phone.waitForFunction(()=>document.querySelector('video').paused);
  const pos=client=>client.locator('video').evaluate(v=>v.currentTime);
  assert(Math.abs(await pos(p)-await pos(phone))<1.3);
  await click(p,'#linkPlayer');await click(p,'[data-mode=party]');await click(p,'[data-do=lock]');
  await click(p,'[data-do=react]');await phone.getByText(/Test · ❤️/).waitFor();
  await click(phone,'#toggle');await phone.getByText('The host controls playback.').waitFor();
  await click(p,'[data-do=close]');
  console.log('PASS Watch Together, join link, drift, guest seek, pause, host permissions and reactions');
  await p.evaluate(()=>{document.activeElement.blur();document.querySelector('#hud').classList.add('asleep')});
  await p.keyboard.press('Tab');await p.waitForSelector('#hud:not(.asleep) button:focus');
  await p.focus('#subs');await p.keyboard.press('Enter');await p.waitForSelector('#picker button');
  await p.locator('video').evaluate(v=>{v.currentTime=v.duration-.4;return v.play()});
  await p.waitForFunction(()=>document.querySelector('video').ended);
  await p.waitForTimeout(1100);assert.equal(await p.locator('#playNext:visible').count(),0);
  await p.keyboard.press('Escape');await p.waitForSelector('#cancelNext');
  assert.match(await p.textContent('#playNext'),/8s/);
  console.log('PASS keyboard reveals controls and autoplay waits for subtitle menu dismissal');
  await p.waitForSelector('#playNext');await p.waitForSelector('#now h2:has-text("Into the night")',{timeout:16000});
  await playing(p);await phone.waitForSelector('#now h2:has-text("Into the night")');await playing(phone);
  console.log('PASS end countdown and synchronized autoplay');
  await p.goBack();await p.waitForSelector('#detail');
  await p.click('[data-action=allEpisodes]');await p.waitForSelector('.episode:focus');
  assert.equal(await p.locator('.episode:focus').getAttribute('data-action'),'item:1');
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
}
run().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>{relay.close()});
