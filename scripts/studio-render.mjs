// Render the existing, credited footage through the authenticated production routes.
import {createApp} from '../src/app.js';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const dir='artifacts/studio';
mkdirSync(dir,{recursive:true});
const {server,db}=createApp();
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/api';
let cookie='',csrf='';
async function api(path,data,status=200){
 const bytes=Buffer.isBuffer(data);
 const r=await fetch(url+path,{method:data?'POST':'GET',headers:{connection:'close',cookie,'X-CSRF-Token':csrf,'Content-Type':bytes?'video/mp4':'application/json'},body:bytes?data:JSON.stringify(data)});
 const out=r.headers.get('content-type').includes('json')?await r.json():Buffer.from(await r.arrayBuffer());
 assert.equal(r.status,status,out.error||path);
 if(out.csrf){csrf=out.csrf;cookie=r.headers.get('set-cookie').split(';')[0];}
 return out;
}
function ff(...args){return execFileSync('ffmpeg',['-loglevel','error','-y',...args],{maxBuffer:4000000});}
const audio=file=>ff('-i',file,'-map','0:a','-f','s16le','-');
try{
 await api('/register',{name:'Creator',email:'edit@example.test',password:'test creative account',role:'creator'});
 const cuts=[];
 for(let i=0;i<3;i++){
  const file=dir+'/clip'+i+'.mp4';
  ff('-ss',String(i*2),'-i','public/assets/creator-film.mp4','-f','lavfi','-i','sine=frequency='+330*(i+1),'-vf',['crop=720:720:280:0','crop=550:550:525:155','crop=720:720:285:0'][i],'-t','2','-c:v','libx264','-c:a','aac',file);
  cuts.push({asset:(await api('/reels/assets',readFileSync(file),201)).asset});
 }
 const base=await api('/reels/cut',{key:'initial',cuts,caption:'On set'},201);
 const original=await api('/reels/preview/'+base.id);
 writeFileSync(dir+'/base.mp4',original);
 let id=base.id;
 for(const [style,format,height] of [['clean','reel',1920],['editorial','feed',1350],['punch','square',1080]]){
  const social={style,format,focus:'center',lines:['One camera.','No crew.','Still rolling.']};
  await api('/reels/proposals',{base:id,social:{...social,focus:'bad'}},400);
  const p=await api('/reels/proposals',{base:id,social});
  const preview=await api('/reels/proposals/'+p.id+'/preview');
  const {revision}=await api('/reels/apply',{proposal:p.id});
  assert.equal((await api('/reels/apply',{proposal:p.id})).revision,revision);
  await api('/reels/export',{revision},409);
  await api('/reels/approve',{revision});await api('/reels/export',{revision});
  const out=await api('/reels/mp4/'+revision);
  assert.deepEqual(out,preview);
  const file=dir+'/'+style+'.mp4';
  writeFileSync(file,out);
  const srt=(await api('/reels/srt/'+revision)).toString();
  assert.ok(srt.includes('00:00:02,000 --> 00:00:04,000\nNo crew.'));
  assert.deepEqual(audio(file),audio(dir+'/base.mp4'));
  const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',file])).streams[0];
  assert.deepEqual([stream.width,stream.height,stream.nb_frames],[1080,height,'150']);
  ff('-i',file,'-vf','fps=1/2,scale=216:-2,tile=3x1','-frames:v','1',dir+'/'+style+'.jpg');
  id=(await api('/reels/undo',{revision})).revision;
  assert.deepEqual(await api('/reels/preview/'+id),original);
  console.log(style,stream.width,stream.height,stream.duration,'audio, subtitles, approval, replay and undo OK');
 }
}finally{server.close();db.close();}
