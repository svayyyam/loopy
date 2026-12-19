const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const titles={spark:'Spark',kin:'Kin'};
const triggers={manual:'On demand',daily:'Every day',weekly:'Every week',project:'When I save a project',campaign:'When I create a campaign'};
const templates={
  creator:[
    ['spark','From idea to shoot','project','Turn this project into a 20-second reel. Give me an opening line, timed shots with lighting and sound, and a caption in the project language.'],
    ['kin','Weekly brand radar','weekly','Find up to three open campaign listings that fit my profile. Explain the fit and deadlines. If none match, say so. Draft a pitch for the best match only.'],
    ['spark','Hook workout','daily','Suggest three short reel openings in my voice. Choose one and give me a five-minute filming exercise.']
  ],
  brand:[
    ['kin','Creator shortlist','campaign','Compare up to three relevant public creators for this campaign. Explain fit, flag unknowns and draft one invitation without private terms.'],
    ['spark','Creator kit','campaign','Prepare a creator kit for this campaign with shots, talking points and a sample caption. Flag missing product facts.'],
    ['kin','Weekly talent search','weekly','Find creators matching my saved preferences. Explain public evidence and what to ask them next.']
  ]
};

export function openLoops({api,escape:e,role,agent,turn,showRun}){
  const dialog=document.createElement('dialog');
  dialog.className='loop-dialog';
  dialog.setAttribute('aria-label','Loops');
  dialog.innerHTML='<header><h2>Loops</h2><button data-close aria-label="Close loops">×</button></header><section>Loading…</section><p role="alert"></p>';
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
  const pane=dialog.querySelector('section'), alert=dialog.querySelector('[role=alert]');
  const path='/agents/loops', presets=templates[role], event=role==='creator'?'project':'campaign';
  let rows=[],records=[],busy=false;
  const options=(items,current)=>Object.entries(items).map(([key,label])=>`<option value="${e(key)}" ${key===String(current)?'selected':''}>${e(label)}</option>`).join('');
  const avatar=key=>`<img alt="" src="/assets/${key}.jpeg">`;
  function home(){
    const saved=rows.map((r,i)=>`<article>
      <div class="loop-line">${avatar(r.agent)}<div><strong>${e(r.name)}</strong>
      <small>${titles[r.agent]} · ${r.paused?'Paused':triggers[r.trigger_kind]}${r.next_local&&!r.paused?' · Next '+e(r.next_local.replace('T',' '))+' '+e(r.zone):''}</small></div></div>
      ${r.error?`<p>${e(r.error)}</p>`:''}
      <div class="loop-actions" data-row="${i}">
      ${r.trigger_kind!==event?'<button class="primary" data-run>Run now</button>':''}
      ${r.last_id?`<button data-view>Last run · ${e(r.last_state)}</button>`:''}
      ${r.trigger_kind!=='manual'?`<button data-pause>${r.paused?'Resume':'Pause'}</button>`:''}
      <button data-edit>Edit</button><button data-delete>Delete</button></div></article>`).join('');
    pane.innerHTML=`<p>Give Spark or Kin a repeat task. Each result lands in your chat for review.</p>
      ${saved}<h3>Start a loop</h3>${presets.map(([key,name,when],i)=>`<button class="loop-line" data-preset="${i}">${avatar(key)}<span><strong>${name}</strong><small>${titles[key]} · ${triggers[when]}</small></span><b>›</b></button>`).join('')}
      <button class="primary" data-new>＋ Custom loop</button>`;
    dialog.scrollTop=0;
  }
  function edit(r){
    const zone=r.zone||Intl.DateTimeFormat().resolvedOptions().timeZone;
    pane.innerHTML=`<form>
      <label>Loop name<input name="name" maxlength="70" required value="${e(r.name)}"></label>
      <label>Agent<select name="agent">${options(titles,r.agent)}</select></label>
      <label>What should happen?<textarea name="prompt" required maxlength="4000" rows="4">${e(r.prompt)}</textarea></label>
      <label>Run<select name="trigger_kind">${options({...triggers,[event]:triggers[event]},r.trigger_kind)}</select></label>
      <div data-timing><label>Day<select name="weekday">${options(days,r.weekday??1)}</select></label>
      <label>Time · ${e(zone)}<input type="time" name="at_time" value="${e(r.at_time||'09:00')}" required></label></div>
      <details><summary>Attach saved records</summary>${records.map((ref,i)=>`<label><input type="checkbox" name="ref" value="${i}" ${r.context_refs?.some(a=>a.id===ref.id&&a.kind===ref.kind)?'checked':''}> ${e(ref.label)} · ${e(ref.kind)}</label>`).join('')||'<small>No saved records yet.</small>'}</details>
      <small data-notice></small><div class="loop-actions"><button class="primary" type="submit">Save loop</button><button type="button" data-back>Cancel</button></div></form>`;
    const form=pane.querySelector('form'),kind=form.elements.trigger_kind;
    kind.querySelector('[value='+(event==='project'?'campaign':'project')+']').remove();
    function refresh(){
      const k=kind.value;
      form.querySelector('[data-timing]').hidden=!['daily','weekly'].includes(k);
      form.elements.weekday.parentElement.hidden=k!=='weekly';
      form.querySelector('details').hidden=k===event;
      form.querySelector('[data-notice]').textContent=(k===event?'Each '+(event==='project'?'saved project':'new campaign')+' is sent':'Your instructions and selected records go')+
        ' to the configured AI with your preferences'+(form.elements.agent.value==='kin'?' and public matches':'')+'. Each run can use two AI calls. Nothing is sent to collaborators.';
    }
    form.onchange=refresh;
    refresh();
    form.onsubmit=ev=>{
      ev.preventDefault();
      guard(async()=>{
        const data=new FormData(form);
        const context_refs=kind.value===event?[]:data.getAll('ref').map(i=>({kind:records[i].kind,id:records[i].id}));
        await api(path+(r.id?'/'+r.id:''),r.id?'PUT':'POST',{...Object.fromEntries(data),zone,weekday:Number(data.get('weekday')),context_refs});
        await reload();
      });
    };
    dialog.scrollTop=0;
    form.elements.namedItem('name').focus();
  }
  async function reload(){rows=await api(path);home();}
  async function guard(fn){
    if(busy)return;
    busy=true;alert.textContent='';
    try{await fn();}catch(err){alert.textContent=err.message;alert.scrollIntoView({block:'nearest'});}
    finally{busy=false;}
  }
  dialog.onclick=ev=>{
    const b=ev.target.closest('button');
    if(!b || b.type==='submit'&&b.form)return;
    if(b.hasAttribute('data-close'))return dialog.close();
    guard(async()=>{
      const d=b.dataset;
      if('back' in d)return home();
      if('new' in d)return edit({agent});
      if('preset' in d){
        const [agent,name,trigger_kind,prompt]=presets[d.preset];
        return edit({agent,name,trigger_kind,prompt});
      }
      const r=rows[b.closest('[data-row]').dataset.row],url=path+'/'+r.id;
      if('edit' in d)return edit(r);
      if('run' in d || 'view' in d){
        const id='run' in d?(await api(url+'/run','POST',{request_key:crypto.randomUUID()})).id:r.last_id;
        dialog.close();return showRun(id);
      }
      if('pause' in d)await api(url,'PATCH',{paused:!r.paused});
      if('delete' in d){
        if(!confirm('Delete this loop? Past replies stay in chat.'))return;
        await api(url,'DELETE');
      }
      await reload();
    });
  };
  guard(async()=>{
    const [list,info]=await Promise.all([api(path),api('/agents')]);
    rows=list;records=info.records;
    if(turn)edit({agent,prompt:turn.prompt,name:turn.prompt.slice(0,55),context_refs:turn.context_refs});
    else home();
  });
}
