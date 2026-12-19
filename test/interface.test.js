import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {createApp} from '../src/app.js';
const pause=()=>new Promise(r=>setTimeout(r,10));
async function until(check){for(let i=0;i<200;i++){if(check())return;await pause();}throw new Error('Interface did not reach expected state');}
test('real DOM interface: register, profile, draft, feedback, publish experiment and import analytics',async t=>{
 const {server,db}=createApp();await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;t.after(async()=>{await new Promise(r=>server.close(r));db.close();});
 const dom=new JSDOM(readFileSync('public/index.html','utf8'),{url:base,runScripts:'outside-only'});t.after(()=>dom.window.close());const w=dom.window;let cookie='';
 w.fetch=async(path,options={})=>{const r=await fetch(base+path,{...options,headers:{...options.headers,Cookie:cookie}});if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return r;};w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
 const source=readFileSync('public/app.js','utf8');await w.eval(`(async()=>{${source}\n})()`);const doc=w.document;
 const click=action=>{const button=doc.querySelector(`[data-action="${action}"]`);assert.ok(button,action);button.click();};
 const fill=(form,values)=>{const f=doc.querySelector(`[data-form="${form}"]`);assert.ok(f,form);for(const [k,v] of Object.entries(values)){const el=f.elements.namedItem(k);assert.ok(el,k);if(el.type==='checkbox')el.checked=v;else el.value=v;}return f;};
 const submit=(form,values)=>fill(form,values).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 click('auth-toggle');submit('auth',{name:'DOM Creator',email:'dom@example.test',password:'interface test password',role:'creator'});await until(()=>doc.querySelector('[data-action="navigate"]'));
 const nav=async view=>{doc.querySelector(`[data-action="navigate"][data-id="${view}"]`).click();await until(()=>doc.querySelector('#content')&&!doc.querySelector('.loading'));};
 await nav('profile');submit('profile',{name:'DOM Creator',language:'Roman Hindi',category:'Food',city:'Jaipur',bio:'My public profile',private_notes:'Private history',is_public:true,analytics_consent:true});await until(()=>doc.querySelector('#toast').textContent==='Saved');
 assert.equal(db.prepare('SELECT analytics_consent FROM profiles').get().analytics_consent,1);
 await nav('projects');submit('project',{title:'One pantry',topic:'Student meals',language:'Roman Hindi'});await until(()=>doc.querySelector('[data-form="project-save"]'));
 submit('project-save',{title:'One pantry',topic:'Student meals',language:'Roman Hindi',hook:'3 meals in 10 minutes',script:'My own words',caption:'Try it today'});await until(()=>db.prepare('SELECT hook FROM projects').get().hook==='3 meals in 10 minutes');await until(()=>doc.querySelector('[data-action="workflow"]')&&!doc.querySelector('[data-action="workflow"]').disabled);
 click('workflow');await until(()=>doc.querySelector('.score'));assert.ok(doc.querySelector('#content').textContent.includes('Clarity'));
 submit('experiment',{hypothesis:'Specific opening helps',change_tested:'Ingredient first',platform:'Instagram',surface:'Reel',distribution:'organic',voice_rating:'4',creator_minutes:'20',operator_minutes:'5'});await until(()=>doc.querySelector('[data-action="experiment-edit"]'));
 click('experiment-edit');await until(()=>doc.querySelector('[data-form="experiment"]').dataset.experiment);submit('experiment',{published_at:'2026-12-02T12:00',post_url:'https://example.test/post'});await until(()=>doc.querySelector('#content').textContent.includes('Ingredient first · Published'));
 click('metric-experiment');await until(()=>doc.querySelector('[data-form="metric"]'));submit('metric',{platform:'Instagram',surface:'Reel',name:'Views',unit:'views',definition:'Seven-day views',source:'Creator screenshot',value:'100',sample_size:'100',observed_at:'2026-12-02T12:00',post_age_hours:'168',distribution:'organic',evidence_state:'participant-reported'});await until(()=>doc.querySelector('table'));assert.ok(doc.querySelector('table').textContent.includes('Seven-day views'));assert.equal(db.prepare('SELECT count(*) AS n FROM metrics').get().n,1);
 await nav('market');assert.ok(doc.querySelector('#profiles').textContent.includes('No profiles match yet'));
});

test('creator dashboard groups accepted fees by currency and distinguishes missing results from zero',async t=>{
 const dom=new JSDOM(readFileSync('public/index.html','utf8'),{url:'http://localhost/',runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window;
 const deal={creator_accepted:1,brand_accepted:1,fee:100,currency:'INR',payment_status:'paid',deadline:'2026-12-19',campaign_title:'First cut',approval_status:'pending'};
 const metric={platform:'Reels',name:'Views',unit:'views',observed_at:'2026-12-01',distribution:'organic'};
 const data={
   me:{user:{role:'creator',name:'Test'}},
   agreements:[deal,{...deal,payment_status:'invoiced',fee:125},{...deal,payment_status:'unpaid',fee:50},
     {...deal,payment_status:'disputed',fee:20,currency:'USD',latest_submission:{delivery_url:'https://example.test'}},
     {...deal,brand_accepted:0,fee:999}],
   metrics:[{...metric,value:0},{...metric,name:'Saves',value:null}]
 };
 w.fetch=async path=>({ok:true,json:async()=>data[path.slice(5)]||[]});
 await w.eval(`(async()=>{${readFileSync('public/app.js','utf8')}\n})()`);
 await until(()=>w.document.querySelector('.creator-overview'));
 const text=w.document.querySelector('.creator-overview').textContent.replace(/\s+/g,' ');
 assert.match(text,/Marked paidINR 100\.00/);
 assert.match(text,/OutstandingINR 175\.00/);
 assert.match(text,/DisputedUSD 20\.00/);
 assert.match(text,/To deliver · 3/);
 assert.match(text,/Views · 0 views/);
 assert.match(text,/Saves · Missing/);
});

test('brand dashboard filters calendar days, navigates months and opens the right agreement',async t=>{
 const dom=new JSDOM(readFileSync('public/index.html','utf8'),{url:'http://localhost/',runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window;
 w.scrollTo=()=>{};
 const now=new Date();
 const date=(offset,d)=>new Date(Date.UTC(now.getFullYear(),now.getMonth()+offset,d)).toISOString();
 const deal={id:'first',creator_accepted:1,brand_accepted:1,currency:'INR',fee:500,
   payment_status:'paid',deadline:date(0,5),campaign_title:'New collection',
   approval_status:'pending',latest_submission:{content:'Draft',delivery_url:''},reviews:[],versions:[]};
 const data={
  me:{user:{role:'brand',name:'Studio'}},
  campaigns:[{title:'Next brief',id:'campaign',deadline:date(1,3)}],
  agreements:[deal,{...deal,id:'second',campaign_title:'Launch',deadline:date(0,8),brand_accepted:0}],
  'agreements/first':deal
 };
 w.fetch=async path=>({ok:true,json:async()=>data[path.slice(5)]||[]});
 await w.eval(`(async()=>{${readFileSync('public/app.js','utf8')}\n})()`);
 const find=s=>w.document.querySelector(s);
 await until(()=>find('.brand-overview'));
 assert.match(find('.iris').textContent,/To review · 1/);
 assert.equal(find('.pay-ring').getAttribute('aria-label'),'100% marked paid');
 assert.equal(find('.agenda').children.length,2);
 find('[data-month="1"]').click();
 assert.equal(find('.agenda button').dataset.action,'report');
 assert.match(find('.agenda').textContent,/Next brief/);
 find('[data-month="-1"]').click();
 find('[data-day="'+date(0,5).slice(0,10)+'"]').click();
 assert.equal(find('.agenda').children.length,1);
 assert.match(find('.agenda').textContent,/Review submission/);
 find('[data-all-days]').click();
 assert.equal(find('.agenda').children.length,2);
 find('.agenda button').click();
 await until(()=>find('.hero h1'));
 assert.equal(find('.hero h1').textContent,'New collection');
});

test('dashboard charts only comparable observations and links to the latest experiment',async t=>{
 const dom=new JSDOM(readFileSync('public/index.html','utf8'),{url:'http://localhost/',runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window;
 const metric={experiment_id:'test',name:'Save rate',value:.2,unit:'ratio',distribution:'organic',platform:'Reels',observed_at:'2026-12-01',evidence_state:'observed'};
 const data={me:{user:{role:'creator',name:'Mira'}},metrics:[metric,{...metric,value:.1},{...metric,value:0},
   {...metric,value:null},{...metric,experiment_id:'other'},{...metric,distribution:'paid'},{...metric,evidence_state:'estimated'}]};
 w.fetch=async path=>({ok:true,json:async()=>data[path.slice(5)]||[]});
 await w.eval(`(async()=>{${readFileSync('public/app.js','utf8')}\n})()`);
 await until(()=>w.document.querySelector('.creator-overview'));
 assert.equal(w.document.querySelectorAll('.history-bars rect').length,3);
 assert.equal(w.document.querySelector('.history-bars rect').getAttribute('height'),'0');
 assert.equal(w.document.querySelector('[data-action="metric-experiment"]').dataset.id,'test');
});
