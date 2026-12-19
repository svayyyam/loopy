import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
async function fixture(t,database=':memory:'){
 const app=createApp({database});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${app.server.address().port}`;t.after(async()=>{await new Promise(r=>app.server.close(r));app.db.close();});
 function client(){let cookie='',csrf='';return {async request(path,method='GET',body,options={}){const r=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',Cookie:cookie,'X-CSRF-Token':csrf,...options},...(body?{body:JSON.stringify(body)}:{})});const value=await r.json();if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];if(value.csrf)csrf=value.csrf;return {status:r.status,value};},async register(name,role='creator'){const r=await this.request('/register','POST',{name,email:name+'@example.test',password:'a strong test password',role});assert.equal(r.status,200);this.user=r.value.user;return this;}};}
 return {app,client,base};
}
const profile=(name,is_public=true)=>({name,language:'Roman Hindi',category:'Food',city:'Jaipur',bio:'Public bio',private_notes:'SECRET_NOTES',is_public,analytics_consent:true});
const project={title:'First reel',topic:'Affordable pantry meals',language:'Devanagari Hindi'};
const experiment={hypothesis:'Showing the ingredient first improves clarity',change_tested:'Open with ingredient',platform:'Instagram',surface:'Reel',distribution:'organic',voice_rating:4,creator_minutes:20,operator_minutes:10};
const metric={platform:'Instagram',surface:'Reel',name:'Shares / reach',definition:'Shares divided by reached accounts at 7 days',unit:'ratio',value:.1,numerator:10,denominator:100,sample_size:100,observed_at:'2026-12-01T12:00:00Z',post_age_hours:168,distribution:'organic',evidence_state:'participant-reported',missing_reason:'',source:'Creator supplied snapshot',attribution_window:''};
test('authentication, CSRF, public opt-in and private project isolation',async t=>{
 const {client}=await fixture(t);const a=await client().register('alice'),b=await client().register('bob'),brand=await client().register('buyer','brand');
 assert.equal((await client().request('/projects')).status,401);
 assert.equal((await a.request('/profile','PUT',profile('Alice'),{'X-CSRF-Token':'wrong'})).status,403);
 assert.equal((await a.request('/profile','PUT',profile('Alice'),{Origin:'https://evil.test'})).status,403);
 assert.equal((await b.request('/discovery')).value.length,0);
 await a.request('/profile','PUT',profile('Alice'));const discovery=(await b.request('/discovery')).value;assert.equal(discovery.length,1);assert.deepEqual(Object.keys(discovery[0]).sort(),['id','role','name','language','category','city','bio'].sort());assert.ok(!JSON.stringify(discovery).includes('SECRET_NOTES'));
 const p=(await a.request('/projects','POST',project)).value;
 assert.equal((await b.request(`/projects/${p.id}/workflow`,'POST',{})).status,404);
 assert.equal((await b.request(`/projects/${p.id}`,'PUT',{...project,hook:'Hacked',script:'',caption:''})).status,404);
 assert.equal((await b.request('/projects')).value.length,0);
 assert.equal((await brand.request('/projects','POST',project)).status,403);
 await a.request(`/projects/${p.id}`,'PUT',{...project,hook:'३ सामग्री से आसान खाना',script:'My voice',caption:'A caption'});
 const w=(await a.request(`/projects/${p.id}/workflow`,'POST',{})).value;assert.equal(w.state,'completed');assert.equal(w.mode,'local-editorial');assert.ok(JSON.parse(w.output).ideas[0].includes('यह'));
 assert.equal((await a.request(`/projects/${p.id}/workflow`)).value.length,1);
 await a.request('/profile','PUT',profile('Alice',false));assert.equal((await b.request('/discovery')).value.length,0);
 await a.request('/logout','POST',{});assert.equal((await a.request('/projects')).status,401);
});
test('two-way interests, bilateral agreement, immutable versions, stale-review rejection and independent payments',async t=>{
 const {client}=await fixture(t);const c=await client().register('creator'),b=await client().register('brand','brand'),outsider=await client().register('outsider','brand');
 await c.request('/profile','PUT',profile('Creator'));await b.request('/profile','PUT',profile('Brand'));
 const invitation=await b.request('/interests','POST',{recipient:c.user.id,message:'Please collaborate'});assert.equal(invitation.value.kind,'invitation');
 assert.equal((await outsider.request('/interests/'+invitation.value.id,'PUT',{status:'accepted'})).status,404);
 assert.equal((await c.request('/interests/'+invitation.value.id,'PUT',{status:'accepted'})).status,200);
 assert.equal((await c.request('/interests','POST',{recipient:b.user.id,message:'My application'})).value.kind,'application');
 const camp=(await b.request('/campaigns','POST',{title:'Pantry launch',brief:'One reel, disclose sponsorship',goal:'Learn audience questions',deadline:'2027-01-10',budget:10000})).value;
 assert.equal((await outsider.request(`/campaigns/${camp.id}/report`)).status,404);
 const a=(await b.request('/agreements','POST',{campaign_id:camp.id,creator:c.user.id,fee:2000,currency:'INR',deliverables:'One reel',rights:'30 days organic reuse; paid use excluded',revisions:1,deadline:'2027-01-09'})).value;
 assert.equal((await c.request(`/agreements/${a.id}/submissions`,'POST',{content:'Draft one',delivery_url:''})).status,409);
 await b.request(`/agreements/${a.id}/accept`,'POST',{});await c.request(`/agreements/${a.id}/accept`,'POST',{});
 const v1=(await c.request(`/agreements/${a.id}/submissions`,'POST',{content:'Draft one',delivery_url:''})).value;assert.equal(v1.version,1);
 assert.equal((await c.request(`/submissions/${v1.id}/review`,'POST',{decision:'approved',note:'self approve'})).status,403);
 assert.equal((await outsider.request(`/submissions/${v1.id}/review`,'POST',{decision:'approved',note:'wrong brand'})).status,404);
 assert.equal((await b.request(`/submissions/${v1.id}/review`,'POST',{decision:'approved',note:'Approved first version'})).status,201);
 await b.request(`/agreements/${a.id}/payment`,'PUT',{status:'paid',note:'Manual invoice reference 1'});
 let result=(await c.request(`/agreements/${a.id}`)).value;assert.equal(result.approval_status,'approved');assert.equal(result.payment_status,'paid');
 const v2=(await c.request(`/agreements/${a.id}/submissions`,'POST',{content:'Edited script',delivery_url:'https://example.test/asset'})).value;assert.equal(v2.version,2);
 result=(await b.request(`/agreements/${a.id}`)).value;assert.equal(result.approval_status,'pending');assert.equal(result.payment_status,'paid');assert.equal(result.versions.length,2);assert.equal(result.reviews.length,1);
 assert.equal((await b.request(`/submissions/${v1.id}/review`,'POST',{decision:'approved',note:'Stale approval'})).status,409);
 const report=(await b.request(`/campaigns/${camp.id}/report`)).value;assert.equal(report.approved_latest,0);assert.equal(report.delivered,1);assert.equal(report.fees.INR,2000);
 assert.equal((await outsider.request(`/agreements/${a.id}`)).status,404);
 assert.equal((await outsider.request('/campaigns')).value.length,0);
});
test('analytics consent, ownership, missingness, zero denominators, export and cascading deletion',async t=>{
 const {client,app}=await fixture(t);const a=await client().register('analyst'),b=await client().register('other');const p=(await a.request('/projects','POST',project)).value;
 const e=(await a.request(`/projects/${p.id}/experiments`,'POST',experiment)).value;assert.ok(e.id);
 assert.equal((await a.request('/metrics','POST',{...metric,experiment_id:e.id})).status,409);
 await a.request('/profile','PUT',profile('Analyst'));
 assert.equal((await a.request('/metrics','POST',{...metric,experiment_id:e.id})).status,201);
 await b.request('/profile','PUT',profile('Other'));
 assert.equal((await b.request('/metrics','POST',{...metric,experiment_id:e.id})).status,404);
 assert.equal((await a.request('/metrics','POST',{...metric,experiment_id:e.id,value:0,denominator:0})).status,400);
 assert.equal((await a.request('/metrics','POST',{...metric,experiment_id:e.id,evidence_state:'missing'})).status,400);
 assert.equal((await a.request('/metrics','POST',{...metric,experiment_id:e.id,evidence_state:'missing',value:null,missing_reason:'Snapshot unavailable'})).status,201);
 const exported=(await a.request('/export')).value;assert.equal(exported.metrics.length,2);assert.equal(exported.metrics[1].value,null);assert.ok(!JSON.stringify(exported).includes('password'));assert.equal(exported.projects.length,1);
 assert.equal((await b.request('/metrics')).value.length,0);
 assert.equal((await a.request('/account','DELETE',{confirmation:'DELETE MY ACCOUNT',password:'wrong'})).status,403);
 assert.equal((await a.request('/account','DELETE',{confirmation:'DELETE MY ACCOUNT',password:'a strong test password'})).status,200);
 assert.equal((await a.request('/me')).status,401);assert.equal(app.db.prepare('SELECT count(*) AS n FROM metrics WHERE owner=?').get(a.user.id).n,0);
 assert.equal(app.db.prepare('SELECT count(*) AS n FROM projects WHERE owner=?').get(a.user.id).n,0);
});
test('database survives process restart and static assets have security headers',async t=>{
 const dir=mkdtempSync(join(process.env.TMPDIR||tmpdir(),'loopy-test-'));const file=join(dir,'app.sqlite');t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const first=createApp({database:file});first.db.prepare('INSERT INTO users VALUES (?,?,?,?,?)').run('persist','persist@example.test','not-a-real-password','creator',new Date().toISOString());first.db.close();
 const {app,base}=await fixture(t,file);assert.equal(app.db.prepare('SELECT email FROM users WHERE id=?').get('persist').email,'persist@example.test');
 const r=await fetch(base+'/');assert.equal(r.status,200);assert.ok(r.headers.get('content-security-policy').includes("default-src 'self'"));assert.ok((await r.text()).includes('Loopy'));
 const health=await (await fetch(base+'/api/health')).json();assert.equal(health.integrations.payments,'status tracking only');
});
test('planned experiments can be published by owner; shared analytics stays within agreement parties',async t=>{
 const {client}=await fixture(t);const c=await client().register('publisher'),b=await client().register('sponsor','brand'),o=await client().register('unrelated');
 await c.request('/profile','PUT',profile('Publisher'));const p=(await c.request('/projects','POST',project)).value;const e=(await c.request(`/projects/${p.id}/experiments`,'POST',experiment)).value;
 assert.equal((await o.request(`/experiments/${e.id}`,'PUT',{...experiment,published_at:'2026-12-02T12:00:00Z',post_url:'https://example.test/post'})).status,404);
 assert.equal((await c.request(`/experiments/${e.id}`,'PUT',{...experiment,prior_id:e.id})).status,400);
 const updated=await c.request(`/experiments/${e.id}`,'PUT',{...experiment,published_at:'2026-12-02T12:00:00Z',post_url:'https://example.test/post'});assert.equal(updated.status,200);assert.equal(updated.value.id,e.id);assert.equal(updated.value.published_at,'2026-12-02T12:00:00.000Z');
 const camp=(await b.request('/campaigns','POST',{title:'Shared evidence',brief:'One post',goal:'Learn',deadline:'2027-01-10',budget:3000})).value;
 const a=(await b.request('/agreements','POST',{campaign_id:camp.id,creator:c.user.id,fee:1000,currency:'INR',deliverables:'One reel',rights:'Organic only',revisions:1,deadline:'2027-01-09'})).value;
 await c.request(`/agreements/${a.id}/accept`,'POST',{});await b.request(`/agreements/${a.id}/accept`,'POST',{});
 assert.equal((await c.request('/metrics','POST',{...metric,agreement_id:a.id})).status,201);
 assert.equal((await b.request(`/agreements/${a.id}/metrics`)).value.length,1);
 assert.equal((await o.request(`/agreements/${a.id}/metrics`)).status,404);
 assert.equal((await o.request(`/agreements/${a.id}/payment`,'PUT',{status:'paid',note:'wrong party'})).status,404);
 assert.equal((await c.request(`/agreements/${a.id}/payment`,'PUT',{status:'paid',note:'wrong role'})).status,403);
 await c.request('/account','DELETE',{confirmation:'DELETE MY ACCOUNT',password:'a strong test password'});
 assert.equal((await b.request(`/agreements/${a.id}`)).status,404);assert.equal((await b.request(`/campaigns/${camp.id}/report`)).value.creators,0);
});

test('agent scenes and their original portraits are served locally',async t=>{
 const {base}=await fixture(t);
 for(const path of ['/stage.js','/sculpture.js','/vendor/three.js','/assets/spark.jpeg','/assets/kin.jpeg']){
  const response=await fetch(base+path);
  assert.equal(response.status,200,path);
  assert.equal(response.headers.get('content-type'),path.endsWith('.js')?'text/javascript':'image/jpeg');
  assert.ok((await response.arrayBuffer()).byteLength);
 }
});

test('homepage videos support inline playback and partial requests',async t=>{
 const {base}=await fixture(t);
 for(const name of ['creator-film','creator-strip']){
  const url=base+'/assets/'+name;
  const poster=await fetch(url+'.jpg');
  assert.equal(poster.headers.get('content-type'),'image/jpeg');
  await poster.arrayBuffer();
  const probe=await fetch(url+'.mp4',{headers:{Range:'bytes=0-1'}});
  assert.equal(probe.status,206);
  assert.equal(probe.headers.get('content-type'),'video/mp4');
  assert.match(probe.headers.get('content-range'),/^bytes 0-1\/\d+$/);
  assert.equal((await probe.arrayBuffer()).byteLength,2);
  const bad=await fetch(url+'.mp4',{headers:{Range:'bytes=999999999-'}});
  assert.equal(bad.status,416);
 }
});
