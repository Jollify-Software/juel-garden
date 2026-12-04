// End to end: a picture stands upright on every kind of wall Parterre draws. juel-garden's meshes each lay
// it differently (Babylon's box turns it a quarter on its x faces), so Parterre gives each a turn=
// on the <garden-texture>. The picture's top half is red and its bottom half green, its right half has blue.
// Reads pixels above, below and either side of the middle of each wall. Needs the sibling parterre checkout, built:
//   node tests/parterre-texture-upright.js
const fs=require('fs'),os=require('os'),path=require('path'),zlib=require('zlib');const{execFileSync}=require('child_process');const{chromium}=require('playwright-core');
const ROOT=path.resolve(__dirname,'..'),PARTERRE=path.resolve(ROOT,'..','parterre'),OUT=path.join(os.tmpdir(),'jg-uv');const ORIGIN='http://parterre.test';
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
function png(){const T=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});const crc=b=>{let c=0xffffffff;for(const x of b)c=T[(c^x)&255]^(c>>>8);return(c^0xffffffff)>>>0};const ch=(t,d)=>{const a=Buffer.concat([Buffer.from(t),d]),l=Buffer.alloc(4),s=Buffer.alloc(4);l.writeUInt32BE(d.length);s.writeUInt32BE(crc(a));return Buffer.concat([l,a,s])};const N=32;const h=Buffer.alloc(13);h.writeUInt32BE(N,0);h.writeUInt32BE(N,4);h[8]=8;h[9]=2;const rows=[];for(let y=0;y<N;y++){const r=[0];for(let x=0;x<N;x++){r.push(y<N/2?240:20,y<N/2?20:240,x<N/2?20:200)}rows.push(Buffer.from(r))}return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),ch('IHDR',h),ch('IDAT',zlib.deflateSync(Buffer.concat(rows))),ch('IEND',Buffer.alloc(0))])}

const PLAN=`<svg xmlns="http://www.w3.org/2000/svg">
<rect data-fixture="room" data-id="a" x="0" y="0" width="100" height="100" data-walls-texture="p.png"/>
<rect data-fixture="room" data-id="r" x="0" y="500" width="100" height="100" data-walls-texture="p.png" data-walls-repeat="1"/>
<circle data-fixture="room" data-id="c" cx="300" cy="50" r="50" data-walls-texture="p.png"/>
<polygon data-fixture="room" data-id="s" points="500,0 600,0 600,100 500,100 480,50" data-walls-texture="p.png"/>
<rect data-fixture="wall" data-id="wh" x="0" y="300" width="100" height="4" data-walls-texture="p.png"/>
<rect data-fixture="wall" data-id="wv" x="200" y="250" width="4" height="100" data-walls-texture="p.png"/>
<path data-fixture="wall" data-id="ph" d="M 300,300 L 400,300" data-walls-texture="p.png"/>
<path data-fixture="wall" data-id="pv" d="M 500,250 L 500,350" data-walls-texture="p.png"/>
<circle data-fixture="room" data-id="cr" cx="300" cy="550" r="50" data-walls-texture="p.png" data-walls-repeat="1"/>
<path data-fixture="wall" data-id="phr" d="M 300,700 L 400,700" data-walls-texture="p.png" data-walls-repeat="1"/>
<path data-fixture="wall" data-id="pvr" d="M 500,650 L 500,750" data-walls-texture="p.png" data-walls-repeat="1"/>
</svg>`;
(async()=>{fs.rmSync(OUT,{recursive:true,force:true});fs.mkdirSync(OUT,{recursive:true});fs.writeFileSync(path.join(OUT,'p.png'),png());const pf=path.join(OUT,'plan.svg');fs.writeFileSync(pf,PLAN);
execFileSync('dotnet',['run','--project',path.join(PARTERRE,'Parterre.Cli'),'--','--in',pf,'--out',path.join(OUT,'scene.html'),'--scale','0.1','--height','3','--no-directory','--garden',path.join(ROOT,'dist','juel-garden.js')],{stdio:'ignore'});
const b=await chromium.launch({executablePath:CHROME,headless:true,args:[...require('./gpu').GPU_ARGS]});const page=await b.newPage({viewport:{width:600,height:600}});
await page.route('**/*',r=>{const u=r.request().url();if(!u.startsWith(ORIGIN))return r.abort();const f=path.join(OUT,decodeURIComponent(new URL(u).pathname));if(!fs.existsSync(f)||fs.statSync(f).isDirectory())return r.fulfill({status:404,body:''});r.fulfill({status:200,body:fs.readFileSync(f),contentType:f.endsWith('.html')?'text/html':f.endsWith('.js')?'text/javascript':f.endsWith('.wasm')?'application/wasm':'image/png'})});
await page.goto(ORIGIN+'/scene.html');await page.waitForFunction(()=>document.querySelector('garden-scene').scene?.getFrameId()>30,null,{timeout:45000});await page.waitForTimeout(2500);
// Read four points of a wall: above and below the middle, and either side. R high = picture's top half; B high = its right half.
const bad=[];const probe=async(name,from,mid,want,narrow)=>{const r=await page.evaluate(async([from,mid,rv])=>{const s=document.querySelector('garden-scene').scene,c=s.activeCamera,e=s.getEngine();e.stopRenderLoop();const V=c.position.constructor;c.position=new V(...from);c.setTarget(new V(...mid));for(let i=0;i<150&&s.meshes.some(m=>m.isEnabled()&&m.isVisible&&m.getTotalVertices()>0&&!m.isReady(true));i++){s.render();await new Promise(k=>setTimeout(k,20));}/* Babylon skips a mesh until it's ready, so the first sight of a wall can be a few frames of nothing. */s.render();const cv=e.getRenderingCanvas(),w=cv.width,h=cv.height;const g=async(x,y)=>Array.from(await e.readPixels(x,y,1,1)).slice(0,3);
 const dy=Math.round(h*.12),dx=Math.round(w*(rv||.12));return{up:await g(w>>1,(h>>1)+dy),down:await g(w>>1,(h>>1)-dy),left:await g((w>>1)-dx,h>>1),right:await g((w>>1)+dx,h>>1)}},[from,mid,narrow]);
 const kind=c=>c[0]>c[1]?'TOP':'BOTTOM';const side=c=>c[2]>60?'RIGHT':'LEFT';
 const upright=kind(r.up)=='TOP'&&kind(r.down)=='BOTTOM';const sideways=kind(r.left)!=kind(r.right);
 const along=side(r.left)!=side(r.right)&&!sideways;const strip=upright&&side(r.left)==side(r.right);const plain=[r.up,r.down,r.left,r.right].every(c=>Math.max(...c)-Math.min(...c)<40);const ok=want=='along'?along:want=='strip'?strip:want=='wall'?plain:upright;if(!ok)bad.push(name);console.log(`${ok?'PASS':'FAIL'}  ${name}: ${want=='along'?'its width runs along the wall':want=='strip'?'upright, a strip of the picture, not a squeezed copy':want=='wall'?'plain wall, no sliver of the picture':'upright'}  -- above ${kind(r.up)} below ${kind(r.down)}, left ${kind(r.left)} ${side(r.left)}, right ${kind(r.right)} ${side(r.right)}`);};
const at=id=>page.evaluate(id=>document.getElementById(id).getAttribute('position').split(' ').map(Number),id);
const[ax,ay,az]=await at('a');const Y=1.5;
await probe('box north',[ax,ay+Y,az],[ax,ay+Y,az+5]);await probe('box south',[ax,ay+Y,az],[ax,ay+Y,az-5]);await probe('box east',[ax,ay+Y,az],[ax+5,ay+Y,az]);await probe('box west',[ax,ay+Y,az],[ax-5,ay+Y,az]);
// The same walls from outside, 5 m off each (a stand's sign seen from the aisle, W10.2).
await probe('box north from outside',[ax,ay+Y,az+10],[ax,ay+Y,az+5]);await probe('box south from outside',[ax,ay+Y,az-10],[ax,ay+Y,az-5]);await probe('box east from outside',[ax+10,ay+Y,az],[ax+5,ay+Y,az]);await probe('box west from outside',[ax-10,ay+Y,az],[ax-5,ay+Y,az]);
// A wall's narrow end (0.2 m thick) seen from outside, 1.5 m off, sampled 3% either side of its middle: it shows a
// strip of the picture at the picture's own size, not the whole picture squeezed into 0.2 m (W10.2, Sue's slivers).
// Room "r" stretches its picture over each wall (-repeat 1), as every box room did before QUESTIONS §73 Q4;
// room "a" shows it once (Parterre's <garden-texture fit>), whole and centred, so its ends are plain wall.
const T=0.1;const[rx,ry,rz]=await at('r');await probe('box north wall, east end (stretched)',[rx+6.5,ry+Y,rz+5-T],[rx+5,ry+Y,rz+5-T],'strip',.03);await probe('box south wall, west end (stretched)',[rx-6.5,ry+Y,rz-5+T],[rx-5,ry+Y,rz-5+T],'strip',.03);
await probe('box north wall, east end (fit)',[ax+6.5,ay+Y,az+5-T],[ax+5,ay+Y,az+5-T],'wall',.03);await probe('box south wall, west end (fit)',[ax-6.5,ay+Y,az-5+T],[ax-5,ay+Y,az-5+T],'wall',.03);
// A picture shown once is fitted (QUESTIONS §73 addendum): on a rotunda once inside and once outside, on its south
// side, upright. Repeated (-repeat 1, "cr", "phr", "pvr"), a round room's and a swept wall's picture still runs
// along the wall, as W10.2 left them.
const[cx,cy,cz]=await at('c');await probe('rotunda, south, inside (fit)',[cx,cy+Y,cz],[cx,cy+Y,cz-5]);await probe('rotunda, south, outside (fit)',[cx,cy+Y,cz-9],[cx,cy+Y,cz-5]);
const[crx,cry,crz]=await at('cr');await probe('rotunda (repeated)',[crx,cry+Y,crz],[crx+5,cry+Y,crz],'along');
// A polygon room's wall repeats an unsized picture every metre, so it is read from 2 m off, where the samples
// (1.3 m and 1.7 m up) fall inside one copy. From its middle they fell at 0.9 m and 2.1 m, in two copies, and an
// upside-down picture read upright (W10.2).
const[sx,sy,sz]=await at('s');await probe('polygon east, inside',[sx+3.5,sy+Y,sz],[sx+6,sy+Y,sz]);await probe('polygon north, inside',[sx,sy+Y,sz+3],[sx,sy+Y,sz+5]);await probe('polygon south, inside',[sx,sy+Y,sz-3],[sx,sy+Y,sz-5]);
await probe('polygon north, outside',[sx,sy+Y,sz+7],[sx,sy+Y,sz+5]);await probe('polygon south, outside',[sx,sy+Y,sz-7],[sx,sy+Y,sz-5]);await probe('polygon east, outside',[sx+8,sy+Y,sz],[sx+6,sy+Y,sz]);
const wh=await at('wh');await probe('wall box e-w',[wh[0],wh[1],wh[2]-5],[wh[0],wh[1],wh[2]]);const wv=await at('wv');await probe('wall box n-s',[wv[0]-5,wv[1],wv[2]],[wv[0],wv[1],wv[2]]);
const pts=id=>page.evaluate(id=>document.getElementById(id).getAttribute('points').split(',').map(p=>p.trim().split(' ').map(Number)),id);
const pathProbe=async(idH,idV,label,want)=>{const ph=await pts(idH);const pm=[(ph[0][0]+ph[1][0])/2,ph[0][1]+1.5,ph[0][2]];await probe(`path wall e-w${label}`,[pm[0],pm[1],pm[2]-5],pm,want);const pv=await pts(idV);const vm=[pv[0][0],pv[0][1]+1.5,(pv[0][2]+pv[1][2])/2];await probe(`path wall n-s${label}`,[vm[0]-5,vm[1],vm[2]],vm,want);};
await pathProbe('ph','pv',' (fit)',undefined);await pathProbe('phr','pvr',' (repeated)','along');
await b.close();console.log(bad.length?`${bad.length} failed`:'all upright');process.exit(bad.length?1:0)})().catch(e=>{console.error(e);process.exit(1)});
