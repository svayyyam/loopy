import {stream} from './reels.js';
import {growth,intake,shortlist} from './growth.js';
import {campaignDesk,rankCreators} from './studio-tools.js';
import {createLoops} from './loops.js';
import {createReels} from './reels.js';
import { agentForRole, createAgents, opportunities } from './agents.js';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync, mkdirSync, createReadStream, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// Safari probes MP4s with a short byte range before starting inline playback.
function serveFilm(req,res,file){
 const size=statSync(file).size;
 const headers={'Content-Type':'video/mp4','Accept-Ranges':'bytes','Cache-Control':'public, max-age=3600'};
 const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
 let start=0,end=size-1;
 if(range && (range[1]||range[2])){
  start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]));
  if(range[1]&&range[2])end=Math.min(end,Number(range[2]));
  if(start>end){
   res.writeHead(416,{'Content-Range':'bytes */'+size});
   return res.end();
  }
  headers['Content-Range']=`bytes ${start}-${end}/${size}`;
 }
 res.writeHead(headers['Content-Range']?206:200,{...headers,'Content-Length':end-start+1});
 const stream=createReadStream(file,{start,end});
 res.on('close',()=>stream.destroy());
 stream.on('error',()=>res.destroy()).pipe(res);
}

const root=fileURLToPath(new URL('../',import.meta.url));
const now=()=>new Date().toISOString(), id=()=>randomUUID();
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const str=(o,k,max=4000,required=true)=>{const v=o[k];if(typeof v!=='string'||v.length>max||(required&&!v.trim()))fail(400,`Invalid ${k}`);return v.trim();};
const choice=(o,k,values)=>{const v=str(o,k,100);if(!values.includes(v))fail(400,`Invalid ${k}`);return v;};
const num=(o,k,min=0,max=1e12,nullable=false)=>{if(nullable&&(o[k]===null||o[k]===undefined||o[k]===''))return null;const v=o[k];if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail(400,`Invalid ${k}`);return v;};
const date=(o,k)=>{const v=str(o,k,60);if(!Number.isFinite(Date.parse(v)))fail(400,`Invalid ${k}`);return new Date(v).toISOString();};
const languages=['English','Roman Hindi','Devanagari Hindi'];
const distributions=['organic','paid','unknown'];
function passwordHash(p){const salt=randomBytes(16).toString('hex');return `${salt}:${scryptSync(p,salt,64).toString('hex')}`;}
function passwordMatches(p,stored){const [salt,hash]=stored.split(':');return timingSafeEqual(Buffer.from(hash,'hex'),scryptSync(p,salt,64));}
function editorial(topic,language,hook){
 const templates={English:[`What most people miss about ${topic}`,`One simple way to try ${topic} today`,`Before you try ${topic}, check this`],'Roman Hindi': [`${topic}: yeh chhoti si baat try karo`,`${topic} mein yeh galti mat karna`,`${topic} ka ek aasaan tareeka`],'Devanagari Hindi': [`${topic}: यह छोटी सी बात आज़माएँ`,`${topic} में यह गलती न करें`,`${topic} का एक आसान तरीका`]};
 const words=(hook||'').trim().split(/\s+/u).filter(Boolean).length;
 const scores=[{criterion:'Clarity',score:words>=3&&words<=18?4:2,reason:words>=3&&words<=18?'Concise enough to say aloud; verify meaning with your audience.':'Try one clear sentence of roughly 3–18 words.'},{criterion:'Specificity',score:/\p{N}/u.test(hook)?4:2,reason:/\p{N}/u.test(hook)?'A concrete number gives a testable promise; verify the claim.':'Add an honest detail, ingredient, place or visible outcome.'},{criterion:'Audience relevance',score:3,reason:'Requires creator judgment: who needs this and why today?'}];
 return {label:'Local editorial template · not AI or a virality prediction',ideas:templates[language],suggested_script:`[0–3s] ${templates[language][0]}\n[3–15s] Show one step using your own footage and verified facts.\n[15–25s] Demonstrate the result.\n[Close] Ask your audience what they would try.`,suggested_caption:templates[language][1],feedback:scores,limitation:'Language templates are starting points. Review wording and factual claims in your own voice.'};
}
export function createApp({database=':memory:',secure=false,directorModel=null,model=null,invitedEmails=null,runTimeoutMs=120000,dailyLimit=60}={}){
 if(database!==':memory:')mkdirSync(dirname(resolve(database)),{recursive:true});
 const db=new DatabaseSync(database);db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');db.exec(readFileSync(resolve(root,'migrations/001_initial.sql'),'utf8'));

 db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY)');
 for(const migration of ['002_agents','003_agent_continuations','004_campaign_listings','005_reels','006_director','007_edit_plan','008_loops','009_studio_tools','010_campaign_plans','011_growth','012_studio']){
   db.exec('BEGIN');
   try {
     if(!db.prepare('SELECT name FROM schema_migrations WHERE name=?').get(migration)){
       db.exec(readFileSync(resolve(root,`migrations/${migration}.sql`),'utf8'));
       db.prepare('INSERT INTO schema_migrations(name) VALUES(?)').run(migration);
     }
     db.exec('COMMIT');
   } catch(error) { db.exec('ROLLBACK'); throw error; }
 }
 const agents=createAgents({db,model,runTimeoutMs,dailyLimit});
 const all=(sql,...args)=>db.prepare(sql).all(...args),one=(sql,...args)=>db.prepare(sql).get(...args),run=(sql,...args)=>db.prepare(sql).run(...args);
 function insert(table,o){const keys=Object.keys(o);run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`,...Object.values(o));return o;}
 function update(table,o,key,value){const keys=Object.keys(o);run(`UPDATE ${table} SET ${keys.map(k=>`${k}=?`).join(',')} WHERE ${key}=?`,...Object.values(o),value);}
 function transaction(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
 const loops=createLoops({agents,one,all,run,transaction,fail,str});
 const reels=createReels({directorModel,one,all,run,transaction,id,now,fail,str});
 function userView(uid){return one('SELECT u.id,u.email,u.role,p.* FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.id=?',uid);}
 function ownedProject(pid,uid){const p=one('SELECT * FROM projects WHERE id=? AND owner=?',pid,uid);if(!p)fail(404,'Project not found');return p;}
 function campaign(cid,uid){const c=one('SELECT * FROM campaigns WHERE id=?',cid);if(!c||c.brand!==uid)fail(404,'Campaign not found');return c;}
 function agreement(aid,uid){const a=one('SELECT a.*,c.brand,c.title AS campaign_title FROM agreements a JOIN campaigns c ON c.id=a.campaign_id WHERE a.id=?',aid);if(!a||!(a.creator===uid||a.brand===uid))fail(404,'Agreement not found');return a;}
 function accepted(a){if(!a.brand_accepted||!a.creator_accepted)fail(409,'Both parties must accept the agreement first');}
 function agreementView(a){const latest=one('SELECT * FROM submissions WHERE agreement_id=? ORDER BY version DESC LIMIT 1',a.id);const review=latest?one('SELECT * FROM reviews WHERE submission_id=? ORDER BY rowid DESC LIMIT 1',latest.id):null;const invite=a.invitation?one('SELECT message,status FROM interests WHERE id=?',a.invitation):null;return {...a,invite,latest_submission:latest||null,latest_review:review||null,approval_status:review?.decision||'pending',versions:all('SELECT * FROM submissions WHERE agreement_id=? ORDER BY version DESC',a.id),reviews:all('SELECT r.* FROM reviews r JOIN submissions s ON s.id=r.submission_id WHERE s.agreement_id=? ORDER BY r.rowid DESC',a.id)};}
 function experimentData(body,uid,editingId=null){
 const prior=body.prior_id||null;if(prior&&prior===editingId)fail(400,'An experiment cannot link to itself');if(prior&&!one('SELECT id FROM experiments WHERE id=? AND owner=?',prior,uid))fail(404,'Prior experiment not found');
 const published=body.published_at?date(body,'published_at'):null;let url=body.post_url?str(body,'post_url',1000):null;if(url&&!/^https?:\/\//i.test(url))fail(400,'Post URL must use http or https');
 const rating=num(body,'voice_rating',1,5,true);if(rating!==null&&!Number.isInteger(rating))fail(400,'Rating must be an integer');

 return {hypothesis:str(body,'hypothesis',2000),change_tested:str(body,'change_tested',1000),prior_id:prior,platform:str(body,'platform',80),surface:str(body,'surface',80),distribution:choice(body,'distribution',distributions),published_at:published,post_url:url,voice_rating:rating,creator_minutes:num(body,'creator_minutes',0,100000,true),operator_minutes:num(body,'operator_minutes',0,100000,true)};
 }
 const attempts=new Map();
 const server=http.createServer(async(req,res)=>{
 const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(!path.startsWith('/api/')){if(req.method!=='GET')fail(405,'Method not allowed');const files={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/agents.js':'agents.js','/studio.js':'studio.js','/graphics.js':'graphics.js','/footage.js':'footage.js','/loops.js':'loops.js','/agents.css':'agents.css',
 '/assets/look-clean.mp4':'assets/look-clean.mp4',
 '/assets/look-editorial.mp4':'assets/look-editorial.mp4',
 '/assets/look-punch.mp4':'assets/look-punch.mp4',
 '/assets/look-clean.jpg':'assets/look-clean.jpg',
 '/assets/look-editorial.jpg':'assets/look-editorial.jpg',
 '/assets/look-punch.jpg':'assets/look-punch.jpg',
 '/stage.js':'stage.js','/sculpture.js':'sculpture.js','/vendor/three.js':'vendor/three.js',
 '/assets/brushed-silver.png':'assets/brushed-silver.png',
 '/assets/camera.jpg':'assets/camera.jpg','/assets/brass.jpg':'assets/brass.jpg','/assets/desk.jpg':'assets/desk.jpg',
 '/assets/loopy-creator-story.png':'assets/loopy-creator-story.png',
 '/assets/spark.jpeg':'assets/spark.jpeg','/assets/kin.jpeg':'assets/kin.jpeg','/assets/cue.jpeg':'assets/cue.jpeg',
 '/assets/loopy-wordmark.png':'assets/loopy-wordmark.png',
 '/assets/loopy-symbol.png':'assets/loopy-symbol.png',
 '/assets/loopy-icon.png':'assets/loopy-icon.png',
 '/assets/creator-strip.mp4':'assets/creator-strip.mp4','/assets/creator-strip.jpg':'assets/creator-strip.jpg',
 '/assets/creator-film.mp4':'assets/creator-film.mp4',
 '/assets/creator-film.jpg':'assets/creator-film.jpg',
 '/assets/loopy-team.webp':'assets/loopy-team.webp', '/assets/creator-studio.jpg':'assets/creator-studio.jpg'};if(!files[path])fail(404,'Not found');
 const file=resolve(root,'public',files[path]);
 if(path.endsWith('.mp4'))return serveFilm(req,res,file);
 res.writeHead(200,{'Content-Type':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.webp')?'image/webp':path.endsWith('.png')?'image/png':(/\.jpe?g$/.test(path))?'image/jpeg':'text/html; charset=utf-8'});return res.end(readFileSync(file));}
 let body={};
 if(!['GET','HEAD'].includes(req.method)){
 if(req.headers.origin&&req.headers.origin!==`${secure?'https':'http'}://${req.headers.host}`)fail(403,'Cross-origin request rejected');
 if(path==='/api/reels/take'&&req.method==='POST'){
   if(!['video/mp4','video/quicktime'].includes(req.headers['content-type']))fail(415,'Choose an MP4 or MOV');
 }else if(path==='/api/reels/assets'&&req.method==='POST'){
   if(!req.headers['content-type']?.startsWith('video/mp4'))fail(415,'Choose an MP4 clip');
 }else{
 if(!req.headers['content-type']?.startsWith('application/json'))fail(415,'Use application/json');
 let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>100000)fail(413,'Request too large');}try{body=JSON.parse(raw||'{}');}catch{fail(400,'Invalid JSON');}if(!body||Array.isArray(body)||typeof body!=='object')fail(400,'Expected object');}
 }
 if(path==='/api/health'&&req.method==='GET')return send(200,{status:'ok',mode:'local',integrations:{ai:agents.available?'configured':'unconfigured',social:'manual',payments:'status tracking only',hosting:'not deployed'}});
 if(['/api/register','/api/login'].includes(path)&&req.method==='POST'){
 const ip=req.socket.remoteAddress;const rec=attempts.get(ip)||{count:0,start:Date.now()};if(Date.now()-rec.start>900000){rec.count=0;rec.start=Date.now();}if(++rec.count>30)fail(429,'Too many attempts. Try again in 15 minutes.');attempts.set(ip,rec);
 const email=str(body,'email',254).toLowerCase(),pw=str(body,'password',256);if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Invalid email');let u;
 if(path==='/api/register'){
 if(invitedEmails && !invitedEmails.includes(email))fail(403,'This pilot is invitation only. Ask the Loopy team to invite your email address');
 if(pw.length<12)fail(400,'Use a password of at least 12 characters');if(one('SELECT id FROM users WHERE email=?',email))fail(409,'Account already exists');
 const role=choice(body,'role',['creator','brand']),name=str(body,'name',100);u=transaction(()=>{const u=insert('users',{id:id(),email,password:passwordHash(pw),role,created_at:now()});insert('profiles',{user_id:u.id,name});return u;});
 }else{u=one('SELECT * FROM users WHERE email=?',email);if(!u||!passwordMatches(pw,u.password))fail(401,'Email or password is incorrect');}
 const token=randomBytes(32).toString('hex'),csrf=randomBytes(24).toString('hex');run('DELETE FROM sessions WHERE expires<?',Date.now());insert('sessions',{token:createHash('sha256').update(token).digest('hex'),user_id:u.id,csrf,expires:Date.now()+7*86400000});res.setHeader('Set-Cookie',`loopy_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure?'; Secure':''}`);return send(200,{user:userView(u.id),csrf});
 }
 const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('loopy_session='))?.slice(14);
 const session=token?one('SELECT * FROM sessions WHERE token=? AND expires>?',createHash('sha256').update(token).digest('hex'),Date.now()):null;if(!session)fail(401,'Sign in to continue');const uid=session.user_id,u=userView(uid);
 if(req.method!=='GET'&&req.headers['x-csrf-token']!==session.csrf)fail(403,'Invalid request token');
 const role=r=>{if(u.role!==r)fail(403,`${r} account required`);};
 if(path==='/api/reels'||path.startsWith('/api/reels/')){role('creator');return await reels({req,res,send,path,uid,body});}
 if(path==='/api/me'&&req.method==='GET')return send(200,{user:u,csrf:session.csrf});

 if(path==='/api/agents'&&req.method==='GET')return send(200,{agent:agentForRole(u.role),available:agents.available,records:agents.records(uid),preferences:agents.preferences(uid)});
 if(path==='/api/agents/loops'){
   if(req.method==='GET')return send(200,loops.list(uid));
   if(req.method==='POST')return send(201,loops.save(u,body));
 }
 const loop=path.match(/^\/api\/agents\/loops\/([^/]+)(?:\/(run))?$/);
 if(loop){
   if(loop[2] && req.method==='POST')return send(202,loops.runNow(u,loop[1],body));
   if(!loop[2] && req.method==='PUT')return send(200,loops.save(u,body,loop[1]));
   if(!loop[2] && req.method==='PATCH')return send(200,loops.pause(uid,loop[1],body.paused));
   if(!loop[2] && req.method==='DELETE')return send(200,loops.remove(uid,loop[1]));
 }
 if(path==='/api/agents/style'&&req.method==='PUT'){role('creator');return send(200,agents.style(uid,body));}
 if(path==='/api/agents/preferences'&&req.method==='PUT')return send(200,agents.preferences(uid,body.content));
 const cancelRun=path.match(/^\/api\/agents\/runs\/([^/]+)\/cancel$/);
 if(cancelRun&&req.method==='POST')return send(200,agents.cancel(uid,cancelRun[1]));
 const directory=()=>all("SELECT u.id,p.name,p.category,p.city,p.language FROM users u JOIN profiles p ON p.user_id=u.id WHERE p.is_public=1 AND u.role='creator' ORDER BY p.name,u.id");
 const matches=(c,p,rows)=>shortlist(rows,JSON.parse(p?.intake||'{}'),[p?.brief||c.brief,c.goal,c.title].join(' '),rankCreators);
 const media=path.match(/^\/api\/submissions\/([^/]+)\/video$/);
 if(media&&req.method==='GET'){
   const s=one('SELECT agreement_id,reel_job FROM submissions WHERE id=?',media[1]);
   if(!s?.reel_job)fail(404,'No submitted cut');
   const a=agreement(s.agreement_id,uid);
   accepted(a);
   const job=one('SELECT mp4 FROM reel_jobs WHERE id=? AND owner=?',s.reel_job,a.creator);
   if(!job)fail(404,'Cut unavailable');
   return stream(req,res,job.mp4);
 }
 const offer=path.match(/^\/api\/campaigns\/([^/]+)\/(preview|offer)$/);
 if(offer&&req.method==='POST'){
   role('brand');
   const c=campaign(offer[1],uid);
   const plan=one('SELECT * FROM campaign_plans WHERE campaign_id=? ORDER BY version DESC LIMIT 1',c.id);
   if(body.version!==(plan?.version||0))fail(409,'Plan changed. Reopen the desk.');
   if(offer[2]==='preview')return send(200,growth(intake(body.input,str,num,fail),c));
   if(!plan||!JSON.parse(plan.intake).product)fail(409,'Save product details first.');
   const creator=str(body,'creator',100);
   const candidate=directory().find(p=>p.id===creator);
   if(!candidate||!matches(c,plan,[candidate]).length)fail(409,'Creator no longer matches. Refresh the desk.');
   if(one('SELECT id FROM agreements WHERE campaign_id=? AND creator=?',c.id,creator))fail(409,'Offer already exists. Open Campaigns.');
   const terms={fee:num(body,'fee'),rights:str(body,'rights'),deliverables:plan.brief};
   const message=str(body,'message',2000);
   if(body.confirm!==true||body.brief!==plan.brief)fail(409,'Review the saved scope first.');
   const result=transaction(()=>{
     const invitation=id();
     insert('interests',{id:invitation,sender:uid,recipient:creator,kind:'invitation',message,status:'pending',created_at:now()});
     return insert('agreements',{id:id(),campaign_id:c.id,creator,...terms,currency:'INR',deadline:c.deadline,revisions:1,
       brand_accepted:1,creator_accepted:0,invitation,plan_version:plan.version,created_at:now()});
   });
   return send(201,result);
 }
 const planRoute=path.match(/^\/api\/campaigns\/([^/]+)\/plan$/);
 if(planRoute&&['GET','POST'].includes(req.method)){
   role('brand');
   const c=campaign(planRoute[1],uid);
   const latest=one('SELECT * FROM campaign_plans WHERE campaign_id=? ORDER BY version DESC LIMIT 1',c.id);
   const version=latest?.version||0;
   if(req.method==='POST'){
     if(body.version!==version)fail(409,'Another draft was saved. Copy your edits and reopen the plan.');
     return send(201,insert('campaign_plans',{campaign_id:c.id,version:version+1,intake:body.input===undefined?(latest?.intake||'{}'):JSON.stringify(intake(body.input,str,num,fail)),brief:str(body,'brief',10000),calendar:str(body,'calendar',10000),created_at:now()}));
   }
   const desk=campaignDesk(db,uid,c.id);
   const brief=latest?.brief||c.brief;
   const input=JSON.parse(latest?.intake||'{}');
   const candidates=matches(c,latest,directory());
   const calendar=latest?.calendar||desk.plan.map((text,i)=>{
     const day=new Date(c.deadline);
     day.setUTCDate(day.getUTCDate()-[14,7,0][i]);
     return day.toISOString().slice(0,10)+'   '+text;
   }).join('\n\n');
   return send(200,{brief,calendar,version,input,goal:c.goal,budget:c.budget,deadline:c.deadline,saved:latest?.created_at,tools:input.product?growth(input,c):[],matches:candidates,summary:desk.reply,observations:desk.observations,tasks:desk.tasks,asOf:now()});
 }
 if(path==='/api/agents/runs'&&req.method==='GET'){
   const before=new URL(req.url,'http://localhost').searchParams.get('before');
   if(before!==null&&(!/^\d+$/.test(before)||!Number.isSafeInteger(Number(before))||Number(before)<1))fail(400,'Invalid history position');
   return send(200,agents.timeline(uid,before===null?null:Number(before)));
 }
 if(path==='/api/agents/runs'&&req.method==='POST')return send(202,agents.start(u,body));
 const agentHistory=path.match(/^\/api\/agents\/(spark|cue|kin)\/runs$/);
 if(agentHistory&&req.method==='GET')return send(200,agents.history(uid,agentHistory[1]));
 if(path==='/api/collaborators'&&req.method==='GET')return send(200,all("SELECT u.id,p.name FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.role='creator' AND (p.is_public=1 OR EXISTS(SELECT 1 FROM interests i WHERE i.status='accepted' AND ((i.sender=u.id AND i.recipient=?) OR (i.recipient=u.id AND i.sender=?))))",uid,uid));
 const guidance=path.match(/^\/api\/agreements\/([^/]+)\/guidance$/);
 if(guidance){
   const a=agreement(guidance[1],uid);accepted(a);
   if(a.invitation&&req.method==='PUT')fail(409,'This scope is fixed.');
   if(req.method==='GET')return send(200,one('SELECT content,updated_at FROM agreement_guidance WHERE agreement_id=?',a.id)||{content:''});
   if(req.method==='PUT'){
     role('brand');const content=str(body,'content',12000);
     run('INSERT INTO agreement_guidance(agreement_id,content,updated_at) VALUES(?,?,?) ON CONFLICT(agreement_id) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at',a.id,content,now());
     return send(200,{content});
   }
 }
 if(path==='/api/logout'&&req.method==='POST'){run('DELETE FROM sessions WHERE token=?',session.token);res.setHeader('Set-Cookie','loopy_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return send(200,{ok:true});}
 if(path==='/api/profile'&&req.method==='PUT'){
 update('profiles',{name:str(body,'name',100),language:choice(body,'language',languages),category:str(body,'category',100,false),city:str(body,'city',100,false),bio:str(body,'bio',1000,false),private_notes:str(body,'private_notes',4000,false),is_public:body.is_public===true?1:0,analytics_consent:body.analytics_consent===true?1:0},'user_id',uid);
 if(u.role==='creator')agents.resetSparkContext(uid);
 return send(200,userView(uid));
 }
 if(path==='/api/discovery'&&req.method==='GET'){
 const q=new URL(req.url,'http://localhost').searchParams;let rows=all('SELECT u.id,u.role,p.name,p.language,p.category,p.city,p.bio FROM users u JOIN profiles p ON p.user_id=u.id WHERE p.is_public=1 AND u.id!=?',uid);for(const key of ['role','language','category','city'])if(q.get(key))rows=rows.filter(r=>r[key].toLowerCase().includes(q.get(key).toLowerCase()));return send(200,rows);
 }
 if(path==='/api/projects'&&req.method==='GET')return send(200,all('SELECT * FROM projects WHERE owner=? ORDER BY updated_at DESC',uid));
 if(path==='/api/projects'&&req.method==='POST'){role('creator');const t=now(), draft={script:'',caption:'',hook:'',...body};return send(201,insert('projects',{id:id(),owner:uid,title:str(body,'title',150),topic:str(body,'topic',300),language:choice(body,'language',languages),script:str(draft,'script',15000,false),caption:str(draft,'caption',5000,false),hook:str(draft,'hook',500,false),created_at:t,updated_at:t}));}
 const pm=path.match(/^\/api\/projects\/([^/]+)(?:\/(workflow|experiments))?$/);
 if(pm){const p=ownedProject(pm[1],uid);
 if(!pm[2]&&req.method==='PUT'){update('projects',{title:str(body,'title',150),topic:str(body,'topic',300),language:choice(body,'language',languages),script:str(body,'script',15000,false),caption:str(body,'caption',5000,false),hook:str(body,'hook',500,false),updated_at:now()},'id',p.id);return send(200,one('SELECT * FROM projects WHERE id=?',p.id));}
 if(pm[2]==='workflow'&&req.method==='POST'){const output=editorial(p.topic,p.language,p.hook);return send(201,insert('workflow_runs',{id:id(),owner:uid,project_id:p.id,mode:'local-editorial',state:'completed',output:JSON.stringify(output),created_at:now()}));}
 if(pm[2]==='workflow'&&req.method==='GET')return send(200,all('SELECT * FROM workflow_runs WHERE project_id=? AND owner=? ORDER BY created_at DESC',p.id,uid));
 if(pm[2]==='experiments'&&req.method==='GET')return send(200,all('SELECT * FROM experiments WHERE project_id=? AND owner=? ORDER BY created_at DESC',p.id,uid));
 if(pm[2]==='experiments'&&req.method==='POST'){
 return send(201,insert('experiments',{id:id(),owner:uid,project_id:p.id,...experimentData(body,uid),created_at:now()}));
 }
 }
 const em=path.match(/^\/api\/experiments\/([^/]+)$/);
 if(em&&req.method==='PUT'){const e=one('SELECT * FROM experiments WHERE id=? AND owner=?',em[1],uid);if(!e)fail(404,'Experiment not found');update('experiments',experimentData(body,uid,e.id),'id',e.id);return send(200,one('SELECT * FROM experiments WHERE id=?',e.id));}
 if(path==='/api/interests'&&req.method==='GET')return send(200,all('SELECT i.*,(SELECT id FROM agreements WHERE invitation=i.id) agreement_id,p.name AS sender_name,q.name AS recipient_name FROM interests i JOIN profiles p ON p.user_id=i.sender JOIN profiles q ON q.user_id=i.recipient WHERE sender=? OR recipient=? ORDER BY created_at DESC',uid,uid));
 if(path==='/api/interests'&&req.method==='POST'){
 const recipient=str(body,'recipient',100);const target=one('SELECT u.role,p.is_public FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.id=?',recipient);if(!target?.is_public||target.role===u.role)fail(400,'Choose a public profile of the other role');
 return send(201,insert('interests',{id:id(),sender:uid,recipient,kind:u.role==='creator'?'application':'invitation',message:str(body,'message',2000),status:'pending',created_at:now()}));
 }
 const im=path.match(/^\/api\/interests\/([^/]+)$/);if(im&&req.method==='PUT'){const i=one('SELECT * FROM interests WHERE id=? AND recipient=?',im[1],uid);if(!i)fail(404,'Interest not found');if(one('SELECT id FROM agreements WHERE invitation=?',i.id)&&body.status==='accepted')fail(409,'Open Campaigns and review the fixed terms first.');
 if(i.status!=='pending'&&i.status!==body.status)fail(409,'This invitation has already been answered');update('interests',{status:choice(body,'status',['accepted','declined'])},'id',i.id);return send(200,{ok:true});}
 if(path==='/api/opportunities'&&req.method==='GET'){
   role('creator');
   return send(200,opportunities(db,uid));
 }
 const listing=path.match(/^\/api\/campaigns\/([^/]+)\/listing$/);
 if(listing&&req.method==='PUT'){
   role('brand');
   const c=campaign(listing[1],uid);
   const summary=str(body,'listing',600,false);
   if(summary&&!u.is_public)fail(409,'Make your brand profile public before listing a campaign.');
   if(summary&&c.deadline.slice(0,10)<now().slice(0,10))fail(400,'The campaign deadline has passed.');
   update('campaigns',{listing:summary},'id',c.id);
   return send(200,{ok:true});
 }
 if(path==='/api/campaigns'&&req.method==='GET')return send(200,u.role==='brand'?all('SELECT * FROM campaigns WHERE brand=? ORDER BY created_at DESC',uid):all("SELECT DISTINCT c.id,c.title,c.deadline,CASE WHEN a.brand_accepted=1 AND a.creator_accepted=1 THEN CASE WHEN a.plan_version IS NULL THEN c.brief ELSE a.deliverables END ELSE 'Full guidance becomes available after both parties accept.' END AS brief,CASE WHEN a.brand_accepted=1 AND a.creator_accepted=1 THEN c.goal ELSE '' END AS goal FROM campaigns c JOIN agreements a ON a.campaign_id=c.id WHERE a.creator=?",uid));
 if(path==='/api/campaigns'&&req.method==='POST'){role('brand');return send(201,insert('campaigns',{id:id(),brand:uid,title:str(body,'title',150),brief:str(body,'brief',10000),goal:str(body,'goal',2000),deadline:date(body,'deadline'),budget:num(body,'budget'),created_at:now()}));}
 if(path==='/api/agreements'&&req.method==='GET'){const rows=all('SELECT a.*,c.brand,c.title AS campaign_title FROM agreements a JOIN campaigns c ON c.id=a.campaign_id WHERE a.creator=? OR c.brand=? ORDER BY a.created_at DESC',uid,uid);return send(200,rows.map(agreementView));}
 if(path==='/api/agreements'&&req.method==='POST'){
 role('brand');const c=campaign(str(body,'campaign_id',100),uid),creator=str(body,'creator',100);const other=one("SELECT u.id FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.id=? AND u.role='creator' AND (p.is_public=1 OR EXISTS(SELECT 1 FROM interests i WHERE i.status='accepted' AND ((i.sender=u.id AND i.recipient=?) OR (i.recipient=u.id AND i.sender=?))))",creator,uid,uid);if(!other)fail(400,'Creator must be discoverable or have accepted interest');
 if(one('SELECT id FROM agreements WHERE campaign_id=? AND creator=?',c.id,creator))fail(409,'Agreement already exists');
 const revisions=num(body,'revisions',0,100);if(!Number.isInteger(revisions))fail(400,'Revisions must be an integer');
 return send(201,insert('agreements',{id:id(),campaign_id:c.id,creator,fee:num(body,'fee'),currency:choice(body,'currency',['INR','USD','EUR','GBP']),deliverables:str(body,'deliverables',4000),rights:str(body,'rights',4000),revisions,deadline:date(body,'deadline'),brand_accepted:0,creator_accepted:0,payment_status:'unpaid',payment_note:'',created_at:now()}));
 }
 const am=path.match(/^\/api\/agreements\/([^/]+)(?:\/(accept|payment|submissions|metrics))?$/);
 if(am){const a=agreement(am[1],uid);
 if(!am[2]&&req.method==='GET')return send(200,agreementView(a));
 if(am[2]==='accept'&&req.method==='POST'){
 if(a.invitation&&u.role==='creator'&&!a.creator_accepted){
   if(!one("SELECT id FROM interests WHERE id=? AND status='pending'",a.invitation)||!u.is_public)fail(409,'Invitation declined or profile withdrawn.');
   transaction(()=>{
     update('interests',{status:'accepted'},'id',a.invitation);
     update('agreements',{creator_accepted:1},'id',a.id);
   });
   return send(200,agreementView(agreement(a.id,uid)));
 }
 update('agreements',u.role==='brand'?{brand_accepted:1}:{creator_accepted:1},'id',a.id);return send(200,agreementView(agreement(a.id,uid)));}
 if(am[2]==='payment'&&req.method==='PUT'){role('brand');update('agreements',{payment_status:choice(body,'status',['unpaid','invoiced','paid','disputed']),payment_note:str(body,'note',2000)},'id',a.id);return send(200,{ok:true});}
 if(am[2]==='submissions'&&req.method==='POST'){
 role('creator');accepted(a);let url=a.invitation?'':str(body,'delivery_url',1000,false);if(url&&!/^https?:\/\//i.test(url))fail(400,'Delivery URL must use http or https');const version=(one('SELECT MAX(version) AS v FROM submissions WHERE agreement_id=?',a.id).v||0)+1;
 let reel_job=null;
 if(a.invitation){
   reel_job=str(body,'reel_job',64);
   const previous=agreementView(a);
   if(body.base!==(previous.latest_submission?.id||'')||version>a.revisions+1||(version>1&&previous.approval_status!=='changes_requested'))
     fail(409,'Check the latest review and remaining revision allowance.');
   if(!one(`SELECT j.id FROM reel_jobs j JOIN reels r USING(project) JOIN reel_exports e ON e.job=j.id
      WHERE j.id=? AND j.owner=? AND j.state='ready' AND r.approved=j.version`,reel_job,uid)
      ||one('SELECT id FROM submissions WHERE agreement_id=? AND reel_job=?',a.id,reel_job))
     fail(409,'Choose a new approved and exported cut.');
   url='';
 }
 return send(201,insert('submissions',{id:id(),reel_job,agreement_id:a.id,creator:uid,version,content:str(body,'content',20000),delivery_url:url,created_at:now()}));
 }
 if(am[2]==='metrics'&&req.method==='GET')return send(200,all('SELECT * FROM metrics WHERE agreement_id=?',a.id));
 }
 const sm=path.match(/^\/api\/submissions\/([^/]+)\/review$/);
 if(sm&&req.method==='POST'){
 role('brand');const s=one('SELECT * FROM submissions WHERE id=?',sm[1]);if(!s)fail(404,'Submission not found');const a=agreement(s.agreement_id,uid);accepted(a);const latest=one('SELECT MAX(version) AS v FROM submissions WHERE agreement_id=?',a.id);if(latest.v!==s.version)fail(409,'Only the latest version can be reviewed');
 if(a.invitation&&one('SELECT id FROM reviews WHERE submission_id=?',s.id))fail(409,'Already reviewed.');
 return send(201,insert('reviews',{id:id(),submission_id:s.id,brand:uid,decision:choice(body,'decision',['approved','changes_requested']),note:str(body,'note',4000),created_at:now()}));
 }
 if(path==='/api/metrics'&&req.method==='GET')return send(200,all('SELECT * FROM metrics WHERE owner=? ORDER BY observed_at DESC',uid));
 if(path==='/api/metrics'&&req.method==='POST'){
 if(!u.analytics_consent)fail(409,'Enable private analytics storage in your profile first');
 const exp=body.experiment_id||null,aid=body.agreement_id||null;if((!!exp)===(!!aid))fail(400,'Choose one experiment or agreement');
 if(exp&&!one('SELECT id FROM experiments WHERE id=? AND owner=?',exp,uid))fail(404,'Experiment not found');if(aid){const a=agreement(aid,uid);accepted(a);}
 const state=choice(body,'evidence_state',['observed','participant-reported','estimated','missing','unknown','not applicable']);const missing=['missing','unknown','not applicable'].includes(state);const value=num(body,'value',0,1e15,true);if(missing&&value!==null)fail(400,'Missing observations must have a null value');if(!missing&&value===null)fail(400,'Measured observations require a value');
 const denominator=num(body,'denominator',0,1e15,true),numerator=num(body,'numerator',0,1e15,true);if(denominator===0&&value!==null)fail(400,'A zero denominator is undefined; record missing instead');const sample=num(body,'sample_size',0,1e12,true);if(sample!==null&&!Number.isInteger(sample))fail(400,'Sample size must be an integer');
 return send(201,insert('metrics',{id:id(),owner:uid,experiment_id:exp,agreement_id:aid,platform:str(body,'platform',80),surface:str(body,'surface',80),name:str(body,'name',150),definition:str(body,'definition',2000),value,unit:str(body,'unit',80),numerator,denominator,sample_size:sample,observed_at:date(body,'observed_at'),post_age_hours:num(body,'post_age_hours',0,1e9,true),distribution:choice(body,'distribution',distributions),evidence_state:state,missing_reason:str(body,'missing_reason',2000,missing),source:str(body,'source',2000),attribution_window:str(body,'attribution_window',1000,false),created_at:now()}));
 }
 const rm=path.match(/^\/api\/campaigns\/([^/]+)\/report$/);
 if(rm&&req.method==='GET'){
 const c=campaign(rm[1],uid);const aa=all('SELECT * FROM agreements WHERE campaign_id=?',c.id).map(agreementView),metrics=all('SELECT m.* FROM metrics m JOIN agreements a ON a.id=m.agreement_id WHERE a.campaign_id=?',c.id);
 return send(200,{campaign:c,creators:aa.length,accepted:aa.filter(a=>a.creator_accepted&&a.brand_accepted).length,approved_latest:aa.filter(a=>a.approval_status==='approved').length,delivered:aa.filter(a=>a.latest_submission?.delivery_url).length,fees:aa.reduce((o,a)=>(o[a.currency]=(o[a.currency]||0)+a.fee,o),{}),payment_statuses:aa.map(a=>({agreement:a.id,status:a.payment_status,note:a.payment_note})),metrics,missing_observations:metrics.filter(m=>m.value===null).length,recommendations:[metrics.length?'Review observations separately by platform, surface, age and paid/organic status before selecting the next test.':'Import creator-provided observations before judging performance.',aa.some(a=>a.approval_status==='changes_requested')?'Resolve requested edits before delivery.':'Confirm rights and disclosure before manual publication.', 'Choose one change for the next campaign. Attributed orders are not evidence of causal lift.'],caution:'Manual records only; no payment verification, causal lift estimate, or automatic posting.'});
 }
 if(path==='/api/export'&&req.method==='GET'){
 insert('privacy_requests',{id:id(),owner:uid,kind:'export',status:'completed',created_at:now()});return send(200,{exported_at:now(),campaign_plans:all('SELECT p.* FROM campaign_plans p JOIN campaigns c ON p.campaign_id=c.id WHERE c.brand=?',uid),studio_defaults:one('SELECT settings FROM studio_defaults WHERE owner=?',uid)?.settings||null,agent_preferences:agents.preferences(uid),agent_conversations:agents.exportRuns(uid),agent_loops:loops.list(uid),profile:u,projects:all('SELECT * FROM projects WHERE owner=?',uid),workflows:all('SELECT * FROM workflow_runs WHERE owner=?',uid),experiments:all('SELECT * FROM experiments WHERE owner=?',uid),metrics:all('SELECT * FROM metrics WHERE owner=?',uid),interests:all('SELECT * FROM interests WHERE sender=? OR recipient=?',uid,uid),campaigns:all('SELECT * FROM campaigns WHERE brand=?',uid),agreements:all('SELECT a.*,c.brand FROM agreements a JOIN campaigns c ON c.id=a.campaign_id WHERE a.creator=? OR c.brand=?',uid,uid).map(agreementView),privacy_requests:all('SELECT * FROM privacy_requests WHERE owner=?',uid)});
 }
 if(path==='/api/account'&&req.method==='DELETE'){
 if(str(body,'confirmation',100)!=='DELETE MY ACCOUNT')fail(400,'Type DELETE MY ACCOUNT');if(!passwordMatches(str(body,'password',256),one('SELECT password FROM users WHERE id=?',uid).password))fail(403,'Incorrect password');agents.stop(uid);transaction(()=>run('DELETE FROM users WHERE id=?',uid));res.setHeader('Set-Cookie','loopy_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return send(200,{deleted:true});
 }
 fail(404,'Endpoint not found');
 }catch(e){if(!e.status)console.error(e);send(e.status||500,{error:e.status?e.message:'Unexpected server error'});}
 });
 // Single-process worker. Keep tests and embedded apps deterministic unless started.
 return {server,db,loops};
}
