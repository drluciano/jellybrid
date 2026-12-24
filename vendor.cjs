// Use only local assets. TV playback does not need to load hls.js.
const fs=require('node:fs');
fs.mkdirSync('web/vendor',{recursive:true});
for(const [from,to] of Object.entries({
 'hls.js/dist/hls.min.js':'hls.min.js','hls.js/LICENSE':'hls.LICENSE.txt',
 'qrcode-generator/dist/qrcode.js':'qrcode.js',
 '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2':'inter.woff2',
 '@fontsource-variable/inter/LICENSE':'inter.LICENSE.txt',
 'feather-icons/LICENSE':'feather.LICENSE.txt'
}))fs.copyFileSync('node_modules/'+from,'web/vendor/'+to);
// Ship only the symbols used by the client. No third-party network requests.
const feather=require('feather-icons/dist/icons.json');
const icons={home:'home',search:'search',library:'book-open',favorites:'heart',
 account:'user',connect:'monitor',info:'info',right:'chevron-right',left:'chevron-left',download:'download',
 expand:'maximize',collapse:'minimize'};
for(const key in icons)icons[key]=feather[icons[key]];
fs.writeFileSync('web/vendor/icons.js','Object.assign(symbols,'+JSON.stringify(icons)+');\n');
