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
