'use strict';

const http=require('node:http');
const fs=require('node:fs');
const common={Animation:16,Comedy:35,Crime:80,Documentary:99,Drama:18,Family:10751,Mystery:9648,Western:37};
// TMDB uses separate taxonomies. A pipe means either genre for movie searches.
const genres={
 Movie:{...common,Action:28,Adventure:12,Fantasy:14,History:36,Horror:27,Music:10402,Romance:10749,
  'Science Fiction':878,'TV Movie':10770,Thriller:53,War:10752,'Action & Adventure':'28|12','Sci-Fi & Fantasy':'878|14'},
 Series:{...common,'Action & Adventure':10759,Kids:10762,News:10763,Reality:10764,'Sci-Fi & Fantasy':10765,Soap:10766,Talk:10767,'War & Politics':10768}
};
class Problem extends Error {
 constructor(status,message){super(message);this.status=status}
}
function check(value,status,message){if(!value)throw new Problem(status,message)}
function origin(value){
 const url=new URL(value);
 check(['http:','https:'].includes(url.protocol)&&url.origin+'/'===url.href,400,'Expected an HTTP origin');
 return url.origin
}
function allowed(user){
 const p=user?.Policy;
 return !!user?.Id&&!!p&&!p.IsDisabled&&p.EnableRemoteSearch!==false&&p.EnableAllFolders!==false&&
  p.EnableMediaPlayback!==false&&p.MaxParentalRating==null&&
  ['BlockedTags','AllowedTags','BlockedMediaFolders','BlockUnratedItems','AccessSchedules'].every(k=>!p[k]?.length)
}
function readToken(env){
 return (env.TMDB_READ_TOKEN_FILE?fs.readFileSync(env.TMDB_READ_TOKEN_FILE,'utf8'):env.TMDB_READ_TOKEN||'').trim()
}
async function body(req){
 let data='';
 req.setEncoding('utf8');
 for await(const chunk of req){data+=chunk;check(data.length<=2048,413,'Request too large')}
 try{return JSON.parse(data)}catch{throw new Problem(400,'Invalid JSON')}
}
function query(input,today){
 const {kind,genre,sort,page}=input||{};
 check(Object.hasOwn(genres,kind)&&typeof kind==='string'&&typeof genre==='string'&&
  (!genre||Object.hasOwn(genres[kind],genre))&&Number.isInteger(page)&&page>=1&&page<=500,400,'Invalid filter');
 const movie=kind==='Movie',type=movie?'movie':'tv';
 const params=new URLSearchParams({language:'en-US',include_adult:'false',page:String(page)});
 if(sort==='TrendingWeek')return 'trending/'+type+'/week?'+params;
 const sorts={PopularityDay:'popularity.desc',CommunityRating:'vote_average.desc',SortName:movie?'title.asc':'name.asc'};
 check(typeof sort==='string'&&Object.hasOwn(sorts,sort),400,'Invalid sort');
 params.set('sort_by',sorts[sort]);
 params.set(movie?'primary_release_date.lte':'first_air_date.lte',today);
 if(movie)params.set('include_video','false');
 if(genre)params.set('with_genres',genres[kind][genre]);
 if(sort==='CommunityRating')params.set('vote_count.gte','300');
 return 'discover/'+type+'?'+params
}
function createCatalog(env,request=fetch){
 const remux=origin(env.REMUX_URL);
 const origins=new Set(env.JELLYBRID_ORIGIN.split(',').map(s=>origin(s.trim())));
 const cache=new Map(),pending=new Map();
 async function read(url,authorization){
  const res=await request(url,{redirect:'error',signal:AbortSignal.timeout(9000),headers:{Authorization:authorization}});
  if(!res.ok)throw new Problem(res.status===429?429:502,'Catalog unavailable');
  return res.json()
 }
 async function upstream(path,token){
  const cached=cache.get(path);
  if(cached&&cached.until>Date.now())return cached.value;
  if(pending.has(path))return pending.get(path);
  check(pending.size<12,429,'Busy');
  const task=read('https://api.themoviedb.org/3/'+path,'Bearer '+token).then(data=>{
   check(Array.isArray(data.results)&&Number.isInteger(data.total_pages)&&Number.isInteger(data.total_results),502,'Invalid page');
   if(cache.size>=192)cache.delete(cache.keys().next().value);
   cache.set(path,{value:data,until:Date.now()+180000});
   return data
  }).finally(()=>pending.delete(path));
  pending.set(path,task);
  return task
 }
 async function handle(req){
  check(req.url==='/discover'&&req.method==='POST',404,'Not found');
  check(origins.has(req.headers.origin)&&req.headers['content-type']?.split(';')[0]==='application/json',403,'Invalid origin');
  const session=req.headers['x-remux-token'];
  check(typeof session==='string'&&/^[A-Za-z0-9._~+=/-]{8,1024}$/.test(session),401,'Sign in to Remux');
  const input=await body(req),path=query(input,new Date().toISOString().slice(0,10));
  const {kind,genre,page,sort}=input;
  const token=readToken(env);
  if(!token)return {indexed:true};
  // Never cache permissions. Only TMDB's public metadata is shared across viewers.
  const user=await read(remux+'/Users/Me','MediaBrowser Client="Jellybrid Discover", Device="Jellybrid", DeviceId="jellybrid-discover", Version="1.0", Token="'+session+'"');
  if(!allowed(user))return {indexed:true};
  const data=await upstream(path,token);
  const weekly=sort==='TrendingWeek'&&!!genre;
  const match=weekly?String(genres[kind][genre]).split('|').map(Number):[];
  const items=[];
  for(const v of data.results){
   if(v.adult||!Number.isSafeInteger(v.id)||v.id<1||weekly&&!v.genre_ids?.some(n=>match.includes(n)))continue;
   const name=kind==='Movie'?v.title:v.name;
   if(!name)continue;
   items.push({Id:'tmdb-'+kind+'-'+v.id,Type:kind,Name:name,ProviderIds:{Tmdb:String(v.id)},
    ProductionYear:parseInt(v.release_date||v.first_air_date,10)||null,CommunityRating:v.vote_average,
    poster:/^\/[a-zA-Z0-9_-]+\.(jpg|png)$/.test(v.poster_path)?v.poster_path:null,discovery:true})
  }
  return {items,genres:{Movie:Object.keys(genres.Movie),Series:Object.keys(genres.Series)},total:weekly?null:Math.min(10000,data.total_results),
   capped:!weekly&&data.total_results>10000,more:page<Math.min(500,data.total_pages)&&data.results.length>0}
 }
 return http.createServer(async(req,res)=>{
  if(req.method==='GET'&&req.url==='/health'){res.end('ok');return}
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Type','application/json');
  try{res.end(JSON.stringify(await handle(req)))}
  catch(e){
   res.statusCode=e instanceof Problem?e.status:502;
   res.end(JSON.stringify({error:e instanceof Problem?e.message:'Catalog unavailable'}))
  }
 })
}
module.exports={createCatalog,query,readToken,allowed};
if(require.main===module)createCatalog(process.env).listen(8082);
