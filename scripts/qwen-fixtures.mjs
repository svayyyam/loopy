// New illustrated controls, never used to tune the ranker. No text labels on the image.
import {createCanvas} from '@napi-rs/canvas';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const out='artifacts/qwen/fixtures';
mkdirSync(out,{recursive:true});
for(const [id,bottle,inside] of [['stone',true,false],['rose',true,true],['mint',false,false],['night',false,true]]){
  const canvas=createCanvas(360,640),c=canvas.getContext('2d');
  const box=(x,y,w,h,r,color)=>{c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=color;c.fill();};
  const frames=[];
  for(let i=0;i<75;i++){
    const t=Math.min(1,Math.max(0,(i-9)/56)),u=t*t*(3-2*t);
    const backdrop=c.createLinearGradient(0,0,360,640);
    backdrop.addColorStop(0,bottle?'#f5bf94':'#98d7d8');backdrop.addColorStop(1,'#fff3d6');
    box(0,0,360,640,0,backdrop);
    for(let k=0;k<6;k++)box(k*78-30,450,75,190,2,'#edbf89');
    box(98,443,245,19,9,'#b48762');
    const body=bottle?'#147364':'#584099',dark=bottle?'#113c38':'#302956';
    box(101,255,228,197,28,dark);
    c.lineWidth=12;c.strokeStyle=dark;
    c.beginPath();c.moveTo(151,283);c.bezierCurveTo(149,135,279,135,279,283);c.stroke();
    box(110,267,210,55,23,'#101c29');
    c.save();
    c.translate(inside?215:51,inside?98+238*u:355-24*Math.sin(Math.PI*u));
    if(bottle){
      box(-17,-80,34,42,7,'#9d1d2d');box(-25,-87,50,26,6,'#ff4b42');
      box(-36,-52,72,139,21,'#d61f32');box(-36,-16,72,65,4,'#fff1e0');
      box(-13,0,26,26,13,'#d61f32');box(-26,-42,8,22,4,'#ff8277');
    }else{
      box(-44,-43,88,86,10,'#bc6229');box(-42,-40,84,76,9,'#ffc127');
      box(4,-16,40,27,5,'#b0571e');box(12,-10,14,14,7,'#ffe986');
    }
    c.restore();
    box(101,307,228,146,20,body);box(103,307,224,10,4,dark);
    for(const x of [140,276])box(x,317,13,135,4,dark);
    box(178,349,75,41,6,'#edcf99');box(189,360,53,4,2,dark);box(197,370,37,4,2,dark);
    frames.push(canvas.toBuffer('image/png'));
  }
  execFileSync('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','25','-i','pipe:0','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','3','-pix_fmt','yuv420p','-c:v','libx264','-c:a','aac',out+'/'+id+'.mp4'],{input:Buffer.concat(frames)});
}
