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

const writingSample={
  coldOpen:'Catch that kachori before it takes a bath!',
  contrarian:'Chutney travels solo. Crunch gets the window seat.',
  confession:'My kachori has a restraining order against chutney.',
  setup:'[Tilt chutney jar] See that puddle waiting to happen?',
  demo:'[Seal jar] Chutney goes here, kachori stays there.',
  payoff:'[Break kachori shell] Hear that? Order upheld.',
  caption:'Kachori and chutney meet at lunch.',direction:'Mute the music for the crack.'
};
const sendSpark=(c,prompt,extra={})=>c('/agents/runs','POST',{agent:'spark',prompt,request_key:crypto.randomUUID(),...extra});
async function sparkTurn(c,prompt,extra){
  assert.equal((await sendSpark(c,prompt,extra)).status,202);
  const run=await completed(c,'spark');
  assert.equal(run.state,'completed',run.error);
  return run;
}
test('Spark checks each opening, body, caption and rewrite against the new brief',async t=>{
  let answer=writingSample;
  const {register}=await fixture(t,{model:async()=>JSON.stringify(answer)});
  const {c}=await register('relevance');
  const request='Help me draft a hook, script and caption for kachori and chutney';
  const good=await sparkTurn(c,request);
  assert.equal(good.tool_result.mode,'proposal');
  assert.equal(good.draft.hook,writingSample.coldOpen);
  for(const patch of [{coldOpen:'My butter needs a vacation.'},{confession:'Stop scrolling for kachori.'},
    {contrarian:writingSample.confession},{demo:'[Zoom] Melt butter in a pan.'},{caption:'Just add butter.'},
    {caption:'Kachori got 50% more likes.'},{}]){
    answer=Object.keys(patch).length?{...writingSample,...patch}:null;
    const run=await sparkTurn(c,'/write kachori and chutney');
    assert.equal(run.tool_result.mode,'fallback');
    assert.doesNotMatch(JSON.stringify(run),/butter/i);
    assert.match(run.draft.script,/kachori/);
  }
  answer={first:writingSample.coldOpen,second:'Melt butter with me.',why:'Texture'};
  const duel=await sparkTurn(c,'/rewrite kachori and chutney');
  assert.equal(duel.tool_result.mode,'fallback');
  assert.equal(duel.tool_result.options.length,2);
  assert.deepEqual(duel.draft,{});
});

test('Spark voice is scoped to this owner and request, including consent changes and forgetting in flight',async t=>{
  const calls=[];
  let hold=false;
  const {register}=await fixture(t,{model:async call=>{
    calls.push(call);
    if(hold)return new Promise(()=>{});
    return call.input.request.startsWith('/')?JSON.stringify(writingSample):'private conversation';
  }});
  const {c}=await register('voice-a'),other=await register('voice-b');
  const profile={name:'A',city:'',bio:'',category:'Street food',language:'English',private_notes:'keep-out',analytics_consent:true};
  await c('/profile','PUT',profile);
  const style={spark_style:'Dry rhythm, never greet',edit_style:'punch'};
  await c('/agents/style','PUT',style);
  const project={topic:'Kachori',language:'English',hook:'The shell demands silence.',title:'Crunch'};
  const p=(await c('/projects','POST',project)).value;
  await other.c('/projects','POST',{...project,title:'foreign-example'});
  const experiment={hypothesis:'Try sound first',change_tested:'Crunch first',platform:'Feed',surface:'Reel',distribution:'organic',voice_rating:5};
  const exp=(await c('/projects/'+p.id+'/experiments','POST',experiment)).value;
  const low=(await c('/projects','POST',{...project,title:'bad-example'})).value;
  await c('/projects/'+low.id+'/experiments','POST',{...experiment,voice_rating:1});
  const metric={experiment_id:exp.id,name:'saved plates',definition:'Saves',unit:'count',value:0,evidence_state:'observed',
    surface:'Reel',distribution:'organic',platform:'Feed',post_age_hours:24,source:'private-source',missing_reason:'',attribution_window:'',observed_at:new Date().toISOString()};
  const m=await c('/metrics','POST',metric);
  assert.equal(m.status,201);
  await c('/metrics','POST',{...metric,name:'estimate-only',evidence_state:'estimated'});
  const request='/voice kachori and chutney';
  const first=await sparkTurn(c,request);
  const input=calls.at(-1).input;
  assert.equal(input.style,style.spark_style);
  assert.equal(input.voice.examples.length,1);
  assert.equal(input.voice.examples[0].voice_rating,5);
  assert.equal(input.voice.cadence.typicalWords,4);
  assert.match(first.response,/saved plates/);
  assert.doesNotMatch(JSON.stringify(input),/keep-out|bad-example|foreign-example|estimate-only|private-source/);
  await sparkTurn(c,'Explain that',{reply_to:first.id});
  assert.deepEqual(calls.at(-1).input.recent_conversation,[]);
  await sparkTurn(c,'/write kachori and chutney');
  assert.equal(calls.at(-1).input.voice.examples,undefined);
  await sparkTurn(other.c,request);
  assert.equal(calls.at(-1).input.style,'');
  assert.doesNotMatch(JSON.stringify(calls.at(-1).input),/Crunch first|saved plates/);
  await c('/agents/runs','POST',{agent:'kin',prompt:'Find a brand',request_key:crypto.randomUUID()});
  await completed(c,'kin');
  assert.equal(calls.at(-1).input.style,undefined);
  assert.equal(calls.at(-1).input.voice,undefined);
  hold=true;
  await sendSpark(c,request);
  await c('/profile','PUT',{...profile,analytics_consent:false});
  assert.equal((await completed(c,'spark')).state,'failed');
  assert.equal(calls.at(-1).signal.aborted,true);
  assert.equal((await sendSpark(c,request,{context_refs:[{kind:'metric',id:m.value.id}]})).status,404);
  hold=false;
  const next=await sparkTurn(c,request);
  assert.doesNotMatch(JSON.stringify([next,calls.at(-1).input]),/saved plates/);
  assert.equal(calls.at(-1).input.style,style.spark_style);
  const before=await sparkTurn(c,'Coach me');
  hold=true;
  await sendSpark(c,request);
  await c('/agents/style','PUT',{spark_style:'',edit_style:'clean'});
  const failed=await completed(c,'spark');
  assert.equal(failed.state,'failed');
  assert.equal(failed.tool_result,null);
  hold=false;
  await sparkTurn(c,'Continue',{reply_to:before.id});
  assert.deepEqual(calls.at(-1).input.recent_conversation,[]);
  assert.equal(calls.at(-1).input.style,'');
  assert.equal((await c('/agents')).value.preferences.edit_style,'clean');
});

test('Cold starts without a model ask for missing topics and support both Hindi scripts',async t=>{
  const {register}=await fixture(t);
  const {c}=await register('offline');
  assert.equal((await sparkTurn(c,'/voice')).tool_result.mode,'blocked');
  const en=await sparkTurn(c,'/write Basil seedlings');
  assert.match(en.draft.hook,/basil/i);
  const hi=await sparkTurn(c,'कचौरी और चटनी के लिए हुक लिखो');
  assert.match(hi.draft.script,/कचौरी और चटनी/);
  assert.match(hi.draft.caption,/वोट/);
  const roman=await sparkTurn(c,'/voice kachori aur chutney in Roman Hindi');
  assert.match(roman.draft.hook,/ka |kisne/);
  assert.doesNotMatch(roman.draft.script,/[\u0900-\u097f]/);
  const p=(await c('/projects','POST',{title:'Garden',topic:'Basil seedlings',language:'English'})).value;
  const attached=await sparkTurn(c,'/write',{context_refs:[{kind:'project',id:p.id}]});
  assert.match(attached.draft.script,/Basil seedlings/);
});

test('Spark uses the saved voice before inferred rhythm and keeps the brief on a timeout',async t=>{
  const {register}=await fixture(t,{runTimeoutMs:30,model:()=>new Promise(()=>{})});
  const {c}=await register('timing');
  const p=(await c('/projects','POST',{title:'Cuffs',topic:'Loose cuff',language:'English',hook:'Who hired this sleeve?'})).value;
  const trial=await c('/projects/'+p.id+'/experiments','POST',{hypothesis:'Try a question',change_tested:'Opening',platform:'Feed',surface:'Reel',distribution:'organic',voice_rating:5});
  assert.equal(trial.status,201);
  const prompt='/voice Fix a loose cuff using a safety pin';
  const inferred=await sparkTurn(c,prompt);
  assert.match(inferred.draft.hook,/\?$/);
  await c('/agents/style','PUT',{spark_style:'Dry, first person',edit_style:'clean'});
  const saved=await sparkTurn(c,prompt);
  assert.equal(saved.tool_result.mode,'fallback');
  assert.equal(saved.draft.hook,'My safety pin just changed careers.');
  assert.doesNotMatch(saved.draft.script,/sleeve/);
  const food=await sparkTurn(c,'/write A crunchy tiffin. Pack chutney separately from the kachori in an old jam jar.');
  assert.match(food.tool_result.options.join(' '),/kachori/);
  assert.match(food.draft.script,/jam jar/);
  const hi=await sparkTurn(c,'/voice कचौरी और चटनी को अलग डिब्बों में रखो');
  assert.match(hi.draft.hook,/चटनी/);
  assert.doesNotMatch(hi.tool_result.options.join(' '),/रखो/);
  assert.match(hi.draft.script,/सीटें अलग/);
});

test('Spark accepts a grounded Hindi draft and rejects the same answers in the wrong language',async t=>{
  const hindi={
    coldOpen:'रुको, चटनी को अभी मत बुलाओ।',contrarian:'कचौरी और चटनी की सीटें अलग क्यों हैं?',
    confession:'मैंने चटनी को अपना कमरा दे दिया।',setup:'[कचौरी दिखाएँ] अभी तो कड़क है।',
    demo:'[चटनी बंद करें] दोनों अलग चलेंगे।',payoff:'[कचौरी तोड़ें] आवाज़ सुनी?',
    caption:'चटनी से मुलाक़ात लंच पर।',direction:'पहले असली आवाज़ सुनाओ।'
  };
  let answer=hindi;
  const {register}=await fixture(t,{model:async()=>JSON.stringify(answer)});
  const {c}=await register('hindi');
  const prompt='/write कचौरी और चटनी';
  assert.equal((await sparkTurn(c,prompt)).tool_result.mode,'proposal');
  answer={...hindi,direction:'Show the jar.'};
  assert.equal((await sparkTurn(c,prompt)).tool_result.mode,'fallback');
});

test('A supplied relevant objection can be tested without making up a response or an outcome',async t=>{
  const {register}=await fixture(t);
  const {c}=await register('questions');
  const prompt='/write Fix a loose cuff using a safety pin';
  const question='Will the pin show through the cuff?';
  const run=await sparkTurn(c,prompt+'\nObjection: '+question);
  assert.ok(run.tool_result.options.includes(question));
  assert.match(run.draft.script,/Replay/);
  const unrelated=await sparkTurn(c,prompt+'\nComment: Can I melt butter?');
  assert.doesNotMatch(JSON.stringify(unrelated.tool_result),/butter/);
  assert.doesNotMatch(JSON.stringify(unrelated.draft),/butter/);
});

test('private campaign versions reject stale edits and refresh opted-in evidence',async t=>{
 const {register,db}=await fixture(t);
 const {c}=await register('desk','brand'),{c:other}=await register('otherdesk','brand'),{c:creator,user}=await register('talent');
 const campaign=(await c('/campaigns','POST',{title:'Drop',goal:'Trials',brief:'Unboxing',deadline:'2030-08-20',budget:2500})).value;
 const path='/campaigns/'+campaign.id+'/plan';
 assert.equal((await creator(path)).status,403);
 assert.equal((await other(path)).status,404);
 db.prepare("UPDATE profiles SET category='Food',is_public=1 WHERE user_id=?").run(user.id);
 const plan=(await c(path)).value;
 assert.match(plan.calendar,/2030-08-06/);
 assert.deepEqual(plan.matches,[]);
 const edit={brief:'Food creator',calendar:'Launch Friday',version:0};
 assert.equal((await c(path,'POST',edit)).status,201);
 assert.equal((await c(path,'POST',edit)).status,409);
 assert.equal((await c(path)).value.matches[0].name,'talent');
 db.prepare("UPDATE profiles SET is_public=0 WHERE user_id=?").run(user.id);
 assert.deepEqual((await c(path)).value.matches,[]);
 assert.equal((await c('/campaigns')).value[0].brief,'Unboxing');
 assert.equal((await c('/export')).value.campaign_plans.length,1);
 assert.equal((await other('/export')).value.campaign_plans.length,0);
});
test('parallel chats isolate cancellation and ignore late provider replies',async t=>{
 const hold=Promise.withResolvers();
 const {register}=await fixture(t,{model:()=>hold.promise});
 const {c}=await register('parallel'),{c:other}=await register('unrelated');
 const start=agent=>c('/agents/runs','POST',{agent,request_key:'parallel-'+agent,prompt:'Hello'});
 const spark=await start('spark');
 assert.equal((await start('kin')).status,202);
 const path='/agents/runs/'+spark.value.id+'/cancel';
 assert.equal((await other(path,'POST',{})).status,404);
 assert.equal((await c(path,'POST',{})).status,200);
 hold.resolve('Late reply');
 assert.equal((await completed(c,'kin')).state,'completed');
 assert.equal((await completed(c,'spark')).error,'Cancelled by you.');
});

test('Kin offers bind one saved version and isolate private evidence, acceptance and Spark',async t=>{
 const {register,db}=await fixture(t);
 const {c}=await register('founder','brand'),other=(await register('other','brand')).c;
 const {c:artist,user}=await register('artist'),wrong=(await register('wrong')).c;
 const campaign=(await c('/campaigns','POST',{title:'Tea',goal:'Trials',budget:5000,deadline:'2030-08-20',brief:'Food'})).value;
 const path='/campaigns/'+campaign.id+'/';
 const input={product:'Tin',price:500,audience:'Delhi Food',claim:'Two lids',research:'secret quote'};
 const opt=value=>db.prepare("UPDATE profiles SET category='Food',is_public=? WHERE user_id=?").run(value,user.id);
 opt(1);
 assert.equal((await c(path+'preview','POST',{input,version:0})).status,400);
 input.evidence='Photo 1';
 const tools=(await c(path+'preview','POST',{input,version:0})).value;
 assert.match(tools[5].text,/10 units/);
 const brief=tools[6].text;
 const save={input,brief,version:0,calendar:tools[7].text};
 assert.equal((await c(path+'plan','POST',save)).status,201);
 const offer={version:1,creator:user.id,brief,fee:900,rights:'Internal only',message:'Review',confirm:true};
 assert.equal((await other(path+'offer','POST',offer)).status,404);
 assert.equal((await c(path+'offer','POST',{...offer,brief:'changed'})).status,409);
 opt(0);
 assert.equal((await c(path+'offer','POST',offer)).status,409);
 opt(1);
 const deal=(await c(path+'offer','POST',offer)).value;
 assert.equal((await c(path+'offer','POST',offer)).status,409);
 assert.equal((await c('/interests')).value.length,1);
 await c(path+'plan','POST',{...save,version:1,brief:'Changed scope'});
 assert.equal((await c(path+'offer','POST',offer)).status,409);
 const a='/agreements/'+deal.id;
 assert.equal((await wrong(a+'/accept','POST',{})).status,404);
 assert.equal((await artist('/interests/'+deal.invitation,'PUT',{status:'accepted'})).status,409);
 opt(0);
 assert.equal((await artist(a+'/accept','POST',{})).status,409);
 opt(1);
 const accepted=(await artist(a+'/accept','POST',{})).value;
 assert.equal(accepted.deliverables,brief);
 assert.doesNotMatch(JSON.stringify(accepted),/secret quote/);
 assert.equal((await c(a+'/guidance','PUT',{content:'new'})).status,409);
 const ask=(client,agent,prompt,kind,id)=>client('/agents/runs','POST',{agent,prompt,request_key:crypto.randomUUID(),context_refs:[{kind,id}]});
 const shots=await ask(artist,'spark','/shoot','agreement',deal.id);
 assert.match(shots.value.response,/Two lids/);
 assert.doesNotMatch(shots.value.response,/Changed scope/);
 assert.match((await ask(c,'kin','/plan','campaign',campaign.id)).value.response,/Changed scope/);
 assert.equal((await artist(a+'/submissions','POST',{base:'',reel_job:'foreign',content:'draft'})).status,409);
});
