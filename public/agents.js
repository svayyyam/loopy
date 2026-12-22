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

function working(agent=activeAgent) { return timeline.some(run=>run.state==='running' && currentAgent(run.agent)===agent); }

function renderShell() {
  const agent = activeAgent || assignedAgent();
  for(const button of document.querySelectorAll('.specialists [data-agent]')){
    button.setAttribute('aria-pressed',String(open&&button.dataset.agent===activeAgent));
  }
  if(!open)document.querySelector('.agent-desk[open]')?.close();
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
  document.querySelector('#app').inert = open && (expanded || !!document.querySelector('.agent-desk[open]'));
}

function resizeChat(full) {
  const desk=document.querySelector('.agent-desk[open]');
  if(full)desk?.showChat();
  expanded = full;
  syncSize();
  root.querySelector('#agent-message').focus({preventScroll:true});
}

let styleCard={spark_style:'',edit_style:'clean'};
function toolShelf(agent){
  const creator=session.user.role==='creator';
  const tools=agent==='spark'?(creator?{voice:'Write like me',write:'Write a Reel',shoot:'Shot list',reel:'Inspect Reel',rewrite:'Hook duel'}:{kit:'Shoot guide'}):
    creator?{match:'Brand fit'}:{match:'Rank creators',plan:'Launch plan'};
  return `<details class="studio-shelf"><summary>Tools</summary><div>${Object.entries(tools).map(([tool,title])=>`<button type="button" data-command="${tool}">${title}</button>`).join('')}</div>
    <p>${agent==='spark'?(creator?'Use /voice to allow up to three relevant or highly rated past projects for this request. With analytics enabled Spark can suggest an observed metric to test. Add a new line starting with “Objection:” for an approved audience question. Write a Reel uses your profile and attachments. Attach a project for Shot list or Inspect Reel.':'Attach one campaign for a guide.'):
    creator?'Based on your profile and open public listings.':'Add niche, language or city after /match. Attach one campaign for a launch plan.'}</p></details>`;
}
function styleEditor(){
  if(activeAgent!=='spark'||session.user.role!=='creator')return '';
  return `<label>Private Spark voice<textarea id="spark-style" maxlength="800" placeholder="Dry Hinglish, quick visual jokes, no greetings">${escape(styleCard.spark_style)}</textarea></label>
    <label>Default Reel look<select id="spark-look">${['clean','editorial','punch'].map(s=>`<option ${styleCard.edit_style===s?'selected':''}>${s}</option>`).join('')}</select></label>
    <button type="button" data-style>Save my style</button><button type="button" data-forget>Forget style</button>`;
}
function studioCard(run){
 const card=run.tool_result;
 if(!card)return '';
 const actions=(card.matches||[]).map((p,i)=>`<li><strong>${escape(p.name)}</strong> · ${escape(p.reasons.join(' · '))}
   ${session.user.role==='creator'?'<br>'+escape(p.listing||'No open listing'):''}
   <button data-contact="${i}" data-run-id="${run.id}">Review ${session.user.role==='creator'?'pitch':'invitation'}</button></li>`).join('');
 return `<div class="studio-card"><small>${escape(card.tool)} · ${escape(card.mode)} ${escape(card.source)}</small>
   ${card.shots?.map(([time,shot,line])=>`<p><strong>${time} · ${escape(shot)}</strong><br>${escape(line)}</p>`).join('')||''}
   ${card.options?.map((line,i)=>`<p>${escape(line)} <button data-hook="${i}" data-run-id="${run.id}">Review hook ${i+1}</button></p>`).join('')||''}
   ${card.baseRevision?`<button data-inspect-reel data-run-id="${run.id}">Open edit studio · v${card.version}</button>`:''}
   ${actions?`<ol>${actions}</ol>`:''}
   ${card.plan?`<ol>${card.plan.map(s=>'<li>'+escape(s)+'</li>').join('')}</ol>
   ${card.tasks.map(j=>`<button data-job="${escape(j.id)}">${escape(j.name)} · ${escape(j.action)} · ${escape(j.deadline.slice(0,10))} · ${escape(j.terms)}</button>`).join('')||'<p>No agreements yet. Use Rank creators to start.</p>'}
   ${card.observations.map(m=>`<p>${escape(m.name)} · ${escape(m.value??'Missing')} ${escape(m.unit)} · ${escape(m.platform)} · ${escape(m.source)} · ${escape(m.evidence_state)} · ${escape(m.observed_at.slice(0,10))}</p>`).join('')||'<p>No shared observations. Add source and post age before comparing results.</p>'}`:''}
   ${card.mode==='blocked'?`<button data-retry="${run.id}">Choose context & retry</button>`:''}</div>`;
}

function contextPanel() {
  const available = new Set(records.map(refKey));
  const options = [...records.map(record=>({key:refKey(record),label:record.label,kind:record.kind})),
    ...[...selected].filter(key=>!available.has(key)).map(key=>({key,label:'Unavailable attachment',kind:key.split(':')[0]}))];
  return `<details><summary>Context & preferences <span>${selected.size||""}</span></summary>
      <p>Choose the saved records this reply can use.</p><div class="context-list">${options.map(option=>`<label><input type="checkbox" data-context="${escape(option.key)}" ${selected.has(option.key)?'checked':''}> <span>${escape(option.label)} <small>${escape(option.kind)}</small></span></label>`).join('')||'<p>Save a project, observation or campaign to attach it here.</p>'}</div>
      ${styleEditor()}<label>Preferences shared with both agents<textarea id="agent-preferences" maxlength="2000" placeholder="For example, short Hindi videos with a friendly tone">${escape(preferences)}</textarea></label><button type="button" data-save-preferences>Save preferences</button><p id="preference-status" role="status"></p></details>`;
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
    ${toolShelf(agent)}<button data-loops><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 11V9a5 5 0 0 1 5-5h10l-3-3m3 3-3 3m4 6v2a5 5 0 0 1-5 5H5l3 3m-3-3 3-3"/></svg>Loops</button>
    ${agent==='spark'&&session.user.role==='creator'?'<button data-reel>Make a Reel</button>':agent==='kin'&&session.user.role==='brand'?'<button data-board>Campaign desk</button>':''}</div>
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

function syncWorking() {
  const owner = sending || (working() && activeAgent);
  for (const button of document.querySelectorAll('.specialists [data-agent], .agent-header [data-switch]')) {
    const agent=button.dataset.agent||button.dataset.switch;
    button.classList.toggle('is-working',sending===agent||working(agent));
  }
  const status=root.querySelector('#agent-state');
  if(status)status.textContent=owner ? names[owner]+' is working…' :
    !available?'AI offline · Local tools available':'Shift + Enter for a new line';
}

function updateHistory() {
  syncWorking();
  const busy = working();
  const list = root.querySelector('#agent-history');
  if (!list) return;
  const openNotes = new Set([...list.querySelectorAll('details[open]')].map(note=>note.closest('[data-run]').dataset.run));
  const atBottom = list.scrollHeight-list.scrollTop-list.clientHeight<80;
  const scrollTop = list.scrollTop;
  list.innerHTML = timeline.filter(r=>currentAgent(r.agent)===activeAgent).map(run=>`<article class="agent-turn" data-run="${escape(run.id)}">
    ${run.loop_name?`<div class="loop-origin"><strong>${escape(run.loop_name)}</strong> ${escape(new Date(run.created_at).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))}</div>`:''}<p class="user-message">${escape(run.prompt)}</p>
    ${run.context_refs.length?`<p class="context-note">${run.context_refs.length} attached record${run.context_refs.length===1?'':'s'}</p>`:''}
    <strong class="reply-name ${escape(run.agent)}">${names[run.agent]}</strong>
    ${run.state==='completed'?`<p class="agent-answer">${formatReply(run.response)}</p>${studioCard(run)}${draftContent(run)}${run.review?`<aside class="loop-review"><strong>Second look</strong> ${escape(run.review)}</aside>`:''}<div class="agent-result-actions"><button type="button" data-repeat="${escape(run.id)}">Save as loop</button><button type="button" data-copy="${escape(run.id)}">Copy reply</button>${canContinue(run)?`<button type="button" data-continue="${escape(run.id)}">${run.agent==='cue'?'Continue in Spark':'Follow up'}</button>`:''}</div>`:run.state==='failed'?`<p class="agent-error">${escape(run.error)}</p>${canContinue(run)?`<button type="button" data-retry="${escape(run.id)}">Edit and retry</button>`:''}`:`<p class="agent-pending" role="status">${run.loop_name?(run.response||Object.keys(run.draft).length?'Checking the draft…':'Working on your loop…'):'Request received · Waiting for a reply…'}</p>${run.loop_name?'':'<button data-cancel="'+escape(run.id)+'">Cancel reply</button>'}`}
    ${run.consultations.length?`<details class="consultation"><summary>Consulted ${run.consultations.map(c=>escape(names[c.agent]||c.agent)).join(', ')}</summary>${run.consultations.map(c=>`<p>${formatReply(c.response)}</p>`).join('')}</details>`:''}</article>`).join('')||`<div class="agent-welcome">${character(activeAgent)}<h3>${profile(activeAgent).greeting}</h3><p>${profile(activeAgent).role}</p></div>`;
  for (const note of list.querySelectorAll('details')) note.open = openNotes.has(note.closest('[data-run]').dataset.run);
  if (hasOlder) list.insertAdjacentHTML('afterbegin','<div class="agent-result-actions"><button type="button" data-load-older>Load earlier messages</button></div>');
  list.scrollTop = atBottom ? list.scrollHeight : scrollTop;
  root.querySelector('#agent-compose [type="submit"]').disabled = sending || busy;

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
  if (timeline.some(r=>r.state==='running')) pollTimer = setTimeout(()=>poll().catch(showError),1600);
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
  styleCard=data.preferences;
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

async function send(prompt, refs, desk=false) {
  const epoch = generation;
  const body = {prompt,agent:desk?'kin':activeAgent||assignedAgent(),context_refs:refs,reply_to:desk?null:replyTo};
  const signature = JSON.stringify(body);
  if (pendingRequest?.signature!==signature) pendingRequest = {signature,key:crypto.randomUUID()};
  const run = await api('/agents/runs','POST',{...body,request_key:pendingRequest.key});
  if (epoch!==generation) return;
  pendingRequest = null;
  if (!desk && replyTo && replyTo===body.reply_to && selected.size===refs.length && refs.every(ref=>selected.has(refKey(ref)))) replyTo = run.id;
  historyRevision++;
  if (!timeline.some(item=>item.id===run.id)) timeline.push(run);
  if(!desk && activeAgent!==body.agent && drafts.get(body.agent)===prompt) drafts.delete(body.agent);
  if (!desk && activeAgent===body.agent && draft===prompt) {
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
    if(button.dataset.cancel){const epoch=generation;await api('/agents/runs/'+button.dataset.cancel+'/cancel','POST',{});if(epoch===generation)await poll();return;}
    if(button.hasAttribute('data-board'))return openBoard();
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
    if(button.dataset.command){
      const composer=root.querySelector('#agent-message');
      composer.value=draft='/'+button.dataset.command+' '+draft.replace(/^\/\w+\s*/,'');
      button.closest('details').open=false;
      composer.focus();return;
    }
    if(button.hasAttribute('data-style')||button.hasAttribute('data-forget')){
      const epoch=generation,forget=button.hasAttribute('data-forget');
      const result=await api('/agents/style','PUT',{spark_style:forget?'':root.querySelector('#spark-style').value,edit_style:forget?'clean':root.querySelector('#spark-look').value});
      if(epoch!==generation)return;
      styleCard=result;
      if(button.isConnected){
        root.querySelector('#spark-style').value=result.spark_style;
        root.querySelector('#spark-look').value=result.edit_style;
        root.querySelector('#preference-status').textContent=forget?'Voice and look cleared. Saved chats and projects remain. Use /write to skip past examples.':'Style saved for Spark.';
      }
      return;
    }
    if(button.dataset.job){closeAgent();window.dispatchEvent(new CustomEvent('loopy-agreement',{detail:button.dataset.job}));return;}
    if(button.hasAttribute('data-reel'))return openReel();
    if(button.dataset.tool){
      closeAgent();
      window.dispatchEvent(new CustomEvent('loopy-tool',{detail:button.dataset.tool}));
      return;
    }
    if (button.hasAttribute('data-load-older')) { await loadOlder(); return; }
    if (button.hasAttribute('data-expand')) {
      const desk=document.querySelector('.agent-desk[open]');
      if(expanded&&desk)desk.reveal();else resizeChat(!expanded);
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
    if(button.hasAttribute('data-inspect-reel'))return openReel(run.tool_result);
    if('hook' in button.dataset||'contact' in button.dataset){
      const draft={...run.draft};
      const contact='contact' in button.dataset;
      if(contact){
        const match=run.tool_result.matches[button.dataset.contact];
        draft.recipient=match.id;
        draft.invitation=session.user.role==='creator'?'Hi '+match.name+', I’d love to pitch a short demo for '+(match.listing||'your brand')+'. Can we discuss the brief, timing and fee?':
          'Hi '+match.name+', would you be open to a paid Reel collaboration? I’d love to hear about your availability and rates.';
      }else draft.hook=run.tool_result.options[button.dataset.hook];
      closeAgent();
      window.dispatchEvent(new CustomEvent('loopy-use',{detail:{kind:contact?'invitation':'project',run:{...run,draft}}}));return;
    }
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
  if (sending || working()) return;
  const epoch = generation;
  const refs = [...selected].map(value=>{const [kind,id]=value.split(':');return {kind,id};});
  sending = activeAgent;
  syncWorking();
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
    document.querySelectorAll('.spark-reel[open]').forEach(d=>d.close());
    generation++;
    opening++;
    clearTimeout(pollTimer);
    records = [];
    preferences = '';
    styleCard={spark_style:'',edit_style:'clean'};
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

function showDesk(dialog){
  document.querySelector('.agent-desk[open]')?.close();
  dialog.classList.add('agent-desk');
  const header=dialog.querySelector('header');
  header.insertAdjacentHTML('afterbegin','<button data-chat>Chat</button>');
  dialog.setAttribute('aria-label',header.querySelector('strong').textContent);
  const chat=root.querySelector('.agent-panel');
  const mobile=matchMedia('(max-width: 859px)');
  function sync(){
    if(!dialog.open)return;
    chat.inert=mobile.matches&&!dialog.classList.contains('behind');
    dialog.inert=dialog.classList.contains('behind');
    syncSize();
  }
  dialog.showChat=()=>{
    dialog.classList.add('behind');
    dialog.querySelectorAll('video').forEach(v=>v.pause());
    sync();
    chat.querySelector('textarea#agent-message').focus();
  };
  header.querySelector('[data-chat]').onclick=dialog.showChat;
  dialog.reveal=()=>{
    if(expanded)resizeChat(false);
    dialog.classList.remove('behind');
    sync();
    header.querySelector('[data-close]').focus();
  };
  header.querySelector('[data-close]').onclick=()=>dialog.close();
  mobile.addEventListener('change',sync);
  dialog.addEventListener('close',()=>{
    mobile.removeEventListener('change',sync);
    dialog.remove();
    if(!document.querySelector('.agent-desk[open]')){
      chat.inert=false;
      syncSize();
      chat.querySelector('[data-board],[data-reel]')?.focus();
    }
  });
  dialog.addEventListener('keydown',e=>{if(e.key==='Escape')dialog.close();});
  document.body.append(dialog);
  dialog.show();
  dialog.reveal();
}

async function openBoard(){
  const existing=document.querySelector('.kin-board[open]');
  if(existing)return existing.reveal();
  const board=document.createElement('dialog');
  board.className='spark-reel kin-board';
  board.innerHTML='<header><strong>Kin · Campaign desk</strong><button data-close>Close</button></header><fieldset><select aria-label="Campaign"></select><section></section></fieldset><p role="status">Opening campaigns…</p>';
  showDesk(board);
  const field=board.querySelector('fieldset'),picker=board.querySelector('select'),pane=board.querySelector('section'),status=board.querySelector('p');
  async function work(fn){
    field.disabled=true;
    try{await fn();}catch(e){status.textContent=e.message;}
    finally{field.disabled=false;}
  }
  async function load(){
    if(!board.open)return;
    const path='/campaigns/'+picker.value+'/plan';
    status.textContent='Checking the saved brief and shared evidence…';
    const data=await api(path);
    if(!board.open)return;
    const list=(rows,empty)=>rows.length?rows.map(row=>'<p>'+escape(row)+'</p>').join(''):'<p>'+empty+'</p>';
    const fields={product:'Product',price:'Unit price · INR',audience:'Audience',claim:'Only approved claim',evidence:'Shareable evidence reference',assets:'Cleared asset references',research:'Private buyer note + source',competitor:'Private alternative + source',category:'Creator category',city:'Creator city',language:'Language'};
    const inputs=keys=>keys.map(k=>`<label>${fields[k]}<input data-intake="${k}" maxlength="400" value="${escape(String(data.input[k]??''))}" ${k==='price'?'type="number" step=".01" min=".01"':''}></label>`).join('');
    const cards=tools=>tools.slice(0,6).map(t=>`<article><small>${escape(t.title)} · v${t.version}</small><p>${escape(t.text)}</p></article>`).join('');
    const saved=!!data.input.product;
    pane.innerHTML=`<div class="desk-intro"><small>PRIVATE / ${data.version?'V'+data.version:'NEW'} · LOCAL TOOLS</small>
      <h2>${escape(data.goal)}</h2>₹${data.budget} budget · Due ${data.deadline.slice(0,10)}
      <p>${saved?'Review the saved scope, then choose a creator below.':'Add product, price and audience to draft a 30-day launch.'}</p>${saved?'<button data-check-plan>Check saved plan in Kin chat</button>':''}</div>
      <details ${saved?'':'open'}><summary>01 &nbsp; Product & evidence</summary>
      <div class="kin-grid">${inputs(['product','price','audience','claim','evidence','assets'])}</div>
      <details><summary>Research & exact creator filters</summary><div class="kin-grid">${inputs(['research','competitor','category','city','language'])}</div></details>
      <p>Brand inputs only. Check claims and rights. Drafting replaces both unsaved text fields below.</p>
      <button data-build>Draft strategy, brief & calendar</button></details>
      <div data-strategy class="kin-grid">${cards(data.tools)}</div>
      <label>02 &nbsp; Creator brief · shared on invitation<textarea required maxlength="10000" rows="6" data-plan-brief>${escape(data.brief)}</textarea></label>
      <label>Calendar · private<textarea required maxlength="10000" rows="5" data-calendar>${escape(data.calendar)}</textarea></label>
      <button data-plan-save>Save new version</button>
      <details data-list ${saved?'open':''}><summary>03 &nbsp; Creator shortlist · ${data.matches.length}</summary>
      Opted-in Loopy profiles · checked ${escape(data.asOf.slice(0,10))}. One point per matching category, city or language in saved scope, filters, title or goal. Ties by name then ID. Rate, availability, format, reach and audience location unknown.
      ${data.matches.map((m,n)=>`<article><strong>${escape(m.name)} · ${m.matches.length}/3</strong><p>${escape([m.category||'Category unknown',m.city||'City unknown',m.language||'Language unknown'].join(' / '))}</p><p>Matched ${escape(m.reasons.join(', '))}</p>${saved?`<button data-pick="${n}">Review invitation</button>`:'Save product details to invite.'}</article>`).join('')||'<p>No matches. Check filters and include a category, language or city in your brief.</p>'}
      <div data-offer></div></details>
      <details><summary>Evidence · ${data.observations.length}</summary>
      ${list(data.observations.map(m=>[m.name,m.value??'Unknown',m.unit,m.platform,m.observed_at,m.source,m.evidence_state].join(' · ')),'No shared measurements. Record tagged orders with source and window in the agreement.')}</details>
      <details><summary>Approval queue · ${data.tasks.length}</summary>${escape(data.summary)}
      ${list(data.tasks.map(t=>[t.name,t.action,t.deadline].join(' · ')),'No agreements yet.')}</details>`;
    const get=s=>pane.querySelector(s);
    const brief=get('[data-plan-brief]'),calendar=get('[data-calendar]'),offer=get('[data-offer]');
    const read=()=>Object.fromEntries([...pane.querySelectorAll('[data-intake]')].map(e=>[e.dataset.intake,e.type==='number'?Number(e.value):e.value]));
    const version=data.version,base=path.slice(0,-4);
    let generated=saved?JSON.stringify(read()):null;
    status.textContent=data.saved?'Saved '+data.saved.slice(0,10)+' · Brand inputs, unverified':'';
    if(saved)get('[data-check-plan]').onclick=()=>work(async()=>{
      if(activeAgent!=='kin')switchTo('kin');
      await send('/plan',[{kind:'campaign',id:picker.value}],true);
      if(board.open&&matchMedia('(max-width: 859px)').matches)board.showChat();
    });
    function dirty(){
      get('[data-list]').hidden=true;
      offer.replaceChildren();
      status.textContent='Unsaved edits · Save to refresh matches.';
    }
    pane.oninput=e=>{if(!offer.contains(e.target))dirty();};
    get('[data-build]').onclick=()=>work(async()=>{
      const input=read();
      const tools=await api(base+'preview','POST',{version,input});
      generated=JSON.stringify(input);
      get('[data-strategy]').innerHTML=cards(tools);
      brief.value=tools.at(-2).text;
      calendar.value=tools.at(-1).text;
      dirty();
      brief.focus();
    });
    get('[data-plan-save]').onclick=()=>work(async()=>{
      const input=read();
      if((generated||Object.values(input).some(Boolean))&&generated!==JSON.stringify(input))throw Error('Draft the strategy after changing product details or filters.');
      await api(path,'POST',{brief:brief.value,calendar:calendar.value,version,input:generated?input:undefined});
      await load();
      status.textContent='Saved version '+(version+1)+'. Shortlist refreshed.';
    });
    for(const btn of pane.querySelectorAll('[data-pick]'))btn.onclick=()=>{
      const m=data.matches[btn.dataset.pick];
      offer.innerHTML=`<h3>Offer to ${escape(m.name)} · v${version}</h3><p class="kin-scope">${escape(data.brief)}</p>
      <p>One revision · Due ${data.deadline.slice(0,10)} · New scope requires a new campaign.</p>
      <label>Message<textarea rows="4" maxlength="2000">${escape(m.message)}</textarea></label>
      <label>Fee · INR<input type="number" min="0" step=".01"></label>
      <label>Usage rights, duration & disclosure<textarea maxlength="4000"></textarea></label>
      <label><input type="checkbox">I approve the wording, evidence, fee and fixed terms for this creator.</label>
      <button data-send>Accept terms & send in Loopy</button> <button data-dismiss>Cancel</button>`;
      const [message,rights]=offer.querySelectorAll('textarea'),[fee,confirm]=offer.querySelectorAll('input');
      message.focus();
      get('[data-dismiss]').onclick=()=>{offer.replaceChildren();btn.focus();};
      get('[data-send]').onclick=()=>work(async()=>{
        if(!confirm.checked||!fee.value||!fee.validity.valid)throw Error('Review terms and enter the fee.');
        await api(base+'offer','POST',{creator:m.id,version,brief:data.brief,fee:Number(fee.value),rights:rights.value,message:message.value,confirm:true});
        await load();
        status.textContent='Sent in Loopy. Follow the agreement in Campaigns.';
      });
    };

  }
  await work(async()=>{
    const campaigns=await api('/campaigns');
    picker.innerHTML=campaigns.map(c=>`<option value="${escape(c.id)}">${escape(c.title)}</option>`).join('');
    picker.onchange=()=>{pane.replaceChildren();return work(load);};
    if(campaigns.length)await load();
    else{picker.hidden=true;status.textContent='Create a campaign in Campaigns to start a private plan.';}
  });
}

const looks=[
  ['clean','Clean','9:16 · Still','reel'],
  ['editorial','Editorial','4:5 · Drift','feed'],
  ['punch','Punch','1:1 · Snap','square']
];
function lookPicker(){
  return `<details class="look-book"><summary>Templates & styles</summary>
    <div class="desk-intro"><small>03 SHOTS · 06 SEC SAMPLES</small><h2>Pick your cut</h2>
    Start with an opener, a detail and a payoff. Remix sets the look and format. Your audio stays locked.</div>
    <button data-proof-pack>Remix Proof-first product Reel</button>
    <div class="look-grid">${looks.map(([id,name,note])=>`<div>
    <button type="button" class="play-look" aria-label="Play ${name} sample" data-sample="${name}">
      <video muted playsinline preload="none" aria-hidden="true" poster="/assets/look-${id}.jpg" src="/assets/look-${id}.mp4"></video>
      <span aria-hidden="true">▶</span></button>
    <strong>${name}</strong><small>${note}</small>
    <button data-remix="${id}">Remix${styleCard.edit_style===id?' ★':''}</button></div>`).join('')}</div>
    <small>★ Default look · Change or forget it in Spark’s context settings.</small></details>`;
}

function openReel(target,scope,preset){
  const existing=document.querySelector('.agent-desk:not(.kin-board)[open]');
  if(existing){existing.reveal();if(target)existing.querySelector('[role=status]').textContent='An editor is already open. Close it before inspecting another draft.';return;}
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
  if(open)showDesk(dialog);
  else dialog.showModal();
  let remix;
  const gallery=document.createElement('div');
  picker.after(gallery);
  const upload=document.createElement('details');
  upload.className='take-upload'+(preset?' from-discover':'');
  upload.innerHTML=`<summary>＋ Edit my video with Spark</summary><p>Upload a single take. Add titles, animation and speech captions without cutting your video.</p>
    <label>Choose your footage<input data-camera type="file" accept="video/mp4,video/quicktime,.mov"></label>
    <small>Local · MP4 or MOV · SDR · H.264 or HEVC · ≤60s · 1080p · 96 MiB</small>`;
  picker.before(upload);
  if(preset)upload.querySelector('summary').textContent=({story:'Field notes',studio:'On record',kinetic:'Beat type'})[preset]+' · Choose footage';
  upload.open=!!preset;
  const camera=upload.querySelector('[data-camera]');
  camera.onchange=()=>{
    const file=camera.files[0];
    if(!file)return;
    run(async()=>{
      camera.value='';
      if(file.size>96*1024*1024)throw Error('Choose a take under 96 MiB.');
      status.textContent='Checking your footage locally…';
      const created=await request('/take',file);
      upload.open=false;
      await refresh(created.project);
    });
  };
  if(scope){
    picker.insertAdjacentHTML('beforebegin',`<details open class="desk-intro"><summary>Fixed brief v${scope.plan_version} · ${escape(scope.campaign_title)}</summary><p class="kin-scope">${escape(scope.deliverables)}
${escape(scope.rights)}</p></details>
    <button data-agreed>Use Proof-first v1 after first cut</button>`);
    find('[data-agreed]').onclick=()=>find('[data-proof-pack]')?.click();
  }
  function applyLook(){
    if(!remix||!current)return;
    status.textContent=remix[1]+' selected. Check the format and titles, then preview.';
    find('.edit-studio').open=true;
    find('[data-look]').value=remix[0];
    find('[data-format]').value=remix[3];
    find('[data-look]').focus();
    remix=null;
  }
  function resetGallery(){
    gallery.innerHTML=lookPicker();
    const book=gallery.querySelector('details');
    const grid=book.querySelector('.look-grid');
    const samples=grid.innerHTML;
    grid.replaceChildren();
    book.ontoggle=()=>{
      grid.innerHTML=book.open?samples:'';
      if(book.open)for(const button of grid.querySelectorAll('[data-remix]')){
        button.textContent=button.dataset.remix===styleCard.edit_style?'Remix ★':'Remix';
        button.setAttribute('aria-label','Remix '+button.dataset.remix);
      }
    };
    book.onclick=async e=>{
      const play=e.target.closest('[data-sample]');
      if(play){
        const video=play.querySelector('video');
        if(!video.paused){video.pause();return;}
        dialog.querySelectorAll('video').forEach(v=>v.pause());
        const state=playing=>{
          play.setAttribute('aria-label',(playing?'Pause ':'Play ')+play.dataset.sample+' sample');
          play.querySelector('span').textContent=playing?'Ⅱ':'▶';
        };
        video.onplaying=()=>state(true);
        video.onpause=()=>state(false);
        try{await video.play();}catch{if(play.isConnected)status.textContent='Sample unavailable. You can still remix this look.';}
        return;
      }
      if(e.target.closest('[data-proof-pack]')){
        if(!current||!find('[data-time]')||find('[data-time]').disabled){
          status.textContent='No proof preview. Make a playable first cut with a visible result, product in use and a product close-up.';
          return;
        }
        await run(async()=>{
          edit=await request('/timeline',{base:current.id,template:{id:'proof-first-product',version:1}});
          timelineForm();
        });
        return;
      }
      const id=e.target.dataset.remix;
      if(!id)return;
      remix=looks.find(row=>row[0]===id);
      book.open=false;
      grid.replaceChildren();
      if(current)applyLook();
      else{
        status.textContent=remix[1]+' selected. Make a first cut or try the packing demo.';
        find('[data-packing]').focus();
      }
    };
  }

  async function request(action='',data){
    if(!dialog.open)throw Error('Editor closed.');
    const response=await fetch('/api/reels'+action,{
      method:data?'POST':'GET',signal:AbortSignal.timeout(['/proposals','/graphics','/take'].includes(action)?180000:65000),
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
    if(!dialog.open)return;
    picker.innerHTML=projects.map(p=>`<option value="${p.project}">${escape(p.title)} · ${p.project.slice(0,5)}</option>`).join('')+'<option value="">New Reel</option>';
    if(project)picker.value=project;
    else if(scope||preset)picker.value='';
    if(!projects.length&&!scope)upload.open=true;
    await show();
  }
  let lastInstruction='',generation=0;
  const packingRequest='Show what fits in the first second, keep my opening line, and make the captions easier to read.';
  let edit;
  function timelineForm(){
    gallery.replaceChildren();
    const field=(key,value)=>`<label>${key}<input type="number" inputmode="numeric" min="0" step="1" required data-ms="${key}" value="${value??0}"></label>`;
    pane.innerHTML=`<strong>Timeline · v${current.version}</strong>
      <small>${escape(edit.provider)}. All times in ms. Source start/end are absolute. Title from/to are relative to each shot.</small>
      ${edit.transcript.map(t=>`<small>Original audio · ${t.start}–${t.end} · ${escape(t.text)}</small>`).join('')}
      ${edit.slots.map((r,i)=>`<div class="time-slot">
        <strong>${edit.template?escape(r.note):i+1+' · Source '+(r.source+1)+' / '+r.limit+' ms'}</strong>
        ${edit.template?`<label>Owned clip<select data-slot-source="${i}"><option value="-1">Choose footage</option>
          ${edit.sources.map((source,index)=>`<option value="${index}" ${r.source===index?'selected':''}>Source ${index+1} / ${source.limit} ms</option>`).join('')}
        </select></label>`:''}
        <small>${edit.template?'':escape(r.note)}</small>
        <div>${field('start',r.start)}${field('end',r.end)}</div>
        <label>Title<input data-title maxlength="42" required value="${escape(r.text)}"></label>
        <div>${field('from',r.from)}${field('to',r.to)}</div>
        ${!edit.template&&i?`<button data-up="${i}">Move earlier ↑</button>`:''}
        ${!edit.template&&i<2?`<button data-down="${i}">Move later ↓</button>`:''}
      </div>`).join('')}
      <label>Lock original audio and total length<input type="checkbox" data-lock ${edit.template?'disabled':''} ${edit.locked?'checked':''}></label>
      <small>${edit.template?'Assign a distinct clip to each required shot.':'Unlock to cut the audio with the picture.'} Keep each shot between 400 and 3000 ms.</small>
      <button data-preview-time>Preview timeline</button><button data-back>Cancel changes</button>`;
    const missing=edit.template&&(edit.slots.some(slot=>slot.source<0)||new Set(edit.slots.map(slot=>slot.source)).size!==3);
    find('[data-preview-time]').disabled=!!missing;
    status.textContent=missing?'No proof preview. Complete the required shot checklist.':'Check the shots, words and timing before previewing.';
    pane.onchange=event=>{
      const select=event.target.closest('[data-slot-source]');
      if(!select||!edit?.template)return;
      readTimeline();
      const index=Number(select.dataset.slotSource);
      const row=edit.slots[index],source=Number(select.value);
      const previous=edit.slots.find((slot,i)=>i!==index&&slot.source===source&&source>=0);
      const assign=(slot,next)=>{
        const clip=edit.sources[next];
        Object.assign(slot,{source:next,start:clip?.start??0,end:clip?.end??0,from:0,to:clip?clip.end-clip.start:0});
      };
      if(previous)assign(previous,row.source);
      assign(row,source);
      timelineForm();
      find('[data-slot-source="'+index+'"]').focus();
    };
    dialog.scrollTop=0;
  }
  function readTimeline(){
    edit.locked=find('[data-lock]').checked;
    pane.querySelectorAll('.time-slot').forEach((row,i)=>{
      for(const n of row.querySelectorAll('[data-ms]'))edit.slots[i][n.dataset.ms]=n.valueAsNumber;
      edit.slots[i].text=row.querySelector('[data-title]').value;
    });
  }
  async function timelineAction(data){
    if('time' in data){
      edit=await request('/timeline',{base:current.id,brief:find('[data-brief]').value});
      edit.correction=false;
      return timelineForm();
    }
    if('adjust' in data){edit.correction=true;return timelineForm();}
    readTimeline();
    if('previewTime' in data){
      if(!edit.locked&&!confirm('Trim or reorder the sound with these shots? Review dialogue before applying.'))return;
      const result=await request('/proposals',{base:edit.base,timeline:{locked:edit.locked,slots:edit.slots,template:edit.template}});
      if(result.state!=='ready')throw Error('This revision is still rendering.');
      compare(result);dialog.scrollTop=0;return;
    }
    const i=Number(data.up??data.down),j=i+(data.up? -1:1);
    [edit.slots[i],edit.slots[j]]=[edit.slots[j],edit.slots[i]];
    timelineForm();
    pane.querySelectorAll('[data-title]')[j].focus();
  }
  function studioTools(){
    if(!current)return '';
    const look=JSON.parse(current.picture).social||{};
    const picker=(key,label,options,selected)=>`<label>${label}<select data-${key}>${Object.entries(options).map(([value,title])=>`<option value="${value}" ${value===selected?'selected':''}>${title}</option>`).join('')}</select></label>`;
    return `<details class="edit-studio"><summary>Studio edit · motion, crop & titles</summary>
      ${picker('format','Output',{reel:'Reels / Shorts · 9:16',feed:'Feed · 4:5',square:'Square · 1:1'},look.format)}
      ${picker('look','Look',{clean:'Clean · still',editorial:'Editorial · slow drift',punch:'Punch · snap zoom'},look.style||styleCard.edit_style)}
      ${picker('focus','Subject',{left:'Left',center:'Center',right:'Right'},look.focus||'center')}
      <small>One title per shot. Blank uses the main caption. Original voice and cut timing stay locked.</small>
      ${[0,1,2].map(i=>`<label>Shot ${i+1}<input data-line maxlength="42" placeholder="${escape(current.caption)}" value="${escape(look.lines?.[i])}"></label>`).join('')}
      <button data-studio disabled>Preview studio edit</button></details>`;
  }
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
  function compare(p,adjust){
    gallery.replaceChildren();
    clearTimeout(timer);
    const name=p.simple?'Warm':'Proposed';
    pane.innerHTML=`<strong>Director Diff · based on v${current.version}</strong>
      <div class="reel-compare"><button data-side="base">A · Original</button><button data-side="warm">B · ${name}</button></div>
      <video controls playsinline preload="auto"></video>
      <small>${escape(p.planner)} · ${escape(p.receipt)}</small>
      ${p.planner==='Timeline'&&!edit?.correction?'<button data-adjust>Adjust once</button>':''}
      ${adjust?'<button data-readjust>Adjust timeline</button>':''}
      ${!adjust&&p.planner!=='Timeline'&&p.planner!=='Warm only · no AI'&&p.planner!=='Studio'?`<label>Refine<textarea maxlength="200" rows="2" placeholder="Keep my original first shot, just make the captions bigger."></textarea></label>
        <button data-refine="${p.id}">Revise preview</button>`:''}
      <button data-opening disabled>Play first 3 seconds</button>
      <div class="reel-compare"><button data-apply="${p.id}" disabled>Apply</button><button data-keep>Keep original</button></div>`;
    const video=pane.querySelector('video'),apply=find('[data-apply]'),opening=find('[data-opening]');
    if(adjust){
      dialog.scrollTop=0;
      find('[data-readjust]').onclick=e=>{e.stopPropagation();clearTimeout(timer);status.textContent='';adjust();};
      const op=p.operations[0];
      if(op.type==='studio2')video.insertAdjacentHTML('afterend',`<details class="s2-report"><summary>Verified · ${op.duration/40} frames & AAC audio</summary>
        <p>Check wording and sync before applying. Times are in milliseconds.</p>
        ${op.studio.cues.map(c=>`<p>${c.start}–${c.end} · ${escape(c.text)}</p>`).join('')||'No caption cues'}</details>`);
    }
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
  async function propose(instruction,prior,social){
    const base=current.id,attempt=++generation;
    lastInstruction=instruction;
    if(prior){
      show();
      find('textarea').value=instruction;
    }
    pane.querySelector('video').pause();
    status.textContent='Checking your request and preparing the preview…';
    let p=await request('/proposals',{base,instruction,prior,social});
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
      if('studio' in data){
        const value=k=>find('[data-'+k+']').value;
        return await propose(undefined,undefined,{style:value('look'),format:value('format'),focus:value('focus'),lines:[...pane.querySelectorAll('[data-line]')].map(n=>n.value)});
      }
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
  async function show(){
    dialog.classList.remove('studio-open');
    clearTimeout(timer);
    resetGallery();
    const reel=projects.find(p=>p.project===picker.value);
    const ready=reel?.jobs.filter(j=>j.state==='ready')||[];
    current=ready.find(j=>j.version===reel.selected);
    approved=ready.find(j=>j.version===reel.approved);
    const extended=current&&JSON.parse(current.picture).studio;
    if(current&&JSON.parse(current.picture).take){
      gallery.replaceChildren();
      pane.replaceChildren();
      if(find('[data-agreed]'))find('[data-agreed]').hidden=true;
      const id=current.id;
      const {editTake}=await import('/footage.js');
      if(dialog.open&&current?.id===id)editTake({dialog,pane,current,approved,ready,request,run,compare,status,escape,preset});
      return;
    }
    if(extended)gallery.replaceChildren();
    if(find('[data-agreed]'))find('[data-agreed]').hidden=!!extended;
    playable=false;
    status.textContent='';
    if(reel?.jobs[0]?.state==='running'){
      gallery.replaceChildren();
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
       ${current?`<label>Editing brief<select data-brief><option value="">Keep cuts · manual</option><option value="tight">Tight demo · trim shots 2 & 3</option><option value="proof">Payoff first · packing fixture</option></select></label>
       <button data-time disabled>Edit timeline</button>`:''}
       ${extended?(current.action==='apply'?'<button data-undo>Undo Studio edit</button>':''):studioTools()+directorTools(ready,reel)}
       ${current&&current.id!==approved?.id?`<button disabled data-approve>Approve v${current.version}</button>`:''}
       ${approved&&!approved.exported?`<button data-export>Export approved v${approved.version}</button>`:''}
       ${ready.filter(j=>j.exported).map(j=>`<div>Export v${j.version} · ${escape(JSON.parse(j.picture).studio?.cues[0]?.text??j.caption)}<br>
       <a download href="/api/reels/mp4/${j.id}">Download MP4</a> · <a download href="/api/reels/srt/${j.id}">Download SRT</a></div>`).join('')}`;
    if(current){
      const video=pane.querySelector('video');
      video.insertAdjacentHTML('afterend','<button data-studio2 disabled>Studio 2.0 · Shots, captions & motion</button>');
      if(extended){
        find('[data-brief]').closest('label').remove();
        for(const node of pane.querySelectorAll('[data-time],.edit-studio,[data-propose]'))node.remove();
        find('[data-save]').hidden=true;
        find('[type=text]').closest('label').hidden=true;
        const desc=JSON.parse(current.cuts).length+' shots · '+extended.cues.length+' captions · '+extended.settings.pack;
        video.insertAdjacentHTML('beforebegin','<strong>'+escape(desc)+'</strong>');
      }
    }
    if(!extended)applyLook();

    const input=find('[type=text]');
    function sync(){
      const changed=current&&input.value.trim()!==current.caption;
      find('[data-save]').disabled=!input.value.trim()||!!current&&!changed;
      if(find('[data-time]'))find('[data-time]').disabled=!playable||changed;
      if(find('[data-studio2]'))find('[data-studio2]').disabled=!playable||changed;
      if(find('[data-studio]'))find('[data-studio]').disabled=!playable||changed;
      if(find('[data-propose]'))find('[data-propose]').disabled=!playable||changed;
      if(find('[data-undo]'))find('[data-undo]').disabled=!!changed;
      if(find('[data-approve]'))find('[data-approve]').disabled=!playable||changed;
    }
    if(scope&&current&&JSON.parse(current.picture).windows){
      input.disabled=true;
      find('[data-save]').hidden=true;
      input.closest('label').hidden=true;
      input.closest('label').insertAdjacentHTML('afterend','<small>For visible revisions, use Proof-first again and edit a shot title.</small>');
    }
    input.oninput=sync;
    const video=pane.querySelector('video');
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
        status.textContent=extended?'Studio 2.0 · v'+current.version+' ready. Check playback and captions.':current.version===1?'Your first cut is ready. Preview it or change the caption.':
          'Preview v'+current.version+' is ready. '+current.grade+' · '+(approved===current?'Export your approved cut.':'Review the caption before approval.');
        if(reel.jobs[0].error)status.textContent+=' '+reel.jobs[0].error;
      };
      video.src='/api/reels/preview/'+current.id;
    }else status.textContent=reel?.jobs[0]?.error||'';
  }
  picker.onchange=()=>{remix=null;show();};
  pane.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    run(async()=>{
      if(button.hasAttribute('data-studio2')){
        pane.querySelector('video').pause();
        const {openStudio}=await import('/studio.js');
        return openStudio({current,pane,dialog,gallery,request,run,compare,show,status,escape});
      }
      if(button.matches('[data-time],[data-up],[data-down],[data-adjust],[data-preview-time]'))return timelineAction(button.dataset);
      const packing=button.hasAttribute('data-packing');
      if(!packing&&!button.matches('[data-save],[data-approve],[data-export]'))return directorAction(button);
      const caption=packing?'Look what fits.':find('[type=text]')?.value.trim();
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
  run(async()=>{
    await refresh(target?.project);
    if(target&&current?.id!==target.baseRevision)status.textContent='The draft has changed. Check the latest revision before editing.';
  });
}

window.addEventListener('loopy-open-studio',async event=>{
  if(session.user?.role!=='creator')return;
  const epoch=generation;
  try{
    const data=await api('/agents');
    if(epoch!==generation)return;
    styleCard=data.preferences;
    const scope=event.detail?.agreement?await api('/agreements/'+event.detail.agreement):null;
    if(epoch===generation)openReel(null,scope?.creator_accepted&&scope.brand_accepted?scope:null,event.detail?.preset);
  }catch(error){if(epoch===generation)document.querySelector('#toast').textContent=error.message;}
});
