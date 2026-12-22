import {chromium} from 'playwright';
import {createApp} from '../src/app.js';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const keep=process.argv.includes('--preview');
mkdirSync('artifacts',{recursive:true});
const dir=mkdtempSync('artifacts/footage-');
const ff=(...args)=>execFileSync('ffmpeg',['-v','error',...args],{maxBuffer:12000000});
const timestamps=file=>JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_frames','-show_entries','frame=pts_time','-of','json',file])).frames.map(f=>Number(f.pts_time));
const pcm=file=>ff('-i',file,'-map','0:a','-f','s16le','-');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const file=dir+'/original.mp4';
execFileSync('say',['-o',dir+'/voice.aiff',"Here's my favorite camera trick. Find a window, soften the light, then focus on the eyes. That's it."]);
ff('-i','public/assets/creator-film.mp4','-i',dir+'/voice.aiff','-map','0:v','-map','1:a','-c:v','copy','-c:a','aac','-af','apad','-shortest',file);
const {server,db}=createApp();
await new Promise(r=>server.listen(keep?3305:0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
console.log(dir,url);
const browser=await chromium.launch({channel:'chrome'});
const page=await browser.newPage({viewport:{width:1440,height:1000}});
page.setDefaultTimeout(14000);
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
page.on('response',r=>{if(r.status()>=400)console.error(r.status(),r.url());});
const l=s=>page.locator('.spark-reel '+s);
const act=k=>l('[data-f="'+k+'"]').click();
const screenshot=name=>page.screenshot({path:dir+'/'+name+'.png'});
async function account(page,name){
 const auth=await page.request.post(url+'/api/register',{data:{role:'creator',email:name+'@example.test',name,password:'creator test 123'}});
 const {csrf}=await auth.json();
 return (path,data)=>page.request.post(url+'/api/reels/'+path,{data,headers:{'X-CSRF-Token':csrf}});
}
async function waitForReady(selector){
 await Promise.race([l(selector).first().waitFor({timeout:180000}),l('[role=status]').filter({hasText:'reopen the editor'}).waitFor({timeout:180000}).then(async()=>{throw Error(await l('[role=status]').innerText());})]);
}
async function ask(text){
 await l('[aria-label="Edit request"]').fill(text);
 const n=await l('[data-turns] p').count();
 await Promise.all([page.waitForResponse(r=>r.url().endsWith('/graphics')&&r.request().postDataJSON().action==='suggest',{timeout:180000}),act('ask')]);
 await waitForReady('[data-f=ask]:enabled');
 assert.equal(await l('[data-turns] p').count(),Math.min(2,n+2));
 assert.ok((await l('[data-turns]').innerText()).includes(text));
 console.log(await l('[data-turns]').innerText());
}
try{
 const post=await account(page,'Mira');
 const other=await browser.newPage();
 const foreign=await account(other,'Other');
 await page.goto(url);
 await page.locator('[data-id=market]').first().click();
 await page.locator('[data-action=take-new][data-id=story]').click();
 await l('[data-camera]').setInputFiles(file);
 await waitForReady('.take');
 const first=(await (await page.request.get(url+'/api/reels')).json())[0].jobs[0];
 assert.equal((await foreign('graphics',{base:first.id,action:'transcribe',locale:'en_IN'})).status(),404);
 await ask('Write a short camera tip headline based on my speech, editorial serif, gold accent. Put the title on the left.');
 assert.match(await l('[data-row] [data-cue=text]').evaluateAll(es=>es.map(e=>e.value).join(' ')),/window/i);
 await ask('Keep my footage, make the headline "Soft light, sharp eyes" and small label "Camera notes". Keep gold, editorial serif, left side. Captions below.');
 assert.equal(await l('[data-key=title]').inputValue(),'Soft light, sharp eyes');
 await l('[data-key=kicker]').fill('Camera notes');
 await l('[data-kind=story]').click();
 await l('[data-key=side]').selectOption('left');
 await l('[data-key=captionArea]').selectOption('lower');
 await l('[type=range]').evaluate(el=>{el.value=1200;el.dispatchEvent(new Event('input'));});
 await l('.take-screen video').evaluate(async v=>{if(v.seeking)await new Promise(r=>v.addEventListener('seeked',r,{once:true}));});
 for(const width of [1440,390]){
   await page.setViewportSize({width,height:960});
   await page.locator('.spark-reel').evaluate(d=>{d.scrollTop=d.querySelector('.take').offsetTop-20;});
   assert.ok(await page.locator('.spark-reel').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
   await screenshot('editor-'+width);
 }
 await act('render');
 await waitForReady('[data-apply]:enabled');
 const proposal=await l('[data-apply]').getAttribute('data-apply');
 const preview=await (await page.request.get(url+'/api/reels/proposals/'+proposal+'/preview')).body();
 assert.equal((await other.request.get(url+'/api/reels/proposals/'+proposal+'/preview')).status(),404);
 await l('section video').evaluate(v=>{v.muted=true;return v.play();});
 await page.waitForFunction(()=>document.querySelector('.spark-reel section video').ended);
 await l('[data-apply]').click();
 await waitForReady('[data-approve]:enabled');
 await l('[data-approve]').click();
 await l('[data-export]').click();
 await l('a[download]').first().waitFor();
 const last=(await (await page.request.get(url+'/api/reels')).json())[0].jobs[0];
 const bytes=await (await page.request.get(url+'/api/reels/mp4/'+last.id)).body();
 assert.deepEqual(bytes,preview);
 writeFileSync(dir+'/approved.mp4',bytes);
 const srt=await (await page.request.get(url+'/api/reels/srt/'+last.id)).text();
 assert.match(srt,/camera/i);
 writeFileSync(dir+'/approved.srt',srt);
 const originalClock=timestamps(file);
 assert.ok(originalClock.length>0);
 assert.deepEqual(timestamps(dir+'/approved.mp4'),originalClock);
 console.log('Matched frame timestamps',originalClock.length);
 assert.deepEqual(pcm(file),pcm(dir+'/approved.mp4'));
 ff('-i',dir+'/approved.mp4','-vf','fps=1,scale=400:-2,tile=2x4','-frames:v','1',dir+'/strip.jpg');
 await page.reload();
 await page.locator('[data-action=studio-open]').first().click();
 await l('a[download]').first().waitFor();
 assert.equal(await l('[data-key=title]').inputValue(),'Soft light, sharp eyes');
 assert.equal((await post('graphics',{base:first.id,action:'transcribe',locale:'en_IN'})).status(),409);
 if(!keep){
   const undo=await (await post('undo',{revision:last.id})).json();
   const load=async id=>(await page.request.get(url+'/api/reels/preview/'+id)).body();
   assert.deepEqual(await load(undo.revision),await load(first.id));
   assert.deepEqual(await (await page.request.get(url+'/api/reels/mp4/'+last.id)).body(),preview);
 }
 assert.deepEqual(errors,[]);
 console.log('PASS',hash(bytes),hash(pcm(file)));
}catch(e){
 process.exitCode=1;
 await screenshot('error');
 console.error((await page.locator('body').innerText()).slice(-900));
 throw e;
}finally{await browser.close();if(!keep||process.exitCode){server.close();db.close();}}
