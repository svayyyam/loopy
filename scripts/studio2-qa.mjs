import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {writeFileSync,readFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {render} from '../src/reel-media.js';
import {packing} from '../src/packing.js';
import {studioPlan} from '../src/studio.js';
const sha=b=>createHash('sha256').update(b).digest('hex');
const cmd=(name,...args)=>execFileSync(name,['-v','error',...args],{maxBuffer:24000000});
const ff=(...args)=>cmd('ffmpeg','-xerror',...args);
mkdirSync('artifacts',{recursive:true});
const dir=mkdtempSync('artifacts/studio-check-');
console.log(dir);
function check(file,frames,w,h){
 const streams=JSON.parse(cmd('ffprobe','-show_streams','-of','json',file)).streams;
 const [v,a]=streams;
 assert.deepEqual([v.codec_name,v.width,v.height,v.r_frame_rate,Number(v.nb_frames),a.codec_name],['h264',w,h,'25/1',frames,'aac']);
 assert.ok(Math.abs(Number(a.duration)-frames/25)<0.045);
 const decoded=ff('-i',file,'-map','0:v:0','-f','framemd5','-').toString().split('\n').filter(l=>/^0,/.test(l));
 assert.equal(decoded.length,frames);
 const audio=ff('-i',file,'-map','0:a:0','-ar','48000','-ac','2','-f','s16le','-');
 assert.ok(audio.length>=frames*1920*4-4096&&audio.some(v=>v!==0));
 console.log(file,w,h,frames,'frames',audio.length,'PCM bytes',sha(audio));
 return sha(audio);
}
const smoke=process.argv[2];
if(smoke){
 const cuts=[1,2].map(n=>smoke+'/cut'+n+'.mp4');
 assert.equal(check(cuts[0],450,720,1280),check(cuts[1],450,720,1280));
 for(const [i,file] of cuts.entries()){
   ff('-i',file,'-vf','fps=1/3,scale=180:-2,tile=6x1','-frames:v','1',dir+'/filmstrip'+i+'.jpg');
   assert.match(readFileSync(smoke+'/cut'+(i+1)+'.srt','utf8'),/00:00:03,000 --> 00:00:06,520/);
 }
}else{
 const originals=packing.map(c=>sha(c.bytes));
 const long=dir+'/asset.mp4';
 ff('-stream_loop','1','-i','fixtures/packing/3.mp4','-t','5','-c:v','libx264','-c:a','aac',long);
 const source=readFileSync(long);
 const cuts=Array.from({length:12},(_,i)=>({asset:'demo',start:0,end:i===11?4960:5000}));
 const cues=[{start:4840,end:5320,text:'Across the cut'},{start:58000,end:59960,text:'A final detail'}];
 const op=studioPlan({pack:'relay',motion:'subtle',position:'lower',locked:false,version:1,cuts,cues},{picture:'{}',cuts:'[]'},()=>({duration_ms:5000}),(_,message)=>{throw Error(message);});
 const boundary=await render(cuts.map(c=>({...c,media:source})),'',{studio:op.studio});
 writeFileSync(dir+'/long.mp4',boundary.mp4);
 assert.match(boundary.srt,/00:00:58,000 --> 00:00:59,960/);
 check(dir+'/long.mp4',1499,720,1280);
 const clips=packing.map(({bytes})=>({media:bytes,start:0,end:2000}));
 const feed=await render(clips,'Test',{studio:{format:'feed',focus:'fit',settings:{pack:'folio',motion:'subtle',position:'lower'},cues:[{start:400,end:2520,text:'Open the bag'}]}});
 writeFileSync(dir+'/feed.mp4',feed.mp4);
 check(dir+'/feed.mp4',150,720,900);
 ff('-ss','0.7','-i',dir+'/feed.mp4','-vf','scale=288:-2','-frames:v','1',dir+'/feed.png');
 const night=await render(clips,'',{studio:{settings:{pack:'nocturne',motion:'full',position:'lower'},cues:[{start:400,end:1080,text:'Test cue'}]}});
 writeFileSync(dir+'/night.mp4',night.mp4);
 check(dir+'/night.mp4',150,720,1280);
 const compare=await render(clips,'',{studio:{settings:{pack:'nocturne',motion:'full',position:'lower'},cues:[]}});
 writeFileSync(dir+'/without.mp4',compare.mp4);
 const pixels=file=>ff('-i',dir+'/'+file+'.mp4','-vf','crop=720:240:0:776,format=gray','-frames:v','30','-f','rawvideo','-');
 const yes=pixels('night'),no=pixels('without');
 const diff=n=>{
   let sum=0;
   for(let i=720*240*n;i<720*240*(n+1);i++)sum+=Math.abs(yes[i]-no[i]);
   return sum/(720*240);
 };
 console.log('Caption boundary pixel differences', [9,10,26,27].map(diff));
 assert.ok(diff(9)<2&&diff(10)>5&&diff(26)>5&&diff(27)<2);
 assert.deepEqual(packing.map(c=>sha(c.bytes)),originals);
 assert.equal(sha(source),sha(readFileSync(long)));
}
console.log('PASS');
