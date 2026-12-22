import test from 'node:test';
import assert from 'node:assert/strict';
import {timelineSkill,registry} from '../src/timeline.js';
import {premiumPlanner} from '../src/model.js';
const clips=[1,2,3].map(i=>({asset:'fake'+i,start:0,end:2400,duration_ms:3000}));
const base={owner:'u',state:'ready',id:'r',picture:'{}',cuts:JSON.stringify(clips.map(({asset,start,end})=>({asset,start,end}))),caption:'A',srt:'1\n00:00:00,000 --> 00:00:07,200\nA'};
const args={role:'creator',owner:'u',base,clips,fail:(code,msg)=>{throw Error(msg);}};
test('timeline skills check ownership, evidence and typed ranges',()=>{
 for(const name of Object.keys(registry)){
   assert.throws(()=>timelineSkill(name,{...args,role:'brand'}));
   assert.throws(()=>timelineSkill(name,{...args,owner:'other'}));
 }
 assert.throws(()=>timelineSkill('draft',args,{brief:'proof'}),/No verified/);
 const data=timelineSkill('inspect',args);
 assert.deepEqual(data.transcript,[]);
 assert.throws(()=>timelineSkill('preview',args,data),/Nothing changed/);
 for(const patch of [{source:1},{source:9},{start:-1},{end:3001},{end:0.1},{from:2399},{to:2700},{text:'<a>'}]){
   const copy=structuredClone(data);Object.assign(copy.slots[0],patch);
   assert.throws(()=>timelineSkill('preview',args,copy));
 }
 const draft=timelineSkill('draft',args,{brief:'tight'});
 assert.throws(()=>timelineSkill('preview',args,{...draft,locked:true}),/total length/);
 assert.equal(timelineSkill('preview',args,draft).cuts[1].end,1920);
});
test('premium adapters require explicit authorization and accept only brief names',async()=>{
 assert.throws(()=>premiumPlanner());
 for(const provider of ['openai','anthropic']){
   let calls=0;
   const planner=premiumPlanner({provider,model:'test-only',authorize:({brief})=>brief==='ok',
     transport:async({body})=>{calls++;assert.ok(!JSON.stringify(body).includes('secret'));return {content:[{text:'proof'}],output_text:'tight'};}});
   await assert.rejects(planner({brief:'denied'}));assert.equal(calls,0);
   assert.equal(await planner({brief:'ok',media:'secret'}),provider==='openai'?'tight':'proof');
 }
});
