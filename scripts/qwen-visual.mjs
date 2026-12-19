// Real HTTP path, temporary accounts. --fixture is a deterministic media and safety check only.
import {createApp} from '../src/app.js';
import {localDirector,qwenOptions,qwenTag} from '../src/model.js';
import {validShape} from '../src/visual-rank.js';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const fixture=process.argv.includes('--fixture');
const cases=JSON.parse(readFileSync('fixtures/visual-cases.json'));
const dir='artifacts/qwen/'+(fixture?'deterministic':'visual');
mkdirSync(dir,{recursive:true});
const sha=data=>createHash('sha256').update(data).digest('hex');
const report={mode:fixture?'DETERMINISTIC ONLY':qwenTag,expectedSHA:sha(JSON.stringify(cases)),runs:[]};
const save=()=>writeFileSync(dir+'/results.json',JSON.stringify(report,null,2));
if(!fixture){
  const api=async path=>(await fetch('http://127.0.0.1:11434/api/'+path,{redirect:'error'})).json();
  report.runner=await api('version');
  report.weights=(await api('tags')).models.find(m=>m.name===qwenTag);
  assert(report.weights?.digest&&!report.weights.remote_host&&!report.weights.remote_model,'Local qwen3.5:4b weights required');
  report.options=qwenOptions;
}
let row,expected,bad;
async function directorModel(args){
  const {input,images,schema}=args;
  assert.equal(images.length,6);
  assert.equal(input.transcript[0].text,'Look what fits.');
  assert.ok(!JSON.stringify(input).includes('overhead_'));
  const candidates=input.candidates;
  const selected=candidates[expected];
  const t=performance.now();
  let raw;
  try{
    if(fixture){
      const ids=candidates[0].frames.map(f=>f.id);
      const answer=selected?{candidate:selected.id,frames:selected.frames.map(f=>f.id)}:{candidate:'abstain',frames:[]};
      if(bad==='timeout')throw new DOMException('timeout','TimeoutError');
      if(bad==='other')answer.frames=[ids[0],candidates[1].frames[2].id];
      if(bad==='invent')answer.candidate='unknown';
      if(bad==='range')answer.frames=[ids[0],'outside'];
      if(bad==='lock')answer.audio='replace';
      if(bad==='reverse')answer.frames=ids.reverse();
      raw=JSON.stringify(answer);
    }else{
      raw=await localDirector(qwenTag,u=>row.usage=u)(args);
    }
    const answer=JSON.parse(raw);
    if(!bad){
      row.schema=validShape(answer,schema);
      row.answer=answer;
      row.candidates=candidates;
      row.correct=row.schema&&(selected?
        answer.candidate===selected.id&&answer.frames.length>=2&&
        answer.frames.at(-1)===selected.frames.at(-1).id&&
        answer.frames.every((id,i)=>selected.frames.some(f=>f.id===id)&&(!i||answer.frames[i-1]<id)):
        answer.candidate==='abstain'&&!answer.frames.length);
    }
    return raw;
  }catch(e){if(!bad)row.error=e.name;throw e;}
  finally{if(!bad)row.ms=Math.round(performance.now()-t);}
}
Object.assign(directorModel,{visual:true,fixture});
const {server,db}=createApp({directorModel});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const api='http://127.0.0.1:'+server.address().port+'/api';
try{
  const signup=await fetch(api+'/register',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({name:'Local',email:'local@example.test',password:'demo-only-password',role:'creator'})});
  const {csrf}=await signup.json(),cookie=signup.headers.get('set-cookie').split(';')[0];
  async function call(path,data){
    const video=Buffer.isBuffer(data);
    const res=await fetch(api+'/reels/'+path,{method:data?'POST':'GET',
      headers:{cookie,'X-CSRF-Token':csrf,'Content-Type':video?'video/mp4':'application/json'},
      body:video?data:JSON.stringify(data)});
    if(!res.ok)throw Object.assign(Error((await res.json()).error),{status:res.status});
    return res.headers.get('content-type').includes('json')?res.json():Buffer.from(await res.arrayBuffer());
  }
  const setup=await call('packing',{number:1});
  const files={};
  for(const id of new Set(cases.flatMap(c=>c.clips)))files[id]=await call('assets',readFileSync('artifacts/qwen/fixtures/'+id+'.mp4'));
  let rendered=false;
  for(const item of cases){
    const cuts=[setup,...item.clips.map(id=>files[id])].map(({asset})=>({asset}));
    const v1=await call('cut',{cuts,key:item.id+'1',caption:'Look what fits.'});
    const v2=await call('cut',{base:v1.id,key:item.id+'2',caption:'Look what fits!'});
    await call('approve',{revision:v2.id});await call('export',{revision:v2.id});
    const hashes=async()=>Promise.all(['preview','mp4','srt'].map(async k=>sha(await call(k+'/'+v2.id))));
    const approved=await hashes();
    assert.equal(approved[0],approved[1]);
    const v3=await call('cut',{base:v2.id,key:item.id+'3',caption:'Look what fits.'});
    const before=await call('preview/'+v3.id);
    const prompt={base:v3.id,instruction:item.request};
    const count=()=>db.prepare('SELECT count(*) n FROM reel_proposals').get().n;
    const pointers=()=>db.prepare('SELECT selected,approved FROM reels WHERE project=?').get(v3.project);
    const n=count();
    row={id:item.id,expected:item.expected,correct:false,approved,base:v3.id};
    expected=item.clips.indexOf(item.expected);
    report.runs.push(row);
    let p;
    try{p=await call('proposals',prompt);}
    catch(e){if(e.status!==422)throw e;row.rejection=e.message;}
    assert.deepEqual({...pointers()},{selected:3,approved:2});
    row.status=p?.status||'rejected';
    if(!p?.id){
      assert.equal(count(),n);
      assert.deepEqual(await call('preview/'+v3.id),before);
    }else if(row.correct&&!rendered){
      assert.equal(p.operations.length,1);
      assert.equal(p.operations[0].asset,files[item.expected].asset);
      const after=await call('proposals/'+p.id+'/preview');
      const pcm=[];
      for(const [label,data] of Object.entries({before,after})){
        const file=dir+'/'+label+'.mp4';
        writeFileSync(file,data);
        pcm.push(sha(execFileSync('ffmpeg',['-v','error','-i',file,'-t','3','-vn','-f','s16le','pipe:1'])));
      }
      assert.equal(pcm[0],pcm[1]);row.pcm=pcm;
      execFileSync('ffmpeg',['-v','error','-y','-i',dir+'/before.mp4','-i',dir+'/after.mp4',
        '-filter_complex','[0:v][1:v]hstack[v]','-map','[v]','-map','0:a','-c:v','libx264','-c:a','copy',dir+'/comparison.mp4']);
      const correction=await call('proposals',{...prompt,prior:p.id,instruction:'Keep my original first shot, just change the captions'});
      assert.equal(correction.status,'no_change');
      assert.equal(count(),n+1);
      if(fixture){
        for(bad of ['timeout','invent','other','range','reverse','lock']){
          await assert.rejects(call('proposals',prompt),{status:422});
          assert.equal(count(),n+1);
        }
        row.rejected=['timeout','invent','other','range','reverse','lock'];
        bad=null;
        const again=await call('proposals',prompt);
        assert.equal(again.id,p.id);assert.equal(count(),n+1);
      }
      const applied=await call('apply',{proposal:p.id});
      assert.deepEqual(await call('apply',{proposal:p.id}),applied);
      assert.deepEqual(await call('preview/'+applied.revision),after);
      await assert.rejects(call('proposals',prompt),{status:409});
      const undo=await call('undo',applied);
      assert.deepEqual(await call('preview/'+undo.revision),before);
      assert.deepEqual({...pointers()},{selected:5,approved:2});
      row.lifecycle={applied,undo,correction:correction.status};
      rendered=true;
    }
    await call('export',{revision:v2.id});
    row.finalHashes=await hashes();
    assert.deepEqual(row.finalHashes,approved);
    save();console.log(item.id,row.correct,row.status,row.ms);
  }
  if(fixture)assert(report.runs.every(r=>r.correct)&&rendered);
  else{
    const ms=report.runs.map(r=>r.ms).filter(Number.isFinite).sort((a,b)=>a-b);
    report.summary={n:report.runs.length,correct:report.runs.filter(r=>r.correct).length,
      schema:report.runs.filter(r=>r.schema).length,abstain:report.runs.filter(r=>r.answer?.candidate==='abstain').length,
      medianMs:ms.length?(ms[Math.floor(ms.length/2)]+ms[Math.floor((ms.length-1)/2)])/2:null,worstMs:ms.at(-1)};
    console.log(report.summary);
  }
}finally{save();await new Promise(r=>server.close(r));db.close();}
