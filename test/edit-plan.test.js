import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.js';

test('Offline director validates evidence and isolates late proposals from revisions',async t=>{
  const waiting=Promise.withResolvers(), release=Promise.withResolvers();
  let packet;
  async function directorModel({input}){
    packet=input;
    const reply={base:input.base,status:'propose',opening:'base',caption:'base',grade:'base'};
    switch(input.objective){
      case 'timeout':throw new DOMException('timeout','TimeoutError');
      case 'malformed':return 'not JSON';
      case 'unknown':reply.operations=[{type:'rewrite'}];break;
      case 'invent':reply.opening='invented_8';break;
      case 'bad range':reply.end=9000;break;
      case 'bad scale':reply.caption=300;break;
      case 'other base':reply.base='outside';break;
      case 'late':
        waiting.resolve();await release.promise;
        reply.grade='Warm';break;
      case 'just bigger captions':reply.caption='large';break;
      default:reply.opening='overhead_3';reply.caption='large';
    }
    return JSON.stringify(reply);
  }
  directorModel.fixture=true;
  const {server,db}=createApp({directorModel});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(async()=>{release.resolve();await new Promise(r=>server.close(r));db.close();});
  const url='http://127.0.0.1:'+server.address().port+'/api';
  async function user(name){
    const signup=await fetch(url+'/register',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name,email:name+'@example.test',role:'creator',password:'local fixture password'})});
    const {csrf}=await signup.json();
    const cookie=signup.headers.get('set-cookie').split(';')[0];
    return async(path,data,status=200)=>{
      const response=await fetch(url+'/reels'+(path?'/'+path:''),{method:data?'POST':'GET',
        headers:{cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify(data)});
      const result=response.headers.get('content-type').includes('json')?await response.json():Buffer.from(await response.arrayBuffer());
      assert.equal(response.status,status,result.error||path);
      return result;
    };
  }
  const a=await user('creator'),b=await user('stranger');
  const cuts=[];
  for(const number of [1,2,3])cuts.push({asset:(await a('packing',{number},201)).asset});
  const {id:base}=await a('cut',{cuts,key:'create',caption:'Look what fits.'},201);
  const ask=(instruction,status=200,prior)=>a('proposals',{base,instruction,prior},status);
  const before=await a('preview/'+base);
  for(const instruction of ['timeout','malformed'])await ask(instruction,503);
  for(const instruction of ['unknown','invent','bad scale','bad range','other base','keep my opening'])await ask(instruction,422);
  assert.deepEqual(await a('preview/'+base),before);
  assert.equal(db.prepare('SELECT count(*) n FROM reel_proposals').get().n,0);
  const slow=ask('late');
  await waiting.promise;
  const first=await ask('Get to the point faster');
  assert.equal(packet.transcript[0].text,'Look what fits.');
  assert.equal(packet.observations[2].provenance,'authored test fixture');
  assert.equal(first.planner,'Offline test');
  const media=await a('proposals/'+first.id+'/preview');
  assert.notDeepEqual(media,before);
  const correction=await ask('just bigger captions',200,first.id);
  assert.deepEqual(correction.operations.map(op=>op.type),['captionScale']);
  assert.equal(correction.prior,first.id);
  assert.equal(correction.base,base);
  const changed=await a('proposals/'+correction.id+'/preview');
  release.resolve();
  const late=await slow;
  assert.notEqual(late.id,correction.id);
  assert.deepEqual(await a('proposals/'+correction.id+'/preview'),changed);
  assert.equal((await a(''))[0].selected,1);
  for(const suffix of ['','/preview'])await b('proposals/'+first.id+suffix,undefined,404);
  await b('apply',{proposal:first.id},404);
  const applied=await a('apply',{proposal:first.id});
  assert.deepEqual(await a('preview/'+applied.revision),media);
  assert.deepEqual(await a('apply',{proposal:first.id}),applied);
  await a('apply',{proposal:correction.id},409);
  await a('apply',{proposal:late.id},409);
  const look=JSON.parse(db.prepare('SELECT picture FROM reel_jobs WHERE id=?').get(applied.revision).picture);
  assert.deepEqual(look,{scale:125,opening:{asset:cuts[2].asset,start:0,end:3000}});
  const undo=await a('undo',applied);
  assert.deepEqual(await a('preview/'+undo.revision),before);
  const short=await a('cut',{cuts:[cuts[0],cuts[1],{...cuts[2],end:600}],key:'short',caption:'No extra permissions'},201);
  await a('proposals',{base:short.id,instruction:'Use the overhead'},422);
  await a('proposals',{base:short.id,prior:correction.id,instruction:'Use the overhead'},409);
});
