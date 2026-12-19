// A real creator session, real model and real renders. No customer database.
import {chromium} from 'playwright';
import {createApp} from '../src/app.js';
import {localDirector} from '../src/model.js';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const swapped=process.argv.includes('--swap');
const dir='artifacts/gemma/'+(swapped?'position-control':'browser');
mkdirSync(dir,{recursive:true});
const report={order:swapped?[1,3,2]:[1,2,3],calls:[],checks:{}};
const save=()=>writeFileSync(dir+'/results.json',JSON.stringify(report,null,2));
const sha=data=>createHash('sha256').update(data).digest('hex');
const directorModel=async args=>{
  const call={};
  const model=localDirector('gemma3:1b',usage=>call.usage=usage);
  const start=Date.now();
  const raw=await model(args);
  call.ms=Date.now()-start;
  call.answer=JSON.parse(raw);
  report.calls.push(call);save();
  return raw;
};
const {server,db}=createApp({directorModel});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:'chrome'});
try{
  const page=await browser.newPage();
  page.setDefaultTimeout(180000);
  const request=page.request;
  const register=await request.post(url+'/api/register',{data:{name:'Demo',email:'gemma@example.test',role:'creator',password:'local fixture password'}});
  const {csrf}=await register.json();
  async function post(path,data){
    const r=await request.post(url+'/api/reels/'+path,{data,headers:{'X-CSRF-Token':csrf},timeout:180000});
    const result=await r.json();
    assert.ok(r.ok(),result.error);
    return result;
  }
  async function get(path){
    const r=await request.get(url+'/api/reels/'+path);
    assert.ok(r.ok());
    return r.body();
  }
  const cuts=[];
  for(const number of report.order)cuts.push({asset:(await post('packing',{number})).asset});
  const v1=await post('cut',{cuts,key:'first',caption:'Look what fits.'});
  const v2=await post('cut',{base:v1.id,key:'approved',caption:'Look what fits!'});
  await post('approve',{revision:v2.id});await post('export',{revision:v2.id});
  const hashes=async()=>Promise.all(['preview','mp4','srt'].map(async kind=>sha(await get(kind+'/'+v2.id))));
  report.approvedBefore=await hashes();
  assert.equal(report.approvedBefore[0],report.approvedBefore[1]);
  const v3=await post('cut',{base:v2.id,key:'draft',caption:'Look what fits.'});
  const editor=page.locator('.spark-reel');
  const click=name=>editor.getByRole('button',{name,exact:true}).click();
  const open=async()=>{
    await page.goto(url);
    await page.locator('[data-agent=spark]').click();
    await page.locator('[data-reel]').click();
    await editor.locator('video').waitFor();
  };
  const ask=async(instruction,prior)=>{
    await editor.locator('textarea').fill(instruction);
    const [r]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/proposals')),click(prior?'Revise preview':'Preview edit')]);
    const p=await r.json();
    console.log(p.status,p.operations,p.error,p.message);
    return p;
  };
  const play=async()=>{
    await click('Play first 3 seconds');
    await page.waitForFunction(()=>document.querySelector('.spark-reel video').currentTime>=2.98);
  };
  const capture=async(p,label)=>{
    assert.equal(p.base,v3.id);
    assert.equal(p.state,'ready');
    await editor.locator('[data-apply]:enabled').waitFor();
    await editor.screenshot({path:dir+'/'+label+'.png'});
    await click('A · Original');await play();
    await click(p.simple?'B · Warm':'B · Proposed');await play();
    const bytes=await get('proposals/'+p.id+'/preview');
    writeFileSync(dir+'/'+label+'.mp4',bytes);
    const inspect=name=>{
      const file=dir+'/'+name+'.mp4';
      const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,duration,nb_frames,start_time','-of','json',file]));
      const pcm=execFileSync('ffmpeg',['-v','error','-i',file,'-t','3','-vn','-f','s16le','pipe:1']);
      assert.equal(pcm.length,576000);
      return {streams:probe.streams,pcm:sha(pcm)};
    };
    report[label]={id:p.id,prior:p.prior,base:p.base,operations:p.operations,...inspect(label)};
    const original=inspect('before');
    assert.deepEqual(report[label].streams,original.streams);
    assert.equal(report[label].pcm,original.pcm);
    report.original=original;save();
    return bytes;
  };
  const before=await get('preview/'+v3.id);
  writeFileSync(dir+'/before.mp4',before);
  await open();
  const compound='Show what fits in the first second, keep my opening line, and make the captions easier to read.';
  const follow='Keep the original first shot, just change the captions';
  let p=await ask(compound);
  report.compoundStatus={status:p.status,operations:p.operations};
  if(p.state!=='ready'){
    assert.equal(db.prepare('SELECT count(*) n FROM reel_proposals').get().n,0);
    assert.equal(await editor.locator('[data-apply]').count(),0);
    assert.deepEqual(await get('preview/'+v3.id),before);
    report.checks.rejectedWithNoPreview=true;
  }
  let label='compound';
  if(!p.operations?.some(o=>o.evidence?.startsWith('overhead_'))){
    // Separate directed playback check, never scored as a compound result.
    await open();
    label='directed';
    p=await ask('Start on the overhead view of the tee, wallet and water bottle. Keep the same voice and color.');
  }
  if(p.state==='ready'){
    await capture(p,label);
    const pair=dir+'/comparison.mp4';
    execFileSync('ffmpeg',['-v','error','-y','-i',dir+'/before.mp4','-i',dir+'/'+label+'.mp4',
      '-filter_complex','[0:v][1:v]hstack[v]','-map','[v]','-map','0:a','-c:v','libx264','-c:a','copy','-movflags','+faststart',pair]);
    const side=await browser.newPage();
    await side.goto(url);
    await side.route(url+'/comparison.mp4',r=>r.fulfill({path:pair,contentType:'video/mp4'}));
    await side.setContent('<video controls width="540" src="'+url+'/comparison.mp4"></video>');
    await side.locator('video').evaluate(v=>v.play());
    await side.waitForFunction(()=>document.querySelector('video').currentTime>=3);
    report.checks.sideBySide=true;
    await side.close();
    const q=await ask(follow,p);
    if(q.state==='ready'){
      assert.equal(q.prior,p.id);
      const corrected=await capture(q,'follow');
      const count=()=>db.prepare('SELECT count(*) n FROM reel_proposals').get().n;
      const n=count();
      const replay=await post('proposals',{base:v3.id,prior:p.id,instruction:follow});
      report.checks.replay=replay.id===q.id&&count()===n;
      if(q.operations.length===1&&q.operations[0].type==='captionScale'){
        await click('Apply');
        await editor.getByText(/Preview v4 is ready/).waitFor();
        const duplicate=await post('apply',{proposal:q.id});
        assert.deepEqual(await get('preview/'+duplicate.revision),corrected);
        assert.equal(db.prepare('SELECT count(*) n FROM reel_jobs').get().n,4);
        report.checks.duplicateApply=true;
        await click('Undo edit');
        await editor.getByText(/Preview v5 is ready/).waitFor();
        await open();
        const v5=db.prepare('SELECT id FROM reel_jobs WHERE version=5').get();
        assert.deepEqual(await get('preview/'+v5.id),before);
        report.checks.undo=true;
      }
    }
  }
  await post('export',{revision:v2.id});
  report.approvedAfter=await hashes();
  assert.deepEqual(report.approvedBefore,report.approvedAfter);
  report.checks.approval=db.prepare('SELECT selected,approved FROM reels').get();
  report.chain=db.prepare('SELECT id,version,parent,action FROM reel_jobs ORDER BY version').all();save();
  console.log(report.checks);
}finally{
  save();await browser.close();await new Promise(r=>server.close(r));db.close();
}
