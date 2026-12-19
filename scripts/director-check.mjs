import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';

const hash=data=>createHash('sha256').update(data).digest('hex');
const instruction='Make it warmer and keep my opening line.';
function opening(name,bytes){
  const file='artifacts/reel/'+name+'.mp4';
  writeFileSync(file,bytes);
  const decode=args=>execFileSync('ffmpeg',['-v','error','-i',file,'-t','3',...args,'pipe:1']);
  const audio=decode(['-vn','-f','s16le']);
  assert.equal(audio.length,3*48000*4);
  const frames=decode(['-an','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo']);
  const mean=offset=>frames.filter((_,i)=>i%3===offset).reduce((a,b)=>a+b,0)/(frames.length/3);
  return {audio:hash(audio),frames:frames.length/3,red:mean(0),blue:mean(2)};
}

export async function checkDirector({page,base,db,open,click,edit,play}){
  const api=page.request;
  const url=base+'/api/reels';
  const {csrf}=await (await api.get(base+'/api/me')).json();
  const post=async(path,data,expected=200)=>{
    const response=await api.post(url+path,{data,headers:{'X-CSRF-Token':csrf}});
    assert.equal(response.status(),expected,await response.text());
    return response.json();
  };
  const bytes=async path=>{
    const response=await api.get(url+path);
    assert.equal(response.status(),200);
    return response.body();
  };
  const rows=()=>db.prepare('SELECT * FROM reel_jobs ORDER BY rowid').all();
  const [,v2,v3]=rows();
  const pointers=()=>db.prepare('SELECT selected,approved FROM reels WHERE project=?').get(v3.project);
  const original=async()=>{
    const preview=hash(await bytes('/preview/'+v2.id));
    const mp4=hash(await bytes('/mp4/'+v2.id));
    const srt=hash(await bytes('/srt/'+v2.id));
    assert.equal(preview,mp4);
    assert.equal(mp4,hash(readFileSync('artifacts/reel/spark-v2.mp4')));
    assert.equal(srt,hash(readFileSync('artifacts/reel/spark-v2.srt')));
    return {preview,mp4,srt};
  };
  const before=await original();
  const ask={base:v3.id,instruction};
  await post('/proposals',{...ask,caption:'overwrite'},400);
  await post('/proposals',{...ask,operations:[{type:'audio'}]},400);
  await page.locator('.spark-reel input[type=search]').fill('Make the audio louder');
  await click('Preview edit');
  await page.getByText(/Only Warm is supported/).waitFor();
  await page.locator('.spark-reel input[type=search]').fill(instruction);
  const path=process.env.PATH;
  try{
    process.env.PATH='/nonexistent';
    await click('Preview edit');
    await page.getByText(/Warm preview failed/).waitFor();
  }finally{process.env.PATH=path;}
  const failed=db.prepare('SELECT id,state FROM reel_proposals').get();
  assert.equal(failed.state,'failed');
  assert.equal(await page.locator('[data-apply]').count(),0);
  await post('/apply',{proposal:failed.id},409);
  await play();
  const preview=async()=>{
    await click('Preview edit');
    await page.getByText('Warm preview ready.').waitFor();
  };
  await preview();
  await page.locator('.spark-reel').screenshot({path:'artifacts/reel/diff.png'});
  await click('A · Original');
  await page.getByText(/Original ready/).waitFor();
  const playOpening=async()=>{
    await click('Play first 3 seconds');
    await page.waitForFunction(()=>document.querySelector('.spark-reel video').currentTime>=2.95);
  };
  await playOpening();
  await click('B · Warm');
  await page.getByText('Warm preview ready.').waitFor();
  await playOpening();
  const p=await post('/proposals',ask);
  assert.equal(p.id,failed.id);
  assert.equal(db.prepare('SELECT count(*) n FROM reel_proposals').get().n,1);
  const warm=await bytes('/proposals/'+p.id+'/preview');
  const a=opening('neutral',v3.mp4),b=opening('warm',warm);
  console.log('Opening',a,b);
  assert.equal(a.audio,b.audio);
  assert.equal(a.frames,b.frames);
  assert.ok(b.red>a.red+5&&b.blue<a.blue-5);
  await click('Keep original');
  await page.getByText(/Preview v3 is ready/).waitFor();
  assert.deepEqual({...pointers()},{selected:3,approved:2});
  assert.equal(rows().length,3);
  await preview();
  await click('Apply');
  await page.getByText(/Preview v4 is ready/).waitFor();
  const v4=rows()[3];
  assert.equal(v4.parent,v3.id);
  assert.equal(v4.grade,'Warm');
  assert.equal(hash(v4.mp4),hash(warm));
  for(const key of ['cuts','caption','srt'])assert.equal(v4[key],v3[key]);
  console.log(v4.srt);
  assert.equal((await post('/apply',{proposal:p.id})).revision,v4.id);
  assert.equal(rows().length,4);
  await click('Undo Warm');
  await page.getByText(/Preview v5 is ready/).waitFor();
  const v5=rows()[4];
  assert.equal(v5.parent,v4.id);
  for(const key of ['cuts','caption','srt','grade'])assert.equal(v5[key],v3[key]);
  assert.equal(hash(v5.mp4),hash(v3.mp4));
  await open();
  await page.getByText(/Preview v5 is ready/).waitFor();
  await post('/export',{revision:v2.id});
  const after=await original();
  assert.deepEqual(before,after);
  assert.deepEqual({...pointers()},{selected:5,approved:2});
  console.log('Approved v2 SHA-256',before,after);
  const outsider=await page.context().browser().newContext();
  try{
    const signup=await outsider.request.post(base+'/api/register',{data:{name:'Other',email:'other@example.test',password:'fixture other password',role:'creator'}});
    const other=(await signup.json()).csrf;
    for(const route of ['/proposals/'+p.id,'/proposals/'+p.id+'/preview','/preview/'+v4.id,'/mp4/'+v2.id,'/srt/'+v2.id]){
      assert.equal((await outsider.request.get(url+route)).status(),404);
    }
    for(const [route,data] of [['/apply',{proposal:p.id}],['/undo',{revision:v4.id}],['/proposals',ask]]){
      assert.equal((await outsider.request.post(url+route,{data,headers:{'X-CSRF-Token':other}})).status(),404);
    }
  }finally{await outsider.close();}

  // Separate project to exercise the exact v3 race without disturbing the proof above.
  let head=await post('/cut',{key:'race1',caption:'Race one',cuts:JSON.parse(v3.cuts)},201);
  for(const i of [2,3])head=await post('/cut',{key:'race'+i,caption:'Race '+i,base:head.id},201);
  await open();
  await page.getByText(/Preview v3 is ready/).waitFor();
  await preview();
  const tab=await page.context().newPage();
  async function advance(text,version){
    await tab.goto(base);
    await tab.locator('[data-agent=spark]').click();
    await tab.locator('[data-reel]').click();
    await tab.locator('.spark-reel input[type=text]').fill(text);
    await tab.locator('[data-save]').click();
    await tab.getByText(new RegExp('Preview v'+version+' is ready')).waitFor();
  }
  await advance('Other tab',4);
  const changes=()=>db.prepare('SELECT total_changes() n').get().n;
  const mark=changes();
  await click('Apply');
  await page.getByText(/The draft changed/).waitFor();
  assert.equal(changes(),mark);
  await click('Generate Warm on latest draft');
  await page.getByText('Warm preview ready.').waitFor();
  await click('Apply');
  await page.getByText(/Preview v5 is ready/).waitFor();
  await advance('Keep my newer edit',6);
  const last=changes();
  await click('Undo Warm');
  await page.getByText(/A newer edit prevents/).waitFor();
  assert.equal(changes(),last);
  await click('Inspect original v4');
  await page.getByText(/Original v4 · Other tab/).waitFor();
  assert.equal(rows().at(-1).caption,'Keep my newer edit');
  assert.equal(rows().at(-1).grade,'Warm');
  await tab.close();
  console.log('PASS A/B, failure recovery, private proposals, replay, stale apply and stale undo with zero writes');
}
