// Use only local assets. TV playback does not need to load hls.js.
const fs=require('node:fs');
fs.mkdirSync('web/vendor',{recursive:true});
for(const [from,to] of Object.entries({
 'hls.js/dist/hls.min.js':'hls.min.js','hls.js/LICENSE':'hls.LICENSE.txt',
 'qrcode-generator/dist/qrcode.js':'qrcode.js'
}))fs.copyFileSync('node_modules/'+from,'web/vendor/'+to);
