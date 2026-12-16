import * as T from './vendor/three.js';

const {sin, cos, PI} = Math;
const smooth = T.MathUtils.smoothstep;

// Coordinates follow the front plate of the original artwork in a 370-unit square.
// The photographed left edge is replaced by real depth, including inside the cutout.
function plate(img, spark) {
  const path = new T.Shape();
  path.moveTo(186,44);
  path.bezierCurveTo(236,44,253,113,216,147);
  path.bezierCurveTo(301,185,282,310,193,312);
  path.bezierCurveTo(108,312,87,190,162,149);
  path.bezierCurveTo(119,117,135,45,186,44);
  const hole = new T.Path();
  const points = spark
    ? [[194,172],[210,202],[242,208],[219,234],[227,269],[195,253],[164,270],[169,235],[147,211],[179,203]]
    : [[192,174],[244,224],[192,279],[144,226]];
  points.forEach(([x,y],i)=> i ? hole.lineTo(x,y) : hole.moveTo(x,y));
  hole.closePath();
  path.holes.push(hole);
  const geo = new T.ExtrudeGeometry(path, {
    depth:33,curveSegments:36,bevelThickness:1.6,bevelSize:1.2,bevelSegments:4
  });
  const pos = geo.attributes.position;
  for(let i=0;i<pos.count;i++) geo.attributes.uv.setXY(i,pos.getX(i)/370,1-pos.getY(i)/370);
  geo.translate(-192,-178,-16.5);
  geo.rotateX(PI);
  geo.scale(1.055,1,1);
  const texture = new T.Texture(img);
  texture.colorSpace = T.SRGBColorSpace;
  texture.needsUpdate = true;
  const face = new T.MeshBasicMaterial({map:texture});
  const light = {value:0};
  const blink = {value:0};
  const gaze = new T.Vector2();
  // Sample the original iris inside each opening. Coordinates are in source pixels
  // relative to the same 306 x 124 region in both 1254px portraits.
  face.customProgramCacheKey = () => img.alt;
  face.onBeforeCompile = shader => {
    shader.uniforms.sweep = light;
    shader.uniforms.blink = blink;
    shader.uniforms.gaze = {value:gaze};
    shader.fragmentShader = 'uniform float sweep, blink; uniform vec2 gaze;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      vec2 eye = vec2(vMapUv.x,1.-vMapUv.y)*1254. - vec2(480.,278.);
      bool leftEye = eye.x < 153.;
      ${spark ? `
        // Spark's slanted upper lash and curved bottom rim.
        float u = leftEye ? eye.x : 305.-eye.x;
        float top = (leftEye ? 43. : 39.) + .0055*(u-40.)*(u-40.);
        float bottom = 87. - .015*pow(max(0.,79.-u),2.);
        float edge = min(min(eye.y-top,bottom-eye.y),min(u-42.,119.-u));
        vec2 travel = vec2(11.,5.);
      ` : `
        // Kin's round openings have different radii and asymmetric highlights.
        vec2 q = eye - (leftEye ? vec2(74.,60.) : vec2(236.,60.));
        float edge = 41. - length(q*vec2(leftEye ? .94 : 1.04,1.));
        vec2 travel = vec2(12.,8.);
      `}
      vec2 offset = gaze*travel*smoothstep(0.,16.,edge);
      vec2 uv = vMapUv - offset*vec2(1.,-1.)/1254.;
      diffuseColor *= textureGrad(map,uv,dFdx(vMapUv),dFdy(vMapUv));
      // Slide the surrounding brushed metal over the eye. The iris keeps
      // tracking underneath, and an open eye samples only the original image.
      vec2 metalUv = vMapUv - vec2(0.,88./1254.);
      vec3 metal = textureGrad(map,metalUv,dFdx(vMapUv),dFdy(vMapUv)).rgb;
      if(blink>0. && eye.y>0. && eye.y<116.) {
        ${spark ? `
          float x = (u-73.)/58.;
          float lidTop = 24.+20.*x+22.*x*x;
          float lidBase = 95.-30.*x*x+13.*x;
          float seam = 72.+13.*x-17.*x*x;
        ` : `
          float x = q.x/53.;
          float halfH = sqrt(max(0.,1.-x*x));
          float lidTop = 57.-51.*halfH;
          float lidBase = 57.+52.*halfH;
          float seam = 61.+11.*halfH;
        `}
        float upper=mix(lidTop,seam,blink);
        float lower=mix(lidBase,seam,blink);
        float bounds=min(min(eye.y-lidTop,lidBase-eye.y),50.*(1.-abs(x)));
        float cover=max(upper-eye.y,eye.y-lower);
        float lash=1.-smoothstep(2.,5.,abs(eye.y-upper));
        vec3 lid=mix(metal,vec3(.022,.009,.012),lash);
        diffuseColor.rgb=mix(diffuseColor.rgb,lid,smoothstep(0.,3.,bounds)*smoothstep(-4.,0.,cover));
      }
      vec2 p = vMapUv * 370.;
      float mask = smoothstep(17.,24.,abs(p.y-269.));
      float d = (p.x - 190. - (p.y-185.)*.23 - sweep)/24.;
      diffuseColor.rgb += vec3(.24,.22,.19)*exp(-d*d)*mask;
    `);
  };
  const rim = new T.ShaderMaterial({
    vertexShader:`
      varying vec3 n;
      varying vec3 p;
      void main(){
        n=normalMatrix*normal;
        p=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 n;
      varying vec3 p;
      void main(){
        vec3 r=reflect(vec3(0.,0.,-1.),normalize(n));
        float band = .5+.5*cos(5.*r.y+1.8*r.x+.012*p.y);
        float shine=.095+.38*band+.68*pow(band,6.)+.028*sin(p.y*3.);
        gl_FragColor=vec4(vec3(.91,.83,1.)*shine,1.);
        #include <colorspace_fragment>
      }`
  });
  return {mesh:new T.Mesh(geo,[face,rim]), light, gaze, blink};
}

function prop(parent, geometry, color, x, y, z) {
  const mesh = new T.Mesh(geometry,new T.MeshStandardMaterial({color,roughness:.27,metalness:.07}));
  mesh.position.set(x,y,z);
  parent.add(mesh);
  return mesh;
}

// A shared set of glossy, bevelled miniatures for the two portraits.
const silver=0xc8c7ce, rose=0xb54e65, green=0x278860, gold=0xffd360;
const ink=0x24212f, cream=0xfff5db;
function rounded(parent,w,h,d,r,color,x,y,z){
  const shape=new T.Shape();
  const a=w/2-r,b=h/2-r;
  shape.absarc(a,b,r,0,PI/2);
  shape.absarc(-a,b,r,PI/2,PI);
  shape.absarc(-a,-b,r,PI,1.5*PI);
  shape.absarc(a,-b,r,1.5*PI,2*PI);
  const bevel=Math.min(d*.35,r*.65,3);
  const geo=new T.ExtrudeGeometry(shape,{depth:d-2*bevel,bevelSize:bevel,
    bevelThickness:bevel,bevelSegments:4,curveSegments:6});
  return prop(parent,geo,color,x,y,z-d/2+bevel);
}

function disc(parent,r,d,color,x,y,z){
  return rounded(parent,r*2,r*2,d,r,color,x,y,z);
}

function cameraProp(group){
  rounded(group,74,52,17,11,ink,0,0,0);
  rounded(group,20,8,10,3,silver,-17,29,0);
  disc(group,22,10,silver,1,-1,12);
  disc(group,17,9,ink,1,-1,19);
  disc(group,11,5,0x344663,1,-1,24);
  disc(group,5,3,cream,-3,4,27);
  const flash=disc(group,5,3,cream,27,14,10);
  return t=>{
    const snap=sin(PI*smooth(t,.42,.57));
    flash.scale.setScalar(1+snap*.85);
    flash.material.emissive.setScalar(snap);
    group.rotation.x=-.1+.32*snap;
  };
}

function message(group){
  rounded(group,72,49,14,14,rose,0,0,0);
  rounded(group,18,18,8,4,rose,-16,-22,0).rotation.z=PI/4;
  const dots=[-18,0,18].map(x=>disc(group,5,5,cream,x,0,8));
  return t=>dots.forEach((dot,i)=>{
    const start=.24+i*.1;
    dot.position.y=9*sin(PI*smooth(t,start,start+.17));
  });
}

function approval(group){
  disc(group,33,13,green,0,0,0);
  rounded(group,24,9,6,4,cream,-11,-6,9).rotation.z=-.78;
  rounded(group,37,9,6,4,cream,8,-1,9).rotation.z=.84;
  return t=>{group.rotation.y=2*PI*smooth(t,.12,.53);};
}

function clapper(group) {
  rounded(group,82,48,11,6,ink,0,-10,0);
  rounded(group,48,4,3,2,cream,-7,-7,6);
  rounded(group,29,4,3,2,cream,-16,-20,6);
  const arm=new T.Group();
  group.add(arm);
  arm.position.set(-42,22,0);
  rounded(arm,82,12,11,3,ink,42,0,0);
  rounded(group,82,12,11,3,ink,0,8,0);
  for(let i=0;i<4;i++){
    rounded(arm,10,11,2,1,cream,12+i*20,0,6).rotation.z=-.47;
    rounded(group,10,11,2,1,cream,-30+i*20,8,6).rotation.z=.47;
  }
  disc(arm,5,4,gold,4,0,8);
  return t=>{
    arm.rotation.z=.26+.36*smooth(t,.12,.29)-.62*smooth(t,.31,.38)
      +.12*sin(PI*smooth(t,.38,.51))+.26*smooth(t,.72,.92);
    group.rotation.z=.13*sin(PI*t);
  };
}

function connections(group) {
  const link=prop(group,new T.CylinderGeometry(5,5,1,16),gold,0,0,0);
  link.rotation.z=PI/2;
  const people=[0x40344e,rose].map(color=>{
    const badge=new T.Group();
    group.add(badge);
    disc(badge,23,12,color,0,0,0);
    prop(badge,new T.SphereGeometry(7),cream,0,6,6);
    prop(badge,new T.SphereGeometry(12),cream,0,-10,6).scale.set(1,.55,.48);
    return badge;
  });
  return t=>{
    const apart=smooth(t,.1,.27)-smooth(t,.29,.46);
    const gap=32+9*apart;
    link.scale.y=2*gap*(1-apart);
    link.visible=apart<1;
    group.rotation.z=-.35+.9*apart;
    people.forEach((person,i)=>{
      const side=i?1:-1;
      person.position.x=side*gap;
      person.rotation.z=-group.rotation.z;
      person.rotation.y=-side*apart*.85;
    });
  };
}

// Each prop has its own entrance, action and exit in the character's routine.
function choreography(scene,spark){
  const cues=spark ? [
    [clapper,128,-16,.92,-.14,0,.49],
    [cameraProp,-120,65,1,.14,.42,1]
  ] : [
    [message,-119,75,.9,.16,0,.39],
    [connections,135,-32,.85,-.05,.26,.76],
    [approval,126,50,.83,-.08,.65,1]
  ];
  const actors=cues.map(([create,x,y,size,tilt,start,end])=>{
    const pivot=new T.Group(),model=new T.Group();
    scene.add(pivot);
    pivot.add(model);
    const animate=create(model);
    return (t,width)=>{
      pivot.visible=t>start && t<end;
      if(!pivot.visible)return;
      const local=(t-start)/(end-start);
      const enter=smooth(local,0,.24),exit=smooth(local,.72,1);
      const show=enter-exit;
      const fit=Math.min(1,width/201);
      const side=Math.sign(x);
      const arc=sin(PI*local);
      pivot.position.set(x*fit+side*(1-show)*88,y-40*(1-enter)+52*exit+10*arc,25+30*arc);
      pivot.scale.setScalar(size*fit*show);
      pivot.rotation.set(-.12,-side*(.25+.85*(1-show)),tilt+side*(exit+enter-1)*.45);
      animate(local);
    };
  });
  return (t,width)=>actors.forEach(animate=>animate(t,width));
}

const pulse=(t,start,end)=>sin(PI*smooth(t,start,end));

function directSpark(mesh,t){
  // Wind up, spring on the slate snap, then turn and hold for the shutter.
  const wind=pulse(t,.02,.19),jump=pulse(t,.18,.43);
  const pose=smooth(t,.39,.62)-smooth(t,.78,1);
  const recoil=pulse(t,.71,.82);
  mesh.position.set(-12*wind+13*jump+13*pose,1-4*wind+21*jump+5*recoil,0);
  mesh.rotation.set(.16*wind-.19*jump+.12*recoil,.36+.34*wind-.48*pose,
    -.14*wind+.19*jump+.105*pose-.07*recoil);
}

function directKin(mesh,t){
  // Listen to the message, turn to the pair, then nod when the match is approved.
  const listen=smooth(t,0,.16)-smooth(t,.23,.43);
  const introduce=smooth(t,.31,.54)-smooth(t,.75,1);
  const nod=pulse(t,.79,.95);
  mesh.position.set(9*listen-10*introduce,1+5*introduce-4*nod,0);
  mesh.rotation.set(.08*listen+.3*nod,.36-.49*listen+.28*introduce,
    .15*listen-.13*introduce+.05*nod);
}

function closeLids(seconds){
  return smooth(seconds,0,.083)-smooth(seconds,.112,.235);
}

export function mount(button,img) {
  const spark=img.alt==='Spark';
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
  renderer.setPixelRatio(2);
  const scene=new T.Scene();
  const camera=new T.OrthographicCamera(-200,200,168,-168,1,1000);
  camera.position.z=500;
  const {mesh,light,gaze,blink}=plate(img,spark);
  const pose=choreography(scene,spark);
  const key=new T.DirectionalLight(0xfff4eb,2.6);
  key.position.set(4,7,5);
  scene.add(mesh,key,new T.HemisphereLight(0xffffff,0xbbaadc,1.6));
  const shadow=new T.Mesh(new T.PlaneGeometry(238,40),new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:'varying vec2 v; void main(){v=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 v;uniform float strength;void main(){gl_FragColor=vec4(.15,.07,.23,strength*exp(-dot(v,v)*19.));}',
    uniforms:{strength:{value:.5}}
  }));
  shadow.position.set(0,-137,-80);
  scene.add(shadow);
  const resize=new ResizeObserver(()=>{
    const w=button.clientWidth,h=button.clientHeight;
    if(!w||!h)return;
    renderer.setSize(w,h,false);
    camera.right=Math.max(178,168*w/h);
    camera.left=-camera.right;
    camera.top=camera.right*h/w;
    camera.bottom=-camera.top;
    camera.updateProjectionMatrix();
    dirty=true;
  });
  resize.observe(button);
  const duration=spark?3.35:4.25;
  const direct=spark?directSpark:directKin;
  let last=0,action=spark ? 0 : -.6,active=false,dirty=true;
  const target=new T.Vector2();
  function frame(now){
    const dt=Math.min((now-last)/1000,.06);
    last=now;
    action+=dt;
    if(action>duration+4.5) action=0;
    const previousBlink=blink.value;
    const cue=duration*(spark ? .707 : .87)-.09;
    blink.value=closeLids(action-cue)+closeLids(action-duration-(spark ? 1.85 : 2.3));
    if(!dirty && (action<0 || action>=duration+dt) && gaze.equals(target) && blink.value===previousBlink) return;
    dirty=false;
    gaze.lerp(target,1-Math.exp(-18*dt));
    if(gaze.distanceToSquared(target)<.00001) gaze.copy(target);
    const t=T.MathUtils.clamp(action/duration,0,1);
    direct(mesh,t);
    const lift=mesh.position.y+3;
    light.value=125*cos(2*PI*t);
    shadow.position.x=mesh.position.x;
    shadow.material.uniforms.strength.value=.49-lift*.013;
    pose(t,camera.right);
    renderer.render(scene,camera);
    if(button.disabled && !renderer.getContext().isContextLost()){
      button.disabled=false;
      renderer.domElement.hidden=false;
    }
  }
  button.append(renderer.domElement);
  const events=new AbortController();
  const options={signal:events.signal,passive:true};
  const center=()=>target.set(0,0);
  window.addEventListener('pointermove',e=>{
    if(!active || e.pointerType==='touch')return;
    const r=button.getBoundingClientRect();
    // Aim from this portrait's eye line, including when the cursor is on the other card.
    const dx=e.clientX-r.left-r.width*.5;
    const dy=e.clientY-r.top-r.height*.27;
    target.set(dx,dy).divideScalar(Math.hypot(dx,dy,75));
  },options);
  document.documentElement.addEventListener('pointerleave',center,options);
  window.addEventListener('pointercancel',center,options);
  window.addEventListener('blur',center,options);
  renderer.domElement.onwebglcontextrestored=()=>{dirty=true;};
  button.onclick=()=>{action=0;};
  renderer.domElement.onwebglcontextlost=()=>{
    button.disabled=true;
    renderer.domElement.hidden=true;
  };
  return {
    play(on){
      active=on;
      dirty=true;
      renderer.setAnimationLoop(on?frame:null);
      if(!on){
        center();
        gaze.copy(target);
        button.disabled=true;
        renderer.domElement.hidden=true;
      }
    },
    dispose(){
      renderer.setAnimationLoop(null);
      events.abort();
      resize.disconnect();
      scene.traverse(obj=>{
        if(!obj.isMesh)return;
        obj.geometry.dispose();
        for(const material of [obj.material].flat()){
          material.map?.dispose();
          material.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
      button.onclick=null;
      button.disabled=true;
    }
  };
}
