import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/app.js';

test('Spark keeps immutable private cuts and exports across restarts',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'spark-test-'));
  let app,url;
  async function start(){
    app=createApp({database:join(dir,'test.sqlite')});
    await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
    url='http://127.0.0.1:'+app.server.address().port+'/api';
  }
  async function stop(){
    await new Promise(r=>app.server.close(r));
    app.db.close();
  }
  await start();
  t.after(async()=>{await stop();rmSync(dir,{recursive:true,force:true});});
  async function account(name,role='creator'){
    const signup=await fetch(url+'/register',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name,email:name+'@example.test',role,password:'local test password'})});
    const {csrf}=await signup.json();
    const cookie=signup.headers.get('set-cookie').split(';')[0];
    return async(path,data,status=200,headers={})=>{
      const binary=Buffer.isBuffer(data);
      const r=await fetch(url+'/reels'+path,{method:data?'POST':'GET',
        headers:{cookie,'X-CSRF-Token':csrf,'Content-Type':binary?'video/mp4':'application/json',...headers},
        body:binary?data:data?JSON.stringify(data):undefined});
      const result=r.headers.get('content-type').includes('json')?await r.json():Buffer.from(await r.arrayBuffer());
      assert.equal(r.status,status,result.error||path);
      return result;
    };
  }
  const a=await account('one'),b=await account('two'),brand=await account('brand','brand');
  await brand('',null,403);
  await a('/demo',{number:1},403,{'X-CSRF-Token':'bad'});
  for(const data of [Buffer.alloc(0),Buffer.from('bad media')]){
    assert.match((await a('/assets',data,422)).error,/Cannot read/);
  }
  const cuts=[];
  for(const number of [1,2,3]){
    const {asset}=await a('/demo',{number},201);
    const bytes=await a('/assets/'+asset);
    assert.equal((await a('/assets',bytes,201,{'Content-Disposition':'attachment; filename="$(echo bad).mp4"'})).asset,asset);
    cuts.push({asset});
  }
  const first={key:'first',cuts,caption:'$(echo literal) & test'};
  await b('/cut',first,404);
  await a('/cut',{...first,cuts:[{},...cuts.slice(1)]},400);
  await a('/cut',{...first,cuts:[{asset:'missing'},...cuts.slice(1)]},404);
  for(const range of [{start:-1},{end:2500},{end:0},{start:500,end:400}]){
    await a('/cut',{...first,cuts:[{...cuts[0],...range},...cuts.slice(1)]},400);
  }
  const [v1,replay]=await Promise.all([a('/cut',first,201),a('/cut',first)]);
  assert.equal(v1.id,replay.id);
  assert.deepEqual(await a('/cut',first),v1);
  await a('/cut',{...first,caption:'different'},409);
  assert.equal((await a(''))[0].jobs.length,1);
  const edit={key:'second',base:v1.id,caption:'Keep this'};
  const v2=await a('/cut',edit,201);
  await a('/cut',{...edit,key:'stale'},409);
  await a('/approve',{revision:v1.id},409);
  const approval={revision:v2.id};
  await a('/export',approval,409);
  await a('/approve',approval);
  const v3=await a('/cut',{key:'third',base:v2.id,caption:'Later'},201);
  await a('/export',{revision:v3.id},409);
  await a('/export',approval);
  await a('/export',approval);
  assert.equal(app.db.prepare('SELECT count(*) n FROM reel_exports').get().n,1);
  await stop();
  await start();
  const [reel]=await a('');
  assert.equal(reel.selected,3);
  assert.equal(reel.approved,2);
  assert.deepEqual(await a('/cut',edit),v2);
  const preview=await a('/preview/'+v2.id);
  assert.deepEqual(await a('/mp4/'+v2.id),preview);
  assert.deepEqual(await a('/preview/'+v2.id,null,206,{Range:'bytes=0-1'}),preview.subarray(0,2));
  assert.match(String(await a('/srt/'+v2.id)),/Keep this/);
  await a('/mp4/'+v3.id,null,404);
  assert.deepEqual(await b(''),[]);
  for(const path of ['/assets/'+cuts[0].asset,'/preview/'+v2.id,'/mp4/'+v2.id,'/srt/'+v2.id]){
    await b(path,null,404);
    assert.equal((await fetch(url+'/reels'+path)).status,401);
  }
  await b('/cut',edit,404);
  await b('/approve',approval,404);
  await b('/export',approval,404);

  const ask={base:v3.id,instruction:'Make it warmer and keep my opening line.'};
  const p=await a('/proposals',ask);
  const inputs=JSON.parse(p.inputs);
  assert.deepEqual(inputs.cuts,JSON.parse(v3.cuts));
  assert.equal(inputs.base,v3.id);
  assert.equal((await a('/proposals',{...ask,instruction:'Make it warmer'})).id,p.id);
  const proposal={proposal:p.id};
  const [firstApply,secondApply]=await Promise.all([a('/apply',proposal),a('/apply',proposal)]);
  assert.deepEqual(firstApply,secondApply);
  await stop();
  await start();
  assert.deepEqual(await a('/apply',proposal),firstApply);
  assert.deepEqual(await a('/preview/'+firstApply.revision),await a('/proposals/'+p.id+'/preview'));
  await a('/undo',firstApply);
  const [restored]=await a('');
  assert.equal(restored.selected,5);
  assert.equal(restored.approved,2);
  assert.equal(restored.jobs.length,5);
  assert.deepEqual(await a('/preview/'+restored.jobs[0].id),await a('/preview/'+v3.id));
  assert.deepEqual(await a('/mp4/'+v2.id),preview);
  const next={...ask,base:restored.jobs[0].id};
  const later=await a('/proposals',next);
  assert.notEqual(later.id,p.id);
  app.db.prepare('DELETE FROM reel_assets WHERE id=?').run(cuts[0].asset);
  await a('/apply',{proposal:later.id},422);
  await a('/proposals',next,422);
  assert.equal((await a(''))[0].selected,5);
});
