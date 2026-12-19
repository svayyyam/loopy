import {createApp} from '../src/app.js';
import {localDirector} from '../src/model.js';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';

const live=process.argv.includes('--live');
const folder='artifacts/'+(live?'packing':'packing-offline');
mkdirSync(folder,{recursive:true});
const model=process.env.SPARK_MODEL||'gemma3:1b';
const calls=[];
let usage;
const generate=live?localDirector(model,u=>usage=u):async({input})=>{
  if(input.objective==='Simulate timeout')throw new DOMException('timeout','TimeoutError');
  const result={base:input.base,status:'propose',opening:'base',caption:'base',grade:'base'};
  if(!['Show what fits in the first second, keep my opening line, and make the captions easier to read.',
    'keep my original first shot, just make the captions bigger.','Could you give this a warmer feel?',
    'Make the opening punchier.'].some(text=>text.toLowerCase()===input.objective.toLowerCase()))result.status='no_change';
  else if(!input.observations.length)result.status='needs_input';
  else if(input.objective.includes('warm'))result.grade='Warm';
  else if(input.prior)result.caption='large';
  else Object.assign(result,{opening:'overhead_3',caption:'large'});
  return JSON.stringify(result);
};
async function directorModel(args){
  const start=Date.now();
  usage=null;
  let raw;
  try{raw=await generate(args);}
  catch(error){
    console.error({model,ms:Date.now()-start,error:error.name});
    throw error;
  }
  if(process.argv.includes('--interactive'))return raw;
  const row={model:live?'Ollama/'+model:'Offline test',ms:Date.now()-start,usage,output:JSON.parse(raw)};
  calls.push(row);
  console.log(row);
  writeFileSync(folder+'/decisions.json',JSON.stringify(calls,null,2));
  return raw;
}
directorModel.fixture=!live;
const {server,db}=createApp({directorModel});
const interactive=process.argv.includes('--interactive');
if(interactive&&live)throw Error('Interactive fixtures are offline only');
await new Promise(r=>server.listen(interactive?3013:0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const sha=data=>createHash('sha256').update(data).digest('hex');
if(interactive){
  console.log('Offline scripted fixture only · '+base+' · temporary accounts, cleared on exit');
  await new Promise(resolve=>process.once('SIGINT',resolve));
  server.close();db.close();
}else{
let browser;
try{
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage();
  page.setDefaultTimeout(live?180000:65000);
  page.on('response',r=>{if(r.url().includes('/api/reels'))console.log(r.status(),r.url());});
  page.on('pageerror',console.error);
  const signup=await page.request.post(base+'/api/register',{data:{name:'Fixture',email:'demo@example.test',role:'creator',password:'packing-demo-12345'}});
  const {csrf}=await signup.json();
  async function post(path,data){
    const response=await page.request.post(base+'/api/reels/'+path,{data,headers:{'X-CSRF-Token':csrf},timeout:180000});
    const row=await response.json();
    assert.ok(response.ok(),row.error);
    return row;
  }
  const get=async path=>{
    const response=await page.request.get(base+'/api/reels/'+path);
    assert.ok(response.ok());return response.body();
  };
  const open=async()=>{
    await page.goto(base);
    await page.locator('[data-agent=spark]').click();
    await page.locator('[data-reel]').click();
  };
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const ready=version=>page.getByText(new RegExp('Preview v'+version+' is ready')).waitFor();
  const rows=()=>db.prepare('SELECT id,version,caption,picture FROM reel_jobs ORDER BY rowid').all();
  const editor=page.locator('.spark-reel');
  const ask=async button=>{
    const [response]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/proposals')),click(button)]);
    const p=await response.json();
    console.log('validated',p.id,p.status,p.operations,p.message,p.error);
    assert.equal(p.state,'ready');
    return p;
  };
  await open();
  await click('Make packing demo');
  await page.getByText(/Your first cut is ready/).waitFor();
  async function caption(text,v){
    await editor.locator('[type=text]').fill(text);
    await click('Save caption');
    await ready(v);
  }
  await caption('Look what fits!',2);
  await click('Approve v2');
  await click('Export approved v2');
  await page.getByText('Download MP4').waitFor();
  const v2=rows()[1].id;
  const hashes=async()=>Promise.all(['preview','mp4','srt'].map(async k=>sha(await get(k+'/'+v2))));
  const pinned=await hashes();
  assert.equal(pinned[0],pinned[1]);
  await caption('Look what fits.',3);
  const v3=rows()[2].id;
  const p=await ask('Preview edit');
  await page.getByText('Proposed preview ready.').waitFor();
  await editor.screenshot({path:folder+'/editor.png'});
  for(const name of ['A · Original','B · Proposed']){
    await click(name);
    await click('Play first 3 seconds');
    await page.waitForFunction(()=>document.querySelector('.spark-reel video').currentTime>=2.98);
  }
  await editor.locator('textarea').fill('keep my original first shot, just make the captions bigger.');
  const q=await ask('Revise preview');
  assert.equal(q.prior,p.id);
  assert.equal(q.base,v3);
  const files={before:await get('preview/'+v3),after:await get('proposals/'+p.id+'/preview'),correction:await get('proposals/'+q.id+'/preview')};
  const audio=[];
  for(const [name,bytes] of Object.entries(files)){
    const file=folder+'/'+name+'.mp4';
    writeFileSync(file,bytes);
    const media=args=>execFileSync('ffmpeg',['-v','error','-i',file,...args],{maxBuffer:3000000});
    audio.push(sha(media(['-t','3','-vn','-f','s16le','pipe:1'])));
    media(['-ss','0.5','-frames:v','1','-y',folder+'/'+name+'.png']);
  }
  assert.equal(new Set(audio).size,1);
  console.log('Opening PCM SHA-256',audio);
  if(!live){
    await editor.locator('textarea').fill('Simulate timeout');
    await click('Revise preview');
    await page.getByText(/could not get a valid local model reply/).waitFor();
    assert.equal(await editor.locator('[data-apply]').count(),0);
    await editor.locator('video').evaluate(v=>v.play());
    await page.waitForFunction(()=>document.querySelector('.spark-reel video').currentTime>0.2);
    await editor.locator('textarea').fill('Show what fits in the first second, keep my opening line, and make the captions easier to read.');
    assert.equal((await ask('Preview edit')).id,p.id);
    await editor.locator('textarea').fill('keep my original first shot, just make the captions bigger.');
    assert.equal((await ask('Revise preview')).id,q.id);
  }
  await click('Apply');
  await ready(4);
  assert.equal((await post('apply',{proposal:q.id})).revision,rows()[3].id);
  await click('Undo edit');
  await ready(5);
  await open();
  await ready(5);
  await post('export',{revision:v2});
  assert.deepEqual(await hashes(),pinned);
  assert.equal(sha(await get('preview/'+rows()[4].id)),sha(files.before));
  console.log('chain',rows(),'v2 before and after',pinned);
  writeFileSync(folder+'/evidence.json',JSON.stringify({mode:live?'Ollama/'+model:'Offline test',chain:rows(),
    proposals:[p,q].map(({id,base,prior,operations,evidenceIds,receipt})=>({id,base,prior,operations,evidenceIds,receipt})),
    approvedV2:{before:pinned,after:await hashes()},openingPCM:audio},null,2));
  const other=await post('proposals',{base:rows()[4].id,instruction:'Could you give this a warmer feel?'});
  const cuts=[];
  for(const number of [1,2,3])cuts.push({asset:(await post('demo',{number})).asset});
  const mismatch=await post('cut',{cuts,caption:'No packing evidence',key:'control'});
  const unsupported=await post('proposals',{base:mismatch.id,instruction:'Add orchestral music.'});
  const missing=await post('proposals',{base:mismatch.id,instruction:'Make the opening punchier.'});
  console.log('Warm',other.operations,'unsupported',unsupported.message,'mismatch',missing.message);
  assert.equal(unsupported.status,'no_change');
  assert.ok(['needs_input','no_change'].includes(missing.status));
  assert.equal(other.operations[0].type,'grade');
  assert.deepEqual(p.operations.map(o=>o.type),['replaceOpening','captionScale']);
  assert.equal(p.operations[0].evidence,'overhead_3');
  assert.deepEqual(q.operations.map(o=>o.type),['captionScale']);
  assert.equal(rows().length,6);
  console.log('PASS',folder);
}finally{
  await browser?.close();
  await new Promise(r=>server.close(r));db.close();
}
}
