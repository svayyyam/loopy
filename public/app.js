const app=document.querySelector('#app');
let user,csrf,view='home',selected,register=false,renderEpoch=0;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const langs=['English','Roman Hindi','Devanagari Hindi'];
const field=(name,label,value='',type='text',extra='')=>`<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const area=(name,label,value='',extra='')=>`<label ${extra}>${esc(label)}<textarea name="${name}">${esc(value)}</textarea></label>`;
const select=(name,label,options,value='')=>`<label>${esc(label)}<select name="${name}">${options.map(o=>{const [v,l]=Array.isArray(o)?o:[o,o];return `<option value="${esc(v)}" ${v===value?'selected':''}>${esc(l)}</option>`;}).join('')}</select></label>`;
const button=(text,action,data='',secondary=false)=>`<button class="btn ${secondary?'secondary':''}" data-action="${action}" data-id="${esc(data)}">${esc(text)}</button>`;
const agentButton=(label,prompt='',context='')=>`<button type="button" class="btn secondary" data-action="open-agent" data-prompt="${esc(prompt)}" data-context="${esc(context)}">${esc(label)}</button>`;
const submit=text=>`<div class="actions"><button class="btn" type="submit">${text}</button></div>`;
const status=s=>`<span class="status ${esc(s)}">${esc(s.replaceAll('_',' '))}</span>`;
const empty=(title,text)=>`<div class="empty"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;
const heading=(eyebrow,title,sub,action='')=>`<div class="hero"><div><div class="eyebrow">${eyebrow}</div><h1>${esc(title)}</h1><p class="sub">${esc(sub)}</p></div>${action}</div>`;
const fmt=v=>new Date(v).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
async function api(path,method='GET',data){const r=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json',...(csrf?{'X-CSRF-Token':csrf}:{})},...(data?{body:JSON.stringify(data)}:{})});const result=await r.json();if(!r.ok)throw new Error(result.error||'Request failed');return result;}
function toast(message){const t=document.querySelector('#toast');t.textContent=message;t.className='show';setTimeout(()=>t.className='',5000);}
const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
let videoPaused = false;

function authPanel() {
 return `<div class="auth-panel-heading"><span class="eyebrow">YOUR NEXT CHAPTER</span><h2>${register?'Make yourself at home.':'Welcome back.'}</h2><p>${register?'A little space for your next big idea.':'Your ideas are right where you left them.'}</p></div>
 <form data-form="auth">
 ${register?field('name','Your name','','text','required maxlength="100" autocomplete="name"'):''}
 ${field('email','Email address','','email','required autocomplete="email"')}
 ${field('password','Password','','password','required minlength="12" maxlength="256" autocomplete="'+(register?'new-password':'current-password')+'"')}
 ${register?select('role','I’m here as a…',[['creator','Creator'],['brand','Brand']]):''}
 ${register?'<p class="hint password-hint">Use at least 12 characters for your password.</p>':''}
 <button class="btn auth-submit" type="submit">${register?'Create workspace':'Sign in'} <span aria-hidden="true">↗</span></button>
 </form>
 <button class="link-btn" data-action="auth-toggle">${register?'Already have an account? Sign in':'New here? Create your workspace'}</button>
 <p class="auth-local-note">Your workspace is saved on the Loopy server.</p>`;
}

function updateVideo() {
 const video = document.querySelector('#creator-film');
 const control = document.querySelector('[data-action="video-toggle"]');
 if (!video || !control) return;
 const paused = videoPaused || motionPreference?.matches;
 control.textContent = paused ? '▶ Play film' : 'Ⅱ Pause film';
 control.setAttribute('aria-label', paused ? 'Play background film' : 'Pause background film');
 if (!motionPreference) return;
 if (paused) video.pause();
 else video.play().catch(() => {
  control.textContent = '▶ Play film';
  control.setAttribute('aria-label', 'Play background film');
 });
}
motionPreference?.addEventListener('change', updateVideo);

let introSeen = false;
let demoStage = 'create';

const demoContent = {
 create: {
  label: 'SPARK · YOUR CREATIVE PARTNER',
  title: 'A small idea. A strong opening.',
  prompt: 'A lunch series for people who never have time.',
  body: '<span class="preview-label">YOUR OPENING HOOK</span><h3>One pantry.<br>Three lunches.<br>Zero morning panic.</h3><p>Show the packed lunch first. Then the one step you did the night before.</p>',
  steps: ['Opening hook', 'Script & caption', 'Next experiment'],
  action: 'Make it your own'
 },
 collaborate: {
  label: 'KIN · YOUR CONNECTION PARTNER',
  title: 'Find a fit. Start a conversation.',
  prompt: 'Find a pantry brand for my lunch series.',
  body: '<span class="preview-label">A COLLABORATION BRIEF</span><h3>Everyday ingredients.<br>Original stories.</h3><p>Discover public profiles by niche, city and language. Send an application or invitation.</p>',
  steps: ['Find a match', 'Share your idea', 'Agree on terms'],
  action: 'Find your people'
 },
 learn: {
  label: 'SPARK · CONTENT COACH',
  title: 'Carry the learning forward.',
  prompt: 'What should I try in the next episode?',
  body: '<span class="preview-label">YOUR NEXT EXPERIMENT</span><h3>Put the useful<br>part first.</h3><p>Record a real observation. Write down one change to test. Compare it with your next post.</p>',
  steps: ['Add observations', 'Review context', 'Plan the next test'],
  action: 'Start your next chapter'
 }
};

function demoPanel() {
 const demo = demoContent[demoStage];
 return `<div class="preview-toolbar"><div><span class="preview-dot"></span> ${demo.label}</div><span>Interactive tour</span></div>
 <h2>${demo.title}</h2>
 <div class="preview-prompt"><span aria-hidden="true">↳</span><p>${demo.prompt}</p></div>
 <div class="preview-output">${demo.body}</div>
 <div class="preview-steps">${demo.steps.map((step, i)=>`<span><b>${i+1}</b>${step}</span>`).join('')}</div>
 <a class="preview-action" href="#access">${demo.action}<span aria-hidden="true">↗</span></a>
 <p class="preview-note">Illustrative example · Your workspace starts with your own work.</p>`;
}

function auth() {
 demoStage = 'create';
 const showIntro = !introSeen && !motionPreference?.matches;
 introSeen = true;
 app.innerHTML = `<main class="landing desktop-landing" id="top">
 <svg class="filter-defs" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs><filter id="logo-outline" x="-10%" y="-10%" width="120%" height="120%"><feMorphology in="SourceAlpha" operator="dilate" radius="1.3" result="expanded"/><feComposite in="expanded" in2="SourceAlpha" operator="out" result="edge"/><feFlood flood-color="#f5e4a5"/><feComposite in2="edge" operator="in"/></filter></defs></svg>
 ${showIntro?`<div class="logo-intro"><div class="intro-grid" aria-hidden="true"></div><div class="intro-lockup" aria-hidden="true"><img class="intro-outline" src="/assets/loopy-wordmark.png" alt=""><img class="intro-fill" src="/assets/loopy-wordmark.png" alt=""><img class="intro-metallic" src="/assets/loopy-wordmark.png" alt=""><i class="registration-mark corner-a"></i><i class="registration-mark corner-b"></i></div><button class="intro-skip" data-action="intro-skip">Skip intro ↗</button></div>`:''}
 <header class="landing-header">
  <nav class="landing-nav" aria-label="Explore Loopy"><a href="#product">Product</a><a href="#workflow">How it works</a><a href="#guides">Guides</a></nav>
  <a class="header-brand" href="#top" aria-label="Loopy home"><img src="/assets/loopy-wordmark.png" alt="Loopy" width="1560" height="624"></a>
  <div class="header-actions"><a href="#access" class="login-link" data-action="show-login">Log in</a><button class="landing-button yellow small-button" data-action="get-started">Get started <span aria-hidden="true">↗</span></button></div>
 </header>
 <section class="desktop-hero" aria-labelledby="hero-title">
  <div class="hero-eyebrow"><span></span> YOUR CREATIVE WORK, IN THE LOOP</div>
  <h1 id="hero-title">Find creators<br>for your <em>next campaign.</em></h1>
  <p class="hero-description">Your brief. A thoughtful creator shortlist.<br>You approve every next step.</p>
  <div class="hero-actions"><button class="landing-button yellow" data-action="get-started">Start your brief <span aria-hidden="true">↗</span></button></div>
  <div class="hero-stage" id="product">
   <div class="stage-film"><video id="creator-film" muted loop playsinline preload="metadata" poster="/assets/creator-film.jpg" tabindex="-1" aria-hidden="true"><source src="/assets/creator-film.mp4" type="video/mp4"></video></div>
   <div class="stage-caption"><span class="stage-kicker">FOR THE PEOPLE WHO MAKE THINGS</span><p>Your voice.<br>Your vision.<br><em>Your next move.</em></p><button class="film-control" data-action="video-toggle" aria-controls="creator-film">Ⅱ Pause film</button></div>
   <div class="product-preview">
    <div class="preview-tabs" role="tablist" aria-label="Product tour"><button role="tab" id="tab-create" aria-controls="product-demo" aria-selected="true" data-action="demo-tab" data-id="create">✳ Spark</button><button role="tab" id="tab-collaborate" aria-controls="product-demo" aria-selected="false" tabindex="-1" data-action="demo-tab" data-id="collaborate">↔ Kin</button><button role="tab" id="tab-learn" aria-controls="product-demo" aria-selected="false" tabindex="-1" data-action="demo-tab" data-id="learn">◉ Spark coaching</button></div>
    <div id="product-demo" role="tabpanel" aria-labelledby="tab-create">${demoPanel()}</div>
   </div>
  </div>
  <div class="capability-line"><span>Ideas with direction</span><i>✳</i><span>Words in your voice</span><i>✳</i><span>People you click with</span><i>✳</i><span>Learning that stays</span></div>
 </section>
 <section class="workflow-section landing-section" id="workflow">
  <div class="section-heading"><div><h2>Meet Spark<br><em>&amp; Kin.</em></h2></div><p>Spark helps creators make and improve content. Kin helps brands plan campaigns and find the right creators.</p></div>
  <div class="workflow-grid character-cards">
   <article class="workflow-card purple-card"><span class="card-cord" aria-hidden="true"></span><span class="card-clip" aria-hidden="true"></span><div class="flip-card-inner"><div class="flip-card-face flip-card-front"><img class="feature-character" src="/assets/spark.jpeg" alt="Spark, the yellow star character" loading="lazy"><span class="agent-role">CONTENT PARTNER</span><h3>Spark</h3><p>Draft hooks, scripts and captions in your voice. Get feedback and decide what to try in your next post.</p><div class="language-preview"><span>YOUR VOICE, YOUR LANGUAGE</span><div><b>English</b><b>Hinglish</b><b lang="hi">हिन्दी</b></div></div><button type="button" class="flip-card-toggle" aria-pressed="false">See what Spark can do <span aria-hidden="true">↗</span></button></div><div class="flip-card-face flip-card-back" aria-hidden="true" inert><span class="agent-role">YOUR CONTENT PARTNER</span><h3>Make the next post easier.</h3><p>Spark helps a small creator turn an idea into something ready to shape, film and learn from.</p><ul><li>Build hooks, scripts, captions and calls to action.</li><li>Adapt the wording for English, Hinglish or Hindi.</li><li>Get clear feedback and choose one next experiment.</li><li>Keep drafts editable and in your own voice.</li></ul><button type="button" class="flip-card-toggle" aria-pressed="true">Back to Spark <span aria-hidden="true">↶</span></button><a href="#guide-create">Explore the creator guide <span aria-hidden="true">↗</span></a></div></div></article>
   <article class="workflow-card yellow-card"><span class="card-cord" aria-hidden="true"></span><span class="card-clip" aria-hidden="true"></span><div class="flip-card-inner"><div class="flip-card-face flip-card-front"><img class="feature-character" src="/assets/kin.jpeg" alt="Kin, the pink diamond character" loading="lazy"><span class="agent-role">CAMPAIGN PARTNER</span><h3>Kin</h3><p>Plan your campaign, find creators who fit and prepare invitations for review.</p><div class="connection-preview"><span>CREATOR</span><div aria-hidden="true">↔</div><span>BRAND</span></div><button type="button" class="flip-card-toggle" aria-pressed="false">See what Kin can do <span aria-hidden="true">↗</span></button></div><div class="flip-card-face flip-card-back" aria-hidden="true" inert><span class="agent-role">YOUR CAMPAIGN PARTNER</span><h3>Keep the campaign moving.</h3><p>Kin helps a small team move from a clear goal to a well-run creator partnership.</p><ul><li>Turn goals into a useful brief and creator criteria.</li><li>Find relevant opted-in creators and explain the fit.</li><li>Prepare an invitation preview and agreement terms.</li><li>Track submissions, revisions and approvals together.</li></ul><button type="button" class="flip-card-toggle" aria-pressed="true">Back to Kin <span aria-hidden="true">↶</span></button><a href="#brands">Explore the brand guide <span aria-hidden="true">↗</span></a></div></div></article>
  </div>
 </section>
 <section class="agent-loop landing-section" aria-labelledby="agent-loop-title">
 <div><span class="section-kicker">THE ALGORYTHM BEHIND LOOPY</span><h2 id="agent-loop-title">A little support.<br><em>All the way around.</em></h2><p>One idea becomes a draft. A draft starts a connection. What happens next teaches you something. That’s the loop.</p></div>
 <ol class="agent-handoffs"><li><b>01</b><div><strong>Spark finds the starting point.</strong><p>Your topic, audience and language become editable hooks, scripts and captions.</p></div></li><li><b>02</b><div><strong>Kin puts people in the picture.</strong><p>Explore creator and brand profiles. Turn a shared interest into a clear brief and agreement.</p></div></li><li><b>03</b><div><strong>Spark helps you learn from the results.</strong><p>Record what happened, consider the context and choose one change for the next draft.</p></div></li></ol>
 <div class="agent-principle"><span>✳ → ↔ → ◉ → ✳</span><p><strong>Your voice. Your choices.</strong> Nothing publishes, contacts a partner or accepts an agreement on your behalf. Open a character on the left to create, learn, or plan a collaboration with your selected context.</p></div>
 </section>
 <section class="voice-section landing-section" aria-labelledby="voice-title">
  <div class="voice-photo"><img src="/assets/creator-studio.jpg" alt="A creator recording original content with a camera" width="1000" height="1500" loading="lazy"><span>Original work starts with you.</span></div>
  <div class="voice-copy"><span class="section-kicker">FROM THE FIRST DRAFT TO THE NEXT EPISODE</span><h2>A little direction.<br><em>A lot of your voice.</em></h2><p>Start with what you know, what you care about, and the questions your audience asks. Loopy gives you a place to turn that into a repeatable creative practice.</p>
   <div class="voice-point"><span>✳</span><div><h3>A starting point you can change</h3><p>Use editable ideas and explained hook feedback to get moving.</p></div></div>
   <div class="voice-point"><span>↳</span><div><h3>Words that feel like yours</h3><p>Work in English, Roman Hindi or Devanagari Hindi. Keep the final say on every line.</p></div></div>
   <div class="voice-point"><span>↻</span><div><h3>One useful thing to try next</h3><p>Save your hypothesis, record what happened and build on your own learning.</p></div></div>
   <button class="landing-button yellow" data-action="get-started">Find your starting point <span aria-hidden="true">↗</span></button>
  </div>
 </section>
 <section class="brand-section landing-section" id="brands" aria-labelledby="brands-title">
  <div class="brand-copy"><span class="section-kicker">FOR BRANDS & CREATIVE PARTNERS</span><h2>A great match<br>is <em>just the start.</em></h2><p>Give a collaboration a clear brief, shared expectations and a place to move forward. Keep the details close, from the first agreement to the last review.</p><a class="landing-button ink" href="#access">Bring your next brief <span aria-hidden="true">↗</span></a></div>
  <div class="campaign-preview" aria-label="Illustrative campaign workflow">
   <div class="campaign-header"><span><span class="status-dot"></span> CAMPAIGN WORKSPACE</span><span>Example</span></div>
   <h3>The everyday lunch series</h3><p>One creator. One clear audience promise.</p>
   <ol class="campaign-steps"><li><span class="campaign-step-icon">✓</span><div><strong>Start with the brief</strong><p>Audience, deliverables and the goal.</p></div></li><li><span class="campaign-step-icon">↔</span><div><strong>Get on the same page</strong><p>Fees, rights, revisions and deadlines.</p></div></li><li><span class="campaign-step-icon">◉</span><div><strong>Review the right version</strong><p>Shared feedback and version-specific approvals.</p></div></li><li><span class="campaign-step-icon">↗</span><div><strong>Close the loop</strong><p>Delivery, payment records and campaign observations.</p></div></li></ol>
   <div class="campaign-footer">A shared record, from start to finish. <span>↗</span></div>
  </div>
 </section>
 <section class="guides-section landing-section" id="guides">
  <div class="section-heading"><div><span class="section-kicker">A LITTLE HELP GETTING STARTED</span><h2>Good questions.<br><em>Useful next steps.</em></h2></div><p>A few practical guides for your first week in Loopy.</p></div>
  <div class="guide-list">
   <details id="guide-create"><summary><span class="guide-type">FOR CREATORS</span><strong>What should my first post be about?</strong><span class="guide-plus" aria-hidden="true">+</span></summary><div class="guide-body"><p>Choose one person you want to help and one question you can answer from experience. Create a project in Creator studio, add the topic and choose your writing language.</p><p>Draft the opening hook, then use the editorial feedback to make it clearer and more specific. Save your script and caption. Start an experiment with one change you want to test.</p><a href="#access">Open your creator workspace ↗</a></div></details>
   <details id="guide-collaborate"><summary><span class="guide-type">FOR COLLABORATORS</span><strong>How do we turn a match into a clear agreement?</strong><span class="guide-plus" aria-hidden="true">+</span></summary><div class="guide-body"><p>Publish the profile fields you want others to see. Use Discover to find creators or brands by language, city and category, then send an invitation or application.</p><p>The brand creates a campaign brief and proposes fees, deliverables, usage rights, revisions and a deadline. Both parties accept before content is submitted. Each new version gets its own review.</p><a href="#brands">Explore the campaign workflow ↗</a></div></details>
   <details id="guide-learn"><summary><span class="guide-type">FOR YOUR NEXT MOVE</span><strong>How can I learn from a post without guessing?</strong><span class="guide-plus" aria-hidden="true">+</span></summary><div class="guide-body"><p>Add creator-provided observations to an experiment or agreement. Include the platform, post age, metric definition and whether the distribution was paid or organic.</p><p>Compare similar posts at the same age. Keep missing data marked as missing. Write down one plausible explanation and one thing to try in the next episode.</p><a href="#access">Start an experiment ↗</a></div></details>
  </div>
 </section>
 <section class="faq-section landing-section">
  <h2>A few things<br><em>you might wonder.</em></h2>
  <div class="faq-list">
   <details><summary>Who is Loopy for?<span aria-hidden="true">+</span></summary><p>Creators making their first post or developing a regular series, and brands looking for thoughtful creator partnerships. You can choose a creator or brand workspace when you sign up.</p></details>
   <details><summary>Can I use Loopy before I have an audience?<span aria-hidden="true">+</span></summary><p>Yes. Start with a topic, draft a post and record your first experiment. The creator tools work before you have a brand collaboration or a history of analytics.</p></details>
   <details><summary>What can I try in this version?<span aria-hidden="true">+</span></summary><p>Creators can draft and get feedback with Spark. Brands can plan campaigns with Kin. Both can discover partners, agree terms and review work. Agent chats use the AI connection configured for your workspace. Publishing and payments are handled separately.</p></details>
   <details><summary>Who can see my work?<span aria-hidden="true">+</span></summary><p>Your drafts, private notes and experiment history stay private. You choose whether your public profile appears in discovery. Content and observations attached to an agreement are shared with its two parties.</p></details>
  </div>
 </section>
 <section class="access-section" id="access" aria-labelledby="access-title">
  <div class="access-intro"><span class="section-kicker">LET’S MAKE SOMETHING OF IT</span><h2>Your next idea<br>belongs <em>here.</em></h2><p>Bring the rough draft. The half-formed thought.<br>The thing you’ve been meaning to start.</p><img src="/assets/loopy-wordmark.png" alt="" width="1560" height="624" loading="lazy"></div>
  <div class="auth-panel">${authPanel()}</div>
 </section>
 <footer class="landing-footer"><div class="footer-main"><a href="#top" class="footer-logo" aria-label="Loopy home"><img src="/assets/loopy-wordmark.png" alt="Loopy" width="1560" height="624"></a><p>Create with Spark. Plan campaigns with Kin.</p><nav aria-label="Footer"><a href="#product">Product</a><a href="#brands">For brands</a><a href="#guides">Guides</a><button data-action="intro-replay">Replay intro ↗</button></nav></div><div class="footer-bottom"><span>© ${new Date().getFullYear()} Loopy · The Algorythm behind Loopy</span><div><a href="https://mixkit.co/free-stock-video/influencer-recording-with-a-camera-34476/" target="_blank" rel="noopener noreferrer">Film by Ruben Velasco</a><a href="https://www.pexels.com/photo/video-recording-of-a-man-7230911/" target="_blank" rel="noopener noreferrer">Photo by MART PRODUCTION</a></div></div></footer>
 </main>`;
 updateVideo();
 setupStudio();
}

function selectDemo(stage) {
 demoStage = stage;
 document.querySelectorAll('[data-action="demo-tab"]').forEach(tab => {
  const selected = tab.dataset.id === stage;
  tab.setAttribute('aria-selected', String(selected));
  tab.tabIndex = selected ? 0 : -1;
 });
 const panel = document.querySelector('#product-demo');
 panel.setAttribute('aria-labelledby', 'tab-' + stage);
 panel.innerHTML = demoPanel();
}

function shell(){app.innerHTML=`<div class="shell"><aside class="sidebar"><div><div class="logo"><img src="/assets/loopy-wordmark.png" alt="Loopy" width="168" height="67"></div><div class="workspace-tag">The ${esc(user.role)} workspace</div></div><nav>${[['home','◉  Overview'],['projects','✧  Creator studio'],['market','↗  Discover'],['campaigns','▤  Campaigns'],['analytics','◷  Observations'],['profile','⚙  Your profile']].filter(([v])=>user.role==='creator'||v!=='projects').map(([v,t])=>`<button class="nav ${view===v?'active':''}" data-action="navigate" data-id="${v}">${t}</button>`).join('')}</nav><footer><div class="account"><span class="avatar">${esc(user.name.slice(0,1))}</span><div><strong>${esc(user.name)}</strong><div class="hint">${esc(user.role)} workspace</div></div></div><button class="link-btn" data-action="logout">Sign out</button></footer></aside><main class="main"><div class="topbar"><span>Workspace / ${esc(view==='home'?'Overview':view)}</span><span class="pill">Your creative workspace</span></div><div id="content" class="stack"><div class="loading">Loading your workspace…</div></div><p class="integration">Your drafts, conversations and collaborations in one place</p></main></div>`;}
async function render(){window.dispatchEvent(new CustomEvent('loopy-session',{detail:{user,csrf,view,selected}}));if(!user)return auth();const epoch=++renderEpoch;shell();try{const html=await pages[view]();if(epoch===renderEpoch)document.querySelector('#content').innerHTML=html;}catch(e){if(epoch===renderEpoch)document.querySelector('#content').innerHTML=`<div class="error">${esc(e.message)}</div>`;}}
async function go(v,id){view=v;selected=id;await render();window.scrollTo(0,0);}
function agentOverview(){
 const creator=user.role==='creator', name=creator?'Spark':'Kin';
 return `<section class="card"><h2>Ask ${name}</h2><form data-form="agent-open" class="form-grid">
   ${field('prompt',creator?'What are you working on?':'What campaign are you planning?','','text','maxlength="4000"')}
   ${submit('Open '+name+' chat')}
 </form><div class="actions">${creator
   ? agentButton('Create','Help me draft a hook, script and caption for ')+agentButton('Coach','Give me feedback and suggest one thing to try next.')
   : agentButton('Draft a campaign','Help me write a campaign brief.')+agentButton('Find creators','Help me find creators who fit my campaign.')}</div></section>`;
}

const pages={
async home(){const [projects,campaigns,agreements]=await Promise.all([api('/projects'),api('/campaigns'),api('/agreements')]);return heading('SPACE TO CREATE',`Good to see you, ${user.name.split(' ')[0]}.`,'Less scattered work. More room for your next idea.',button(user.role==='creator'?'Open your studio ↗':'Plan a campaign ↗','navigate',user.role==='creator'?'projects':'campaigns'))+agentOverview()+`<div class="grid"><article class="card feature"><span class="eyebrow">01 / CREATE</span><h3 class="space-top">Find your next story.</h3><p>Start with an idea. Shape a hook. Keep your own voice.</p><div class="big">${projects.length}<span class="muted"> saved projects</span></div></article><article class="card"><span class="eyebrow">02 / COLLABORATE</span><h3 class="space-top">Meet your next match.</h3><p>Explore public profiles and make the first move.</p><div class="big">${agreements.length}<span class="muted"> agreements</span></div></article><article class="card"><span class="eyebrow">03 / LEARN</span><h3 class="space-top">Make each round count.</h3><p>Review real observations. Decide what to try next.</p><div class="big">${campaigns.length}<span class="muted"> campaigns</span></div></article></div><div class="grid two"><section class="card"><h2>Your next steps</h2>${[['Make it yours','Choose a language and decide what your public profile shares.','profile'],[user.role==='creator'?'Start small':'Write a clear brief',user.role==='creator'?'Save an idea, then test one specific change.':'Set goals, terms and deadlines before inviting a creator.',user.role==='creator'?'projects':'campaigns'],['Find a good fit','Discover creators and brands who have chosen to be visible.','market']].map(([t,d,v],i)=>`<div class="step"><span class="step-no">${i+1}</span><div><h3>${esc(t)}</h3><p>${esc(d)}</p><button class="link-btn" data-action="navigate" data-id="${v}">Let’s do it ↗</button></div></div>`).join('')}</section><section class="card feature"><div class="eyebrow">A NOTE ON YOUR VOICE</div><h2 class="space-top">Tools should give you<br>room to sound like you.</h2><p>Work in English, Roman Hindi or Devanagari Hindi. Every suggestion is editable. Hook feedback explains the judgment; it never promises reach.</p><div class="notice">All records begin empty. Add your own work and creator-provided observations. Sample outcomes are never treated as evidence.</div></section></div>`;},
async projects(){const rows=await api('/projects');return heading('CREATOR STUDIO','Small idea. Next chapter.','Shape your content and keep every experiment together.')+`<section class="card"><h2>Create a project</h2><form data-form="project" class="form-grid">${field('title','Project name','','text','required maxlength="150"')}${field('topic','Topic / audience promise','','text','required maxlength="300"')}${select('language','Writing language',langs,user.language)}<details data-project-fields class="full"><summary>Optional draft</summary>${area('hook','Opening hook')}${area('script','Script')}${area('caption','Caption')}</details>${submit('Create project ↗')}</form></section><div class="section-head"><h2>Your projects</h2><span class="muted">${rows.length} saved</span></div><div class="grid">${rows.map(p=>`<article class="card"><span class="pill">${esc(p.language)}</span><h3 class="space-top">${esc(p.title)}</h3><p>${esc(p.topic)}</p><p class="hint">Updated ${fmt(p.updated_at)}</p>${button('Open workspace ↗','project-open',p.id,true)}</article>`).join('')||empty('Your next idea lives here','Create a project to start a script and a meaningful experiment.')}</div>`;},
async project(){const projects=await api('/projects'),p=projects.find(p=>p.id===selected);if(!p)throw new Error('Project not found');const [runs,experiments]=await Promise.all([api(`/projects/${p.id}/workflow`),api(`/projects/${p.id}/experiments`)]);const output=runs[0]?JSON.parse(runs[0].output):null;return `<div>${button('← All projects','navigate','projects',true)}</div>`+heading('YOUR CREATOR WORKSPACE',p.title,'Draft in your own voice. Save before asking for fresh editorial feedback.')+`<div class="split"><section class="card"><h2>The draft</h2><form data-form="project-save" data-id="${p.id}" class="form-grid">${field('title','Project name',p.title,'text','required')}${select('language','Writing language',langs,p.language)}<div class="full">${field('topic','Topic / audience promise',p.topic,'text','required')}</div><div class="full">${area('hook','Opening hook',p.hook)}</div><div class="full">${area('script','Script',p.script)}</div><div class="full">${area('caption','Caption',p.caption)}</div>${submit('Save draft')}</form><div class="actions">${agentButton('Create with Spark')}${agentButton('Get feedback','Review this project draft and suggest one improvement.')}${button('Generate local ideas + feedback','workflow',p.id,true)}</div></section><section class="card"><span class="pill">SPARK · EDITORIAL PARTNER</span><h2 class="space-top">Another way in.</h2>${output?`<p class="hint">Saved ${fmt(runs[0].created_at)} · ${runs.length} persisted runs</p>${output.ideas.map(i=>`<p>✧ ${esc(i)}</p>`).join('')}<details><summary>Suggested script & caption</summary><p class="text-block">${esc(output.suggested_script)}</p><p>${esc(output.suggested_caption)}</p><p class="hint">Copy and adapt into your draft.</p></details>${output.feedback.map(s=>`<div class="score"><strong>${s.score}<span class="hint">/5</span></strong><div><h3>${esc(s.criterion)}</h3><p>${esc(s.reason)}</p></div></div>`).join('')}<p class="hint">${esc(output.limitation)}</p>`:empty('A fresh perspective','Save a hook, then generate editable local ideas and explained feedback.')}<div class="notice">Template-based editorial feedback, not an AI model or a probability of virality. Human review is essential, especially for Hindi phrasing.</div></section></div><section class="card"><h2>Plan or log an experiment</h2><form data-form="experiment" data-id="${p.id}" class="form-grid">${area('hypothesis','What do you expect and why?')}${area('change_tested','One change you are testing')}${select('prior_id','Builds on an earlier experiment',[['','First experiment'],...experiments.map(e=>[e.id,e.change_tested.slice(0,70)])])}${select('platform','Platform',['Instagram','YouTube','Other'])}${field('surface','Surface','Reel','text','required')}${select('distribution','Distribution',['organic','paid','unknown'])}${field('published_at','Published at (optional)','','datetime-local')}${field('post_url','Post link (manual posting)','','url')}${field('voice_rating','Sounds like me (1–5, optional)','','number','min="1" max="5"')}${field('creator_minutes','Creator minutes (optional)','','number','min="0"')}${field('operator_minutes','Operator minutes (optional)','','number','min="0"')}${submit('Save experiment')}</form></section><section class="card"><h2>Experiment history</h2>${experiments.map(e=>`<details><summary>${esc(e.change_tested)} · ${e.published_at?'Published':'Planned'}</summary><p>${esc(e.hypothesis)}</p><p class="hint">${esc(e.platform)} / ${esc(e.surface)} / ${esc(e.distribution)} · Voice: ${e.voice_rating??'missing'} / 5</p>${e.post_url?`<a href="${esc(e.post_url)}" target="_blank" rel="noopener noreferrer">Open post ↗</a>`:''}<p class="hint">${e.prior_id?'Linked to previous learning':'First experiment'}</p><div class="actions">${button('Update publication / results','experiment-edit',e.id,true)}${button('Add observation','metric-experiment',e.id,true)}</div></details>`).join('')||empty('Start with one change','Keep planned work and actual published results distinct.')}</section>`;},
async market(){const [rows,interests]=await Promise.all([api('/discovery'),api('/interests')]);return heading('TWO-WAY DISCOVERY','Good work starts with fit.','Find creators and brands who chose to share their profiles. Private histories stay private.')+`<form data-form="filter" class="toolbar">${select('role','Role',[['','All'],['creator','Creators'],['brand','Brands']])}${field('city','City')}${field('category','Category')}${select('language','Language',[['','All'],...langs])}<button class="btn">Filter</button></form><div id="profiles" class="grid">${profileCards(rows)}</div><section class="card"><h2>Applications & invitations</h2>${interests.map(i=>`<details open><summary>${esc(i.sender_name)} → ${esc(i.recipient_name)} · ${esc(i.kind)} ${status(i.status)}</summary><p>${esc(i.message)}</p>${i.recipient===user.id&&i.status==='pending'?`<div class="actions">${button('Accept interest','interest-accept',i.id)}${button('Decline','interest-decline',i.id,true)}</div>`:''}</details>`).join('')||empty('Make the first move','An accepted interest starts a conversation. Commercial work needs a separate agreement.')}</section>`;},
async campaigns(){const [cs,aa,profiles]=await Promise.all([api('/campaigns'),api('/agreements'),api('/collaborators')]);return heading('CAMPAIGN WORKSPACE','From a brief to better work.','Clear terms, versioned reviews and observations that keep the next round grounded.')+(user.role==='brand'?`<section class="card"><h2>Plan a campaign</h2><form data-form="campaign" class="form-grid">${field('title','Campaign name','','text','required')}${field('deadline','Deadline','','date','required')}${area('brief','Brief: audience, message, disclosure & constraints')}${area('goal','Goal and how you will measure it')}${field('budget','Planning budget (INR)','','number','required min="0" step="0.01"')}${submit('Save campaign brief')}</form><div class="actions">${agentButton('Plan with Kin')}</div></section>`:'')+`<div class="grid">${cs.map(c=>`<article class="card"><span class="eyebrow">CAMPAIGN</span><h3 class="space-top">${esc(c.title)}</h3><p>${esc(c.brief)}</p><p class="hint">Goal: ${esc(c.goal)}</p><p class="hint">Due ${fmt(c.deadline)}${c.budget!==undefined?' · Planning budget ₹'+esc(c.budget):''}</p>${user.role==='brand'?button('Open report','report',c.id,true):''}</article>`).join('')||empty('Room for your next collaboration',user.role==='brand'?'Create a brief, then propose terms to a creator.':'Campaigns appear when a brand proposes an agreement to you.')}</div>`+(user.role==='brand'&&cs.length?`<section class="card"><h2>Propose an agreement</h2><p class="muted">Both parties must accept these fixed terms before content can be submitted. New terms need a new campaign agreement.</p><form data-form="agreement" class="form-grid">${select('campaign_id','Campaign',cs.map(c=>[c.id,c.title]))}${select('creator','Creator',profiles.map(p=>[p.id,p.name]))}${field('fee','Creator fee','','number','required min="0" step="0.01"')}${select('currency','Currency',['INR','USD','EUR','GBP'])}${area('deliverables','Deliverables')}${area('rights','Usage rights, duration & disclosure')}${field('revisions','Included revisions','1','number','required min="0" max="100"')}${field('deadline','Delivery deadline','','date','required')}${submit('Propose terms')}</form></section>`:'')+`<section><div class="section-head"><h2>Agreements & content</h2></div><div class="grid">${aa.map(a=>`<article class="card"><h3>${esc(a.campaign_title)}</h3>${status(a.approval_status)}<p>${esc(a.deliverables)}</p><p>${a.fee} ${esc(a.currency)} · Payment ${esc(a.payment_status)}</p><p class="hint">${a.brand_accepted?'✓':'○'} Brand accepted · ${a.creator_accepted?'✓':'○'} Creator accepted</p>${button('Open agreement ↗','agreement-open',a.id,true)}</article>`).join('')||empty('No agreements yet','Content approval and payment tracking each have their own status.')}</div></section>`;},
async agreement(){const a=await api('/agreements/'+selected),s=a.latest_submission;const guidance=a.brand_accepted&&a.creator_accepted?await api('/agreements/'+selected+'/guidance'):null;return `<div>${button('← Campaigns','navigate','campaigns',true)}</div>`+heading('SHARED AGREEMENT',a.campaign_title,'Terms are fixed. A new submission version always needs a new review.')+`<div class="grid two"><section class="card"><h2>The agreement</h2><p class="text-block">${esc(a.deliverables)}</p><p><strong>${a.fee} ${esc(a.currency)}</strong> · Due ${fmt(a.deadline)} · ${a.revisions} included revisions</p>${guidance?`<section class="guidance-section"><h3>Campaign guidance</h3>${user.role==='brand'?`<form data-form="guidance" data-id="${a.id}">${area('content','Guidance shared with the influencer',guidance.content)}${submit('Share guidance')}</form><div class="actions">${agentButton('Draft guidance with Kin','Draft detailed guidance for this accepted agreement.')}</div>`:`<p class="text-block">${esc(guidance.content||'The brand can share detailed guidance here.')}</p>`}</section>`:''}<h3>Rights & disclosure</h3><p class="text-block">${esc(a.rights)}</p><p>${a.brand_accepted?'✓':'○'} Brand accepted · ${a.creator_accepted?'✓':'○'} Creator accepted</p>${!(user.role==='brand'?a.brand_accepted:a.creator_accepted)?button('Accept these terms','agreement-accept',a.id):''}<div class="notice">Acceptance records scope only. No money is transferred and no content is posted.</div></section><section class="card"><h2>Payment record</h2>${status(a.payment_status)}<p>${esc(a.payment_note||'No payment evidence recorded.')}</p>${user.role==='brand'?`<form data-form="payment" data-id="${a.id}" class="stack">${select('status','Status',['unpaid','invoiced','paid','disputed'],a.payment_status)}${area('note','Evidence reference / notes',a.payment_note)}${submit('Update payment record')}</form>`:''}<p class="hint">Self-reported tracking only. Separate from content approval.</p></section></div><section class="card"><div class="row"><h2>Latest content ${s?'· v'+s.version:''}</h2>${status(a.approval_status)}</div>${s?`<p class="text-block">${esc(s.content)}</p>${s.delivery_url?`<a href="${esc(s.delivery_url)}" target="_blank" rel="noopener noreferrer">Delivery link ↗</a>`:''}<p class="hint">Submitted ${fmt(s.created_at)}</p>${a.latest_review?`<p>Review: ${esc(a.latest_review.note)}</p>`:''}${user.role==='brand'?`<form data-form="review" data-id="${s.id}" class="stack">${select('decision','Decision',['approved','changes_requested'])}${area('note','Review notes')}${submit('Save review for v'+s.version)}</form>`:''}`:empty('Waiting for a first version','Both parties must accept the agreement before a creator can submit.')}<details><summary>Version and review history (${a.versions.length})</summary>${a.versions.map(v=>`<h3>Version ${v.version} · ${fmt(v.created_at)}</h3><p class="text-block">${esc(v.content)}</p>${a.reviews.filter(r=>r.submission_id===v.id).map(r=>`<p>${status(r.decision)} ${esc(r.note)}</p>`).join('')}`).join('')}</details></section>${user.role==='creator'&&a.brand_accepted&&a.creator_accepted?`<section class="card"><h2>${s?'Submit a new version':'Submit content'}</h2><form data-form="submission" data-id="${a.id}" class="stack">${area('content','Content / script',s?.content||'')}${field('delivery_url','Delivery link (optional)',s?.delivery_url||'','url')}${submit('Submit version '+((s?.version||0)+1))}</form><p class="hint">Submitting edits clears approval for the latest content. Older decisions remain in history. The revision allowance is recorded in the agreement; additional rounds need both parties to resolve scope.</p></section>`:''}<section class="card"><h2>Campaign observations</h2>${button('Import manual observation','metric-agreement',a.id,true)}<div id="agreement-metrics">${metricTable(await api(`/agreements/${a.id}/metrics`))}</div><p class="hint">Only observations explicitly imported to this shared agreement are visible to both parties.</p></section>`;},
async analytics(){const ms=await api('/metrics');return heading('OBSERVATIONS','Evidence before assumptions.','Log creator-provided analytics. Keep missing values missing and paid distribution separate.')+`<section class="card"><h2>Your observation log</h2>${user.role==='creator'?agentButton('Get coaching from Spark','Help me interpret an observation and plan one experiment.'):''}${metricTable(ms,user.role==='creator')}<p class="hint">Add observations from a project experiment or a shared agreement. Imports are one validated observation at a time. No scraping or social connection is used.</p></section><section class="card"><h2>Read each result in context</h2><p>Compare the same platform, surface, post age and distribution. A blank value is not zero. Attributed orders describe your tracking method and window; they do not establish incremental sales.</p></section>`;},
async metric(){return heading('MANUAL ANALYTICS IMPORT','Keep the context with the number.','Paste an observation from creator-provided Insights or your own attribution ledger.')+`<section class="card"><p class="notice">${selected.type==='agreement'?'This observation will be shared with both agreement parties.':'This observation stays private to your creator workspace.'} Enable private analytics storage in your profile first.</p><form data-form="metric" data-id="${selected.id}" data-type="${selected.type}" class="form-grid">${select('platform','Platform',['Instagram','YouTube','Other'])}${field('surface','Surface','Reel','text','required')}${field('name','Metric name','','text','required')}${field('unit','Unit (views, orders, %, INR…)','','text','required')}${area('definition','Exact metric definition')}${area('source','Source reference / creator-provided evidence')}${field('value','Value (blank if missing)','','number','min="0" step="any"')}${field('sample_size','Sample size (if known)','','number','min="0"')}${field('numerator','Numerator (if applicable)','','number','min="0" step="any"')}${field('denominator','Denominator (if applicable)','','number','min="0" step="any"')}${field('observed_at','Observation timestamp','','datetime-local','required')}${field('post_age_hours','Post age in hours (if known)','','number','min="0" step="any"')}${select('distribution','Distribution',['organic','paid','unknown'])}${select('evidence_state','Evidence state',['observed','participant-reported','estimated','missing','unknown','not applicable'])}${area('missing_reason','Missingness reason (required when missing)')}${area('attribution_window','Attribution window, deduplication & returns policy (for sales)')}${submit('Import observation')}</form></section>`;},
async report(){const r=await api(`/campaigns/${selected}/report`);return `<div>${button('← Campaigns','navigate','campaigns',true)} ${button('Download report JSON','report-download',selected,true)}</div>`+heading('CAMPAIGN LEARNING',r.campaign.title,'A record of work and evidence, with no invented performance claims.')+`<div class="grid"><section class="card"><span class="muted">Creators / accepted</span><div class="big">${r.creators} / ${r.accepted}</div></section><section class="card"><span class="muted">Latest versions approved</span><div class="big">${r.approved_latest}</div></section><section class="card"><span class="muted">Delivery links / missing observations</span><div class="big">${r.delivered} / ${r.missing_observations}</div></section></div><section class="card"><h2>Fees & payment tracking</h2>${Object.entries(r.fees).map(([k,v])=>`<p>${v} ${esc(k)} agreed fees</p>`).join('')||'<p>No fees agreed.</p>'}${r.payment_statuses.map(p=>`<p>${status(p.status)} ${esc(p.note)}</p>`).join('')}<div class="notice">${esc(r.caution)}</div></section><section class="card"><h2>Imported evidence</h2>${metricTable(r.metrics)}</section><section class="card"><h2>For the next campaign</h2>${r.recommendations.map(t=>`<p>↗ ${esc(t)}</p>`).join('')}</section>`;},
async profile(){return heading('YOUR PROFILE','Make this space yours.','You control what is public. Your drafts, analytics and private notes are never part of discovery.')+`<section class="card"><form data-form="profile" class="form-grid">${field('name','Display name',user.name,'text','required')}${select('language','Preferred writing language',langs,user.language)}${field('category','Category',user.category)}${field('city','City',user.city)}${area('bio','Public bio',user.bio)}${area('private_notes','Private notes',user.private_notes)}<label class="check full"><input type="checkbox" name="is_public" ${user.is_public?'checked':''}>Publish my name, role, language, category, city and bio in discovery. My email and private history stay private.</label><label class="check full"><input type="checkbox" name="analytics_consent" ${user.analytics_consent?'checked':''}>Allow private storage of analytics I import. Agreement observations are shared only with that agreement’s other party. Turning this off stops new imports; use account deletion to remove existing records.</label>${submit('Save profile & preferences')}</form></section><section class="card"><h2>Your data, your choice</h2><p class="muted">Export your records before deletion. Deletion permanently removes your account, sessions, private records, and linked shared campaign records from this local database. Your counterparty may have downloaded copies. Local backups must be handled by the operator separately.</p>${button('Download my data','export','',true)}<details><summary>Delete my account permanently</summary><form data-form="delete" class="form-grid">${field('password','Confirm your password','','password','required')}${field('confirmation','Type DELETE MY ACCOUNT','','text','required')}<div class="actions"><button class="btn danger">Delete account & records</button></div></form></details></section>`;}
};
function profileCards(rows){return rows.map(p=>`<article class="card"><div class="row"><span class="avatar">${esc(p.name[0])}</span><span class="pill">${esc(p.role)}</span></div><h3 class="space-top">${esc(p.name)}</h3><p>${esc(p.bio||'A new connection waiting to happen.')}</p><p class="hint">${esc([p.category,p.city,p.language].filter(Boolean).join(' · '))}</p>${p.role!==user.role?`<form data-form="interest" data-id="${p.id}" class="stack">${area('message',user.role==='creator'?'Introduce yourself / apply':'Invite this creator')}<button class="btn secondary">${user.role==='creator'?'Send application':'Send invitation'} ↗</button></form>`:''}</article>`).join('')||empty('No profiles match yet','Profiles appear only when people choose to publish them. Try another filter.');}
function metricTable(ms,showSpark=false){return ms.length?`<div class="table-wrap"><table><thead><tr><th>Observation</th><th>Value</th><th>Context</th><th>Evidence</th></tr></thead><tbody>${ms.map(m=>`<tr><td><strong>${esc(m.name)}</strong><br>${esc(m.definition)}</td><td>${m.value===null?'Missing':esc(m.value)} ${esc(m.unit)}<br><span class="hint">n=${m.sample_size??'unknown'} · ${m.numerator??'—'} / ${m.denominator??'—'}</span></td><td>${esc(m.platform)} / ${esc(m.surface)}<br>${esc(m.distribution)} · Age ${m.post_age_hours??'unknown'}h<br>${esc(m.observed_at)}</td><td>${esc(m.evidence_state)}<br>${esc(m.source)}<br>${esc(m.missing_reason)}<br>${esc(m.attribution_window)}${showSpark?agentButton('Ask Spark','Review this observation and suggest one experiment.','metric:'+m.id):''}</td></tr>`).join('')}</tbody></table></div>`:empty('No observations imported','Use actual creator-provided records. Missing evidence remains unknown.');}
function download(data,name){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function previewFields(selector, fields){
 const form=document.querySelector(selector);
 if(!form)throw new Error('Open an available workspace record to review this draft.');
 let first;
 for(const [key,value] of Object.entries(fields)){
  const input=form.elements.namedItem(key);
  if(!input)continue;
  input.value=value;
  first??=input;
 }
 const details=first?.closest('details');
 if(details)details.open=true;
 first?.focus();
 form.scrollIntoView({block:'center'});
}

window.addEventListener('loopy-use',async event=>{
 const {kind,run}=event.detail;
 const data=run.draft, owner=user?.id, epoch=renderEpoch;
 const fields=(...keys)=>Object.fromEntries(keys.filter(key=>Object.hasOwn(data,key)).map(key=>[key,data[key]]));
 try{
  if(user?.role==='creator'&&(kind==='project'||kind==='experiment')){
   const projects=await api('/projects');
   if(owner!==user?.id||epoch!==renderEpoch)return;
   const attached=run.context_refs.filter(ref=>ref.kind==='project');
   const target=attached.length===1?attached[0].id:view==='project'?selected:null;
   const project=projects.find(p=>p.id===target);
   if(kind==='project'){
    if(project){
     if(view!=='project'||selected!==target) await go('project',target);
     previewFields('[data-form="project-save"]',fields('hook','script','caption'));
    }else{
     if(view!=='projects')await go('projects');
     previewFields('[data-form="project"]',fields('hook','script','caption'));
    }
   }else{
    const experiment=fields('hypothesis','change_tested');
    if(project){
     if(view!=='project'||selected!==target)await go('project',target);
     const editing=document.querySelector('[data-form="experiment"][data-experiment]');
     if(editing){ editing.reset();delete editing.dataset.experiment;editing.querySelector('[type="submit"]').textContent='Save experiment'; }
     previewFields('[data-form="experiment"]',experiment);
    }else if(projects.length){
     await go('projects');
     if(owner!==user?.id||view!=='projects')return;
     const content=document.querySelector('#content');
     content.insertAdjacentHTML('afterbegin',`<section class="card"><h2>Choose a project for this experiment</h2><form data-form="experiment-target" data-draft="${esc(JSON.stringify(experiment))}" class="form-grid">${select('project','Project',projects.map(p=>[p.id,p.title]))}${submit('Review experiment')}</form></section>`);
     content.querySelector('[data-form="experiment-target"] select').focus();
    }else{
     await go('projects');
     toast('Create a project, then open Spark to plan the experiment.');
    }
   }
  }
  if(user?.role==='brand'&&kind==='campaign'){
   if(view!=='campaigns')await go('campaigns');
   previewFields('[data-form="campaign"]',fields('title','brief','goal','deadline','budget'));
  }
  if(user?.role==='brand'&&kind==='guidance'){
   if(view!=='agreement'||selected!==data.agreement)await go('agreement',data.agreement);
   previewFields('[data-form="guidance"]',{content:data.guidance});
  }
  if(user?.role==='brand'&&kind==='invitation'){
   const profiles=await api('/discovery?role=creator');
   if(owner!==user?.id||epoch!==renderEpoch)return;
   if(!profiles.length)throw new Error('No public creators are available to invite.');
   if(view!=='campaigns')await go('campaigns');
   if(owner!==user?.id||view!=='campaigns')return;
   const content=document.querySelector('#content');
   content.querySelector('[data-invitation-preview]')?.remove();
   content.insertAdjacentHTML('afterbegin',`<section class="card" data-invitation-preview><h2>Review invitation</h2>
     <form data-form="kin-invitation" class="form-grid">${select('recipient','Creator',[['','Choose a creator'],...profiles.map(p=>[p.id,p.name])],data.recipient)}
     ${area('message','Message')}${submit('Send invitation')}</form></section>`);
   const form=content.querySelector('[data-form="kin-invitation"]');
   form.elements.namedItem('recipient').required=true;
   form.elements.namedItem('message').required=true;
   form.elements.namedItem('message').maxLength=2000;
   previewFields('[data-form="kin-invitation"]',{message:data.invitation});
  }
 }catch(error){toast(error.message);}
});

app.addEventListener('click',async event=>{const flipButton=event.target.closest('.flip-card-toggle');
 if(flipButton){
  const card=flipButton.closest('.workflow-card');
  const flipped=card.classList.toggle('is-flipped');
  const front=card.querySelector('.flip-card-front'),back=card.querySelector('.flip-card-back');
  front.setAttribute('aria-hidden',String(flipped));front.inert=flipped;
  back.setAttribute('aria-hidden',String(!flipped));back.inert=!flipped;
  card.querySelectorAll('.flip-card-toggle').forEach(button=>button.setAttribute('aria-pressed',String(flipped)));
  (flipped?back:front).querySelector('.flip-card-toggle').focus();
  return;
 }
 const guideLink=event.target.closest('a[href^="#guide-"]');
 if(guideLink) document.querySelector(guideLink.getAttribute('href')).open=true;
 const b=event.target.closest('[data-action]');if(!b)return;const action=b.dataset.action,v=b.dataset.id;b.disabled=true;try{
 if(action==='open-agent'){
  const [kind,id]=(b.dataset.context||'').split(':');
  window.dispatchEvent(new CustomEvent('loopy-open-agent',{detail:{prompt:b.dataset.prompt,context:id?{kind,id}:undefined}}));
 }
 if(action==='intro-skip') document.querySelector('.logo-intro')?.remove();
 if(action==='intro-replay'){
  introSeen=false;
  auth();
  document.querySelector('#top').scrollIntoView({behavior:'instant'});
 }
 if(action==='show-login'){
  register=false;
  document.querySelector('.auth-panel').innerHTML=authPanel();
 }
 if(action==='get-started'){
  register=true;
  document.querySelector('.auth-panel').innerHTML=authPanel();
  document.querySelector('#access').scrollIntoView({behavior:motionPreference?.matches?'instant':'smooth',block:'start'});
  document.querySelector('.auth-panel input').focus({preventScroll:true});
 }
 if(action==='demo-tab') selectDemo(v);
 if(action==='auth-toggle'){
  register=!register;
  document.querySelector('.auth-panel').innerHTML=authPanel();
  document.querySelector('.auth-panel input').focus();
 }
 if(action==='video-toggle'){
  const video=document.querySelector('#creator-film');
  videoPaused=!video.paused;
  if(!videoPaused && motionPreference?.matches){
   await video.play();
   b.textContent='Ⅱ Pause film';
   b.setAttribute('aria-label','Pause background film');
  }else updateVideo();
 }
 if(action==='navigate')await go(v);
 if(action==='project-open')await go('project',v);
 if(action==='agreement-open')await go('agreement',v);
 if(action==='report')await go('report',v);
 if(action==='metric-experiment')await go('metric',{id:v,type:'experiment'});
 if(action==='metric-agreement')await go('metric',{id:v,type:'agreement'});
 if(action==='experiment-edit'){const rows=await api('/projects/'+selected+'/experiments');const e=rows.find(e=>e.id===v);const f=document.querySelector('[data-form="experiment"]');for(const [k,value] of Object.entries(e)){const input=f.elements.namedItem(k);if(input)input.value=k==='published_at'&&value?value.slice(0,16):(value??'');}f.dataset.experiment=v;f.querySelector('button[type="submit"]').textContent='Update experiment';f.scrollIntoView({behavior:'instant',block:'center'});}
 if(action==='workflow'){await api(`/projects/${v}/workflow`,'POST',{});await render();}
 if(action==='logout'){await api('/logout','POST',{});user=null;csrf=null;window.dispatchEvent(new CustomEvent('loopy-session',{detail:{user:null}}));auth();}
 if(action.startsWith('interest-')){await api('/interests/'+v,'PUT',{status:action.endsWith('accept')?'accepted':'declined'});await render();}
 if(action==='agreement-accept'){await api(`/agreements/${v}/accept`,'POST',{});await render();}
 if(action==='export')download(await api('/export'),'loopy-my-data.json');
 if(action==='report-download')download(await api(`/campaigns/${v}/report`),'loopy-campaign-report.json');
 }catch(e){toast(e.message);}finally{b.disabled=false;}});
app.addEventListener('keydown', event => {
 const tab = event.target.closest('[data-action="demo-tab"]');
 if (!tab || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
 event.preventDefault();
 const stages = Object.keys(demoContent);
 const current = stages.indexOf(tab.dataset.id);
 const next = event.key === 'Home' ? 0 : event.key === 'End' ? stages.length - 1 :
  (current + (event.key === 'ArrowRight' ? 1 : -1) + stages.length) % stages.length;
 selectDemo(stages[next]);
 document.querySelector('#tab-' + stages[next]).focus();
});

app.addEventListener('submit',async event=>{event.preventDefault();const f=event.target,d=Object.fromEntries(new FormData(f)),type=f.dataset.form,b=f.querySelector('button[type="submit"],button:not([type])');f.querySelector('.error')?.remove();if(b)b.disabled=true;const numeric=keys=>keys.forEach(k=>d[k]=d[k]===''?null:Number(d[k]));try{
 if(type==='auth'){const r=await api(register?'/register':'/login','POST',d);user=r.user;csrf=r.csrf;await go('home');return;}
 if(type==='profile'){d.is_public=f.elements.namedItem('is_public').checked;d.analytics_consent=f.elements.namedItem('analytics_consent').checked;user=await api('/profile','PUT',d);}
 if(type==='project'){const p=await api('/projects','POST',d);await go('project',p.id);return;}
 if(type==='agent-open'){
  window.dispatchEvent(new CustomEvent('loopy-open-agent',{detail:{prompt:d.prompt}}));
  return;
 }
 if(type==='kin-invitation'){
  await api('/interests','POST',d);
  toast('Invitation sent');
  await go('market');
  return;
 }
 if(type==='experiment-target'){
  const fields=JSON.parse(f.dataset.draft);
  await go('project',d.project);
  previewFields('[data-form="experiment"]',fields);
  return;
 }
 if(type==='project-save')await api('/projects/'+f.dataset.id,'PUT',d);
 if(type==='experiment'){if(d.published_at)d.published_at=new Date(d.published_at).toISOString();numeric(['voice_rating','creator_minutes','operator_minutes']);await api(f.dataset.experiment?`/experiments/${f.dataset.experiment}`:`/projects/${f.dataset.id}/experiments`,f.dataset.experiment?'PUT':'POST',d);}
 if(type==='filter'){document.querySelector('#profiles').innerHTML=profileCards(await api('/discovery?'+new URLSearchParams(d)));return;}
 if(type==='interest')await api('/interests','POST',{...d,recipient:f.dataset.id});
 if(type==='campaign'){numeric(['budget']);await api('/campaigns','POST',d);}
 if(type==='agreement'){numeric(['fee','revisions']);await api('/agreements','POST',d);}
 if(type==='guidance')await api(`/agreements/${f.dataset.id}/guidance`,'PUT',d);
 if(type==='payment')await api(`/agreements/${f.dataset.id}/payment`,'PUT',d);
 if(type==='submission')await api(`/agreements/${f.dataset.id}/submissions`,'POST',d);
 if(type==='review')await api(`/submissions/${f.dataset.id}/review`,'POST',d);
 if(type==='metric'){if(d.observed_at)d.observed_at=new Date(d.observed_at).toISOString();numeric(['value','sample_size','numerator','denominator','post_age_hours']);d[f.dataset.type+'_id']=f.dataset.id;await api('/metrics','POST',d);await go('analytics');toast('Observation imported');return;}
 if(type==='delete'){await api('/account','DELETE',d);user=null;csrf=null;window.dispatchEvent(new CustomEvent('loopy-session',{detail:{user:null}}));auth();toast('Account and linked records deleted');return;}
 toast('Saved');await render();
 }catch(e){const el=document.createElement('div');el.className='error full';el.setAttribute('role','alert');el.textContent=e.message;f.append(el);}finally{if(b)b.disabled=false;}});
try{const me=await api('/me');user=me.user;csrf=me.csrf;}catch{}render();

function setupStudio(){
 const hero=document.querySelector('.desktop-hero');if(!hero)return;
 hero.insertAdjacentHTML('afterend',`<section class="shot-lab" aria-label="Frame a shot"><div class="silver-field" aria-hidden="true">${Array.from({length:90},(_,i)=>`<i class="cell cell-${i%7}"></i>`).join('')}</div><div class="shot-controls"><h2>Frame a shot.</h2><p>A little direction changes the whole picture.</p><label>Framing <input type="range" min="100" max="150" value="100" data-shot="zoom"></label><label>Angle <input type="range" min="-8" max="8" value="0" data-shot="angle"></label><output class="shot-code">scale(1.00) rotate(0deg)</output></div></section><section class="studio-canvas landing-section" aria-label="Campaign canvas"><div class="section-heading"><h2>From a thought<br><em>to a shared plan.</em></h2><p>Your working canvas. Saved on this device as you write.</p></div><div class="page-stack"><button class="page-prev" aria-label="Previous canvas page">←</button><div class="canvas-paper"><span class="section-kicker">01 / 03 · BRIEF</span><h3>Your next campaign</h3><label class="sr-only" for="canvas-writing">Campaign canvas notes</label><textarea id="canvas-writing" placeholder="What are you making? Who should it reach? What does a good result look like?"></textarea><p class="canvas-status" role="status">Ready when you are.</p></div><button class="page-next" aria-label="Next canvas page">→</button></div></section><section class="studio-note landing-section" aria-label="Studio note"><div class="paper-note"><span aria-hidden="true" class="ink-mark">✳ ↗</span><span class="section-kicker">A NOTE FROM THE STUDIO</span><h2>Small teams.<br><em>Original work.</em></h2><p>We’re building Loopy for the people who make things and the brands who believe in them. A clear brief, the right people, and room to do your best work.</p><p>P.S. You always have the final say.</p></div></section><section class="editorial-project landing-section" aria-label="Project view"><img src="/assets/creator-film.jpg" alt="Creator framing a campaign film"><div><h2>The everyday<br><em>lunch series.</em></h2><dl><dt>FORMAT</dt><dd>Three short films</dd><dt>BRIEF</dt><dd>Make everyday cooking feel possible</dd><dt>STATUS</dt><dd>Creative review</dd></dl><blockquote>“Show the useful part first.”</blockquote><p class="review-line">★★★★★ · Example creative direction</p><p>Review the hook, the story and the final frame before approving a deliverable.</p></div></section>`);
 const pages=['BRIEF','SHORTLIST','DELIVERABLE'];let page=0;const writing=document.querySelector('#canvas-writing');let notes=['','',''];try{const saved=JSON.parse(localStorage.getItem('loopy-canvas-v1'));if(Array.isArray(saved)&&saved.length===3)notes=saved;}catch{}
 function show(){writing.value=notes[page];document.querySelector('.canvas-paper .section-kicker').textContent=`0${page+1} / 03 · ${pages[page]}`;writing.setAttribute('aria-label',pages[page]+' notes');document.querySelector('.canvas-paper h3').textContent=['Your next campaign','People who fit','Make it worth sharing'][page];}
 writing.addEventListener('input',()=>{notes[page]=writing.value;try{localStorage.setItem('loopy-canvas-v1',JSON.stringify(notes));document.querySelector('.canvas-status').textContent='Saved on this device.';}catch{document.querySelector('.canvas-status').textContent='Storage unavailable. Keep a copy before leaving.';}});
 document.querySelector('.page-prev').onclick=()=>{page=(page+2)%3;show();};document.querySelector('.page-next').onclick=()=>{page=(page+1)%3;show();};show();
 for(const slider of document.querySelectorAll('[data-shot]'))slider.addEventListener('input',()=>{const zoom=document.querySelector('[data-shot="zoom"]').value/100,angle=document.querySelector('[data-shot="angle"]').value;document.querySelector('.stage-film video').style.transform=`scale(${zoom}) rotate(${angle}deg)`;document.querySelector('.shot-code').textContent=`scale(${zoom.toFixed(2)}) rotate(${angle}deg)`;});
 const field=document.querySelector('.silver-field');field.addEventListener('pointermove',e=>{if(motionPreference?.matches)return;for(const cell of field.children){const r=cell.getBoundingClientRect(),dx=r.x+r.width/2-e.clientX,dy=r.y+r.height/2-e.clientY,d=Math.hypot(dx,dy);cell.style.transform=d<100?`translate(${dx*.25}px,${dy*.25}px)`:'';}});field.addEventListener('pointerleave',()=>{for(const c of field.children)c.style.transform='';});
 if(typeof IntersectionObserver!=='undefined'&&!motionPreference?.matches){const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.add('revealed');observer.unobserve(entry.target);}}),{threshold:.08});for(const section of document.querySelectorAll('.landing-section')){section.classList.add('reveal-section');observer.observe(section);}}
 for(const card of document.querySelectorAll('.workflow-card')){
 const portrait=card.querySelector('.feature-character');if(portrait){const frame=document.createElement('div');frame.className='living-portrait';portrait.before(frame);frame.append(portrait);}
 const flip=(value)=>{card.classList.toggle('is-flipped',value);for(const face of card.querySelectorAll('.flip-card-face')){const hidden=face.classList.contains('flip-card-front')?value:!value;face.inert=hidden;face.setAttribute('aria-hidden',String(hidden));}for(const button of card.querySelectorAll('.flip-card-toggle'))button.setAttribute('aria-pressed',String(value));};
 card.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'){card.dataset.hoverFlip='true';flip(true);}});
 card.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'&&card.dataset.hoverFlip){delete card.dataset.hoverFlip;if(!card.contains(document.activeElement))flip(false);}});
 card.addEventListener('focusout',()=>{queueMicrotask(()=>{if(!card.matches(':hover')&&!card.contains(document.activeElement))flip(false);});});
 }
}
