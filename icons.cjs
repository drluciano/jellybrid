'use strict';
const fs=require('node:fs');
const {icon,largeIcon,iconColor}=require('./launcher/appinfo.json');

async function renderIcons(page){
 const svg=fs.readFileSync('web/jellybrid.svg','base64');
 for(const [file,size] of [[icon,80],[largeIcon,130]]){
  await page.setContent('<body style="margin:0;background:'+iconColor+'"><img width="'+size+'" height="'+size+'" src="data:image/svg+xml;base64,'+svg+'">');
  const image=page.locator('img');
  await image.evaluate(el=>el.decode());
  const png=await image.screenshot({path:'launcher/'+file});
  if(png.readUInt32BE(16)!==size||png.readUInt32BE(20)!==size)throw Error('Wrong dimensions for '+file)
 }
}

module.exports=renderIcons;
if(require.main===module){
 (async()=>{
  const browser=await require('playwright-core').chromium.launch({channel:process.env.BROWSER||'msedge'});
  try{await renderIcons(await browser.newPage())}finally{await browser.close()}
 })().catch(error=>{console.error(error);process.exitCode=1})
}
