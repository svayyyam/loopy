import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.js';
import {studioPlan,inspectStudio,compose} from '../src/studio.js';
import {subtitleTrack} from '../src/studio-render.js';
const fail=(status,message)=>{throw Error(message);};
const clips=[0,1,2].map(i=>({asset:'clip'+i,start:400,end:3400,duration_ms:30000}));
const base={cuts:JSON.stringify(clips.map(({asset,start,end})=>({asset,start,end}))),picture:'{}',caption:'Demo'};
const load=id=>clips.find(c=>c.asset===id)||fail(422,'unavailable');
const {draft}=inspectStudio(base,clips,null,fail);

test('Studio uses one grid and output clock for manual edits and commands',()=>{
 const {draft:short}=compose(draft,'Shorten opening by 400 ms and keep audio',base,load,fail);
 assert.equal(short.cuts[0].end,3000);
 assert.equal(short.cuts[1].start,0);
 const op=studioPlan(short,base,load,fail);
 assert.ok(op.locked&&op.independent);
 assert.equal(op.duration,9000);
 assert.match(subtitleTrack(op.studio.cues),/00:00:00,000 --> 00:00:03,000/);
 assert.throws(()=>compose(draft,'shorten the opening and keep my product visible',base,load,fail),/cannot verify/);
 assert.throws(()=>compose(draft,'shorten opening by 480 ms and keep audio',base,load,fail),/unused footage/);
 for(const patch of [{start:1},{start:-40},{end:3040},{end:120},{text:'<b>'},{text:' '}]){
   const d=structuredClone(draft);
   Object.assign(d.cues[0],patch);
   assert.throws(()=>studioPlan(d,base,load,fail));
 }
 assert.throws(()=>studioPlan({...draft,locked:false},{...base,picture:'{"independent":true}'},load,fail));
});
test('limits are enforced before render and a source cannot be substituted',()=>{
 const full={...draft,locked:false,cuts:Array(12).fill({asset:'clip1',start:0,end:5000})};
 assert.equal(studioPlan(full,base,load,fail).duration,60000);
 for(const cuts of [[],[...full.cuts,full.cuts[0]],[{asset:'foreign',start:0,end:400}],
    [{...full.cuts[0],end:5040},...full.cuts.slice(1)],[{...full.cuts[0],end:30040}]]){
   assert.throws(()=>studioPlan({...full,cuts},base,load,fail));
 }
 assert.throws(()=>studioPlan({...full,locked:true},base,load,fail));
 assert.throws(()=>studioPlan({...draft,pack:'unknown'},base,load,fail));
});
test('Studio memory is explicit, versioned, creator-only, revocable and free of campaign text',async t=>{
 const {server,db}=createApp();
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(()=>{server.close();db.close();});
 const url='http://127.0.0.1:'+server.address().port+'/api/';
 async function account(name,role='creator'){
   const r=await fetch(url+'register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,role,email:name+'@example.test',password:'studio test 123'})});
   const headers={'Content-Type':'application/json',Cookie:r.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':(await r.json()).csrf};
   return body=>fetch(url+'reels/defaults',{method:'POST',headers,body:JSON.stringify(body)});
 }
 const me=await account('owner'),other=await account('artist'),brand=await account('brand','brand');
 const input={...draft,version:0,private:'campaign note'};
 assert.equal((await brand(input)).status,403);
 assert.deepEqual((await (await me(input)).json()).settings,{pack:'nocturne',motion:'subtle',position:'lower'});
 assert.equal((await me(input)).status,409);
 assert.equal((await other({...input,pack:'relay'})).status,200);
 assert.equal((await (await me({forget:true,version:1})).json()).settings,null);
 assert.equal((await me({...input,version:1})).status,409);
 assert.equal(db.prepare('SELECT count(*) AS n FROM studio_defaults WHERE settings IS NOT NULL').get().n,1);
});
