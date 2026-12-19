import {rankOpening} from './visual-rank.js';
import {evidence,choose,applyPicture,receipt} from './edit-plan.js';
import {createHash} from 'node:crypto';
import {warm,warmVersion,render} from './reel-media.js';

export function createDirector({directorModel,one,run,transaction,id,now,fail,str,stream}){
  run("UPDATE reel_proposals SET state='failed' WHERE state='running'");
  function revision(uid,ref){
    const row=one(`SELECT j.*,r.selected FROM reel_jobs j JOIN reels r USING(project)
      WHERE j.id=? AND j.owner=? AND j.state='ready'`,ref,uid);
    if(!row)fail(404,'Revision unavailable');
    return row;
  }
  function validateSources(uid,base){
    const cuts=JSON.parse(base.cuts);
    if(cuts.length!==3)fail(422,'Invalid timeline');
    return cuts.map(({asset,start,end})=>{
      const row=one('SELECT duration_ms,media FROM reel_assets WHERE owner=? AND id=?',uid,asset);
      if(!row||createHash('sha256').update(uid).update(row.media).digest('hex')!==asset||
         !Number.isInteger(start)||!Number.isInteger(end)||start<0||end>row.duration_ms||end-start<400||end-start>3000)
        fail(422,'Source clip unavailable or changed. Check the original cut.');
      return {asset,start,end,...row};
    });
  }
  function proposal(uid,hash,media=false){
    const row=one(`SELECT p.id,p.base,p.project,p.inputs,p.state,p.applied${media?',p.mp4':''}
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
    const objective=str(body,'instruction',200).replace(/\s+/g,' ');
    const clips=validateSources(uid,base);
    const cuts=JSON.parse(base.cuts);
    let plan,prior=null;
    if('prior' in body){
      prior=proposal(uid,str(body,'prior',64));
      if(prior.base!==base.id||prior.state!=='ready'||prior.applied)fail(409,'Start from the current draft.');
    }
    if(directorModel){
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
      let bytes=base.mp4;
      if(next.picture!==base.picture){
        const output=await render(clips,base.caption,JSON.parse(next.picture),base.mp4);
        if(output.srt!==base.srt)throw Error('Caption timing changed');
        bytes=output.mp4;
      }
      if(next.grade==='Warm')bytes=await warm(bytes);
      run("UPDATE reel_proposals SET state='ready',mp4=? WHERE id=? AND state='running'",bytes,hash);
    }catch{
      run("UPDATE reel_proposals SET state='failed' WHERE id=? AND state='running'",hash);
    }
    if(directorModel?.visual)requireCurrent(revision(uid,base.id));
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
    const match=route.match(/^\/proposals\/([a-f0-9]{64})(\/preview)?$/);
    if(match&&req.method==='GET'){
      const p=proposal(uid,match[1],!!match[2]);
      if(!match[2])return send(200,p);
      if(p.state!=='ready')fail(404,'Preview unavailable');
      return stream(req,res,p.mp4);
    }
    const allowed={'/proposals':['base','instruction','prior'],'/apply':['proposal'],'/undo':['revision']}[route];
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
      validateSources(uid,base);
      const ref=append(uid,base,{...base,mp4:p.mp4,...applyPicture(base,p.operations)},'apply');
      run('UPDATE reel_proposals SET applied=? WHERE id=?',ref,p.id);
      return ref;
    });
    return send(200,{revision:result});
  };
}
