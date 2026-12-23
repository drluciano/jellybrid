'use strict';
const http=require('node:http');
const {randomInt}=require('node:crypto');
const {WebSocketServer,WebSocket}=require('ws');

function createRelay(origin){
 const rooms=new Map(),limits=new Map();
 const server=http.createServer((req,res)=>{
  res.writeHead(req.url==='/health'?200:404);res.end()
 });
 const sockets=new WebSocketServer({noServer:true,maxPayload:4096,perMessageDeflate:false});
 server.on('upgrade',(req,socket,head)=>{
  const ip=req.headers['x-real-ip']||req.socket.remoteAddress;
  let budget=limits.get(ip)||0;
  if(req.url!=='/connect'||req.headers.origin!==origin||sockets.clients.size>=100||budget>=50){
   socket.destroy();return
  }
  limits.set(ip,budget+1);
  sockets.handleUpgrade(req,socket,head,ws=>sockets.emit('connection',ws))
 });
 function send(ws,m){if(ws.readyState===WebSocket.OPEN&&ws.bufferedAmount<65536)ws.send(JSON.stringify(m))}
 function broadcast(room,m,except){for(const member of room.members)if(member!==except)send(member,m)}
 function roster(room){
  broadcast(room,{type:'roster',people:[...room.members].map(ws=>({name:ws.name,waiting:!!ws.waiting})),locked:room.locked})
 }
 const str=(x,len=60)=>typeof x==='string'?x.slice(0,len):'';
 const validId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(x);
 const validTime=t=>Number.isFinite(t)&&t>=0&&t<1e7;
 const commands=new Set(['left','right','up','down','ok','back','toggle','rewind','forward','sound','subs','next','skip','play','pause','seek']);
 sockets.on('connection',ws=>{
  ws.alive=true;ws.on('pong',()=>ws.alive=true);ws.on('error',()=>ws.terminate());
  let rate=0,clock=Date.now();
  function reject(){ws.close(4001,'Invite unavailable')}
  ws.on('message',raw=>{
   if(Date.now()-clock>1000){rate=0;clock=Date.now()}
   if(++rate>32)return ws.terminate();
   let m;
   try{m=JSON.parse(raw.toString())}catch(_){return reject()}
   if(!m||typeof m!=='object')return reject();
   if(!ws.room){
    if(!['remote','party'].includes(m.mode))return reject();
    ws.name=str(m.name,30).trim()||'Guest';
    let room;
    if(m.type==='create'){
     let code;
     do{code=String(randomInt(10000000,100000000))}while(rooms.has(code));
     room={host:ws,code,mode:m.mode,members:new Set(),created:Date.now(),locked:false};
     rooms.set(code,room)
    }else if(m.type==='join'){
     room=rooms.get(m.code);
     if(!room||room.mode!==m.mode||room.members.size>=10||
      (room.mode==='remote'&&(room.members.size!==1||Date.now()-room.created>300000)))return reject()
    }else return reject();
    ws.room=room;room.members.add(ws);
    send(ws,{type:'welcome',code:room.code,owner:ws===room.host});
    if(room.last)send(ws,room.last);
    roster(room);return
   }
   const r=ws.room,owner=r.host===ws,party=r.mode==='party';
   if(m.type==='state'&&owner){
    if(!validTime(m.time)||!validTime(m.duration))return;
    const state={type:'state',time:m.time,duration:m.duration,paused:!!m.paused,waiting:!!m.waiting,title:str(m.title,160)};
    if(party){
     if(!validId(m.id)||typeof m.disk!=='boolean')return;
     Object.assign(state,{id:m.id,disk:m.disk,source:validId(m.source)?m.source:''})
    }
    r.last=state;broadcast(r,state,ws)
   }else if(m.type==='control'&&!owner&&commands.has(m.action)){
    if(party&&(r.locked||!['play','pause','seek'].includes(m.action)||!r.last||m.id!==r.last.id))return;
    if(m.action==='seek'&&!validTime(m.time))return;
    send(r.host,{type:'control',action:m.action,time:m.action==='seek'?m.time:0})
   }else if(party&&m.type==='lock'&&owner){r.locked=!!m.locked;roster(r)}
   else if(party&&m.type==='buffer'&&!owner&&!!m.waiting!==ws.waiting){
    ws.waiting=!!m.waiting;roster(r)
   }else if(party&&m.type==='chat'&&str(m.text).trim()){
    broadcast(r,{type:'chat',name:ws.name,text:str(m.text,220).trim()})
   }
  });
  ws.on('close',()=>{
   const r=ws.room;if(!r)return;
   r.members.delete(ws);
   if(r.host===ws){
    rooms.delete(r.code);
    for(const peer of r.members)peer.close(4002,'Host left')
   }else roster(r)
  })
 });
 const sweep=setInterval(()=>{
  limits.clear();
  for(const ws of sockets.clients){
   const r=ws.room;
   if(!r||!ws.alive){ws.terminate();continue}
   if(r.host===ws&&Date.now()-r.created>(r.mode==='remote'&&r.members.size===1?300000:43200000)){
    ws.close(4003,'Invite expired');continue
   }
   ws.alive=false;ws.ping()
  }
 },25000);
 sweep.unref();
 server.on('close',()=>clearInterval(sweep));
 return server
}
module.exports={createRelay};
if(require.main===module)createRelay(process.env.JELLYBRID_ORIGIN||'http://localhost:8099').listen(8080);
