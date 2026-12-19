import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRank,rankOpening} from '../src/visual-rank.js';
import {localDirector,qwenTag} from '../src/model.js';

const clips=[{asset:'first',start:0,end:3000},{asset:'second',start:100,end:3100,duration_ms:3100}];
const candidate={...clips[1],id:'A',frames:[{id:'1',ms:100},{id:'2',ms:3000}]};
const answer={candidate:'A',frames:['1','2']};
test('rank evidence must belong to one ordered, bounded visual window',()=>{
  assert.equal(validateRank(answer,[candidate],clips),candidate);
  for(const invalid of [
    {...answer,grade:'Warm'},{...answer,caption:'change'},{...answer,base:'stale'},
    {...answer,candidate:'B'},{...answer,frames:['2','1']},{...answer,frames:['1','1']},
    {...answer,frames:['1','unseen']},{...answer,candidate:'abstain'}
  ])assert.throws(()=>validateRank(invalid,[candidate],clips));
  for(const patch of [{end:3099},{end:3200},{asset:'foreign'},
    {frames:[{id:'1',ms:100},{id:'2',ms:3100}]}])
    assert.throws(()=>validateRank(answer,[{...candidate,...patch}],clips));
  assert.equal(validateRank({candidate:'abstain',frames:[]},[candidate],clips),null);
});
test('visual-only mode does not send protected requests to the model',async()=>{
  assert.equal(localDirector(),null);
  for(const objective of ['Keep my opening and make the captions bigger','Preserve my intro while getting to the point sooner',
    'Enlarge the subtitles without changing the first shot.','Go back to my first image. Keep only the larger lettering.']){
    const p=await rankOpening({objective,packet:{base:'test'},model:()=>assert.fail('unexpected call')});
    assert.deepEqual(p.operations,[]);
  }
});
test('Qwen adapter refuses remote model aliases before sending any images',async t=>{
  const stub=t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url,'http://127.0.0.1:11434/api/show');
    assert.equal(opts.redirect,'error');
    assert.deepEqual(JSON.parse(opts.body),{model:qwenTag});
    return Response.json({remote_host:'remote',remote_model:'wrong'});
  });
  await assert.rejects(localDirector(qwenTag)({signal:AbortSignal.timeout(500),images:['fixture']}),/unavailable/);
  assert.equal(stub.mock.calls.length,1);
});
