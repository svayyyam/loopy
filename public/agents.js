const agents = {
  spark: {
    name:'Spark', role:'Create and improve your content', greeting:'What are you working on?',
    placeholder:'Plan shots, describe your takes or ask for caption ideas…',
    starters:{shoot:'Build a timed shot list with lighting and sound cues for ',edit:'Suggest cuts, effects and timed subtitles for these takes: ',create:'Help me draft a hook, script and caption for ',coach:'Give me feedback and suggest one thing to try next.'}
  },
  kin: {
    name:'Kin', role:'Plan campaigns and find collaborators', greeting:'What are you planning?',
    placeholder:'Describe your campaign or the creator or brand you want to meet…'
  }
};
const names = {spark:'Spark', kin:'Kin', cue:'Cue'};
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const refKey = ref => ref.kind + ':' + ref.id;
const assignedAgent = () => session.user ? (session.user.role === 'brand' ? 'kin' : 'spark') : null;
const currentAgent = agent => agent === 'cue' ? 'spark' : agent;
const canContinue = () => true;
const canReplacePrompt = () => !draft.trim() || Object.values(agents[activeAgent||assignedAgent()]?.starters??{}).includes(draft);
const canHandoff = (agent,kind) => kind==='project'||kind==='experiment'
  ? session.user?.role==='creator'&&agent==='spark'
  : session.user?.role==='brand'&&agent==='kin';

function formatReply(text) {
  return escape(text)
    .replace(/^#{1,5} (.+)$/gm,'<strong>$1</strong>')
    .replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>')
    .replace(/^[-*] /gm,'• ');
}

const root = document.createElement('div');
root.id = 'loopy-agents';
document.body.append(root);
let session = {}, records = [], preferences = '', timeline = [], activeAgent = null;
let open = false, expanded = false, sending = false, draft = '', replyTo = null;
let generation = 0, opening = 0, historyRevision = 0, pollTimer, pendingRequest;
let hasOlder = false, loadingOlder = false, loadedOlder = false;
const selected = new Set();

function currentRecord() {
  const kind = {project:'project',agreement:'agreement',report:'campaign'}[session.view];
  return kind && session.selected ? kind + ':' + session.selected : null;
}

async function api(path, method='GET', data) {
  const response = await fetch('/api'+path, {method,headers:{'Content-Type':'application/json',...(session.csrf?{'X-CSRF-Token':session.csrf}:{})},...(data?{body:JSON.stringify(data)}:{})});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed');
  return result;
}

function character(agent, large=false) {
  return '<span class="agent-character '+agent+' '+(large?'large':'')+'" aria-hidden="true"><img src="/assets/'+agent+'.jpeg" alt=""></span>';
}

function working() { return timeline.some(run=>run.state==='running'); }

function renderShell() {
  const defaultAgent = assignedAgent();
  if (defaultAgent && !root.querySelector('[data-agent="spark"]')) {
    root.innerHTML = '<nav class="agent-dock" aria-label="Loopy specialists"><button type="button" class="agent-button loopy" data-agent="loopy" aria-label="Open Loopy chat" aria-controls="agent-panel"><span class="agent-peek loopy-peek"><img src="/assets/loopy-icon.png" alt=""></span><span class="agent-name">Loopy</span></button>'+Object.entries(agents).map(([key,a])=>'<button type="button" class="agent-button '+key+'" data-agent="'+key+'" aria-label="Chat with '+a.name+'" aria-controls="agent-panel"><span class="agent-peek">'+character(key)+'</span><span class="agent-name">'+a.name+'</span><small class="agent-dock-state"></small></button>').join('')+'</nav>';
  } else if (!defaultAgent) root.replaceChildren();
  for (const dock of root.querySelectorAll('[data-agent]')) {
    const key=dock.dataset.agent;
    dock.setAttribute('aria-pressed',String(open&&(key==='loopy'||key===activeAgent)));
    dock.classList.toggle('selected',open&&(key==='loopy'||key===activeAgent));
  }
  root.querySelector('#agent-panel')?.remove();
  if (open) root.insertAdjacentHTML('beforeend',panel(activeAgent||defaultAgent));
  document.body.classList.toggle('agent-chat-open',open);
  document.body.classList.toggle('agent-chat-expanded',open && expanded);
  document.querySelector('#app').inert = open && expanded;
  updateHistory();
}

function contextPanel() {
  const available = new Set(records.map(refKey));
  const options = [...records.map(record=>({key:refKey(record),label:record.label,kind:record.kind})),
    ...[...selected].filter(key=>!available.has(key)).map(key=>({key,label:'Unavailable attachment',kind:key.split(':')[0]}))];
  return `<details><summary>Context & preferences <span>${selected.size} selected</span></summary>
      <p>Choose the saved records this reply can use.</p><div class="context-list">${options.map(option=>`<label><input type="checkbox" data-context="${escape(option.key)}" ${selected.has(option.key)?'checked':''}> <span>${escape(option.label)} <small>${escape(option.kind)}</small></span></label>`).join('')||'<p>Save a project, observation or campaign to attach it here.</p>'}</div>
      <label>Preferences to remember<textarea id="agent-preferences" maxlength="2000" placeholder="For example, short Hindi videos with a friendly tone">${escape(preferences)}</textarea></label><button type="button" data-save-preferences>Save preferences</button><p id="preference-status" role="status"></p></details>`;
}

function panel(agent) {
  const a = agents[agent];
  return `<section id="agent-panel" class="agent-panel ${agent} ${expanded?'expanded':''}" aria-label="${a.name} chat">
    <header class="agent-header"><div class="agent-portrait">${character(agent,true)}</div><div><h2>${a.name}</h2><p>${a.role}</p></div><button type="button" class="agent-expand" data-expand aria-label="${expanded?'Restore side chat':'Expand chat'}">${expanded?'↙':'⤢'}</button><button type="button" class="agent-close" data-close aria-label="Close agent chat">×</button></header>
    <div class="agent-context">${contextPanel()}</div>
    <div id="agent-history" class="agent-history" role="log" aria-label="${a.name} conversation"></div>
    <p id="agent-error" class="agent-error" role="alert"></p>
    <form id="agent-compose">
      ${a.starters?'<div class="agent-starters" aria-label="Suggested prompts"><button type="button" data-starter="create">Create</button><button type="button" data-starter="shoot">Shoot</button><button type="button" data-starter="edit">Edit</button><button type="button" data-starter="coach">Coach</button></div>':''}
      ${replyTo?`<div class="agent-replying"><span>Continuing a previous turn</span><button type="button" data-clear-reply>Clear</button></div>`:''}
      <label class="sr-only" for="agent-message">Message ${a.name}</label><textarea id="agent-message" name="message" maxlength="4000" required placeholder="${escape(a.placeholder)}">${escape(draft)}</textarea>
      <div><span id="agent-state"></span><button type="submit">Send</button></div>
    </form>
  </section>`;
}

const handoffs = {
  project: {label:'Review project draft', fields:{hook:'Hook',script:'Script',caption:'Caption'}},
  experiment: {label:'Plan experiment', fields:{hypothesis:'Hypothesis',change_tested:'Change to test'}},
  campaign: {label:'Review campaign brief', fields:{title:'Campaign name',brief:'Brief',goal:'Goal',deadline:'Deadline',budget:'Budget (INR)'}},
  invitation: {label:'Review invitation', fields:{invitation:'Invitation'}},
  guidance: {label:'Review guidance', fields:{guidance:'Guidance'}}
};

function draftContent(run) {
  const data = run.draft ?? {};
  return Object.entries(handoffs).map(([kind, {label, fields}])=>{
    const entries = Object.entries(fields).filter(([key])=>Object.hasOwn(data,key));
    if (!entries.length) return '';
    const preview = entries.map(([key, name])=>`<dt>${name}</dt><dd>${escape(data[key])}</dd>`).join('');
    return `<div class="agent-draft"><dl>${preview}</dl>${canContinue(run)&&canHandoff(run.agent,kind) ?
      `<button type="button" data-handoff="${kind}" data-run-id="${escape(run.id)}">${label}</button>` : ''}</div>`;
  }).join('');
}

function updateHistory() {
  const busy = working();
  for(const dock of root.querySelectorAll('[data-agent]')){
    dock.classList.toggle('working',busy);
    const state=dock.querySelector('small');if(state)state.textContent=busy?'Working':'';
  }
  const list = root.querySelector('#agent-history');
  if (!list) return;
  const openNotes = new Set([...list.querySelectorAll('details[open]')].map(note=>note.closest('[data-run]').dataset.run));
  const atBottom = list.scrollHeight-list.scrollTop-list.clientHeight<80;
  const scrollTop = list.scrollTop;
  list.innerHTML = timeline.map(run=>`<article class="agent-turn" data-run="${escape(run.id)}"><p class="user-message">${escape(run.prompt)}</p>
    ${run.context_refs.length?`<p class="context-note">${run.context_refs.length} attached record${run.context_refs.length===1?'':'s'}</p>`:''}
    <strong class="reply-name ${escape(run.agent)}">${names[run.agent]}</strong>
    ${run.state==='completed'?`<p class="agent-answer">${formatReply(run.response)}</p>${draftContent(run)}<div class="agent-result-actions"><button type="button" data-copy="${escape(run.id)}">Copy reply</button>${canContinue(run)?`<button type="button" data-continue="${escape(run.id)}">${run.agent==='cue'?'Continue in Spark':'Follow up'}</button>`:''}</div>`:run.state==='failed'?`<p class="agent-error">${escape(run.error)}</p>${canContinue(run)?`<button type="button" data-retry="${escape(run.id)}">Edit and retry</button>`:''}`:'<p class="agent-pending" role="status">Thinking with your context…</p>'}
    ${run.consultations.length?`<details class="consultation"><summary>Consulted ${run.consultations.map(c=>escape(names[c.agent]||c.agent)).join(', ')}</summary>${run.consultations.map(c=>`<p>${formatReply(c.response)}</p>`).join('')}</details>`:''}</article>`).join('')||`<div class="agent-welcome"><h3>${agents[assignedAgent()].greeting}</h3></div>`;
  for (const note of list.querySelectorAll('details')) note.open = openNotes.has(note.closest('[data-run]').dataset.run);
  if (hasOlder) list.insertAdjacentHTML('afterbegin','<div class="agent-result-actions"><button type="button" data-load-older>Load earlier messages</button></div>');
  list.scrollTop = atBottom ? list.scrollHeight : scrollTop;
  root.querySelector('.agent-portrait').classList.toggle('working',busy);
  root.querySelector('#agent-compose [type="submit"]').disabled = sending || busy;
  root.querySelector('#agent-state').textContent = busy?'Working…':'Shift + Enter for a new line';
}

async function poll() {
  if (!session.user) return;
  const epoch = generation, revision = ++historyRevision;
  const rows = await api('/agents/runs');
  if (epoch!==generation || revision!==historyRevision) return;
  mergeTimeline(rows);
  if (!loadedOlder) hasOlder = rows.length === 80;
  updateHistory();
  clearTimeout(pollTimer);
  if (working()) pollTimer = setTimeout(()=>poll().catch(showError),1600);
}

function mergeTimeline(rows) {
  const merged = new Map(timeline.map(row=>[row.id,row]));
  for (const row of rows) merged.set(row.id,row);
  timeline = [...merged.values()].sort((a,b)=>a.position-b.position);
}

async function loadOlder() {
  if (loadingOlder || !timeline.length) return;
  const epoch = generation;
  const list = root.querySelector('#agent-history');
  const offset = list.scrollHeight - list.scrollTop;
  loadingOlder = true;
  try {
    const rows = await api('/agents/runs?before='+timeline[0].position);
    if (epoch!==generation) return;
    loadedOlder = true;
    hasOlder = rows.length === 80;
    mergeTimeline(rows);
    updateHistory();
    if (list.isConnected) list.scrollTop = list.scrollHeight - offset;
  } finally {
    if (epoch===generation) loadingOlder = false;
  }
}

function showError(error) {
  const el = root.querySelector('#agent-error');
  if (el) el.textContent = error.message;
}

async function openAgent({prompt, context, agent} = {}) {
  if (!assignedAgent()) return;
  if (agent && agents[agent]) activeAgent = agent;
  if (!activeAgent) activeAgent = assignedAgent();
  const ticket = ++opening, epoch = generation;
  if (prompt && canReplacePrompt()) draft = prompt;
  if (context) {
    selected.clear();
    selected.add(refKey(context));
    replyTo = null;
  }
  open = true;
  renderShell();
  root.querySelector('#agent-message').focus();
  const data = await api('/agents');
  if (ticket!==opening || epoch!==generation || !open) return;
  records = data.records;
  preferences = data.preferences.content;
  const contextBox = root.querySelector('.agent-context');
  if (!contextBox.querySelector('details').open) contextBox.innerHTML = contextPanel();
  await poll();
}

function closeAgent() {
  open = false;
  expanded = false;
  opening++;
  renderShell();
}

async function send(prompt, refs) {
  const epoch = generation;
  const body = {prompt,agent:activeAgent||assignedAgent(),context_refs:refs,reply_to:replyTo};
  const signature = JSON.stringify(body);
  if (pendingRequest?.signature!==signature) pendingRequest = {signature,key:crypto.randomUUID()};
  const run = await api('/agents/runs','POST',{...body,request_key:pendingRequest.key});
  if (epoch!==generation) return;
  pendingRequest = null;
  if (replyTo && replyTo===body.reply_to && selected.size===refs.length && refs.every(ref=>selected.has(refKey(ref)))) replyTo = run.id;
  historyRevision++;
  if (!timeline.some(item=>item.id===run.id)) timeline.push(run);
  if (draft===prompt) {
    draft = '';
    const composer = root.querySelector('#agent-message');
    if (composer) composer.value = '';
  }
  updateHistory();
  clearTimeout(pollTimer);
  pollTimer = setTimeout(()=>poll().catch(showError),800);
}

function continueFrom(run, retry) {
  selected.clear();
  for (const ref of run.context_refs) selected.add(refKey(ref));
  replyTo = retry ? run.reply_to : run.id;
  activeAgent = currentAgent(run.agent);
  if (retry) draft = run.prompt;
  renderShell();
  root.querySelector('#agent-message').focus();
}

root.addEventListener('click',async event=>{
  const button = event.target.closest('button');
  if (!button) return;
  try {
    if (button.dataset.agent) {
      activeAgent=button.dataset.agent==='loopy'?(activeAgent||assignedAgent()):button.dataset.agent;
      await openAgent({agent:activeAgent}); return;
    }
    if (button.hasAttribute('data-load-older')) { await loadOlder(); return; }
    if (button.hasAttribute('data-expand')) {
      expanded = !expanded;
      renderShell();
      root.querySelector('[data-expand]').focus();
      return;
    }
    if (button.hasAttribute('data-close')) { closeAgent(); root.querySelector('[data-agent]').focus(); return; }
    if (button.dataset.starter) {
      const composer = root.querySelector('#agent-message');
      if (canReplacePrompt()) composer.value = draft = agents[activeAgent||assignedAgent()].starters[button.dataset.starter];
      composer.focus();
      return;
    }
    if (button.hasAttribute('data-clear-reply')) {
      replyTo = null;
      renderShell();
      root.querySelector('#agent-message').focus();
      return;
    }
    if (button.hasAttribute('data-save-preferences')) {
      const epoch = generation;
      const result = await api('/agents/preferences','PUT',{content:root.querySelector('#agent-preferences').value});
      if (epoch!==generation) return;
      preferences = result.content;
      const status = root.querySelector('#preference-status');
      if (status) status.textContent = 'Preferences saved.';
      return;
    }
    const run = timeline.find(item=>item.id===(button.dataset.continue || button.dataset.retry || button.dataset.copy || button.dataset.runId));
    if (!run) return;
    if (button.dataset.continue || button.dataset.retry) { continueFrom(run,Boolean(button.dataset.retry)); return; }
    if (button.dataset.copy) {
      await navigator.clipboard.writeText([run.response,...Object.values(handoffs).flatMap(({fields})=>
        Object.entries(fields).filter(([key])=>Object.hasOwn(run.draft??{},key)).map(([key,label])=>label+': '+run.draft[key])
      )].filter(Boolean).join('\n\n'));
      button.textContent = 'Copied';
      return;
    }
    if (button.dataset.handoff) {
      closeAgent();
      window.dispatchEvent(new CustomEvent('loopy-use',{detail:{kind:button.dataset.handoff,run}}));
    }
  } catch (error) { showError(error); }
});

root.addEventListener('input',event=>{if(event.target.id==='agent-message')draft=event.target.value;});
root.addEventListener('change',event=>{
  const key = event.target.dataset.context;
  if (!key) return;
  if (event.target.checked) selected.add(key); else selected.delete(key);
  root.querySelector('.agent-context summary span').textContent = selected.size+' selected';
});
root.addEventListener('submit',async event=>{
  if (event.target.id!=='agent-compose') return;
  event.preventDefault();
  if (sending || working()) return;
  const epoch = generation;
  const refs = [...selected].map(value=>{const [kind,id]=value.split(':');return {kind,id};});
  sending = true;
  root.querySelector('#agent-error').textContent = '';
  event.target.querySelector('[type="submit"]').disabled = true;
  try { await send(event.target.elements.namedItem('message').value,refs); }
  catch (error) { if(epoch===generation)showError(error); }
  finally { if(epoch===generation){sending=false;updateHistory();} }
});
root.addEventListener('keydown',event=>{
  if (event.key==='Escape' && open) {
    if (expanded) { expanded=false;renderShell();root.querySelector('[data-expand]').focus(); }
    else { closeAgent();root.querySelector('[data-agent]').focus(); }
  }
  if (event.target.id==='agent-message' && event.key==='Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!sending && !working()) event.target.form.requestSubmit();
  }
});
root.addEventListener('dblclick',event=>{
  if (open && event.target.closest('[data-agent],.agent-portrait')) {
    expanded = true;
    renderShell();
    root.querySelector('#agent-message').focus();
  }
});

window.addEventListener('loopy-session',event=>{
  const changed = session.user?.id!==event.detail.user?.id;
  const before = currentRecord();
  session = event.detail;
  if (changed || before!==currentRecord()) {
    selected.clear();
    if (currentRecord()) selected.add(currentRecord());
    replyTo = null;
  }
  if (changed) {
    generation++;
    opening++;
    clearTimeout(pollTimer);
    records = [];
    preferences = '';
    timeline = [];
    hasOlder = loadedOlder = loadingOlder = false;
    draft = '';
    sending = false;
    open = false;
    expanded = false;
    pendingRequest = null;
    activeAgent = assignedAgent();
  }
  renderShell();
});

window.addEventListener('loopy-open-agent',event=>{void openAgent(event.detail).catch(showError);});
