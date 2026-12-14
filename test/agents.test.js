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

test('agent runs persist, consult with selected context, deduplicate and isolate user records',async t=>{
  const calls=[];
  const {register}=await fixture(t,{model:async input=>{calls.push(input);await new Promise(r=>setTimeout(r,25));return 'A thoughtful, editable reply';}});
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
  const cue=await a('/agents/runs','POST',{...body,agent:'cue',request_key:'request-0003'});assert.equal(cue.status,202);
  const run=await completed(a,'spark');await completed(a,'cue');
  assert.equal(run.state,'completed');assert.equal(run.consultations[0].agent,'cue');
  assert.equal((await b('/agents/spark/runs')).value.length,0);
  assert.ok(calls.every(call=>call.input.preferences==='Short Hindi videos'));
  assert.ok(!JSON.stringify(calls).includes(privateProject.topic));
  const exportData=(await a('/export')).value;assert.equal(exportData.agent_conversations.length,2);
});

test('model errors and deadlines settle runs and allow explicit retry',async t=>{
  const {register}=await fixture(t,{runTimeoutMs:25,model:()=>new Promise(()=>{})});
  const {c}=await register('timeout');
  const body={agent:'cue',prompt:'Teach me',request_key:'timeout-0001',context_refs:[]};
  await c('/agents/runs','POST',body);
  const run=await completed(c,'cue');assert.equal(run.state,'failed');assert.ok(run.error.includes('retry'));
  assert.equal((await c('/agents/runs','POST',{...body,request_key:'timeout-0002'})).status,202);
  await completed(c,'cue');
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

test('Loopy routes goals, shares follow-ups across specialists and scopes them to the selected records', async t => {
  const calls = [];
  const {register} = await fixture(t, {model: async ({input}) => {
    calls.push(input);
    return 'A usable response';
  }});
  const {c} = await register('shared-chat');
  const other = await register('different-owner');
  const project = (await c('/projects','POST',{
    title:'Pantry',topic:'Local recipes',language:'English',script:'A usable response'
  })).value;
  assert.equal(project.script, 'A usable response');
  const refs = [{kind:'project',id:project.id}];
  async function ask(prompt, agent, context, expected) {
    const result = await c('/agents/runs','POST',{
      agent,prompt,context_refs:context,request_key:'shared-chat-'+calls.length
    });
    assert.equal(result.status,202);
    assert.equal(result.value.agent,expected);
    assert.equal((await completed(c,expected)).state,'completed');
    return calls.at(-1);
  }
  await ask('Draft a short Reel','auto',refs,'spark');
  const followUp = await ask('Review the opening','auto',refs,'cue');
  assert.equal(followUp.recent_conversation[0].agent,'spark');
  const next = await ask('Write a brand pitch','auto',[],'kin');
  assert.deepEqual(next.recent_conversation,[]);
  await ask('Review the campaign','spark',[],'spark');
  assert.deepEqual((await c('/agents/runs')).value.map(r=>r.agent),['spark','cue','kin','spark']);
  assert.deepEqual((await other.c('/agents/runs')).value,[]);
});
