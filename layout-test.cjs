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
 if(path==='/Genres')json={Items:[{Name:'Action & Adventure'}]};
 if(path==='/UserViews')json={Items:views.map((Name,i)=>({Name,Id:String(i+1)}))};
 if(path.includes('Resume'))json={Items:[{...item,UserData:{PlaybackPositionTicks:32e9}}]};
 if(path==='/Shows/NextUp')json={Items:[{...item,Name:'Into the night',Type:'Episode',SeriesName:'Northern Lights',Id:'ep',ParentIndexNumber:3,IndexNumber:8}]};
 if(path==='/Items')json={Items:Array.from({length:21},(_,i)=>({...item,Name:i?'Winter tide '+i:item.Name,Id:'item'+i})),TotalRecordCount:21};
 if(path.includes('PlaybackInfo'))json={MediaSources:media};
 return r.fulfill({json,headers})
}
async function checkShelfBorder(p){
 await p.waitForTimeout(280);
 const first=p.locator('#shelves .shelf:not([hidden])').first().locator('[data-n="0"]');
 await first.waitFor();
 const rect=await first.boundingBox();
 for(const state of ['focus','pointer']){
  if(state==='pointer')await p.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
  const edge=await first.evaluate(button=>{
   const cover=button.querySelector('.cover'),shelf=button.closest('.shelf');
   return {room:cover.getBoundingClientRect().left-shelf.getBoundingClientRect().left,
    shadow:getComputedStyle(cover).boxShadow,pointed:button.classList.contains('pointed'),focused:button.matches(':focus')}
  });
  assert(edge.room>=5&&edge.shadow!=='none'&&(state==='pointer'?edge.pointed:edge.focused),JSON.stringify({state,edge}))
 }
 await p.mouse.move(1,1)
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
async function checkCollectionHeaders(p,name){
 let reference;
 for(const title of ['Discover','Library','Favorites']){
  const id=title.toLowerCase();
  await p.click('header [data-action='+id+']');
  await p.waitForSelector('#'+id+'Grid .poster');
  await check(p,id+'-header-'+name,['.pageBack','#gridTitle','#tabs','#gridCount','#tiles .poster']);
  const measure=await p.evaluate(()=>{
   const get=s=>document.querySelector(s),box=s=>get(s).getBoundingClientRect();
   const back=box('.pageBack'),title=box('#gridTitle'),tabs=box('#tabs'),count=box('#gridCount');
   const visible=Array.from(get('#tabs').children).filter(el=>el.offsetWidth);
   const content=box('#tiles .poster');
   return {
    title:get('#gridTitle').textContent,
    aligned:Math.abs(title.left-content.left)<1&&Math.abs(count.top+count.height/2-title.top-title.height/2)<1,
    separated:back.bottom<=Math.min(title.top,tabs.top)&&content.top>tabs.bottom&&title.right<count.left&&
     (tabs.right<=count.left||tabs.top>=count.bottom),
    fits:visible.every(b=>b.getBoundingClientRect().height>=43&&b.querySelector('span').scrollWidth<=b.querySelector('span').clientWidth+1),
    geometry:[back.x,back.y,back.height,title.left,title.top,title.height,count.right,tabs.top,content.top].map(Math.round)
   }
  });
  assert.equal(measure.title,title);
  assert(measure.aligned&&measure.separated&&measure.fits,name+' '+title+' '+JSON.stringify(measure));
  if(reference)assert.deepEqual(measure.geometry,reference,name+' '+title+' should match Discover');
  else reference=measure.geometry;
  await p.focus('#tabs .picked');
  await p.keyboard.press('ArrowUp');await p.waitForSelector('.pageBack:focus');
  await p.keyboard.press('ArrowDown');await p.waitForSelector('#tabs .picked:focus');
  if(id==='library'&&await p.locator('#tabs.condensed').count()){
   await p.click('#tabs .picked');
   await p.waitForSelector('.discoverMenu.shelf [aria-pressed=true]:focus');
   assert.equal(await p.locator('.discoverMenu.shelf .trackList button').count(),await p.locator('#tabs button').count());
   await p.keyboard.press('Escape');await p.waitForSelector('#tabs .picked:focus');
   await p.keyboard.press('Enter');await p.waitForSelector('.discoverMenu.shelf .trackList');
   const other=p.locator('.discoverMenu.shelf .trackList button[aria-pressed=false]').last();
   const label=await other.textContent();
   await other.click();
   await p.waitForSelector('#libraryGrid .poster:focus');
   assert.equal(await p.textContent('#tabs .picked'),label)
  }
 }
 await p.click('header [data-action=connect]');
 await check(p,'connect-header-'+name,['.connectTitle','#connection section'],['#connection section']);
 await p.click('#connection [data-mode=party]');
 assert(await p.evaluate(()=>{
  const box=s=>document.querySelector(s).getBoundingClientRect();
  const back=box('#connection [data-do=menu]'),heading=box('#connectHeading');
  return back.bottom<=heading.top&&Math.abs(heading.left-box('#connection [data-do=menu] svg').left)<1&&
   getComputedStyle(document.querySelector('#connectHeading')).textAlign==='left'
 }));
 await p.click('#connection [data-do=menu]');
 await checkCloseButton(p,'#connection [data-do=close]')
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
  await checkShelfBorder(tv);
  const rail=await tv.locator('header nav').elementHandle();
  const railBox=await rail.boundingBox();
  assert(railBox.x<1&&railBox.height>railBox.width);
  await tv.keyboard.press('g');await tv.waitForSelector('#tiles .poster');
  await check(tv,'07-grid',['#tabs','#tabs .picked','#tiles .poster']);
  assert(await rail.evaluate(el=>el===document.querySelector('header nav')&&el.children.length===6));
  assert.deepEqual(await rail.boundingBox(),railBox);
  await tv.evaluate(()=>openConnect('party'));
  await checkCloseButton(tv,'#connection [data-do=close]');
  const c1=await b.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:2,userAgent:'Mozilla/5.0 (Web0S; LG SmartTV) Chrome/79.0'});
  await c1.route('**/*',fixture);await c1.goto('http://127.0.0.1:8099/');await sign(c1);
  await checkShelfBorder(c1);
  await c1.keyboard.press('ArrowDown');await c1.keyboard.press('ArrowDown');
  await c1.waitForSelector('#row2 .poster:focus');
  for(let i=0;i<10;i++)await c1.keyboard.press('ArrowRight');
  for(let i=0;i<10;i++)await c1.keyboard.press('ArrowLeft');
  await checkShelfBorder(c1);
  await c1.click('header [data-action=library]');await c1.waitForSelector('#tiles .poster:focus');
  await c1.keyboard.press('ArrowDown');await c1.waitForSelector('#tiles [data-n="8"]:focus');
  await c1.keyboard.press('ArrowUp');await c1.waitForSelector('#tiles [data-n="0"]:focus');
  await c1.keyboard.press('Enter');await c1.waitForSelector('.primaryPlay');
  await c1.waitForTimeout(300);
  await c1.evaluate(()=>document.fonts.ready);
  const dimensions=await c1.evaluate(()=>{
   const box=s=>document.querySelector(s).getBoundingClientRect();
   const btn=document.querySelector('#favorite'),page=document.querySelector('.page');
   const layout=()=>[box('h1').width,box('h1').height,box('#favorite').x,box('#favorite').width];
   const first=layout();paintFavorite(btn,{UserData:{IsFavorite:true}});
   const second=layout(),icon=box('#favorite svg'),heart=box('#favorite');
   const gap=heart.left-box('.titleLine h1').right,back=box('.pageBack').top,brand=box('header .brand').bottom;
   const extra=document.createElement('div');extra.style.height='120vh';page.appendChild(extra);
   page.scrollTop=77;
   const scroll=page.scrollTop,clipTop=box('.page').top;
   focus(document.querySelector('.pageBack'));
   return {first,second,gap,icon:icon.width,button:heart.width,back,brand,clipTop,scroll,
    focused:box('.pageBack').top,saved:btn.getAttribute('aria-pressed'),text:btn.textContent}
  });
  assert.deepEqual(dimensions.first,dimensions.second);
  assert(dimensions.gap>=10&&dimensions.icon<=26&&dimensions.button>=44&&dimensions.saved==='true'&&!dimensions.text);
  assert(dimensions.back>dimensions.brand+12&&dimensions.clipTop>dimensions.brand&&dimensions.scroll===77&&dimensions.back===dimensions.focused);
  console.log('PASS C1 grid, fixed title geometry, saved heart and logo clearance after scrolling');
  await p.reload();await p.waitForSelector('#row1 .poster');
  for(const [name,page] of [['tv',tv],['c1',c1],['phone',p]]){
   if(name==='phone')await page.setViewportSize({width:320,height:680});
   await page.click('header [data-action=discover]');
   await page.waitForSelector('#discoverGrid .poster');
   await page.click('[data-action="filter:genre"]');
   await page.locator('.discoverMenu [data-index="1"]').click();
   await page.waitForSelector('#discoverGrid .poster');
   await check(page,'discover-'+name,['#tabs','#tabs button:nth-child(2)','#gridCount','header nav','#tiles .poster']);
   assert(await page.evaluate(()=>Array.from(document.querySelectorAll('header nav button,#tabs button')).every(b=>{
    const rect=b.getBoundingClientRect(),next=b.nextElementSibling;
    if(rect.width<43||rect.height<43)return false;
    if(!next)return true;
    const other=next.getBoundingClientRect();
    return rect.bottom<=other.top+1||rect.right<=other.left+1
   })),name+' Discover controls should be separate touch targets')
   await checkCollectionHeaders(page,name)
  }
  for(const [name,width,height] of [['tablet',844,700],['desktop',1620,1180]]){
   await p.setViewportSize({width,height});await checkCollectionHeaders(p,name)
  }
  console.log('PASS shared grid headers, collection picker and Connect on TV, C1, phone, tablet and desktop');
  console.log(JSON.stringify(issues));if(!process.env.BASELINE)assert.deepEqual(issues,[])
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
