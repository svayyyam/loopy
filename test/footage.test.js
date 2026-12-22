import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCanvas} from '@napi-rs/canvas';
import {paint,looks} from '../public/graphics.js';
import {checkGraphics,pages} from '../src/footage.js';
import {applyPicture} from '../src/edit-plan.js';

const fail=(_,msg)=>{throw Error(msg);};
const take={ms:2400,width:720,height:1280,audio:true};
const base={picture:JSON.stringify({take}),grade:'Neutral'};
const settings={title:'Catch the light',kicker:'Camera notes',look:'story',accent:'gold',motion:true,
  side:'left',captionArea:'lower',start:200,end:1400,cues:[]};
test('Speech grouping retains real time ranges and respects speech breaks',()=>{
 const rows=pages([{start:120,end:300,text:'Window'},{start:310,end:530,text:'light.'},
   {start:550,end:780,text:'No'},{start:1400,end:2800,text:'filter'}],2400);
 assert.deepEqual(rows.map(r=>[r.start,r.end,r.text]),[[120,530,'Window light.'],[550,780,'No'],[1400,2400,'filter']]);
 assert.equal(rows[0].words[1].start,310);
 const valid=checkGraphics({...settings,cues:rows,asset:'private',width:9999},take.ms,fail);
 const updated=applyPicture(base,[{type:'graphics',graphics:valid}]);
 assert.deepEqual(JSON.parse(updated.picture).take,take);
 assert.ok(!('asset' in valid));
 assert.equal(updated.caption,settings.title);
});
test('No invalid timing, unsupported layers or overlapping lines',()=>{
 for(const patch of [{end:2500},{start:-1},{motion:1},{look:'toString'},{accent:'__proto__'},
  {title:'a'.repeat(57)},{cues:[{start:0,end:200,text:'one'},{start:100,end:300,text:'two'}]}])
   assert.throws(()=>checkGraphics({...settings,...patch},2400,fail));
});
test('Animated graphics appear only in the specified time window for every recipe',()=>{
 const canvas=createCanvas(360,640),ctx=canvas.getContext('2d');
 const pixels=t=>{paint(ctx,settings,t);return canvas.toBuffer('image/png');};
 const blank=pixels(0);
 for(const look of Object.keys(looks)){
   settings.look=look;
   assert.notDeepEqual(pixels(380),pixels(1050));
   assert.deepEqual(pixels(1400),blank);
 }
});

test('A 25 Hz title overlay cannot extend 24 or 30 fps portrait footage',async()=>{
 const {scratch}=await import('../src/reel-media.js');
 const {prepareTake,composite}=await import('../src/footage.js');
 for(const fps of [24,30]){
   const bytes=await scratch(async({ffmpeg,read})=>{
     await ffmpeg(['-f','lavfi','-i','testsrc2=size=180x320:rate='+fps,'-frames:v','23','-c:v','libx264','take.mp4']);
     return read('take.mp4');
   });
   const {media,take}=await prepareTake(bytes);
   assert.equal(take.frames,23);
   assert.equal(take.audio,false);
   const {mp4}=await composite(media,take,{...settings,end:take.ms});
   await scratch(async({write,probe,ffmpeg})=>{
     await write('render.mp4',mp4);
     const [video]=await probe('render.mp4');
     assert.equal(Number(video.nb_frames),23);
     assert.equal(video.avg_frame_rate,fps+'/1');
     await ffmpeg(['-i','render.mp4','-f','null','-']);
   });
 }
});
