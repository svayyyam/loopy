import {templatePack,validateTemplate} from './template-pack.js';
import {evidence} from './edit-plan.js';

const define=(input,output,permission,timeoutMs)=>Object.freeze({
  role:'creator',version:1,input,output,permission,provider:'local',timeoutMs
});
export const registry=Object.freeze({
  inspect:define('owned ready revision','shot ranges and authored evidence','read own media',3000),
  draft:define('revision and brief','three source slots with title ranges','read own media',3000),
  preview:define('revision and three slots','validated timeline operation','preview own draft',3000)
});
const duration=c=>c.end-c.start;
const total=rows=>rows.reduce((sum,c)=>sum+duration(c),0);

export function timelineSkill(name,{role,owner,base,clips,fail},input={}){
  const skill=Object.hasOwn(registry,name)&&registry[name];
  if(!skill||skill.role!==role||owner!==base.owner||base.state!=='ready')fail(403,'Creator revision required');
  const deadline=Date.now()+skill.timeoutMs;
  const picture=JSON.parse(base.picture);
  if(picture.opening)fail(409,'This revision has an independent opening. Undo that edit before changing the timeline.');
  const {observations,transcript:fixture}=evidence(owner,base,clips);
  // Once the picture is detached, the first visual slot cannot prove speech.
  const transcript=picture.independent?[]:fixture;
  const slots=clips.map((c,i)=>({
    source:i,start:c.start,end:c.end,limit:c.duration_ms,
    text:picture.social?.lines[i]||base.caption,
    from:picture.windows?.[i].from??0,to:picture.windows?.[i].to??duration(c),
    note:observations.find(o=>o.clip==='clip'+(i+1))?.note||''
  }));
  const result={base:base.id,slots,locked:true,transcript,provider:transcript.length?'Authored test transcript':'No transcript available',version:skill.version};
  if(name==='inspect'){
    if(input.template){
      const pack=templatePack(input.template,fail);
      result.template={id:pack.id,version:pack.version};
      result.sources=slots;
      result.slots=pack.slots.map(slot=>({slotId:slot.id,note:slot.label,text:slot.text,source:-1}));
      result.provider='Proof-first product Reel';
    }
    return result;
  }
  if(name==='draft'){
    if(input.brief==='proof'){
      const proof=observations.find(o=>o.id.startsWith('overhead_'));
      if(!proof)fail(422,'No verified payoff shot. Keep the original or choose the order manually.');
      const index=Number(proof.clip.slice(4))-1;
      if(!index)fail(422,'The payoff already opens this cut.');
      slots.unshift(...slots.splice(index,1));
      // The fixture voice stays at the beginning of the locked soundtrack.
      if(!picture.social&&!picture.windows&&transcript.length)slots[0].to=Math.min(transcript[0].end,duration(slots[0]));
      result.provider='Authored packing fixture · no AI';
    }else if(input.brief==='tight'){
      if(picture.independent)fail(409,'Original audio is locked to this version.');
      result.locked=false;
      for(const c of slots.slice(1)){
        c.end=c.start+Math.max(400,Math.floor(duration(c)*0.8/40)*40);
        c.to=Math.min(c.to,duration(c));
      }
      result.provider='Timing rule · trims the last two shots with their sound';
    }else fail(400,'Choose a supported brief.');
    input=result;
  }
  const {slots:rows,locked}=input;
  const template=input.template?validateTemplate(input.template,rows,clips,locked,fail):null;
  if(typeof locked!=='boolean'||!Array.isArray(rows)||rows.length!==3||new Set(rows.map(r=>r?.source)).size!==3)
    fail(400,'Use every source slot once.');
  if(picture.independent&&!locked)fail(409,'Keep the independent soundtrack locked.');
  const cuts=[],windows=[],lines=[];
  for(const r of rows){
    if(![r?.source,r?.start,r?.end,r?.from,r?.to].every(Number.isSafeInteger))fail(400,'Enter whole milliseconds.');
    const source=clips[r.source];
    if(!source||r.start<0||r.end>source.duration_ms||duration(r)<400||duration(r)>3000)
      fail(422,'Each shot must be 400–3000 ms inside its source.');
    if(r.from<0||r.to>duration(r)||r.to-r.from<200||typeof r.text!=='string'||!r.text.trim()||
       r.text.length>42||/[<>\x00-\x1f]/.test(r.text))fail(422,'Use a short title and at least 200 ms inside its shot.');
    cuts.push({asset:source.asset,start:r.start,end:r.end});
    windows.push({from:r.from,to:r.to});
    lines.push(r.text.trim());
  }
  if(locked&&total(cuts)!==total(clips))fail(422,'Keep total length unchanged or unlock audio to trim sound with picture.');
  if(Date.now()>deadline)fail(503,'Planning timed out.');
  if(name==='draft')return result;
  const changed=JSON.stringify(cuts)!==base.cuts;
  if(!changed&&rows.every((r,i)=>r.text.trim()===slots[i].text&&r.from===slots[i].from&&r.to===slots[i].to))
    fail(422,'Nothing changed. Adjust a range, shot order or title first.');
  return {type:'timeline',template,cuts,windows,lines,locked:locked||!changed,independent:!!picture.independent||locked&&changed};
}
