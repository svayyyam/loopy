// State lives only inside this editor until Apply. No project content in defaults.
const names={nocturne:'Nocturne',folio:'Folio',relay:'Relay'};
const descriptions={nocturne:'Cool shadows · slow push & pull',folio:'Warm paper · lateral glide',relay:'Acid lime · snap zoom'};
const clock=ms=>(ms/1000).toFixed(2)+'s';
const length=c=>c.end-c.start;
const total=cuts=>cuts.reduce((n,c)=>n+length(c),0);
const number=n=>String(n+1).padStart(2,'0');
const button=(action,title,disabled=false)=>`<button data-s2="${action}" ${disabled?'disabled':''}>${title}</button>`;
const timing=(name,value)=>`<label>${name}<input type="number" data-field="${name==='In · ms'?'start':'end'}" min="0" step="40" value="${value}"></label>`;
export async function openStudio({current,pane,dialog,gallery,request,run,compare,show,status,escape}){
  const info=await request('/studio',{base:current.id});
  if(!dialog.open)return;
  const {draft,sources}=info;
  let report='',tab='shots',index=0,cue=0,defaults=info.defaults;
  gallery.replaceChildren();
  dialog.classList.add('studio-open');
  const brief=dialog.querySelector('.desk-intro');
  if(brief)brief.open=false;
  const find=s=>pane.querySelector(s);
  const base='/api/reels/preview/'+current.id;
  const source=asset=>sources.find(s=>s.asset===asset);
  const labels={shots:'Shots',captions:'Captions',look:'Look & motion'};
  const thumbs=new Map();
  function frame(c){
    const key=c.asset+':'+c.start;
    if(!thumbs.has(key))thumbs.set(key,new Promise(resolve=>{
      const video=document.createElement('video');
      video.muted=true;
      video.onloadedmetadata=()=>{video.currentTime=(c.start+40)/1000;};
      video.onseeked=()=>{
        const canvas=document.createElement('canvas');
        canvas.width=72;canvas.height=128;
        const scale=Math.max(72/video.videoWidth,128/video.videoHeight);
        const w=scale*video.videoWidth,h=scale*video.videoHeight;
        canvas.getContext('2d').drawImage(video,(72-w)/2,(128-h)/2,w,h);
        resolve(canvas.toDataURL('image/jpeg'));
        video.removeAttribute('src');
        video.load();
      };
      video.onerror=()=>resolve(null);
      video.src='/api/reels/assets/'+c.asset;
    }));
    return thumbs.get(key);
  }
  function scrub(){
    const duration=total(draft.cuts);
    find('[data-geometry]').textContent=draft.format==='feed'?'4:5 · 720 × 900':'9:16 · 720 × 1280';
    find('[data-total]').textContent=clock(duration)+' / 60s';
    find('[data-cuts]').innerHTML=draft.cuts.map((c,i)=>
      `<button data-s2="shot-${i}" aria-pressed="${tab==='shots'&&i===index}" aria-label="Shot ${i+1}, ${clock(length(c))}"><span>${number(i)}</span></button>`).join('');
    find('[data-cues]').innerHTML=draft.cues.map((c,i)=>
      `<button data-s2="cue-${i}" aria-label="Caption ${i+1}" aria-pressed="${tab==='captions'&&i===cue}"></button>`).join('');
    pane.querySelectorAll('[data-cuts] button').forEach((el,i)=>{
      const c=draft.cuts[i];
      el.style.flex=String(Math.max(1,length(c)));
      if(c.start>=0&&c.start<source(c.asset).duration)frame(c).then(url=>{
        if(url&&el.isConnected)el.style.backgroundImage='url("'+url+'")';
      });
    });
    pane.querySelectorAll('[data-cues] button').forEach((el,i)=>{
      el.style.left=100*draft.cues[i].start/duration+'%';
      el.style.width=100*length(draft.cues[i])/duration+'%';
    });
    find('[data-summary]').textContent=draft.cuts.length+' shots · '+draft.cues.length+' captions · '+names[draft.pack];
    find('[data-warning]').textContent=warning();
    find('[data-s2=preview]').disabled=!!warning();
  }
  function warning(){
    const size=total(draft.cuts);
    for(const [i,c] of draft.cuts.entries()){
      if(c.start<0||c.start%40||c.end%40||length(c)<400||c.end>source(c.asset).duration)return 'Check shot '+(i+1)+' · 400 ms minimum, in 40 ms steps.';
    }
    if(size>60000)return 'Shorten the sequence to 60 seconds.';
    if(draft.locked&&size!==info.original)return 'Sound is locked to '+clock(info.original)+'. Restore that duration or choose source sound if available.';
    for(const [i,c] of draft.cues.entries()){
      if(c.start<(draft.cues[i-1]?.end||0)||c.start%40||c.end%40||length(c)<160||c.end>size||!c.text.trim())
        return 'Check caption '+(i+1)+' · enter text and at least 160 ms without overlap, inside the cut.';
    }
    return '';
  }
  function shots(){
    const c=draft.cuts[index],offset=total(draft.cuts.slice(0,index));
    return `<strong>Shot ${number(index)} · starts at ${clock(offset)}</strong>
      <small>Source ${c.asset.slice(0,6)} · ${clock(source(c.asset).duration)} available</small>
      <div class="s2-line">${timing('In · ms',c.start)}${timing('Out · ms',c.end)}</div>
      <div class="s2-actions">${button('left','← Earlier',!index)}${button('right','Later →',index===draft.cuts.length-1)}${button('slice','Split here',draft.cuts.length>=12)}${button('duplicate','Duplicate',draft.cuts.length>=12)}${button('remove','Remove',draft.cuts.length===1)}</div>
      <label>Add a shot · up to 12<input data-upload type="file" accept="video/mp4" ${draft.cuts.length>=12?'disabled':''}></label>
      <small>Owned H.264 + AAC · ≤12 MiB, 0.5–30s. Duplicating or moving shots leaves caption times fixed.</small>`;
  }
  function captions(){
    const c=draft.cues[cue];
    return `<strong>Caption track · output time</strong>
      ${c?`<select aria-label="Caption cue" data-caption>${draft.cues.map((r,i)=>`<option value="${i}" ${i===cue?'selected':''}>${number(i)} · ${clock(r.start)} · ${escape(r.text)}</option>`).join('')}</select>
      <label>Caption ${number(cue)}<input data-field="text" value="${escape(c.text)}" maxlength="72"></label>
      <div class="s2-line">${timing('In · ms',c.start)}${timing('Out · ms',c.end)}</div>
      <div class="s2-actions">${button('before','−1 frame')}${button('after','+1 frame')}${button('split','Split',length(c)<320||draft.cues.length>=48)}${button('drop','Delete')}</div>`:''}
      ${button('add','Add in first gap',draft.cues.length>=48)}
      <small>40 ms per frame · up to 48 cues. Time across cuts or leave silent gaps. The same track drives the picture and SRT.</small>`;
  }
  function look(){
    const choice=(key,values)=>`<select data-setting="${key}">${Object.entries(values).map(([k,v])=>`<option value="${k}" ${draft[key]===k?'selected':''}>${v}</option>`).join('')}</select>`;
    return `<div class="s2-packs">${Object.keys(names).map(k=>`<button data-s2="pack-${k}" aria-pressed="${draft.pack===k}"><span>${names[k]}</span>${descriptions[k]}</button>`).join('')}</div>
      <div class="s2-line"><label>Motion${choice('motion',{still:'Still',subtle:'Subtle',full:'Full'})}</label>
      <label>Caption area${choice('position',{lower:'Lower',upper:'Upper'})}</label></div>
      <div class="s2-line"><label>Frame${choice('format',{reel:'9:16 Reel',feed:'4:5 Feed'})}</label>
      <label>Framing${choice('focus',{left:'Left',center:'Center',right:'Right',fit:'Fit all'})}</label></div>
      <small>Fit all adds dark margins where needed and keeps the camera still. Caption motion stays on.</small>
      <details><summary>Private defaults · ${defaults.settings?names[defaults.settings.pack]:'off'}</summary>
      <p>Remember only this look, motion and caption area for new Studio sequences. Saved edits keep their own settings.</p>
      ${button('remember','Save defaults')}${button('forget','Forget defaults',!defaults.settings)}</details>`;
  }
  function paint(){
    const shot=draft.cuts[index],isShot=tab==='shots';
    pane.innerHTML=`<div class="s2">
      <div class="s2-head"><div><small>SPARK STUDIO 2.0 / V${current.version}</small><h2>Cut room</h2></div>${button('exit','Discard & return')}</div>
      <div class="s2-body"><div class="s2-monitor"><video playsinline controls preload="auto" aria-label="${isShot?'Source clip':'Saved version'}"></video>
      <small>${isShot?'Source · shot '+number(index):'Saved v'+current.version+' · before edits'}</small></div>
      <div class="s2-editor">
      <div class="s2-tabs">${Object.entries(labels).map(([k,v])=>`<button data-s2="${k}" aria-pressed="${tab===k}">${v}</button>`).join('')}</div>
      ${isShot?shots():tab==='captions'?captions():look()}
      </div></div>
      <div class="s2-track"><div><span data-summary></span><strong data-total></strong></div><div data-cuts></div><div data-cues></div></div>
      <label>Sound<select data-sound ${info.independent?'disabled':''}><option value="lock" ${draft.locked?'selected':''}>Lock original · ${clock(info.original)}</option><option value="source" ${draft.locked?'':'selected'}>Use sound from each shot</option></select></label>
      <small>${info.independent?'Independent soundtrack locked. ':!info.aligned?'Source boundaries rounded down to whole frames. ':''}${info.template?'Proof-first source · confirm the new sequence still meets the brief. ':''}<span data-geometry></span> · 25 fps. Preview renders all changes locally.</small>
      <details class="s2-audio"><summary>Inspect saved media · v${current.version}</summary>
      <p data-report>${escape(report||'Measure integrated loudness, true peak and quiet intervals. No automatic speech or scene recognition.')}</p>
      ${button('analyse','Analyse saved cut')}</details>
      <details class="s2-command"><summary>Ask Spark · offline commands</summary>
      <p>Try “Move captions up and keep audio” or “Shorten opening by 400 ms and keep audio”. The second needs spare footage before shot 2. No speech or product detection.</p>
      <label>Instruction<input maxlength="200" data-instruction placeholder="Move captions up and keep audio"></label>
      ${button('compose','Inspect changes')}</details>
      <strong data-warning role="alert"></strong>${button('preview','Render & verify →')}</div>`;
    scrub();
    const video=find('video');
    video.src=isShot?'/api/reels/assets/'+shot.asset:base;
    video.onloadedmetadata=()=>{video.currentTime=(isShot?shot.start:tab==='captions'?draft.cues[cue]?.start||0:0)/1000;};
    if(isShot){
      video.ontimeupdate=()=>{if(video.currentTime>=shot.end/1000)video.pause();};
      video.onplay=()=>{if(video.currentTime<shot.start/1000||video.currentTime>=shot.end/1000)video.currentTime=shot.start/1000;};
    }
    const root=find('.s2');
    root.oninput=e=>{
      const el=e.target,key=el.dataset.field;
      if(key){
        const row=isShot?shot:draft.cues[cue];
        row[key]=key==='text'?el.value:Number(el.value);
        if(key==='start'&&el.value)video.currentTime=Math.max(0,row.start)/1000;
      }
      if(el.dataset.setting)draft[el.dataset.setting]=el.value;
      if(el.matches('[data-sound]'))draft.locked=el.value==='lock';
      scrub();
    };
    root.onchange=e=>{
      if(e.target.matches('[data-caption]')){cue=Number(e.target.value);paint();}
      const file=e.target.files?.[0];
      if(file)run(async()=>{
        if(file.size>12*1024*1024)throw Error('Select an MP4 under 12 MiB.');
        status.textContent='Checking your clip locally…';
        const result=await request('/assets',file);
        sources.push(result);
        draft.cuts.push({asset:result.asset,start:0,end:Math.floor(result.duration/40)*40});
        index=draft.cuts.length-1;
        paint();
        status.textContent='Clip saved privately. Only Apply changes your cut.';
      });
    };
    root.onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      e.stopPropagation();
      const [action,arg]=b.dataset.s2.split('-');
      const work=async()=>{
        status.textContent='';
        if(action==='exit'){show();dialog.scrollTop=0;return;}
        if(action==='analyse'){
          status.textContent='Measuring the saved soundtrack…';
          const r=await request('/studio',{base:current.id,inspect:true});
          report=[r.width+' × '+r.height,r.frames+' frames',(r.integrated??'Unknown')+' LUFS',(r.peak??'Unknown')+' dB true peak',
            'Quiet below −40 dB for 300 ms or more: '+(r.quiet.map(([a,b])=>clock(a)+'–'+clock(b)).join(', ')||'none')].join(' · ');
          find('[data-report]').textContent=report;
          status.textContent='Saved media measured. Draft unchanged.';
          return;
        }
        if(action==='compose'){
          const result=await request('/studio',{base:current.id,studio:draft,instruction:find('[data-instruction]').value});
          Object.assign(draft,result.draft);
          paint();
          status.textContent=result.impact+' Render to compare with v'+current.version+'.';
          find('[data-s2=preview]').focus();
          return;
        }
        if(action==='preview'){
          if(warning())throw Error(warning());
          video.pause();
          status.textContent='Rendering locally and checking frames and audio…';
          let p=await request('/proposals',{base:current.id,studio:draft});
          while(p.state==='running'&&dialog.open){
            await new Promise(r=>setTimeout(r,500));
            p=await request('/proposals/'+p.id);
          }
          if(p.state!=='ready')throw Error(p.error);
          if(dialog.open)compare(p,paint);
          return;
        }
        if(action==='remember'||action==='forget'){
          defaults=await request('/defaults',{version:defaults.version,pack:draft.pack,motion:draft.motion,position:draft.position,forget:action==='forget'});
          status.textContent=defaults.settings?'Private defaults saved.':'Defaults removed. Current edit unchanged.';
        }
        if(Object.hasOwn(labels,action))tab=action;
        if(action==='shot'){tab='shots';index=Number(arg);}
        if(action==='cue'){tab='captions';cue=Number(arg);}
        if(action==='pack')draft.pack=arg;
        const {cuts,cues}=draft,c=cues[cue];
        if(action==='slice'){
          const time=Math.round(video.currentTime*25)*40;
          if(time-shot.start<400||shot.end-time<400)throw Error('Seek to at least 400 ms from both ends.');
          cuts.splice(++index,0,{...shot,start:time});
          shot.end=time;
        }
        if(action==='duplicate')cuts.splice(++index,0,{...shot});
        if(action==='remove'){cuts.splice(index,1);index=Math.min(index,cuts.length-1);}
        if(action==='left'||action==='right'){
          cuts.splice(index,1);
          index+=action==='left'?-1:1;
          cuts.splice(index,0,shot);
        }
        if(action==='drop'){cues.splice(cue,1);cue=Math.max(0,cue-1);}
        if(action==='before'||action==='after'){
          const shift=action==='after'?40:-40;
          c.start+=shift;c.end+=shift;
        }
        if(action==='split'){
          const middle=c.start+Math.floor(length(c)/80)*40;
          cues.splice(++cue,0,{...c,start:middle});
          c.end=middle;
        }
        if(action==='add'){
          let start=0,added=false;
          for(let i=0;i<=cues.length;i++){
            const limit=cues[i]?.start??total(cuts);
            if(limit-start>=160){
              cues.splice(i,0,{start,end:Math.min(limit,start+2000),text:''});
              cue=i;added=true;break;
            }
            start=cues[i]?.end;
          }
          if(!added)throw Error('Make a 160 ms gap or split a caption.');
        }
        paint();
        const next=action==='add'||action==='split'?'[data-field=text]':'[data-s2="'+b.dataset.s2+'"]';
        const target=find(next);
        if(target&&!target.disabled)target.focus({preventScroll:true});
        else find('[data-s2="'+tab+'"]')?.focus({preventScroll:true});
      };
      if(['compose','preview','analyse','forget','remember'].includes(action))run(work);
      else work().catch(error=>{status.textContent=error.message;});
    };
  }
  paint();
  status.textContent='Inspect the source clips. Edits stay private until you choose to share an export.';
  dialog.scrollTop=0;
}
