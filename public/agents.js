const agents = {
  spark: {name:'Spark', role:'Create content', greeting:'What are we making today?', placeholder:'Help me shape a hook, script or caption…'},
  kin: {name:'Kin', role:'Find your people', greeting:'Let’s find a good fit.', placeholder:'Describe your campaign or the creators you want to meet…'},
  cue: {name:'Cue', role:'Learn by doing', greeting:'What would you like to get better at?', placeholder:'Ask a question or get feedback on your content…'}
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const root = document.createElement('div');
root.id = 'loopy-agents';
document.body.append(root);
let session = {}, activeAgent = null, records = [], preferences = '', loaded = false, generation = 0;
const conversations = {spark:[], kin:[], cue:[]};
const messages = {spark:'',kin:'',cue:''};
const selectedRefs = {spark:new Set(),kin:new Set(),cue:new Set()};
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
function working(agent) { return conversations[agent].some(run=>run.state==='running'); }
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
  const a=agents[activeAgent];
  return `<section id="agent-panel" class="agent-panel ${activeAgent} ${expanded?'expanded':''}" aria-label="${a.name} chat">
    <header class="agent-header"><div class="agent-portrait ${working(activeAgent)?'working':''}">${character(activeAgent,true)}</div><div><h2>${a.name}</h2><p>${a.role}</p></div><button type="button" class="agent-expand" data-expand aria-label="${expanded?'Restore side chat':'Expand chat'}" title="${expanded?'Restore side chat':'Expand chat'}">${expanded?'↙':'⤢'}</button><button type="button" class="agent-close" data-close aria-label="Close agent chat">×</button></header>
    ${session.user?`<div class="agent-context"><details><summary>Context & preferences <span>${selectedRefs[activeAgent].size} selected</span></summary>
      <p>Choose the saved records this run can use.</p><div class="context-list">${records.map(r=>`<label><input type="checkbox" data-context="${escape(r.kind+':'+r.id)}" ${selectedRefs[activeAgent].has(r.kind+':'+r.id)?'checked':''}> <span>${escape(r.label)} <small>${escape(r.kind)}</small></span></label>`).join('')||'<p>Save a draft or campaign to attach it here.</p>'}</div>
      <label>Preferences to remember<textarea id="agent-preferences" maxlength="2000" placeholder="For example, short Hindi videos with a friendly tone">${escape(preferences)}</textarea></label><button type="button" data-save-preferences>Save preferences</button><p id="preference-status" role="status"></p>
    </details></div><div id="agent-history" class="agent-history" role="log" aria-label="${a.name} conversation"></div>
    <p id="agent-error" class="agent-error" role="alert"></p><form id="agent-compose"><label class="sr-only" for="agent-message">Message ${a.name}</label><textarea id="agent-message" maxlength="4000" required placeholder="${escape(a.placeholder)}">${escape(messages[activeAgent])}</textarea><div><span id="agent-state">${working(activeAgent)?'Working on your reply…':'Your ideas, your voice.'}</span><button type="submit" ${working(activeAgent)?'disabled':''}>Send</button></div></form>`:`<div class="agent-welcome"><h3>${a.greeting}</h3><p>Sign in to start your conversation and save your work.</p><a href="#access" data-sign-in>Sign in to Loopy</a></div>`}
  </section>`;
}
function updateHistory() {
  if (!activeAgent) return;
  const list=root.querySelector('#agent-history');
  if (!list) return;
  const atBottom=list.scrollHeight-list.scrollTop-list.clientHeight<80;
  list.innerHTML=conversations[activeAgent].map(run=>`<article class="agent-turn" data-run="${escape(run.id)}"><p class="user-message">${escape(run.prompt)}</p>
    ${run.context_refs.length?`<p class="context-note">${run.context_refs.length} attached record${run.context_refs.length===1?'':'s'}</p>`:''}
    ${run.state==='completed'?`<p class="agent-answer">${escape(run.response)}</p><div class="agent-result-actions"><button type="button" data-copy="${escape(run.id)}">Copy reply</button>${activeAgent==='spark'&&session.view==='project'?`<button type="button" data-apply="${escape(run.id)}">Use in script editor</button>`:''}</div>`:run.state==='failed'?`<p class="agent-error">${escape(run.error)}</p><button type="button" data-retry="${escape(run.id)}">Retry this message</button>`:'<p class="agent-pending" role="status">Thinking with your context…</p>'}
    ${run.consultations.length?`<details class="consultation"><summary>Consulted ${run.consultations.map(c=>escape(agents[c.agent]?.name||c.agent)).join(', ')}</summary>${run.consultations.map(c=>`<p>${escape(c.response)}</p>`).join('')}</details>`:''}</article>`).join('')||`<div class="agent-welcome"><h3>${agents[activeAgent].greeting}</h3><p>${activeAgent==='cue'?'Bring a question, a draft, or something you want to practice.':activeAgent==='kin'?'Start with your campaign brief and the kind of creator you want to work with.':'Start with an idea. We’ll find the words together.'}</p></div>`;
  if(atBottom)list.scrollTop=list.scrollHeight;
  root.querySelector('.agent-portrait')?.classList.toggle('working',working(activeAgent));
  const send=root.querySelector('#agent-compose button');
  if(send)send.disabled=working(activeAgent);
  const state=root.querySelector('#agent-state');
  if(state)state.textContent=working(activeAgent)?'Working on your reply…':'Your ideas, your voice.';
  for(const button of root.querySelectorAll('[data-agent]'))button.classList.toggle('working',working(button.dataset.agent));
}
async function loadAgentState() {
  const epoch=generation;
  const data=await api('/agents');
  if(epoch!==generation)return;
  records=data.records;preferences=data.preferences.content;loaded=true;
  await poll();
}
async function poll() {
  if(!session.user)return;
  const epoch=generation, revision=historyRevision;
  const rows=await Promise.all(Object.keys(agents).map(async agent=>[agent,await api(`/agents/${agent}/runs`)]));
  if(epoch!==generation||revision!==historyRevision)return;
  for(const [agent,runs]of rows)conversations[agent]=runs;
  updateHistory();
  clearTimeout(pollTimer);
  if(Object.keys(agents).some(working))pollTimer=setTimeout(()=>poll().catch(showError),1600);
}
function showError(error) {const el=root.querySelector('#agent-error');if(el)el.textContent=error.message;}
async function openAgent(agent) {
  activeAgent=agent;
  renderShell();
  if(session.user){
    await loadAgentState();
    const kind=session.view==='project'?'project':session.view==='agreement'?'agreement':null;
    if(kind&&session.selected&&selectedRefs[agent].size===0)selectedRefs[agent].add(kind+':'+session.selected);
    renderShell();
    root.querySelector('#agent-message')?.focus();
  }
}
async function send(agent, prompt, refs) {
  const epoch=generation;
  historyRevision++;
  const signature=JSON.stringify({prompt,refs});
  if(pendingRequests[agent]?.signature!==signature)pendingRequests[agent]={signature,key:crypto.randomUUID()};
  const run=await api('/agents/runs','POST',{agent,prompt,context_refs:refs,request_key:pendingRequests[agent].key});
  delete pendingRequests[agent];
  if(epoch!==generation)return;
  historyRevision++;
  if(!conversations[agent].some(item=>item.id===run.id))conversations[agent].push(run);messages[agent]='';
  if(activeAgent===agent){const composer=root.querySelector('#agent-message');if(composer)composer.value='';}
  updateHistory();
  clearTimeout(pollTimer);pollTimer=setTimeout(()=>poll().catch(showError),800);
}
root.addEventListener('click',async event=>{
  const button=event.target.closest('button');
  try {
    if(event.target.closest('[data-sign-in]')){activeAgent=null;expanded=false;renderShell();return;}
    if(!button)return;
    if(button.dataset.agent){await openAgent(button.dataset.agent);return;}
    if(button.hasAttribute('data-expand')){expanded=!expanded;renderShell();root.querySelector('[data-expand]')?.focus();return;}
    if(button.hasAttribute('data-close')){const prior=activeAgent;activeAgent=null;expanded=false;renderShell();root.querySelector(`[data-agent="${prior}"]`)?.focus();return;}
    if(button.hasAttribute('data-save-preferences')){
      preferences=(await api('/agents/preferences','PUT',{content:root.querySelector('#agent-preferences').value})).content;
      root.querySelector('#preference-status').textContent='Preferences saved for future runs.';return;
    }
    if(button.dataset.retry){
      const run=conversations[activeAgent].find(r=>r.id===button.dataset.retry);
      button.disabled=true;await send(activeAgent,run.prompt,run.context_refs);return;
    }
    if(button.dataset.copy){
      const run=conversations[activeAgent].find(r=>r.id===button.dataset.copy);
      await navigator.clipboard.writeText(run.response);button.textContent='Copied';return;
    }
    if(button.dataset.apply){
      const run=conversations[activeAgent].find(r=>r.id===button.dataset.apply);
      const editor=document.querySelector('[data-form="project-save"] textarea[name="script"]');
      if(!editor)throw new Error('Open a project to use this reply in its script editor.');
      editor.value=run.response;editor.focus();button.textContent='Added to editor · save the draft to keep it';
    }
  }catch(error){showError(error);if(button)button.disabled=false;}
});
root.addEventListener('input',event=>{if(event.target.id==='agent-message')messages[activeAgent]=event.target.value;});
root.addEventListener('change',event=>{
  if(event.target.dataset.context){
    const selected=selectedRefs[activeAgent];
    if(event.target.checked)selected.add(event.target.dataset.context);else selected.delete(event.target.dataset.context);
    const count=root.querySelector('.agent-context summary span');if(count)count.textContent=selected.size+' selected';
  }
});
root.addEventListener('submit',async event=>{
  if(event.target.id!=='agent-compose')return;
  event.preventDefault();
  const agent=activeAgent,button=event.target.querySelector('button');button.disabled=true;
  root.querySelector('#agent-error').textContent='';
  const refs=[...selectedRefs[agent]].map(value=>{const [kind,id]=value.split(':');return{kind,id};});
  try{await send(agent,messages[agent],refs);}catch(error){showError(error);button.disabled=false;}
});
root.addEventListener('keydown',event=>{if(event.key==='Escape'&&activeAgent){if(expanded)expanded=false;else activeAgent=null;renderShell();}});
root.addEventListener('dblclick',event=>{
  if(event.target.closest('[data-agent]')||event.target.closest('.agent-portrait')){expanded=true;renderShell();root.querySelector('#agent-message')?.focus();}
});
window.addEventListener('loopy-session',event=>{
  const changed=session.user?.id!==event.detail.user?.id;
  session=event.detail;
  if(changed){
    generation++;loaded=false;records=[];preferences='';clearTimeout(pollTimer);
    for(const agent of Object.keys(agents)){conversations[agent]=[];messages[agent]='';selectedRefs[agent].clear();delete pendingRequests[agent];}
    if(session.user)void loadAgentState().then(renderShell).catch(showError);
    else activeAgent=null;
  }
  renderShell();
});
renderShell();

window.addEventListener('loopy-open-agent',event=>{if(agents[event.detail])void openAgent(event.detail).catch(showError);});
