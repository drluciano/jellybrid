'use strict';

// Keep credentials and playback requests tied to the server that owns the item.
const jellyHost=mediaOrigin('jellyfin',8096);
function storedSession(key,origin){
 const data=JSON.parse(localStorage.getItem(key)||'null');
 if(!data)return null;
 if(!data.origin){
  const conventional=new URL(location.origin);conventional.port=key==='session'?8097:8096;
  if(origin!==conventional.origin)return null;
  data.origin=origin;localStorage.setItem(key,JSON.stringify(data))
 }
 return data.origin===origin?data:null
}
let jelly=storedSession('jellySession',jellyHost);
let mode=localStorage.libraryMode||'',draft='',linkingLocal=false,changingSetup=false,hadRemux=false;
const modes=[
 ['both','Both','Play your files first. Stream missing episodes and discover more.'],
 ['local','Local files','Watch your own movies, shows and custom cuts from Jellyfin.'],
 ['stream','Streaming','Browse and stream movies and shows through Remux.']
];
function useDisk(){return !!jelly&&(mode==='both'||mode==='local')}
function useStream(){return !!auth&&(mode==='both'||mode==='stream')}
function serverSession(disk){return disk?jelly:auth}
function primarySession(){return useStream()?auth:jelly}
function profileKey(){return (useStream()?'':'jf-')+primarySession().user}
function connected(){return mode==='both'?useStream()&&useDisk():useDisk()||useStream()}
function forget(disk){
 if(disk){jelly=null;delete localStorage.jellySession}
 else{auth=null;delete localStorage.session}
}
function signout(){
 disconnectAll();
 if(jelly)api('/Sessions/Logout',{},true).catch(()=>{});
 if(auth)api('/Sessions/Logout',{}).catch(()=>{});
 forget(true);forget(false);mode='';delete localStorage.libraryMode;
 rows=[];stack=[];favoriteRow=null;current=null;info=null;choices=[];previousPlays.clear();setup(false)
}
function setup(changing=false){
 changingSetup=changing&&connected();
 hadRemux=!!auth;
 draft=mode||'both';
 const buttons=modes.map(([key,title,description])=>
  '<button data-action="mode:'+key+'"'+(changingSetup&&key===mode?' aria-current="true"':'')+'><span><strong>'+title+(changingSetup&&key===mode?' · Current':'')+'</strong><small>'+description+'</small></span><b>›</b></button>'
 ).join('');
 reset('setup','<section class="auth">'+(changingSetup?'':brand)+'<div class="setupBody"><div class="setupIntro"><div class="eyebrow">Step 1 &nbsp; / &nbsp; Library</div>'+
  '<h1>How do you<br>want to watch?</h1><p>You can change this anytime in Account.</p>'+
  (auth||jelly?'<div class="connected">'+[auth&&'Remux',jelly&&'Jellyfin'].filter(Boolean).map(name=>'<span>✓ &nbsp;'+name+' connected</span>').join('')+'</div>':'')+
  '</div><div class="setupModes">'+buttons+(changingSetup?btn('Cancel','cancelSetup'):!onTV?btn('Use this device as a remote','pairRemote','remoteSetup'):'')+'</div></div></section>');
 focus($('[data-action="mode:'+draft+'"]')||$('.setupModes button'))
}
function advanceSetup(){
 if(draft!=='local'&&!auth){linkingLocal=false;login();return}
 if(draft!=='stream'&&!jelly){linkingLocal=true;login();return}
 mode=draft;localStorage.libraryMode=mode;changingSetup=false;
 rows=[];stack=[];favoriteRow=null;choices=[];current=null;info=null;home(true)
}
function signed(v){
 if(!v.AccessToken||!v.User||!v.User.Id)throw Error('Sign-in did not complete.');
 const account={origin:linkingLocal?jellyHost:host,token:v.AccessToken,user:v.User.Id,name:v.User.Name,avatar:v.User.PrimaryImageTag};
 if(linkingLocal){jelly=account;localStorage.jellySession=JSON.stringify(account)}
 else{auth=account;localStorage.session=JSON.stringify(account)}
 advanceSetup()
}
async function login(manual=false){
 const disk=linkingLocal,name=disk?'Jellyfin':'Remux',step=disk&&draft==='both'&&!hadRemux?3:2;
 const hint=manual?'Use your '+name+' username and password on this device.':
  'On your phone or computer, open '+name+'. Select your profile, choose Quick Connect and enter this code.';
 const other=draft==='both'?(disk?'Remux is connected. This adds the files on your server.':jelly?'Jellyfin is connected. This adds streaming.':'Next, connect Jellyfin for your local files.'):
  disk?'This connects to the files on your server.':'This connects to your streaming library.';
 const form='<form id="login"><h2>Sign in to '+name+'</h2><label for="signinUser">Username</label><input id="signinUser" name="user" aria-label="Username" autocomplete="username" placeholder="Username" required><label for="signinPassword">Password</label><input id="signinPassword" name="pw" aria-label="Password" type="password" autocomplete="current-password" placeholder="Password" required><div role="alert" id="loginError"></div><button type="submit">Connect</button></form>';
 const code='<div class="eyebrow">Quick Connect</div><div class="code">··· ···</div><p id="waiting" role="status">Contacting '+name+'…</p>';
 const e=reset('login','<section class="auth">'+(changingSetup?'':brand)+'<div class="login"><div><div class="eyebrow">Step '+step+' &nbsp; / &nbsp; '+(disk?'Local files':'Streaming')+'</div><h1>Connect '+name+'</h1><p>'+hint+'</p><p>'+other+'</p>'+
  btn(manual?'Use Quick Connect':'Use a password',manual?'quick':'manual')+btn('Back','setupBack','setupBack')+'</div><div class="panel">'+(manual?form:code)+'</div></div></section>');
 if(manual){
  focus($('input'));
  $('#login').onsubmit=async ev=>{
   ev.preventDefault();const f=ev.target;
   try{const v=await api('/Users/AuthenticateByName',{Username:f.user.value.trim(),Pw:f.pw.value},disk);if(e===epoch)signed(v)}
   catch(err){if(e===epoch)$('#loginError').textContent=err.message}
  };return
 }
 focus($('.login [data-action]'));
 try{
  const q=await api('/QuickConnect/Initiate',{},disk);if(e!==epoch)return;
  if(!q.Code||!q.Secret)throw Error();
  $('.code').textContent=String(q.Code).replace(/^(.{3})/,'$1 ');$('#waiting').textContent='Waiting for approval…';
  for(let i=0;i<90;i++){
   await new Promise(r=>setTimeout(r,3000));if(e!==epoch)return;
   const result=await api('/QuickConnect/Connect?secret='+enc(q.Secret),undefined,disk);if(e!==epoch)return;
   if(result.Authenticated){
    $('#waiting').textContent='Approved. Connecting to '+name+'…';
    const v=await api('/Users/AuthenticateWithQuickConnect',{Secret:q.Secret},disk);if(e===epoch)signed(v);return
   }
  }
  if(e!==epoch)return;
  $('#waiting').textContent='This code expired.';$('.code').textContent='';
  $('.panel').insertAdjacentHTML('beforeend',btn('Get another code','quick'));focus($('.panel button'));return
 }catch(_){if(e!==epoch)return}
 if(e===epoch){$('.panel').innerHTML='<h2 role="alert">Could not connect to '+name+'</h2>'+btn('Try again','quick');focus($('.panel button'))}
}
