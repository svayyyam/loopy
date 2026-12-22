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

// One six-second video packs four lanes of ten shots. Read them as a single
// sequence, using one decoder and one clock for both windows onto the film.
const shotHeight=144, wideShot=248, laneCount=4;
const laneWidths=[wideShot,wideShot,104,wideShot,wideShot,wideShot,wideShot,104,wideShot,wideShot];
const laneWidth=laneWidths.reduce((sum,width)=>sum+width,0);
const filmLength=laneWidth*laneCount;

customElements.define('loopy-film',class extends HTMLElement {
 connectedCallback(){
  if(!window.IntersectionObserver)return;
  this.video=this.querySelector('video');
  this.poster=this.querySelector('img');
  this.rows=[...this.querySelectorAll('canvas')];
  this.distance=0;
  this.observer=new IntersectionObserver(([entry])=>{
   this.visible=entry.isIntersecting;
   this.update();
  });
  this.observer.observe(this);
  this.resize=new ResizeObserver(this.layout);
  this.resize.observe(this.rows[0]);
  this.poster.onload=this.paint;
  motionPreference?.addEventListener('change',this.update);
  document.addEventListener('visibilitychange',this.update);
 }
 layout=()=>{
  const {width,height}=this.rows[0].getBoundingClientRect();
  if(!height||!width)return;
  const density=Math.min(devicePixelRatio,2);
  for(const canvas of this.rows){
   canvas.width=Math.round(width*density);
   canvas.height=Math.round(height*density);
  }
  // Leave a full wide shot between the two windows, even on ultrawide screens.
  this.span=Math.min(width*shotHeight/height,filmLength/2-wideShot);
  this.paint();
 };
 paint=()=>{
  const source=this.video.readyState>=2?this.video:this.poster;
  if(!this.span||(!source.videoWidth&&!source.naturalWidth))return;
  const scale=this.rows[0].width/this.span;
  const offsetY=(this.rows[0].height-shotHeight*scale)/2;
  this.rows.forEach((canvas,index)=>{
   const ctx=canvas.getContext('2d');
   ctx.setTransform(scale,0,0,scale,0,offsetY);
   ctx.clearRect(0,0,this.span,shotHeight);
   // A shot clears the upper left edge before entering at the lower right.
   const start=(this.distance-index*(this.span+wideShot)+filmLength)%filmLength;
   let x=-(start%laneWidth),lane=Math.floor(start/laneWidth);
   while(x<this.span){
    ctx.save();
    ctx.beginPath();
    let left=x;
    for(const width of laneWidths){
     ctx.roundRect(left+6,offsetY<0?-offsetY/scale:0,width-12,canvas.height/scale,12);
     left+=width;
    }
    ctx.clip();
    ctx.drawImage(source,0,lane*shotHeight,laneWidth,shotHeight,x,0,laneWidth,shotHeight);
    ctx.restore();
    x+=laneWidth;
    lane=(lane+1)%laneCount;
   }
  });
 };
 tick=now=>{
  const elapsed=Math.min(100,now-(this.last??now));
  this.last=now;
  this.distance=(this.distance+elapsed*0.07)%filmLength;
  this.paint();
  this.frame=requestAnimationFrame(this.tick);
 };
 update=()=>{
  cancelAnimationFrame(this.frame);
  this.last=null;
  if(!this.visible||document.hidden||motionPreference?.matches){
   this.video.pause();
   return;
  }
  this.video.muted=true;
  this.video.play().catch(()=>{}); // Continue with the poster if autoplay is blocked.
  this.frame=requestAnimationFrame(this.tick);
 };
 disconnectedCallback(){
  if(this.frame!==undefined)cancelAnimationFrame(this.frame);
  this.observer?.disconnect();
  this.resize?.disconnect();
  motionPreference?.removeEventListener('change',this.update);
  document.removeEventListener('visibilitychange',this.update);
 }
});

let introSeen = false;
function auth() {
 const showIntro = location.hash !== "#workflow" && !introSeen && !motionPreference?.matches;
 introSeen = true;
 app.innerHTML = `<main class="landing desktop-landing${showIntro?' intro-playing':''}" id="top">
 <svg class="filter-defs" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs><filter id="logo-outline" x="-10%" y="-10%" width="120%" height="120%"><feMorphology in="SourceAlpha" operator="dilate" radius="1.3" result="expanded"/><feComposite in="expanded" in2="SourceAlpha" operator="out" result="edge"/><feFlood flood-color="#F2D06B"/><feComposite in2="edge" operator="in"/></filter></defs></svg>
 ${showIntro?`<div class="logo-intro"><div class="intro-grid" aria-hidden="true"></div><div class="intro-lockup" aria-hidden="true"><img class="intro-outline" src="/assets/loopy-wordmark.png" alt=""><img class="intro-fill" src="/assets/loopy-wordmark.png" alt=""><img class="intro-metallic" src="/assets/loopy-wordmark.png" alt=""><i class="registration-mark corner-a"></i><i class="registration-mark corner-b"></i></div><button class="intro-skip" data-action="intro-skip">Skip intro ↗</button></div>`:''}
 <header class="mast">
  <nav aria-label="Main">
   <a href="#workflow">Agents</a><a href="#creators">Creators</a><a href="#canvas">Canvas</a>
   <a class="mast-logo" href="#top" aria-label="Loopy home"><img src="/assets/loopy-wordmark.png" alt="Loopy" width="132"></a>
   <a href="#brands">Brands</a><a href="#guides">Help</a><a class="mast-login" href="#access" data-action="show-login">Log in ↗</a>
  </nav>
 </header>
 <section class="opening" aria-labelledby="hero-title">
  <div class="pitch"><h1 id="hero-title">Good ideas.<br>Better <br><em>company.</em></h1>
  <p>Find brand work, plan your shoot with Spark and track what you earn. Hiring creators? Kin helps you find the right voices for your campaign.</p>
  <a class="go" href="#workflow">Meet your agents <span>↓</span></a></div>
  <div class="reel" id="product">
   <img src="/assets/camera.jpg" alt="A creator in a purple jacket smiling and holding a video camera" fetchpriority="high">
   <svg class="seal" viewBox="0 0 120 120" aria-hidden="true"><defs><path id="rim" d="M60,60m-44,0a44,44 0 1,1 88,0a44,44 0 1,1 -88,0"/></defs><circle cx="60" cy="60" r="59" fill="#F2D06B"/><text font-size="12" letter-spacing="2" fill="#111013"><textPath href="#rim" textLength="274">LOOPY STUDIO • LOOPY STUDIO • </textPath></text><path fill="none" stroke="#111013" stroke-width="5" stroke-linecap="round" d="M34 65Q60 99 86 65M49 40v12m22-12v12"/></svg>
  </div>
 </section>
 <loopy-film>
  <video hidden aria-hidden="true" muted loop playsinline preload="none" src="/assets/creator-strip.mp4?v=40"></video>
  <img hidden alt="" src="/assets/creator-strip.jpg?v=40">
  <canvas class="film-strip" aria-hidden="true"></canvas>
  <div class="ticker"><div>${[0,1,2,3].map(i=>`<span aria-hidden="${!!i}">Pick your gigs ✳　 Plan the shoot ✳　 Shape the edit ✳　 Track your fees ✳　 </span>`).join('')}</div></div>
  <canvas class="film-strip" aria-hidden="true"></canvas>
 </loopy-film>
 <section class="chapter agents" id="workflow">
  <h2>Who’s on <em>your side?</em></h2><p><span class="motion-tip">Tap a portrait to see them work. </span>Flip a card for a first message to try.</p>
  <div class="wire">${[
   ['Spark','Creators','Plan the shoot, time your cuts and write captions that sound like you.','I have a phone, a tea tin and 20 seconds. Plan the shots, cuts and Hinglish captions around the click of the lid.','Try the shot list. Tell Spark which takes worked and ask for a tighter edit.'],
   ['Kin','Brands','Group creators by niche, city and language. See who fits your brief and why.','For our chai launch, group Hindi creators in Jaipur by food and home content. Who fits a sound-led reel?','Check each profile, then edit and approve the invitation.']
  ].map(([name,role,task,prompt,tip])=>`<article class="pass"><div class="turn">
    <div class="face"><agent-stage><button type="button" disabled aria-label="Play ${name} animation"><img src="/assets/${name.toLowerCase()}.jpeg" alt="${name}"></button></agent-stage><small>For ${role}</small><h3>${name}</h3><p>${task}</p><button class="flip">How to ask ${name} ↻</button></div>
    <div class="face reverse" inert><small>In your ${role.slice(0,-1).toLowerCase()} workspace</small><h3>Ask ${name}</h3><blockquote>“${prompt}”</blockquote><p>${tip}</p><button class="go" data-action="get-started" data-role="${role.slice(0,-1).toLowerCase()}">Get started ↗</button><button class="flip">Back to ${name} ↶</button></div>
   </div></article>`).join('')}</div>
 </section>
 <section class="chapter deal" id="creators"><div><small>For creators</small><h2>Your gigs.<br><em>Your call.</em></h2><button class="go" data-action="get-started" data-role="creator">Start with Spark ↗</button></div>
 <div>${[
  [
    "Choose who you work with",
    "Share your profile when you’re ready. Explore brands, send a pitch or respond to an invitation. You decide whether the fee, deadline, revisions and usage rights work for you."
  ],
  [
    "Take Spark on set",
    "Tell Spark what you have on hand, even if it’s just a phone and a kitchen window. Ask for a storyboard, lighting cues, cut points and on-screen captions in your language."
  ],
  [
    "See what you’ve earned",
    "Your dashboard separates fees marked paid from money still due. Check upcoming deliveries and see the performance numbers you’ve logged for your work."
  ],
  [
    "Weekly matches · Planned",
    "Set your minimum fee, languages and open dates. Each week you opt in, we’ll look for briefs that fit and give fresh faces a turn. Skip a deal or pause anytime. Some weeks may have no matches."
  ],
  [
    "Edit with Spark · Planned",
    "Pick your favourite takes. Preview a rough cut with timed subtitles, beat-synced transitions and a choice of effects. Keep, change or undo each edit before exporting."
  ]
].map(([title,copy],i)=>`<details ${i?'':'open'}><summary>0${i+1}　${title}</summary><p>${copy}</p></details>`).join('')}</div></section>
 <section class="chapter notebook" id="canvas">
  <div class="pixels" aria-hidden="true"></div>
  <h2>Try a <em>brief.</em></h2><p>Sketch a campaign in three pages. These notes stay on this device.</p>
  <div class="stacked"><button aria-label="Previous page">←</button>
  <div class="sheet"><img src="/assets/desk.jpg" alt=""><small></small><h3 aria-live="polite"></h3><textarea maxlength="4000"></textarea><output></output></div>
  <button aria-label="Next page">→</button></div>
 </section>
 <section class="chapter production" id="project">
  <div><div class="still"><img src="/assets/brass.jpg" alt="Hammered brass tea tin on a lavender plinth"></div>
  </div>
  <div><small>Sample campaign  /  Short film</small><h2>The sound<br>of <em>chai.</em></h2>
  <dl><dt>Brief</dt><dd>Make a brass tea tin heard before it’s seen.</dd><dt>Creator</dt><dd>Home storyteller · Hindi · Jaipur</dd><dt>Deliverable</dt><dd>One 20-second reel</dd></dl>
  <small>Sample review notes</small><blockquote>✦ “Keep the click of the lid.”</blockquote><blockquote>✦ “Hold that last shot until the steam clears.”</blockquote></div>
 </section>
 <section class="chapter deal" id="brands"><div><small>For brands</small><h2>Cast for<br><em>your crowd.</em></h2><button class="go" data-action="get-started" data-role="brand">Start with Kin ↗</button></div>
 <div>${[
  [
    "Build a shortlist with Kin",
    "Tell Kin who you want to reach. For a chai launch, try home cooks in Jaipur and Hindi café reviewers. Compare opted-in profiles by category, city and language, then ask why each belongs."
  ],
  [
    "Set terms and review cuts",
    "Approve each invitation. Agree on fees, usage and deadlines together, then leave feedback on each version before signing off."
  ],
  [
    "Follow the campaign",
    "Review agreed work, delivery status, fees and the results creators share. Ask for saves, views or clicks measured over the same time window."
  ],
  [
    "Audience quality · Planned",
    "With creator permission, compare audience geography, follower growth and repeat engagement. See unusual spikes, possible explanations and how much evidence supports each estimate. A spike alone can’t prove fake followers."
  ],
  [
    "Plan a creator mix · Planned",
    "Compare two ways to spend the same budget. See estimated audience overlap, cost per qualified view and which groups each lineup could miss."
  ]
].map(([title,copy],i)=>`<details ${i?'':'open'}><summary>0${i+1}　${title}</summary><p>${copy}</p></details>`).join('')}</div></section>
 <section class="chapter note" id="studio"><img src="/assets/loopy-creator-story.png" alt="A creator filming a brass tea tin"><div><small>A note from the studio</small><h2>To the crew<br><em>of one.</em></h2><p>Some days you’re the writer, the camera operator and the person stacking books to hold the phone.</p><p>We built Loopy to help you find work, figure out the next cut and keep track of who owes you what.</p><strong>P.S. Keep the books. They’re a great tripod.</strong></div></section>
 <section class="guides-section landing-section" id="guides">
  <div class="section-heading"><div><span class="section-kicker">A LITTLE HELP GETTING STARTED</span><h2>Good questions.<br><em>Actual answers.</em></h2></div><p>For the first draft, the first hello, and whatever you make next.</p></div>
  <div class="guide-list">
   <details id="guide-create"><summary><span class="guide-type">FOR CREATORS</span><strong>What should my first post be about?</strong><span class="guide-plus" aria-hidden="true">+</span></summary><div class="guide-body"><p>Choose one person you want to help and one question you can answer from experience. Create a project in Creator studio, add the topic and choose your writing language.</p><p>Ask Spark for a shot list, a script and captions. Describe your footage and ask where to cut or hold a beat. Start an experiment with one change you want to test.</p><a href="#access">Open your creator workspace ↗</a></div></details>
   <details id="guide-collaborate"><summary><span class="guide-type">FOR COLLABORATORS</span><strong>How do we turn a match into a clear agreement?</strong><span class="guide-plus" aria-hidden="true">+</span></summary><div class="guide-body"><p>Publish the profile fields you want others to see. Use Discover to find creators or brands by language, city and category, then send an invitation or application.</p><p>The brand creates a campaign brief and proposes fees, deliverables, usage rights, revisions and a deadline. Both parties accept before content is submitted. Each new version gets its own review.</p><a href="#brands">Explore the campaign workflow ↗</a></div></details>
   <details id="guide-learn"><summary><span class="guide-type">FOR YOUR NEXT MOVE</span><strong>How can I learn from a post without guessing?</strong><span class="guide-plus" aria-hidden="true">+</span></summary><div class="guide-body"><p>Add creator-provided observations to an experiment or agreement. Include the platform, post age, metric definition and whether the distribution was paid or organic.</p><p>Compare similar posts at the same age. Keep missing data marked as missing. Write down one plausible explanation and one thing to try in the next episode.</p><a href="#access">Start an experiment ↗</a></div></details>
  </div>
 </section>
 <section class="faq-section landing-section">
  <h2>A few things<br><em>you might wonder.</em></h2>
  <div class="faq-list">
   <details><summary>Who is Loopy for?<span aria-hidden="true">+</span></summary><p>Creators making their first post or developing a regular series, and brands looking for thoughtful creator partnerships. You can choose a creator or brand workspace when you sign up.</p></details>
   <details><summary>Can I use Loopy before I have an audience?<span aria-hidden="true">+</span></summary><p>Yes. Start with a topic, draft a post and record your first experiment. The creator tools work before you have a brand collaboration or a history of analytics.</p></details>
   <details><summary>What can I try in this version?<span aria-hidden="true">+</span></summary><p>Creators can plan shoots and edits with Spark and track brand fees. Brands can compare public profiles with Kin. Weekly matching, automatic video editing and audience analysis are planned. Both can discover partners, agree terms and review work. Agent chats use the AI connection configured for your workspace. Publishing and payments are handled separately.</p></details>
   <details><summary>Who can see my work?<span aria-hidden="true">+</span></summary><p>Your drafts, private notes and experiment history stay private. You choose whether your public profile appears in discovery. Content and observations attached to an agreement are shared with its two parties.</p></details>
  </div>
 </section>
 <section class="access-section" id="access" aria-labelledby="access-title">
  <div class="access-intro"><span class="section-kicker">LET’S MAKE SOMETHING OF IT</span><h2>Your next idea<br>belongs <em>here.</em></h2><p>Bring the rough draft. The half-formed thought.<br>The thing you’ve been meaning to start.</p><img src="/assets/loopy-wordmark.png" alt="" width="1560" height="624" loading="lazy"></div>
  <div class="auth-panel">${authPanel()}</div>
 </section>
 <footer class="landing-footer"><div class="footer-main"><a href="#top" class="footer-logo" aria-label="Loopy home"><img src="/assets/loopy-wordmark.png" alt="Loopy" width="1560" height="624"></a><p>Create with Spark. Plan campaigns with Kin.</p><nav aria-label="Footer"><a href="#product">Product</a><a href="#brands">For brands</a><a href="#guides">Guides</a><button data-action="intro-replay">Replay intro ↗</button></nav></div><div class="footer-bottom"><span>© ${new Date().getFullYear()} Loopy · Good ideas. Better company.</span><div><a href="https://mixkit.co/free-stock-video/influencer-recording-with-a-camera-34476/" target="_blank" rel="noopener noreferrer">Film by Ruben Velasco</a></div></div></footer>
 </main>`;
 setupStudio();
 if(location.hash === "#workflow") document.querySelector("#workflow").scrollIntoView({behavior:"instant"});
}

const navIcons={
 home:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 projects:'M10 3Q10 12 2 13Q10 13 10 22Q10 13 18 13Q10 12 10 3Z M18 2v6 M15 5h6',
 market:'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0 M16 8l-2.5 5.5L8 16l2.5-5.5z',
 campaigns:'M3 9v6h5l12 5V4L8 9z M8 9v6 M5 15l2 6h3l-2-6',
 analytics:'M4 20V10 M12 20V4 M20 20v-7',
 profile:'M16 7a4 4 0 1 1-8 0a4 4 0 1 1 8 0 M4 21v-2a8 5 0 0 1 16 0v2',
 resources:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10',
 opportunities:'M3 5h18v15H3z M8 5V2h8v3 M3 11h18 M12 10v3'
};
function shell(){
 const creator=user.role==='creator';
 const links=[['home','Overview'],creator?['projects','Creator studio']:['resources','Product kit'],['market','Discover'],
  ...(creator?[['opportunities','Brand matches']]:[]),['campaigns','Campaigns'],['analytics','Observations'],['profile','Your profile']];
 app.innerHTML=`<div class="shell workspace ${view==='home'?'dashboard '+user.role+'-desk':''}">
 <aside class="sidebar"><button class="logo" data-action="navigate" data-id="home" aria-label="Loopy dashboard"><img src="/assets/loopy-wordmark.png" alt="Loopy" width="168" height="67"></button>
 <div class="rail"><div class="workspace-tag">${user.role} workspace</div>
 <button class="menu-toggle" data-action="menu" aria-expanded="false" aria-controls="workspace-links">☰　${links.find(([key])=>key===view)?.[1]||'Menu'} <span>⌄</span></button>
 <nav id="workspace-links" aria-label="Workspace">${links.map(([v,label])=>`<button class="nav ${view===v?'active':''}" ${view===v?'aria-current="page"':''} data-action="navigate" data-id="${v}">
 <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${navIcons[v]}"/></svg>${label}</button>`).join('')}</nav>
 <div class="specialists"><div class="workspace-tag">Your agents</div>
 ${[['spark','Spark',creator?'Content studio':'Product kit'],['kin','Kin',creator?'Brand matches':'Creator search']].map(([key,name,role])=>`
 <button data-action="open-agent" data-agent="${key}" title="Double-click to expand ${name}" aria-controls="agent-panel" aria-pressed="false"><img src="/assets/${key}.jpeg" alt=""><span>${name}<small>${role}</small></span><span aria-hidden="true">↗</span></button>`).join('')}</div>
 <footer><div class="account"><span class="avatar">${esc(user.name.slice(0,1))}</span><div><strong>${esc(user.name)}</strong><button class="link-btn" data-action="logout">Sign out</button></div></div></footer></div></aside>
<main class="main"><div class="topbar"><span>Workspace / ${esc(view==='home'?'Overview':view)}</span><span class="pill">Your creative workspace</span></div><div id="content" class="stack"><div class="loading">Loading your workspace…</div></div><p class="integration">Your drafts, conversations and collaborations in one place</p></main></div>`;}
let stopFlow;
async function render(){stopFlow?.();stopFlow=null;
 const epoch=++renderEpoch;
 if(user)shell();
 window.dispatchEvent(new CustomEvent('loopy-session',{detail:{user,csrf,view,selected}}));
 if(!user)return auth();
 try{const result=await pages[view]();
 if(epoch!==renderEpoch)return;
 const root=document.querySelector('#content');
 root.classList.add('ready');
 root.innerHTML=typeof result==='string'?result:result.html;
 if(typeof result!=='string')result.mount(root);}catch(e){if(epoch===renderEpoch)document.querySelector('#content').innerHTML=`<div class="error">${esc(e.message)}</div>`;}}
async function go(v,id){view=v;selected=id;await render();window.scrollTo(0,0);}
function agentOverview(work){
 const creator=user.role==='creator', name=creator?'Spark':'Kin';
 const first=work[0];
 const shortcut=(label,command,agent=name.toLowerCase(),attach=false)=>`<button type="button" data-action="open-agent" data-specialist="${agent}" data-prompt="${esc(command)}" data-context="${attach&&first?(creator?'project:':'campaign:')+esc(first.id):''}">${label}</button>`;
 return `<section class="assistant-tools" data-flow="${creator?'spark':'kin'}">
   <div class="desk-art" aria-hidden="true"><div><img src="/assets/${name.toLowerCase()}.jpeg" alt=""></div>
   <svg viewBox="0 0 190 164"><path d="M41 108Q5 119 12 132C25 154 180 104 177 79Q176 71 154 76"/><path d="M148 15v30m-15-15h30M25 47v19m-9-10h18"/></svg></div>
   <h2>${creator?'What’s the hook?':'Who fits the brief?'}</h2>
   <form data-form="agent-open" class="form-grid">
    <label><span class="sr-only">Ask ${name}</span><input name="prompt" maxlength="4000" placeholder="${creator?'Give Spark a topic or a messy first line…':'Ask Kin about a campaign or audience…'}"></label>
    ${submit('Ask '+name+' ↗')}
   </form>
   <div class="desk-shortcuts">${creator?
     shortcut('Write like me','/voice ')+shortcut('Shot list','/shoot','spark',true)+'<button type="button" data-action="studio-open">Edit my video</button>'+shortcut('Brand fit','/match','kin'):
     shortcut('Rank creators','/match ','kin',true)+shortcut('Launch plan','/plan','kin',true)+shortcut('Creator kit','/kit','spark',true)}</div>
   <details class="more-starters"><summary>More prompts</summary><div class="actions">${creator
   ? agentButton('Create','Help me draft a hook, script and caption for ')+agentButton('Plan a shoot','Build a timed shot list with lighting and sound cues for ')+agentButton('Plan an edit','Suggest cuts, effects and timed subtitles for these takes: ')+agentButton('Coach','Give me feedback and suggest one thing to try next.')
   : agentButton('Draft a campaign','Help me write a campaign brief.')+agentButton('Find creators','Help me find creators who fit my campaign.')+agentButton('Compare groups','Group opted-in creators by niche and language. Explain each fit and mark missing audience evidence for this campaign: ')}</div></details>
   ${first?`<small class="desk-source">Quick tools use ${esc(first.title)} · Change in chat</small>`:''}
 </section>`;
}
function localDay(date){
 return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}

function dashboardFees(deals,creator){
 const totals=new Map();
 for(const {currency,fee,payment_status} of deals){
   if(!totals.has(currency))totals.set(currency,{paid:0,due:0,disputed:0});
   const key=['unpaid','invoiced'].includes(payment_status)?'due':payment_status;
   totals.get(currency)[key]+=Math.round(fee*100);
 }
 const balances=Array.from(totals,([currency,amount])=>{
   const format=new Intl.NumberFormat('en-IN',{style:'currency',currency,currencyDisplay:'code'});
   const sum=amount.paid+amount.due+amount.disputed;
   const share=sum?Math.round(100*amount.paid/sum):0;
   return `<div class="fee-line">
     <div class="money">${[['Outstanding',amount.due],['Marked paid',amount.paid],['Disputed',amount.disputed]].map(([label,n])=>
       `<div><span>${label}</span><strong>${esc(format.format(n/100))}</strong></div>`).join('')}</div>
     ${sum?`<svg class="pay-ring" viewBox="0 0 100 100" role="img" aria-label="${share}% marked paid"><circle cx="50" cy="50" r="42"/><circle cx="50" cy="50" r="42" pathLength="100" stroke-dasharray="${share} 100" transform="rotate(-90 50 50)"/><text x="50" y="49" text-anchor="middle">${share}%</text><text x="50" y="68" text-anchor="middle" class="ring-label">paid</text></svg>`:''}
   </div>`;
 }).join('');
 return `<article class="tile sunset" data-flow="${creator?'creator-fees':'brand-fees'}">${tileLink(creator?'Brand fees':'Creator fees','campaigns')}
   ${balances||'<strong class="figure">—</strong><p>Fees appear when both sides accept an agreement.</p>'}
   <small>Payment status reported by the brand</small></article>`;
}

function tileLink(label,page){
 return `<h2><button data-action="navigate" data-id="${page}">${label}<span aria-hidden="true">↗</span></button></h2>`;
}

function dashboardResults(metrics,deals){
 const latest=metrics[0];
 const dimensions=['name','unit','platform','surface','distribution','definition','evidence_state','experiment_id','agreement_id','attribution_window'];
 const series=latest?.value!=null?metrics.filter(m=>m.value!=null&&dimensions.every(k=>m[k]===latest[k])).slice(0,12).reverse():[];
 const display=m=>m.value==null?'Missing':esc(m.value.toLocaleString('en-IN',{maximumSignificantDigits:15}))+' '+esc(m.unit);
 const logAction=latest?.experiment_id?button('Log result','metric-experiment',latest.experiment_id,true):
   latest?.agreement_id?button('Log result','metric-agreement',latest.agreement_id,true):'';
 const title=tileLink('Performance','analytics');
 if(series.length<2){
   const stages=[['Accepted',deals],['Submitted',deals.filter(d=>d.latest_submission)],['Approved',deals.filter(d=>d.approval_status==='approved')]];
   return `<article class="tile blush summary" data-flow="performance">${title}
    <div class="summary-grid">${stages.map(([label,group],i)=>`<button data-stage="${i}" aria-expanded="false"><small>${label} ↘</small><strong class="figure">${group.length}</strong><progress max="${deals.length||1}" value="${group.length}"></progress></button>`).join('')}</div>
    ${stages.map(([label,group],i)=>`<div class="stage-list" data-list="${i}" hidden>${group.map(d=>`<button class="work-link" data-action="agreement-open" data-id="${esc(d.id)}"><span>${esc(d.campaign_title)}</span><small>Open ↗</small></button>`).join('')||`<p>No ${label.toLowerCase()} agreements yet.</p>`}</div>`).join('')}
    ${metrics.slice(0,3).map(m=>`<div class="past-result">${esc(m.name)} · ${display(m)} <small>${esc(m.platform)} · ${esc(m.observed_at.slice(0,10))}</small></div>`).join('')||'<p>Log two matching observations to track a trend.</p>'}
    ${logAction||button(user.analytics_consent?'Open observations':'Enable analytics','navigate',user.analytics_consent?'analytics':'profile',true)}
   </article>`;
 }
 const max=Math.max(...series.map(m=>m.value))||1;
 const date=m=>new Date(m.observed_at).toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'UTC'});
 const points=series.map((m,i)=>({x:10+580*i/(series.length-1),y:113-100*m.value/max}));
 const path=points.map(({x,y},i)=>{
   if(!i)return 'M'+x+' '+y;
   const prev=points[i-1],middle=(prev.x+x)/2;
   return `C${middle} ${prev.y} ${middle} ${y} ${x} ${y}`;
 }).join(' ');
 const bars=points.map(({x,y},i)=>`<rect x="${x-8}" y="${y}" width="16" height="${113-y}" rx="5"/>`).join('');
 const values=series.map((m,i)=>`<button type="button" class="probe" data-index="${i}" data-value="${display(m)}" data-date="${date(m)}" aria-label="${date(m)}, ${display(m)}" aria-pressed="${m===latest}">${date(m)}</button>`).join('');
 return `<article class="tile blush performance" data-flow="performance">
  <div class="chart-top">${title}<button class="switch-chart" aria-pressed="false">Bar view</button></div>
  <div class="chart-top"><div><small>${esc([latest.platform,latest.surface,latest.distribution,latest.evidence_state].filter(Boolean).join(' · '))}</small>
    <strong class="result-name">${latest.name.toLowerCase()===latest.unit.toLowerCase()?display(latest):esc(latest.name)+' · '+display(latest)}</strong></div>${logAction}</div>
  <div class="plot">
   <svg class="history-bars" viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden="true">
    <path class="gridlines" d="M10 13H590M10 63H590M10 113H590"/>
    <g class="columns">${bars}</g>
    <g class="curve"><path class="area" d="${path} L590 113H10Z"/><path class="trend" pathLength="1" d="${path}"/></g>
    ${points.map(({x,y},i)=>`<circle cx="${x}" cy="${y}" r="${i===points.length-1?6:3}"/>`).join('')}
   </svg>
   <div class="probes">${values}</div>
  </div>
  <div class="readout"><output>${date(latest)} · ${display(latest)}</output><span>Last ${series.length} observations</span></div>
 </article>`;
}

function wireDashboard(root){
 const stages=root.querySelectorAll('[data-stage]');
 for(const stage of stages)stage.onclick=()=>{
   const expand=stage.getAttribute('aria-expanded')==='false';
   for(const button of stages){
     const open=expand&&button===stage;
     button.setAttribute('aria-expanded',String(open));
     root.querySelector(`[data-list="${button.dataset.stage}"]`).hidden=!open;
   }
 };
 const chart=root.querySelector('.performance');
 if(chart){
   const toggle=chart.querySelector('.switch-chart');
   toggle.onclick=()=>{
     const bars=chart.classList.toggle('show-bars');
     toggle.setAttribute('aria-pressed',String(bars));
     toggle.textContent=bars?'Line view':'Bar view';
   };
   const probes=chart.querySelectorAll('.probe'),dots=chart.querySelectorAll('circle');
   const plot=chart.querySelector('.plot');
   plot.onpointermove=e=>{
     const bounds=chart.querySelector('.probes').getBoundingClientRect();
     const index=Math.round((e.clientX-bounds.left)/bounds.width*(probes.length-1));
     probes[index]?.onclick();
   };
   for(const probe of probes){
     probe.onfocus=probe.onclick=()=>{
       if(probe.getAttribute('aria-pressed')==='true')return;
       probes.forEach((p,i)=>{
         p.setAttribute('aria-pressed',String(p===probe));
         dots[i].setAttribute('r',p===probe?7:3);
       });
       chart.querySelector('output').textContent=probe.dataset.date+' · '+probe.dataset.value;
     };
     probe.onkeydown=e=>{
       if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
       e.preventDefault();
       probes[Number(probe.dataset.index)+(e.key==='ArrowRight'?1:-1)]?.focus();
     };
   }
 }
}

// One clock for the visible cards. Small canvases keep the flowing colour
// fields separate from charts, copy and controls.
function flowDashboard(root){
 if(!window.IntersectionObserver||!motionPreference)return;
 const palettes={
   spark:['#f5e4a5','#fff4c9','#ebbe49'],
   kin:['#ebd7f5','#faf0ff','#c1a0e3'],
   performance:['#ffac82','#fff0a6','#ff8392'],
   'creator-fees':['#d4e69f','#f7fbc9','#92c9a5'],
   'brand-fees':['#e4dbef','#f8f1ff','#bda5dd'],
   deliveries:['#c1b2fa','#edeaff','#a58cfd'],
   reviews:['#ffe1df','#fff0e3','#efadaf'],
   projects:['#f1eade','#fffdf7','#e4d4b6'],
   campaigns:['#fefdf9','#ffffff','#e1dcd2'],
   planner:['#fffdfa','#ffffff','#ebe4da']
 };
 const cards=new Map(),visible=new Set();
 let frame=0,last=0;
 function paint(now){
   frame=0;
   if(now-last>=40){
     last=now;
     for(const {canvas,ctx,palette,phase,pointer} of visible){
       const {width,height}=canvas;
       const t=now/2200+phase;
       ctx.fillStyle=palette[0];
       ctx.fillRect(0,0,width,height);
       ctx.save();
       ctx.scale(width,height);
       const x=pointer?.x??.36+.24*Math.sin(t);
       const y=pointer?.y??.48+.22*Math.cos(t*.8);
       for(const [index,px,py] of [[2,1-x,.54+.24*Math.sin(t+.8)],[1,x,y]]){
         const gradient=ctx.createRadialGradient(px,py,0,px,py,.72);
         gradient.addColorStop(0,palette[index]);
         gradient.addColorStop(1,palette[index]+'00');
         ctx.fillStyle=gradient;
         ctx.fillRect(0,0,1,1);
       }
       ctx.restore();
     }
   }
   sync();
 }
 function sync(){
   if(visible.size&&!document.hidden&&!motionPreference.matches){
     if(!frame)frame=requestAnimationFrame(paint);
   }else{
     cancelAnimationFrame(frame);
     frame=0;
   }
 }
 const observer=new IntersectionObserver(entries=>{
   for(const {target,isIntersecting} of entries){
     const card=cards.get(target);
     if(isIntersecting)visible.add(card);
     else visible.delete(card);
   }
   sync();
 });
 for(const [phase,tile] of [...root.querySelectorAll('[data-flow]')].entries()){
   const canvas=document.createElement('canvas');
   canvas.width=128;
   canvas.height=60;
   canvas.className='card-flow';
   canvas.setAttribute('aria-hidden','true');
   const ctx=canvas.getContext('2d',{alpha:false});
   if(!ctx)continue;
   const card={canvas,ctx,palette:palettes[tile.dataset.flow],phase:phase*1.74};
   const [base,light,deep]=card.palette;
   tile.style.setProperty('--card-rest',`linear-gradient(125deg,${light},${base} 60%,${deep})`);
   ctx.fillStyle=base;
   ctx.fillRect(0,0,128,60);
   tile.prepend(canvas);
   cards.set(tile,card);
   observer.observe(tile);
   tile.addEventListener('pointermove',event=>{
     if(event.pointerType!=='mouse'||motionPreference.matches)return;
     const bounds=tile.getBoundingClientRect();
     card.pointer={x:(event.clientX-bounds.left)/bounds.width,y:(event.clientY-bounds.top)/bounds.height};
   });
   tile.addEventListener('pointerleave',()=>{card.pointer=null;});
 }
 motionPreference.addEventListener('change',sync);
 document.addEventListener('visibilitychange',sync);
 return ()=>{
   observer.disconnect();
   cancelAnimationFrame(frame);
   motionPreference.removeEventListener('change',sync);
   document.removeEventListener('visibilitychange',sync);
 };
}

function creatorPins(rows){
 return `<section class="creator-pins" data-flow="projects">
  <header>${tileLink('Your projects','projects')}
   ${rows.length?'<input type="search" aria-label="Search projects" placeholder="Search projects">':''}
  </header>
  ${rows.length?`<div class="pin-strip">${rows.map(r=>`<button data-action="project-open" data-id="${esc(r.id)}">
    <span>${esc(r.title)}</span><small>${esc(r.language)}</small><b aria-hidden="true">↗</b>
  </button>`).join('')}</div>`:'<p>Start with a topic, then draft a hook and script.</p>'}
  <small class="pin-feedback" aria-live="polite"></small>
  ${button('New project','navigate','projects',true)}
 </section>`;
}

function wireCreator(root){
 const search=root.querySelector('.creator-pins input');
 if(search)search.oninput=()=>{
   const pins=root.querySelectorAll('.pin-strip [data-action="project-open"]');
   let count=0;
   for(const pin of pins){
     pin.hidden=!pin.textContent.toLowerCase().includes(search.value.trim().toLowerCase());
     if(!pin.hidden)count++;
   }
   root.querySelector('.pin-feedback').textContent=search.value?count+' matching projects':'';
 };
 const filters=root.querySelectorAll('[data-queue]');
 for(const button of filters)button.onclick=()=>{
   for(const other of filters){
     other.setAttribute('aria-pressed',String(other===button));
     root.querySelector('[data-queue-list="'+other.dataset.queue+'"]').hidden=button!==other;
   }
 };

}

function dashboardWork(rows,creator){
 if(creator)return creatorPins(rows);
 return `<article class="tile sage" data-flow="campaigns">${tileLink(creator?'Your projects':'Your campaigns',creator?'projects':'campaigns')}
  <strong class="figure">${rows.length}</strong>
  ${rows.map(r=>`<button class="work-link" data-action="${creator?'project-open':'report'}" data-id="${esc(r.id)}"><span>${esc(r.title)}</span><small>${creator?'Open':'Report'} ↗</small></button>`).join('') ||
  `<p>${creator?'Start with a topic, then draft a hook and script.':'Save a brief to start inviting creators.'}</p>${button(creator?'Start a project':'Plan a campaign','navigate',creator?'projects':'campaigns',true)}`}
 </article>`;
}

function dashboardQueue(deals,creator){
 const revisions=deals.filter(a=>a.approval_status==='changes_requested');
 const reviews=deals.filter(a=>a.latest_submission&&a.approval_status==='pending');
 const delivery=deals.filter(a=>!a.latest_submission?.delivery_url);
 const focus=creator?delivery:reviews;
 const groups=creator?[['To deliver',delivery],['In review',reviews],['Revisions',revisions]]:
   [['To review',reviews],['Revisions',revisions],['Approved',deals.filter(a=>a.approval_status==='approved')]];
 if(creator)return `<article class="tile iris" data-flow="deliveries">${tileLink('Deliveries','campaigns')}
   <div class="queue-filters">${groups.map(([name,list],i)=>`<button data-queue="${i}" aria-pressed="${!i}">${name} · ${list.length}<progress aria-label="${name} out of accepted agreements" value="${list.length}" max="${deals.length||1}"></progress></button>`).join('')}</div>
   ${groups.map(([name,list],i)=>`<div class="queue-items" data-queue-list="${i}" ${i?'hidden':''}>
     ${list.map(a=>`<button class="work-link" data-action="agreement-open" data-id="${esc(a.id)}"><span>${esc(a.campaign_title)}</span><small>${new Date(a.deadline).toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'UTC'})} ↗</small></button>`).join('')||'<p>No work in this group.</p>'}
   </div>`).join('')}</article>`;
 return `<article class="tile iris" data-flow="reviews">${tileLink(creator?'Deliveries':'Reviews','campaigns')}
   <strong class="figure">${focus.length}</strong>
   <div class="queue-counts">${groups.map(([name,list])=>`<span>${name} · ${list.length}<progress value="${list.length}" max="${deals.length||1}"></progress></span>`).join('')}</div>
   ${focus.length?`<button class="work-link" data-action="agreement-open" data-id="${esc(focus[0].id)}"><span>${esc(focus[0].campaign_title)}</span><small>Due ${new Date(focus[0].deadline).toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'UTC'})} ↗</small></button>`:
   `<p>${creator?'No outstanding deliveries.':'No submissions awaiting review.'}</p>`}
 </article>`;
}

function scheduleItems(agreements,campaigns,creator){
 const items=[];
 for(const a of agreements){
   const accepted=a.creator_accepted&&a.brand_accepted;
   const submitted=a.latest_submission;
   let task;
   if(!accepted)task=a[creator?'creator_accepted':'brand_accepted']?'Awaiting acceptance':'Review terms';
   else if(a.approval_status==='changes_requested')task=creator?'Revise draft':'Awaiting revision';
   else if(submitted&&a.approval_status==='pending')task=creator?'In review':'Review submission';
   else if(!submitted?.delivery_url)task=creator?'Deliver work':'Awaiting delivery';
   else continue;
   items.push({day:a.deadline.slice(0,10),title:a.campaign_title,task,id:a.id,action:'agreement-open'});
 }
 if(!creator)for(const c of campaigns)items.push({day:c.deadline.slice(0,10),title:c.title,task:'Campaign deadline',id:c.id,action:'report'});
 return items.sort((a,b)=>a.day.localeCompare(b.day));
}

function calendar(items,month,selectedDay=''){
 const today=localDay(new Date());
 const year=month.getFullYear(),index=month.getMonth();
 const days=new Date(year,index+1,0).getDate();
 const label=month.toLocaleDateString('en-IN',{month:'long',year:'numeric'});
 const prefix=localDay(month).slice(0,7);
 const rows=items.filter(item=>selectedDay?item.day===selectedDay:item.day.startsWith(prefix));
 const counts=new Map();
 for(const {day} of items)counts.set(day,(counts.get(day)||0)+1);
 const dates=Array.from({length:days},(_,i)=>{
   const day=prefix+'-'+String(i+1).padStart(2,'0');
   const count=counts.get(day)||0;
   return `<button type="button" data-day="${day}" aria-label="${i+1} ${label}, ${count} deadline${count===1?'':'s'}" aria-pressed="${selectedDay===day}" ${day===today?'aria-current="date"':''} class="${count?'has-work':''}">${i+1}</button>`;
 }).join('');
 return `<div class="calendar-heading"><button data-month="-1" aria-label="Previous month">←</button><strong aria-live="polite">${label}</strong><button data-month="1" aria-label="Next month">→</button></div>
   <div class="dates">${['Mo','Tu','We','Th','Fr','Sa','Su'].map(d=>`<small>${d}</small>`).join('')}${'<span></span>'.repeat((month.getDay()+6)%7)}${dates}</div>
   <div class="agenda-heading"><h2>${selectedDay?Number(selectedDay.slice(-2))+' '+month.toLocaleDateString('en-IN',{month:'short'}):'Deadlines'}</h2>
   <button data-month="0">Today</button>${selectedDay?'<button data-all-days>Full month</button>':''}</div>
   <div class="agenda" aria-live="polite">${rows.map(item=>`<button data-action="${item.action}" data-id="${esc(item.id)}">
    <b>${item.day.slice(8)}</b><span>${esc(item.title)}<small>${esc(item.task)}${item.day<today?' · Past due date':''}</small></span>↗</button>`).join('')||
    `<p>No deadlines ${selectedDay?'on this day':'this month'}.</p>`}</div>`;
}

function bindSchedule(root,items){
 const panel=root.querySelector('.schedule');
 const today=new Date();
 let month=new Date(today.getFullYear(),today.getMonth(),1),day='';
 panel.innerHTML=calendar(items,month);
 panel.onclick=e=>{
   const b=e.target.closest('[data-month],[data-day],[data-all-days]');
   if(!b)return;
   const offset=b.dataset.month;
   if(offset!==undefined)month=offset==='0'?new Date(today.getFullYear(),today.getMonth(),1):new Date(month.getFullYear(),month.getMonth()+Number(offset),1);
   day=offset==='0'?localDay(today):b.dataset.day===day?'':b.dataset.day||'';
   panel.innerHTML=calendar(items,month,day);
   panel.querySelector(offset!==undefined?`[data-month="${offset}"]`:b.dataset.day?`[data-day="${b.dataset.day}"]`:'[data-month="0"]').focus({preventScroll:true});
 };
}

async function overview(){
 const creator=user.role==='creator';
 const [work,agreements,metrics]=await Promise.all([api(creator?'/projects':'/campaigns'),api('/agreements'),api('/metrics')]);
 const deals=agreements.filter(a=>a.creator_accepted&&a.brand_accepted).sort((a,b)=>a.deadline.localeCompare(b.deadline));
 const items=scheduleItems(agreements,work,creator);
 const html=`<div class="overview ${creator?'creator':'brand'}-overview">
  <header class="welcome"><div><small>${new Date().toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long'})}</small><h1>Good to see you, <em>${esc(user.name.split(' ')[0])}.</em></h1></div>
  <div class="desk-controls">${button(creator?'+ New project' :'+ New campaign','navigate',creator?'projects':'campaigns')}</div></header>
  <div class="desk"><div class="desk-main">${agentOverview(work)}<div class="tiles">
   ${dashboardResults(metrics,deals)}
   ${dashboardFees(deals,creator)}${dashboardQueue(deals,creator)}
   ${dashboardWork(work,creator)}
  </div></div>
  <aside class="planner" data-flow="planner" aria-label="Deadline planner"><div class="schedule"></div>
  ${button(creator?'Find brands ↗':'Find creators ↗','navigate',creator?'opportunities':'market')}</aside></div>
 </div>`;
 return {html,mount:root=>{bindSchedule(root,items);wireDashboard(root);if(creator)wireCreator(root);stopFlow=flowDashboard(root);}};
}

const pages={
home:overview,
async opportunities(){
 const rows=await api('/opportunities');
 return heading('KIN · DISCOVERY','Brand matches','Public brands ranked by shared category, city and language. Campaigns appear when a brand lists them.')+
 `<div class="actions">${button('Edit matching profile','navigate','profile',true)}<button class="btn" data-action="open-agent" data-specialist="kin" data-prompt="Compare my brand matches and open campaigns.">Ask Kin ↗</button></div>
 <div class="grid">${rows.map(p=>`<article class="card match-card">
 <div class="row"><span class="avatar">${esc(p.name[0])}</span><h2>${esc(p.name)}</h2></div>
 <p>${esc([p.category,p.city,p.language].filter(Boolean).join(' · '))}</p><p>${esc(p.bio)}</p>
 ${p.matches.length?`<span class="pill">Shared ${p.matches.join(' · ')}</span>`:''}
 ${(p.listings.length?p.listings:[null]).map(c=>`<section class="listing">
 ${c?`<h3>${esc(c.title)}</h3><small>Due ${fmt(c.deadline)}</small><p>${esc(c.listing)}</p>`:'<p>No open campaigns. You can introduce yourself directly.</p>'}
 <details><summary>${c?'Pitch this campaign':'Contact brand'} ↗</summary>
 <form data-form="interest" data-id="${esc(p.id)}"><label>Message to ${esc(p.name)}<textarea required maxlength="2000" name="message">Hi ${esc(p.name)}, I’d love to ${c?'work on '+esc(c.title):'collaborate with you'}. My idea is </textarea></label>
 <div class="actions"><button type="submit" class="btn">Send pitch</button><button class="btn secondary" type="button" data-action="open-agent" data-specialist="kin" data-prompt="Draft a pitch to ${esc(p.name)}${c?' for '+esc(c.title):''}.">Draft with Kin</button></div></form></details></section>`).join('')}</article>`).join('')||empty('No public brands yet','When brands opt in, Kin will show them here.')}</div>`;
},
async resources(){
 return heading('SPARK · PRODUCT KIT','Creator resources','Turn product details into an editable shoot plan and caption. Download your kit before leaving this page.')+
 `<div class="kit-grid"><form class="card stack" data-form="resource-build"><h2>Product details</h2>
 ${field('product','Product name','','text','required maxlength="120"')}
 <label>Approved talking points<textarea name="facts" maxlength="1000" required placeholder="What can a creator say about this product?"></textarea></label>
 ${field('demo','Action to demonstrate','','text','required maxlength="240" placeholder="Brew one spoonful in hot water"')}
 ${field('cta','Call to action','','text','required maxlength="200"')}
 ${area('links','Approved photo, video or logo links')}${area('limits','Restrictions and disclosure wording')}
 ${submit('Generate kit ↗')}</form>
 <form class="card stack kit-output" data-form="kit"><h2>Creator handout</h2>
 <label>Review before sharing<textarea required name="resources" placeholder="Your shot list, approved copy and asset links will appear here."></textarea></label>
 <div class="actions"><button type="submit" class="btn">Download .txt</button><button type="button" class="btn secondary" data-action="polish">Refine with Spark</button></div></form></div>`;
},

async projects(){const rows=await api('/projects');return heading('CREATOR STUDIO','Small idea. Next chapter.','Shape your content and keep every experiment together.')+`<section class="card"><h2>Create a project</h2><form data-form="project" class="form-grid">${field('title','Project name','','text','required maxlength="150"')}${field('topic','Topic / audience promise','','text','required maxlength="300"')}${select('language','Writing language',langs,user.language)}<details data-project-fields class="full"><summary>Optional draft</summary>${area('hook','Opening hook')}${area('script','Script')}${area('caption','Caption')}</details>${submit('Create project ↗')}</form></section><div class="section-head"><h2>Your projects</h2><span class="muted">${rows.length} saved</span></div><div class="grid">${rows.map(p=>`<article class="card"><span class="pill">${esc(p.language)}</span><h3 class="space-top">${esc(p.title)}</h3><p>${esc(p.topic)}</p><p class="hint">Updated ${fmt(p.updated_at)}</p>${button('Open workspace ↗','project-open',p.id,true)}</article>`).join('')||empty('Your next idea lives here','Create a project to start a script and a meaningful experiment.')}</div>`;},
async project(){const projects=await api('/projects'),p=projects.find(p=>p.id===selected);if(!p)throw new Error('Project not found');const [runs,experiments]=await Promise.all([api(`/projects/${p.id}/workflow`),api(`/projects/${p.id}/experiments`)]);const output=runs[0]?JSON.parse(runs[0].output):null;return `<div>${button('← All projects','navigate','projects',true)}</div>`+heading('YOUR CREATOR WORKSPACE',p.title,'Draft in your own voice. Save before asking for fresh editorial feedback.')+`<div class="split"><section class="card"><h2>The draft</h2><form data-form="project-save" data-id="${p.id}" class="form-grid">${field('title','Project name',p.title,'text','required')}${select('language','Writing language',langs,p.language)}<div class="full">${field('topic','Topic / audience promise',p.topic,'text','required')}</div><div class="full">${area('hook','Opening hook',p.hook)}</div><div class="full">${area('script','Script',p.script)}</div><div class="full">${area('caption','Caption',p.caption)}</div>${submit('Save draft')}</form><div class="actions">${agentButton('Create with Spark')}${agentButton('Get feedback','Review this project draft and suggest one improvement.')}${button('Generate local ideas + feedback','workflow',p.id,true)}</div></section><section class="card"><span class="pill">SPARK · EDITORIAL PARTNER</span><h2 class="space-top">Another way in.</h2>${output?`<p class="hint">Saved ${fmt(runs[0].created_at)} · ${runs.length} persisted runs</p>${output.ideas.map(i=>`<p>✧ ${esc(i)}</p>`).join('')}<details><summary>Suggested script & caption</summary><p class="text-block">${esc(output.suggested_script)}</p><p>${esc(output.suggested_caption)}</p><p class="hint">Copy and adapt into your draft.</p></details>${output.feedback.map(s=>`<div class="score"><strong>${s.score}<span class="hint">/5</span></strong><div><h3>${esc(s.criterion)}</h3><p>${esc(s.reason)}</p></div></div>`).join('')}<p class="hint">${esc(output.limitation)}</p>`:empty('A fresh perspective','Save a hook, then generate editable local ideas and explained feedback.')}<div class="notice">Template-based editorial feedback, not an AI model or a probability of virality. Human review is essential, especially for Hindi phrasing.</div></section></div><section class="card"><h2>Plan or log an experiment</h2><form data-form="experiment" data-id="${p.id}" class="form-grid">${area('hypothesis','What do you expect and why?')}${area('change_tested','One change you are testing')}${select('prior_id','Builds on an earlier experiment',[['','First experiment'],...experiments.map(e=>[e.id,e.change_tested.slice(0,70)])])}${select('platform','Platform',['Instagram','YouTube','Other'])}${field('surface','Surface','Reel','text','required')}${select('distribution','Distribution',['organic','paid','unknown'])}${field('published_at','Published at (optional)','','datetime-local')}${field('post_url','Post link (manual posting)','','url')}${field('voice_rating','Sounds like me (1–5, optional)','','number','min="1" max="5"')}${field('creator_minutes','Creator minutes (optional)','','number','min="0"')}${field('operator_minutes','Operator minutes (optional)','','number','min="0"')}${submit('Save experiment')}</form></section><section class="card"><h2>Experiment history</h2>${experiments.map(e=>`<details><summary>${esc(e.change_tested)} · ${e.published_at?'Published':'Planned'}</summary><p>${esc(e.hypothesis)}</p><p class="hint">${esc(e.platform)} / ${esc(e.surface)} / ${esc(e.distribution)} · Voice: ${e.voice_rating??'missing'} / 5</p>${e.post_url?`<a href="${esc(e.post_url)}" target="_blank" rel="noopener noreferrer">Open post ↗</a>`:''}<p class="hint">${e.prior_id?'Linked to previous learning':'First experiment'}</p><div class="actions">${button('Update publication / results','experiment-edit',e.id,true)}${button('Add observation','metric-experiment',e.id,true)}</div></details>`).join('')||empty('Start with one change','Keep planned work and actual published results distinct.')}</section>`;},
async market(){const templates=user.role==='creator'?`<section class="card"><span class="eyebrow">SPARK · YOUR FOOTAGE</span><h2>Start with a template</h2><div class="take-presets">
 ${[['story','Field notes','An editorial hook with a hand-drawn line'],['studio','On record','A sliding nameplate for interviews'],['kinetic','Beat type','Punchy type for fast tips']].map(([key,title,hint])=>`<button data-action="take-new" data-id="${key}"><strong>${title}</strong><span>${hint} ↗</span></button>`).join('')}
 </div></section>`:'';const [rows,interests]=await Promise.all([api('/discovery'),api('/interests')]);return heading('TWO-WAY DISCOVERY','Good work starts with fit.','Find creators and brands who chose to share their profiles. Private histories stay private.')+templates+`<form data-form="filter" class="toolbar">${select('role','Role',[['','All'],['creator','Creators'],['brand','Brands']])}${field('city','City')}${field('category','Category')}${select('language','Language',[['','All'],...langs])}<button class="btn">Filter</button></form><div id="profiles" class="grid">${profileCards(rows)}</div><section class="card"><h2>Applications & invitations</h2>${interests.map(i=>`<details open><summary>${esc(i.sender_name)} → ${esc(i.recipient_name)} · ${esc(i.kind)} ${status(i.status)}</summary><p>${esc(i.message)}</p>${i.recipient===user.id&&i.status==='pending'?`<div class="actions">${i.agreement_id?button('Review offer','agreement-open',i.agreement_id):button('Accept interest','interest-accept',i.id)}${button('Decline','interest-decline',i.id,true)}</div>`:''}</details>`).join('')||empty('Make the first move','An accepted interest starts a conversation. Commercial work needs a separate agreement.')}</section>`;},
async campaigns(){const [cs,aa,profiles]=await Promise.all([api('/campaigns'),api('/agreements'),api('/collaborators')]);return heading('CAMPAIGN WORKSPACE','From a brief to better work.','Clear terms, versioned reviews and observations that keep the next round grounded.')+(user.role==='brand'?`<section class="card"><h2>Plan a campaign</h2><form data-form="campaign" class="form-grid">${field('title','Campaign name','','text','required')}${field('deadline','Deadline','','date','required')}${area('brief','Brief: audience, message, disclosure & constraints')}${area('goal','Goal and how you will measure it')}${field('budget','Planning budget (INR)','','number','required min="0" step="0.01"')}${submit('Save campaign brief')}</form><div class="actions">${agentButton('Plan with Kin')}</div></section>`:'')+`<div class="grid">${cs.map(c=>`<article class="card"><span class="eyebrow">CAMPAIGN</span><h3 class="space-top">${esc(c.title)}</h3><p>${esc(c.brief)}</p><p class="hint">Goal: ${esc(c.goal)}</p><p class="hint">Due ${fmt(c.deadline)}${c.budget!==undefined?' · Planning budget ₹'+esc(c.budget):''}</p>${user.role==='brand'?button('Open report','report',c.id,true)+`<details class="listing"><summary>${c.listing?'Edit public listing':'List for creators'}</summary>
 <p>With a public brand profile, creators can see the title, deadline and summary until the deadline. Your brief and budget stay private. Clear the summary to unlist.</p>
 <form data-form="listing" data-id="${esc(c.id)}"><label>Public summary<textarea name="listing" maxlength="600">${esc(c.listing)}</textarea></label>${submit('Save listing')}</form></details>`:''}</article>`).join('')||empty('Room for your next collaboration',user.role==='brand'?'Create a brief, then propose terms to a creator.':'Campaigns appear when a brand proposes an agreement to you.')}</div>`+(user.role==='brand'&&cs.length?`<section class="card"><h2>Propose an agreement</h2><p class="muted">Both parties must accept these fixed terms before content can be submitted. New terms need a new campaign agreement.</p><form data-form="agreement" class="form-grid">${select('campaign_id','Campaign',cs.map(c=>[c.id,c.title]))}${select('creator','Creator',profiles.map(p=>[p.id,p.name]))}${field('fee','Creator fee','','number','required min="0" step="0.01"')}${select('currency','Currency',['INR','USD','EUR','GBP'])}${area('deliverables','Deliverables')}${area('rights','Usage rights, duration & disclosure')}${field('revisions','Included revisions','1','number','required min="0" max="100"')}${field('deadline','Delivery deadline','','date','required')}${submit('Propose terms')}</form></section>`:'')+`<section><div class="section-head"><h2>Agreements & content</h2></div><div class="grid">${aa.map(a=>`<article class="card"><h3>${esc(a.campaign_title)}</h3>${status(a.approval_status)}<p>${esc(a.deliverables)}</p><p>${a.fee} ${esc(a.currency)} · Payment ${esc(a.payment_status)}</p><p class="hint">${a.brand_accepted?'✓':'○'} Brand accepted · ${a.creator_accepted?'✓':'○'} Creator accepted</p>${button('Open agreement ↗','agreement-open',a.id,true)}</article>`).join('')||empty('No agreements yet','Content approval and payment tracking each have their own status.')}</div></section>`;},
async agreement(){const a=await api('/agreements/'+selected),s=a.latest_submission;
 const fixed=a.invitation, creator=user.role==='creator',active=a.brand_accepted&&a.creator_accepted;
 const cuts=fixed&&creator&&active?(await api('/reels')).flatMap(r=>r.jobs.filter(j=>j.exported&&r.approved===j.version&&!a.versions.some(v=>v.reel_job===j.id)).map(j=>[j.id,r.title+' · v'+j.version+' · '+j.caption+' · '+j.id.slice(0,6)])):[];
 const video=v=>v.reel_job?`<video controls playsinline preload="metadata" style="width:100%;max-height:420px" src="/api/submissions/${v.id}/video"></video><small>Submitted cut · ${esc(v.reel_job.slice(0,8))}</small>`:'';
 const guidance=!fixed&&a.brand_accepted&&a.creator_accepted?await api('/agreements/'+selected+'/guidance'):null;return `<div>${button('← Campaigns','navigate','campaigns',true)}</div>`+heading('SHARED AGREEMENT',a.campaign_title,'Terms are fixed. A new submission version always needs a new review.')+`<div class="grid two"><section class="card"><h2>The agreement</h2>${fixed?`<p class="notice">Fixed scope v${a.plan_version} · ${esc(a.invite.status)}</p><p>${esc(a.invite.message)}</p>${creator&&active?button('Open brief in Spark','scope',a.id):''}`:''}<p class="text-block">${esc(a.deliverables)}</p><p><strong>${a.fee} ${esc(a.currency)}</strong> · Due ${fmt(a.deadline)} · ${a.revisions} included revisions</p>${guidance?`<section class="guidance-section"><h3>Campaign guidance</h3>${user.role==='brand'?`<form data-form="guidance" data-id="${a.id}">${area('content','Guidance shared with the influencer',guidance.content)}${submit('Share guidance')}</form><div class="actions">${agentButton('Draft guidance with Kin','Draft detailed guidance for this accepted agreement.')}</div>`:`<p class="text-block">${esc(guidance.content||'The brand can share detailed guidance here.')}</p>`}</section>`:''}<h3>Rights & disclosure</h3><p class="text-block">${esc(a.rights)}</p><p>${a.brand_accepted?'✓':'○'} Brand accepted · ${a.creator_accepted?'✓':'○'} Creator accepted</p>${a.invite?.status!=='declined'&&!(user.role==='brand'?a.brand_accepted:a.creator_accepted)?button('Accept these terms','agreement-accept',a.id):''}<div class="notice">Acceptance records scope only. No money is transferred and no content is posted.</div></section><section class="card"><h2>Payment record</h2>${status(a.payment_status)}<p>${esc(a.payment_note||'No payment evidence recorded.')}</p>${user.role==='brand'?`<form data-form="payment" data-id="${a.id}" class="stack">${select('status','Status',['unpaid','invoiced','paid','disputed'],a.payment_status)}${area('note','Evidence reference / notes',a.payment_note)}${submit('Update payment record')}</form>`:''}<p class="hint">Self-reported tracking only. Separate from content approval.</p></section></div><section class="card"><div class="row"><h2>Latest content ${s?'· v'+s.version:''}</h2>${status(a.approval_status)}</div>${s?`<p class="text-block">${esc(s.content)}</p>${video(s)}${s.delivery_url?`<a href="${esc(s.delivery_url)}" target="_blank" rel="noopener noreferrer">Delivery link ↗</a>`:''}<p class="hint">Submitted ${fmt(s.created_at)}</p>${a.latest_review?`<p>Review: ${esc(a.latest_review.note)}</p>`:''}${user.role==='brand'&&(!fixed||!a.latest_review)?`<form data-form="review" data-id="${s.id}" class="stack">${select('decision','Decision',['approved','changes_requested'])}${area('note','Review notes')}${submit('Save review for v'+s.version)}</form>`:''}`:empty('Waiting for a first version','Both parties must accept the agreement before a creator can submit.')}<details><summary>Version and review history (${a.versions.length})</summary>${a.versions.map(v=>`<h3>Version ${v.version} · ${fmt(v.created_at)}</h3><p class="text-block">${esc(v.content)}</p>${video(v)}${a.reviews.filter(r=>r.submission_id===v.id).map(r=>`<p>${status(r.decision)} ${esc(r.note)}</p>`).join('')}`).join('')}</details></section>${creator&&active&&(!fixed||!s||(s.version<=a.revisions&&a.approval_status==='changes_requested'))?`<section class="card"><h2>${s?'Submit a new version':'Submit content'}</h2><form data-form="submission" data-id="${a.id}" class="stack">${area('content','Content / script',s?.content||'')}${fixed?`<input type="hidden" name="base" value="${s?.id||''}">${select('reel_job','Share this exact approved export',[['','Choose an export'],...cuts])}<p>Approve and export in Spark first. Reopen this agreement to refresh the list.</p>`:field('delivery_url','Delivery link (optional)',s?.delivery_url||'','url')}${submit('Submit version '+((s?.version||0)+1))}</form><p class="hint">Submitting edits clears approval for the latest content. Older decisions remain in history. The revision allowance is recorded in the agreement; additional rounds need both parties to resolve scope.</p></section>`:''}<section class="card"><h2>Campaign observations</h2>${button('Import manual observation','metric-agreement',a.id,true)}<div id="agreement-metrics">${metricTable(await api(`/agreements/${a.id}/metrics`))}</div><p class="hint">Only observations explicitly imported to this shared agreement are visible to both parties.</p></section>`;},
async analytics(){const ms=await api('/metrics');return heading('OBSERVATIONS','Evidence before assumptions.','Log creator-provided analytics. Keep missing values missing and paid distribution separate.')+`<section class="card"><h2>Your observation log</h2>${user.role==='creator'?agentButton('Get coaching from Spark','Help me interpret an observation and plan one experiment.'):''}${metricTable(ms,user.role==='creator')}<p class="hint">Add observations from a project experiment or a shared agreement. Imports are one validated observation at a time. No scraping or social connection is used.</p></section><section class="card"><h2>Read each result in context</h2><p>Compare the same platform, surface, post age and distribution. A blank value is not zero. Attributed orders describe your tracking method and window; they do not establish incremental sales.</p></section>`;},
async metric(){return heading('MANUAL ANALYTICS IMPORT','Keep the context with the number.','Paste an observation from creator-provided Insights or your own attribution ledger.')+`<section class="card"><p class="notice">${selected.type==='agreement'?'This observation will be shared with both agreement parties.':'This observation stays private to your creator workspace.'} Enable private analytics storage in your profile first.</p><form data-form="metric" data-id="${selected.id}" data-type="${selected.type}" class="form-grid">${select('platform','Platform',['Instagram','YouTube','Other'])}${field('surface','Surface','Reel','text','required')}${field('name','Metric name','','text','required')}${field('unit','Unit (views, orders, %, INR…)','','text','required')}${area('definition','Exact metric definition')}${area('source','Source reference / creator-provided evidence')}${field('value','Value (blank if missing)','','number','min="0" step="any"')}${field('sample_size','Sample size (if known)','','number','min="0"')}${field('numerator','Numerator (if applicable)','','number','min="0" step="any"')}${field('denominator','Denominator (if applicable)','','number','min="0" step="any"')}${field('observed_at','Observation timestamp','','datetime-local','required')}${field('post_age_hours','Post age in hours (if known)','','number','min="0" step="any"')}${select('distribution','Distribution',['organic','paid','unknown'])}${select('evidence_state','Evidence state',['observed','participant-reported','estimated','missing','unknown','not applicable'])}${area('missing_reason','Missingness reason (required when missing)')}${area('attribution_window','Attribution window, deduplication & returns policy (for sales)')}${submit('Import observation')}</form></section>`;},
async report(){const r=await api(`/campaigns/${selected}/report`);return `<div>${button('← Campaigns','navigate','campaigns',true)} ${button('Download report JSON','report-download',selected,true)}</div>`+heading('CAMPAIGN LEARNING',r.campaign.title,'A record of work and evidence, with no invented performance claims.')+`<div class="grid"><section class="card"><span class="muted">Creators / accepted</span><div class="big">${r.creators} / ${r.accepted}</div></section><section class="card"><span class="muted">Latest versions approved</span><div class="big">${r.approved_latest}</div></section><section class="card"><span class="muted">Delivery links / missing observations</span><div class="big">${r.delivered} / ${r.missing_observations}</div></section></div><section class="card"><h2>Fees & payment tracking</h2>${Object.entries(r.fees).map(([k,v])=>`<p>${v} ${esc(k)} agreed fees</p>`).join('')||'<p>No fees agreed.</p>'}${r.payment_statuses.map(p=>`<p>${status(p.status)} ${esc(p.note)}</p>`).join('')}<div class="notice">${esc(r.caution)}</div></section><section class="card"><h2>Imported evidence</h2>${metricTable(r.metrics)}</section><section class="card"><h2>For the next campaign</h2>${r.recommendations.map(t=>`<p>↗ ${esc(t)}</p>`).join('')}</section>`;},
async profile(){return heading('YOUR PROFILE','Make this space yours.','You control what is public. Your drafts, analytics and private notes are never part of discovery.')+`<section class="card"><form data-form="profile" class="form-grid">${field('name','Display name',user.name,'text','required')}${select('language','Preferred writing language',langs,user.language)}${field('category','Category',user.category)}${field('city','City',user.city)}${area('bio','Public bio',user.bio)}${area('private_notes','Private notes',user.private_notes)}<label class="check full"><input type="checkbox" name="is_public" ${user.is_public?'checked':''}>Publish my name, role, language, category, city and bio in discovery. My email and private history stay private.</label><label class="check full"><input type="checkbox" name="analytics_consent" ${user.analytics_consent?'checked':''}>Allow private storage of analytics I import. Agreement observations are shared only with that agreement’s other party. Turning this off stops new imports; use account deletion to remove existing records.</label>${submit('Save profile & preferences')}</form></section><section class="card"><h2>Your data, your choice</h2><p class="muted">Export your records before deletion. Deletion permanently removes your account, sessions, private records, and linked shared campaign records from this local database. Your counterparty may have downloaded copies. Local backups must be handled by the operator separately.</p>${button('Download my data','export','',true)}<details><summary>Delete my account permanently</summary><form data-form="delete" class="form-grid">${field('password','Confirm your password','','password','required')}${field('confirmation','Type DELETE MY ACCOUNT','','text','required')}<div class="actions"><button class="btn danger">Delete account & records</button></div></form></details></section>`;}
};
function profileCards(rows){return rows.map(p=>`<article class="card"><div class="row"><span class="avatar">${esc(p.name[0])}</span><span class="pill">${esc(p.role)}</span></div><h3 class="space-top">${esc(p.name)}</h3><p>${esc(p.bio||'A new connection waiting to happen.')}</p><p class="hint">${esc([p.category,p.city,p.language].filter(Boolean).join(' · '))}</p>${p.role!==user.role?`<form data-form="interest" data-id="${p.id}" class="stack">${area('message',user.role==='creator'?'Introduce yourself / apply':'Invite this creator')}<button class="btn secondary">${user.role==='creator'?'Send application':'Send invitation'} ↗</button></form>`:''}</article>`).join('')||empty('No profiles match yet','Profiles appear only when people choose to publish them. Try another filter.');}
function metricTable(ms,showSpark=false){return ms.length?`<div class="table-wrap"><table><thead><tr><th>Observation</th><th>Value</th><th>Context</th><th>Evidence</th></tr></thead><tbody>${ms.map(m=>`<tr><td><strong>${esc(m.name)}</strong><br>${esc(m.definition)}</td><td>${m.value===null?'Missing':esc(m.value)} ${esc(m.unit)}<br><span class="hint">n=${m.sample_size??'unknown'} · ${m.numerator??'—'} / ${m.denominator??'—'}</span></td><td>${esc(m.platform)} / ${esc(m.surface)}<br>${esc(m.distribution)} · Age ${m.post_age_hours??'unknown'}h<br>${esc(m.observed_at)}</td><td>${esc(m.evidence_state)}<br>${esc(m.source)}<br>${esc(m.missing_reason)}<br>${esc(m.attribution_window)}${showSpark?agentButton('Ask Spark','Review this observation and suggest one experiment.','metric:'+m.id):''}</td></tr>`).join('')}</tbody></table></div>`:empty('No observations imported','Use actual creator-provided records. Missing evidence remains unknown.');}
function download(data,name,type='application/json'){const url=URL.createObjectURL(new Blob([type==='application/json'?JSON.stringify(data,null,2):data],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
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

window.addEventListener('loopy-tool',({detail})=>{
 if(user && view!==detail)void go(detail);
});
window.addEventListener('loopy-agreement',event=>go('agreement',event.detail));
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
  if(user?.role==='brand'&&kind==='resources'){
   if(view!=='resources')await go('resources');
   if(owner===user?.id&&view==='resources')previewFields('[data-form="kit"]',{resources:data.resources});
  }
  if(user&&kind==='invitation'){
   const pitch=user.role==='creator',target=pitch?'brand':'creator',destination=pitch?'opportunities':'campaigns';
   const profiles=await api('/discovery?role='+target);
   if(owner!==user?.id||epoch!==renderEpoch)return;
   if(!profiles.length)throw new Error('No public '+target+'s available.');
   if(view!==destination)await go(destination);
   if(owner!==user?.id||view!==destination)return;
   const content=document.querySelector('#content');
   content.querySelector('[data-invitation-preview]')?.remove();
   content.insertAdjacentHTML('afterbegin',`<section class="card" data-invitation-preview><h2>Review ${pitch?'pitch':'invitation'}</h2>
     <form data-form="kin-invitation" class="form-grid">${select('recipient',pitch?'Brand':'Creator',[['','Choose a '+target],...profiles.map(p=>[p.id,p.name])],data.recipient)}
     ${area('message','Message')}${submit(pitch?'Send pitch':'Send invitation')}</form></section>`);
   const form=content.querySelector('[data-form="kin-invitation"]');
   form.elements.namedItem('recipient').required=true;
   form.elements.namedItem('message').required=true;
   form.elements.namedItem('message').maxLength=2000;
   previewFields('[data-form="kin-invitation"]',{message:data.invitation});
  }
 }catch(error){toast(error.message);}
});

app.addEventListener('click',async event=>{
 const b=event.target.closest('[data-action]');if(!b)return;const action=b.dataset.action,v=b.dataset.id;b.disabled=true;try{
 if(action==='menu')b.setAttribute('aria-expanded',String(b.getAttribute('aria-expanded')!=='true'));
 if(action==='polish'){
  const text=b.form.elements.resources.value;
  if(!text.trim())throw new Error('Generate or enter a kit first.');
  const prompt='Refine this creator kit using only the approved information. Return the complete kit.\n'+text;
  if(prompt.length>4000)throw new Error('Shorten the kit to 3,900 characters before sending to Spark.');
  window.dispatchEvent(new CustomEvent('loopy-open-agent',{detail:{agent:'spark',prompt}}));
 }
 if(action==='take-new')window.dispatchEvent(new CustomEvent('loopy-open-studio',{detail:{preset:v}}));
 if(action==='studio-open')window.dispatchEvent(new CustomEvent('loopy-open-studio'));
 if(action==='open-agent'){
  const [kind,id]=(b.dataset.context||'').split(':');
  window.dispatchEvent(new CustomEvent('loopy-open-agent',{detail:{agent:b.dataset.specialist||b.dataset.agent||(user.role==='creator'?'spark':'kin'),prompt:b.dataset.prompt,context:id?{kind,id}:undefined}}));
 }
 if(action==='intro-skip'){
  document.querySelector('.logo-intro')?.remove();
  document.querySelector('.desktop-landing')?.classList.remove('intro-playing');
 }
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
  if(b.dataset.role)document.querySelector('.auth-panel select').value=b.dataset.role;
  document.querySelector('#access').scrollIntoView({behavior:motionPreference?.matches?'instant':'smooth',block:'start'});
  document.querySelector('.auth-panel input').focus({preventScroll:true});
 }
 if(action==='auth-toggle'){
  register=!register;
  document.querySelector('.auth-panel').innerHTML=authPanel();
  document.querySelector('.auth-panel input').focus();
 }
 if(action==='navigate'){
  if(v==='home')window.dispatchEvent(new Event('loopy-close-agent'));
  await go(v);
 }
 if(action==='project-open')await go('project',v);
 if(action==='scope')window.dispatchEvent(new CustomEvent('loopy-open-studio',{detail:{agreement:v}}));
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


app.addEventListener('submit',async event=>{event.preventDefault();const f=event.target,d=Object.fromEntries(new FormData(f)),type=f.dataset.form,b=f.querySelector('button[type="submit"],button:not([type])');f.querySelector('.error')?.remove();if(b)b.disabled=true;const numeric=keys=>keys.forEach(k=>d[k]=d[k]===''?null:Number(d[k]));try{
 if(type==='auth'){const r=await api(register?'/register':'/login','POST',d);user=r.user;csrf=r.csrf;await go('home');return;}
 if(type==='profile'){d.is_public=f.elements.namedItem('is_public').checked;d.analytics_consent=f.elements.namedItem('analytics_consent').checked;user=await api('/profile','PUT',d);}
 if(type==='project'){const p=await api('/projects','POST',d);await go('project',p.id);return;}
 if(type==='agent-open'){
  window.dispatchEvent(new CustomEvent('loopy-open-agent',{detail:{agent:user.role==='creator'?'spark':'kin',prompt:d.prompt}}));
  return;
 }
 if(type==='kin-invitation'){
  await api('/interests','POST',d);
  toast(user.role==='creator'?'Pitch sent':'Invitation sent');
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
 if(type==='resource-build'){
  const kit=`${d.product} — 20-second sponsored reel

Open with a clear sponsorship disclosure.

0–3s · Hook
Show the final result, then cut to a close-up of ${d.product}. Ask “How does this fit into my day?”

3–12s · Demo
${d.demo}
Film one wide shot and a detail shot. Keep the product label in focus.

12–17s · Voiceover
Use these approved points in your own words:
${d.facts}

17–20s · End frame
Hold the product in frame. Add on-screen text: ${d.cta}

Caption draft
Ad | Here’s how I use ${d.product}. ${d.facts} ${d.cta}
${d.links?'\nApproved assets\n'+d.links:''}
${d.limits?'\nRestrictions and disclosure\n'+d.limits:''}`;
  previewFields('[data-form="kit"]',{resources:kit});
  return;
 }
 if(type==='kit'){download(d.resources,'creator-kit.txt','text/plain');return;}
 if(type==='listing')await api('/campaigns/'+f.dataset.id+'/listing','PUT',d);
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

function positionHomeLogo(){
 document.querySelector('.mast-logo')?.classList.toggle('floating',window.scrollY>16);
}
window.addEventListener('scroll',positionHomeLogo,{passive:true});

function setupStudio(){
 positionHomeLogo();
 const root=document.querySelector('.desktop-landing');
 const reduced=()=>motionPreference?.matches;
 if(typeof IntersectionObserver!=='undefined'&&!reduced()){
  const observer=new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting){
    entry.target.classList.remove('waiting');
    observer.unobserve(entry.target);
   }
  });
  for(const section of root.querySelectorAll('.chapter,.landing-section')){
   section.classList.add('waiting');
   observer.observe(section);
  }
 }
 for(const card of root.querySelectorAll('.pass')){
  const [front,back]=card.querySelectorAll('.face');
  function flip(on,focus=false){
   card.classList.toggle('turned',on);
   front.inert=on;
   back.inert=!on;
   if(focus)(on?back:front).querySelector('.flip').focus({preventScroll:true});
  }
  card.onclick=e=>{
   if(e.target.closest('.go,agent-stage button:enabled'))return;
   flip(!card.classList.contains('turned'),true);
  };
 }
 const pages=[
  ['Brief','What are you making? Who should see it?','desk.jpg'],
  ['Shortlist','Which creators would you invite, and why?','loopy-creator-story.png'],
  ['Deliverable','What needs to be delivered, and by when?','brass.jpg']
 ];
 const sheet=root.querySelector('.sheet'),input=sheet.querySelector('textarea'),status=sheet.querySelector('output');
 const key='loopy-canvas-v1';
 let notes=['','',''],index=0;
 try{
  const saved=JSON.parse(localStorage.getItem(key));
  if(Array.isArray(saved)&&saved.length===3&&saved.every(s=>typeof s==='string'))notes=saved;
 }catch{}
 function page(step){
  index=(index+step+3)%3;
  const [title,hint,image]=pages[index];
  sheet.querySelector('small').textContent='0'+(index+1)+' / 03';
  sheet.querySelector('h3').textContent=title;
  sheet.querySelector('img').src='/assets/'+image;
  input.setAttribute('aria-label',title+' notes');
  input.placeholder=hint;
  input.value=notes[index];
  if(step&&!reduced())sheet.animate?.([{transform:'perspective(900px) rotateY('+step*24+'deg)'},{transform:'none'}],{duration:380,easing:'ease-out'});
 }
 input.oninput=()=>{
  notes[index]=input.value;
  try{localStorage.setItem(key,JSON.stringify(notes));status.textContent='Saved on this device';}
  catch{status.textContent='Storage unavailable. Copy your notes to keep them.';}
 };
 root.querySelectorAll('.stacked button').forEach((button,i)=>button.onclick=()=>page(i?1:-1));
 page(0);
 const grid=root.querySelector('.pixels');
 grid.innerHTML='<i></i>'.repeat(24*14);
 const canvas=root.querySelector('.notebook');
 let frame;
 canvas.onpointermove=e=>{
  if(reduced()||e.pointerType==='touch')return;
  cancelAnimationFrame(frame);
  frame=requestAnimationFrame(()=>{
   const r=grid.getBoundingClientRect();
   Array.from(grid.children).forEach((cell,i)=>{
    const x=(i%24+.5)*r.width/24+r.left-e.clientX,y=(Math.floor(i/24)+.5)*r.height/14+r.top-e.clientY;
    const d=Math.hypot(x,y),f=Math.max(0,130-d)/Math.max(d,20)*.55;
    cell.style.transform=f?'translate('+x*f+'px,'+y*f+'px)':'';
   });
  });
 };
 canvas.onpointerleave=()=>{
  cancelAnimationFrame(frame);
  for(const cell of grid.children)cell.style.transform='';
 };

}
