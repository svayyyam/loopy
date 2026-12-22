import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {createApp} from '../src/app.js';

async function until(check){
 for(let i=0;i<250;i++){
  const value=check();
  if(value)return value;
  await new Promise(resolve=>setTimeout(resolve,20));
 }
 throw new Error('Chat did not reach expected state');
}

async function fixture(t,role,model){
 const {server,db}=createApp({model});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(r=>server.close(r));db.close();});
 const dom=new JSDOM(readFileSync('public/index.html','utf8'),{url:base,runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window;
 let cookie='';
 w.fetch=async(path,options={})=>{
  const r=await fetch(base+path,{...options,headers:{...options.headers,Cookie:cookie}});
  if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  return r;
 };
 w.scrollTo=()=>{};
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.eval('(()=>{'+readFileSync('public/agents.js','utf8')+'\n})()');
 await w.eval('(async()=>{'+readFileSync('public/app.js','utf8')+'\n})()');
 const doc=w.document;
 const find=selector=>doc.querySelector(selector);
 const submit=form=>form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 find('[data-action="auth-toggle"]').click();
 const f=find('[data-form="auth"]');
 for(const [k,v] of Object.entries({name:'Chat tester',email:'chat-test@example.test',password:'a strong chat password',role}))f.elements.namedItem(k).value=v;
 submit(f);
 await until(()=>find('[data-form="agent-open"]'));
 const ask=text=>{
  const composer=find('#agent-message');
  composer.value=text;
  composer.dispatchEvent(new w.Event('input',{bubbles:true}));
  submit(find('#agent-compose'));
 };
 return {db,find,ask,submit,w};
}

test('creator continues Cue in Spark and reviews draft fields before saving',async t=>{
 const calls=[];
 const {db,find,ask,submit,w}=await fixture(t,'creator',async ({input})=>{
  calls.push(input);
  return JSON.stringify({reply:'The result gives viewers a reason to stay.',draft:{hook:'New hook',script:'Show the result.',caption:'A new caption'}});
 });
 assert.ok(find('[data-agent="spark"]'));
 assert.equal(find('[data-agent="cue"]'),null);
 assert.ok(find('[data-agent="kin"]'));
 const owner=db.prepare('SELECT id FROM users').get().id;
 const time=new Date().toISOString();
 db.prepare('INSERT INTO projects(id,owner,title,topic,language,hook,script,caption,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
  .run('old-project',owner,'Example project','Meals','English','Saved hook','Saved script','Saved caption',time,time);
 db.prepare("INSERT INTO agent_runs(id,owner,agent,request_key,prompt,context_refs,state,response,created_at,updated_at) VALUES(?,?,'cue',?,?,?,'completed',?,?,?)")
  .run('old-turn',owner,'cue-request','Review my hook','[{"kind":"project","id":"old-project"}]','An earlier note.',time,time);
 find('[data-action="open-agent"][data-prompt^="Give me"]').click();
 await until(()=>find('[data-continue="old-turn"]'));
 assert.match(find('#agent-message').value,/feedback/);
 assert.equal(find('[data-run="old-turn"] .reply-name').textContent,'Cue');
 find('[data-continue="old-turn"]').click();
 assert.ok(find('.agent-replying'));
 ask('Rewrite the hook and explain why');
 await until(()=>find('[data-handoff="project"]'));
 assert.equal(calls.length,1);
 assert.equal(calls[0].recent_conversation[0].answer,'An earlier note.');
 assert.equal(calls[0].selected[0].record.title,'Example project');
 find('[data-agent="spark"]').dispatchEvent(new w.MouseEvent('dblclick',{bubbles:true}));
 assert.equal(find('#app').inert,true);
 find('[data-expand]').click();
 assert.equal(find('#app').inert,false);
 find('[data-handoff="project"]').click();
 const form=await until(()=>find('[data-form="project-save"]')?.elements.namedItem('hook').value==='New hook' && find('[data-form="project-save"]'));
 assert.equal(form.elements.namedItem('script').value,'Show the result.');
 assert.equal(form.elements.namedItem('caption').value,'A new caption');
 assert.equal(db.prepare('SELECT script FROM projects').get().script,'Saved script');
 submit(form);
 await until(()=>!form.isConnected && find('[data-form="project-save"]'));
 assert.equal(db.prepare('SELECT script FROM projects').get().script,'Show the result.');
});

test('brand reviews Kin’s invitation in Campaigns before sending',async t=>{
 const {db,find,ask,submit}=await fixture(t,'brand',async ({input})=>JSON.stringify({
  reply:'This creator focuses on food.',draft:{invitation:'Would you like to discuss our food campaign?',recipient:input.candidates[0].id}
 }));
 assert.ok(find('[data-agent="kin"]'));
 assert.equal(find('[data-agent="cue"]'),null);
 assert.ok(find('[data-agent="spark"]'));
 db.prepare("INSERT INTO users(id,email,password,role,created_at) VALUES('public-creator','public@example.test','unused','creator',?)").run(new Date().toISOString());
 db.prepare("INSERT INTO profiles(user_id,name,language,category,is_public) VALUES('public-creator','Public Creator','English','Food',1)").run();
 find('[data-agent="kin"]').click();
 ask('Find a creator and draft an invitation');
 await until(()=>find('[data-handoff="invitation"]'));
 find('[data-handoff="invitation"]').click();
 const form=await until(()=>find('[data-form="kin-invitation"]'));
 assert.equal(form.elements.namedItem('recipient').value,'public-creator');
 assert.match(form.elements.namedItem('message').value,/food campaign/);
 assert.equal(db.prepare('SELECT COUNT(*) AS count FROM interests').get().count,0);
 submit(form);
 await until(()=>find('#profiles'));
 assert.equal(db.prepare('SELECT recipient FROM interests').get().recipient,'public-creator');
});

test('creator switches agents without losing a draft and reviews a Kin pitch before sending',async t=>{
 const {db,find,ask,w}=await fixture(t,'creator',async()=>JSON.stringify({
  reply:'Review before sending',draft:{invitation:'My idea for tea',recipient:'tea'}
 }));
 db.prepare("INSERT INTO users(id,email,password,role,created_at) VALUES('tea','tea@example.test','unused','brand',?)").run(new Date().toISOString());
 db.prepare("INSERT INTO profiles(user_id,name,language,category,is_public) VALUES('tea','Tea','English','Food',1)").run();
 find('[data-agent="spark"]').click();
 find('#agent-message').value='My script';
 find('#agent-message').dispatchEvent(new w.Event('input',{bubbles:true}));
 find('[data-switch="kin"]').click();
 assert.equal(find('#agent-message').value,'');
 assert.ok(find('[data-tool="opportunities"]'));
 find('[data-switch="spark"]').click();
 assert.equal(find('#agent-message').value,'My script');
 find('[data-switch="kin"]').click();
 ask('Help me pitch');
 (await until(()=>find('[data-handoff="invitation"]'))).click();
 const form=await until(()=>find('[data-form="kin-invitation"]'));
 assert.equal(form.elements.namedItem('recipient').value,'tea');
 assert.equal(form.elements.namedItem('message').value,'My idea for tea');
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM interests').get().n,0);
});

for (const role of ['creator','brand']) {
 test(`${role} can expand either chat, restore a draft and return home with Loopy`,async t=>{
  const {find,w}=await fixture(t,role,async()=>JSON.stringify({reply:'OK'}));
  find('.nav[data-id="profile"]').click();
  await until(()=>find('#content.ready'));
  for (const agent of ['spark','kin']) {
   const button=find(`[data-agent="${agent}"]`);
   button.click();
   assert.ok(find(`#agent-panel.${agent}:not(.expanded)`));
   const message=find('#agent-message');
   message.value='Unsent '+agent;
   message.dispatchEvent(new w.Event('input',{bubbles:true}));
   find('.agent-context details').open=true;
   button.click();
   button.dispatchEvent(new w.MouseEvent('dblclick',{bubbles:true}));
   assert.ok(find(`#agent-panel.${agent}.expanded`));
   assert.equal(find('#app').inert,true);
   message.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
   assert.equal(find('#app').inert,false);
   assert.equal(find('#agent-message'),message);
   assert.equal(message.value,'Unsent '+agent);
   assert.ok(find('.agent-context details[open]'));
  }
  find('.logo img').click();
  await until(()=>find('[data-form="agent-open"]'));
  assert.ok(find('.nav[data-id="home"][aria-current="page"]'));
  assert.equal(find('#agent-panel'),null);
 });
}

test('Spark offline chat opens the chosen hook and timed draft for review without saving',async t=>{
 const {db,find,ask}=await fixture(t,'creator',null);
 find('[data-agent="spark"]').click();
 await until(()=>find('[data-command="voice"]'));
 find('[data-command="voice"]').click();
 assert.equal(find('#agent-message').value,'/voice ');
 ask('/voice kachori and chutney');
 const button=await until(()=>find('[data-hook="1"]'));
 const row=db.prepare('SELECT tool_result,draft FROM agent_runs').get();
 assert.equal(JSON.parse(row.tool_result).mode,'fallback');
 button.click();
 const form=await until(()=>find('[data-form="project"]'));
 assert.equal(form.elements.namedItem('hook').value,JSON.parse(row.tool_result).options[1]);
 assert.equal(form.elements.namedItem('script').value,JSON.parse(row.draft).script);
 assert.equal(db.prepare('SELECT count(*) n FROM projects').get().n,0);
});
