const agents = {
  spark: {name:'Spark', role:'Create content', greeting:'What are we making today?', placeholder:'Help me shape a hook, script or caption…'},
  kin: {name:'Kin', role:'Find your people', greeting:'Let’s find a good fit.', placeholder:'Describe your campaign or the creators you want to meet…'},
  cue: {name:'Cue', role:'Learn by doing', greeting:'What would you like to get better at?', placeholder:'Ask a question or get feedback on your content…'}
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function formatReply(text) {
  return escape(text)
    .replace(/^#{1,5} (.+)$/gm,'<strong>$1</strong>')
    .replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>')
    .replace(/^[-*] /gm,'• ');
}
const root = document.createElement('div');
root.id = 'loopy-agents';
document.body.append(root);
let session = {}, activeAgent = null, records = [], preferences = '', generation = 0;
let timeline = [];
const auto = {name:'Loopy',role:'Auto · Choose a specialist anytime', greeting:'What are you working on?',placeholder:'Ask Loopy anything about your marketing…'};
const lead = () => activeAgent === 'auto' ? auto : agents[activeAgent];
const selected = new Set();
let sending = false;
let opening = 0;
function currentRecord() {
  const kind = {project:'project',agreement:'agreement',report:'campaign'}[session.view];
  return kind && session.selected ? kind + ':' + session.selected : null;
}
function resetContext() {
  selected.clear();
  if(currentRecord()) selected.add(currentRecord());
}
function portrait() {
  return activeAgent === 'auto' ? timeline.findLast(run=>run.state==='running')?.agent || timeline.at(-1)?.agent : activeAgent;
}
let draft = '';

let pollTimer;
let expanded = false, historyRevision = 0;
const pendingRequests = {};

async function api(path, method='GET', data) {
  const response = await fetch('/api'+path, {method,headers:{'Content-Type':'application/json',...(session.csrf?{'X-CSRF-Token':session.csrf}:{})},...(data?{body:JSON.stringify(data)}:{})});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed');
  return result;
}
function character(agent, large=false) {
  return `<span class="agent-character ${agent} ${large?'large':''}" aria-hidden="true"><img src="/assets/${agent}.jpeg" alt=""><span class="agent-eyelid eye-left"></span><span class="agent-eyelid eye-right"></span></span>`;
}
function working(agent) { return timeline.some(run=>run.agent===agent && run.state==='running'); }
function renderShell() {
  if (!root.querySelector('.agent-dock')) {
    root.innerHTML = `<nav class="agent-dock" aria-label="Your Loopy agents">${Object.entries(agents).map(([key,a])=>`<button type="button" class="agent-button ${key}" data-agent="${key}" aria-label="Chat with ${a.name}" aria-controls="agent-panel" title="Click to chat · Double-click to expand"><span class="agent-peek">${character(key)}</span><span class="agent-name">${a.name}</span><small class="agent-dock-state"></small></button>`).join('')}</nav>`;
  }
  for (const button of root.querySelectorAll('[data-agent]')) {
    const key=button.dataset.agent;
    button.setAttribute('aria-pressed',String(activeAgent===key));
    button.classList.toggle('working',working(key));
    button.querySelector('.agent-dock-state').textContent=working(key)?'Working':'';
  }
  root.querySelector('#agent-panel')?.remove();
  if(activeAgent)root.insertAdjacentHTML('beforeend',panel());
  document.body.classList.toggle('agent-chat-open',Boolean(activeAgent));
  document.body.classList.toggle('agent-chat-expanded',Boolean(activeAgent&&expanded));
  document.querySelector('#app').inert=Boolean(activeAgent&&expanded);
  if(activeAgent)updateHistory();
}

function panel() {
  const a=lead();
  return `<section id="agent-panel" class="agent-panel ${activeAgent} ${expanded?'expanded':''}" aria-label="${a.name} chat">
    <header class="agent-header"><div class="agent-portrait ${working(portrait())?'working':''}">${portrait()?character(portrait(),true):'<img class="chat-logo" src="/assets/loopy-icon.png" alt="">'}</div><div><h2>${a.name}</h2><button class="auto-mode" data-auto>${activeAgent==='auto'?'Auto routing':'← Back to Auto'}</button></div><button type="button" class="agent-expand" data-expand aria-label="${expanded?'Restore side chat':'Expand chat'}" title="${expanded?'Restore side chat':'Expand chat'}">${expanded?'↙':'⤢'}</button><button type="button" class="agent-close" data-close aria-label="Close agent chat">×</button></header>
    ${session.user?`<div class="agent-context"><details><summary>Context & preferences <span>${selected.size} selected</span></summary>
      <p>Choose the saved records this run can use.</p><div class="context-list">${records.map(r=>`<label><input type="checkbox" data-context="${escape(r.kind+':'+r.id)}" ${selected.has(r.kind+':'+r.id)?'checked':''}> <span>${escape(r.label)} <small>${escape(r.kind)}</small></span></label>`).join('')||'<p>Save a draft or campaign to attach it here.</p>'}</div>
      <label>Preferences to remember<textarea id="agent-preferences" maxlength="2000" placeholder="For example, short Hindi videos with a friendly tone">${escape(preferences)}</textarea></label><button type="button" data-save-preferences>Save preferences</button><p id="preference-status" role="status"></p>
    </details></div><div id="agent-history" class="agent-history" role="log" aria-label="${a.name} conversation"></div>
    <p id="agent-error" class="agent-error" role="alert"></p><form id="agent-compose"><label class="sr-only" for="agent-message">Message ${a.name}</label><textarea id="agent-message" maxlength="4000" required placeholder="${escape(a.placeholder)}">${escape(draft)}</textarea><div><span id="agent-state">${working(activeAgent)?'Working…':'Shift + Enter for a new line'}</span><button type="submit" ${working(activeAgent)?'disabled':''}>Send</button></div></form>`:`<div class="agent-welcome"><h3>${a.greeting}</h3><p>Sign in to start your conversation and save your work.</p><a href="#access" data-sign-in>Sign in to Loopy</a></div>`}
  </section>`;
}
function updateHistory() {
  for(const button of root.querySelectorAll('[data-agent]')){
    const busy=working(button.dataset.agent);
    button.classList.toggle('working',busy);
    button.querySelector('small').textContent=busy?'Working':'';
  }
  if (!activeAgent) return;
  const list=root.querySelector('#agent-history');
  if (!list) return;
  const openNotes=new Set([...list.querySelectorAll('details[open]')].map(note=>note.closest('[data-run]').dataset.run));
  const atBottom=list.scrollHeight-list.scrollTop-list.clientHeight<80;
  list.innerHTML=timeline.map(run=>`<article class="agent-turn" data-run="${escape(run.id)}"><p class="user-message">${escape(run.prompt)}</p>
    ${run.context_refs.length?`<p class="context-note">${run.context_refs.length} attached record${run.context_refs.length===1?'':'s'}</p>`:''}
    <strong class="reply-name ${run.agent}">${agents[run.agent].name}</strong>
    ${run.state==='completed'?`<p class="agent-answer">${formatReply(run.response)}</p><div class="agent-result-actions"><button type="button" data-copy="${escape(run.id)}">Copy reply</button>${session.view==='home'?`<button data-use="${run.id}">${session.user.role==='creator'?'Start a project':'Draft campaign'}</button>`:''}${session.view==='project'?`<button type="button" data-apply="${escape(run.id)}">Use in script editor</button>`:''}</div>`:run.state==='failed'?`<p class="agent-error">${escape(run.error)}</p><button type="button" data-retry="${escape(run.id)}">Edit and retry</button>`:'<p class="agent-pending" role="status">Thinking with your context…</p>'}
    ${run.consultations.length?`<details class="consultation"><summary>Consulted ${run.consultations.map(c=>escape(agents[c.agent]?.name||c.agent)).join(', ')}</summary>${run.consultations.map(c=>`<p>${formatReply(c.response)}</p>`).join('')}</details>`:''}</article>`).join('')||`<div class="agent-welcome"><h3>${lead().greeting}</h3><p>${activeAgent==='cue'?'Bring a question, a draft, or something you want to practice.':activeAgent==='kin'?'Start with your campaign brief and the kind of creator you want to work with.':'Start with an idea. We’ll find the words together.'}</p></div>`;
  for(const note of list.querySelectorAll('details'))note.open=openNotes.has(note.closest('[data-run]').dataset.run);
  if(atBottom)list.scrollTop=list.scrollHeight;
  const avatar=root.querySelector('.agent-portrait');
  if(portrait() && !avatar.querySelector('.'+portrait())) avatar.innerHTML=character(portrait(),true);
  avatar.classList.toggle('working',working(portrait()));
  const send=root.querySelector('#agent-compose button');
  if(send)send.disabled=sending||working(activeAgent);
  const state=root.querySelector('#agent-state');
  if(state)state.textContent=working(activeAgent)?'Working…':'Shift + Enter for a new line';
  for(const button of root.querySelectorAll('[data-agent]'))button.classList.toggle('working',working(button.dataset.agent));
}
async function loadAgentState() {
  const epoch=generation;
  const data=await api('/agents');
  if(epoch!==generation)return;
  records=data.records;preferences=data.preferences.content;
  await poll();
}
async function poll() {
  if(!session.user)return;
  const epoch=generation, revision=++historyRevision;
  const rows=await api('/agents/runs');
  if(epoch!==generation||revision!==historyRevision)return;
  timeline=rows;
  updateHistory();
  clearTimeout(pollTimer);
  if(Object.keys(agents).some(working))pollTimer=setTimeout(()=>poll().catch(showError),1600);
}
function showError(error) {const el=root.querySelector('#agent-error');if(el)el.textContent=error.message;}
async function openAgent(agent) {
  const ticket=++opening;
  activeAgent=agent;
  renderShell();
  root.querySelector('#agent-message')?.focus();
  if(!session.user)return;
  await loadAgentState();
  if(ticket!==opening || !activeAgent)return;
  const context=root.querySelector('.agent-context details');
  if(context && !context.open){
    const template=document.createElement('template');
    template.innerHTML=panel();
    context.replaceWith(template.content.querySelector('.agent-context details'));
  }
}
async function send(agent, prompt, refs) {
  const epoch=generation;
  historyRevision++;
  const signature=JSON.stringify({prompt,refs});
  if(pendingRequests[agent]?.signature!==signature)pendingRequests[agent]={signature,key:crypto.randomUUID()};
  const run=await api('/agents/runs','POST',{agent,prompt,context_refs:refs,request_key:pendingRequests[agent].key});
  if(epoch!==generation)return;
  delete pendingRequests[agent];
  historyRevision++;
  if(!timeline.some(item=>item.id===run.id))timeline.push(run);
  if(draft===prompt){
    draft='';
    const composer=root.querySelector('#agent-message');
    if(composer)composer.value='';
  }
  updateHistory();
  clearTimeout(pollTimer);pollTimer=setTimeout(()=>poll().catch(showError),800);
}
root.addEventListener('click',async event=>{
  const button=event.target.closest('button');
  try {
    if(event.target.closest('[data-sign-in]')){activeAgent=null;expanded=false;renderShell();return;}
    if(!button)return;
    if(button.hasAttribute('data-auto')){await openAgent('auto');return;}
    if(button.dataset.use){
      const run=timeline.find(item=>item.id===button.dataset.use);
      activeAgent=null;expanded=false;renderShell();
      window.dispatchEvent(new CustomEvent('loopy-use',{detail:run}));
      return;
    }
    if(button.dataset.agent){await openAgent(button.dataset.agent);return;}
    if(button.hasAttribute('data-expand')){expanded=!expanded;renderShell();root.querySelector('[data-expand]')?.focus();return;}
    if(button.hasAttribute('data-close')){const prior=activeAgent;activeAgent=null;expanded=false;renderShell();root.querySelector(`[data-agent="${prior}"]`)?.focus();return;}
    if(button.hasAttribute('data-save-preferences')){
      preferences=(await api('/agents/preferences','PUT',{content:root.querySelector('#agent-preferences').value})).content;
      root.querySelector('#preference-status').textContent='Preferences saved for future runs.';return;
    }
    if(button.dataset.retry){
      const run=timeline.find(r=>r.id===button.dataset.retry);
      draft=run.prompt;
      selected.clear();
      for(const ref of run.context_refs)selected.add(ref.kind+':'+ref.id);
      await openAgent(run.agent);
      root.querySelector('#agent-message')?.focus();
      return;
    }
    if(button.dataset.copy){
      const run=timeline.find(r=>r.id===button.dataset.copy);
      await navigator.clipboard.writeText(run.response);button.textContent='Copied';return;
    }
    if(button.dataset.apply){
      const run=timeline.find(r=>r.id===button.dataset.apply);
      const editor=document.querySelector('[data-form="project-save"] textarea[name="script"]');
      if(!editor)throw new Error('Open a project to use this reply in its script editor.');
      editor.value=run.response;editor.focus();button.textContent='Added to editor · save the draft to keep it';
    }
  }catch(error){showError(error);if(button)button.disabled=false;}
});
root.addEventListener('input',event=>{if(event.target.id==='agent-message')draft=event.target.value;});
root.addEventListener('change',event=>{
  if(event.target.dataset.context){

    if(event.target.checked)selected.add(event.target.dataset.context);else selected.delete(event.target.dataset.context);
    const count=root.querySelector('.agent-context summary span');if(count)count.textContent=selected.size+' selected';
  }
});
root.addEventListener('submit',async event=>{
  if(event.target.id!=='agent-compose')return;
  event.preventDefault();
  const agent=activeAgent,button=event.target.querySelector('button');button.disabled=true;
  root.querySelector('#agent-error').textContent='';
  const refs=[...selected].map(value=>{const [kind,id]=value.split(':');return{kind,id};});
  if(sending)return;
  sending=true;
  const epoch=generation;
  try{await send(agent,draft,refs);}
  catch(error){if(epoch===generation)showError(error);}
  finally{if(epoch===generation){sending=false;updateHistory();const log=root.querySelector('#agent-history');if(log)log.scrollTop=log.scrollHeight;}}
});
root.addEventListener('keydown',event=>{if(event.key==='Escape'&&activeAgent){if(expanded)expanded=false;else activeAgent=null;renderShell();}});
root.addEventListener('dblclick',event=>{
  if(event.target.closest('[data-agent]')||event.target.closest('.agent-portrait')){expanded=true;renderShell();root.querySelector('#agent-message')?.focus();}
});
window.addEventListener('loopy-session',event=>{
  const changed=session.user?.id!==event.detail.user?.id;
  const before=currentRecord();
  session=event.detail;
  if(changed||before!==currentRecord())resetContext();
  if(changed){
    generation++;records=[];preferences='';clearTimeout(pollTimer);
    timeline=[];draft='';sending=false;activeAgent=null;expanded=false;opening++;
    for(const key of Object.keys(pendingRequests))delete pendingRequests[key];
    if(session.user)void loadAgentState().catch(showError);
    else activeAgent=null;
  }
  renderShell();
});
renderShell();

window.addEventListener('loopy-open-agent',event=>{if(event.detail==='auto'||agents[event.detail])void openAgent(event.detail).catch(showError);});

root.addEventListener('keydown',event=>{
  if(event.target.id==='agent-message' && event.key==='Enter' && !event.shiftKey && !event.isComposing){
    event.preventDefault();
    if(!sending && !working(activeAgent))event.target.form.requestSubmit();
  }
});
window.addEventListener('loopy-ask',event=>{
  draft=event.detail;
  void openAgent('auto').catch(showError);
  root.querySelector('#agent-compose')?.requestSubmit();
});
