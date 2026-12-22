import {paint,looks,colors} from './graphics.js';

const stamp=t=>(t/1000).toFixed(2);
export function editTake({dialog,pane,current,approved,ready,request,run,compare,status,escape,preset}){
 const {take,graphics}=JSON.parse(current.picture);
 const source=JSON.parse(current.cuts)[0].asset;
 const base=current.id;
 const look=Object.hasOwn(looks,preset)?preset:'story';
 const draft=graphics||{look,accent:{story:'gold',studio:'peach',kinetic:'lime'}[look],side:'left',
   title:'',kicker:'',start:0,end:Math.min(3200,take.ms),captionArea:'lower',motion:true,cues:[]};
 const saved=JSON.stringify(draft);
 const get=s=>pane.querySelector(s);
 const turns=[];
 const options=(obj,value)=>Object.entries(obj).map(([k,label])=>`<option value="${k}" ${k===value?'selected':''}>${label}</option>`).join('');
 let locale='en_IN';
 let include=take.audio&&!graphics;
 let note='';
 dialog.classList.add('studio-open');
 function open(){
   if(!dialog.open)return;
   pane.innerHTML=`<div class="take"><div class="take-monitor">
    <div class="take-meta"><strong>Footage · v${current.version}</strong><small>${take.width} × ${take.height} · ${stamp(take.ms)}s</small></div>
    <div class="take-screen"><video playsinline preload="auto" aria-label="Original video with live graphics" src="/api/reels/assets/${source}"></video><canvas width="${take.width}" height="${take.height}"></canvas></div>
    <div class="take-transport"><button data-f="play">Play</button><input type="range" aria-label="Playhead" min="0" max="${take.ms}" step="10" value="0"><output>0.00s</output><button data-f="bare" aria-pressed="false">Original</button></div>
    </div><div class="take-controls">
    <div class="take-compose">
     <div class="take-meta"><strong>Ask Spark</strong><small>Local AI · text only</small></div>
     <div data-turns></div>
     <textarea aria-label="Edit request" maxlength="600" rows="2" placeholder="Give me a short editorial title from my speech. Use gold and keep my words at the bottom."></textarea>
     <div class="take-meta">${take.audio?`<label><input type="checkbox" data-auto ${include?'checked':''}>Transcribe first</label>
      <select aria-label="Speech language" data-lang>${options({en_IN:'English · India',en_US:'English · US',en_GB:'English · UK',hi_IN:'Hindi · if installed',es_ES:'Spanish · Spain'},locale)}</select>`:'<small>No audio track</small>'}
     <button data-f="ask">Draft edit ↗</button></div>
     <small>Speech stays on this Mac. Qwen sees the transcript, your prompt and graphics. It can change titles, colour, motion and caption placement. It cannot see faces or cut footage.</small>
    </div>
    <div class="take-looks">${Object.entries(looks).map(([k,l])=>`<button data-f="look" data-kind="${k}" aria-pressed="${draft.look===k}"><strong>${l.label}</strong><small>${l.hint}</small></button>`).join('')}</div>
    <details data-title-box ${graphics?'':'open'}><summary>Title & animation</summary>
     <label>Headline<input data-key="title" maxlength="56" value="${escape(draft.title)}"></label>
     <label>Small label<input data-key="kicker" maxlength="24" value="${escape(draft.kicker)}"></label>
     <div class="take-grid">
     ${[['start','In · ms'],['end','Out · ms']].map(([k,l])=>`<label>${l}<input data-key="${k}" type="number" min="0" max="${take.ms}" value="${draft[k]}"></label>`).join('')}
     <label>Accent<select data-key="accent">${options(Object.fromEntries(Object.keys(colors).map(c=>[c,c])),draft.accent)}</select></label>
     ${take.width>=take.height?`<label>Title side<select data-key="side">${options({left:'Left',right:'Right'},draft.side)}</select></label>`:''}
     <label>Captions<select data-key="captionArea">${options({lower:'Lower',upper:'Upper'},draft.captionArea)}</select></label>
     <label>Motion<select data-key="motion">${options({on:'Animated',off:'Still'},draft.motion?'on':'off')}</select></label>
     </div>
    </details>
    <details data-subtitles><summary>Speech captions · <span data-count></span></summary>
    <p>Check names and timing. Editing a line removes its automatic word highlights.</p>
    <div class="take-meta">${take.audio?'<button data-f="speech">Transcribe audio</button>':''}<button data-f="add">Add caption</button></div><div data-lines></div></details>
    <div class="take-meta"><span data-state></span><button data-f="render">Render & compare</button></div>
    ${current.action==='apply'?'<button data-undo>Undo applied edit</button>':''}
    ${current.id!==approved?.id?'<button data-approve disabled>Approve saved v'+current.version+'</button>':''}
    ${approved&&!approved.exported?'<button data-export>Export approved v'+approved.version+'</button>':''}
    ${ready.filter(j=>j.exported).map(j=>`<div>v${j.version} · <a download href="/api/reels/mp4/${j.id}">Download MP4</a>${JSON.parse(j.picture).graphics?.cues.length?` · <a download href="/api/reels/srt/${j.id}">Download SRT</a>`:''}</div>`).join('')}
   </div></div>`;
   const root=get('.take'),v=get('video'),canvas=get('canvas'),ctx=canvas.getContext('2d');
   const state=get('[data-state]'),prompt=get('textarea'),bare=get('[data-f=bare]'),bar=get('[type=range]');
   function draw(){
     if(!root.isConnected)return;
     const time=Math.round(v.currentTime*1000);
     bar.value=time;
     get('output').textContent=stamp(time)+'s';
     paint(ctx,draft,time);
   }
   let frame;
   function clock(){draw();if(!v.paused&&root.isConnected)frame=requestAnimationFrame(clock);}
   v.onplay=()=>{get('[data-f=play]').textContent='Pause';clock();};
   v.onpause=()=>{cancelAnimationFrame(frame);if(root.isConnected)get('[data-f=play]').textContent='Play';};
   v.onseeked=draw;
   v.onloadedmetadata=()=>{if(draft.title)v.currentTime=(draft.start+Math.min(900,(draft.end-draft.start)/2))/1000;draw();};
   v.oncanplay=()=>{if(root.isConnected)sync();};
   v.onerror=()=>{if(root.isConnected)status.textContent='Source playback unavailable. Reopen the project.';};
   bar.oninput=()=>{v.currentTime=Number(bar.value)/1000;draw();};
   function sync(){
     const dirty=JSON.stringify(draft)!==saved;
     state.textContent=dirty?'Live draft · unsaved':'Saved v'+current.version+(approved?.id===current.id?' · approved':'');
     get('[data-f=render]').disabled=!dirty;
     if(get('[data-approve]'))get('[data-approve]').disabled=dirty||v.readyState<2;
     if(get('[data-undo]'))get('[data-undo]').disabled=dirty;
     get('[data-count]').textContent=draft.cues.length;
     for(const b of root.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',b.dataset.kind===draft.look);
     draw();
   }
   const log=()=>{get('[data-turns]').innerHTML=turns.slice(-2).map(t=>'<p>'+escape(t)+'</p>').join('');};
   function lines(){
     get('[data-lines]').innerHTML=draft.cues.map((c,i)=>`<div data-row="${i}"><button data-f="seek">${stamp(c.start)}s</button>
       <input aria-label="Caption ${i+1}" maxlength="72" data-cue="text" value="${escape(c.text)}">
       <button data-f="delete" aria-label="Remove caption ${i+1}">×</button>
       <label>In · ms<input type="number" data-cue="start" value="${c.start}"></label><label>Out · ms<input type="number" data-cue="end" value="${c.end}"></label></div>`).join('');
   }
   lines();log();sync();
   root.oninput=e=>{
     const el=e.target,{key,cue}=el.dataset;
     if(el.matches('[data-lang]'))locale=el.value;
     if(el.matches('[data-auto]'))include=el.checked;
     if(!key&&!cue)return;
     const value=el.type==='number'?Number(el.value):key==='motion'?el.value==='on':el.value;
     if(key)draft[key]=value;
     if(cue){
       const row=draft.cues[el.closest('[data-row]').dataset.row];
       row[cue]=value;delete row.words;
     }
     canvas.hidden=false;bare.setAttribute('aria-pressed','false');
     sync();
   };
   async function speech(){
     if(draft.cues.length&&!confirm('Replace your current captions with new speech recognition?'))return false;
     status.textContent='Listening to this take on device…';
     const result=await request('/graphics',{base,action:'transcribe',locale});
     draft.cues=result.cues;include=false;get('[data-auto]').checked=false;
     lines();sync();
     status.textContent=draft.cues.length+' lines drafted. Check names and timing.';
     return true;
   }
   root.onclick=e=>{
     const b=e.target.closest('[data-f]');
     if(!b)return;
     e.stopPropagation();
     const action=b.dataset.f;
     const i=Number(b.closest('[data-row]')?.dataset.row);
     if(action==='play'){if(v.paused)v.play().catch(()=>{status.textContent='Playback unavailable.';});else v.pause();return;}
     if(action==='bare'){canvas.hidden=!canvas.hidden;bare.setAttribute('aria-pressed',canvas.hidden);return;}
     v.pause();status.textContent='';canvas.hidden=false;bare.setAttribute('aria-pressed','false');
     if(action==='seek'){v.currentTime=draft.cues[i].start/1000;return;}
     if(action==='delete'){draft.cues.splice(i,1);lines();sync();return;}
     if(action==='add'){
       const start=Math.round(v.currentTime*1000);
       const next=draft.cues.find(c=>c.start>start);
       if(start>=take.ms||draft.cues.some(c=>c.start<=start&&start<c.end)){status.textContent='Seek to a gap before adding a caption.';return;}
       draft.cues.push({start,end:Math.min(start+1800,next?.start??take.ms,take.ms),text:''});
       draft.cues.sort((a,b)=>a.start-b.start);lines();sync();
       get('[data-row="'+draft.cues.findIndex(c=>c.start===start)+'"] [data-cue=text]').focus();
       return;
     }
     if(action==='look'){
       draft.look=b.dataset.kind;
       draft.accent={story:'gold',studio:'peach',kinetic:'lime'}[draft.look];
       get('[data-key=accent]').value=draft.accent;
       if(!draft.title){get('[data-title-box]').open=true;get('[data-key=title]').focus();}
       v.currentTime=draft.start/1000;sync();return;
     }
     run(async()=>{
       if(action==='speech')return speech();
       if(action==='ask'){
         const text=prompt.value.trim();
         if(!text)throw Error('Describe the title or motion you want.');
         if(include&&!await speech())return;
         status.textContent='Qwen is drafting the edit locally…';
         const next=await request('/graphics',{action:'suggest',base,prompt:text,graphics:draft});
         if(!root.isConnected)return;
         Object.assign(draft,next);
         turns.push(text,looks[next.look].label+' · '+next.title+' · '+next.cues.length+' captions');
         note='Live draft ready. Play to check placement, then render to compare.';
         open();
         return;
       }
       if(action==='render'){
         status.textContent='Rendering from your camera take…';
         let p=await request('/proposals',{base,graphics:draft});
         while(p.state==='running'&&dialog.open){
           await new Promise(r=>setTimeout(r,600));p=await request('/proposals/'+p.id);
         }
         if(p.state!=='ready')throw Error(p.error);
         if(dialog.open)compare(p,open);
       }
     });
   };
   status.textContent=note;
   dialog.scrollTop=0;
 }
 open();
}
