import {writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {createApp} from '../src/app.js';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
const studio=process.argv.includes('--studio');
const keep=process.argv.includes('--preview');
const {server,db}=createApp();
await new Promise(r=>server.listen(keep?(studio?3302:3298):0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
mkdirSync('artifacts',{recursive:true});
const dir=mkdtempSync(studio?'artifacts/studio2-':'artifacts/growth-');
console.log(dir,url);
const browser=await chromium.launch({channel:'chrome'});
const pages=[],errors=[];
async function account(name,role,width,city='',visible=true){
 const p=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
 pages.push(p);
 p.setDefaultTimeout(studio?150000:12000);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('dialog',d=>d.accept());
 const {csrf,user}=await (await p.request.post(url+'/api/register',{data:{name,role,email:name+'@example.test',password:'local growth 123'}})).json();
 p.api=async(path,data,status=200)=>{
   const r=await p.request.fetch(url+'/api/'+path,{method:data?'POST':'GET',data,headers:{'X-CSRF-Token':csrf}});
   assert.equal(r.status(),status,path+' '+r.status());
   return r.json();
 };
 if(role==='creator')db.prepare("UPDATE profiles SET category='Travel',city=?,is_public=? WHERE user_id=?").run(city,+visible,user.id);
 return p;
}
const click=(p,s)=>p.locator(s).first().click();
const shot=async(p,name)=>p.screenshot({path:dir+'/'+name+'.png'});
const open=async p=>{
 await p.goto(url);
 if(p.viewportSize().width===390)await click(p,'.menu-toggle');
 await click(p,'.nav[data-id=campaigns]');
 await click(p,'[data-action=agreement-open]');
};
try{
 const b=await account('Founder','brand',1440),c=await account('Asha','creator',390,'Delhi');
 const wrong=await account('Bela','creator',390,'Delhi');
 await account('Cleo','creator',390);
 await account('Hidden','creator',390,'Delhi',false);
 const campaign=await b.api('campaigns',{title:'Fold / Weekend kit',budget:12000,goal:'Track first orders',brief:'Travel · Delhi · English',deadline:'2030-09-30'},201);
 const desk=async()=>{
   await b.goto(url);
   await click(b,'[data-agent=kin]');
   await click(b,'[data-board]');
 };
 await desk();
 for(const [key,value] of Object.entries({product:'Fold packing kit',price:'1200',audience:'Delhi weekend travellers',claim:'Three pieces',evidence:'Synthetic packing list A',assets:'Illustrated packing demo',research:'Fixture interview A · Dec 2026 — “I need to see what fits.”',category:'Travel',language:'English'})){
   const el=b.locator('[data-intake='+key+']');
   if(!await el.isVisible())await click(b,'.kin-board details details summary');
   await el.fill(value);
 }
 await click(b,'[data-build]');
 await b.locator('[data-strategy] article').first().waitFor();
 await click(b,'[data-plan-save]');
 await b.getByText('Saved version 1.',{exact:false}).waitFor();
 await desk();
 await b.locator('[data-pick]').first().waitFor();
 await click(b,'[data-check-plan]');
 await b.locator('.studio-card').first().waitFor();
 await shot(b,'strategy');
 const path='campaigns/'+campaign.id+'/plan';
 assert.deepEqual((await b.api(path)).matches.map(m=>m.name),['Asha','Bela','Cleo']);
 await b.setViewportSize({width:390,height:844});
 assert.ok(await b.locator('.kin-board').evaluate(e=>e.scrollWidth<=e.clientWidth));
 await b.locator('[data-list] summary').first().evaluate(e=>e.closest('dialog').scrollTop+=e.getBoundingClientRect().top-80);
 await shot(b,'shortlist');
 await b.setViewportSize({width:1440,height:900});
 await click(b,'[data-pick]');
 await b.fill('[data-offer] [type=number]','3500');
 await b.locator('[data-offer] textarea').last().fill('Internal review only · 30 days · disclose sponsorship');
 await b.check('[data-offer] [type=checkbox]');
 await click(b,'[data-send]');
 await b.getByText('Sent in Loopy.',{exact:false}).waitFor();
 await open(c);
 await click(c,'[data-action=agreement-accept]');
 await click(c,'[data-action=scope]');
 const l=s=>c.locator('.spark-reel '+s);
 await l('[data-packing]').waitFor();
 assert.match(await l('.kin-scope').innerText(),/Three pieces/);
 assert.doesNotMatch(await c.locator('body').innerText(),/Fixture interview A/);
 await shot(c,'spark');
 if(studio){
   // Lead with the contents, preserve the original assets, use only synthetic footage.
   for(const [i,n] of [3,1,2].entries())await l('section input[type=file]').nth(i).setInputFiles('fixtures/packing/'+n+'.mp4');
   await l('[data-save]').click();
 }else await l('[data-packing]').click();
 await l('[data-time]:enabled').waitFor();
 await l('[data-agreed]').click();
 for(let i=0;i<3;i++)await l('[data-slot-source="'+i+'"]').selectOption(String(i));
 await l('[data-title]').first().fill('Three pieces');
 await l('[data-preview-time]').click();
 await l('[data-apply]:enabled').click();
 const edit=async n=>{
   await l('[data-studio2]:enabled').click();
   const act=k=>l('[data-s2="'+k+'"]').click({timeout:8000});
   await l('.s2').waitFor({timeout:8000});
   if(n===1){
     await l('[data-sound]').selectOption('source');
     await l('.s2-audio summary').click();
     await act('analyse');
     await l('[data-report]').filter({hasText:'LUFS'}).waitFor({timeout:8000});
     await l('.s2-audio summary').click();
     for(const n of [3,2,3]){
       const count=await l('[data-cuts] button').count();
       await l('[data-upload]').setInputFiles('fixtures/packing/'+n+'.mp4');
       await l('[data-cuts] button').nth(count).waitFor({timeout:5000});
     }
     await act('shot-0');
     await act('duplicate');
     await act('right');
     await act('left');
     await act('remove');
     await act('shot-0');
     await l('.s2-monitor video').evaluate(async v=>{
       if(!v.readyState)await new Promise(resolve=>v.addEventListener('loadedmetadata',resolve,{once:true}));
       v.currentTime=1.2;
     });
     await act('slice');
     assert.equal(await l('[data-cuts] button').count(),7);
     await act('remove');
     await act('shot-0');
     await l('[data-field=end]').fill('3000');
     await act('shot-0');
     await act('captions');
     await l('[data-field=end]').fill('3000');
     await l('[data-caption]').selectOption('1');
     await l('[data-field=end]').fill('6520');
     await l('[data-field=text]').fill('Pack the bag');
     await l('[data-caption]').selectOption('2');
     await l('[data-field=start]').fill('6520');
     await l('[data-field=end]').fill('12000');
     await act('add');
     await l('[data-field=text]').fill('Ready to go');
     await l('[data-field=end]').fill('18000');
     await l('[data-s2=look]').press('Enter');
     await act('pack-folio');

     await l('.s2-editor summary').click();
     await act('remember');
     await l('.s2-editor summary').filter({hasText:'Folio'}).waitFor({timeout:6000});
     await shot(c,'looks');
     await act('shots');
     await act('shot-0');
     await c.waitForFunction(()=>document.querySelector('[data-cuts] button')?.style.backgroundImage);
     for(const width of [390,1440]){
       await c.setViewportSize({width,height:930});
       assert.ok(await c.locator('.spark-reel').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
       await c.locator('.spark-reel').evaluate(e=>e.scrollTop=e.querySelector('.s2').offsetTop-20);
       await shot(c,'timeline-'+width);
     }
   }else{
     await act('look');
     await l('.s2-editor summary').filter({hasText:'Folio'}).waitFor({timeout:5000});
     await l('.s2-command summary').click();
     await l('[data-instruction]').fill('Move captions up and keep audio');
     await act('compose');
     await l('[role=status]').filter({hasText:'Sound locked'}).waitFor({timeout:6000});
   }
   await act('preview');
   await Promise.race([l('[data-apply]:enabled').waitFor(),l('[role=status]').filter({hasText:'reopen the editor'}).waitFor().then(async()=>{throw Error(await l('[role=status]').innerText());})]);
   const id=await l('[data-apply]').getAttribute('data-apply');
   const proposal=await c.api('reels/proposals/'+id);
   assert.equal(proposal.operations[0].duration,18000);
   assert.equal(proposal.operations[0].cuts.length,6);
   assert.equal(proposal.operations[0].studio.settings.position,n===1?'lower':'upper');
   assert.equal((await wrong.request.get(url+'/api/reels/proposals/'+id+'/preview')).status(),404);
   await l('[data-side=base]').click();
   await l('[data-opening]:enabled').waitFor();
   await l('[data-side=warm]').click();
   await l('[data-apply]:enabled').waitFor();
   const video=l('section video');
   await video.evaluate(v=>{v.muted=true;return v.play();});
   await c.waitForFunction(()=>document.querySelector('.spark-reel section video').currentTime>1);
   await shot(c,'verify-'+n);
   if(n===1)await c.waitForFunction(()=>document.querySelector('.spark-reel section video').ended,null,{timeout:35000});
   const preview=await (await c.request.get(url+'/api/reels/proposals/'+id+'/preview')).body();
   await l('[data-apply]').click();
   await l('[data-approve]:enabled').waitFor();
   const replay=await c.api('reels/apply',{proposal:id});
   const inspected=await c.api('reels/studio',{base:replay.revision});
   assert.equal(inspected.draft.cues[1].end,6520);
   assert.equal(inspected.defaults.settings.pack,'folio');
   const unavailable=structuredClone(inspected.draft);
   unavailable.cuts[0].asset='missing';
   await c.api('reels/proposals',{base:replay.revision,studio:unavailable},422);
   await c.api('reels/studio',{base:proposal.base},409);
   await wrong.api('reels/studio',{base:proposal.base},404);
   return preview;
 };
 const deal=(await c.api('agreements'))[0];
 let previous='',original,originalURL;
 for(let n=1;n<=2;n++){
   const check=studio?await edit(n):null;
   await l('[data-approve]:enabled').click();
   await l('[data-export]').click();
   await l('a[download]').nth(2*n-2).waitFor();
   const reel=(await c.api('reels'))[0],job=reel.jobs.find(j=>j.version===reel.approved);
   const bytes=await (await c.request.get(url+'/api/reels/mp4/'+job.id)).body();
   if(studio){
     assert.deepEqual(check,bytes);
     const srt=await (await c.request.get(url+'/api/reels/srt/'+job.id)).text();
     assert.match(srt,/00:00:03,000 --> 00:00:06,520/);
     writeFileSync(dir+'/cut'+n+'.mp4',bytes);
     writeFileSync(dir+'/cut'+n+'.srt',srt);
   }
   await l('[data-close]').click();
   await open(c);
   await c.selectOption('[name=reel_job]',job.id);
   await c.fill('[data-form=submission] textarea','Cut '+n);
   await click(c,'[data-form=submission] button');
   await c.getByText('Latest content · v'+n).waitFor();
   const submit='agreements/'+deal.id+'/submissions';
   await c.api(submit,{base:previous,reel_job:job.id,content:'Retry'},409);
   await open(b);
   const latest=(await b.api('agreements'))[0].latest_submission;
   assert.equal(latest.reel_job,job.id);
   const src=url+'/api/submissions/'+latest.id+'/video';
   assert.deepEqual(await (await b.request.get(src)).body(),bytes);
   if(original){
     assert.ok(!original.equals(bytes),'The revision must visibly change the rendered file');
     assert.deepEqual(await (await b.request.get(originalURL)).body(),original);
   }else{original=bytes;originalURL=src;}
   assert.equal((await wrong.request.get(src)).status(),404);
   await b.locator('video[src*="submissions"]').first().evaluate(v=>{v.muted=true;return v.play()});
   await b.waitForFunction(()=>document.querySelector('video[src*="submissions"]').currentTime>0.2);
   console.log('played',n,createHash('sha256').update(bytes).digest('hex'));
   if(previous)await b.api('submissions/'+previous+'/review',{decision:'approved',note:'Late'},409);
   await b.selectOption('[name=decision]',n===1?'changes_requested':'approved');
   await b.fill('[data-form=review] textarea',n===1?'Move captions up':'Checked exact cut');
   await click(b,'[data-form=review] button');
   await b.locator('[data-form=review]').waitFor({state:'detached'});
   previous=latest.id;
   if(n===1){
     await open(c);
     await click(c,'[data-action=scope]');
     await l('select[aria-label="Reel project"]').selectOption(reel.project);
     if(studio)continue;
     await l('[data-time]:enabled').waitFor();
     await l('[data-agreed]').click();
     for(let i=0;i<3;i++)await l('[data-slot-source="'+i+'"]').selectOption(String(i));
     await l('[data-title]').first().fill('Pack for a weekend');
     await l('[data-preview-time]').click();
     await l('[data-apply]:enabled').click();
   }else{
     await b.api('submissions/'+previous+'/review',{decision:'changes_requested',note:'Late'},409);
     await open(b);
     await b.getByText('Review: Checked exact cut').waitFor();
     await shot(b,'approved');
     await open(c);
     await c.getByText('Review: Checked exact cut').waitFor();
     assert.equal((await c.api('agreements'))[0].reviews.length,2);
     if(studio&&!keep){
       const undo=await c.api('reels/undo',{revision:job.id});
       assert.deepEqual(await (await c.request.get(url+'/api/reels/preview/'+undo.revision)).body(),original);
       assert.deepEqual(await (await c.request.get(url+'/api/reels/mp4/'+job.id)).body(),bytes);
       await c.api('reels/undo',{revision:job.id},409);
     }
   }
 }
 assert.deepEqual(errors,[]);
 console.log('PASS');
}catch(e){
 console.error(errors);
 for(const p of pages.slice(0,2)){await shot(p,'error'+pages.indexOf(p));console.error((await p.locator('body').innerText()).slice(-550));}
 process.exitCode=1;
 throw e;
}finally{await browser.close();if(!keep||process.exitCode){server.close();db.close();}}
