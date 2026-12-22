import {checkGraphics,suggestGraphics,transcribe,composite} from './footage.js';
import {inspectStudio,studioPlan,memory,compose} from './studio.js';
import {timelineSkill} from './timeline.js';
import {socialPlan} from './social-edit.js';
import {rankOpening} from './visual-rank.js';
import {evidence,choose,applyPicture,receipt} from './edit-plan.js';
import {createHash} from 'node:crypto';
import {warm,warmVersion,render,inspectSound} from './reel-media.js';

export function createDirector({directorModel,one,run,transaction,id,now,fail,str,stream}){
  run("UPDATE reel_proposals SET state='failed' WHERE state='running'");
  function revision(uid,ref){
    const row=one(`SELECT j.*,r.selected FROM reel_jobs j JOIN reels r USING(project)
      WHERE j.id=? AND j.owner=? AND j.state='ready'`,ref,uid);
    if(!row)fail(404,'Revision unavailable');
    return row;
  }
  function loader(uid){
    const cache=new Map();
    return asset=>{
      if(!cache.has(asset)){
        const row=one('SELECT duration_ms,media FROM reel_assets WHERE owner=? AND id=?',uid,asset);
        if(!row||createHash('sha256').update(uid).update(row.media).digest('hex')!==asset)
          fail(422,'Source clip unavailable or changed. Check the original cut.');
        cache.set(asset,row);
      }
      return cache.get(asset);
    };
  }
  function validateSources(uid,base,load=loader(uid)){
    const cuts=JSON.parse(base.cuts),extended=JSON.parse(base.picture).studio||JSON.parse(base.picture).take;
    if(!extended&&cuts.length!==3)fail(422,'Invalid timeline');
    return cuts.map(({asset,start,end})=>{
      const row=load(asset);
      if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>row.duration_ms||end-start<400||(!extended&&end-start>3000))
        fail(422,'Source clip unavailable or changed. Check the original cut.');
      return {asset,start,end,...row};
    });
  }
  function proposal(uid,hash,media=false){
    const row=one(`SELECT p.id,p.base,p.project,p.inputs,p.state,p.applied${media?',p.mp4,p.srt':''}
      FROM reel_proposals p JOIN projects ON projects.id=p.project WHERE p.id=? AND projects.owner=?`,hash,uid);
    if(!row)fail(404,'Proposal unavailable');
    const {operations,evidenceIds=[],prior=null,planner}=JSON.parse(row.inputs);
    const simple=operations.length===1&&operations[0].type==='grade';
    return {...row,status:'propose',operations,evidenceIds,prior,planner,simple,receipt:receipt(operations),
      error:row.state==='failed'?(simple?'Warm preview failed. Your original is available. Try again.':
        'Preview failed. Check caption length and source clips. Your original is safe.'):null};
  }
  function requireCurrent(base,undo=false){
    if(base.selected!==base.version||one("SELECT 1 FROM reel_jobs WHERE project=? AND state='running'",base.project))
      fail(409,undo?'A newer edit prevents automatic undo. Inspect the earlier revision.':
        'The draft changed. Generate a new proposal on the latest revision.');
  }
  async function propose(uid,body){
    const base=revision(uid,str(body,'base',64));
    if(JSON.parse(base.picture).studio&&!body.studio)fail(409,'Use Studio 2.0 for this sequence.');
    const pic=JSON.parse(base.picture);
    if(!!pic.take!==!!body.graphics)fail(409,'Choose the editor for this project.');
    const objective=body.graphics||body.studio||body.social||body.timeline?'':str(body,'instruction',200).replace(/\s+/g,' ');
    const load=loader(uid),clips=validateSources(uid,base,load);
    const cuts=JSON.parse(base.cuts);
    let plan,prior=null;
    if('prior' in body){
      prior=proposal(uid,str(body,'prior',64));
      if(prior.base!==base.id||prior.state!=='ready'||prior.applied)fail(409,'Start from the current draft.');
    }
    if(body.graphics){
      requireCurrent(base);
      if(Object.keys(body).some(k=>!['base','graphics'].includes(k)))fail(400,'Choose one edit.');
      const graphics=checkGraphics(body.graphics,pic.take.ms,fail);
      if(JSON.stringify(graphics)===JSON.stringify(pic.graphics))fail(422,'No changes to preview.');
      plan={operations:[{type:'graphics',graphics}],planner:'Spark graphics',renderer:'graphics-1'};
    }else if(body.studio){
      requireCurrent(base);
      if(body.instruction||body.timeline||body.social||prior)fail(400,'Choose one edit path.');
      plan={operations:[studioPlan(body.studio,base,load,fail)],planner:'Studio 2.0',renderer:'studio2-1'};
    }else if(body.timeline){
      requireCurrent(base);
      if(body.instruction||body.social||prior)fail(400,'Choose one edit path.');
      const op=timelineSkill('preview',{role:'creator',owner:uid,base,clips,fail},body.timeline);
      plan={operations:[op],planner:'Timeline',renderer:'timeline-1'};
    }else if(body.social){
      requireCurrent(base);
      if(prior||body.instruction)fail(400,'Choose one edit at a time.');
      plan={operations:[socialPlan(body.social,fail)],planner:'Studio',renderer:'studio-1'};
    }else if(directorModel){
      requireCurrent(base);
      const packet=evidence(uid,base,clips);
      const planner=directorModel.visual?rankOpening:choose;
      const reply=await planner({model:directorModel,packet,objective,clips,prior:prior&&JSON.parse(prior.inputs),fail});
      if(reply.status!=='propose')return reply;
      plan={...reply,planner:directorModel.fixture?'Offline test':'Local AI',prior:prior?.id??null,renderer:'picture-1',preset:warmVersion,
        evidence:[...packet.timeline,...packet.observations,...packet.captions,...packet.transcript]};
    }else{
      if(prior||!/^make it warmer(?: and keep my opening line)?[.!]?$/i.test(objective))
        fail(422,'Only Warm is supported without local AI. Start with SPARK_MODEL configured.');
      if(base.grade!=='Neutral')fail(422,'This cut already has the Warm grade.');
      plan={...warmVersion,planner:'Warm only · no AI',operations:[{type:'grade',from:base.grade,to:'Warm'}]};
    }
    if(directorModel?.visual)requireCurrent(revision(uid,base.id));
    const inputs=JSON.stringify({project:base.project,base:base.id,cuts,...plan});
    const hash=createHash('sha256').update(inputs).digest('hex');
    const existing=one('SELECT state FROM reel_proposals WHERE id=?',hash);
    if(existing&&existing.state!=='failed')return proposal(uid,hash);
    requireCurrent(base);
    run(`INSERT INTO reel_proposals(id,project,base,inputs,prior,state) VALUES(?,?,?,?,?,'running')
      ON CONFLICT(id) DO UPDATE SET state='running' WHERE state='failed'`,hash,base.project,base.id,inputs,prior?.id??null);
    try{
      const next=applyPicture(base,plan.operations);
      let bytes=base.mp4,srt=base.srt;
      if(body.graphics){
        const output=await composite(clips[0].media,pic.take,plan.operations[0].graphics);
        bytes=output.mp4;srt=output.srt;
      }else if(next.picture!==base.picture||next.cuts){
        const sources=next.cuts?JSON.parse(next.cuts).map(c=>({...c,media:load(c.asset).media})):clips;
        const output=await render(sources,base.caption,JSON.parse(next.picture),plan.operations[0].locked===false?undefined:base.mp4);
        if(!body.studio&&!body.timeline&&!body.social&&output.srt!==base.srt)throw Error('Caption timing changed');
        bytes=output.mp4;srt=output.srt;
      }
      if(next.grade==='Warm')bytes=await warm(bytes);
      run("UPDATE reel_proposals SET state='ready',mp4=?,srt=? WHERE id=? AND state='running'",bytes,srt,hash);
    }catch{
      run("UPDATE reel_proposals SET state='failed' WHERE id=? AND state='running'",hash);
    }
    if(body.graphics||directorModel?.visual||body.timeline||body.studio)requireCurrent(revision(uid,base.id));
    return proposal(uid,hash);
  }
  function append(uid,base,source,action){
    const ref=id(),version=base.version+1;
    const moved=run('UPDATE reels SET selected=? WHERE project=? AND selected=?',version,base.project,base.version);
    if(!moved.changes)fail(409,'Draft changed. Reopen the Reel.');
    run(`INSERT INTO reel_jobs(id,owner,request_key,payload,project,version,cuts,caption,state,mp4,srt,grade,parent,action,picture)
      VALUES(?,?,?,?,?,?,?,?,'ready',?,?,?,?,?,?)`,ref,uid,id(),JSON.stringify({action,base:base.id}),
      base.project,version,source.cuts,source.caption,source.mp4,source.srt,source.grade,base.id,action,source.picture);
    run('UPDATE projects SET updated_at=? WHERE id=?',now(),base.project);
    return ref;
  }
  return async ({req,res,route,body,uid,send})=>{
    if(route==='/graphics'&&req.method==='POST'){
      const base=revision(uid,str(body,'base',64));
      requireCurrent(base);
      const {take}=JSON.parse(base.picture);
      if(!take)fail(409,'Import a camera take first.');
      let result;
      if(body.action==='transcribe'){
        if(!take.audio)fail(422,'No soundtrack. Enter captions manually.');
        const cues=await transcribe(validateSources(uid,base)[0].media,body.locale,take.ms,fail);
        if(!cues.length)fail(422,'No speech recognized. Check language or enter captions.');
        result={cues};
      }else if(body.action==='suggest'){
        result=await suggestGraphics(checkGraphics(body.graphics,take.ms,fail),str(body,'prompt',600),take.ms,fail);
      }else fail(400,'Choose transcription or a draft.');
      requireCurrent(revision(uid,base.id));
      return send(200,result);
    }
    if(route==='/defaults'&&req.method==='POST')return send(200,transaction(()=>memory(one,run,uid,body,fail)));
    if(route==='/studio'&&req.method==='POST'){
      const base=revision(uid,str(body,'base',64));
      requireCurrent(base);
      if(JSON.parse(base.picture).take)fail(409,'Use the footage editor.');
      if(body.inspect===true){
        const report=await inspectSound(base.mp4);
        requireCurrent(revision(uid,base.id));
        return send(200,report);
      }
      if(body.instruction!==undefined){
        if(!body.studio||typeof body.studio!=='object')fail(422,'Choose a Studio timeline.');
        return send(200,compose(body.studio,body.instruction,base,loader(uid),fail));
      }
      const defaults=memory(one,run,uid,null,fail);
      return send(200,{...inspectStudio(base,validateSources(uid,base),defaults.settings,fail),defaults});
    }
    if(route==='/timeline'&&req.method==='POST'){
      const base=revision(uid,str(body,'base',64));
      requireCurrent(base);
      if(JSON.parse(base.picture).studio||JSON.parse(base.picture).take)fail(409,'Use Studio 2.0 for this sequence.');
      return send(200,timelineSkill(body.brief?'draft':'inspect',{role:'creator',owner:uid,base,clips:validateSources(uid,base),fail},body));
    }
    const match=route.match(/^\/proposals\/([a-f0-9]{64})(\/preview)?$/);
    if(match&&req.method==='GET'){
      const p=proposal(uid,match[1],!!match[2]);
      if(!match[2])return send(200,p);
      if(p.state!=='ready')fail(404,'Preview unavailable');
      return stream(req,res,p.mp4);
    }
    const allowed={'/proposals':['base','instruction','prior','social','timeline','studio','graphics'],'/apply':['proposal'],'/undo':['revision']}[route];
    if(!allowed||req.method!=='POST')fail(404,'Unknown proposal action');
    if(Object.keys(body).some(k=>!allowed.includes(k)))fail(400,'Unexpected edit fields. Text, timing and audio are locked.');
    if(route==='/proposals'){
      const result=await propose(uid,body);
      return send(result.state==='failed'?422:result.state==='running'?202:200,result);
    }
    const result=transaction(()=>{
      if(route==='/undo'){
        const applied=revision(uid,str(body,'revision',64));
        if(applied.action!=='apply')fail(409,'Choose an applied edit to undo.');
        requireCurrent(applied,true);
        const parent=revision(uid,applied.parent);
        return append(uid,applied,parent,'undo');
      }
      const p=proposal(uid,str(body,'proposal',64),true);
      if(p.applied)return p.applied;
      if(p.state!=='ready')fail(409,'Preview is unavailable.');
      const base=revision(uid,p.base);
      requireCurrent(base);
      const load=loader(uid);
      validateSources(uid,base,load);
      if(p.operations[0].type==='studio2')for(const c of p.operations[0].cuts)load(c.asset);
      const ref=append(uid,base,{...base,mp4:p.mp4,srt:p.srt??base.srt,...applyPicture(base,p.operations)},'apply');
      run('UPDATE reel_proposals SET applied=? WHERE id=?',ref,p.id);
      return ref;
    });
    return send(200,{revision:result});
  };
}
