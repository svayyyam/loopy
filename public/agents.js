const agents = {
  spark: {
    name:'Spark', role:'Create and improve your content', greeting:'What are you working on?',
    placeholder:'Plan shots, describe your takes or ask for caption ideas…',
    starters:{shoot:'Build a timed shot list with lighting and sound cues for ',edit:'Suggest cuts, effects and timed subtitles for these takes: ',create:'Help me draft a hook, script and caption for ',coach:'Give me feedback and suggest one thing to try next.'}
  },
  kin: {
    name:'Kin', role:'Plan campaigns and find collaborators', greeting:'What are you planning?',
    placeholder:'Describe your campaign or ideal collaborator…',
    starters:{brief:'Help me write a campaign brief for ',search:'Find creators who fit this campaign: ',invite:'Draft a creator invitation for '}
  }
};
function profile(agent){
  if(agent==='kin' && session.user?.role==='creator')return {
    name:'Kin',role:'Find brands and open campaigns',greeting:'Which brands would you love to work with?',
    placeholder:'Describe your niche, audience or ideal partnership…',
    starters:{brands:'Which public brands fit my profile and why?',campaigns:'Show me relevant open campaigns with deadlines.',pitch:'Draft a short pitch for '},
    tool:'opportunities',label:'Brand matches'
  };
  if(agent==='spark' && session.user?.role==='brand')return {
    name:'Spark',role:'Build a product kit for creators',greeting:'What product should creators showcase?',
    placeholder:'Add your product, approved facts and asset links…',
    starters:{kit:'Make a creator kit for this product: ',demo:'Plan a 20-second product demo for ',caption:'Write a sponsored caption for '},
    tool:'resources',label:'Product kit'
  };
  return {...agents[agent],tool:agent==='kin'?'market':'projects',label:agent==='kin'?'Find creators':'Creator studio'};
}
const drafts = new Map();
function switchTo(agent){
  if(agent===activeAgent)return;
  drafts.set(activeAgent,draft);
  activeAgent=agent;
  draft=drafts.get(agent)||'';
  replyTo=null;
  selected.clear();
  if(currentRecord())selected.add(currentRecord());
}
const names = {spark:'Spark', kin:'Kin', cue:'Cue'};
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const refKey = ref => ref.kind + ':' + ref.id;
const assignedAgent = () => session.user ? (session.user.role === 'brand' ? 'kin' : 'spark') : null;
const currentAgent = agent => agent === 'cue' ? 'spark' : agent;
const canContinue = () => true;
const canReplacePrompt = () => !draft.trim() || Object.values(profile(activeAgent||assignedAgent())?.starters??{}).includes(draft);
const canHandoff = (agent,kind) => kind==='resources' ? session.user?.role==='brand'&&agent==='spark'
  : kind==='invitation' ? agent==='kin'
  : kind==='project'||kind==='experiment'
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
let available = true, open = false, expanded = false, sending = false, draft = '', replyTo = null;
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

function character(agent) {
  return '<span class="agent-character '+agent+'" aria-hidden="true"><img src="/assets/'+agent+'.jpeg" alt=""></span>';
}

function working() { return timeline.some(run=>run.state==='running'); }

function renderShell() {
  const agent = activeAgent || assignedAgent();
  for(const button of document.querySelectorAll('.specialists [data-agent]')){
    button.setAttribute('aria-pressed',String(open&&button.dataset.agent===activeAgent));
  }
  if (!open) root.replaceChildren();
  else {
    // Keep the header mounted through the first click of a double-click.
    if (!root.firstElementChild) root.innerHTML = panel();
    const chat = root.firstElementChild;
    chat.className = 'agent-panel '+agent;
    chat.setAttribute('aria-label', names[agent]+' chat');
    for (const tab of chat.querySelectorAll('[data-switch]')) {
      tab.setAttribute('aria-pressed',String(tab.dataset.switch===agent));
    }
    chat.querySelector('.agent-body').innerHTML = conversation(agent);
  }
  syncSize();
  updateHistory();
}

function syncSize() {
  const panel = root.querySelector('#agent-panel');
  panel?.classList.toggle('expanded',expanded);
  panel?.querySelector('[data-expand]').setAttribute('aria-label',expanded?'Restore side chat':'Expand chat');
  document.body.classList.toggle('agent-chat-expanded',open && expanded);
  document.querySelector('#app').inert = open && expanded;
}

function resizeChat(full) {
  expanded = full;
  syncSize();
  root.querySelector('#agent-message').focus({preventScroll:true});
}

function contextPanel() {
  const available = new Set(records.map(refKey));
  const options = [...records.map(record=>({key:refKey(record),label:record.label,kind:record.kind})),
    ...[...selected].filter(key=>!available.has(key)).map(key=>({key,label:'Unavailable attachment',kind:key.split(':')[0]}))];
  return `<details><summary>Context & preferences <span>${selected.size||""}</span></summary>
      <p>Choose the saved records this reply can use.</p><div class="context-list">${options.map(option=>`<label><input type="checkbox" data-context="${escape(option.key)}" ${selected.has(option.key)?'checked':''}> <span>${escape(option.label)} <small>${escape(option.kind)}</small></span></label>`).join('')||'<p>Save a project, observation or campaign to attach it here.</p>'}</div>
      <label>Preferences to remember<textarea id="agent-preferences" maxlength="2000" placeholder="For example, short Hindi videos with a friendly tone">${escape(preferences)}</textarea></label><button type="button" data-save-preferences>Save preferences</button><p id="preference-status" role="status"></p></details>`;
}

function panel() {
  return `<section id="agent-panel">
    <header class="agent-header">
      ${['spark','kin'].map(key=>`<button data-switch="${key}" title="Double-click to expand ${names[key]}"><img src="/assets/${key}.jpeg" alt="">${names[key]}</button>`).join('')}
      <button data-expand aria-label="Expand chat"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 10V4h6m4 16h6v-6M4 4l6 6m4 4 6 6"/><path d="M10 4v6H4m16 4h-6v6M4 4l6 6m4 4 6 6"/></svg></button>
      <button data-close aria-label="Close agent chat"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </header>
    <div class="agent-body"></div>
  </section>`;
}

function conversation(agent) {
  const a = profile(agent);
  return `<div class="agent-context"><button data-tool="${a.tool}">${a.label} ↗</button><div class="context-options">${contextPanel()}</div>
    <button data-loops><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 11V9a5 5 0 0 1 5-5h10l-3-3m3 3-3 3m4 6v2a5 5 0 0 1-5 5H5l3 3m-3-3 3-3"/></svg>Loops</button>
    ${agent==='spark'&&session.user.role==='creator'?'<button data-reel>Make a Reel</button>':''}</div>
    <div id="agent-history" class="agent-history" role="log" aria-label="${a.name} conversation"></div>
    <p id="agent-error" class="agent-error" role="alert"></p>
    <form id="agent-compose">
      ${a.starters?`<div class="agent-starters" aria-label="Suggested prompts">${Object.keys(a.starters).map(k=>`<button type="button" data-starter="${k}">${k[0].toUpperCase()+k.slice(1)}</button>`).join('')}</div>`:''}
      ${replyTo?`<div class="agent-replying"><span>Continuing a previous turn</span><button type="button" data-clear-reply>Clear</button></div>`:''}
      <div class="message-box"><label class="sr-only" for="agent-message">Message ${a.name}</label><textarea id="agent-message" rows="2" name="message" maxlength="4000" required placeholder="${escape(a.placeholder)}">${escape(draft)}</textarea>
      <div class="message-actions"><span id="agent-state" role="status"></span><button type="submit" aria-label="Send message"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 20V4m-7 7 7-7 7 7"/></svg></button></div></div>
    </form>`;
}

const handoffs = {
  resources:{label:'Review product kit',fields:{resources:'Creator resources'}},
  project: {label:'Review project draft', fields:{hook:'Hook',script:'Script',caption:'Caption'}},
  experiment: {label:'Plan experiment', fields:{hypothesis:'Hypothesis',change_tested:'Change to test'}},
  campaign: {label:'Review campaign brief', fields:{title:'Campaign name',brief:'Brief',goal:'Goal',deadline:'Deadline',budget:'Budget (INR)'}},
  invitation: {label:'Review invitation', fields:{invitation:'Invitation'}},
  guidance: {label:'Review guidance', fields:{guidance:'Guidance'}}
};

function draftContent(run) {
  const data = run.draft ?? {};
  return Object.entries(handoffs).map(([kind, {label, fields}])=>{
    if(kind==='project'&&data.resources)return '';
    const entries = Object.entries(fields).filter(([key])=>Object.hasOwn(data,key));
    if (!entries.length) return '';
    const preview = entries.map(([key, name])=>`<dt>${name}</dt><dd>${escape(data[key])}</dd>`).join('');
    return `<div class="agent-draft"><dl>${preview}</dl>${canContinue(run)&&canHandoff(run.agent,kind) ?
      `<button type="button" data-handoff="${kind}" data-run-id="${escape(run.id)}">${kind==='invitation'&&session.user.role==='creator'?'Review pitch':label}</button>` : ''}</div>`;
  }).join('');
}

function updateHistory() {
  const busy = working();
  const list = root.querySelector('#agent-history');
  if (!list) return;
  const openNotes = new Set([...list.querySelectorAll('details[open]')].map(note=>note.closest('[data-run]').dataset.run));
  const atBottom = list.scrollHeight-list.scrollTop-list.clientHeight<80;
  const scrollTop = list.scrollTop;
  list.innerHTML = timeline.map(run=>`<article class="agent-turn" data-run="${escape(run.id)}">
    ${run.loop_name?`<div class="loop-origin"><strong>${escape(run.loop_name)}</strong> ${escape(new Date(run.created_at).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))}</div>`:''}<p class="user-message">${escape(run.prompt)}</p>
    ${run.context_refs.length?`<p class="context-note">${run.context_refs.length} attached record${run.context_refs.length===1?'':'s'}</p>`:''}
    <strong class="reply-name ${escape(run.agent)}">${names[run.agent]}</strong>
    ${run.state==='completed'?`<p class="agent-answer">${formatReply(run.response)}</p>${draftContent(run)}${run.review?`<aside class="loop-review"><strong>Second look</strong> ${escape(run.review)}</aside>`:''}<div class="agent-result-actions"><button type="button" data-repeat="${escape(run.id)}">Save as loop</button><button type="button" data-copy="${escape(run.id)}">Copy reply</button>${canContinue(run)?`<button type="button" data-continue="${escape(run.id)}">${run.agent==='cue'?'Continue in Spark':'Follow up'}</button>`:''}</div>`:run.state==='failed'?`<p class="agent-error">${escape(run.error)}</p>${canContinue(run)?`<button type="button" data-retry="${escape(run.id)}">Edit and retry</button>`:''}`:`<p class="agent-pending" role="status">${run.loop_name?(run.response||Object.keys(run.draft).length?'Checking the draft…':'Working on your loop…'):'Thinking with your context…'}</p>`}
    ${run.consultations.length?`<details class="consultation"><summary>Consulted ${run.consultations.map(c=>escape(names[c.agent]||c.agent)).join(', ')}</summary>${run.consultations.map(c=>`<p>${formatReply(c.response)}</p>`).join('')}</details>`:''}</article>`).join('')||`<div class="agent-welcome">${character(activeAgent)}<h3>${profile(activeAgent).greeting}</h3><p>${profile(activeAgent).role}</p></div>`;
  for (const note of list.querySelectorAll('details')) note.open = openNotes.has(note.closest('[data-run]').dataset.run);
  if (hasOlder) list.insertAdjacentHTML('afterbegin','<div class="agent-result-actions"><button type="button" data-load-older>Load earlier messages</button></div>');
  list.scrollTop = atBottom ? list.scrollHeight : scrollTop;
  root.querySelector('#agent-compose [type="submit"]').disabled = !available || sending || busy;
  root.querySelector('#agent-state').textContent = !available?'Chat offline · Use '+profile(activeAgent).label+' above':busy?'Working…':'Shift + Enter for a new line';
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
  if (open && agent===activeAgent && !prompt && !context) {
    root.querySelector('#agent-message').focus({preventScroll:true});
    return;
  }
  if (agent && agents[agent]) switchTo(agent);
  if (!activeAgent) activeAgent = assignedAgent();
  const ticket = ++opening, epoch = generation;
  const keepDraft=prompt && !canReplacePrompt() && prompt!==draft;
  if (prompt && !keepDraft) draft = prompt;
  if (context) {
    selected.clear();
    selected.add(refKey(context));
    replyTo = null;
  }
  open = true;
  renderShell();
  if(keepDraft)root.querySelector('#agent-error').textContent='Your unsent draft is still here. Clear it and try again to load the new prompt.';
  root.querySelector('#agent-message').focus({preventScroll:true});
  const data = await api('/agents');
  if (ticket!==opening || epoch!==generation || !open) return;
  available=data.available;
  records = data.records;
  preferences = data.preferences.content;
  const contextBox = root.querySelector('.context-options');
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
  if(activeAgent!==body.agent && drafts.get(body.agent)===prompt) drafts.delete(body.agent);
  if (activeAgent===body.agent && draft===prompt) {
    draft = '';
    const composer = root.querySelector('#agent-message');
    if (composer) composer.value = '';
  }
  updateHistory();
  clearTimeout(pollTimer);
  pollTimer = setTimeout(()=>poll().catch(showError),800);
}

function continueFrom(run, retry) {
  switchTo(currentAgent(run.agent));
  selected.clear();
  for (const ref of run.context_refs) selected.add(refKey(ref));
  replyTo = retry ? run.reply_to : run.id;

  if (retry) draft = run.prompt;
  renderShell();
  root.querySelector('#agent-message').focus();
}

root.addEventListener('click',async event=>{
  const button = event.target.closest('button');
  if (!button) return;
  try {
    if(button.dataset.switch){await openAgent({agent:button.dataset.switch});return;}
    if(button.hasAttribute('data-loops') || button.dataset.repeat){
      const epoch=generation;
      const {openLoops}=await import('./loops.js');
      if(epoch!==generation || !open)return;
      const turn=timeline.find(r=>r.id===button.dataset.repeat);
      openLoops({api,escape,role:session.user.role,agent:turn?currentAgent(turn.agent):activeAgent,turn,
        async showRun(id){
          if(epoch!==generation)return;
          await poll();
          if(epoch!==generation)return;
          const target=[...root.querySelectorAll('[data-run]')].find(el=>el.dataset.run===id);
          if(target)target.scrollIntoView({block:'start'});
          else showError(new Error('Load earlier messages to see this result.'));
        }});
      return;
    }
    if(button.hasAttribute('data-reel'))return openReel();
    if(button.dataset.tool){
      closeAgent();
      window.dispatchEvent(new CustomEvent('loopy-tool',{detail:button.dataset.tool}));
      return;
    }
    if (button.hasAttribute('data-load-older')) { await loadOlder(); return; }
    if (button.hasAttribute('data-expand')) {
      resizeChat(!expanded);
      return;
    }
    if (button.hasAttribute('data-close')) { closeAgent(); document.querySelector(`[data-agent="${activeAgent}"]`)?.focus(); return; }
    if (button.dataset.starter) {
      const composer = root.querySelector('#agent-message');
      if (canReplacePrompt()) composer.value = draft = profile(activeAgent||assignedAgent()).starters[button.dataset.starter];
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
  root.querySelector('.agent-context summary span').textContent = selected.size||'';
});
root.addEventListener('submit',async event=>{
  if (event.target.id!=='agent-compose') return;
  event.preventDefault();
  if (!available || sending || working()) return;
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
    if (expanded) resizeChat(false);
    else { closeAgent();document.querySelector(`[data-agent="${activeAgent}"]`)?.focus(); }
  }
  if (event.target.id==='agent-message' && event.key==='Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!sending && !working()) event.target.form.requestSubmit();
  }
});
document.addEventListener('dblclick',event=>{
  const launcher = event.target.closest('.specialists [data-agent], [data-switch]');
  if (!launcher || !assignedAgent()) return;
  const agent = launcher.dataset.agent || launcher.dataset.switch;
  if (!open || activeAgent!==agent) void openAgent({agent}).catch(showError);
  resizeChat(true);
});

window.addEventListener('loopy-close-agent',closeAgent);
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
    document.querySelector('.loop-dialog')?.close();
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
    available=true;
    drafts.clear();
    activeAgent = assignedAgent();
  }
  renderShell();
});

window.addEventListener('loopy-open-agent',event=>{void openAgent(event.detail).catch(showError);});

function openReel(){
  const dialog=document.createElement('dialog');
  dialog.className='spark-reel';
  dialog.innerHTML=`<header><strong>Spark · Reel editor</strong><button data-close>Close</button></header>
    <fieldset><select aria-label="Reel project"></select><section></section></fieldset>
    <p role="status">Opening Reels…</p>`;
  document.body.append(dialog);
  const find=selector=>dialog.querySelector(selector);
  const status=find('p'), picker=find('select'), pane=find('section'), controls=find('fieldset');
  const csrf=session.csrf;
  let projects=[],current,approved,playable=false,timer,pending;
  dialog.onclose=()=>{clearTimeout(timer);dialog.remove();};
  find('[data-close]').onclick=()=>dialog.close();
  dialog.showModal();

  async function request(action='',data){
    const response=await fetch('/api/reels'+action,{
      method:data?'POST':'GET',signal:AbortSignal.timeout(action==='/proposals'?180000:65000),
      headers:{'X-CSRF-Token':csrf,'Content-Type':data instanceof File?'video/mp4':'application/json'},
      body:data instanceof File?data:JSON.stringify(data)
    });
    const result=await response.json();
    if(!response.ok){
      if(result.state==='failed')pending=null;
      throw Object.assign(Error(result.error||'Reopen the Reel and retry.'),{status:response.status});
    }
    return result;
  }
  async function run(work){
    controls.disabled=true;
    try{await work();}
    catch(error){status.textContent=error.message+' Try again or reopen the editor.';}
    finally{controls.disabled=false;}
  }
  async function refresh(project){
    projects=await request();
    picker.innerHTML=projects.map(p=>`<option value="${p.project}">${escape(p.title)} · ${p.project.slice(0,5)}</option>`).join('')+'<option value="">New Reel</option>';
    if(project)picker.value=project;
    show();
  }
  let lastInstruction='',generation=0;
  const packingRequest='Show what fits in the first second, keep my opening line, and make the captions easier to read.';
  function directorTools(ready,reel){
    if(!current)return '';
    if(reel.planner!=='Warm only · no AI'){
      const undo=current.action==='apply'?'<button data-undo>Undo edit</button>':'';
      return undo+`<small>${escape(reel.planner)} · ${current.packing?'Authored packing notes, no video analysis':'Timeline and caption only, no shot notes'}</small>
        <label>Ask Spark<textarea rows="3" maxlength="200">${current.packing?packingRequest:'Make it warmer and keep my opening line.'}</textarea></label>
        <button data-propose disabled>Preview edit</button>`;
    }
    if(current.action==='apply')return current.grade==='Warm'?'<button data-undo>Undo Warm</button>':'<button data-undo>Undo edit</button>';
    if(current.grade==='Warm'){
      const earlier=ready.find(j=>j.action==='apply');
      return earlier?`<small>A newer edit prevents automatic undo.</small><button data-inspect="${earlier.parent}">Inspect original v${earlier.version-1}</button>`:'';
    }
    return `<small>Warm only · no AI</small><label>Ask Spark<input type="search" maxlength="200" value="Make it warmer and keep my opening line."></label>
      <button data-propose disabled>Preview edit</button>`;
  }
  function inspect(ref){
    const original=projects.find(p=>p.project===current.project).jobs.find(j=>j.id===ref);
    clearTimeout(timer);
    pane.innerHTML=`<strong>Original v${original.version} · ${escape(original.caption)}</strong>
      <video controls playsinline src="/api/reels/preview/${ref}"></video><button data-back>Back to latest draft</button>`;
    status.textContent='Viewing an earlier revision. No edits made.';
  }
  function compare(p){
    clearTimeout(timer);
    const name=p.simple?'Warm':'Proposed';
    pane.innerHTML=`<strong>Director Diff · based on v${current.version}</strong>
      <div class="reel-compare"><button data-side="base">A · Original</button><button data-side="warm">B · ${name}</button></div>
      <video controls playsinline preload="auto"></video>
      <small>${escape(p.planner)} · ${escape(p.receipt)}</small>
      ${p.planner!=='Warm only · no AI'?`<label>Refine<textarea maxlength="200" rows="2" placeholder="Keep my original first shot, just make the captions bigger."></textarea></label>
        <button data-refine="${p.id}">Revise preview</button>`:''}
      <button data-opening disabled>Play first 3 seconds</button>
      <div class="reel-compare"><button data-apply="${p.id}" disabled>Apply</button><button data-keep>Keep original</button></div>`;
    const video=find('video'),apply=find('[data-apply]'),opening=find('[data-opening]');
    let stop=false;
    video.ontimeupdate=()=>{
      if(stop&&video.currentTime>=3){video.pause();stop=false;}
    };
    opening.onclick=event=>{
      event.stopPropagation();
      video.currentTime=0;
      stop=true;
      video.play().catch(()=>{status.textContent='Press play to compare the opening.';});
    };
    function select(side){
      stop=false;
      const warm=side==='warm';
      for(const b of pane.querySelectorAll('[data-side]'))b.setAttribute('aria-pressed',String(b.dataset.side===side));
      video.setAttribute('aria-label',warm?name+' preview':'Original preview');
      status.textContent='Loading preview…';
      apply.disabled=opening.disabled=true;
      clearTimeout(timer);
      const unavailable=()=>{
        if(!video.isConnected)return;
        apply.disabled=opening.disabled=true;
        status.textContent='Preview unavailable. Keep the original and try again.';
      };
      timer=setTimeout(unavailable,15000);
      video.onerror=unavailable;
      video.oncanplay=()=>{
        if(!video.isConnected||!opening.disabled)return;
        clearTimeout(timer);
        opening.disabled=false;
        apply.disabled=!warm||!!p.applied;
        status.textContent=warm?name+' preview ready.':'Original ready. Select B to apply '+name+'.';
      };
      video.src=warm?'/api/reels/proposals/'+p.id+'/preview':'/api/reels/preview/'+p.base;
    }
    for(const b of pane.querySelectorAll('[data-side]'))b.onclick=event=>{event.stopPropagation();select(b.dataset.side);};
    select('warm');
  }
  async function propose(instruction,prior){
    const base=current.id,attempt=++generation;
    lastInstruction=instruction;
    if(prior){
      show();
      find('textarea').value=instruction;
    }
    find('video').pause();
    status.textContent='Checking your request and preparing the preview…';
    let p=await request('/proposals',{base,instruction,prior});
    while(p.state==='running'&&dialog.open){
      await new Promise(resolve=>setTimeout(resolve,500));
      p=await request('/proposals/'+p.id);
    }
    if(!dialog.open||attempt!==generation||current.id!==p.base)return;
    if(p.status!=='propose'){status.textContent=p.message;return;}
    if(p.state!=='ready')throw Error(p.error);
    compare(p);
  }
  async function directorAction(button){
    const data=button.dataset;
    if('keep' in data||'back' in data)return refresh(current.project);
    if(data.inspect)return inspect(data.inspect);
    try{
      if('latest' in data){
        await refresh(current.project);
        if(!find('[data-propose]')){status.textContent='Check the latest draft before proposing an edit.';return;}
        return await propose(lastInstruction);
      }
      if(data.refine)return await propose(find('textarea').value,data.refine);
      if('propose' in data)return await propose(find('textarea,[type=search]').value);
      if('undo' in data)await request('/undo',{revision:current.id});
      else await request('/apply',{proposal:data.apply});
      await refresh(current.project);
    }catch(error){
      status.textContent=error.message;
      if(error.status!==409)return;
      button.remove();
      const undo='undo' in data;
      pane.insertAdjacentHTML('beforeend',undo?
        `<button data-inspect="${current.parent}">Inspect original v${current.version-1}</button>`:
        (find('textarea')?'<button data-latest>Preview request on latest draft</button>':'<button data-latest>Generate Warm on latest draft</button>'));
    }
  }
  function show(){
    clearTimeout(timer);
    const reel=projects.find(p=>p.project===picker.value);
    const ready=reel?.jobs.filter(j=>j.state==='ready')||[];
    current=ready.find(j=>j.version===reel.selected);
    approved=ready.find(j=>j.version===reel.approved);
    playable=false;
    status.textContent='';
    if(reel?.jobs[0]?.state==='running'){
      pane.textContent='Rendering your preview…';
      timer=setTimeout(()=>run(()=>refresh(reel.project)),1500);
      return;
    }
    pane.innerHTML=(current?`<video controls playsinline preload="auto" aria-label="Preview v${current.version}"></video>`:
      `<button data-packing>Make packing demo</button><small>Three illustrated shots · synthetic voice · authored notes</small><p>Three Loopy test clips with tones are selected. Replace any clip below.</p>
       <small>MP4 · H.264 + AAC · 0.5–30 s · up to 1080p and 12 MiB each. Uses the first 3 seconds or less.</small>
       ${[1,2,3].map(n=>`<label>Test 0${n}<input type="file" accept="video/mp4"></label>`).join('')}`)+
      `<label>Caption${current?' · v'+current.version:''}<input type="text" maxlength="36" value="${escape(current?.caption||'Three moments in motion')}"></label>
       <button data-save ${current?'disabled':''}>${current?'Save caption':'Make first cut'}</button>
       ${directorTools(ready,reel)}
       ${current&&current.id!==approved?.id?`<button disabled data-approve>Approve v${current.version}</button>`:''}
       ${approved&&!approved.exported?`<button data-export>Export approved v${approved.version}</button>`:''}
       ${ready.filter(j=>j.exported).map(j=>`<div>Export v${j.version} · ${escape(j.caption)}<br>
       <a download href="/api/reels/mp4/${j.id}">Download MP4</a> · <a download href="/api/reels/srt/${j.id}">Download SRT</a></div>`).join('')}`;
    const input=find('[type=text]');
    function sync(){
      const changed=current&&input.value.trim()!==current.caption;
      find('[data-save]').disabled=!input.value.trim()||!!current&&!changed;
      if(find('[data-propose]'))find('[data-propose]').disabled=!playable||changed;
      if(find('[data-undo]'))find('[data-undo]').disabled=!!changed;
      if(find('[data-approve]'))find('[data-approve]').disabled=!playable||changed;
    }
    input.oninput=sync;
    const video=find('video');
    if(video){
      status.textContent='Loading preview…';
      const unavailable=()=>{if(!video.isConnected)return;playable=false;sync();status.textContent='Preview unavailable. Reopen the editor or choose new clips.';};
      timer=setTimeout(unavailable,15000);
      video.onerror=()=>{clearTimeout(timer);unavailable();};
      video.oncanplay=()=>{
        if(playable||!video.isConnected)return;
        clearTimeout(timer);
        playable=true;
        sync();
        if(status.textContent!=='Loading preview…')return;
        status.textContent=current.version===1?'Your first cut is ready. Preview it or change the caption.':
          'Preview v'+current.version+' is ready. '+current.grade+' · '+(approved===current?'Export your approved cut.':'Review the caption before approval.');
        if(reel.jobs[0].error)status.textContent+=' '+reel.jobs[0].error;
      };
      video.src='/api/reels/preview/'+current.id;
    }else status.textContent=reel?.jobs[0]?.error||'';
  }
  picker.onchange=show;
  pane.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    run(async()=>{
      const packing=button.hasAttribute('data-packing');
      if(!packing&&!button.matches('[data-save],[data-approve],[data-export]'))return directorAction(button);
      const caption=packing?'Look what fits.':find('[type=text]').value.trim();
      if(packing||button.hasAttribute('data-save')){
        if(!/^[ -~]{1,36}$/.test(caption)||/[<>]/.test(caption))throw Error('Use English text without angle brackets.');
        const data={caption};
        if(current)data.base=current.id;
        else{
          data.cuts=[];
          const files=packing?[null,null,null]:[...pane.querySelectorAll('[type=file]')].map(i=>i.files[0]);
          for(const [i,file] of files.entries()){
            status.textContent='Preparing clip '+(i+1)+' of 3…';
            if(file?.size>12*1024*1024)throw Error('Clip exceeds 12 MiB.');
            const {asset}=file?await request('/assets',file):await request(packing?'/packing':'/demo',{number:i+1});
            data.cuts.push({asset});
          }
        }
        status.textContent='Rendering your preview…';
        const payload=JSON.stringify(data);
        if(pending?.payload!==payload)pending={payload,key:crypto.randomUUID()};
        const result=await request('/cut',{...data,key:pending.key});
        pending=null;
        await refresh(result.project);
      }else{
        const approve=button.hasAttribute('data-approve');
        await request(approve?'/approve':'/export',{revision:approve?current.id:approved.id});
        await refresh(current.project);
      }
    });
  };
  run(()=>refresh());
}
