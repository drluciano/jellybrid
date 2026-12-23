'use strict';
const fs=require('node:fs');
if(!process.env.JELLYBRID_ORIGIN)throw Error('Set JELLYBRID_ORIGIN to the Jellybrid URL reachable from the TV.');
const address=new URL(process.env.JELLYBRID_ORIGIN);
if(!/^https?:$/.test(address.protocol)||address.username||address.password||address.search||address.hash||address.pathname!=='/'||['localhost','127.0.0.1'].includes(address.hostname))throw Error('Use the LAN origin without credentials or a path.');
fs.mkdirSync('dist/launcher',{recursive:true});
for(const name of ['appinfo.json','icon.png','large.png'])fs.copyFileSync('launcher/'+name,'dist/launcher/'+name);
fs.writeFileSync('dist/launcher/index.html',fs.readFileSync('launcher/index.html','utf8').replace('http://localhost:8099/',address.origin+'/'));
