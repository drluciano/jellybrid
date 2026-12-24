'use strict';
const {chromium}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict');
const dir='dist/design',suffix=process.env.BASELINE?'before':'after';
fs.mkdirSync(dir,{recursive:true});
const issues=[];
const item={Name:'The lighthouse at the edge of the sea and the last voyage home',Id:'winter',Type:'Movie',ProductionYear:2026,CommunityRating:8.7,Genres:['Adventure','Mystery'],Overview:'A lighthouse keeper traces a message across the sea. The signal leads to an island that disappeared from every map a century ago.',RunTimeTicks:78e9};
const media=Array.from({length:10},(_,n)=>({Id:'src'+n,Name:(n%2?'4K UHD':'1080p')+' BluRay REMUX Dolby Vision 10bit HEVC Atmos 51 GB',MediaStreams:[{Type:'Audio',Index:1,Language:'eng',Codec:'aac',DisplayTitle:'English surround sound, original studio mix'},{Type:'Subtitle',Index:2,Language:'eng',Codec:'srt',DisplayTitle:'English SDH'}]}));
async function fixture(r){
 const req=r.request(),url=new URL(req.url()),path=url.pathname;
 if(url.port==='8099')return r.fulfill({path:'web/'+(path==='/'?'index.html':path.slice(1))});
 const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'*','Access-Control-Allow-Headers':'*'};
 if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
 if(path.includes('Images/'))return r.fulfill({headers,path:'web/jellybrid.svg'});
 const views=['Trending Movies','Trending Shows','New Movies','New Shows'];
 let json={};
 if(path==='/UserViews')json={Items:views.map((Name,i)=>({Name,Id:String(i+1)}))};
 if(path.includes('Resume'))json={Items:[{...item,UserData:{PlaybackPositionTicks:32e9}}]};
 if(path==='/Shows/NextUp')json={Items:[{...item,Name:'Into the night',Type:'Episode',SeriesName:'Northern Lights',Id:'ep',ParentIndexNumber:3,IndexNumber:8}]};
 if(path==='/Items')json={Items:Array.from({length:21},(_,i)=>({...item,Name:i?'Winter tide '+i:item.Name,Id:'item'+i})),TotalRecordCount:21};
 if(path.includes('PlaybackInfo'))json={MediaSources:media};
 return r.fulfill({json,headers})
}
async function checkCloseButton(p,selector){
 const button=p.locator(selector);
 await button.waitFor();
 for(const state of ['idle','hover','focus']){
  if(state==='hover')await button.hover();
  if(state==='focus')await button.focus();
  const result=await button.evaluate(el=>{
   const path=el.querySelector('svg path');
   if(!path)return {missing:true};
   const b=el.getBoundingClientRect(),ink=path.getBoundingClientRect();
   return {dx:ink.x+ink.width/2-b.x-b.width/2,dy:ink.y+ink.height/2-b.y-b.height/2,
    square:Math.abs(b.width-b.height),width:ink.width,height:ink.height,label:el.getAttribute('aria-label')}
  });
  assert(result.label==='Close'&&result.square<1&&result.width>=10&&result.height>=10&&
   Math.abs(result.dx)<0.6&&Math.abs(result.dy)<0.6,
   JSON.stringify({selector,state,viewport:p.viewportSize(),result}))
 }
 await button.click();
 await button.waitFor({state:'hidden'})
}
async function check(p,name,selectors,center=[]){
 await p.waitForTimeout(360);
 const errors=await p.evaluate(({selectors,center})=>{
  const box=s=>document.querySelector(s).getBoundingClientRect(),issues=[];
  for(const s of selectors){
   const el=document.querySelector(s),b=box(s);
   if(b.left<-.8||b.right>innerWidth+1||b.top<-.8||b.bottom>innerHeight+1)issues.push(s+' outside viewport');
   if(el.scrollWidth>el.clientWidth+2)issues.push(s+' wider by '+(el.scrollWidth-el.clientWidth));
  }
  for(const s of center){
   const b=box(s);
   if(Math.abs((b.right+b.left-innerWidth)/2)>2)issues.push(s+' off center')
  }
  if(nameOf('home')&&box('#hero .desc').bottom>box('.shelf h2').top)issues.push('synopsis overlaps shelf');
  if(nameOf('home')&&box('header nav').left<box('header .brand').right&&box('header nav').top<box('header .brand').bottom)issues.push('navigation overlaps brand');
  if(nameOf('controls')&&box('#transport').bottom>box('#timeline').top)issues.push('overlapping player actions');
  function nameOf(x){return !!document.querySelector(x==='home'?'#hero':'#transport')}
  return issues
 },{selectors,center});
 if(errors.length)issues.push([name,...errors]);
 await p.screenshot({path:dir+'/'+name+'-'+suffix+'.jpg',type:'jpeg',quality:90})
}
(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER||'msedge'});
 try{
  const p=await b.newPage({viewport:{width:844,height:390}});
  p.setDefaultTimeout(4500);await p.route('**/*',fixture);
  await p.goto('http://127.0.0.1:8099/');
  await check(p,'01-setup',['.setupIntro h1','.setupModes button:last-child']);
  const sign=async p=>{
   await p.evaluate(()=>{
    localStorage.libraryMode='both';
    localStorage.session=JSON.stringify({name:'Alexandra',user:'one',token:'fixture'});
    localStorage.jellySession=JSON.stringify({name:'Alexandra',user:'two',token:'fixture'})
   });await p.reload();await p.waitForSelector('#row1 .poster')
  };
  await sign(p);
  for(const width of [320,390,701,960,1101,1440]){
   await p.setViewportSize({width,height:width<700?740:820});
   const ready=await p.evaluate(async()=>{
    await document.fonts.ready;
    const box=s=>document.querySelector(s).getBoundingClientRect();
    const play=box('.heroAction'),info=box('.heroInfo'),full=box('.fullPage'),account=box('header [data-action=account]');
    const nav=box('header nav'),brand=box('header .brand');
    return info.right<innerWidth&&play.width>=44&&play.height>=44&&
     info.bottom<box('.shelf h2').top&&full.width>=44&&full.height>=44&&
     (full.bottom<=account.top||full.right<=account.left)&&
     (nav.top>=brand.bottom||nav.left>=brand.right)&&
     (nav.bottom<=full.top||nav.right<=full.left||nav.top>=full.bottom)&&
     document.fonts.check('300 22px Inter')&&
     getComputedStyle(document.documentElement).backgroundColor==='rgb(0, 0, 0)'
   });
   assert(ready,'Home control spacing at '+width)
  }
  await p.setViewportSize({width:874,height:650});
  await check(p,'02-home',['header nav','#hero','.heroAction'],['header nav']);
  await p.setViewportSize({width:320,height:640});
  await p.click('#row0 .poster');await p.waitForSelector('.primaryPlay');
  await check(p,'03-details',['header nav','.page h1','.playProgress','.primaryPlay']);
  await p.locator('#source').scrollIntoViewIfNeeded();
  assert(await p.locator('#source').evaluate(el=>el.getBoundingClientRect().width<=innerWidth));
  await p.click('#source');await p.waitForSelector('#streamChecks h2');
  await check(p,'04-streams',['#streamChecks','#qualities','#streamList button','#streams section']);
  await checkCloseButton(p,'#streams [data-close]');
  await p.setViewportSize({width:740,height:360});
  await p.evaluate(()=>{
   reset('player',playerView(current));document.body.classList.add('playing');
   document.querySelector('#duration').textContent='02:10:00';
   document.querySelector('#elapsed').textContent='01:13:22';
   document.querySelector('#format').textContent='1080p · Local file · Direct Play';
   document.querySelector('#advance').hidden=false
  });
  await check(p,'05-player',['#topline','#transport','#soundbuttons','#lower'],['#toggle']);
  await p.setViewportSize({width:320,height:568});
  await p.evaluate(()=>openConnect('party'));
  await check(p,'06-party',['.connectTitle','.joinRow','#connection section'],['#connection section']);
  await checkCloseButton(p,'#connection [data-do=close]');
  for(const viewport of [{width:740,height:360},{width:1440,height:900}]){
   await p.setViewportSize(viewport);
   await p.evaluate(()=>openConnect('party'));
   await checkCloseButton(p,'#connection [data-do=close]')
  }
  const tv=await b.newPage({viewport:{width:1280,height:720},userAgent:'Mozilla/5.0 (Web0S; LG SmartTV)'});
  await tv.route('**/*',fixture);await tv.goto('http://127.0.0.1:8099/');await sign(tv);
  const rail=await tv.locator('header nav').elementHandle();
  const railBox=await rail.boundingBox();
  assert(railBox.x<1&&railBox.height>railBox.width);
  await tv.keyboard.press('g');await tv.waitForSelector('#tiles .poster');
  await check(tv,'07-grid',['#tabs','#tabs button:last-child','#tiles .poster']);
  assert(await rail.evaluate(el=>el===document.querySelector('header nav')&&el.children.length===5));
  assert.deepEqual(await rail.boundingBox(),railBox);
  await tv.evaluate(()=>openConnect('party'));
  await checkCloseButton(tv,'#connection [data-do=close]');
  console.log(JSON.stringify(issues));if(!process.env.BASELINE)assert.deepEqual(issues,[])
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
