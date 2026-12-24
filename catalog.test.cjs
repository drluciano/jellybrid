'use strict';

const test=require('node:test'),assert=require('node:assert/strict');
const {createCatalog,query,readToken,allowed}=require('./catalog.cjs');
const {describe}=require('./homepage/activity.cjs');

const base={kind:'Movie',genre:'War',page:1,sort:'CommunityRating'};
test('TMDB genre and ranking depend on type, sort and page',()=>{
 function filters(change){
  return new URL(query({...base,...change},'2026-01-01'),'https://example.test/').searchParams
 }
 assert.equal(filters({}).get('with_genres'),'10752');
 assert.equal(filters({}).get('vote_count.gte'),'300');
 assert.equal(filters({}).get('sort_by'),'vote_average.desc');
 for(const [genre,movie,series] of [['Sci-Fi & Fantasy','878|14','10765'],['Action & Adventure','28|12','10759']]){
  assert.equal(filters({genre}).get('with_genres'),movie);
  assert.equal(filters({kind:'Series',genre}).get('with_genres'),series)
 }
 const sorted=filters({kind:'Series',genre:'War & Politics',sort:'SortName',page:23});
 assert.equal(sorted.get('with_genres'),'10768');assert.equal(sorted.get('page'),'23');
 assert.equal(sorted.get('sort_by'),'name.asc');assert(!sorted.has('vote_count.gte'));
 for(const value of [{page:501},{page:0},{genre:'../'}, {kind:'Series'},{kind:'toString'},{sort:'New'}]){
  assert.throws(()=>query({...base,...value},'2026-01-01'))
 }
 assert.equal(readToken({TMDB_READ_TOKEN:'  shared '}),'shared');
 for(const policy of [{IsDisabled:true},{EnableRemoteSearch:false},{EnableAllFolders:false},{BlockedTags:['x']},{MaxParentalRating:1}]){
  assert.equal(allowed({Id:'viewer',Policy:policy}),false)
 }
});
test('only metadata is shared and filters are checked before contacting TMDB',async t=>{
 let authCount=0,apiCount=0,policy={},rateLimited=false;
 const env={JELLYBRID_ORIGIN:'http://home.test,https://home.test',REMUX_URL:'http://remux:3000',TMDB_READ_TOKEN:'shared-secret'};
 const app=createCatalog(env,async(url,opts)=>{
  assert.equal(opts.redirect,'error');
  if(url==='http://remux:3000/Users/Me'){
   authCount++;assert.match(opts.headers.Authorization,/Token="viewer-[ab]"/);
   return Response.json({Id:'test',Policy:policy})
  }
  apiCount++;assert.equal(opts.headers.Authorization,'Bearer shared-secret');
  assert(url.startsWith('https://api.themoviedb.org/3/'));
  assert(!url.includes('viewer-'));
  if(rateLimited)return new Response('shared-secret',{status:429});
  return Response.json({total_pages:1000,total_results:19000,results:[
   {id:2,title:'First',genre_ids:[10752],poster_path:'/valid.jpg',private:'shared-secret'},
   {id:3,title:'Another',genre_ids:[12],poster_path:'//bad.test'},
   {id:4,title:'Adult',adult:true}]})
 });
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
 t.after(()=>app.close());
 const post=(data,viewer='viewer-a',origin='https://home.test')=>fetch('http://127.0.0.1:'+app.address().port+'/discover',{
  method:'POST',headers:{origin,'Content-Type':'application/json','X-Remux-Token':viewer},body:JSON.stringify(data)
 });
 assert.equal((await post(base,'viewer-a','https://bad.test')).status,403);
 assert.equal((await post(base,'')).status,401);
 assert.equal((await post({...base,page:700})).status,400);
 assert.equal(authCount,0);
 const result=await (await post(base)).json();
 assert.equal(result.total,10000);assert.equal(result.capped,true);
 assert.equal(result.items.length,2);assert.equal(result.items[1].poster,null);
 assert(!JSON.stringify(result).includes('shared-secret'));
 assert.deepEqual(await (await post(base,'viewer-b')).json(),result);
 assert.equal(apiCount,1);assert.equal(authCount,2);
 policy={EnableRemoteSearch:false};assert.deepEqual(await (await post(base)).json(),{indexed:true});
 policy={};assert.equal((await (await post({...base,sort:'TrendingWeek'})).json()).items.length,1);
 rateLimited=true;
 const busy=await post({...base,page:2});assert.equal(busy.status,429);assert(!(await busy.text()).includes('shared-secret'));
 env.TMDB_READ_TOKEN='';assert.deepEqual(await (await post(base)).json(),{indexed:true})
});
test('Homepage lists only active media with a labeled bitrate and no session secrets',()=>{
 const session={UserName:'sample',DeviceName:'TV',PlayState:{IsPaused:true,PositionTicks:50,PlayMethod:'DirectPlay'},RemoteEndPoint:'private',
  NowPlayingItem:{Name:'First',SeriesName:'Show',RunTimeTicks:100,MediaStreams:[{Type:'Video',BitRate:15000000}],Path:'private'}};
 const view=describe('Jellyfin',session);
 assert.equal(view.mbps,15);assert.equal(view.progress,50);assert(view.paused);
 assert(!JSON.stringify(view).includes('private'));
 assert.equal(describe('Remux',{...session,TranscodingInfo:{Bitrate:11800000}}).mbps,11.8);
 assert.equal(describe('Remux',{...session,PlayState:{PlayMethod:'Transcode'}}).mbps,null);
 assert.equal(describe('Remux',{}),null)
});
