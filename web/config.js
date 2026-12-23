'use strict';
// Empty values use the address the viewer opened, with each backend's usual port.
function mediaOrigin(server,port){
 const configured=window.JELLYBRID_SERVERS&&window.JELLYBRID_SERVERS[server];
 const url=new URL(configured||location.origin);
 if(!configured)url.port=port;
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('Invalid '+server+' server origin');
 return url.origin
}
