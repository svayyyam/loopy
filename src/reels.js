import {prepareTake} from './footage.js';
import {packing,observation} from './packing.js';
import {createDirector} from './director.js';
import {createHash} from 'node:crypto';
import {ingest,render,warm} from './reel-media.js';

export function stream(req,res,bytes,name){
  const size=bytes.length;
  const headers={'Content-Type':name?.endsWith('.srt')?'application/x-subrip':'video/mp4',
    'Cache-Control':'private, no-store','Accept-Ranges':'bytes'};
  if(name)headers['Content-Disposition']='attachment; filename="'+name+'"';
  const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  if(range){
    const start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]));
    const end=range[1]&&range[2]?Math.min(size-1,Number(range[2])):size-1;
    if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end();}
    headers['Content-Range']=`bytes ${start}-${end}/${size}`;
    bytes=bytes.subarray(start,end+1);
  }
  res.writeHead(range?206:200,{...headers,'Content-Length':bytes.length});
  res.end(bytes);
}

export function createReels({directorModel,one,all,run,transaction,id,now,fail,str}){
  run("UPDATE reel_jobs SET state='failed',error='Render interrupted. Try again.' WHERE state='running'");
  const director=createDirector({directorModel,one,run,transaction,id,now,fail,str,stream});
  const fields='id,project,version,state,error,caption,cuts,grade,parent,action,picture';
  const job=(uid,key)=>one(`SELECT ${fields} FROM reel_jobs WHERE owner=? AND request_key=?`,uid,key);
  return async function handle({req,res,send,path,uid,body}){
    const route=path.slice('/api/reels'.length);
    if(route==='/graphics'||route==='/studio'||route==='/defaults'||route==='/timeline'||route.startsWith('/proposals')||route==='/apply'||route==='/undo')return director({req,res,route,body,uid,send});
    if(req.method==='GET'){
      if(!route)return send(200,all(`SELECT r.*,p.title FROM reels r JOIN projects p ON p.id=r.project
        WHERE p.owner=? ORDER BY p.updated_at DESC`,uid).map(r=>({...r,planner:directorModel?(directorModel.fixture?'Offline test':'Local AI'):'Warm only · no AI',
        jobs:all(`SELECT ${fields},EXISTS(SELECT 1 FROM reel_exports WHERE job=j.id) exported
          FROM reel_jobs j WHERE j.project=? AND j.owner=? ORDER BY rowid DESC`,r.project,uid).map(j=>({...j,packing:JSON.parse(j.cuts).some(c=>observation(uid,c.asset))}))})));
      const [,kind,ref]=route.match(/^\/(assets|preview|mp4|srt)\/([\w-]+)$/)||[];
      if(kind==='assets'){
        const a=one('SELECT media FROM reel_assets WHERE id=? AND owner=?',ref,uid);
        if(a)return stream(req,res,a.media);
      }else if(kind){
        const j=one(`SELECT version,mp4,srt FROM reel_jobs WHERE id=? AND owner=? AND state='ready'
          AND (?='preview' OR EXISTS(SELECT 1 FROM reel_exports WHERE job=?))`,ref,uid,kind,ref);
        if(j)return stream(req,res,kind==='srt'?Buffer.from(j.srt):j.mp4,kind==='preview'?null:`spark-v${j.version}.${kind}`);
      }
      fail(404,'Media unavailable');
    }
    if(req.method!=='POST')fail(405,'Method not allowed');
    if(route==='/take'){
      const chunks=[];
      let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>96*1024*1024)fail(413,'Choose a file under 96 MiB.');
        chunks.push(chunk);
      }
      const {media,take}=await prepareTake(Buffer.concat(chunks)).catch(()=>fail(422,'Choose a readable SDR H.264 or HEVC take, 0.5–60 seconds, up to 1080p.'));
      const asset=createHash('sha256').update(uid).update(media).digest('hex');
      const project=id(),ref=id(),title='Camera take · '+now().slice(0,16).replace('T',' ');
      transaction(()=>{
        run('INSERT OR IGNORE INTO reel_assets VALUES(?,?,?,?)',asset,uid,take.ms,media);
        run('INSERT INTO projects(id,owner,title,topic,language,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',project,uid,title,'Camera take','English',now(),now());
        run('INSERT INTO reels(project,selected) VALUES(?,1)',project);
        run(`INSERT INTO reel_jobs(id,owner,request_key,payload,project,version,cuts,caption,state,mp4,srt,picture)
          VALUES(?,?,?,'{}',?,1,?,?,'ready',?,'',?)`,ref,uid,id(),project,JSON.stringify([{asset,start:0,end:take.ms}]),title,media,JSON.stringify({take}));
      });
      return send(201,{project,revision:ref});
    }
    if(route==='/assets'||route==='/demo'||route==='/packing'){
      const demo=route==='/demo'?body.number:null;
      if(route!=='/assets'&&![1,2,3].includes(body.number))fail(400,'Choose a test clip');
      const chunks=[];
      let size=0;
      if(route==='/packing')chunks.push(packing[body.number-1].bytes);
      if(route==='/assets')for await(const chunk of req){
        size+=chunk.length;
        if(size>12*1024*1024)fail(413,'Choose a clip under 12 MiB');
        chunks.push(chunk);
      }
      const {bytes,duration}=await ingest(Buffer.concat(chunks),demo).catch(e=>
        fail(422,e.code==='ENOENT'?'Install FFmpeg and ffprobe, then retry.':'Cannot read clip. Choose an H.264 MP4 with AAC audio within the limits.'));
      const asset=createHash('sha256').update(uid).update(bytes).digest('hex');
      run('INSERT OR IGNORE INTO reel_assets VALUES(?,?,?,?)',asset,uid,duration,bytes);
      return send(201,{asset,duration});
    }
    if(route==='/approve'||route==='/export'){
      const ref=str(body,'revision',64);
      const j=one(`SELECT j.project,j.version,r.selected,r.approved FROM reel_jobs j JOIN reels r USING(project)
        WHERE j.id=? AND j.owner=? AND j.state='ready'`,ref,uid);
      if(!j)fail(404,'Revision unavailable');
      if(route==='/approve'){
        if(j.selected!==j.version)fail(409,'Preview the latest revision first');
        run('UPDATE reels SET approved=? WHERE project=?',j.version,j.project);
      }else{
        if(j.approved!==j.version)fail(409,'Approve this revision first');
        run('INSERT OR IGNORE INTO reel_exports VALUES(?,?)',ref,now());
      }
      return send(200,{revision:ref,version:j.version});
    }
    if(route!=='/cut')fail(404,'Unknown Reel action');
    const key=str(body,'key',100),payload=JSON.stringify(body);
    const previous=job(uid,key);
    if(previous){
      if(one('SELECT payload FROM reel_jobs WHERE id=?',previous.id).payload!==payload)fail(409,'Request key already used');
      return send(200,previous);
    }
    const caption=str(body,'caption',36);
    if(/[^ -~]|[<>]/.test(caption))fail(400,'Use English text without angle brackets, up to 36 characters.');
    let project=id(),version=1,cuts=body.cuts,grade='Neutral',picture={scale:100,opening:null},lockedAudio;
    if('base' in body){
      const base=one(`SELECT j.project,j.cuts,j.grade,j.picture,j.mp4,j.version,r.selected FROM reel_jobs j JOIN reels r USING(project)
        WHERE j.id=? AND owner=? AND state='ready'`,str(body,'base',64),uid);
      if(!base)fail(404,'Revision unavailable');
      if(base.selected!==base.version||one("SELECT 1 FROM reel_jobs WHERE project=? AND state='running'",base.project))
        fail(409,'Revision changed. Reopen the Reel.');
      if(cuts!==undefined)fail(400,'Only the caption can change');
      grade=base.grade;
      picture=JSON.parse(base.picture);
      if(picture.take)fail(409,'Use the footage editor.');
      if(picture.studio)fail(409,'Edit captions in Studio 2.0.');
      if(picture.windows||picture.social||picture.opening||picture.scale!==100)lockedAudio=base.mp4;
      project=base.project;
      version=base.version+1;
      cuts=JSON.parse(base.cuts);
    }
    if(!Array.isArray(cuts)||cuts.length!==3)fail(400,'Pick three clips');
    const clips=cuts.map(c=>{
      const asset=str(c||{},'asset',64);
      const a=one('SELECT * FROM reel_assets WHERE id=? AND owner=?',asset,uid);
      if(!a)fail(404,'Clip unavailable. Select it again.');
      const {start=0,end=Math.min(a.duration_ms,3000)}=c;
      if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>a.duration_ms||end-start<400||end-start>3000)
        fail(400,'Cut outside clip or length limits');
      return {asset,start,end,media:a.media};
    });
    const timeline=JSON.stringify(clips.map(({asset,start,end})=>({asset,start,end})));
    transaction(()=>{
      if(version===1){
        run('INSERT INTO projects(id,owner,title,topic,language,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
          project,uid,'Spark Reel · '+caption,'Three clips','English',now(),now());
        run('INSERT INTO reels(project) VALUES(?)',project);
      }
      run(`INSERT INTO reel_jobs(id,owner,request_key,payload,project,version,cuts,caption,state,grade,parent,picture)
        VALUES(?,?,?,?,?,?,?,?,'running',?,?,?)`,id(),uid,key,payload,project,version,timeline,caption,grade,body.base??null,JSON.stringify(picture));
    });
    try{
      let {mp4,srt}=await render(clips,caption,picture,lockedAudio);
      if(grade==='Warm')mp4=await warm(mp4);
      transaction(()=>{
        run("UPDATE reel_jobs SET state='ready',mp4=?,srt=? WHERE owner=? AND request_key=?",mp4,srt,uid,key);
        run('UPDATE reels SET selected=? WHERE project=?',version,project);
        run('UPDATE projects SET updated_at=? WHERE id=?',now(),project);
      });
    }catch{
      run("UPDATE reel_jobs SET state='failed',error=? WHERE owner=? AND request_key=?",
        'Render failed. Check FFmpeg and try again with supported clips.',uid,key);
    }
    const result=job(uid,key);
    if(!result)fail(404,'Project unavailable');
    return send(result.state==='ready'?201:422,result);
  };
}
