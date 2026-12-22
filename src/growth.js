// Local, read-only tools. No provider capabilities or writes are passed to an entry.
/** @typedef {{product:string, audience:string, price:number, claim:string, evidence:string, assets:string, research:string, competitor:string, category:string, city:string, language:string}} Intake */
/** @typedef {{input:Intake, campaign:{title:string,goal:string,budget:number,deadline:string}}} Context */
/** @type {{title:string,version:number,run:(ctx:Context)=>string}[]} */
export const registry=[
 {title:'Positioning',version:1,run:({input:i})=>`For ${i.audience}, introduce ${i.product} at ₹${i.price} through a visible demonstration. ${i.claim||'Avoid performance claims.'}`},
 {title:'Customer evidence',version:1,run:({input:i})=>i.research||'Unknown. Ask a buyer what they tried last time and record a consented quote with date.'},
 {title:'Alternatives',version:1,run:({input:i})=>i.competitor||'Unknown. Record an alternative, dated listing and comparable unit price before contrasting offers.'},
 {title:'Channel plan',version:1,run:({input:i,campaign:c})=>`Test a creator Reel for discovery with ${i.audience}. Follow with a brand Story linking to the ₹${i.price} offer. Track “${c.goal}” by distinct links. Confirm audience fit and reuse rights first.`},
 {title:'Opening test',version:1,run:({input:i})=>`A “See ${i.product} in action.” B “What does ₹${i.price} get you?” Hypothesis: price first lifts qualified clicks. Hold footage, audience and CTA fixed. Compare clicks per impression after 7 days per arm.`},
 {title:'Revenue scenario',version:1,run:({input:i,campaign:c})=>`₹${c.budget} budget ÷ ₹${i.price} → ${Math.ceil(Math.round(c.budget*100)/Math.round(i.price*100))} units to match spend in gross sales. Excludes costs and returns.`},
 {title:'Creator brief',version:1,run:({input:i})=>`${i.product} · ₹${i.price} for ${i.audience}
Only permitted claim: ${i.claim||'None'}${i.claim?' · Brand evidence: '+i.evidence:''}
Assets: ${i.assets||'Unknown — use cleared original footage only'}
One disclosed vertical Reel · Proof-first v1
01 Show the visible result — “See ${i.product} in action.”
02 Show the product in use — “${i.claim||'Here’s how it works.'}”
03 Close-up — “Check the details at ₹${i.price}.”`},
 {title:'Launch calendar',version:1,run:({campaign:c,input:i})=>['Interview two prospective buyers','Clear footage rights and confirm wording','Agree creator terms','Review proof cut','Publish only after sign-off · '+i.product,'Answer one buyer question in Stories','Compare tagged clicks and orders over 7 days'].map((task,n)=>{
   const d=new Date(c.deadline);
   d.setUTCDate(d.getUTCDate()-[29,24,20,14,7,5,0][n]);
   return d.toISOString().slice(0,10)+'   '+task;
 }).join('\n')}
];
export function intake(raw,str,num,fail){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))fail(400,'Enter product details.');
 const result={price:num(raw,'price',0.01)};
 if(Math.abs(result.price*100-Math.round(result.price*100))>0.001)fail(400,'Use two decimals for price.');
 for(const k of ['product','audience','claim','evidence','assets','research','competitor','category','city','language'])
   result[k]=str({[k]:raw[k]??''},k,400,['product','audience'].includes(k));
 if(result.claim&&!result.evidence)fail(400,'Add a shareable evidence reference or remove the claim.');
 return result;
}
export function growth(input,campaign){
 return registry.map(({title,version,run})=>({title,version,text:run({input,campaign})}));
}
// Adapter boundary: fresh opted-in directory rows only. Never persist candidate lists.
export function shortlist(profiles,input,brief,rank){
 const keys=['category','city','language'];
 const filters=keys.filter(k=>input[k]);
 return rank(profiles,[brief,...filters.map(k=>input[k])].join(' '),[])
 .filter(p=>p.matches.length&&filters.every(k=>p[k]?.toLowerCase()===input[k].toLowerCase()))
 .map(p=>({...p,reasons:p.matches.map(k=>k+' · '+p[k]),
   message:`Hi ${p.name}, your ${p.matches.map(k=>p[k]).join(' / ')} profile caught my eye. Would you film a result-first Reel for ${input.product||'our launch'}? Please review the fixed scope and confirm availability before accepting.`}));
}
