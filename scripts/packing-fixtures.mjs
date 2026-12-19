// Original illustrated test cards. Regenerate on macOS with the built-in system voice.
import {createCanvas} from '@napi-rs/canvas';
import {execFileSync} from 'node:child_process';
import {writeFileSync,rmSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const tmp=mkdtempSync(join(tmpdir(),'packing-'));
const canvas=createCanvas(540,960),c=canvas.getContext('2d');
function box(x,y,w,h,r,color){
  c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
}
function text(s,x,y,size,color){
  c.fillStyle=color;c.font='bold '+size+'px Arial';c.textAlign='center';c.fillText(s,x,y);
}
try{
  execFileSync('say',['-v','Samantha','-r','145','-o',tmp+'/voice.aiff','Look what fits.']);
  for(const [i,heading] of ['Getting ready','Packed & zipped','Inside the bag'].entries()){
    box(0,0,540,960,0,'#f4e5cc');
    text('LOOPY   /   PACKING TEST    0'+(i+1),270,104,17,'#815443');
    text(heading,270,171,43,'#282d39');
    const ink='#192f39',teal='#23756c';
    box(78,288,400,316,50, '#d4b99e');
    box(185,219,170,120,43,ink);box(203,237,134,100,29,'#f4e5cc');
    box(64,270,410,321,43,ink);
    box(72,279,394,302,38,teal);
    if(i===1){
      box(76,335,385,10,3,ink);box(360,328,26,41,5,'#ffc359');
      for(const x of [137,374])box(x,280,25,300,7,ink);
      box(191,396,148,72,10,'#ffd58a');text('WEEKEND',265,440,21,ink);
    }else{
      box(88,297,361,265,24,ink);
      if(i===0)text('Empty',268,443,30,'#b4d8cc');
      else{
        box(105,317,194,224,17,'#f88355');
        box(122,338,160,181,10,'#ffac79');
        box(167,317,66,30,15,'#c45b3d');
        text('TEE',202,440,25,ink);
        box(340,311,50,37,6,'#ffcd58');
        box(315,341,102,200,24,'#7bd7cc');
        box(315,385,102,104,5,'#eff9e7');
        text('WATER',366,444,21,ink);
        box(110,470,153,77,10,'#60449d');text('WALLET',187,516,23,'white');
      }
    }
    text('01   /   03'.replace('01','0'+(i+1)),270,836,20,ink);
    writeFileSync(tmp+'/art.png',canvas.toBuffer('image/png'));
    const sound=i?['-f','lavfi','-i','sine=frequency='+[0,330,440][i],'-af','volume=0.08,afade=t=out:st=0.1:d=0.5']:['-i',tmp+'/voice.aiff','-af','apad'];
    execFileSync('ffmpeg',['-v','error','-y','-loop','1','-i',tmp+'/art.png',...sound,
      '-vf',"zoompan=z='1+0.0004*on':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=75:s=540x960:fps=25",
      '-t','3','-c:v','libx264','-pix_fmt','yuv420p','-ar','48000','-c:a','aac','fixtures/packing/'+(i+1)+'.mp4']);
  }
}finally{rmSync(tmp,{recursive:true,force:true});}
