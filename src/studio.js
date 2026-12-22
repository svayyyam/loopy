// Shot in/out points refer to the original asset. Caption times are absolute,
// half-open [start,end) positions on the finished 25 fps picture.
const frame=40;
const aligned=n=>Number.isSafeInteger(n)&&n>=0&&n%frame===0;
const length=cuts=>cuts.reduce((n,c)=>n+c.end-c.start,0);
export const packs=Object.freeze(['nocturne','folio','relay']);
export function settings(input,fail){
  if(!packs.includes(input?.pack)||!['still','subtle','full'].includes(input.motion)||
    !['upper','lower'].includes(input.position))fail(422,'Choose a Studio template, motion and caption position.');
  return {pack:input.pack,motion:input.motion,position:input.position};
}
export function inspectStudio(base,clips,defaults,fail){
  const pic=JSON.parse(base.picture);
  if(pic.opening)fail(409,'Undo the separate opening before editing the source timeline.');
  const cuts=clips.map(({asset,start,end})=>({asset,start:Math.floor(start/frame)*frame,end:Math.floor(end/frame)*frame}));
  const cues=[];
  let offset=0;
  for(const [i,c] of cuts.entries()){
    const ms=c.end-c.start;
    const window=pic.windows?.[i];
    const start=Math.floor((window?.from||0)/frame)*frame;
    const end=Math.min(ms,Math.ceil((window?.to??ms)/frame)*frame);
    cues.push({start:offset+start,end:offset+end,text:pic.social?.lines[i]||base.caption});
    offset+=ms;
  }
  const exact=length(clips)===offset;
  if(pic.independent&&!exact)fail(409,'Independent sound cannot be retimed. Use a frame-aligned original.');
  const draft={version:1,format:pic.studio?.format||'reel',focus:pic.studio?.focus||'center',cuts,cues:pic.studio?.cues||cues,locked:exact,
    ...(pic.studio?.settings||defaults||{pack:'nocturne',motion:'subtle',position:'lower'})};
  return {draft,independent:!!pic.independent,aligned:exact,original:length(clips),template:pic.template||null,
    sources:clips.map(({asset,duration_ms})=>({asset,duration:duration_ms}))};
}
export function studioPlan(input,base,load,fail){
  const picture=JSON.parse(base.picture);
  if(picture.opening||input?.version!==1||typeof input.locked!=='boolean')fail(422,'Check Studio version and soundtrack.');
  if(!Array.isArray(input.cuts)||input.cuts.length<1||input.cuts.length>12)fail(422,'Use 1–12 shots.');
  const style=settings(input,fail);
  const cuts=input.cuts.map((c,i)=>{
    if(typeof c?.asset!=='string'||!aligned(c.start)||!aligned(c.end)||c.end-c.start<400||c.end>30000)
      fail(422,'Shot '+(i+1)+' needs at least 400 ms on the 40 ms grid.');
    if(c.end>load(c.asset).duration_ms)fail(422,'Shot '+(i+1)+' runs past the source.');
    return {asset:c.asset,start:c.start,end:c.end};
  });
  const duration=length(cuts);
  if(duration>60000)fail(422,'Trim the sequence to 60 seconds or less.');
  if(!Array.isArray(input.cues)||input.cues.length>48)fail(422,'Use up to 48 captions.');
  let last=0;
  const cues=input.cues.map((cue,i)=>{
    if(!aligned(cue?.start)||!aligned(cue.end)||cue.start<last||cue.end>duration||cue.end-cue.start<160)
      fail(422,'Caption '+(i+1)+' needs 160 ms or more, on the 40 ms grid, in order without overlap.');
    if(typeof cue.text!=='string'||!cue.text.trim()||cue.text.length>72||/[<>\u0000-\u001f]/.test(cue.text))
      fail(422,'Use 1–72 characters per caption without angle brackets or line breaks.');
    last=cue.end;
    return {start:cue.start,end:cue.end,text:cue.text.trim()};
  });
  if(input.locked&&length(JSON.parse(base.cuts))!==duration)fail(422,'Keep total time unchanged or choose sound from each shot.');
  if(picture.independent&&!input.locked)fail(422,'This cut has independent audio. Keep it locked.');
  const changed=JSON.stringify(cuts)!==base.cuts;
  const locked=input.locked||!changed;
  const {format='reel',focus='center'}=input;
  if(!['feed','reel'].includes(format)||!['left','center','right','fit'].includes(focus))fail(422,'Check frame shape and crop.');
  const studio={version:1,settings:style,cues,format,focus};
  if(!changed&&JSON.stringify(studio)===JSON.stringify(picture.studio))fail(422,'Change a shot, caption or style before previewing.');
  return {type:'studio2',cuts,studio,duration,locked,independent:!!picture.independent||locked&&changed};
}

export function memory(one,run,uid,body,fail){
  const current=one('SELECT version,settings FROM studio_defaults WHERE owner=?',uid);
  const version=current?.version||0;
  if(!body)return {version,settings:JSON.parse(current?.settings||'null')};
  if(body.version!==version)fail(409,'Defaults changed. Reopen Studio before saving.');
  const value=body.forget===true?null:settings(body,fail);
  run(`INSERT INTO studio_defaults(owner,version,settings) VALUES(?,?,?)
    ON CONFLICT(owner) DO UPDATE SET version=excluded.version,settings=excluded.settings`,uid,version+1,value&&JSON.stringify(value));
  return {version:version+1,settings:value};
}

// A future provider may suggest this same data shape, never render, apply,
// approve or select a recipient. Validate every candidate against the owned base.
/** @typedef {{base:string,studio:{version:1,cuts:Array<{asset:string,start:number,end:number}>,cues:Array<{text:string,start:number,end:number}>,pack:string,motion:string,position:string,format:string,focus:string,locked:boolean}}} StudioProposal */
/** @typedef {{transcribe?:(clip:{asset:string,start:number,end:number},signal:AbortSignal)=>Promise<Array<{start:number,end:number,text:string}>>, suggest?:(draft:StudioProposal,request:string,signal:AbortSignal)=>Promise<StudioProposal>}} LocalTools */
export function compose(input,instruction,base,load,fail){
  if(typeof instruction!=='string'||instruction.length>200)fail(422,'Enter one local instruction.');
  const text=instruction.trim().toLowerCase().replace(/[.!]$/,'');
  const draft=structuredClone(input);
  const match=/^move captions (up|down)(?: and keep (?:my )?(?:audio|sound))?$/.exec(text);
  const trim=/^shorten (?:the )?opening by (\d{1,5}) ms and keep (?:my )?(?:sound|audio)$/.exec(text);
  if(match){
    draft.position=match[1]==='up'?'upper':'lower';
    draft.locked=true;
  }else if(trim){
    // Cut earlier to shot two by revealing unused pre-roll. No synthetic frames.
    if(!Array.isArray(draft?.cuts)||!draft.cuts[0]||!draft.cuts[1]||!Number(trim[1])||draft.cuts[1].start<Number(trim[1]))
      fail(422,'The second shot needs enough unused footage before its In point. Sound stays locked.');
    draft.cuts[0].end-=Number(trim[1]);
    draft.cuts[1].start-=Number(trim[1]);
    draft.locked=true;
  }else fail(422,'Offline commands only. I cannot verify speech, select a product shot or guarantee visibility. Inspect the source and compare manually.');
  const op=studioPlan(draft,base,load,fail);
  return {draft:{...op.studio.settings,format:op.studio.format,focus:op.studio.focus,cuts:op.cuts,cues:op.studio.cues,locked:op.locked,version:1},
    impact:match?'All captions → '+draft.position+'. Sound locked.':'Cut '+trim[1]+' ms earlier to shot 2. Total duration and original sound locked.'};
}
