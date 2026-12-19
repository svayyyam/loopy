import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.js';

async function fixture(t, options={}) {
  const app=createApp(options);
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${app.server.address().port}`;
  t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));app.db.close();});
  function client() {
    let cookie='',csrf='';
    return async(path,method='GET',body)=>{
      const r=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',Cookie:cookie,'X-CSRF-Token':csrf},...(body?{body:JSON.stringify(body)}:{})});
      const value=await r.json();
      if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
      if(value.csrf)csrf=value.csrf;
      return{status:r.status,value};
    };
  }
  const register=async(name,role='creator')=>{const c=client();const r=await c('/register','POST',{name,email:`${name}@example.test`,password:'a long test password',role});assert.equal(r.status,200);return {c,user:r.value.user};};
  return{...app,client,register};
}
async function completed(c,agent) {
  for(let i=0;i<100;i++){
    const runs=(await c(`/agents/${agent}/runs`)).value;
    if(runs.at(-1)?.state!=='running')return runs.at(-1);
    await new Promise(r=>setTimeout(r,10));
  }
  throw new Error('Run did not finish');
}

test('Spark persists one reply per request and isolates selected context',async t=>{
  const calls=[];
  const firstReply=Promise.withResolvers();
  const {register}=await fixture(t,{model:async input=>{calls.push(input);await firstReply.promise;return 'A thoughtful, editable reply';}});
  const {c:a}=await register('agent-a'),{c:b}=await register('agent-b');
  const p=(await a('/projects','POST',{title:'Selected',topic:'Lunch',language:'English'})).value;
  const privateProject=(await a('/projects','POST',{title:'Unselected secret',topic:'SECRET_OTHER',language:'English'})).value;
  await a('/agents/preferences','PUT',{content:'Short Hindi videos'});
  const body={agent:'spark',prompt:'Improve the hook',request_key:'request-0001',context_refs:[{kind:'project',id:p.id}]};
  const first=await a('/agents/runs','POST',body);
  assert.equal(first.status,202);
  const duplicate=await a('/agents/runs','POST',body);assert.equal(duplicate.value.id,first.value.id);
  assert.equal((await a('/agents/runs','POST',{...body,request_key:'request-0002'})).status,409);
  assert.equal((await b('/agents/runs','POST',{...body,request_key:'foreign-0001'})).status,404);
  firstReply.resolve();
  await completed(a,'spark');
  assert.equal((await a('/agents/runs','POST',{...body,agent:'kin',request_key:'request-0003'})).status,202);
  await completed(a,'kin');
  const run=await completed(a,'spark');
  assert.equal(run.state,'completed');assert.deepEqual(run.consultations,[]);
  assert.equal(calls.length,2);
  assert.equal((await b('/agents/spark/runs')).value.length,0);
  assert.ok(calls.every(call=>call.input.preferences==='Short Hindi videos'));
  assert.ok(!JSON.stringify(calls).includes(privateProject.topic));
  const exportData=(await a('/export')).value;assert.equal(exportData.agent_conversations.length,2);
});

test('model errors and deadlines settle runs and allow explicit retry',async t=>{
  const {register}=await fixture(t,{runTimeoutMs:25,model:()=>new Promise(()=>{})});
  const {c}=await register('timeout');
  const body={prompt:'Teach me',request_key:'timeout-0001',context_refs:[]};
  await c('/agents/runs','POST',body);
  const run=await completed(c,'spark');assert.equal(run.state,'failed');assert.ok(run.error.includes('retry'));
  assert.equal((await c('/agents/runs','POST',{...body,request_key:'timeout-0002'})).status,202);
  await completed(c,'spark');
});

test('invited registration and agreement guidance respect the acceptance boundary',async t=>{
  const {client,register}=await fixture(t,{invitedEmails:['creator@example.test','brand@example.test']});
  assert.equal((await client()('/register','POST',{name:'Other',email:'other@example.test',password:'a long test password',role:'creator'})).status,403);
  const {c:creator,user}=await register('creator'),{c:brand}=await register('brand','brand');
  await creator('/profile','PUT',{name:'Creator',language:'English',category:'Food',city:'Jaipur',bio:'Food creator',private_notes:'',is_public:true,analytics_consent:false});
  const camp=(await brand('/campaigns','POST',{title:'Brief',brief:'PRIVATE_FULL_GUIDANCE',goal:'PRIVATE_GOAL',deadline:'2027-05-01',budget:100})).value;
  const agreement=(await brand('/agreements','POST',{campaign_id:camp.id,creator:user.id,fee:20,currency:'INR',deliverables:'A reel',rights:'Organic use',revisions:1,deadline:'2027-05-01'})).value;
  assert.ok(!JSON.stringify((await creator('/campaigns')).value).includes('PRIVATE_'));
  assert.equal((await creator(`/agreements/${agreement.id}/guidance`)).status,409);
  await brand(`/agreements/${agreement.id}/accept`,'POST',{});
  assert.equal((await brand(`/agreements/${agreement.id}/guidance`,'PUT',{content:'Full checklist'})).status,409);
  await creator(`/agreements/${agreement.id}/accept`,'POST',{});
  assert.equal((await brand(`/agreements/${agreement.id}/guidance`,'PUT',{content:'Full checklist'})).status,200);
  assert.equal((await creator(`/agreements/${agreement.id}/guidance`)).value.content,'Full checklist');
  assert.equal((await creator(`/agreements/${agreement.id}/guidance`,'PUT',{content:'Change'})).status,403);
});

test('Spark continues saved Cue turns and keeps draft fields separate from coaching', async t => {
  const calls = [];
  const {register,db} = await fixture(t,{model:async call=>{
    calls.push(call);
    return JSON.stringify({reply:'Put the result first.',draft:{hook:'Three lunches from one pantry.',script:'Show the results.',caption:'Prep with me.'}});
  }});
  const {c,user} = await register('legacy-chat');
  const other = await register('different-owner');
  const project = (await c('/projects','POST',{title:'Pantry',topic:'Local recipes',language:'English'})).value;
  const refs = [{kind:'project',id:project.id}];
  const timestamp = new Date(Date.now()-2*86400000).toISOString();
  db.prepare(`INSERT INTO agent_runs(id,owner,agent,request_key,prompt,context_refs,state,response,consultations,created_at,updated_at)
    VALUES(?,?,'cue',?,?,?,'completed',?,?,?,?)`).run(
    'legacy-cue-turn',user.id,'legacy-chat-001','Review my pantry Reel',JSON.stringify(refs),'Try showing the result first.',
    '[{"agent":"spark","response":"Show the lunches."}]',timestamp,timestamp
  );
  assert.equal((await c('/agents')).value.agent,'spark');
  const [legacy] = (await c('/agents/spark/runs')).value;
  assert.equal(legacy.agent,'cue');
  assert.deepEqual(legacy.context_refs,refs);
  assert.equal(legacy.consultations[0].agent,'spark');
  const more = db.prepare(`INSERT INTO agent_runs(id,owner,agent,request_key,prompt,context_refs,state,response,created_at,updated_at)
    VALUES(?,?,'spark',?,'Another message','[]','completed','Another response',?,?)`);
  for (let i=0;i<80;i++) more.run('turn-'+i,user.id,'more-turn-'+i,timestamp,timestamp);
  const latest = (await c('/agents/runs')).value;
  assert.equal(latest.length,80);
  assert.ok(!latest.some(run=>run.id===legacy.id));
  const earlier = (await c('/agents/runs?before='+latest[0].position)).value;
  assert.equal(earlier[0].id,legacy.id);
  const request = {prompt:'Rewrite the hook and explain why',reply_to:legacy.id,request_key:'legacy-chat-002'};
  assert.equal((await other.c('/agents/runs','POST',request)).status,404);
  const started = (await c('/agents/runs','POST',request)).value;
  assert.equal(started.agent,'spark');
  assert.deepEqual(started.context_refs,refs);
  const result = await completed(c,'spark');
  assert.equal(result.reply_to,legacy.id);
  assert.equal(result.response,'Put the result first.');
  assert.equal(result.draft.hook,'Three lunches from one pantry.');
  assert.match(calls[0].system,/practical exercise or experiment/);
  assert.equal(calls[0].input.recent_conversation[0].answer,legacy.response);
  assert.equal(calls[0].input.selected[0].record.title,'Pantry');
  assert.equal((await c('/agents/runs','POST',request)).value.id,started.id);
  const duplicateCue = await c('/agents/runs','POST',{agent:'cue',prompt:legacy.prompt,request_key:'legacy-chat-001',context_refs:refs});
  assert.equal(duplicateCue.value.id,legacy.id);
  assert.equal((await c('/agents/cue/runs')).value.length,1);
  assert.deepEqual((await other.c('/agents/runs')).value,[]);
});

test('Kin serves brands and only supplies public creators to the model', async t => {
  const calls=[];
  const {register}=await fixture(t,{model:async call=>{
    calls.push(call);
    return JSON.stringify({reply:'This creator covers food.',draft:{title:'Lunch series',brief:'Three budget lunches',invitation:'Want to discuss the series?',recipient:call.input.candidates[0].id,guidance:'Too early'}});
  }});
  const {c:brand}=await register('kin-brand','brand');
  const {c:creator,user}=await register('kin-public');
  await register('kin-private');
  await creator('/profile','PUT',{name:'Food creator',language:'English',category:'Food',city:'Jaipur',bio:'Budget lunches',private_notes:'',is_public:true,analytics_consent:false});
  assert.equal((await brand('/agents')).value.agent,'kin');
  const body={prompt:'Find creators for a lunch series',request_key:'brand-kin-01',context_refs:[]};
  assert.equal((await brand('/agents/runs','POST',body)).value.agent,'kin');
  const result=await completed(brand,'kin');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].input.candidates.map(c=>c.id),[user.id]);
  assert.equal(result.draft.recipient,user.id);
  assert.equal(result.draft.guidance,undefined);
  assert.deepEqual((await creator('/interests')).value,[]);
});

test('Kin matches opted-in brands, shares only open public summaries and preserves a pitch for review',async t=>{
  let input;
  const {register}=await fixture(t,{model:async call=>{
    input=call.input;
    return JSON.stringify({reply:'Review your pitch.',draft:{invitation:'I can film this.',recipient:'invalid'}});
  }});
  const {c:creator}=await register('pitcher');
  const {c:brand}=await register('tea','brand');
  const {c:other}=await register('other','brand');
  const profile={language:'English',category:'Food',city:'Jaipur',bio:'',private_notes:'private notes',is_public:true,analytics_consent:false};
  const campaign={title:'Tea',brief:'private brief',goal:'private goal',budget:23001,deadline:'2099-01-01'};
  const {id}=(await brand('/campaigns','POST',campaign)).value;
  const path='/campaigns/'+id+'/listing',body={listing:'Film a tea ritual'};
  assert.equal((await brand(path,'PUT',body)).status,409);
  await creator('/profile','PUT',{...profile,name:'Pitcher',is_public:false});
  await brand('/profile','PUT',{...profile,name:'Tea'});
  await other('/profile','PUT',{...profile,name:'Alpha',city:'Mumbai'});
  assert.equal((await other(path,'PUT',body)).status,404);
  assert.equal((await creator(path,'PUT',body)).status,403);
  assert.equal((await brand('/opportunities')).status,403);
  const expired=(await brand('/campaigns','POST',{...campaign,deadline:'2000-01-01'})).value;
  assert.equal((await brand('/campaigns/'+expired.id+'/listing','PUT',body)).status,400);
  assert.deepEqual((await creator('/opportunities')).value[0].listings,[]);
  assert.equal((await brand(path,'PUT',body)).status,200);
  const rows=(await creator('/opportunities')).value;
  assert.equal(rows[0].name,'Tea');
  assert.deepEqual(rows[0].matches,['category','city','language']);
  assert.deepEqual(rows[0].listings,[{title:'Tea',deadline:'2099-01-01T00:00:00.000Z',...body}]);
  assert.doesNotMatch(JSON.stringify(rows),/private|23001/);
  await creator('/agents/runs','POST',{agent:'kin',prompt:'Draft a pitch',request_key:'creator-pitch-01',context_refs:[]});
  assert.deepEqual((await completed(creator,'kin')).draft,{invitation:'I can film this.'});
  assert.deepEqual(input.candidates,rows);
  assert.deepEqual((await brand('/interests')).value,[]);
  await brand(path,'PUT',{listing:''});
  assert.deepEqual((await creator('/opportunities')).value[0].listings,[]);
});

test('brand Spark provides an editable resource kit',async t=>{
  const {register}=await fixture(t,{model:async()=>JSON.stringify({reply:'Review the kit.',draft:{resources:'Demo and caption'}})});
  const {c}=await register('kit','brand');
  await c('/agents/runs','POST',{agent:'spark',prompt:'Prepare resources',request_key:'product-kit-01',context_refs:[]});
  assert.deepEqual((await completed(c,'spark')).draft,{resources:'Demo and caption'});
});

test('Loops coalesce saves, read fresh owner data and leave reviewable drafts',async t=>{
  const calls=[];
  const {loops,register,db}=await fixture(t,{model:async ({input})=>{
    calls.push(input);
    return input.answer?'{"check":"Confirm pronunciation."}':'{"reply":"Ready","draft":{"hook":"A new hook"}}';
  }});
  const {c:a}=await register('maker'),{c:b}=await register('other');
  const path='/agents/loops';
  const body={name:'Shoot',prompt:'Plan a reel',agent:'spark',trigger_kind:'project'};
  const saved=await a(path,'POST',body);
  assert.equal(saved.status,201);
  const url=path+'/'+saved.value.id;
  assert.equal((await b(url,'DELETE')).status,404);
  assert.equal((await b(url+'/run','POST',{request_key:'another-key'})).status,404);
  const project={title:'Project',topic:'Lunch',language:'English'};
  await b('/projects','POST',project);
  const p=(await a('/projects','POST',project)).value;
  await a('/projects/'+p.id,'PUT',{...p,topic:'Dinner'});
  loops.tick();loops.tick();
  const result=await completed(a,'spark');
  assert.equal(result.review,'Confirm pronunciation.');
  assert.equal(result.loop_name,'Shoot');
  assert.equal(calls.length,2);
  assert.equal(calls[0].selected[0].record.topic,'Dinner');
  assert.equal(db.prepare('SELECT hook FROM projects WHERE id=?').get(p.id).hook,'');
  await a(url,'PATCH',{paused:true});
  await a('/projects','POST',project);
  loops.tick();
  assert.equal((await a('/agents/runs')).value.length,1);
  assert.equal((await a('/export')).value.agent_loops.length,1);
  await a(url,'DELETE');
  assert.equal((await a(path)).value.length,0);
  assert.equal((await a('/agents/runs')).value[0].loop_name,'Shoot');
});

test('Scheduled loops catch up once, obey local time, and preserve drafts on review failure',async t=>{
  const {register,loops}=await fixture(t,{model:async ({input})=>{
    if(input.answer)throw Error('Unavailable');
    return 'Saved answer';
  }});
  const {c}=await register('scheduler','brand');
  const path='/agents/loops';
  const body={name:'Scout',agent:'kin',prompt:'Find creators',trigger_kind:'weekly',weekday:1,zone:'Asia/Kolkata',at_time:'09:00'};
  assert.equal((await c(path,'POST',{...body,trigger_kind:'project'})).status,400);
  assert.equal((await c(path,'POST',{...body,zone:'bad'})).status,400);
  const {value:r}=await c(path,'POST',body);
  const start=Date.parse(r.next_local+'+05:30');
  assert.equal(new Date(start).getUTCDay(),1);
  loops.tick(new Date(start-1));
  assert.equal((await c('/agents/runs')).value.length,0);
  const late=new Date(start+21*86400000);
  loops.tick(late);
  const reply=await completed(c,'kin');
  assert.equal(reply.response,'Saved answer');
  assert.match(reply.review,/unavailable/);
  loops.tick(late);
  assert.equal((await c('/agents/runs')).value.length,1);
  const run=()=>c(path+'/'+r.id+'/run','POST',{request_key:'repeat-once'});
  assert.equal((await run()).value.id,(await run()).value.id);
  await completed(c,'kin');
  assert.equal((await c('/agents/runs')).value.length,2);
});
