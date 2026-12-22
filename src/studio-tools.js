import {growth} from './growth.js';
// Only the authenticated dispatcher supplies records. Model output never selects tools or recipients.
export function toolFor(agent,role,prompt){
  const command=prompt.trim().split(/\s/)[0].toLowerCase();
  const allowed=agent==='kin'?role==='brand'?['/match','/plan']:['/match']:role==='creator'?['/shoot','/reel','/rewrite','/write','/voice']:['/kit'];
  if(command.startsWith('/')&&!allowed.includes(command))
    throw Object.assign(Error('Choose a tool available to this agent and account.'),{status:400});
  return allowed.includes(command)?command.slice(1):null;
}

const words=value=>String(value||'').normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)||[];
function includesPhrase(text,value){
  const key=words(value).join(' ');
  return key && text.includes(' '+key+' ');
}

export function rankCreators(profiles,request,selected){
  const brief=selected.filter(s=>s.kind==='campaign').map(({record:r})=>[r.title,r.brief,r.goal].join(' '));
  const text=' '+words([request,...brief].join(' ')).join(' ')+' ';
  return profiles.map(p=>{
    const matches=['category','language','city'].filter(k=>includesPhrase(text,p[k]));
    return {...p,matches};
  }).sort((a,b)=>b.matches.length-a.matches.length);
}

const blocked=reply=>({mode:'blocked',reply,draft:{}});
export function runTool({tool,selected,candidates,role,owner,one}){
  if(tool==='match'){
    const creator=role==='creator';
    const matches=candidates.filter(p=>p.matches.length).slice(0,3).map(p=>({
      id:p.id,name:p.name,reasons:p.matches.map(k=>k+' · '+p[k]),
      listing:creator?p.listings[0]?.title:null
    }));
    if(!matches.length)return blocked(creator?
      'No opted-in brands matched your profile. Check your category, language and city.':
      'No public profile matched. Add a category, language or city after /match, or attach a more specific campaign.');
    return {mode:'proposal',matches,draft:{},reply:creator?
      'These brands share details from your profile. Check the fee and usage rights before pitching.':
      'These public profiles match words in your request or brief. Confirm availability, rate and audience location before inviting.'};
  }
  if(selected.length!==1)return blocked('Attach exactly one '+(tool==='kit'?'campaign':'project')+' in Context & preferences, then retry.');
  const {record:r,kind,id}=selected[0];
  if(tool==='kit'){
    if(kind!=='campaign')return blocked('Choose a saved campaign to prepare the kit.');
    return {mode:'proposal',source:r.title,reply:'Start with a demonstration. Confirm which claims the creator may use before sharing.',
      draft:{resources:['Shoot guide for '+r.title,'Open on the result. Show the product in use in one uninterrupted close-up.',
        'Campaign objective for review — '+r.goal,'Record a clean product shot and a version with room for captions.',
        'Before delivery, confirm approved wording, disclosure, asset rights and the call to action.'].join('\n\n').slice(0,9000)}};
  }
  if(kind!=='project')return blocked('Choose a single saved project to work on.');
  if(tool==='reel'){
    const job=one(`SELECT j.id,j.version,j.caption,j.cuts,j.picture,j.grade,j.state,j.action,r.selected
      FROM reel_jobs j JOIN reels r USING(project) WHERE j.project=? AND j.owner=?
      AND (j.version=r.selected OR j.state='running') AND j.state!='failed' ORDER BY j.rowid DESC LIMIT 1`,id,owner);
    if(!job||job.state!=='ready')return blocked(job?'The cut is rendering. Reopen the Reel to check progress.':'No playable cut here yet. Choose a Reel project or make a first cut.');
    const studio=JSON.parse(job.picture).studio;
    const precision=studio?2:1;
    let total=0;
    const timing=JSON.parse(job.cuts).map(({start,end},i)=>{
      const from=total;
      total+=(end-start)/1000;
      return 'Shot '+(i+1)+' · '+from.toFixed(precision)+'–'+total.toFixed(precision)+'s';
    });
    return {mode:'verified',source:r.title,baseRevision:job.id,version:job.version,project:id,grade:job.grade,
      reply:['Preview v'+job.version+' is ready. '+job.grade+' grade · '+total.toFixed(precision)+'s',...timing,
        studio?studio.settings.pack+' · '+studio.cues.length+' captions'+(studio.cues[0]?' · First cue '+studio.cues[0].start+'–'+studio.cues[0].end+' ms · '+studio.cues[0].text:''):'On-screen caption — '+job.caption,'Based on the saved timeline. Check the first cut against the audio.'].join('\n'),draft:{}};
  }
  const lines=r.script.split(/[\n.!?।]+/).map(s=>s.trim()).filter(Boolean);
  const start=r.hook||lines.shift()||r.topic;
  const beats=lines.filter(line=>line!==start);
  return {mode:'proposal',source:r.title,reply:'Lead with the payoff for “'+r.topic+'”. Capture three vertical takes in '+r.language+' and leave room below the subject for subtitles.',
    shots:[
      ['0–3s','Open tight on the result',start],
      ['3–12s','Switch to an overhead or hands-on demo',beats[0]||'Show one step behind '+r.topic],
      ['12–20s','Return to the opening frame',beats.at(-1)!==beats[0]?beats.at(-1):r.caption||'Show the finished result and ask one question.']
    ],draft:{}};
}

export {creatorContext,parseRewrites,rewriteSchema,writingSchema,writingRules,parseWriting} from './spark-writing.js';

export function campaignDesk(db,owner,id){
  const campaign=db.prepare('SELECT title,goal,budget,deadline,brief FROM campaigns WHERE id=? AND brand=?').get(id,owner);
  if(!campaign)return blocked('Attach one of your campaigns to plan the launch.');
  const saved=db.prepare('SELECT * FROM campaign_plans WHERE campaign_id=? ORDER BY version DESC LIMIT 1').get(id);
  const input=JSON.parse(saved?.intake||'{}');
  const jobs=db.prepare(`SELECT a.id,a.creator_accepted,a.brand_accepted,a.payment_status,a.fee,a.currency,a.deadline,p.name,
    (SELECT id FROM submissions WHERE agreement_id=a.id ORDER BY version DESC LIMIT 1) AS latest
    FROM agreements a JOIN profiles p ON p.user_id=a.creator WHERE a.campaign_id=? ORDER BY a.deadline`).all(id);
  let committed=0;
  const tasks=jobs.map(j=>{
    const accepted=j.creator_accepted&&j.brand_accepted;
    if(accepted&&j.currency==='INR')committed+=Math.round(j.fee*100);
    const review=j.latest&&db.prepare('SELECT decision FROM reviews WHERE submission_id=? ORDER BY rowid DESC LIMIT 1').get(j.latest);
    const action=!accepted?'Confirm terms':!j.latest?'Await first draft':!review?'Review submission':review.decision==='approved'?'Check delivery and payment':'Await revision';
    return {id:j.id,name:j.name,action,deadline:j.deadline,terms:accepted?j.currency+' '+j.fee+' · '+j.payment_status:'Pending'};
  });
  const observations=db.prepare(`SELECT m.name,m.value,m.unit,m.source,m.observed_at,m.evidence_state,m.platform FROM metrics m
    JOIN agreements a ON a.id=m.agreement_id WHERE a.campaign_id=? AND a.brand_accepted AND a.creator_accepted
    ORDER BY m.observed_at DESC LIMIT 5`).all(id);
  const remaining=(Math.round(campaign.budget*100)-committed)/100;
  return {mode:'verified',source:campaign.title,reply:(saved?'Desk v'+saved.version+' · '+saved.brief.slice(0,180)+'\n':'')+'Goal · '+campaign.goal+'\nDue '+campaign.deadline+' · INR '+campaign.budget+' planned · INR '+committed/100+' agreed. '+
    (remaining<0?'Over budget by INR '+(-remaining):'INR '+remaining+' uncommitted')+'. Other currencies excluded.',
    tasks,observations,draft:{},plan:input.product?[growth(input,campaign)[3].text,saved.calendar,saved.brief]:[
      'Discovery · Test a problem-first Reel against a result-first opening for '+campaign.title+'.',
      'Consideration · Follow with a creator demo answering one objection from the brief.',
      'Conversion · Use a unique link or code per creator. Compare the same observation window for “'+campaign.goal+'”.'
    ]};
}
