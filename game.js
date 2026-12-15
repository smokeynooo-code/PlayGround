import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const canvas=document.querySelector('#game');
const maxDPR=()=>Math.min(window.devicePixelRatio||1,innerWidth<760?1.25:1.6);
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
renderer.setPixelRatio(maxDPR());
renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;

const scene=new THREE.Scene();
scene.background=new THREE.Color('#101c1f');
scene.fog=new THREE.FogExp2('#132124',.024);
const camera=new THREE.PerspectiveCamera(67,innerWidth/innerHeight,.1,420);
const clock=new THREE.Clock();

// ----- Procedural city soundscape: drone, machinery, fire, birds, voices -----
const audio=(()=>{
  let ctx=null,master=null,musicBus=null,sfxBus=null,noiseBuffer=null,started=false,muted=false;
  let drone=[],droneBus=null,bellBus=null,windGain=null,humGain=null,humOsc=null;
  let lastChord=0,lastBell=-4,lastCrackle=0,lastMachine=0,lastFlap=0;
  const chordSets=[[110,130.81,164.81],[98,116.54,146.83],[87.31,103.83,130.81],[73.42,87.31,110]];
  function makeNoise(seconds=2){
    const len=Math.floor(ctx.sampleRate*seconds),buf=ctx.createBuffer(1,len,ctx.sampleRate),data=buf.getChannelData(0);
    let last=0;for(let i=0;i<len;i++){const white=Math.random()*2-1;last=(last+.02*white)/1.02;data[i]=last*3.2}
    return buf;
  }
  function init(){
    if(ctx){try{ctx.resume?.()}catch(e){};return true}
    const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return false;
    try{ctx=new AC()}catch(e){return false}
    master=ctx.createGain();master.gain.value=muted?0:.62;master.connect(ctx.destination);
    musicBus=ctx.createGain();musicBus.gain.value=.19;musicBus.connect(master);
    sfxBus=ctx.createGain();sfxBus.gain.value=.5;sfxBus.connect(master);
    noiseBuffer=makeNoise(2.5);
    // Low wind bed and the electric hum of a city that never quite sleeps.
    const wind=ctx.createBufferSource();wind.buffer=noiseBuffer;wind.loop=true;
    const wf=ctx.createBiquadFilter();wf.type='lowpass';wf.frequency.value=340;wf.Q.value=.5;
    windGain=ctx.createGain();windGain.gain.value=.055;wind.connect(wf).connect(windGain).connect(master);wind.start();
    humOsc=ctx.createOscillator();humOsc.type='sine';humOsc.frequency.value=50;
    const humFilter=ctx.createBiquadFilter();humFilter.type='lowpass';humFilter.frequency.value=170;
    humGain=ctx.createGain();humGain.gain.value=.022;humOsc.connect(humFilter).connect(humGain).connect(master);humOsc.start();
    // Warm, mournful minor drone.
    droneBus=ctx.createGain();droneBus.gain.value=.5;droneBus.connect(musicBus);
    const droneFilter=ctx.createBiquadFilter();droneFilter.type='lowpass';droneFilter.frequency.value=620;droneFilter.Q.value=.4;droneFilter.connect(droneBus);
    for(let i=0;i<3;i++){
      const o=ctx.createOscillator();o.type=i===0?'sine':'triangle';o.frequency.value=chordSets[0][i];o.detune.value=(i-1)*6;
      const g=ctx.createGain();g.gain.value=i===0?.3:.14;o.connect(g).connect(droneFilter);o.start();drone.push({o,g});
    }
    bellBus=ctx.createGain();bellBus.gain.value=.22;bellBus.connect(musicBus);
    const delay=ctx.createDelay(.8);delay.delayTime.value=.42;const feedback=ctx.createGain();feedback.gain.value=.32;
    bellBus.connect(delay);delay.connect(feedback);feedback.connect(delay);delay.connect(musicBus);
    started=true;setChord(0);try{ctx.resume?.()}catch(e){}
    return true;
  }
  function setChord(i){
    if(!ctx)return;const notes=chordSets[i%chordSets.length],now=ctx.currentTime;
    drone.forEach((d,k)=>{d.o.frequency.cancelScheduledValues(now);d.o.frequency.setTargetAtTime(notes[k],now,2.4);d.g.gain.setTargetAtTime(k===0?.3:.13,now,2.4)});
  }
  function tone(freq,dur=.25,{type='sine',gain=.2,attack=.008,release=.2,filter=0,detune=0}={}){
    if(!ctx||muted)return;const now=ctx.currentTime,o=ctx.createOscillator(),g=ctx.createGain();
    o.type=type;o.frequency.value=freq;o.detune.value=detune;g.gain.setValueAtTime(0,now);g.gain.linearRampToValueAtTime(gain,now+attack);
    g.gain.exponentialRampToValueAtTime(.0008,now+dur+release);
    if(filter>0){const f=ctx.createBiquadFilter();f.type='lowpass';f.frequency.value=filter;o.connect(f).connect(g)}else o.connect(g);
    g.connect(sfxBus);o.start(now);o.stop(now+dur+release+.05);
  }
  function noiseBurst(dur=.25,{gain=.18,freq=1200,q=.7,type='bandpass',when=0}={}){
    if(!ctx||muted)return;const now=ctx.currentTime+when,src=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain();
    src.buffer=noiseBuffer;f.type=type;f.frequency.value=freq;f.Q.value=q;g.gain.setValueAtTime(gain,now);
    g.gain.exponentialRampToValueAtTime(.0008,now+dur);src.connect(f).connect(g).connect(sfxBus);
    src.start(now);src.stop(now+dur+.05);
  }
  function blip(npcIndex=0){
    if(!ctx||muted)return;const now=ctx.currentTime;if(now-lastBell<.045&&Math.random()>.45)return;lastBell=now;
    const base=[196,174,220,146,246][npcIndex%5];const f=base*(.9+Math.random()*.22);
    tone(f,.045+Math.random()*.04,{type:'triangle',gain:.055,attack:.003,release:.06,filter:900});
  }
  function flap(volume=1){
    if(!ctx||muted)return;const now=ctx.currentTime;if(now-lastFlap<.14)return;lastFlap=now;
    noiseBurst(.16,{gain:.09*volume,freq:750+Math.random()*500,q:.5});
    noiseBurst(.1,{gain:.05*volume,freq:2400,q:1.4,when:.06});
  }
  function meow(volume=1){
    if(!ctx||muted)return;const now=ctx.currentTime;
    const o=ctx.createOscillator(),f=ctx.createBiquadFilter(),g=ctx.createGain();
    o.type='triangle';
    o.frequency.setValueAtTime(500+Math.random()*40,now);
    o.frequency.exponentialRampToValueAtTime(760,now+.09);
    o.frequency.exponentialRampToValueAtTime(355,now+.34);
    f.type='bandpass';f.frequency.value=920;f.Q.value=.85;
    g.gain.setValueAtTime(.0001,now);g.gain.linearRampToValueAtTime(.17*volume,now+.025);
    g.gain.exponentialRampToValueAtTime(.0008,now+.4);
    o.connect(f).connect(g).connect(sfxBus);o.start(now);o.stop(now+.44);
  }
  function purr(volume=1){
    if(!ctx||muted)return;const now=ctx.currentTime;
    const o=ctx.createOscillator(),f=ctx.createBiquadFilter(),g=ctx.createGain();
    o.type='sawtooth';o.frequency.value=46+Math.random()*4;
    f.type='lowpass';f.frequency.value=260;f.Q.value=.45;
    g.gain.setValueAtTime(.0001,now);g.gain.linearRampToValueAtTime(.16*volume,now+.16);
    g.gain.setValueAtTime(.16*volume,now+1.5);g.gain.exponentialRampToValueAtTime(.0008,now+2.15);
    // A slow amplitude ripple gives the purr its characteristic rolling texture.
    const lfo=ctx.createOscillator(),lfoGain=ctx.createGain();
    lfo.type='sine';lfo.frequency.value=23;lfoGain.gain.value=.075*volume;
    lfo.connect(lfoGain).connect(g.gain);
    o.connect(f).connect(g).connect(sfxBus);
    o.start(now);lfo.start(now);o.stop(now+2.25);lfo.stop(now+2.25);
  }
  function crow(volume=1){
    if(!ctx||muted)return;const now=ctx.currentTime;
    const caw=(when,duration,base)=>{
      const start=now+when,end=start+duration;
      // A rough, descending croak: a wavering fundamental under a breathy,
      // formant-like noise layer keeps it from sounding like a clean synth beep.
      const o=ctx.createOscillator(),toneFilter=ctx.createBiquadFilter(),toneGain=ctx.createGain();
      o.type='sawtooth';o.frequency.setValueAtTime(base,start);
      o.frequency.exponentialRampToValueAtTime(base*.72,start+duration*.22);
      o.frequency.exponentialRampToValueAtTime(base*.48,end);
      toneFilter.type='bandpass';toneFilter.frequency.setValueAtTime(980,start);
      toneFilter.frequency.exponentialRampToValueAtTime(690,end);toneFilter.Q.value=.8;
      toneGain.gain.setValueAtTime(.0001,start);toneGain.gain.linearRampToValueAtTime(.09*volume,start+.018);
      toneGain.gain.exponentialRampToValueAtTime(.0008,end);
      o.connect(toneFilter).connect(toneGain).connect(sfxBus);o.start(start);o.stop(end+.02);

      const rasp=ctx.createBufferSource(),raspFilter=ctx.createBiquadFilter(),raspGain=ctx.createGain();
      rasp.buffer=noiseBuffer;raspFilter.type='bandpass';raspFilter.frequency.setValueAtTime(1450,start);
      raspFilter.frequency.exponentialRampToValueAtTime(880,end);raspFilter.Q.value=1.25;
      raspGain.gain.setValueAtTime(.0001,start);raspGain.gain.linearRampToValueAtTime(.12*volume,start+.02);
      raspGain.gain.exponentialRampToValueAtTime(.0008,end);
      rasp.connect(raspFilter).connect(raspGain).connect(sfxBus);rasp.start(start);rasp.stop(end+.02);
    };
    caw(0,.27,430+Math.random()*65);
    caw(.23,.31,390+Math.random()*75);
    caw(.59,.24,450+Math.random()*55);
  }
  function crackle(volume=1){
    if(!ctx||muted)return;const now=ctx.currentTime;if(now-lastCrackle<.09)return;lastCrackle=now;
    noiseBurst(.035+Math.random()*.05,{gain:.035*volume*(.5+Math.random()),freq:1800+Math.random()*2600,q:1.1});
  }
  function machine(volume=1){
    if(!ctx||muted)return;const now=ctx.currentTime;if(now-lastMachine<.5)return;lastMachine=now;
    tone(58+Math.random()*12,.18,{type:'square',gain:.025*volume,filter:180});
    noiseBurst(.09,{gain:.03*volume,freq:340,q:.8});
  }
  function bell(note=0){
    if(!ctx||muted)return;const f=[220,261.63,196,164.81,293.66][note%5];
    tone(f,1.6,{type:'sine',gain:.06,attack:.01,release:2.1});
    tone(f*2.01,.9,{type:'sine',gain:.02,attack:.01,release:1.4,detune:4});
  }
  function setMuted(m){muted=m;if(master&&ctx)master.gain.setTargetAtTime(m?0:.62,ctx.currentTime,.15);const btn=document.querySelector('#audio-toggle');if(btn){btn.classList.toggle('off',m);btn.textContent=m?'SOUND OFF':'SOUND ON';btn.setAttribute('aria-pressed',String(!m))}}
  function update(dt,t,pos){
    if(!ctx)return;
    const now=ctx.currentTime;
    if(now-lastBell>10+Math.random()*8){lastBell=now;bell(Math.floor(now/10))}
    if(now-lastChord>24){lastChord=now;setChord(Math.floor(now/24))}
    // Fire crackle and nearby machinery, attenuated by distance.
    let fireNear=0;for(const f of fires){const d=Math.hypot(pos.x-f.x,pos.z-f.z);fireNear=Math.max(fireNear,Math.max(0,1-d/13))}
    if(fireNear>0&&Math.random()<dt*7)audio.crackle(fireNear);
    const machineSpots=[[4.8,13.4],[0,-72],[28,-41.5],[0,10],[0,-22]];
    let machineNear=0;for(const m of machineSpots){const d=Math.hypot(pos.x-m[0],pos.z-m[1]);machineNear=Math.max(machineNear,Math.max(0,1-d/18))}
    if(machineNear>0&&Math.random()<dt*1.6)audio.machine(machineNear);
    // Fluorescent rooms buzz louder, with an occasional failing-ballast tick.
    const inRoom=interiors.some(r=>Math.abs(pos.x-r.x)<r.w/2&&Math.abs(pos.z-r.z)<r.d/2);
    if(humGain)humGain.gain.setTargetAtTime((inRoom?.052:.018)+Math.sin(t*.7)*.004,now,.6);
    if(inRoom&&Math.random()<dt*.4)tone(112+Math.random()*18,.055,{type:'sawtooth',gain:.012,filter:1500});
    if(windGain)windGain.gain.setTargetAtTime(.05+Math.sin(t*.11)*.012,now,.8);
  }
  return {init,update,tone,noiseBurst,blip,flap,meow,purr,crow,crackle,machine,bell,setMuted,get muted(){return muted},get ready(){return !!ctx}};
})();

const hemi=new THREE.HemisphereLight('#8da5a3','#0b1214',.82);scene.add(hemi);
const sun=new THREE.DirectionalLight('#b9c9d4',.66);sun.position.set(-48,65,28);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
// Keep the shadow box tight around the player. A smaller box means fewer
// shadow-casting draw calls and much sharper contact shadows.
sun.shadow.camera.left=-46;sun.shadow.camera.right=46;sun.shadow.camera.top=46;sun.shadow.camera.bottom=-46;sun.shadow.camera.far=190;sun.shadow.camera.updateProjectionMatrix();sun.shadow.bias=-.00018;scene.add(sun);scene.add(sun.target);
let sunAnchorX=NaN,sunAnchorZ=NaN;
function updateSunShadow(x,z){
  // Snap to the shadow-map texel grid so edges do not shimmer while walking.
  const ax=Math.round(x*10)/10,az=Math.round(z*10)/10;
  if(ax===sunAnchorX&&az===sunAnchorZ)return;
  sunAnchorX=ax;sunAnchorZ=az;
  sun.position.set(ax-48,65,az+28);
  sun.target.position.set(ax,0,az);
  sun.target.updateMatrixWorld();
}
const fill=new THREE.DirectionalLight('#6f9992',.32);fill.position.set(45,28,-50);scene.add(fill);

// Cel-shading ramp shared by the world, characters and animals.
const toonRamp=(()=>{const data=new Uint8Array([58,108,174,226,255]);const t=new THREE.DataTexture(data,data.length,1,THREE.RedFormat);t.minFilter=THREE.NearestFilter;t.magFilter=THREE.NearestFilter;t.needsUpdate=true;return t})();
// Cache toon materials by colour/options so repeated props can be batched
// together (and so the shader program count stays small).
const toonCache=new Map();
function toon(color,extra={}){
  const key=color+'|'+(extra.emissive||'')+'|'+(extra.emissiveIntensity||'')+'|'+(extra.transparent||'')+'|'+(extra.opacity||'')+'|'+(extra.side||'')+'|'+(extra.depthWrite===false?'n':'')+'|'+(extra.map?'m':'');
  let m=toonCache.get(key);
  if(!m){m=new THREE.MeshToonMaterial({color,gradientMap:toonRamp,...extra});toonCache.set(key,m)}
  return m;
}

const mats={
  ground:toon('#454f4b'),
  asphalt:toon('#2d3a3b'),
  concrete:toon('#66716b'),
  dark:toon('#162124'),
  rust:toon('#815b49'),
  glass:toon('#526d69',{emissive:'#1e3431',emissiveIntensity:.35}),
  lit:toon('#e4bc77',{emissive:'#c48f45',emissiveIntensity:1.7}),
  neon:toon('#d4ef6a',{emissive:'#a7cb43',emissiveIntensity:1.6}),
  orange:toon('#ff906c',{emissive:'#da553a',emissiveIntensity:1.5}),
  green:toon('#526e4a'),
  leaf:toon('#718b59'),
  water:toon('#6d988b'),
  gold:toon('#d9bd78',{emissive:'#8b6c2e',emissiveIntensity:.28}),
  ivory:toon('#b9bbae'),
  tarp:toon('#5b6657')
};

const world=new THREE.Group();scene.add(world);
const boxGeo=new THREE.BoxGeometry(1,1,1),sphereGeo=new THREE.SphereGeometry(1,12,8),cylGeo=new THREE.CylinderGeometry(1,1,1,10),coneGeo=new THREE.ConeGeometry(1,1,12);
function box(parent,x,y,z,sx,sy,sz,mat,cast=true){const m=new THREE.Mesh(boxGeo,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.castShadow=cast;m.receiveShadow=true;parent.add(m);return m}
function sphere(parent,x,y,z,r,mat){const m=new THREE.Mesh(sphereGeo,mat);m.position.set(x,y,z);m.scale.set(r,r,r);m.castShadow=true;parent.add(m);return m}
function cylinder(parent,x,y,z,r1,r2,h,mat,segments=10){const m=new THREE.Mesh(new THREE.CylinderGeometry(r1,r2,h,segments),mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m}
function cone(parent,x,y,z,r,h,mat,rotX=0,rotZ=0){const m=new THREE.Mesh(coneGeo,mat);m.position.set(x,y,z);m.scale.set(r,h,r);m.rotation.x=rotX;m.rotation.z=rotZ;m.castShadow=true;parent.add(m);return m}
function plane(parent,x,y,z,w,h,mat,rotX=0,rotY=0){const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),mat);m.position.set(x,y,z);m.rotation.x=rotX;m.rotation.y=rotY;m.receiveShadow=true;parent.add(m);return m}
// Merge the direct, non-animated mesh children of a rig part (head, torso,
// wing, foot...) into one mesh per material. The part keeps its own transform,
// so animation still works while draw calls drop sharply.
function batchPart(root){
  const buckets=new Map();
  for(const child of root.children){
    if(!child.isMesh||child.isInstancedMesh||child.userData.dynamic)continue;
    const mat=child.material;
    if(!mat||Array.isArray(mat)||mat.transparent)continue;
    const geo=child.geometry;
    if(!geo||!geo.attributes.position)continue;
    const attrs=Object.keys(geo.attributes).sort().join(',');
    const key=mat.uuid+'|'+(child.castShadow?1:0)+'|'+(geo.index?1:0)+'|'+attrs;
    let b=buckets.get(key);
    if(!b){b={mat,cast:child.castShadow,receive:child.receiveShadow,meshes:[]};buckets.set(key,b)}
    b.meshes.push(child);
  }
  for(const b of buckets.values()){
    if(b.meshes.length<2)continue;
    const geos=[];
    for(const m of b.meshes){m.updateMatrix();const g=m.geometry.clone();g.applyMatrix4(m.matrix);geos.push(g)}
    const merged=mergeGeometries(geos,false);
    geos.forEach(g=>g.dispose());
    if(!merged)continue;
    // Rebuild normals after baking local scales/rotations. This prevents merged
    // character detail from retaining world- or scale-transformed normal data.
    merged.deleteAttribute('normal');
    merged.computeVertexNormals();
    merged.computeBoundingSphere();
    const mesh=new THREE.Mesh(merged,b.mat);
    mesh.castShadow=b.cast&&merged.boundingSphere.radius>.15;mesh.receiveShadow=b.receive;
    root.add(mesh);
    for(const m of b.meshes)root.remove(m);
  }
}

// Ground, roads and district-coloured curbs.
const ground=box(world,0,-.55,0,190,1,190,mats.ground,false);ground.receiveShadow=true;
box(world,0,-.03,0,13,.08,178,mats.asphalt,false);
box(world,0,-.025,0,176,.08,11,mats.asphalt,false);
for(let z=-80;z<=80;z+=7)box(world,.13,.025,z,.12,.025,3,mats.concrete,false);
for(let x=-80;x<=80;x+=7)box(world,x,.025,-.13,3,.025,.12,mats.concrete,false);
for(let z=-86;z<87;z+=9){for(const x of [-9.1,9.1])box(world,x,.02,z,2.1,.22,6.8,mats.concrete,false)}
// Crosswalks and drains.
for(let i=-5;i<=5;i++){box(world,i*1.08,.038,-9.6,.62,.025,2.7,new THREE.MeshStandardMaterial({color:'#b1b2a1',roughness:1}),false);box(world,i*1.08,.038,9.6,.62,.025,2.7,new THREE.MeshStandardMaterial({color:'#b1b2a1',roughness:1}),false)}
for(let z=-80;z<85;z+=21){box(world,6.12,.02,z,.28,.04,7,mats.dark,false);box(world,-6.12,.02,z,.28,.04,7,mats.dark,false)}
const districtCurbs=[
  {z1:10,z2:66,color:'#8a6049',glow:'#4b2a20'},
  {z1:-22,z2:8,color:'#a39c83',glow:'#4a4436'},
  {z1:-66,z2:-24,color:'#c3c5b7',glow:'#5b5c50'}
];
for(const d of districtCurbs){
  const len=d.z2-d.z1,mid=(d.z1+d.z2)/2;
  const m=toon(d.color,{emissive:d.glow,emissiveIntensity:.18});
  box(world,-9.55,.075,mid,.4,.06,len,m,false);
  box(world,9.55,.075,mid,.4,.06,len,m,false);
}
// Thin, drifting ground fog to thicken the distance.
let seed=917;function rand(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296}
const fogTex=(()=>{const c=document.createElement('canvas');c.width=128;c.height=64;const x=c.getContext('2d');const g=x.createRadialGradient(64,32,4,64,32,60);g.addColorStop(0,'rgba(226,235,226,.5)');g.addColorStop(1,'rgba(226,235,226,0)');x.fillStyle=g;x.fillRect(0,0,128,64);return new THREE.CanvasTexture(c)})();
const fogWisps=[];
for(let i=0;i<8;i++){
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:fogTex,transparent:true,opacity:.075,depthWrite:false}));
  sp.position.set(-70+rand()*140,1.1+rand()*2.4,-60+rand()*120);
  sp.scale.set(30+rand()*20,9+rand()*5,1);
  scene.add(sp);fogWisps.push({sp,phase:rand()*9,speed:.25+rand()*.3});
}
// Deterministic random.

// Solid collision volumes. Buildings and cars cannot be walked through.
const colliders=[];
function addCollider(x,z,w,d,kind='solid'){const c={x1:x-w/2,x2:x+w/2,z1:z-d/2,z2:z+d/2,kind,open:false};colliders.push(c);return c}
// Door leaves that swing on their own. Their blockers stay in `colliders` so
// movement, camera clipping and the field map all agree on what is solid.
const doors=[];
function zoneOf(z){return z>10?0:z>-22?1:2}
const palettes=[
  ['#463f38','#51483d','#3e4a44','#53463f','#37403e'],
  ['#686a5c','#737868','#5c6864','#7c7565','#646d65'],
  ['#93998e','#a8aa9c','#808e88','#9b9a89','#87928c']
];
const trims=[mats.rust,mats.concrete,mats.gold];
const brightWindowMatrices=[],darkWindowMatrices=[];
const windowMat=new THREE.MeshStandardMaterial({color:'#8f9c8d',emissive:'#4d6b58',emissiveIntensity:.85,roughness:.5});
const goldWindowMat=new THREE.MeshStandardMaterial({color:'#d8c28a',emissive:'#a47f35',emissiveIntensity:.95,roughness:.4});
const darkWindow=new THREE.MeshStandardMaterial({color:'#172729',roughness:.5});
const clearGlassMat=new THREE.MeshPhysicalMaterial({color:'#b9d8ce',emissive:'#2c4a43',emissiveIntensity:.24,transparent:true,opacity:.26,roughness:.03,metalness:.16,clearcoat:1,clearcoatRoughness:.03,side:THREE.DoubleSide,depthWrite:false});
const glassDoorMat=new THREE.MeshPhysicalMaterial({color:'#a9cbc2',emissive:'#22443d',emissiveIntensity:.22,transparent:true,opacity:.34,roughness:.04,metalness:.18,clearcoat:1,clearcoatRoughness:.04,side:THREE.DoubleSide,depthWrite:false});
const puddleMat=new THREE.MeshPhysicalMaterial({color:'#131d1e',metalness:.55,roughness:.24,transparent:true,opacity:.5,clearcoat:.75,clearcoatRoughness:.16,side:THREE.DoubleSide});

// ----- Torn, layered street posters -----
// Posters are alpha-cut canvas sheets and render as instanced planes, so a
// whole wall of layered paper costs one draw call per design instead of dozens.
let posterSeed=271828;
function prand(){posterSeed=(posterSeed*1664525+1013904223)>>>0;return posterSeed/4294967296}
const posterStyles=[
  {bg:'#c8bb93',ink:'#20221b',accent:'#7d3527',band:'#2c332d',head:'CIVIC GRID',sub:'REPORT NONCOMPLIANCE',foot:'AUTHORITY 09'},
  {bg:'#d8c56f',ink:'#171a16',accent:'#20241e',band:'#38311f',head:'NO ENTRY',sub:'TIER II BEGINS',foot:'PERMIT REQUIRED'},
  {bg:'#9fb6ad',ink:'#13201d',accent:'#2e5a54',band:'#1d2b2a',head:'WATER',sub:'RATION 04',foot:'ONE CANAL ONLY'},
  {bg:'#c0c7a4',ink:'#1c2118',accent:'#465a2f',band:'#26301f',head:'RELAY',sub:'LISTEN LOW',foot:'SIGNAL HOUSE 02'},
  {bg:'#d9cdb0',ink:'#231d18',accent:'#8a3e2c',band:'#332620',head:'MISSING',sub:'LAST SEEN AT THE ARCHIVE',foot:'REWARD // NONE'},
  {bg:'#d3a06d',ink:'#221a13',accent:'#7e3a24',band:'#34231b',head:'THE CITY',sub:'PROVIDES FOR THOSE',foot:'WHO DO NOT ASK'},
  {bg:'#b46a57',ink:'#211512',accent:'#2a2320',band:'#38211c',head:'CURFEW',sub:'21:00 SHARP',foot:'STAY INSIDE'},
  {bg:'#c9b77b',ink:'#1e1a12',accent:'#6e5526',band:'#302818',head:'AURELIS',sub:'THE VIEW IS EARNED',foot:'HEIGHTS // 03'}
];
const posterMats=posterStyles.map(s=>{
  const c=document.createElement('canvas');c.width=192;c.height=256;const x=c.getContext('2d');
  const pts=[];const edge=(x0,y0,x1,y1,n)=>{for(let i=0;i<n;i++){const t=i/n;pts.push([x0+(x1-x0)*t+(prand()-.5)*7,y0+(y1-y0)*t+(prand()-.5)*7])}};
  edge(0,0,192,0,9);edge(192,0,192,256,11);edge(192,256,0,256,9);edge(0,256,0,0,11);
  x.save();x.beginPath();x.moveTo(pts[0][0],pts[0][1]);for(let i=1;i<pts.length;i++)x.lineTo(pts[i][0],pts[i][1]);x.closePath();x.clip();
  x.fillStyle=s.bg;x.fillRect(0,0,192,256);
  x.fillStyle=s.band;x.fillRect(0,0,192,38);
  x.fillStyle=s.accent;x.fillRect(0,38,192,7);
  x.fillStyle=s.bg;x.globalAlpha=.22;for(let i=0;i<26;i++)x.fillRect(prand()*192,prand()*256,2+prand()*10,1+prand()*3);x.globalAlpha=1;
  x.fillStyle=s.ink;x.font='bold 27px sans-serif';x.fillText(s.head,13,78,166);
  x.font='bold 12px monospace';x.fillText(s.sub,13,100,166);
  x.fillStyle=s.accent;x.font='bold 10px monospace';x.fillText(s.foot,13,226,166);
  x.fillStyle=s.ink;for(let i=0;i<4;i++)x.fillRect(13,116+i*13,60+prand()*80,2+prand()*3);
  x.fillStyle=s.accent;for(let i=0;i<9;i++)x.fillRect(13+i*7,196,3,18);
  x.fillStyle=s.band;x.fillRect(0,248,192,8);
  x.globalAlpha=.2;x.fillStyle='#f4ecd4';x.fillRect(0,84,192,3);x.fillRect(0,154,192,3);x.globalAlpha=1;
  x.restore();
  x.globalCompositeOperation='destination-out';for(let i=0;i<3;i++){x.beginPath();x.arc(prand()*192,prand()*256,1.5+prand()*4,0,Math.PI*2);x.fill()}x.globalCompositeOperation='source-over';
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
  return new THREE.MeshStandardMaterial({map:t,alphaTest:.42,roughness:.96,metalness:0,side:THREE.DoubleSide,emissive:'#0c0e09',emissiveIntensity:.25});
});
const posterMatrices=posterMats.map(()=>[]);
function posterCluster(cx,cy,cz,rotY,spread,count,yJitter=.55){
  const rx=Math.cos(rotY),rz=-Math.sin(rotY),nx=Math.sin(rotY),nz=Math.cos(rotY);
  for(let i=0;i<count;i++){
    const u=(prand()-.5)*spread,y=cy+(prand()-.5)*yJitter,sc=.5+prand()*.55;
    const px=cx+rx*u+nx*(.012+i*.005),pz=cz+rz*u+nz*(.012+i*.005);
    const q=new THREE.Quaternion().setFromEuler(new THREE.Euler((prand()-.5)*.07,rotY+(prand()-.5)*.15,(prand()-.5)*.14));
    const m=new THREE.Matrix4().compose(new THREE.Vector3(px,y,pz),q,new THREE.Vector3(sc,sc*(1.2+prand()*.22),1));
    posterMatrices[Math.floor(prand()*posterMatrices.length)].push(m);
  }
}
function facadePosters(cx,cz,w,d,axis,sign,y=2.1,count=5,avoidC=null,avoidHalf=0){
  const rotY=axis==='x'?(sign>0?Math.PI/2:-Math.PI/2):(sign>0?0:Math.PI);
  const half=axis==='x'?d/2:w/2;
  let along=(prand()-.5)*Math.max(.6,half*1.1);
  if(avoidC!==null&&Math.abs(along-avoidC)<avoidHalf+1.05){
    const side=along<avoidC?-1:1;
    const room=Math.max(.4,half-avoidHalf-1.2);
    along=avoidC+side*(avoidHalf+1.05+prand()*room);
    along=Math.max(-half+.7,Math.min(half-.7,along));
  }
  const px=cx+(axis==='x'?sign*(w/2+.07):along),pz=cz+(axis==='z'?sign*(d/2+.07):along);
  posterCluster(px,y,pz,rotY,1.45,count,.7);
}
function buildPosterInstances(){
  const geo=new THREE.PlaneGeometry(1,1);
  posterMatrices.forEach((arr,i)=>{
    if(!arr.length)return;
    const mesh=new THREE.InstancedMesh(geo,posterMats[i],arr.length);
    for(let j=0;j<arr.length;j++)mesh.setMatrixAt(j,arr[j]);
    mesh.instanceMatrix.needsUpdate=true;mesh.castShadow=false;mesh.receiveShadow=false;
    mesh.computeBoundingSphere();world.add(mesh);
  });
}
function addWindow(g,x,y,z,sx,sy,sz,mat){const matrix=new THREE.Matrix4().compose(new THREE.Vector3(g.position.x+x,y,g.position.z+z),new THREE.Quaternion(),new THREE.Vector3(sx,sy,sz));(mat===darkWindow?darkWindowMatrices:brightWindowMatrices).push(matrix)}

function makeBuilding(x,z,w,d,h,kind=0,collide=true){
  const g=new THREE.Group();g.position.set(x,0,z);world.add(g);
  if(collide)addCollider(x,z,w,d);
  const zone=zoneOf(z);const palette=palettes[zone];
  const mat=toon(palette[Math.floor(rand()*palette.length)]);
  const trim=trims[zone];
  box(g,0,h/2,0,w,h,d,mat,true);
  // Rounded-looking stepped crown instead of a single hard box.
  box(g,0,h+.18,0,w+.3,.36,d+.3,trim,true);
  box(g,0,h+.72,0,w*.62,.85,d*.62,mat,true);
  if(zone===2)box(g,0,h+1.22,0,w*.3,.28,d*.3,mats.gold,true);
  // Ground-floor band and facade fins soften the silhouette.
  box(g,0,2.35,0,w+.14,.24,d+.14,zone===0?mats.tarp:trim,true);
  for(let fin=-1;fin<=1;fin+=2)box(g,fin*w*.46,h*.6,0,.22,h*.82,d+.2,trim,true);
  for(let yy=3.1;yy<h-1.2;yy+=3.6){
    for(let xx=-w/2+1.4;xx<w/2-1;xx+=2.35){
      if(rand()>.18){const wm=rand()>.4?(zone===2?goldWindowMat:windowMat):darkWindow;addWindow(g,xx,yy,d/2+.03,1.05,1.18,.08,wm);addWindow(g,xx,yy,-d/2-.03,1.05,1.18,.08,wm)}
    }
    for(let zz=-d/2+1.3;zz<d/2;zz+=2.65){
      if(rand()>.28){const wm=rand()>.5?(zone===2?goldWindowMat:windowMat):darkWindow;addWindow(g,w/2+.03,yy,zz,.07,1.08,1.02,wm);addWindow(g,-w/2-.03,yy,zz,.07,1.08,1.02,wm)}
    }
  }
  if(zone===0){
    // Patchwork awnings and tarps.
    if(rand()>.45)box(g,w*.18,3.1,d/2+.55,w*.5,.1,1.2,mats.tarp,true);
    if(rand()>.6)box(g,-w*.2,h+1.05,-d*.12,1,.9,1,mats.rust,true);
  }else if(zone===1){
    // Middle-tier balconies.
    if(kind%2===0)box(g,0,4.1,d/2+.4,w*.62,.14,.9,mats.concrete,true);
    if(kind%3===0)box(g,0,h+.9,0,.5,1.2,.5,mats.dark,true);
  }else{
    // Spire antennae and pale roof decks.
    if(kind%2===0)cylinder(g,w*.24,h+2,d*.1,.07,.11,4,mats.gold,6);
    box(g,0,h+.3,0,w*.78,.16,d*.42,mats.ivory,true);
  }
  // Sun-bleached propaganda layered over the ground-floor facades.
  if(prand()>.15)facadePosters(x,z,w,d,prand()>.5?'x':'z',prand()>.5?1:-1,1.55+prand()*1.25,3+Math.floor(prand()*4));
  if(prand()>.55)facadePosters(x,z,w,d,prand()>.5?'x':'z',prand()>.5?1:-1,2.2+prand()*.9,2+Math.floor(prand()*3));
  return g;
}
// Four blocks are replaced by enterable civic buildings; one becomes the Spire.
const buildingSpecs=[
  [-28,-28,20,20,24],[-49,-24,20,24,37],[-28,-53,20,20,31],[-49,-55,19,17,28],
  [28,-27,22,18,33],[51,-26,20,23,42],[51,-53,19,18,34],
  [-29,30,22,13,29],[-29,51,19,20,34],[28,28,21,19,31],[28,52,18,20,27]
];
buildingSpecs.forEach((s,i)=>makeBuilding(...s,i));
for(let i=0;i<26;i++){let x=-92+rand()*184,z=-100-rand()*31,w=7+rand()*14,h=24+rand()*55,d=7+rand()*13;makeBuilding(x,z,w,d,h,i+7,false)}
function addWindowInstances(matrices,material){if(!matrices.length)return;const mesh=new THREE.InstancedMesh(boxGeo,material,matrices.length);for(let i=0;i<matrices.length;i++)mesh.setMatrixAt(i,matrices[i]);mesh.instanceMatrix.needsUpdate=true;mesh.castShadow=false;mesh.receiveShadow=false;mesh.computeBoundingSphere();world.add(mesh)}
addWindowInstances(brightWindowMatrices,windowMat);addWindowInstances(darkWindowMatrices,darkWindow);

// Perimeter wall, checkpoint gate, and the green beyond.
const wallmat=new THREE.MeshStandardMaterial({color:'#747b71',roughness:1});
for(const x of [-88,-68,-48,-28,28,48,68,88]){box(world,x,5,-72,19,10,2.4,wallmat);addCollider(x,-72,19,2.4)}
for(const x of [-12.1,12.1]){box(world,x,5,-72,13,10,2.4,wallmat);addCollider(x,-72,13,2.4)}
for(const x of [-88,-68,-48,-28,28,48,68,88]){box(world,x,10.2,-72,20,.5,3.2,mats.dark);for(let z=-78;z<=-66;z+=4)box(world,x,10.6,z,.16,1.3,.16,mats.orange,false)}
box(world,0,8.3,-72,10,16,2.8,mats.dark);box(world,-5.7,8,-72,1,16,3.2,mats.concrete);box(world,5.7,8,-72,1,16,3.2,mats.concrete);box(world,0,15,-72,12,2,3.2,mats.concrete);
addCollider(-5.7,-72,1,3.2);addCollider(5.7,-72,1,3.2);
const gateLeft=box(world,-2.4,5.5,-72,4.7,11,.5,mats.rust);const gateRight=box(world,2.4,5.5,-72,4.7,11,.5,mats.rust);gateLeft.userData.dynamic=true;gateRight.userData.dynamic=true;
const gateBlocker={x1:-5.7,x2:5.7,z1:-73.4,z2:-70.6,open:false};colliders.push(gateBlocker);
box(world,0,13,-70,5.4,.15,.13,mats.neon,false);
const paradise=new THREE.Group();scene.add(paradise);
const greenGround=new THREE.Mesh(new THREE.PlaneGeometry(190,95,1,1),toon('#5d7651'));greenGround.rotation.x=-Math.PI/2;greenGround.position.set(0,-.42,-120);greenGround.receiveShadow=true;paradise.add(greenGround);
const river=new THREE.Mesh(new THREE.PlaneGeometry(125,12),mats.water);river.rotation.x=-Math.PI/2;river.rotation.z=-.16;river.position.set(0,-.28,-117);paradise.add(river);
for(let i=0;i<36;i++){let x=-92+rand()*184,z=-91-rand()*54;let h=12+rand()*22;cylinder(paradise,x,h*.35,z,.35,.55,h*.7,new THREE.MeshStandardMaterial({color:'#685544'}),7);sphere(paradise,x,h*.84,z,3+rand()*3,mats.leaf);sphere(paradise,x-1,h*.7,z+1,2.4,mats.green)}
for(let i=0;i<9;i++){let hill=sphere(paradise,-110+i*28,-3,-146-rand()*10,20+rand()*15,toon(i%2?'#627d57':'#7f926b'));hill.scale.set(1,.48,.8)}

// Street lamps, trash, rubble and neon.
const streetLampLights=[];
function lamp(x,z,color='#ffd09a'){
  const root=new THREE.Group();root.position.set(x,0,z);world.add(root);
  const towardStreet=x<0?1:-1;
  const glowMat=toon(color,{emissive:color,emissiveIntensity:2.6});
  // Cast base, tapered iron column, collars and a small service plate.
  cylinder(root,0,.14,0,.32,.42,.28,mats.dark,12);
  cylinder(root,0,.38,0,.17,.25,.24,mats.rust,10);
  cylinder(root,0,2.66,0,.065,.115,4.54,mats.dark,9);
  for(const y of [.58,1.35,4.02,4.92])cylinder(root,0,y,0,.1,.1,.075,mats.rust,9);
  box(root,0,1.15,towardStreet*.11,.15,.24,.05,mats.dark,false);
  // Curved gooseneck arm reaching over the pavement.
  const arm=cylinder(root,towardStreet*.42,5.08,0,.047,.052,.86,mats.dark,8);arm.rotation.z=Math.PI/2;
  sphere(root,towardStreet*.81,5.08,0,.075,mats.dark);
  const brace=cylinder(root,towardStreet*.42,4.82,0,.028,.032,.64,mats.dark,7);brace.rotation.z=Math.PI/2.55;
  // Lantern: patinated cage, warm glass and a four-sided rain cap.
  const head=new THREE.Group();head.position.set(towardStreet*.87,4.72,0);root.add(head);
  box(head,0,0,0,.42,.54,.34,glowMat,false);
  for(const sx of [-1,1]){
    box(head,sx*.225,0,0,.035,.68,.4,mats.dark,false);
    box(head,0,0,sx*.18,.46,.68,.035,mats.dark,false);
  }
  box(head,0,.31,0,.46,.06,.38,mats.dark,false);
  box(head,0,-.31,0,.48,.09,.4,mats.dark,false);
  const cap=new THREE.Mesh(new THREE.ConeGeometry(.34,.25,4),mats.dark);cap.position.y=.43;cap.rotation.y=Math.PI/4;head.add(cap);
  cylinder(head,0,.6,0,.04,.06,.12,mats.rust,7);
  const halo=new THREE.Sprite(new THREE.SpriteMaterial({map:fogTex,transparent:true,opacity:.28,color,depthWrite:false,blending:THREE.AdditiveBlending}));halo.scale.set(3.1,3.1,1);head.add(halo);
  // A low additive pool keeps the lamp readable on the wet road.
  const pool=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:fogTex,color,transparent:true,opacity:.3,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));pool.rotation.x=-Math.PI/2;pool.scale.set(8.4,8.4,1);pool.position.set(towardStreet*.87,.04,0);root.add(pool);
  const light=new THREE.PointLight(color,24,22,1.8);light.position.set(towardStreet*.87,4.45,0);root.add(light);streetLampLights.push(light);
  addCollider(x,z,.5,.5,'prop');
}
for(let z=-65;z<=65;z+=22){const zz=z===-21?-17.2:z;const c=zoneOf(zz)===0?'#ffb984':zoneOf(zz)===1?'#ffe0b0':'#eaf3d6';lamp(-9.9,zz,c);lamp(9.9,zz,c)}
// Two lamps frame the opening view and make the chapter-one street readable.
lamp(-9.9,14.2,'#ffb984');lamp(9.9,14.2,'#ffb984');
function rubble(x,z,s=1){box(world,x,.35,z,1.4*s,.7*s,1.1*s,mats.rust);box(world,x+.75*s,.25,z+.4*s,.7*s,.5*s,.65*s,mats.concrete)}
for(const p of [[-13,-15],[13,-16],[-16,22],[16,23],[-57,5],[57,8],[-44,39],[39,-39],[12,52],[-11,-43]])rubble(...p,.8+rand()*.6);
const trashMetal=new THREE.MeshStandardMaterial({color:'#4d5b55',metalness:.45,roughness:.72});
const bagMat=new THREE.MeshStandardMaterial({color:'#151d1b',roughness:1});
const trashSpots=[];
function trashCan(x,z,tipped=false){const g=new THREE.Group();g.position.set(x,tipped?.12:0,z);world.add(g);cylinder(g,0,.56,0,.37,.43,1.05,trashMetal,12);cylinder(g,0,1.12,0,.39,.39,.12,trashMetal,12);cylinder(g,0,1.22,0,.1,.13,.14,trashMetal,8);box(g,0,.72,0,.08,.42,.02,mats.dark,false);if(tipped){g.rotation.z=1.28;g.position.y=.42;sphere(g,.05,.15,0,.32,bagMat);sphere(g,.55,.1,.12,.22,bagMat)}else{sphere(g,.65,.2,.1,.3,bagMat);sphere(g,.42,.15,.22,.16,bagMat)}trashSpots.push({x,z});addCollider(x,z,tipped?1.1:.82,tipped?1.1:.82,'prop')}
[[7,18],[10.5,21],[-12,12],[-9,26],[21,14],[13,14],[44,-10],[7,-44],[35,15],[-6,48],[15.6,6],[42.5,14],[-14,38],[14,52]].forEach((p,i)=>trashCan(p[0],p[1],i%4===0));
const neonSigns=[],fires=[];
function neonSign(text,x,y,z,rotY,color='#d4ef6a',wd=5.2,ht=1.3){
  const c=document.createElement('canvas');c.width=512;c.height=128;const ctx=c.getContext('2d');
  let size=58;do{ctx.font=`700 ${size}px "Space Grotesk",sans-serif`;size-=2}while(ctx.measureText(text).width>452&&size>23);
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.shadowColor=color;ctx.shadowBlur=26;ctx.fillStyle=color;ctx.fillText(text,256,67);ctx.shadowBlur=8;ctx.fillText(text,256,67);
  const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
  const mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,toneMapped:false,side:THREE.DoubleSide});
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(wd,ht),mat);mesh.position.set(x,y,z);mesh.rotation.y=rotY;mesh.userData.dynamic=true;world.add(mesh);neonSigns.push({mesh,phase:rand()*7});return mesh;
}
// Shared materials so every burning bin merges into the same few draw calls.
const fireCharred=new THREE.MeshStandardMaterial({color:'#3b3f3b',metalness:.35,roughness:.9});
const fireHotRim=new THREE.MeshStandardMaterial({color:'#6f2c19',emissive:'#ff5a20',emissiveIntensity:.45,roughness:.9});
const fireFlameMats=[
  new THREE.MeshBasicMaterial({color:'#ff5c1e',transparent:true,opacity:.34,blending:THREE.AdditiveBlending,depthWrite:false}),
  new THREE.MeshBasicMaterial({color:'#ffa338',transparent:true,opacity:.46,blending:THREE.AdditiveBlending,depthWrite:false}),
  new THREE.MeshBasicMaterial({color:'#ffe6b0',transparent:true,opacity:.66,blending:THREE.AdditiveBlending,depthWrite:false})
];
function barrelFire(x,z){
  const g=new THREE.Group();g.position.set(x,0,z);world.add(g);
  // A dented bin with its lid knocked askew, packed with burning refuse.
  cylinder(g,0,.58,0,.42,.48,1.1,fireCharred,12);
  cylinder(g,0,1.15,0,.45,.45,.11,fireCharred,12);
  for(let i=0;i<3;i++)box(g,(i-1)*.18,.78,.38,.2,.5,.05,mats.dark,false);
  const lid=cylinder(g,.52,.28,.18,.46,.46,.08,fireCharred,12);lid.rotation.x=.35;lid.rotation.z=.42;
  sphere(g,-.34,.18,.16,.28,bagMat);sphere(g,.18,.14,-.3,.24,bagMat);
  box(g,.06,.82,.34,.5,.06,.34,mats.dark,false);
  const flameMats=fireFlameMats;
  // Hot rim and coals make the bin read as burning rather than painted.
  const hotRim=fireHotRim;
  cylinder(g,0,1.13,0,.45,.45,.07,hotRim,12);
  for(let i=0;i<5;i++){const coal=sphere(g,(rand()-.5)*.5,1.02,(rand()-.5)*.5,.055+rand()*.03,mats.orange);coal.material=hotRim}
  const flameGroup=new THREE.Group();flameGroup.position.y=1.02;flameGroup.userData.dynamic=true;g.add(flameGroup);
  const layers=[];
  for(let i=0;i<3;i++){
    const f=new THREE.Mesh(sphereGeo,flameMats[i]);f.castShadow=false;
    const s=.3-i*.065;f.scale.set(s,.58+i*.14,s);f.position.y=.2+i*.055;f.rotation.y=rand()*3;
    flameGroup.add(f);layers.push({mesh:f,base:s,height:.58+i*.14,phase:rand()*6,speed:[7.5,9.5,12][i]});
  }
  for(let i=0;i<6;i++){
    const tongue=new THREE.Mesh(sphereGeo,flameMats[i%2]);
    tongue.scale.set(.075,.28,.075);tongue.position.set((rand()-.5)*.48,.24+rand()*.3,(rand()-.5)*.48);
    flameGroup.add(tongue);layers.push({mesh:tongue,base:.075,height:.28,phase:rand()*6,speed:8+rand()*7,sway:true});
  }
  const glowMat=new THREE.SpriteMaterial({map:fogTex,color:'#ff8c42',transparent:true,opacity:.34,depthWrite:false,blending:THREE.AdditiveBlending});
  const glow=new THREE.Sprite(glowMat);glow.scale.set(2.1,2.1,1);glow.position.y=.35;flameGroup.add(glow);
  const l=new THREE.PointLight('#ff8d4f',14,10,2);l.position.set(x,1.35,z);scene.add(l);
  const emberMat=new THREE.MeshBasicMaterial({color:'#ffc26b',transparent:true,opacity:.9,depthWrite:false});
  const embers=[];
  const emberGroup=new THREE.Group();emberGroup.userData.dynamic=true;g.add(emberGroup);
  for(let i=0;i<8;i++){
    const e=new THREE.Mesh(sphereGeo,emberMat);e.scale.setScalar(.025+rand()*.02);
    e.position.set((rand()-.5)*.5,.9+rand()*1.3,(rand()-.5)*.5);emberGroup.add(e);
    embers.push({mesh:e,vy:.35+rand()*.65,drift:(rand()-.5)*.22,phase:rand()*6,life:rand()});
  }
  fires.push({group:g,flameGroup,layers,glow,glowMat,light:l,embers,phase:rand()*6,x,z});
  addCollider(x,z,.95,.95,'prop');
}
barrelFire(-13.8,27.2);barrelFire(6.4,44.6);barrelFire(-46,15.5);barrelFire(-14.9,20.6);

// Parked, abandoned cars. Everything here is solid.
const carPalette=['#6f5f4d','#4d5b5e','#75614f','#5d555e','#6b7059','#3d4d55','#7b6d55'];
function parkedCar(x,z,rot,color,abandoned=false){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  const bodyMat=toon(color);
  const darkMat=new THREE.MeshStandardMaterial({color:'#1a2325',roughness:.6});
  box(g,0,.62,0,1.92,.5,4.25,bodyMat,true);
  box(g,0,.94,-.18,1.72,.45,2.15,bodyMat,true);
  box(g,0,1.18,-.18,1.5,.12,1.95,darkMat,true);
  box(g,.96,.98,-.18,.03,.4,1.8,new THREE.MeshStandardMaterial({color:'#243b3d',roughness:.2,metalness:.4}),false);
  box(g,-.96,.98,-.18,.03,.4,1.8,new THREE.MeshStandardMaterial({color:'#243b3d',roughness:.2,metalness:.4}),false);
  for(const wz of [-1.42,1.42])for(const wx of [-.95,.95]){
    const wheel=cylinder(g,wx,.38,wz,.34,.34,.22,darkMat,12);wheel.rotation.z=Math.PI/2;
  }
  for(const lx of [-.62,.62])sphere(g,lx,.66,2.06,.12,mats.lit);
  box(g,0,.6,2.13,1.2,.18,.05,darkMat,false);
  if(abandoned){g.rotation.z=.03;box(g,0,1.28,-.2,.9,.06,.6,mats.rust,false)}
  addCollider(x,z,Math.abs(rot)>.5?4.5:2.05,Math.abs(rot)>.5?2.05:4.5);
}
parkedCar(-4.9,26,0,carPalette[0]);
parkedCar(-4.9,-16,0,carPalette[1]);
parkedCar(4.9,38,Math.PI,carPalette[2],true);
parkedCar(4.9,-36,0,carPalette[3]);
parkedCar(4.9,-56,0,carPalette[4],true);
parkedCar(-34,4.9,Math.PI/2,carPalette[5]);
parkedCar(43.5,4.9,Math.PI/2,carPalette[6]);
parkedCar(-46,-4.9,Math.PI/2,carPalette[0],true);
parkedCar(44,-4.9,Math.PI/2,carPalette[2]);
// A couple of extra wrecks are shuffled into safe road slots on every visit.
const spareCarSlots=[[-4.9,44,0],[-4.9,49,0],[4.9,18,0],[4.9,-28,0],[-24,4.9,Math.PI/2],[48.7,4.9,Math.PI/2],[-4.9,-64,0]];
for(let i=0;i<2;i++){
  const slot=spareCarSlots.splice(Math.floor(rand()*spareCarSlots.length),1)[0];
  parkedCar(slot[0],slot[1],slot[2],carPalette[Math.floor(rand()*carPalette.length)],rand()>.5);
}

// District and shop signs.
neonSign('NOODLE 24H',-17.82,4.1,27,Math.PI/2,'#ff9b76',5.1,1.1);
neonSign('SLEEP PODS',17.46,4.1,28,-Math.PI/2,'#d4ef6a',4.8,1.05);
neonSign('FIX / BODY',-17.84,4.2,-27,Math.PI/2,'#9fd9e2',4.7,1.05);
neonSign('MERIDIAN',17.46,4.35,1.8,-Math.PI/2,'#e8ddb5',4.4,.95);
neonSign('AURELIS',-17.84,4.55,-34,Math.PI/2,'#e9d79a',4.6,1.0);
neonSign('LOW QUARTER',-17.84,4.35,49,Math.PI/2,'#ff9b76',5.2,1.0);
neonSign('OPEN',-15.94,3.05,9.6,Math.PI/2,'#d4ef6a',2.1,.72);

// Two small merchants between districts.
box(world,-14.2,.65,31.7,3.2,1.3,2.1,mats.rust,true);box(world,-14.2,1.35,31.7,3.4,.14,2.3,mats.tarp,true);
box(world,14.6,.6,33.2,2.6,1.2,2,mats.dark,true);box(world,14.6,1.26,33.2,2.8,.12,2.2,mats.concrete,true);

// Interior construction.
const interiors=[];
const interiorFloor=toon('#444944');
const interiorWall=toon('#5a625b');
const warmBulb=toon('#ffdca0',{emissive:'#ffb45b',emissiveIntensity:2.2});
function interiorLamp(x,z,color='#ffd09a',power=16){
  // Hanging fixture with a proper shade so bulbs never read as floating orbs.
  const shade=new THREE.Mesh(new THREE.ConeGeometry(.3,.26,14,1,true),toon(color,{emissive:color,emissiveIntensity:.28,side:THREE.DoubleSide}));
  shade.position.set(x,3.94,z);world.add(shade);
  sphere(world,x,3.8,z,.085,warmBulb);
  box(world,x,4.62,z,.035,.9,.035,mats.dark,false);
  box(world,x,5.08,z,.42,.06,.42,mats.dark,false);
  const l=new THREE.PointLight(color,power*2.1,16,2);l.position.set(x,3.5,z);scene.add(l);
}
function glassWall(cx,cz,w,d,h,alongZ,wallMat,trim){
  // A wall with a real opening, a glass band and a full-length collision box:
  // sight and light pass through, the player does not.
  const len=alongZ?d:w,thick=alongZ?w:d;
  const winW=Math.min(6.2,Math.max(2.2,len-3)),y0=.95,y1=3.2;
  const seg=(off,segLen,yCenter,segH)=>{
    if(segLen<=.02||segH<=.02)return;
    if(alongZ)box(world,cx,yCenter,cz+off,thick,segH,segLen,wallMat,true);
    else box(world,cx+off,yCenter,cz,segLen,segH,thick,wallMat,true);
  };
  const sides=(len-winW)/2;
  seg(-(winW/2+sides/2),sides,h/2,h);
  seg(winW/2+sides/2,sides,h/2,h);
  seg(0,winW,y0/2,y0);
  seg(0,winW,(y1+h)/2,h-y1);
  const py=(y0+y1)/2;
  if(alongZ){
    box(world,cx,py,cz,thick*.2,y1-y0,winW-.08,clearGlassMat,false);
    box(world,cx,py,cz,thick*.46,.09,winW,trim,false);
    box(world,cx,py,cz,thick*.46,y1-y0,.09,trim,false);
  }else{
    box(world,cx,py,cz,winW-.08,y1-y0,thick*.2,clearGlassMat,false);
    box(world,cx,py,cz,winW,.09,thick*.46,trim,false);
    box(world,cx,py,cz,.09,y1-y0,thick*.46,trim,false);
  }
  addCollider(cx,cz,alongZ?thick:len,alongZ?len:thick,'wall');
}
function frontWindow(cx,cz,len,alongZ,thick,h,wallMat,trim){
  // Street-facing shop windows: solid glass band between a low sill and a
  // header, mullions every couple of metres, and one continuous collider.
  const y0=.9,y1=3.15;
  if(len<.6){ // too narrow — keep it as plain wall
    if(alongZ)box(world,cx,h/2,cz,thick,h,len,wallMat,true);
    else box(world,cx,h/2,cz,len,h,thick,wallMat,true);
    addCollider(cx,cz,alongZ?thick:len,alongZ?len:thick,'wall');
    return;
  }
  const seg=(yCenter,segH,mat,sw,sh,sd)=>box(world,cx,yCenter,cz,sw,sh,sd,mat,false);
  if(alongZ){
    seg(y0/2,y0,wallMat,thick,y0,len);
    seg((y1+h)/2,h-y1,wallMat,thick,h-y1,len);
    box(world,cx,(y0+y1)/2,cz,.08,y1-y0,len-.14,clearGlassMat,false);
    box(world,cx,y0-.03,cz,thick*.55,.08,len,trim,false);
    box(world,cx,y1+.03,cz,thick*.55,.08,len,trim,false);
    const posts=Math.max(1,Math.round(len/2.1));
    for(let i=0;i<=posts;i++)box(world,cx,(y0+y1)/2,cz-len/2+(len*i/posts),thick*.55,y1-y0,.07,trim,false);
  }else{
    seg(y0/2,y0,wallMat,len,y0,thick);
    seg((y1+h)/2,h-y1,wallMat,len,h-y1,thick);
    box(world,cx,(y0+y1)/2,cz,len-.14,y1-y0,.08,clearGlassMat,false);
    box(world,cx,y0-.03,cz,len,.08,thick*.55,trim,false);
    box(world,cx,y1+.03,cz,len,.08,thick*.55,trim,false);
    const posts=Math.max(1,Math.round(len/2.1));
    for(let i=0;i<=posts;i++)box(world,cx-len/2+(len*i/posts),(y0+y1)/2,cz,.07,y1-y0,thick*.55,trim,false);
  }
  addCollider(cx,cz,alongZ?thick:len,alongZ?len:thick,'wall');
}
function buildEnterableBuilding(o){
  const {x,z,w,d,h=5.5,doorSide,doorWidth=3.4,doorOffset=0}=o;
  const t=.6;
  const doorStyle=o.doorStyle==='glass'?'glass':'solid';
  const floor=o.floorMat?toon(o.floorMat.color.getHex()):interiorFloor;
  const wallMat=o.wallMat?toon(o.wallMat.color.getHex()):interiorWall;
  const rugMat=o.rugMat?toon(o.rugMat.color.getHex()):mats.dark;
  const trim=o.trimMat||mats.rust;
  box(world,x,-.035,z,w-.55,.11,d-.55,floor,false);
  box(world,x,.036,z,w-1.6,.02,d-1.6,rugMat,false);
  for(let i=-1;i<=1;i+=2){box(world,x,2.5,z+i*(d/2+.06),w+.28,.16,.12,trim,false);box(world,x,4.5,z+i*(d/2+.06),w+.34,.12,.12,trim,false);box(world,x+i*(w/2+.06),2.5,z,.12,.16,d+.28,trim,false);box(world,x+i*(w/2+.06),4.5,z,.12,.12,d+.34,trim,false)}
  const wall=(cx,cz,sw,sd)=>{box(world,cx,h/2,cz,sw,h,sd,wallMat,true);addCollider(cx,cz,sw,sd,'wall')};
  // Build the two walls without the doorway; the door face is assembled in the
  // branch below so the opening is a genuine gap, not a decorative layer.
  if(doorSide==='+x'||doorSide==='-x'){wall(x,z-d/2+t/2,w,t);wall(x,z+d/2-t/2,w,t)}
  else{wall(x-w/2+t/2,z,t,d-2*t);wall(x+w/2-t/2,z,t,d-2*t)}
  if(doorSide==='+x'||doorSide==='-x'){
    const sideX=doorSide==='+x'?x-w/2+t/2:x+w/2-t/2;glassWall(sideX,z,t,d-2*t,h,true,wallMat,trim);
    const faceX=doorSide==='+x'?x+w/2-t/2:x-w/2+t/2;const dc=z+doorOffset;
    frontWindow(faceX,(z-d/2+t+dc-doorWidth/2)/2,Math.max(.2,dc-doorWidth/2-(z-d/2+t)),true,t,h,wallMat,trim);
    frontWindow(faceX,(dc+doorWidth/2+z+d/2-t)/2,Math.max(.2,z+d/2-t-(dc+doorWidth/2)),true,t,h,wallMat,trim);
    box(world,faceX,(h+3.2)/2,dc,t,h-3.2,doorWidth,wallMat,true);
    box(world,faceX,3.25,dc-doorWidth/2-.09,.26,.2,doorWidth+.48,mats.rust,true);box(world,faceX,3.25,dc+doorWidth/2+.09,.26,.2,doorWidth+.48,mats.rust,true);
    box(world,faceX,3.28,dc,.24,.16,doorWidth+.55,mats.rust,false);
    const out=doorSide==='+x'?1:-1;box(world,faceX+out*.72,3.55,dc,1.5,.18,doorWidth+1.1,mats.dark,true);
    neonSign(o.sign.text,doorSide==='+x'?x+w/2+.05:x-w/2-.05,4.45,dc,doorSide==='+x'?Math.PI/2:-Math.PI/2,o.sign.color,o.sign.width||5.4,1.05);
    const dl=new THREE.PointLight(o.sign.color,8,10,2);dl.position.set(faceX+out*1.2,3.2,dc);scene.add(dl);
    const leafW=doorWidth-.18,leafH=3.08,hingeZ=dc-doorWidth/2+.08;
    const pivot=new THREE.Group();pivot.position.set(faceX,0,hingeZ);pivot.userData.dynamic=true;world.add(pivot);
    if(doorStyle==='glass'){
      box(pivot,0,leafH/2,leafW/2,.09,leafH,leafW,glassDoorMat,false);
      box(pivot,0,.07,leafW/2,.16,.14,leafW,trim,false);box(pivot,0,leafH-.07,leafW/2,.16,.14,leafW,trim,false);
      box(pivot,0,leafH/2,.05,.16,leafH,.12,trim,false);box(pivot,0,leafH/2,leafW-.05,.16,leafH,.12,trim,false);
      box(pivot,0,1.08,leafW-.22,.2,.05,.3,mats.gold,false);
    }else{
      box(pivot,0,leafH/2,leafW/2,.12,leafH,leafW,o.doorMat||trim,true);
      box(pivot,0,1.08,leafW-.2,.18,.06,.32,mats.gold,false);
    }
    const blocker=addCollider(faceX,dc,.34,doorWidth,'door');
    doors.push({pivot,blocker,rotSign:doorSide==='+x'?1:-1,x:faceX,z:dc,amount:0});
  }else{
    const sideZ=doorSide==='+z'?z-d/2+t/2:z+d/2-t/2;glassWall(x,sideZ,w-2*t,t,h,false,wallMat,trim);
    const faceZ=doorSide==='+z'?z+d/2-t/2:z-d/2+t/2;const dc=x+doorOffset;
    frontWindow((x-w/2+t+dc-doorWidth/2)/2,faceZ,Math.max(.2,dc-doorWidth/2-(x-w/2+t)),false,t,h,wallMat,trim);
    frontWindow((dc+doorWidth/2+x+w/2-t)/2,faceZ,Math.max(.2,x+w/2-t-(dc+doorWidth/2)),false,t,h,wallMat,trim);
    box(world,dc,(h+3.2)/2,faceZ,doorWidth,h-3.2,t,wallMat,true);
    box(world,dc-doorWidth/2-.09,3.25,faceZ,doorWidth+.48,.2,.26,mats.rust,true);box(world,dc+doorWidth/2+.09,3.25,faceZ,doorWidth+.48,.2,.26,mats.rust,true);
    box(world,dc,3.28,faceZ,doorWidth+.55,.16,.24,mats.rust,false);
    const out=doorSide==='+z'?1:-1;box(world,dc,3.55,faceZ+out*.72,doorWidth+1.1,.18,1.5,mats.dark,true);
    neonSign(o.sign.text,dc,4.45,doorSide==='+z'?z+d/2+.05:z-d/2-.05,doorSide==='+z'?0:Math.PI,o.sign.color,o.sign.width||5.4,1.05);
    const dl=new THREE.PointLight(o.sign.color,8,10,2);dl.position.set(dc,3.2,faceZ+out*1.2);scene.add(dl);
    const leafW=doorWidth-.18,leafH=3.08,hingeX=dc+doorWidth/2-.08;
    const pivot=new THREE.Group();pivot.position.set(hingeX,0,faceZ);pivot.userData.dynamic=true;world.add(pivot);
    if(doorStyle==='glass'){
      box(pivot,0,leafH/2,-leafW/2,.09,leafH,leafW,glassDoorMat,false);
      box(pivot,0,.07,-leafW/2,.16,.14,leafW,trim,false);box(pivot,0,leafH-.07,-leafW/2,.16,.14,leafW,trim,false);
      box(pivot,0,leafH/2,-.05,.16,leafH,.12,trim,false);box(pivot,0,leafH/2,-leafW+.05,.16,leafH,.12,trim,false);
      box(pivot,0,1.08,-leafW+.22,.2,.05,.3,mats.gold,false);
    }else{
      box(pivot,0,leafH/2,-leafW/2,.12,leafH,leafW,o.doorMat||trim,true);
      box(pivot,0,1.08,-leafW+.2,.18,.06,.32,mats.gold,false);
    }
    const blocker=addCollider(dc,faceZ,doorWidth,.34,'door');
    doors.push({pivot,blocker,rotSign:doorSide==='+z'?1:-1,x:dc,z:faceZ,amount:0});
  }
  box(world,x,h+.05,z,w+.02,.24,d+.02,o.roofMat||toon('#39413e'),true);
  for(let i=-1;i<=1;i++)box(world,x,h+.2,z+i*(d/3),w,.22,.22,mats.rust,false);
  for(let i=-1;i<=1;i++)box(world,x+i*(w/3),h+.2,z,.22,.22,d,mats.rust,false);
  box(world,x,h+.36,z-d/2,w+.1,.55,.25,mats.dark,false);box(world,x,h+.36,z+d/2,w+.1,.55,.25,mats.dark,false);
  const sideAxis=(doorSide==='+x'||doorSide==='-x')?'z':'x';
  const doorAxis=(doorSide==='+x'||doorSide==='-x')?'x':'z';
  const doorSign=doorSide[0]==='+'?1:-1;
  // Paper on the entrance face, kept clear of the doorway itself.
  facadePosters(x,z,w,d,doorAxis,doorSign,1.9+prand()*.55,3+Math.floor(prand()*3),doorOffset,doorWidth/2);
  // A second pile around the corner, so facades never read as a flat repeat.
  if(prand()>.2)facadePosters(x,z,w,d,sideAxis,prand()>.5?1:-1,1.75+prand()*.8,2+Math.floor(prand()*3));
  if(prand()>.55)facadePosters(x,z,w,d,doorAxis,doorSign,1.35+prand()*.4,2+Math.floor(prand()*2),doorOffset,doorWidth/2);
  if(prand()>.5)facadePosters(x,z,w,d,sideAxis,prand()>.5?1:-1,2.4+prand()*.5,2+Math.floor(prand()*2));
  const built={x,z,w,d,h,name:o.sign.text,wallMat,doorSide,doorWidth,doorOffset,signColor:o.sign.color};interiors.push(built);return built;
}
function propCollider(x,z,w,d){addCollider(x,z,w,d)}
function shelfUnit(x,z,w,h,mat,rows=4,alongX=true){
  box(world,x,h/2,z,alongX?w:.8,h,alongX?.8:w,mat,true);
  for(let i=1;i<=rows;i++){box(world,x,.35+i*(h/(rows+1)),z,alongX?w-.15:.86,.09,alongX?.86:w-.15,mats.dark,false)}
  propCollider(x,z,alongX?w:.8,alongX?.8:w);
}
function crate(x,z,s=1,mat=mats.rust){box(world,x,.35*s,z,.8*s,.7*s,.8*s,mat,true);box(world,x,.72*s,z,.84*s,.06,.84*s,mats.dark,false)}
function plant(x,z,s=1){cylinder(world,x,.35*s,z,.24*s,.32*s,.7*s,mats.rust,7);sphere(world,x,.95*s,z,.5*s,mats.green);sphere(world,x-.25*s,1.15*s,z+.1*s,.34*s,mats.leaf)}
function rug(x,z,w,d,color){const m=toon(color);box(world,x,.055,z,w,.025,d,m,false)}

// Extra dressing that makes every interior feel lived-in, cramped and layered.
function interiorDetail(b,opts={}){
  const {x,z,w,d,h}=b, papers=opts.papers??20, theme=opts.theme||'low';
  const avoid=opts.avoid||[];
  const minX=x-w/2+1.05,maxX=x+w/2-1.05,minZ=z-d/2+1.05,maxZ=z+d/2-1.05;
  const doorSide=b.doorSide;
  const blocked=(px,pz)=>{
    if(avoid.some(r=>px>r[0]-r[2]/2-.25&&px<r[0]+r[2]/2+.25&&pz>r[1]-r[3]/2-.25&&pz<r[1]+r[3]/2+.25))return true;
    return collidesAt(px,pz,.16);
  };
  const nearDoor=(px,pz)=>{
    if(doorSide==='+x')return px>maxX-1.8&&Math.abs(pz-(z+(b.doorOffset||0)))<(b.doorWidth||3.4)/2+.5;
    if(doorSide==='-x')return px<minX+1.8&&Math.abs(pz-(z+(b.doorOffset||0)))<(b.doorWidth||3.4)/2+.5;
    if(doorSide==='+z')return pz>maxZ-1.8&&Math.abs(px-(x+(b.doorOffset||0)))<(b.doorWidth||3.4)/2+.5;
    return pz<minZ+1.8&&Math.abs(px-(x+(b.doorOffset||0)))<(b.doorWidth||3.4)/2+.5;
  };
  // Exposed ceiling joists and dead cable drops.
  for(let i=0;i<4;i++)box(world,x,h-.26,z-d/2+1.6+i*(d-3.2)/3,w-1.1,.1,.1,mats.dark,false);
  for(let i=0;i<9;i++){
    const cx=minX+rand()*(maxX-minX),cz=minZ+rand()*(maxZ-minZ),len=.5+rand()*1.5;
    box(world,cx,h-.42-len/2,cz,.026,len,.026,mats.dark,false);
    if(i%3===0){const bulb=sphere(world,cx,h-.42-len,cz,.07,i%2?mats.lit:mats.orange);bulb.material.emissiveIntensity=1.1}
  }
  // Wall conduit and overlapping poster layers pinned to the inner faces.
  for(const side of [-1,1]){
    cylinder(world,x+side*(w/2-.42),h*.45,minZ+1.1,.042,.042,h*.72,mats.rust,6);
    if(doorSide==='+x'||doorSide==='-x'){
      const pz=z+side*(d/2-.612),rotY=side>0?Math.PI:0;
      posterCluster(x+(prand()-.5)*(w*.4),2.35,pz,rotY,2.6,4+Math.floor(prand()*3),.7);
      if(prand()>.4)posterCluster(x+(prand()-.5)*(w*.5),1.35,pz,rotY,1.8,2+Math.floor(prand()*2),.4);
    }else{
      const px=x+side*(w/2-.612),rotY=side>0?-Math.PI/2:Math.PI/2;
      posterCluster(px,2.35,z+(prand()-.5)*(d*.4),rotY,2.6,4+Math.floor(prand()*3),.7);
      if(prand()>.4)posterCluster(px,1.35,z+(prand()-.5)*(d*.5),rotY,1.8,2+Math.floor(prand()*2),.4);
    }
  }
  // Scattered papers and flattened cartons.
  for(let i=0;i<papers;i++){
    const px=minX+rand()*(maxX-minX),pz=minZ+rand()*(maxZ-minZ);
    if(nearDoor(px,pz)||blocked(px,pz))continue;
    const sheet=box(world,px,.076,pz,.16+rand()*.2,.008,.11+rand()*.14,i%4===0?mats.lit:mats.ivory,false);
    sheet.rotation.y=rand()*Math.PI;
  }
  for(let i=0;i<5;i++){
    const px=minX+.5+rand()*(maxX-minX-1),pz=minZ+.5+rand()*(maxZ-minZ-1);
    if(nearDoor(px,pz)||blocked(px,pz))continue;
    const flat=box(world,px,.1,pz,.45+rand()*.3,.16,.34+rand()*.2,i%2?mats.rust:mats.concrete,false);
    flat.rotation.y=rand()*.8;flat.rotation.z=(rand()-.5)*.08;
  }
  // Cans and bottles in the corners. Tipped ones are pure set-dressing.
  for(let i=0;i<7;i++){
    const px=minX+.3+rand()*(maxX-minX-.6),pz=minZ+.3+rand()*(maxZ-minZ-.6);
    if(nearDoor(px,pz)||blocked(px,pz))continue;
    const cn=cylinder(world,px,.12,pz,.055,.06,.18,i%2?mats.orange:mats.concrete,8);
    if(rand()>.45)cn.rotation.z=1.45;
  }
  // Stacked crates hug the walls, away from the doorway.
  const corners=[[minX+.8,minZ+.8],[maxX-.8,minZ+.8],[minX+.8,maxZ-.8],[maxX-.8,maxZ-.8]];
  for(const [cx,cz] of corners){
    if(nearDoor(cx,cz)||blocked(cx,cz))continue;
    const s=.5+rand()*.35;
    crate(cx,cz,s,theme==='high'?mats.gold:rand()>.5?mats.rust:mats.concrete);
    if(rand()>.4)crate(cx+.15,cz+.05,s*.65,mats.dark);
  }
  if(theme==='high'){
    for(let i=0;i<5;i++){
      const px=minX+rand()*(maxX-minX),pz=minZ+rand()*(maxZ-minZ);
      if(nearDoor(px,pz))continue;
      box(world,px,.08,pz,.45,.04,.32,mats.gold,false).rotation.y=rand()*Math.PI;
    }
  }
}

// ----- Interior furniture: layered, lived-in rooms -----
const woodMat=toon('#6d5643'),paleWood=toon('#8a735a'),fabricMats=[toon('#7a4e46'),toon('#4f6058'),toon('#7a6e4c'),toon('#5a5366')];
function armchair(x,z,rot=0,color='#5a4b3f'){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);const m=toon(color);
  box(g,0,.42,0,.92,.34,.86,m,true);box(g,0,.86,-.36,.92,.78,.16,m,true);box(g,0,.62,0,.78,.22,.72,toon('#3d3a33'),true);
  for(const s of [-1,1]){box(g,s*.46,.6,0,.09,.4,.78,m,true);box(g,s*.43,.22,.34,.08,.35,.08,mats.dark,true);box(g,s*.43,.22,-.34,.08,.35,.08,mats.dark,true)}
  addCollider(x,z,1.15,1.15,'prop');
}
function couch(x,z,rot=0,color='#5c5147'){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);const m=toon(color);
  box(g,0,.42,0,2.7,.36,1.0,m,true);box(g,0,.92,-.44,2.7,.9,.18,m,true);
  box(g,-1.3,.66,0,.14,.58,1.0,m,true);box(g,1.3,.66,0,.14,.58,1.0,m,true);
  for(let i=-1;i<=1;i++)box(g,i*.85,.66,.08,.78,.18,.75,toon('#4a463f'),true);
  box(g,0,.58,.1,2.4,.12,.8,toon('#6b5a4c'),false);
  addCollider(x,z,rot%Math.PI?1.2:2.9,rot%Math.PI?2.9:1.2,'prop');
}
function coffeeTable(x,z,w=1.4,d=.85,mat=woodMat){
  const g=new THREE.Group();g.position.set(x,0,z);world.add(g);
  box(g,0,.42,0,w,.08,d,mat,true);box(g,0,.2,0,w*.75,.05,d*.7,mats.dark,false);
  for(const sx of [-1,1])for(const sz of [-1,1])box(g,sx*(w/2-.12),.2,sz*(d/2-.1),.06,.4,.06,mats.dark,true);
  addCollider(x,z,w+.1,d+.1,'prop');
}
function diningSet(x,z,w=2.2,d=1.0,mat=woodMat){
  box(world,x,.76,z,w,.09,d,mat,true);
  for(const sx of [-1,1])for(const sz of [-1,1])box(world,x+sx*(w/2-.14),.38,z+sz*(d/2-.1),.08,.74,.08,mats.dark,true);
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const cx=x+sx*(w/2+.52),cz=z+sz*(d/2+.4);
    box(world,cx,.47,cz,.56,.07,.56,mat,true);box(world,cx,.78,cz-(sz*.24),.56,.56,.07,mat,true);
    for(const ax of [-1,1])for(const az of [-1,1])box(world,cx+ax*.21,.23,cz+az*.21,.055,.46,.055,mats.dark,true);
  }
  addCollider(x,z,w+.2,d+.2,'prop');
  for(const sx of [-1,1])for(const sz of [-1,1])addCollider(x+sx*(w/2+.52),z+sz*(d/2+.4),.62,.62,'prop');
}
function bedProp(x,z,rot=0,w=3.2,d=2.1,color='#6b5140'){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);const m=toon(color);
  box(g,0,.28,0,w,.5,d,mats.dark,true);box(g,0,.6,0,w-.22,.3,d-.24,m,true);
  box(g,0,.78,0,w-.3,.12,d-.4,toon('#8a7a66'),true);
  box(g,0,.9,-d/2+.35,w-.5,.14,.55,toon('#d7cdb6'),true);
  box(g,0,.8,d*.12,w-.35,.1,d*.52,toon(color),false);
  box(g,0,1.15,-d/2+.06,w,.9,.14,woodMat,true);
  addCollider(x,z,rot%Math.PI?d:w,rot%Math.PI?w:d,'prop');
}
function counterRun(x,z,w,d,rot=0,color='#6a6254'){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);const m=toon(color);
  box(g,0,.45,0,w,.9,d,m,true);box(g,0,.94,0,w+.12,.08,d+.12,mats.concrete,true);
  for(let i=-1;i<=1;i++)box(g,i*w*.28,.46,d/2+.02,w*.22,.62,.03,mats.dark,false);
  addCollider(x,z,rot%Math.PI?d:w,rot%Math.PI?w:d,'prop');
}
function cabinetProp(x,z,rot=0,h=2.0,w=.9,color='#5e5546'){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);const m=toon(color);
  box(g,0,h/2,0,w,h,.55,m,true);
  for(let i=0;i<2;i++)box(g,0,h*.3+i*h*.32,.29,w-.1,h*.27,.03,i%2?mats.rust:mats.dark,false);
  addCollider(x,z,rot%Math.PI?.65:w,rot%Math.PI?w:.65,'prop');
}
function tvSet(x,z,rot=0){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  box(g,0,.34,0,1.55,.68,.42,mats.dark,true);box(g,0,.46,.22,1.3,.5,.02,mats.glass,false);
  box(g,0,.78,0,1.35,.08,.34,mats.rust,false);for(let i=0;i<4;i++)box(g,(i-1.5)*.3,.84,.12,.18,.03,.04,i%2?mats.neon:mats.orange,false);
  addCollider(x,z,rot%Math.PI?.55:1.65,rot%Math.PI?1.65:.55,'prop');
}
function pendantLamp(x,z,y,color='#ffc98a'){
  cylinder(world,x,y+.5,z,.022,.022,1.0,mats.dark,5);
  const shade=new THREE.Mesh(new THREE.ConeGeometry(.36,.3,12,1,true),toon(color,{emissive:color,emissiveIntensity:.5,side:THREE.DoubleSide}));shade.position.set(x,y,z);world.add(shade);
  const bulb=sphere(world,x,y-.14,z,.11,warmBulb);bulb.material=warmBulb;
  const l=new THREE.PointLight(color,22,11,2);l.position.set(x,y-.1,z);scene.add(l);
}
function bookPile(x,z,s=1){
  for(let i=0;i<5;i++){const b=box(world,x+(rand()-.5)*.16,.09+i*.09*s,z+(rand()-.5)*.16,.4*s,.08*s,.3*s,i%2?mats.lit:mats.ivory,false);b.rotation.y=(rand()-.5)*.6}
}
function serverRack(x,z,rot=0){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  box(g,0,1.0,0,.75,2.0,.65,mats.dark,true);
  for(let i=0;i<7;i++){box(g,0,.25+i*.24,.34,.6,.16,.03,mats.glass,false);for(let j=0;j<3;j++)box(g,-.18+j*.18,.25+i*.24,.37,.035,.04,.02,i%3===0?mats.orange:mats.neon,false)}
  addCollider(x,z,.85,.75,'prop');
}
function waterCooler(x,z){
  cylinder(world,x,.55,z,.24,.28,1.1,mats.ivory,10);cylinder(world,x,1.2,z,.22,.2,.24,mats.glass,10);box(world,x,.94,z+.2,.16,.12,.06,mats.orange,false);
  addCollider(x,z,.55,.55,'prop');
}
function fridgeProp(x,z,rot=0){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  box(g,0,1.0,0,.9,2.0,.72,mats.ivory,true);box(g,0,1.1,.37,.76,.03,.03,mats.dark,false);box(g,.38,1.0,.38,.05,.5,.03,mats.dark,false);
  addCollider(x,z,rot%Math.PI?.8:1.0,rot%Math.PI?1.0:.8,'prop');
}
function cotProp(x,z,rot=0){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  box(g,0,.35,0,2.1,.16,.85,mats.rust,true);box(g,0,.48,0,1.95,.14,.75,toon('#7a7161'),true);box(g,0,.57,-.35,1.6,.14,.35,toon('#d3c8b0'),true);
  addCollider(x,z,rot%Math.PI?.95:2.2,rot%Math.PI?2.2:.95,'prop');
}
function pianoProp(x,z,rot=0){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  box(g,0,.72,0,2.1,.32,1.1,mats.dark,true);box(g,0,1.05,-.34,2.1,.7,.32,mats.dark,true);
  for(let i=0;i<13;i++)box(g,-.9+i*.15,.9,.32,.11,.05,.22,mats.ivory,false);
  box(g,0,.36,0,1.9,.55,.9,toon('#2d3130'),true);
  addCollider(x,z,rot%Math.PI?1.2:2.2,rot%Math.PI?2.2:1.2,'prop');
}
function wallFrames(b,theme='low'){
  const {x,z,w,d,h}=b;const colors=theme==='high'?['#e2c477','#b7b5a6','#7c4438']:theme==='mid'?['#9fe4d4','#e3c77d','#8a9a90']:['#ff9b76','#bfe8a2','#d4c49a'];
  const zNear=z-d/2+.63,xNear=x-w/2+.63;
  for(let side of [-1,1]){
    for(let i=0;i<3;i++){
      const px=x+(side*w*.22)+i*1.2,mat=toon(colors[i%3],{emissive:colors[i%3],emissiveIntensity:.05});
      box(world,px,h*.44,zNear+.04,.85,.62,.05,mat,false);
      box(world,px,h*.44,zNear+.075,.68,.46,.02,mats.dark,false);
    }
    for(let i=0;i<2;i++){
      const pz=z+(side*d*.2)+i*1.5,mat=toon(colors[(i+1)%3]);
      box(world,xNear+.04,h*.42,pz,.05,.56,.72,mat,false);
      box(world,xNear+.075,h*.42,pz,.02,.42,.56,mats.dark,false);
    }
  }
}
function furnishArchiveRoom(){
  armchair(-32.8,19.6,2.4,'#6a4a3d');armchair(-30.0,20.2,2.0,'#5b5345');
  coffeeTable(-31.4,18.0,1.1,.7);bookPile(-33.8,20.5,.9);bookPile(-28.4,19.6,.7);
  cabinetProp(-19.0,17.0,Math.PI/2,1.7,.8,'#5b4d40');tvSet(-19.4,19.7,Math.PI/2);
  shelfUnit(-36.9,20.1,2.6,2.1,mats.rust,3,false);bookPile(-20.2,20.8,.8);
  pendantLamp(-27.5,13.8,4.3,'#ffc07f');pendantLamp(-22.5,19.2,4.25,'#e0a970');
  plant(-36.7,19.8,.7);wallFrames(archiveHouse,'low');
}
function furnishSignalHouse(){
  for(const x of [24.5,28.7,32.9]){chairProp(x,-2.8,0,toon('#4c5b56'));}
  diningSet(26.4,7.0,2.0,.9,toon('#6a7168'));
  serverRack(38.7,-2.6,Math.PI/2);waterCooler(36.3,-3.4);cabinetProp(19.2,-2.0,Math.PI/2,1.8,.8,'#4f5a56');
  cabinetProp(38.4,9.3,0,1.7,.8,'#4f5a56');bookPile(36.7,9.4,.8);
  chairProp(20.9,-1.4,Math.PI/2,toon('#4c5b56'));chairProp(20.9,7.4,-Math.PI/2,toon('#4c5b56'));
  tvSet(24.4,9.5,0);pendantLamp(27,2.4,4.2,'#cde9dd');pendantLamp(35.6,7.4,4.2,'#a5e3d0');
  plant(19.5,9.9,.6);wallFrames(signalHouse,'mid');
}
function furnishMarket(){
  counterRun(-50.0,34.2,6.6,.9,0,'#6c6555');stool(-58.4,33.0,.3);
  displayCase(-44.0,20.9,0);displayCase(-44.0,22.4,0);
  produceBin(-48.6,20.9);produceBin(-47.0,20.9);
  shoppingCart(-58.9,22.4);shoppingCart(-57.6,22.4);
  cabinetProp(-42.6,34.2,Math.PI/2,1.9,.9,'#53604f');
  crateStack(-59.0,34.6,.9);crateStack(-42.6,31.4,.8);barrelProp(-58.7,28.2);stool(-44.2,34.4);
  pendantLamp(-51,27,4.6,'#bee99e');pendantLamp(-45.2,33.6,4.4,'#d5d9b0');
  wallFrames(supermarket,'low');
}
function furnishPolice(){
  chairProp(-55.4,46.4,0,toon('#4b5c62'));chairProp(-54.6,50.3,Math.PI,toon('#4b5c62'));
  cabinetProp(-42.4,57.4,Math.PI/2,2.0,.9,'#4c5a5c');waterCooler(-42.4,45.0);
  cotProp(-43.8,58.4,Math.PI/2);cotProp(-43.8,45.2,Math.PI/2);
  cabinetProp(-59.5,56.2,Math.PI/2,1.8,.8,'#4c5a5c');bookPile(-58.7,56.2,.8);
  chairProp(-49.0,46.2,2.6,toon('#4b5c62'));cabinetProp(-47.0,59.0,0,1.7,.8,'#4c5a5c');
  box(world,-55.2,1.75,48.4,.5,.3,.35,mats.dark,false);box(world,-54.9,1.82,48.62,.18,.14,.03,mats.orange,false);
  pendantLamp(-55,47.4,5.2,'#c4d8d8');pendantLamp(-47,55.4,5.2,'#9ac9db');
  wallFrames(police,'mid');
}
function furnishPostOffice(){
  counterRun(50.2,31.3,6.4,.9,0,'#6d6451');
  cabinetProp(59.4,33.8,Math.PI/2,1.8,.9,'#6a6252');
  benchProp(46.2,19.3,0);benchProp(56.4,19.3,0);
  crate(57.2,20.8,.65,mats.rust);crate(58.0,20.9,.5,mats.concrete);
  chairProp(45.0,27.2,1.2,toon('#6a6252'));crate(58.0,34.2,.6,mats.rust);
  sphere(world,57.0,.48,30.6,.48,toon('#8a7a5e'));sphere(world,57.6,.42,31.1,.36,toon('#76684f'));
  bookPile(57.0,34.8,.8);plant(59.5,19.3,.6);
  box(world,50.2,1.0,31.3,.6,.18,.4,mats.ivory,false);box(world,50.2,1.12,31.3,.45,.04,.3,mats.dark,false);
  pendantLamp(51,27,4.5,'#e2c77a');pendantLamp(56,33.2,4.4,'#cdb476');
  wallFrames(postOffice,'mid');
}
function benchProp(x,z,rot=0){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  box(g,0,.48,0,2.2,.1,.5,woodMat,true);box(g,0,.74,-.23,2.2,.44,.1,woodMat,true);
  for(const s of [-1,1])box(g,s*.85,.24,0,.1,.48,.44,mats.dark,true);
  addCollider(x,z,rot%Math.PI?.6:2.3,rot%Math.PI?2.3:.6,'prop');
}
function furnishResidence(){
  couch(50.6,56.9,Math.PI,'#5a4b40');coffeeTable(50.4,54.2,1.8,.9);tvSet(50.4,51.9,0);
  armchair(54.9,56.4,Math.PI*.72,'#6a5140');
  counterRun(54.0,59.2,4.2,.72,0,'#6d6251');fridgeProp(59.0,54.6,Math.PI);
  for(const p of [[43.3,51.8],[43.3,53.4],[47.9,51.8],[47.9,53.4]])chairProp(p[0],p[1],p[0]>45.6?Math.PI:0,toon('#6a5140'));
  cabinetProp(59.8,50.0,Math.PI/2,1.6,.8,'#6b5442');bookPile(59.0,51.2,.8);stool(46.2,57.6,0,toon('#6a5140'));
  pendantLamp(51,51.4,4.3,'#ffc07f');pendantLamp(55,57.8,4.3,'#ffb66d');
  plant(42.9,44.8,.65);wallFrames(residence,'low');
}
function furnishSpire(){
  couch(23.6,-46.8,Math.PI/2,'#6d3f3a');coffeeTable(26.2,-46.8,1.7,.9,toon('#8a6b48'));
  armchair(28.6,-45.0,Math.PI,'#5c4941');
  diningSet(32.4,-53.8,2.0,.9,toon('#7b6748'));
  pianoProp(22.4,-58.8,Math.PI/2);cabinetProp(36.5,-58.9,Math.PI/2,1.9,.9,'#8a7c5f');
  cabinetProp(19.5,-46.6,Math.PI/2,1.8,.8,'#8a7c5f');tableProp(30.2,-47.4,.15,1.0,.7,toon('#8a6b48'));stool(29.2,-46.3);stool(31.2,-46.3);
  bookPile(35.9,-47.2,.8);plant(35.9,-50.2,.7);
  tvSet(30.9,-44.4,Math.PI);plant(19.9,-44.6,.8);plant(36.2,-44.4,.8);
  pendantLamp(25.6,-48.2,4.9,'#ffe3ad');pendantLamp(33.0,-57.2,4.8,'#e9d79b');
  wallFrames(spire,'high');
}
function produceBin(x,z){
  box(world,x,.38,z,1.3,.6,.9,mats.rust,true);box(world,x,.7,z,1.2,.1,.8,mats.dark,false);
  for(let i=0;i<4;i++)sphere(world,x-.42+i*.28,.78,z+(i%2?.1:-.1),.16,i%2?mats.green:mats.orange);
  addCollider(x,z,1.35,.95,'prop');
}
function shoppingCart(x,z){
  const g=new THREE.Group();g.position.set(x,0,z);world.add(g);
  box(g,0,.55,0,.62,.06,.95,mats.dark,false);box(g,0,.82,0,.62,.5,.9,mats.neon,false);
  for(const s of [-1,1]){box(g,s*.28,.5,0,.04,.55,.9,mats.dark,true);box(g,s*.2,.18,.35,.16,.08,.16,mats.dark,true);box(g,s*.2,.18,-.35,.16,.08,.16,mats.dark,true)}
  addCollider(x,z,.7,1.0,'prop');
}
  function displayCase(x,z,rot=0){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  box(g,0,.5,0,1.8,.9,.55,mats.dark,true);box(g,0,.98,0,1.85,.1,.6,mats.concrete,true);
  for(let i=0;i<3;i++)box(g,-.6+i*.6,1.4,0,.2,.8,.04,mats.glass,false);
  addCollider(x,z,rot%Math.PI?.65:1.9,rot%Math.PI?1.9:.65,'prop');
}

// Chapter one: Transit Archive — cramped public memory.
const archiveHouse=buildEnterableBuilding({x:-27,z:14,w:22,d:16,h:5.4,doorSide:'+x',doorWidth:3.4,doorStyle:'solid',sign:{text:'TRANSIT ARCHIVE',color:'#ffb37e',width:6.2},wallMat:new THREE.MeshStandardMaterial({color:'#5d5d52',roughness:.97}),floorMat:new THREE.MeshStandardMaterial({color:'#414843',roughness:.95}),trimMat:mats.rust,rugMat:new THREE.MeshStandardMaterial({color:'#4e4638',roughness:1})});
for(let i=0;i<7;i++){const x=-36.3+i*2.35;shelfUnit(x,7.1,2.1,2.7,mats.rust,5)}
for(let i=0;i<4;i++){const z=8.8+i*2.4;box(world,-37.1,1.15,z,1.15,2.2,1.7,mats.dark,true);for(let j=0;j<4;j++)box(world,-36.55,.6+j*.5,z,.05,.28,1.35,mats.lit,false)}
box(world,-25,1.0,18.4,3.4,.16,1.5,mats.concrete,true);box(world,-25,.48,18.4,2.8,.12,1.1,mats.dark,true);
for(const c of [[-27.4,18.4],[-22.6,18.4]]){box(world,c[0],.53,c[1],.55,.1,.55,mats.rust,true);box(world,c[0],.32,c[1],.1,.5,.1,mats.dark,true)}
for(let i=0;i<9;i++)box(world,-27.5+rand()*3,1.13,18.4-rand()*.5,.38,.03,.5,i%2?mats.lit:mats.concrete,false);
rug(-25,13.4,6,2.4,'#4a5148');
box(world,-19.8,.85,11.2,1.4,1.5,1.2,mats.dark,true);box(world,-19.8,1.65,11.2,1.2,.08,.8,mats.lit,false);
interiorLamp(-31.5,13.6,'#ffc88f');interiorLamp(-22,13.7,'#ffb87d');interiorLamp(-33,18,'#d7a06d',10);

// Chapter two: Signal House — clean, monitored middle-tier office.
const signalHouse=buildEnterableBuilding({x:29,z:3,w:22,d:16,h:5.2,doorSide:'-x',doorWidth:3.4,doorStyle:'glass',sign:{text:'THE SIGNAL HOUSE',color:'#9fe4d4',width:6.5},wallMat:new THREE.MeshStandardMaterial({color:'#4c5956',roughness:.97}),floorMat:new THREE.MeshStandardMaterial({color:'#3d4747',roughness:.95}),trimMat:mats.concrete,rugMat:new THREE.MeshStandardMaterial({color:'#4c5b56',roughness:1})});
box(world,29,2.0,-4.2,13,2.8,.3,mats.dark,true);
for(let i=0;i<9;i++){box(world,23.6+i*1.35,2.1,-4.0,1.1,.78,.08,mats.glass,false);box(world,23.6+i*1.35,2.1,-4.06,1.0,.62,.03,i%3?mats.neon:mats.orange,false)}
for(let i=0;i<3;i++){const x=24.5+i*4.2;box(world,x,.78,-1.6,3.4,.16,1.1,mats.dark,true);box(world,x,.4,-1.6,3,.7,.8,mats.concrete,true);box(world,x,1.12,-1.8,.7,.5,.65,mats.glass,false)}
for(let i=0;i<4;i++){box(world,37.4,1.0,-1+i*2.6,1.4,2,1.3,mats.dark,true);for(let j=0;j<4;j++)sphere(world,36.9,1.5,-1+i*2.6-.4+j*.25,.045,j%2?mats.neon:mats.orange)}
box(world,34.8,.55,8.2,2.2,1.0,1.5,mats.rust,true);box(world,34.8,1.1,8.2,1.9,.08,1.2,mats.lit,false);
plant(20.2,9.2,.9);plant(37.6,9.4,.75);rug(27,4.5,5.4,3,'#485752');
interiorLamp(23,1.2,'#cde9dd');interiorLamp(33,1.2,'#a5e3d0');interiorLamp(35,8.6,'#c8b899',9);
const signalDoorLight=new THREE.PointLight('#8fe0d0',6,9,2);signalDoorLight.position.set(17.1,3.1,3);scene.add(signalDoorLight);
const archiveDoorLight=new THREE.PointLight('#ff9e68',6,9,2);archiveDoorLight.position.set(-15.1,3.1,14);scene.add(archiveDoorLight);

// Chapter one: Market 09 — crowded shelves and cold cabinets.
const supermarket=buildEnterableBuilding({x:-51,z:27,w:20,d:18,h:5.6,doorSide:'-z',doorWidth:3.6,doorStyle:'glass',sign:{text:'MARKET 09',color:'#bfe8a2',width:5.2},wallMat:new THREE.MeshStandardMaterial({color:'#52624f',roughness:.96}),floorMat:new THREE.MeshStandardMaterial({color:'#777768',roughness:.95}),trimMat:mats.rust,rugMat:new THREE.MeshStandardMaterial({color:'#6b6a58',roughness:1})});
for(let row=0;row<5;row++){
  const z=23.2+row*2.35;
  shelfUnit(-51,z,8.8,1.7,row%2?mats.rust:mats.dark,4);
  for(let i=-3;i<=3;i++){box(world,-51+i*1.15,1.81,z-.4,.55,.22,.24,i%2?mats.orange:mats.lit,false);box(world,-51+i*1.15,1.38,z+.36,.5,.2,.22,i%3?mats.lit:mats.concrete,false)}
}
for(let i=0;i<4;i++){const z=23.4+i*2.4;box(world,-42.8,1.5,z,1.5,2.7,1.7,mats.dark,true);box(world,-43.6,1.55,z,.06,2.2,1.4,mats.glass,false);box(world,-42.8,2.75,z,1.55,.1,1.75,mats.lit,false)}
box(world,-58.4,.8,31.5,2.2,1.5,1.4,mats.dark,true);box(world,-58.4,1.6,31.5,1.9,.13,1.1,mats.rust,false);box(world,-58.4,1.05,31.5,.3,.35,.2,mats.lit,false);propCollider(-58.4,31.5,2.2,1.4);
box(world,-48.4,.6,19.6,1.2,1.1,.9,mats.rust,true);box(world,-47.2,.6,19.7,1,1.1,.8,mats.dark,true);
box(world,-53.6,.32,20.4,1.4,.6,.7,mats.concrete,true);box(world,-53.6,.62,20.4,1.5,.06,.8,mats.rust,false);
for(let i=0;i<5;i++){const z=22.8+i*2.6;box(world,-51,3.35,z,6,.04,.1,mats.dark,false);box(world,-51,3.05,z,1.1,.22,.05,new THREE.MeshStandardMaterial({color:'#d9d6bd',emissive:'#7d7a5a',emissiveIntensity:.5}),false)}
cylinder(world,-59.1,.5,23.2,.3,.34,.8,mats.rust,8);box(world,-58.8,.9,23.2,.08,.75,.08,mats.dark,false);
plant(-44,34.6,.7);rug(-51,20.7,5,1.6,'#5c5b4b');
interiorLamp(-51,27.6,'#bee99e',18);interiorLamp(-56,22,'#d5d9b0',8);

// Chapter one: Civic Police — authority running on old orders.
const police=buildEnterableBuilding({x:-51,z:52,w:19,d:17,h:6.2,doorSide:'-z',doorWidth:3.2,doorStyle:'glass',sign:{text:'CIVIC POLICE',color:'#9dc8d8',width:5.8},wallMat:new THREE.MeshStandardMaterial({color:'#46575a',roughness:.96}),floorMat:new THREE.MeshStandardMaterial({color:'#484f50',roughness:.95}),trimMat:mats.concrete,rugMat:new THREE.MeshStandardMaterial({color:'#3f4a4c',roughness:1})});
box(world,-55,.82,48.4,4.2,1.5,1.25,mats.dark,true);box(world,-55,1.63,48.4,3.9,.14,.95,mats.rust,false);box(world,-55,.6,47.9,1.2,.9,.8,mats.concrete,true);propCollider(-55,48.4,4.2,1.25);
for(let i=0;i<4;i++)box(world,-59.4,.55,45.4+i*2.5,1.2,.65,1.1,mats.dark,true);
box(world,-45.2,2.1,47.4,.16,3.4,7.4,mats.dark,true);
for(let i=0;i<12;i++){cylinder(world,-45.1,1.9,44.2+i*.55,.035,.035,3.6,mats.concrete,5);}
box(world,-43.4,.5,50.5,2.6,.85,1,mats.rust,true);box(world,-43.4,.95,50.5,2.4,.12,.85,mats.concrete,false);
for(let i=0;i<5;i++){box(world,-58.6+i*2.4,1.25,59.3,2.1,2.4,.55,mats.dark,true);for(let j=0;j<3;j++)box(world,-58.6+i*2.4,.65+j*.6,59.6,1.8,.3,.04,j%2?mats.lit:mats.concrete,false)}
box(world,-42.2,2.1,54.5,2.6,.1,3.4,mats.glass,false);box(world,-42.2,1.0,54.5,.7,2,.7,mats.dark,true);
box(world,-56,1.0,42.9,2.2,.1,1.2,mats.concrete,true);
interiorLamp(-55,45.8,'#c4d8d8',9);interiorLamp(-47,52,'#9ac9db',13);

// Chapter two: Post Office — the city's second, quieter surveillance.
const postOffice=buildEnterableBuilding({x:51,z:27,w:20,d:18,h:5.5,doorSide:'-z',doorWidth:3.4,doorStyle:'solid',sign:{text:'POST OFFICE',color:'#e3c77d',width:5.5},wallMat:new THREE.MeshStandardMaterial({color:'#666052',roughness:.96}),floorMat:new THREE.MeshStandardMaterial({color:'#56544a',roughness:.95}),trimMat:mats.concrete,rugMat:new THREE.MeshStandardMaterial({color:'#5a5443',roughness:1})});
for(let i=0;i<11;i++){for(let j=0;j<7;j++){box(world,42.5,1.0+j*.55,21+i*1.25,.35,.42,.95,mats.rust,false)}}
for(let i=0;i<4;i++){const x=44.5+i*3.4;box(world,x,1.0,34.2,3,1.9,.9,mats.rust,true);for(let j=0;j<3;j++)box(world,x,.6+j*.55,33.7,2.5,.3,.08,mats.dark,false)}
box(world,58.6,.85,26.5,2.4,1.4,7.2,mats.dark,true);box(world,58.6,1.62,26.5,2.1,.14,6.8,mats.rust,false);propCollider(58.6,26.5,2.4,7.2);
for(let i=0;i<7;i++){crate(45+i*1.7,23.3,.7+rand()*.5,i%2?mats.rust:mats.concrete)}
for(let i=0;i<6;i++){box(world,54.5,.55,20.2+i*.9,.8,.9,.55,mats.concrete,true);box(world,54.5,1.04,20.2+i*.9,.7,.06,.45,mats.rust,false)}
box(world,46.8,.7,28.4,1.8,.12,1.1,mats.dark,true);for(const wx of [-.7,.7])cylinder(world,46.8+wx,.3,29.3,.12,.12,.55,mats.dark,8);
box(world,43.6,.7,35.1,1.2,1.2,1.1,mats.dark,true);box(world,43.6,1.28,35.1,1,.05,.8,mats.orange,false);
interiorLamp(51,24,'#e2c77a',15);interiorLamp(57,32,'#cdb476',8);

// Chapter one: House 18 — one warm room in a cold tier.
const residence=buildEnterableBuilding({x:51,z:52,w:20,d:17,h:5.4,doorSide:'-z',doorWidth:2.8,doorStyle:'solid',sign:{text:'HOUSE 18',color:'#ffc08a',width:4.4},wallMat:new THREE.MeshStandardMaterial({color:'#62605a',roughness:.96}),floorMat:new THREE.MeshStandardMaterial({color:'#5a5549',roughness:.95}),trimMat:mats.rust,rugMat:new THREE.MeshStandardMaterial({color:'#6a5140',roughness:1})});
box(world,56.6,.38,47.2,4.0,.5,2.35,mats.concrete,true);box(world,56.6,.78,47.2,3.9,.28,2.25,mats.lit,false);box(world,56.6,1.0,46.2,3.8,.5,.4,mats.rust,true);propCollider(56.6,47.2,4,2.35);
box(world,45.6,.73,52.6,3.2,.15,1.8,mats.rust,true);for(const p of [[44.4,51.8],[44.4,53.4],[46.8,51.8],[46.8,53.4]]){box(world,p[0],.4,p[1],.18,.75,.18,mats.dark,true)}
box(world,45,.62,58.9,6.4,1.1,1.2,mats.dark,true);box(world,45,1.18,58.9,6.1,.1,1,mats.concrete,false);sphere(world,45,1.35,58.9,.16,mats.lit);
box(world,57.8,1.6,59.3,1.8,2.1,.7,mats.dark,true);box(world,57.8,.62,59.3,1.5,.55,.75,mats.concrete,true);box(world,57.8,2.68,59.3,1.9,.12,.8,mats.rust,false);
box(world,43.6,.55,49.8,1.1,.9,2.6,mats.rust,true);box(world,43.6,1.0,49.8,1.15,.18,2.5,mats.lit,false);
box(world,42.6,1.7,55.6,.12,1.8,2.8,mats.dark,true);box(world,42.52,1.8,55.6,.05,1.1,1.8,mats.glass,false);
for(let i=0;i<3;i++)box(world,50+i*1.4,3.3,48.5,.09,.03,5.6,mats.dark,false);box(world,48.5,3.0,48.5,1.5,.35,.05,mats.concrete,false);
plant(59,45.4,.8);rug(50,50.5,7,4,'#6a5140');
interiorLamp(51,51.6,'#ffc07f',16);interiorLamp(56,46,'#ffb66d',8);

// Chapter three: Aurelis Spire — the tier that owns the view.
const spire=buildEnterableBuilding({x:28,z:-52,w:19,d:18,h:6.4,doorSide:'+z',doorWidth:3.4,doorStyle:'glass',sign:{text:'AURELIS SPIRE',color:'#e9d79a',width:6.4},wallMat:new THREE.MeshStandardMaterial({color:'#9a9c92',roughness:.86}),floorMat:new THREE.MeshStandardMaterial({color:'#b7b5a6',roughness:.72}),trimMat:mats.gold,rugMat:new THREE.MeshStandardMaterial({color:'#6d4b42',roughness:1})});
for(const cx of [21.2,34.8])for(const cz of [-47,-52,-57]){cylinder(world,cx,3.2,cz,.35,.42,6.4,mats.ivory,10);box(world,cx,6.3,cz,.95,.2,.95,mats.gold,false);box(world,cx,.16,cz,1.1,.22,1.1,mats.gold,false);addCollider(cx,cz,.95,.95,'prop')}
box(world,28,3.1,-57.6,9,.35,3.6,mats.ivory,true);box(world,28,3.32,-57.6,8.5,.12,3.1,mats.gold,false);
box(world,28,.36,-57.4,7.6,.58,3.8,mats.dark,true);box(world,28,.68,-57.4,7.2,.1,3.4,mats.gold,false);propCollider(28,-57.4,7.6,3.8);
for(const ex of [22.5,33.5]){box(world,ex,2.2,-60.5,3.4,4.2,.25,mats.dark,true);box(world,ex,2.2,-60.36,3.1,3.8,.05,mats.gold,false);box(world,ex,2.2,-60.33,.06,3.7,1.7,mats.dark,false)}
box(world,28,.06,-50,2.2,.03,11.6,new THREE.MeshStandardMaterial({color:'#7c4438',roughness:1}),false);
box(world,21.8,.58,-49.2,1.4,.85,3.2,mats.rust,true);box(world,21.8,1.02,-49.2,1.35,.2,3.1,mats.lit,false);
box(world,21.8,.58,-52.6,1.4,.85,2.4,mats.rust,true);box(world,21.8,1.02,-52.6,1.35,.2,2.3,mats.lit,false);
box(world,35,.9,-48.4,1.5,1.5,3.4,mats.dark,true);box(world,35,1.68,-48.4,1.3,.12,3,mats.gold,false);for(let i=0;i<3;i++)cylinder(world,35,1.1,-49.4+i*.9,.07,.09,.32,mats.lit,7);
sphere(world,23.6,1.15,-55.2,.6,mats.gold);cylinder(world,23.6,.45,-55.2,.4,.6,.9,mats.dark,10);
for(let i=0;i<5;i++){const c=sphere(world,28,4.9,-51,.12,mats.lit);c.position.x=(i-2)*.45;c.position.y=4.9-Math.abs(i-2)*.16}
const chand=new THREE.PointLight('#ffe3ad',20,16,2);chand.position.set(28,4.2,-51);scene.add(chand);
plant(19.8,-59,.9);plant(36.2,-58.8,.9);rug(28,-48,4,3,'#74483e');
interiorLamp(24,-46,'#ffe3ad',8);interiorLamp(32,-54,'#e9d79b',8);

// Chapter one archive: an overloaded reading hall in the middle of the floor.
for(const t of [[-29.4,12.2,3.3],[-23,17.6,2.4]]){
  box(world,t[0],.82,t[1],t[2],.14,1.3,mats.rust,true);
  box(world,t[0],.9,t[1],t[2]-.1,.04,1.2,mats.dark,false);
  for(const lx of [-1,1])for(const lz of [-1,1])box(world,t[0]+lx*(t[2]/2-.25),.42,t[1]+lz*.5,.12,.8,.12,mats.dark,true);
  for(let i=0;i<5;i++){const s=box(world,t[0]-t[2]/2+.35+rand()*(t[2]-.7),.96,t[1]-.4+rand()*.75,.38,.035,.28,i%2?mats.lit:mats.ivory,false);s.rotation.y=rand()*.9}
  propCollider(t[0],t[1],t[2],1.3);
  for(const side of [-1,1]){
    const chair=box(world,t[0]+side*(t[2]/2+.75),.53,t[1],.55,.1,.55,mats.dark,true);
    chair.rotation.y=Math.PI/2;box(world,t[0]+side*(t[2]/2+.75),.86,t[1]-.2,.55,.65,.08,mats.rust,true);
  }
}
shelfUnit(-34.4,14.6,5.4,2.35,mats.rust,4,false);
for(let i=0;i<3;i++){box(world,-21.4,1.3+i*.55,18.9,2.4,.42,.55,mats.dark,true);for(let j=0;j<5;j++)box(world,-22.4+j*.5,1.3+i*.55,19.2,.34,.32,.06,i%2?mats.lit:mats.concrete,false)}
box(world,-24.8,.75,20.9,2.2,1.4,1.1,mats.dark,true);box(world,-24.8,1.52,20.9,2.05,.08,.95,mats.rust,false);
interiorLamp(-29.4,12.2,'#ffc88f',8);
furnishArchiveRoom();furnishSignalHouse();furnishMarket();furnishPolice();furnishPostOffice();furnishResidence();furnishSpire();
interiorDetail(archiveHouse,{papers:32,theme:'low',avoid:[[-34.4,14.6,1.2,5.6],[-29.4,12.2,4.2,1.7],[-23,17.6,3.2,1.7],[-25,13.4,6,2.4],[-19.8,11.2,1.7,1.4],[-21.4,18.9,2.8,1.1],[-24.8,20.9,2.5,1.3],[-31.4,18.2,3.4,2.8],[-19.3,18.4,2.2,4.2]]});
interiorDetail(supermarket,{papers:24,theme:'low',avoid:[[-51,27.9,9.2,10],[-42.8,27,2.1,8],[-58.4,31.5,2.4,1.7],[-50,34.2,6.8,1.2],[-44,21.6,1.3,3.2],[-47.8,20.9,3.2,1.2],[-58.2,22.4,2,1.3],[-48.4,19.6,2,1.4],[-53.6,20.4,1.7,1.1]]});
interiorDetail(police,{papers:22,theme:'mid',avoid:[[-55,48.4,4.6,1.8],[-59.4,49,1.5,8],[-45.2,47.5,1.1,8],[-43.4,50.5,2.9,1.3],[-58.6,59.3,12,1.1],[-56,42.9,2.8,1.5],[-43.8,51.8,1.3,5],[-42.4,57.4,1.2,2.2],[-42.4,45,1,1],[-55,47.5,3,1.5],[-54.6,50.2,1,1]]});
interiorDetail(signalHouse,{papers:16,theme:'mid',avoid:[[29,-4.2,14,1.1],[24.5,-1.6,3.6,1.4],[28.7,-1.6,3.6,1.4],[32.9,-1.6,3.6,1.4],[37.4,2.9,1.7,8],[34.8,8.2,2.4,1.7],[26.4,7,3.5,2.1],[24.4,9.5,2,1.7],[19.5,5,1.1,1.1],[38.7,-2.6,1.2,1.1],[19.2,-2,1.1,2.1],[19.5,10.4,1.2,1.2]]});
interiorDetail(postOffice,{papers:20,theme:'mid',avoid:[[42.5,27.2,1.1,14],[49.6,34.2,10,1.3],[58.6,26.5,2.7,7.7],[50,23.3,11,1.1],[54.5,22.4,1.1,5],[50.2,31.3,6.6,1.1],[46.2,19.3,2.5,1.1],[56.4,19.3,2.5,1.1],[46.8,28.4,2.1,1.3],[43.6,35.1,1.5,1.5],[59.4,33.8,1.2,2]]});
interiorDetail(residence,{papers:18,theme:'low',avoid:[[56.6,47.2,4.3,2.7],[45.6,52.6,3.5,2.1],[45,58.9,6.6,1.4],[57.8,59.3,2.1,1.1],[43.6,49.8,1.4,2.9],[42.6,55.6,.6,3.1],[50,50.5,7,4],[50.6,56.9,3.1,1.5],[50.4,54.2,2,1.1],[50.4,51.9,1.8,.9],[54.9,56.4,1.3,1.3],[54.6,59.2,5.3,1],[59,54.6,1.1,1.1],[43.3,52.6,1,3],[47.9,52.6,1,3]]});
interiorDetail(spire,{papers:14,theme:'high',avoid:[[21.2,-47,1.1,1.1],[21.2,-52,1.1,1.1],[21.2,-57,1.1,1.1],[34.8,-47,1.1,1.1],[34.8,-52,1.1,1.1],[34.8,-57,1.1,1.1],[28,-57.6,9.3,4],[28,-50,2.4,11.8],[21.8,-49.2,1.7,3.5],[21.8,-52.6,1.7,2.7],[35,-48.4,1.8,3.7],[23.6,-55.2,1.5,1.5],[23.6,-46.8,1.5,3.1],[26.2,-46.8,1.9,1.1],[28.6,-45,1.3,1.3],[32.4,-53.8,3.5,3],[22.4,-58.8,1.4,2.4],[37,-58.9,1.2,1.1],[31,-58.9,1.9,.9],[19.4,-44.6,1.2,1.2],[36.8,-44.4,1.2,1.2]]});

// Wet patches catch the handset beam and lamp light, making the streets read as
// reflective without adding a second render pass.
for(let i=0;i<36;i++){
  const x=-60+prand()*120,z=-60+prand()*120;
  if(insideInterior(x,z,.45)||(Math.abs(x)<6.6&&Math.abs(z)<6.6))continue;
  const p=new THREE.Mesh(new THREE.CircleGeometry(.4+prand()*.8,16),puddleMat);
  p.rotation.x=-Math.PI/2;p.rotation.z=prand()*Math.PI;p.position.set(x,.024,z);
  p.scale.set(1,.55+prand()*.8,1);p.receiveShadow=false;world.add(p);
}
buildPosterInstances();


// ----- Exterior street dressing: places to sit, shelters, carpets and clutter -----
function bench(x,z,rot=0,mat=woodMat){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  box(g,0,.5,0,2.3,.12,.55,mat,true);
  for(const s of [-1,1]){box(g,s*.9,.28,0,.12,.5,.5,mats.dark,true);box(g,s*.82,.82,-.22,.12,.66,.1,mat,true)}
  box(g,0,.78,-.25,2.1,.48,.1,mat,true);
  for(let i=-2;i<=2;i++)box(g,i*.42,.76,-.305,.05,.4,.03,mats.dark,false);
  box(g,0,.62,0,2.15,.05,.52,mats.rust,false);
  addCollider(x,z,rot%Math.PI?1:2.4,rot%Math.PI?2.4:1,'prop');
}
function chairProp(x,z,rot=0,mat=woodMat){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  box(g,0,.47,0,.55,.08,.55,mat,true);
  for(const sx of [-1,1])for(const sz of [-1,1])box(g,sx*.21,.23,sz*.21,.06,.46,.06,mats.dark,true);
  box(g,0,.77,-.24,.55,.56,.07,mat,true);
  addCollider(x,z,.62,.62,'prop');
}
function stool(x,z,rot=0,mat=woodMat){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  cylinder(g,0,.45,0,.24,.21,.09,mat,true);
  for(let i=0;i<3;i++){const a=i/3*Math.PI*2;cylinder(g,Math.sin(a)*.15,.22,Math.cos(a)*.15,.025,.035,.44,mats.dark,6)}
  addCollider(x,z,.5,.5,'prop');
}
function tableProp(x,z,rot=0,w=1.3,d=.8,mat=woodMat){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  box(g,0,.72,0,w,.09,d,mat,true);
  for(const sx of [-1,1])for(const sz of [-1,1])box(g,sx*(w/2-.12),.36,sz*(d/2-.1),.08,.7,.08,mats.dark,true);
  addCollider(x,z,rot%Math.PI?d:w,rot%Math.PI?w:d,'prop');
}
function streetRug(x,z,w,d,color,rot=0){const g=new THREE.Group();g.position.set(x,.045,z);g.rotation.y=rot;world.add(g);const m=toon(color);box(g,0,0,0,w,.025,d,m,false);box(g,0,.018,0,w*.82,.012,d*.7,toon('#2b3330'),false)}
function planterBox(x,z,s=1){
  const g=new THREE.Group();g.position.set(x,0,z);world.add(g);
  box(g,0,.3*s,0,.9*s,.6*s,.9*s,mats.rust,true);box(g,0,.62*s,0,.82*s,.06*s,.82*s,mats.dark,false);
  sphere(g,0,.9*s,0,.48*s,mats.green);sphere(g,-.2*s,1.1*s,.12*s,.3*s,mats.leaf);sphere(g,.24*s,1.02*s,-.2*s,.26*s,mats.leaf);
  addCollider(x,z,.95*s,.95*s,'prop');
}
function barrelProp(x,z){
  const g=new THREE.Group();g.position.set(x,0,z);world.add(g);cylinder(g,0,.48,0,.35,.4,.96,mats.rust,12);cylinder(g,0,.97,0,.36,.36,.09,mats.dark,12);
  addCollider(x,z,.78,.78,'prop');
}
function crateStack(x,z,s=1){
  crate(x,z,s);if(rand()>.45)crate(x+.1,z+.08,s*.65,rand()>.5?mats.concrete:mats.rust);propCollider(x,z,.95*s,.95*s);
}
function marketStall(x,z,color='#7a4e46'){
  const g=new THREE.Group();g.position.set(x,0,z);world.add(g);
  box(g,0,.85,0,3.1,.16,1.8,woodMat,true);
  for(const sx of [-1,1])for(const sz of [-1,1])box(g,sx*1.42,.43,sz*.78,.1,.86,.1,mats.dark,true);
  box(g,0,2.35,0,3.5,.1,2.2,toon(color),true);
  for(const sx of [-1,1])cylinder(g,sx*1.6,1.2,.9,.055,.065,2.4,mats.dark,6);
  for(let i=-1;i<=1;i++){box(g,i*1.0,1.02,.5,.55,.2,.4,i%2?mats.orange:mats.lit,false);box(g,i*.95,1.0,-.4,.5,.26,.34,i%2?mats.lit:mats.concrete,false)}
  addCollider(x,z,3.3,2.0,'prop');
}
function laundryLine(x,y,z,len,axis='z'){
  const g=new THREE.Group();g.position.set(x,y,z);world.add(g);
  box(g,axis==='z'?0:len/2,0,axis==='z'?len/2:0,axis==='z'?.04:len,.04,axis==='z'?len:.04,mats.dark,false);
  cylinder(world,x, y/2, z, .05,.06,y, mats.dark, 6);
  cylinder(world, axis==='z'?x:x+len, y/2, axis==='z'?z+len:z, .05,.06,y, mats.dark, 6);
  const colors=['#8a5a4c','#5d6a58','#7c7254','#675a72'];
  for(let i=0;i<4;i++){
    const t=.15+i*.22,px=axis==='z'?0:len*t,pz=axis==='z'?len*t:0;
    const cloth=box(g,px,-.42,pz,axis==='z'?.6:.04,.8,axis==='z'?.04:.6,toon(colors[i%4]),true);
    cloth.rotation.y=axis==='z'?0:Math.PI/2;
  }
}
function vendingMachine(x,z,rot=0){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  box(g,0,1.0,0,1.1,2.0,.7,mats.dark,true);box(g,0,1.45,.37,.9,1.0,.03,mats.glass,false);box(g,0,.62,.37,.86,.5,.04,mats.rust,false);
  for(let i=0;i<3;i++)for(let j=0;j<2;j++)box(g,-.24+j*.48,1.2+i*.3,.4,.18,.2,.04,i%2?mats.lit:mats.orange,false);
  box(g,.34,1.9,.4,.2,.16,.03,mats.neon,false);
  addCollider(x,z,rot%Math.PI?.8:1.2,rot%Math.PI?1.2:.8,'prop');
}
function busShelter(x,z,rot=0){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;world.add(g);
  for(const sx of [-1.5,1.5])box(g,sx,1.2,0,.1,2.4,.1,mats.dark,true);
  box(g,0,2.42,0,3.2,.1,1.3,mats.dark,true);box(g,0,2.34,0,3.0,.06,1.1,mats.lit,false);
  box(g,0,1.15,-.58,3.1,2.2,.06,mats.glass,false);box(g,0,.6,0,3.5,.1,.55,woodMat,true);
  addCollider(x,z,rot%Math.PI?1.4:3.4,rot%Math.PI?3.4:1.4,'prop');
}
// Benches and seats along the safe walking edges.
bench(-12.0,15.8,0);bench(12.3,37.4,0);bench(-12.1,-3.6,0);bench(12.2,-10.9,0);bench(-12.4,56.2,0);bench(12.5,54.4,0);
bench(-12.6,-38.2,0,mats.gold);bench(12.6,-56.4,0,mats.gold);
chairProp(-15.0,25.4,.7);chairProp(-11.9,28.9,-1.2);chairProp(7.9,42.1,-.8);chairProp(-14.8,19.4,1.4);
chairProp(15.1,16.8,-.6);chairProp(-14.4,42.6,1.0);chairProp(14.0,24.0,2.4);
tableProp(-13.7,35.0,.18,1.5,.9);tableProp(14.75,35.9,-.2,1.4,.85);tableProp(-12.3,30.2,.5,1.1,.75);
stool(-13.9,33.9);stool(-12.1,34.6);stool(15.1,37.2);stool(14.0,34.7);stool(-10.5,30.6);
streetRug(-12.9,24.4,3.2,2.5,'#6a4b43');streetRug(13.4,16.8,2.8,2.1,'#4f5c52');streetRug(-12.8,41.4,3.0,2.2,'#655b41');streetRug(14.2,-13.8,2.6,2.0,'#4a4f5e');
planterBox(11.6,27.8,.85);planterBox(-11.8,37.8,.8);planterBox(11.7,-3.4,.8);planterBox(-11.8,-26.9,.75);planterBox(12.0,49.4,.9);planterBox(-11.9,-46.2,.8);
barrelProp(-14.9,18.2);barrelProp(14.7,22.1);barrelProp(12.9,-14.4);barrelProp(-14.6,-18.9);barrelProp(-13.4,51.2);
crateStack(13.4,20.1,1);crateStack(-13.4,16.7,.9);crateStack(-12.8,-20.2,.85);crateStack(12.8,-25.8,.9);
marketStall(-13.3,46.6,'#70483f');marketStall(13.2,44.2,'#4d6457');
laundryLine(-14.6,3.6,12.0,3.8,'z');laundryLine(14.7,3.8,-31.0,3.4,'z');
vendingMachine(11.9,7.4,-Math.PI/2);vendingMachine(-11.9,-9.4,Math.PI/2);
busShelter(12.4,-17.4,Math.PI/2);busShelter(-12.4,60.6,Math.PI/2);
// Small curbside details that make the street feel inhabited.
for(const p of [[11.4,14.2],[-11.2,20.6],[11.9,-30.6],[-11.6,47.4]]){
  const pallet=new THREE.Group();pallet.position.set(p[0],.06,p[1]);world.add(pallet);
  for(let i=0;i<4;i++)box(pallet,0,.04,i*.2-.3,.9,.06,.14,paleWood,false);
  box(pallet,0,.1,0,.9,.05,.8,woodMat,false);
}


// ----- Characters: rounded, cel-shaded, anime-proportioned -----
const eyeGeo=new THREE.SphereGeometry(1,18,14);
const humanHeadGeo=new THREE.SphereGeometry(1,24,18);
function capsuleGeoMake(r,len){return new THREE.CapsuleGeometry(r,len,6,12)}
function buildHuman(o={}){
  const {skin='#c69a79',hair='#2f2724',hairStyle='short',outfit='jacket',cloth='#6f7569',pants='#333d3c',eyes='#4a3428',accent='#d4ef6a',accessory='',height=1}=o;
  const root=new THREE.Group();const body=new THREE.Group();root.add(body);
  const skinM=toon(skin),clothM=toon(cloth),pantsM=toon(pants),hairM=toon(hair),shoeM=toon('#202629'),accentM=toon(accent);
  const isSkirt=outfit==='dress'||outfit==='robe';
  // Legs, pivoted at the hips.
  const legs=[];
  for(const side of [-1,1]){
    const hip=new THREE.Group();hip.position.set(side*.125,.9,0);body.add(hip);
    const leg=new THREE.Mesh(capsuleGeoMake(.082,.58),isSkirt?toon(skin):pantsM);leg.position.y=-.38;hip.add(leg);
    const shoe=new THREE.Mesh(capsuleGeoMake(.09,.14),shoeM);shoe.rotation.z=Math.PI/2;shoe.position.set(0,-.79,.05);hip.add(shoe);
    legs.push(hip);
  }
  // Torso, neck and head.
  const torso=new THREE.Mesh(capsuleGeoMake(.225,.34),clothM);torso.position.y=1.18;torso.scale.z=.82;body.add(torso);
  cylinder(body,0,1.57,0,.075,.085,.12,skinM,8);
  const head=new THREE.Group();head.position.y=1.8;body.add(head);
  const skull=new THREE.Mesh(humanHeadGeo,skinM);skull.scale.set(.25,.272,.235);head.add(skull);
  sphere(head,-.245,.0,0,.045,skinM);sphere(head,.245,.0,0,.045,skinM);
  // Anime eyes: white, iris, pupil, brow.
  const whiteM=toon('#f7f2e6'),irisM=toon(eyes),pupilM=toon('#14181a'),browM=toon(hair);
  for(const side of [-1,1]){
    const w=new THREE.Mesh(eyeGeo,whiteM);w.position.set(side*.098,.012,.201);w.scale.set(.056,.067,.026);head.add(w);
    const ir=new THREE.Mesh(eyeGeo,irisM);ir.position.set(side*.098,.008,.222);ir.scale.set(.036,.047,.014);head.add(ir);
    const pu=new THREE.Mesh(eyeGeo,pupilM);pu.position.set(side*.098,.003,.233);pu.scale.set(.015,.025,.007);head.add(pu);
    const hl=new THREE.Mesh(eyeGeo,whiteM);hl.position.set(side*.108,.024,.238);hl.scale.set(.008,.01,.004);head.add(hl);
    box(head,side*.098,.062,.224,.108,.013,.012,pupilM,false);
    box(head,side*.098,.11,.207,.092,.015,.018,browM,false);
    sphere(head,side*.145,-.06,.202,.017,toon('#c98d85'));
  }
  sphere(head,0,-.035,.245,.028,skinM);box(head,0,-.11,.218,.07,.012,.012,toon('#7d4b45'),false);
  // Hair styles.
  const cap=new THREE.Mesh(new THREE.SphereGeometry(.27,24,16),hairM);cap.scale.set(1,.76,.9);cap.position.set(0,.1,-.06);head.add(cap);
  const fringe=(x,sx)=>{const f=new THREE.Mesh(eyeGeo,hairM);f.scale.set(sx,.055,.045);f.position.set(x,.202,.172);f.rotation.z=(x>0?-.22:.22);f.castShadow=true;head.add(f);return f};
  if(hairStyle==='short'||hairStyle==='crop'){fringe(-.09,.12,.055);fringe(.06,.14,.055);fringe(.18,.06,.05);box(head,-.24,-.05,.02,.04,.17,.12,hairM,false);box(head,.24,-.05,.02,.04,.17,.12,hairM,false)}
  else if(hairStyle==='long'){fringe(-.08,.16,.06);fringe(.1,.15,.06);const back=new THREE.Mesh(capsuleGeoMake(.14,.34),hairM);back.position.set(0,-.13,-.19);head.add(back);box(head,-.25,-.16,-.05,.05,.35,.16,hairM,false);box(head,.25,-.16,-.05,.05,.35,.16,hairM,false)}
  else if(hairStyle==='bun'){fringe(-.06,.2,.06);sphere(head,0,.23,-.18,.105,hairM)}
  else if(hairStyle==='ponytail'){fringe(-.08,.18,.06);const t=new THREE.Mesh(capsuleGeoMake(.075,.26),hairM);t.position.set(0,-.02,-.28);t.rotation.x=.28;head.add(t);sphere(head,0,.04,-.27,.075,hairM)}
  else if(hairStyle==='spiky'||hairStyle==='mohawk'){
    for(let i=-2;i<=2;i++){const c=cone(head,i*.085,.31,-.02+Math.abs(i)*.03,.055,.2,hairM,0,(i>0?-1:1)*.25);c.rotation.x=-.12}
    if(hairStyle==='spiky'){cone(head,-.15,.25,.03,.05,.16,hairM,0,.55);cone(head,.15,.25,.03,.05,.16,hairM,0,-.55);fringe(-.12,.1,.05);fringe(.1,.11,.05)}
  }
  else if(hairStyle==='bald'){box(head,0,.19,.12,.44,.06,.08,hairM,false)}
  // Outfit silhouettes.
  if(outfit==='coat'){
    const skirt=new THREE.Mesh(new THREE.CylinderGeometry(.235,.35,.8,18),clothM);
    skirt.position.set(0,.84,0);skirt.scale.z=.86;skirt.castShadow=true;skirt.receiveShadow=true;body.add(skirt);
    box(body,0,1.42,0,.44,.07,.34,accentM,false);
    box(body,0,1.19,.205,.035,.64,.02,mats.dark,false);
    box(body,0,.98,.21,.08,.06,.025,accentM,false);
  }else if(outfit==='jacket'){
    box(body,-.13,1.43,.135,.16,.16,.17,toon('#d8d2bf'),false);box(body,.13,1.43,.135,.16,.16,.17,toon('#d8d2bf'),false);
    box(body,0,1.18,.2,.035,.68,.02,mats.dark,false);box(body,0,1.0,.2,.09,.09,.03,accentM,false);
  }else if(outfit==='suit'){
    box(body,-.1,1.38,.16,.16,.2,.15,toon('#e7e3d7'),false);box(body,.1,1.38,.16,.16,.2,.15,toon('#e7e3d7'),false);
    box(body,0,1.22,.205,.07,.36,.025,accentM,false);box(body,0,1.05,.21,.18,.16,.03,accentM,false);
    box(body,0,1.42,0,.44,.08,.38,mats.dark,false);
  }else if(outfit==='uniform'){
    box(body,0,1.43,0,.46,.09,.38,mats.dark,false);box(body,-.22,1.36,.05,.12,.16,.3,accentM,false);box(body,.22,1.36,.05,.12,.16,.3,accentM,false);
    box(body,-.17,1.26,.215,.1,.09,.02,mats.gold,false);box(body,0,1.18,.215,.035,.65,.02,mats.dark,false);
  }else if(outfit==='rags'){
    box(body,-.12,1.02,.2,.2,.26,.03,toon('#7a6a54'),false);box(body,.1,.92,.21,.16,.2,.03,toon('#5b6256'),false);
    box(body,-.2,.8,.02,.18,.2,.34,clothM,true);box(body,.2,.78,.02,.17,.17,.32,clothM,true);
  }else if(outfit==='apron'){
    const apronM=toon('#d8d1b8'),apronDark=toon('#b6ad92');
    box(body,0,1.03,.215,.34,.62,.03,apronM,false);
    box(body,-.12,1.36,.18,.05,.3,.025,apronM,false);box(body,.12,1.36,.18,.05,.3,.025,apronM,false);
    box(body,0,.96,.235,.2,.12,.02,apronDark,false);box(body,0,.7,.22,.1,.14,.02,accentM,false);
  }else if(outfit==='dress'){
    const skirt=new THREE.Mesh(new THREE.CylinderGeometry(.2,.43,.78,14),clothM);skirt.position.y=.77;body.add(skirt);
    box(body,0,1.42,.02,.45,.08,.36,accentM,false);
  }else if(outfit==='robe'){
    const skirt=new THREE.Mesh(new THREE.CylinderGeometry(.22,.48,1.1,14),clothM);skirt.position.y=.62;body.add(skirt);
    box(body,0,1.4,0,.46,.08,.38,accentM,false);
  }
  // Arms with hands, pivoted at the shoulders.
  const arms=[];
  for(const side of [-1,1]){
    const shoulder=new THREE.Group();shoulder.position.set(side*.3,1.43,0);body.add(shoulder);
    const arm=new THREE.Mesh(capsuleGeoMake(.062,.3),clothM);arm.position.y=-.21;shoulder.add(arm);
    sphere(shoulder,0,-.42,0,.075,skinM);
    shoulder.rotation.z=side*.1;
    arms.push(shoulder);
  }
  // Accessories.
  if(accessory==='glasses'){
    for(const side of [-1,1])box(head,side*.1,.015,.245,.12,.1,.015,mats.dark,false);
    box(head,0,.015,.247,.08,.018,.012,mats.dark,false);
  }else if(accessory==='cap'){
    cylinder(head,0,.245,-.01,.24,.24,.12,hairM,12);box(head,0,.2,.24,.34,.035,.28,hairM,false);
  }else if(accessory==='scarf'){
    cylinder(body,0,1.55,0,.19,.2,.11,accentM,12);box(body,.08,1.3,.19,.13,.42,.05,accentM,true);
  }else if(accessory==='mask'){
    box(head,0,-.1,.225,.3,.16,.04,toon('#d9d5c5'),false);
  }else if(accessory==='bandage'){
    box(head,-.18,.12,.13,.14,.08,.2,toon('#d8d0bc'),false);box(body,.18,1.2,.2,.16,.12,.04,toon('#d8d0bc'),false);
  }
  const rig={root,body,head,legs,arms,height,baseArmZ:.1};
  root.scale.setScalar(height);
  root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}});
  // Collapse the static detail on each articulated part (draw-call win, no
  // change to silhouette, shading or animation).
  batchPart(body);batchPart(head);
  for(const hip of legs)batchPart(hip);
  for(const shoulder of arms)batchPart(shoulder);
  return rig;
}
// Player avatar.
const player=new THREE.Group();scene.add(player);
const playerRig=buildHuman({skin:'#c99a78',hair:'#2b2523',hairStyle:'spiky',outfit:'coat',cloth:'#b06a4d',pants:'#26383a',eyes:'#3f6b64',accent:'#d4ef6a',accessory:'scarf',height:1.0});
player.add(playerRig.root);
// Worn courier backpack: pack body, roll, straps, buckles and a dangling token.
const packMat=toon('#3b4a42'),packTrim=toon('#27332f'),packStrap=toon('#1f2926');
const pack=new THREE.Group();pack.position.set(0,1.1,-.34);playerRig.body.add(pack);
box(pack,0,0,0,.46,.62,.26,packMat,true);
sphere(pack,0,.25,-.02,.23,packMat).scale.set(.225,.115,.129);
box(pack,0,.06,-.15,.44,.3,.05,packTrim,false);
box(pack,0,-.22,0,.42,.12,.27,packTrim,true);
box(pack,0,.3,0,.4,.14,.3,packTrim,true);
for(const s of [-1,1]){
  box(pack,s*.25,.02,0,.1,.46,.2,toon('#46564c'),true);
  box(pack,s*.31,.22,0,.015,.3,.16,mats.dark,false);
  // Shoulder straps arcing over the collarbone.
  const strap=box(playerRig.body,s*.19,1.34,.11,.075,.5,.06,packStrap,true);strap.rotation.x=-.16;strap.rotation.z=s*.1;
  box(playerRig.body,s*.19,1.08,.205,.08,.1,.04,packTrim,true);
}
cylinder(pack,0,.38,-.03,.12,.12,.34,toon('#6a5a46'),9).rotation.z=Math.PI/2;
sphere(playerRig.body,.3,1.48,.18,.035,mats.lit);
box(playerRig.body,.3,1.38,.19,.03,.16,.02,packStrap,false);
box(pack,0,-.06,.14,.18,.14,.02,mats.orange,false);
batchPart(pack);
player.position.set(0,0,15);player.rotation.y=Math.PI;

// ----- Labels and story terminals -----
const entities=[],labels=[],labelPos=new THREE.Vector3();
function makeLabel(text,color='#d4ef6a'){
  const c=document.createElement('canvas');c.width=512;c.height=128;const ctx=c.getContext('2d');
  ctx.clearRect(0,0,512,128);ctx.fillStyle='rgba(6,14,16,.82)';ctx.fillRect(4,4,504,120);ctx.strokeStyle=color;ctx.lineWidth=3;ctx.strokeRect(4,4,504,120);
  ctx.fillStyle=color;ctx.font='500 31px monospace';ctx.textAlign='center';ctx.fillText(text,256,77);
  const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,transparent:true,depthTest:false}));sp.scale.set(4.4,1.1,1);sp.userData.label=true;labels.push(sp);return sp;
}
function station({id,name,x,z,type='relay',clue='',code=[],puzzle='tone',lore='',accent=mats.neon}){
  const g=new THREE.Group();g.position.set(x,0,z);g.userData.dynamic=true;world.add(g);
  box(g,0,.55,0,1.6,1.1,.95,mats.dark);
  box(g,0,1.12,0,1.28,.12,.8,accent,false);
  box(g,0,1.43,-.22,.92,.58,.09,mats.glass,false);
  box(g,0,1.45,-.28,.7,.36,.025,mats.neon,false);
  for(let k=-1;k<=1;k++)cylinder(g,k*.5,.18,0,.09,.13,.36,mats.concrete,8);
  for(let k=-1;k<=1;k++)box(g,k*.36,1.66,.03,.06,.1,.6,mats.dark,false);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(1.1,.035,6,36),accent);ring.rotation.x=Math.PI/2;ring.position.y=.08;g.add(ring);
  const label=makeLabel(name,type==='gate'?'#ff906c':type==='spireDoor'?'#e9d79a':'#d4ef6a');label.position.set(0,2.55,0);label.userData.labelType='station';g.add(label);
  if(type==='relay'||type==='archive'){for(let i=0;i<3;i++){const orb=sphere(g,0,2.1,0,.105,accent);orb.userData.orb=true;orb.position.x=(i-1)*.26}}
  const obj={id,name,x,z,type,clue,code,puzzle,lore,group:g,active:false,interactRange:4.4};entities.push(obj);return obj;
}
const archive=station({id:'archive',name:'TRANSIT ARCHIVE',x:-27,z:14,type:'archive',puzzle:'tone',code:[1,0,3],accent:mats.orange,
  clue:'Ration shelves, scratched into the desk: MID → LOW → HUSH.',
  lore:'The pass is a sliver of the old city: a promise that movement was once a right, not a receipt.'});
const relay1=station({id:'relay1',name:'RELAY 01',x:-12,z:44,clue:'The low quarter shares its signal: LOW → HIGH → HUSH.',code:[0,2,3],puzzle:'tone',
  lore:'Relay 01 carries the low quarter’s old call. Three tones, no rank, no fee. The first honest thing the city ever gave away.'});
const relay2=station({id:'relay2',name:'RELAY 02',x:29,z:3,clue:'Three promises of the middle tier: clean street (3), locked door (1), quiet voice (5).',code:[3,1,5],puzzle:'dial',
  lore:'The middle tier runs on calibrated comfort. Every promise is numbered, and every number is a fence.'});
const relay3=station({id:'relay3',name:'RELAY 03',x:28,z:-56.4,clue:'The Spire keeps the outer ring lit and the core dark: WEST ON · INNER OFF · CORE OFF · EAST ON.',code:[1,0,0,1],puzzle:'circuit',accent:mats.gold,
  lore:'The Spire’s private circuit routes power outward and keeps the core dark. The dark is where the cost is stored.'});
const exit=station({id:'exit',name:'PERIMETER GATE',x:0,z:-64,type:'gate',accent:mats.orange});
// Checkpoint between the Low Quarter and the Middle Tier.
const checkpoint=(()=>{
  const g=new THREE.Group();g.position.set(4.8,0,13.4);world.add(g);
  box(g,0,1.25,0,1.7,2.5,1.3,mats.dark);box(g,0,2.18,-.68,.86,.5,.06,mats.glass,false);box(g,0,2.18,-.72,.7,.3,.02,mats.neon,false);
  box(g,1.2,.45,0,2.4,.12,.12,mats.rust,true);box(g,2.35,.85,0,.12,.8,.12,mats.orange,true);
  sphere(g,0,2.65,0,.09,mats.orange);
  const label=makeLabel('MERIDIAN CHECK','#e8ddb5');label.position.set(0,3.3,0);label.userData.labelType='station';g.add(label);
  addCollider(4.8,13.4,1.9,1.5,'prop');
  const obj={id:'checkpoint',name:'MERIDIAN CHECK',x:4.8,z:13.4,type:'checkpoint',group:g,interactRange:4.6};entities.push(obj);return obj;
})();
// Spire access marker outside its south door.
const spireDoor=(()=>{
  const g=new THREE.Group();g.position.set(28,0,-41.5);world.add(g);
  for(const sx of [-1.7,1.7]){cylinder(g,sx,1.2,0,.11,.15,2.4,mats.gold,8);sphere(g,sx,2.46,0,.13,mats.lit)}
  box(g,0,2.55,0,3.6,.12,.12,mats.gold,false);
  const label=makeLabel('SPIRE ACCESS','#e9d79a');label.position.set(0,3.3,0);label.userData.labelType='station';g.add(label);
  const obj={id:'spireDoor',name:'SPIRE ACCESS',x:28,z:-41.5,type:'spireDoor',group:g,interactRange:4.4};entities.push(obj);return obj;
})();

// ----- Great chapter gates and their levers -----
const chapterGates=[];
function makeGateLever(id,name,x,z,gate,requiredRelay,label){
  const g=new THREE.Group();g.position.set(x,0,z);g.userData.dynamic=true;world.add(g);
  box(g,0,.55,0,.72,1.1,.46,mats.dark,true);box(g,0,1.13,0,.8,.12,.54,mats.rust,false);
  const pivot=new THREE.Group();pivot.position.set(0,1.0,.2);g.add(pivot);
  cylinder(pivot,0,.34,0,.05,.06,.72,mats.rust,6);
  sphere(pivot,0,.72,0,.12,requiredRelay==='all'?mats.orange:mats.neon);
  box(g,0,1.33,-.1,.38,.16,.12,mats.dark,false);
  const lamp=sphere(g,0,1.26,.28,.055,mats.orange);
  const light=new THREE.PointLight('#ff906c',3,5,2);light.position.set(x,1.5,z);scene.add(light);
  const labelSprite=makeLabel(name,'#ff906c');labelSprite.position.set(0,2.2,0);labelSprite.scale.set(3.2,.8,1);labelSprite.userData.labelType='npc';g.add(labelSprite);
  batchPart(g);batchPart(pivot);
  const obj={id,name,x,z,type:'gateLever',group:g,pivot,lamp,light,gate,requiredRelay,interactRange:3.4,active:false};entities.push(obj);
  addCollider(x,z,.84,.6,'prop');
  return obj;
}
function makeChapterGate(o){
  const {z,name,sub,color,requiredRelay}=o;
  const g=new THREE.Group();g.position.set(0,0,z);g.userData.dynamic=true;world.add(g);
  const accent=toon(color,{emissive:color,emissiveIntensity:.7});
  const wings=o.wings||[[-14.3,8.1],[14.3,8.1]];
  for(const sx of [-1,1]){box(g,sx*10.0,4.3,0,1.3,8.6,2.1,mats.dark,true);box(g,sx*10.0,7.9,0,2.1,.7,2.7,accent,true);box(g,sx*10.0,6.6,0,1.5,.5,2.4,accent,false);for(let i=0;i<5;i++)box(g,sx*(10.6+i*.6),3.2,0.63,.5,.2,.04,i%2?mats.orange:accent,false)}
  for(const [wx,ww] of wings){
    box(g,wx,3.0,0,ww,6.0,1.2,mats.dark,true);addCollider(wx,z,ww,1.2,'wall');
    for(let i=0;i<4;i++)box(g,wx+ww/2-.35-i*.6,4.4,0.62,.22,1.4,.05,i%2?accent:mats.orange,false);
  }
  box(g,0,8.05,0,21.2,.75,2.3,mats.dark,true);
  box(g,0,8.0,.9,10.4,.16,.12,accent,false);
  box(g,0,7.6,.9,7.2,.1,.1,mats.orange,false);
  const hingeL=new THREE.Group();hingeL.position.set(-9.75,0,0);g.add(hingeL);
  const hingeR=new THREE.Group();hingeR.position.set(9.75,0,0);g.add(hingeR);
  const doorMat=toon('#485049');
  const doorL=box(hingeL,4.72,3.5,0,9.4,7.0,.55,doorMat,true);
  const doorR=box(hingeR,-4.72,3.5,0,9.4,7.0,.55,doorMat,true);
  for(const [hinge,dir] of [[hingeL,1],[hingeR,-1]]){
    for(let i=0;i<4;i++)box(hinge,dir*(1.1+i*2.1),3.5,.3,1.6,6.2,.06,toon('#3b443f'),false);
    for(let i=0;i<3;i++)box(hinge,dir*4.7,1.3+i*2.3,.32,8.0,.14,.08,i%2?mats.orange:accent,false);
    box(hinge,dir*4.7,3.5,.33,.25,6.6,.1,mats.dark,false);
    box(hinge,dir*9.24,3.5,.36,.12,6.7,.12,accent,false);
  }
  batchPart(g);batchPart(hingeL);batchPart(hingeR);
  const label=makeLabel(name,color);label.position.set(0,9.4,0);label.scale.set(5.4,1.35,1);label.userData.labelType='station';g.add(label);
  const subLabel=makeLabel(sub,'#a9b8af');subLabel.position.set(0,8.55,1.1);subLabel.scale.set(3.4,.74,1);subLabel.userData.labelType='npc';g.add(subLabel);
  const lampA=new THREE.PointLight(color,5,10,2);lampA.position.set(-9.7,7.4,z);scene.add(lampA);
  const lampB=new THREE.PointLight(color,5,10,2);lampB.position.set(9.7,7.4,z);scene.add(lampB);
  const blocker={x1:-9.7,x2:9.7,z1:z-.65,z2:z+.65,open:false,kind:'gate'};colliders.push(blocker);
  const lever=makeGateLever(name+' LEVER','LEVER',-6.6,z+2.6,o,requiredRelay,color);
  const gate={...o,group:g,hingeL,hingeR,blocker,lever,openT:0,opening:false,opened:false,clank:false};
  lever.gate=gate;
  chapterGates.push(gate);return gate;
}
const gateA=makeChapterGate({z:10,name:'MERIDIAN GATE',sub:'TIER II // CONTROLLED ACCESS',color:'#e8ddb5',requiredRelay:'relay1',wings:[[-13.3,5.5],[14.3,7.4]]});
const gateB=makeChapterGate({z:-22,name:'AURELIS GATE',sub:'TIER III // PRIVATE ASCENT',color:'#e9d79a',requiredRelay:'relay2'});
// The final perimeter lever: only wakes once every relay is online.
const perimeterGate={openT:0,opening:false,opened:false,clank:false};
const perimeterLever=makeGateLever('PERIMETER RELEASE','RELEASE',7.6,-68.2,perimeterGate,'all','#ff906c');
function openChapterGate(gate,silent=false){
  if(!gate||gate.opened)return;
  gate.opened=true;gate.opening=true;
  if(!silent){showToast(`${gate.name} // UNSEALING`);say('The lever gives. Somewhere under the street, a counterweight begins to move.')}
  audio.machine(1);audio.tone(52,1.4,{type:'sawtooth',gain:.07,filter:220});
}
function openPerimeterGate(){
  if(perimeterGate.opened)return;
  perimeterGate.opened=true;perimeterGate.opening=true;
  setObjective(7);
  showToast('PERIMETER // RELEASING');
  say('All three signals answer at once. The gate lifts its teeth and shows you the green.');
  audio.machine(1);audio.tone(46,2.2,{type:'sawtooth',gain:.08,filter:180});
}

// ----- People of the three tiers -----
function makeNpc(o){
  const rig=buildHuman(o);
  const g=new THREE.Group();g.position.set(o.x,0,o.z);g.userData.dynamic=true;g.add(rig.root);world.add(g);
  if(o.pose==='slumped'){rig.body.rotation.z=.12;rig.body.position.y=-.04;rig.root.rotation.z=.035}
  if(o.pose==='lying'){rig.root.rotation.z=Math.PI/2.35;rig.root.position.set(.28,.09,0);g.rotation.y=o.yaw??-.5}
  else g.rotation.y=o.yaw??(rand()*Math.PI*2);
  const label=makeLabel(o.name,o.accent||'#d4ef6a');
  label.position.set(o.pose==='lying'?.45:0,o.pose==='lying'?1.55:2.45,0);label.scale.set(3.1,.78,1);label.userData.labelType='npc';g.add(label);
  const obj={id:o.id,name:o.name,x:o.x,z:o.z,type:'npc',role:o.role,lines:o.lines.slice(),choices:o.choices||null,replies:o.replies||null,group:g,rig,pose:o.pose||'stand',talkCount:0,talkClock:0,idlePhase:rand()*8,homeYaw:g.rotation.y,homeX:o.x,homeZ:o.z,walkTarget:null,activityTimer:rand()*2,activityClock:rand()*8,active:false,interactRange:3.6};
  entities.push(obj);return obj;
}
makeNpc({id:'npc-mara',name:'MARA',x:-31,z:17.4,role:'ARCHIVE KEEPER',skin:'#b98f6e',hair:'#b8b0a2',hairStyle:'bun',outfit:'coat',cloth:'#7d6653',eyes:'#5c4a3a',accent:'#ffb37e',accessory:'scarf',choices:[['Ask about the pass','Where should I begin?'],['Ask about the archive','What happened to this place?']],replies:[
  'Begin with the scratched ration order: MID, LOW, HUSH. The terminal expects each tone in sequence.',
  'The archive was forgotten by the city, but never emptied. Keep your voice low; scanners listen for patterns.'],lines:[
  'The archive used to smell of rain and ticket ink. Now it remembers only the people who never came back.',
  'The pass is behind the desk. The terminal wants the old ration order: middle shelf, low shelf, hush.',
  'The lower city learned to speak in sequences. It was the only language the scanners never bothered to learn.']});
makeNpc({id:'npc-pell',name:'PELL',x:33.4,z:6.15,role:'SIGNAL ENGINEER',skin:'#b78966',hair:'#40342c',hairStyle:'crop',outfit:'uniform',cloth:'#53635f',eyes:'#5c4433',accent:'#9fe4d4',accessory:'bandage',pose:'slumped',choices:[['Ask about Relay 01','Where is the first relay?'],['Ask about the promises','Which numbers belong to the middle-tier relay?']],replies:[
  'The first relay is south of the low quarter plaza. The call is LOW, HIGH, HUSH.',
  'Clean street is 3, locked door is 1, and quiet voice is 5. Set all three dials in that order.'],lines:[
  'I ran the eastern line until the scanners started counting us like inventory.',
  'The Signal House is middle-tier property now. Their relay wants three promises, not three tones.',
  'Clean street, locked door, quiet voice. Number them in order and the current moves north.']});
makeNpc({id:'npc-sable',name:'SABLE',x:-13,z:25.2,role:'DISPLACED',skin:'#a87d5f',hair:'#3a302b',hairStyle:'long',outfit:'rags',cloth:'#665f50',eyes:'#4b3a2e',accent:'#d4ef6a',pose:'slumped',lines:[
  'They said the shelters were temporary. That was eleven winters ago.',
  'The middle tier gets clean streets. We get the rain that runs off them.',
  'Look for the archive. The poor keep their history in the only building the city forgot to watch.']});
makeNpc({id:'npc-ren',name:'REN',x:15.6,z:-19.8,role:'INJURED COURIER',skin:'#c09472',hair:'#26201d',hairStyle:'short',outfit:'jacket',cloth:'#5d5a52',eyes:'#3f5f55',accent:'#ff906c',pose:'slumped',lines:[
  'A patrol clipped me crossing into the middle tier. They apologised. Then they billed me for the drone.',
  'Relay 01 still answers if you give it the low quarter’s old call: low, high, hush.',
  'The gate is not a door. It is a receipt. You have to prove you are worth opening.']});
makeNpc({id:'npc-noma',name:'NOMA',x:7.4,z:-56.4,role:'NEARLY GONE',skin:'#9c7458',hair:'#2e2724',hairStyle:'long',outfit:'rags',cloth:'#4b514b',eyes:'#4d3a2d',accent:'#ff906c',pose:'lying',choices:[['Ask how to proceed','What should I do next?'],['Ask about the river','Can you still hear it?']],replies:[
  'Restore the Spire relay. Leave the inner core dark and bring the outer rings online.',
  'I remember the river more clearly than my own name. Follow the green, even when the city says no.'],lines:[
  'I can see the green from here. Just a sliver over the wall.',
  'The rich built their spire so high they cannot see us anymore. That was the point.',
  'Go. Tell the river I remember it.']});
makeNpc({id:'npc-kesh',name:'KESH',x:6.5,z:42.5,role:'SCAVENGER',skin:'#b88a63',hair:'#1f1c1a',hairStyle:'mohawk',outfit:'rags',cloth:'#6d6a52',eyes:'#6b5233',accent:'#e7c479',lines:[
  'Trade? Bent spoon, two buttons, a story. The story is the only thing that appreciates.',
  'Birds still eat from the bins. That is the last honest economy in this city.',
  'The checkpoint guards only look at your pass. They never look at your face.']});
makeNpc({id:'npc-ori',name:'ORI',x:-49,z:21.5,role:'MARKET CLERK',skin:'#c69b78',hair:'#6b4f38',hairStyle:'ponytail',outfit:'apron',cloth:'#5a7160',eyes:'#47604f',accent:'#bfe8a2',lines:[
  'The shelves are never full. We write shortages down and call them forecasts.',
  'Middle tier orders the same food we do. Ours just arrives without the label.',
  'If you are heading north, take something that smells like home. The checkpoint hates that.']});
makeNpc({id:'npc-voss',name:'VOSS',x:-47,z:55,role:'DISGRACED OFFICER',skin:'#b58c6a',hair:'#6f6a60',hairStyle:'bald',outfit:'uniform',cloth:'#4b5c62',eyes:'#3f4f52',accent:'#9dc8d8',accessory:'cap',lines:[
  'I wore the badge until it got heavier than the gun.',
  'The Meridian Check wants a completed low-quarter signal. Then it opens for exactly one person.',
  'Files in back are copied by hand. No one gives the orders anymore. We just keep obeying the last ones.']});
makeNpc({id:'npc-iya',name:'IYA',x:48,z:30,role:'POST RUNNER',skin:'#b98562',hair:'#3a2c24',hairStyle:'bun',outfit:'jacket',cloth:'#74684f',eyes:'#4f3d2b',accent:'#e3c77d',accessory:'cap',lines:[
  'Letters are the last objects that move without permission.',
  'Everything above the checkpoint is sorted twice. Once for delivery. Once for reading.',
  'The dead-letter bin is the only honest archive in the city.']});
makeNpc({id:'npc-dara',name:'DARA',x:-15,z:18.5,role:'CAFE WORKER',skin:'#c08a66',hair:'#4a2f23',hairStyle:'ponytail',outfit:'apron',cloth:'#7a6353',eyes:'#5c3f2a',accent:'#ff9b76',lines:[
  'Coffee is burnt, water is rationed, and the queue is still out the door.',
  'Middle-tier people tip in promises. I keep a jar.',
  'You look like you are walking somewhere with a reason. Take the alley, not the check.']});
makeNpc({id:'npc-joan',name:'JOAN',x:55,z:56,role:'HOUSE RESIDENT',skin:'#bb9070',hair:'#8b8578',hairStyle:'bun',outfit:'dress',cloth:'#78634f',eyes:'#5d4b39',accent:'#ffc08a',lines:[
  'This room was warm once. I remember because the bed stopped creaking.',
  'The Spire sends down its old furniture. We call it supply. They call it charity.',
  'Do not stay after dark. The patrols sleep, but the machines do not.']});
makeNpc({id:'npc-tamsin',name:'TAMSIN',x:12,z:6.5,role:'MIDDLE-TIER COMMUTER',skin:'#cfa385',hair:'#2b2523',hairStyle:'short',outfit:'suit',cloth:'#5b635e',eyes:'#3f5a63',accent:'#d9d0a8',accessory:'glasses',lines:[
  'I work eight hours for a view of the Spire. It is very efficient. I can see exactly where I am not allowed.',
  'The middle tier is comfortable. That is the trick. Comfort is a fence you do not notice.',
  'The Spire routes power to the outer rings. Keeps the core dark. Keeps us grateful.']});
makeNpc({id:'npc-hale',name:'HALE',x:-12,z:2,role:'TIER BROKER',skin:'#b48a6b',hair:'#5a3f2c',hairStyle:'short',outfit:'suit',cloth:'#6a6350',eyes:'#4b4a3c',accent:'#e8ddb5',accessory:'glasses',lines:[
  'The middle tier sells the illusion of arrival. Most of us are still paying for the elevator.',
  'There is a ledger in the Signal House. It connects every tier’s price to the same quiet number.',
  'A pass is just a receipt that learned to walk. Do not let them see you limping.']});
makeNpc({id:'npc-seraphine',name:'SERAPHINE',x:32,z:-50,role:'SPIRE DIRECTOR',skin:'#d0a586',hair:'#e6dfce',hairStyle:'long',outfit:'dress',cloth:'#2f3b3e',eyes:'#7b6a45',accent:'#e2c477',choices:[['Ask about Relay 03','How should the final circuit be set?'],['Ask about the gate','What keeps it closed?']],replies:[
  'Light the two outer circuits. Leave the inner west and core dark. Then submit the pattern.',
  'The gate is closed by debt and habit. Restore all three relays and it will remember another way to open.'],lines:[
  'From up here the lower city looks like weather. Something to be managed.',
  'The relay is a private circuit. Outer rings lit, inner ring dark. The dark is where we keep the cost.',
  'The gate was never locked for us. It was locked for the version of us that might come back.']});
makeNpc({id:'npc-callum',name:'CALLUM',x:22,z:-46,role:'SPIRE SECURITY',skin:'#8f6a4f',hair:'#1b1b1c',hairStyle:'short',outfit:'uniform',cloth:'#3b474b',eyes:'#5a5f4a',accent:'#e9d79a',accessory:'cap',lines:[
  'I keep the lobby quiet so the people above can hear themselves think.',
  'Three relays: one for each tier. The gate counts them like a debt.',
  'You have a pass. That means someone below still believes in paperwork.']});
makeNpc({id:'npc-aurel',name:'AUREL',x:26,z:-49,role:'SPIRE HEIR',skin:'#caa183',hair:'#2b2624',hairStyle:'spiky',outfit:'suit',cloth:'#303c40',eyes:'#6e6a50',accent:'#e2c477',lines:[
  'My father says the city is a machine for turning fear into rent.',
  'I do not know how to leave. They never taught us the way out, only the way up.',
  'If you open the gate, take someone with you who has never seen the river.']});
makeNpc({id:'npc-esme',name:'ESME',x:33,z:-44.6,role:'SPIRE GUEST',skin:'#c99b7c',hair:'#3d2b25',hairStyle:'long',outfit:'dress',cloth:'#5d4a52',eyes:'#624f42',accent:'#f0c987',lines:[
  'The chandelier is recycled. So is the charity.',
  'I heard the gate opens for anyone with a pass. Anyone. That is what frightens them.',
  'They keep the core dark up here so no one can see how much it costs to shine.']});

// Daily routines: the city keeps moving even when nobody is watching.
const npcPlans={
  'npc-mara':{type:'work',radius:1.3,crouch:.08},
  'npc-pell':{type:'work',radius:.7,crouch:.16},
  'npc-sable':{type:'idle'},
  'npc-ren':{type:'idle'},
  'npc-noma':{type:'lie'},
  'npc-kesh':{type:'work',radius:1.7,crouch:.3},
  'npc-ori':{type:'work',radius:1.3},
  'npc-voss':{type:'patrol',radius:4.4,speed:.52},
  'npc-iya':{type:'patrol',radius:3.4,speed:.58},
  'npc-dara':{type:'work',radius:2.2,speed:.62},
  'npc-joan':{type:'sit'},
  'npc-tamsin':{type:'patrol',radius:4.0,speed:.56},
  'npc-hale':{type:'patrol',radius:4.4,speed:.5},
  'npc-seraphine':{type:'idle'},
  'npc-callum':{type:'patrol',radius:4.2,speed:.52},
  'npc-aurel':{type:'sit'},
  'npc-esme':{type:'sit'}
};
for(const e of entities){
  if(e.type!=='npc')continue;
  e.plan=npcPlans[e.id]||{type:'idle'};
  if(e.id==='npc-joan'){e.x=54.9;e.z=56.2;e.group.position.set(e.x,0,e.z)}
  if(e.id==='npc-sable')crate(e.x,e.z,.55,mats.dark);
  if(e.id==='npc-aurel')armchair(e.x,e.z,.35,'#5c4941');
  if(e.id==='npc-esme')chairProp(e.x,e.z,Math.PI,toon('#5d4a52'));
}
function chooseNpcTarget(e){
  const r=e.plan.radius||2;
  for(let i=0;i<12;i++){
    const a=rand()*Math.PI*2,rad=.4+rand()*r;
    const tx=e.homeX+Math.sin(a)*rad,tz=e.homeZ+Math.cos(a)*rad;
    if(!collidesAt(tx,tz,.36)){e.walkTarget={x:tx,z:tz};e.activityTimer=2.4+rand()*3.4;return}
  }
  e.walkTarget={x:e.homeX,z:e.homeZ};e.activityTimer=1.8+rand()*2;
}


// ----- Animals: birds that peck and flee, cats that wander and accept affection -----
const birds=[];
function makeBird(x,z,color='#262e32',accent='#39454a'){
  const g=new THREE.Group();g.position.set(x,0,z);g.userData.dynamic=true;world.add(g);
  const bodyM=toon(color),wingM=toon(accent),bellyM=toon('#8d9a9a'),beakM=toon('#e0a23e'),legM=toon('#b8762f'),white=toon('#f7f2e6'),black=toon('#101416');
  const body=new THREE.Mesh(eyeGeo,bodyM);body.scale.set(.22,.2,.32);body.position.y=.5;g.add(body);
  const belly=new THREE.Mesh(eyeGeo,bellyM);belly.scale.set(.16,.15,.2);belly.position.set(0,.45,.14);g.add(belly);
  const neck=new THREE.Mesh(new THREE.CylinderGeometry(.085,.115,.2,10),bodyM);neck.position.set(0,.675,.15);neck.rotation.x=-.22;g.add(neck);
  const tail=new THREE.Group();tail.position.set(0,.55,-.3);tail.rotation.x=.25;g.add(tail);
  for(const [i,ry] of [[-1,.18],[0,0],[1,-.18]]){const f=new THREE.Mesh(eyeGeo,wingM);f.scale.set(.05,.018,.18);f.position.set(i*.055,0,-.08);f.rotation.y=ry;tail.add(f)}
  const head=new THREE.Group();head.position.set(0,.8,.22);g.add(head);
  const skull=new THREE.Mesh(eyeGeo,bodyM);skull.scale.set(.17,.165,.165);head.add(skull);
  const face=new THREE.Mesh(eyeGeo,bellyM);face.scale.set(.125,.11,.055);face.position.set(0,.005,.14);head.add(face);
  for(const side of [-1,1]){
    const w=new THREE.Mesh(eyeGeo,white);w.position.set(side*.076,.045,.148);w.scale.set(.05,.055,.03);head.add(w);
    const p=new THREE.Mesh(eyeGeo,black);p.position.set(side*.076,.045,.174);p.scale.set(.023,.031,.011);head.add(p);
    const hl=new THREE.Mesh(eyeGeo,white);hl.position.set(side*.085,.062,.183);hl.scale.set(.007,.008,.004);head.add(hl);
  }
  const beak=new THREE.Mesh(coneGeo,beakM);beak.scale.set(.075,.2,.075);beak.rotation.x=Math.PI/2;beak.position.set(0,-.03,.25);beak.castShadow=true;head.add(beak);
  const beakLow=new THREE.Mesh(coneGeo,toon('#b87828'));beakLow.scale.set(.06,.13,.04);beakLow.rotation.x=Math.PI/2;beakLow.position.set(0,-.075,.22);head.add(beakLow);
  const legs=[];
  for(const side of [-1,1]){
    const hip=new THREE.Group();hip.position.set(side*.078,.35,.02);g.add(hip);
    const shin=new THREE.Mesh(new THREE.CylinderGeometry(.017,.022,.3,6),legM);shin.position.y=-.14;hip.add(shin);
    const footGroup=new THREE.Group();footGroup.position.y=-.3;hip.add(footGroup);
    const foot=new THREE.Mesh(eyeGeo,legM);foot.scale.set(.055,.018,.105);foot.position.set(0,0,.055);footGroup.add(foot);
    for(let t=-1;t<=1;t++){const toe=new THREE.Mesh(eyeGeo,legM);toe.scale.set(.014,.012,.07);toe.position.set(t*.035,0,.14);footGroup.add(toe)}
    legs.push({hip,side,footGroup});
  }
  const wings=[];
  for(const side of [-1,1]){
    const pivot=new THREE.Group();pivot.position.set(side*.2,.58,-.02);pivot.rotation.z=side*.08;g.add(pivot);
    const wing=new THREE.Mesh(eyeGeo,wingM);wing.scale.set(.05,.14,.27);wing.position.set(0,-.06,-.05);pivot.add(wing);
    for(let i=0;i<3;i++){const feather=new THREE.Mesh(eyeGeo,wingM);feather.scale.set(.04,.022,.1);feather.position.set(0,-.17,-.15-i*.06);pivot.add(feather)}
    wings.push({pivot,side});
  }
  g.traverse(o=>{if(o.isMesh)o.castShadow=true});
  g.scale.setScalar(.72);
  body.userData.dynamic=true;
  batchPart(g);batchPart(head);batchPart(tail);
  for(const w of wings)batchPart(w.pivot);
  for(const l of legs){batchPart(l.hip);batchPart(l.footGroup)}
  const a={group:g,head,wings,tail,legs,body,state:'ground',home:{x,z},phase:rand()*6,heading:rand()*6.28,peck:0,walkT:rand()*3,flyT:0,step:rand()*6,vel:new THREE.Vector3(),x,z,lastCrow:-99};
  birds.push(a);return a;
}
makeBird(7,19.7);makeBird(10.5,22.3);makeBird(-12,12.9);makeBird(-6.4,49.2);makeBird(21,15.8);makeBird(44,-9.1);makeBird(-14,39.1);
function updateBirds(dt,t){
  for(const a of birds){
    const dx=player.position.x-a.group.position.x,dz=player.position.z-a.group.position.z,dist=Math.hypot(dx,dz);
    if(a.state==='ground'){
      if(dist<8.4&&dist>=4.8&&t-a.lastCrow>4.6){
        a.lastCrow=t;
        audio.crow(Math.max(.28,1-dist/15));
      }
      if(dist<4.8&&!gameEnded){
        a.state='fly';a.flyT=3.8+rand()*.7;a.flightTime=0;
        const inv=1/Math.max(.001,dist);
        const sprint=8.4+rand()*2.6;
        a.vel.set(dx*inv*sprint,6.2+rand()*1.7,dz*inv*sprint);
        if(dist<.4)a.vel.set(rand()*7-3.5,6.4,rand()*7-3.5);
        a.bank=0;a.group.position.y=Math.max(a.group.position.y,.02);
        const startleCrow=t-a.lastCrow>.5;
        a.lastCrow=t;
        if(startleCrow)audio.crow(Math.max(.34,1-dist/20));
        audio.flap(Math.max(.3,1-dist/22));
        continue;
      }
      a.walkT-=dt;
      if(a.walkT<=0){a.walkT=1.5+rand()*3;a.heading+=(rand()-.5)*2.8;a.peck=rand()>.42?1.8:0}
      const sp=a.peck>0?.045:.62;
      const nx=a.group.position.x+Math.sin(a.heading)*sp*dt,nz=a.group.position.z+Math.cos(a.heading)*sp*dt;
      if(Math.hypot(nx-a.home.x,nz-a.home.z)<2.6&&!collidesAt(nx,nz,.24)){a.group.position.x=nx;a.group.position.z=nz}
      else a.heading+=1.7;
      a.group.rotation.y+=(Math.atan2(Math.sin(a.heading-a.group.rotation.y),Math.cos(a.heading-a.group.rotation.y)))*(1-Math.exp(-dt*12));
      if(a.peck>0){
        a.peck-=dt;a.step+=dt*2;
        a.head.rotation.x+=(Math.sin(t*8+a.phase)*.06+Math.max(0,Math.sin(t*3.4+a.phase))*1.05-a.head.rotation.x)*(1-Math.exp(-dt*14));
        a.group.position.y=-Math.abs(Math.sin(t*7+a.phase))*.014;
        for(const l of a.legs){l.hip.rotation.x+=(l.side*.08-l.hip.rotation.x)*(1-Math.exp(-dt*10));l.footGroup.rotation.x*= .84}
      }else{
        // Alternating footfalls: hips lift, feet articulate, body bobs with each stride.
        a.step+=dt*16;
        const stride=Math.sin(a.step+a.phase*.3);
        a.head.rotation.x+=(Math.sin(a.step*2+a.phase)*.065-a.head.rotation.x)*(1-Math.exp(-dt*13));
        a.group.position.y=Math.abs(Math.sin(a.step*.5))*.026;
        for(const l of a.legs){
          const s=Math.sin(a.step+a.phase*.3+(l.side>0?Math.PI:0));
          l.hip.rotation.x+=(s*.74-l.hip.rotation.x)*(1-Math.exp(-dt*20));
          l.hip.position.y=.35+Math.max(0,s)*.042;
          l.footGroup.rotation.x+=((-s*.5+Math.max(0,-s)*.22)-l.footGroup.rotation.x)*(1-Math.exp(-dt*20));
        }
        a.body.rotation.z=stride*.038;
      }
      for(const w of a.wings)w.pivot.rotation.z+=((w.side*(.12+Math.sin(t*2.4+a.phase)*.035))-w.pivot.rotation.z)*(1-Math.exp(-dt*10));
      a.group.rotation.x=0;a.group.rotation.z*= .82;
    }else{
      a.flyT-=dt;a.flightTime=(a.flightTime||0)+dt;
      a.group.position.x+=a.vel.x*dt;a.group.position.z+=a.vel.z*dt;
      // Flapping sustains the climb, then the bird glides down to the next bin.
      a.vel.y-=3.8*dt;
      if(a.flyT>1.35&&a.group.position.y<4.4)a.vel.y+=5.6*dt;
      a.group.position.y=Math.max(0,a.group.position.y+a.vel.y*dt);
      const flap=Math.sin(t*31+a.phase);
      for(const w of a.wings)w.pivot.rotation.z=w.side*(.5+flap*1.18);
      for(const l of a.legs){l.hip.rotation.x+=(1.24-l.hip.rotation.x)*(1-Math.exp(-dt*12));l.footGroup.rotation.x+=(.4-l.footGroup.rotation.x)*(1-Math.exp(-dt*12))}
      const heading=Math.atan2(a.vel.x,a.vel.z);
      const turn=Math.atan2(Math.sin(heading-a.group.rotation.y),Math.cos(heading-a.group.rotation.y));
      a.group.rotation.y+=turn*(1-Math.exp(-dt*10));
      a.bank+=(THREE.MathUtils.clamp(-turn*.85,-.38,.38)-a.bank)*(1-Math.exp(-dt*8));
      a.group.rotation.z=a.bank;
      a.group.rotation.x=-.14;
      a.body.rotation.z*=.9;a.body.rotation.x=Math.sin(t*12+a.phase)*.025;
      a.head.rotation.x+=(-.22-a.head.rotation.x)*(1-Math.exp(-dt*8));
      a.head.rotation.y=Math.sin(t*2.4+a.phase)*.08;
      if(dist<22&&Math.random()<dt*4.6)audio.flap(.45);
      if(a.flyT<=0){
        let best=trashSpots[Math.floor(rand()*trashSpots.length)],bestD=-1;
        for(const s of trashSpots){const d=Math.hypot(s.x-player.position.x,s.z-player.position.z);if(d>bestD){bestD=d;best=s}}
        a.home={x:best.x+rand()*2-1,z:best.z+rand()*2-1};
        a.group.position.set(a.home.x,0,a.home.z);a.group.rotation.set(0,rand()*Math.PI*2,0);
        a.state='ground';a.vel.set(0,0,0);a.walkT=1+rand()*2;a.peck=2;a.step=rand()*6;a.bank=0;
        for(const l of a.legs){l.hip.rotation.x=0;l.hip.position.y=.35;l.footGroup.rotation.x=0}
        a.body.rotation.set(0,0,0);a.head.rotation.set(0,0,0);
      }
    }
  }
}
const cats=[];
function findCatSpawn(x,z){
  const free=(px,pz)=>!insideInterior(px,pz,.3)&&!collidesAt(px,pz,.42);
  if(free(x,z))return {x,z};
  for(let r=.8;r<=12;r+=.65){
    for(let i=0;i<18;i++){
      const a=i/18*Math.PI*2,px=x+Math.cos(a)*r,pz=z+Math.sin(a)*r;
      if(free(px,pz))return {x:px,z:pz};
    }
  }
  return {x:0,z:15};
}
function makeCat(def,index){
  const spawn=findCatSpawn(def.x,def.z);
  const g=new THREE.Group();g.position.set(spawn.x,0,spawn.z);g.userData.dynamic=true;world.add(g);
  const bodyM=toon(def.color),stripeM=toon(def.stripe),whiteM=toon('#e6dcc4'),pinkM=toon('#c98d85'),darkM=toon('#181d1e'),eyeM=toon(def.eyes||'#b8d46a');
  const body=new THREE.Mesh(eyeGeo,bodyM);body.scale.set(.22,.2,.38);body.position.set(0,.4,-.02);g.add(body);
  const chest=new THREE.Mesh(eyeGeo,whiteM);chest.scale.set(.13,.15,.14);chest.position.set(0,.4,.27);g.add(chest);
  for(let i=0;i<3;i++)box(g,0,.585,-.1+i*.14,.29,.02,.05,stripeM,false);
  const head=new THREE.Group();head.position.set(0,.65,.33);g.add(head);
  const skull=new THREE.Mesh(eyeGeo,bodyM);skull.scale.set(.17,.16,.155);head.add(skull);
  const muzzle=new THREE.Mesh(eyeGeo,whiteM);muzzle.scale.set(.095,.07,.085);muzzle.position.set(0,-.05,.13);head.add(muzzle);
  for(const side of [-1,1]){
    const ear=cone(head,side*.071,.153,-.005,.027,.14,bodyM,0,side*.07);ear.scale.z=ear.scale.x*.55;
    const inner=cone(head,side*.071,.149,.017,.012,.078,pinkM,0,side*.07);inner.scale.z=inner.scale.x*.5;
    const w=new THREE.Mesh(eyeGeo,whiteM);w.position.set(side*.072,.038,.14);w.scale.set(.042,.048,.022);head.add(w);
    const ir=new THREE.Mesh(eyeGeo,eyeM);ir.position.set(side*.072,.033,.157);ir.scale.set(.025,.035,.012);head.add(ir);
    const p=new THREE.Mesh(eyeGeo,darkM);p.position.set(side*.072,.033,.166);p.scale.set(.009,.025,.006);head.add(p);
    const hl=new THREE.Mesh(eyeGeo,whiteM);hl.position.set(side*.08,.048,.169);hl.scale.set(.007,.008,.004);head.add(hl);
    box(head,side*.072,.082,.158,.078,.01,.01,stripeM,false);
  }
  const nose=new THREE.Mesh(eyeGeo,pinkM);nose.scale.set(.022,.018,.012);nose.position.set(0,-.03,.212);head.add(nose);
  for(const side of [-1,1]){box(head,side*.145,-.038,.155,.2,.006,.006,whiteM,false)}
  const legs=[];
  for(const lx of [-.135,.135])for(const lz of [-.17,.19]){
    const hip=new THREE.Group();hip.position.set(lx,.32,lz);g.add(hip);
    const leg=new THREE.Mesh(capsuleGeoMake(.037,.15),bodyM);leg.position.y=-.13;hip.add(leg);
    sphere(hip,0,-.24,.02,.044,whiteM);legs.push(hip);
  }
  const tail=new THREE.Group();tail.position.set(0,.47,-.38);g.add(tail);
  const t1=new THREE.Mesh(capsuleGeoMake(.036,.15),bodyM);t1.position.set(0,.02,-.08);t1.rotation.x=-.62;tail.add(t1);
  const t2=new THREE.Mesh(capsuleGeoMake(.029,.12),bodyM);t2.position.set(0,.15,-.16);t2.rotation.x=-.3;tail.add(t2);
  const tip=new THREE.Mesh(eyeGeo,stripeM);tip.scale.set(.038,.034,.048);tip.position.set(0,.23,-.18);tail.add(tip);
  g.scale.setScalar(.84);
  g.traverse(o=>{if(o.isMesh)o.castShadow=true});
  batchPart(g);batchPart(head);batchPart(tail);
  for(const hip of legs)batchPart(hip);
  const entity={id:'cat-'+index,name:def.name,type:'cat',x:spawn.x,z:spawn.z,group:g,interactRange:2.9,cat:null};
  const cat={group:g,head,tail,legs,entity,x:spawn.x,z:spawn.z,home:{x:spawn.x,z:spawn.z},target:{x:spawn.x,z:spawn.z},state:'sit',timer:1+rand()*3,petTimer:0,petCount:0,phase:rand()*8,speed:.55+rand()*.2};
  entity.cat=cat;entities.push(entity);cats.push(cat);return cat;
}
makeCat({x:-18,z:12,color:'#b9783f',stripe:'#7e4b26',eyes:'#b9d66b',name:'GINGER'},0);
makeCat({x:42,z:-8,color:'#3a3d40',stripe:'#25282a',eyes:'#d7c45e',name:'SOOT'},1);
makeCat({x:-44,z:38,color:'#d8c7a4',stripe:'#a99672',eyes:'#8fc7a8',name:'MILK'},2);
makeCat({x:12,z:-34,color:'#6c7a7e',stripe:'#4c585b',eyes:'#c4d074',name:'FOG'},3);
makeCat({x:-33,z:16,color:'#8a6f58',stripe:'#5c4635',eyes:'#b9cf77',name:'PATCH'},4);
function updateCats(dt,t){
  for(const c of cats){
    const p=c.group.position;c.entity.x=p.x;c.entity.z=p.z;
    const dx=player.position.x-p.x,dz=player.position.z-p.z,dist=Math.hypot(dx,dz);
    if(c.petTimer>0){
      c.petTimer-=dt;c.state='petted';
      c.head.rotation.y=Math.sin(t*5+c.phase)*.18;
      c.head.rotation.x=-.12;c.tail.rotation.y=Math.sin(t*9+c.phase)*.7;c.tail.rotation.z=.5;
      c.group.position.y=.02+Math.sin(t*16+c.phase)*.012;
      c.group.rotation.y=Math.atan2(dx,dz);
      continue;
    }
    if(c.state==='petted'){c.state='sit';c.timer=1.5;c.tail.rotation.z=0}
    if(dist<2.1&&c.state!=='sit'){c.state='sit';c.timer=.8;c.group.rotation.y=Math.atan2(dx,dz)}
    if(c.state==='sit'){
      c.timer-=dt;c.group.position.y=.012+Math.sin(t*2+c.phase)*.008;
      c.head.rotation.y=Math.sin(t*.8+c.phase)*.35;c.head.rotation.x=Math.sin(t*1.3+c.phase)*.05;
      c.tail.rotation.y=Math.sin(t*2.2+c.phase)*.45;c.tail.rotation.z=.18;
      for(const leg of c.legs)leg.rotation.x*=.85;
      if(c.timer<=0){c.state='wander';c.timer=2.5+rand()*3;chooseCatTarget(c)}
    }else if(c.state==='groom'){
      c.timer-=dt;c.head.rotation.x=.5;c.head.rotation.y=Math.sin(t*6+c.phase)*.15;
      c.legs[0].rotation.x=-.9;c.tail.rotation.y=Math.sin(t*3+c.phase)*.3;
      if(c.timer<=0){c.state='sit';c.timer=1.5+rand()*2}
    }else if(c.state==='wander'){
      const tx=c.target.x-p.x,tz=c.target.z-p.z,td=Math.hypot(tx,tz);
      if(td<.35||c.timer<=0){c.state=rand()>.3?'sit':'groom';c.timer=1.5+rand()*3;c.group.position.y=0}
      else{
        const move=Math.min(td,c.speed*dt),steps=Math.max(1,Math.ceil(move/.08));
        let blocked=false;
        for(let i=0;i<steps;i++){
          const nx=p.x+tx/td*(move/steps),nz=p.z+tz/td*(move/steps);
          if(collidesAt(nx,nz,.4)||insideInterior(nx,nz,.18)){blocked=true;break}
          p.x=nx;p.z=nz;
        }
        if(blocked){chooseCatTarget(c);c.timer=1.4}
        else c.group.rotation.y=Math.atan2(tx,tz);
        const swing=Math.sin(t*8+c.phase);c.legs[0].rotation.x=swing*.5;c.legs[1].rotation.x=-swing*.5;c.legs[2].rotation.x=-swing*.5;c.legs[3].rotation.x=swing*.5;
        c.group.position.y=Math.abs(swing)*.02;
        c.tail.rotation.y=Math.sin(t*3+c.phase)*.35;c.tail.rotation.z=.15;
        c.head.rotation.x=0;c.head.rotation.y=0;
      }
      c.timer-=dt;
      if(Math.hypot(p.x-c.home.x,p.z-c.home.z)>11)chooseCatTarget(c,true);
    }
  }
}
function chooseCatTarget(c,home=false){
  for(let i=0;i<12;i++){
    const a=rand()*Math.PI*2,r=home?rand()*3:2+rand()*5;
    const tx=(home?c.home.x:c.group.position.x)+Math.sin(a)*r,tz=(home?c.home.z:c.group.position.z)+Math.cos(a)*r;
    if(Math.abs(tx)<8||Math.abs(tz)<8)continue;
    if(Math.abs(tx)>62||Math.abs(tz)>62)continue;
    if(insideInterior(tx,tz,.3))continue;
    if(!collidesAt(tx,tz,.42)){c.target.x=tx;c.target.z=tz;return}
  }
  c.target.x=c.home.x;c.target.z=c.home.z;
}
// Optional memory fragments.
const memories=[[-43,-7],[-13,48],[41,-41]].map((p,i)=>{const g=new THREE.Group();g.position.set(p[0],.85,p[1]);g.userData.dynamic=true;world.add(g);const core=new THREE.Mesh(new THREE.OctahedronGeometry(.42,0),mats.lit);core.castShadow=true;g.add(core);const halo=new THREE.Mesh(new THREE.TorusGeometry(.7,.025,5,30),mats.neon);halo.rotation.x=Math.PI/2;g.add(halo);return {group:g,got:false,index:i}});
// Planted shrubs, kept out of roads and interiors.
function insideInterior(x,z,pad=1.2){return interiors.some(i=>Math.abs(x-i.x)<i.w/2+pad&&Math.abs(z-i.z)<i.d/2+pad)}
function interiorAt(x,z,pad=0){return interiors.find(i=>Math.abs(x-i.x)<i.w/2+pad&&Math.abs(z-i.z)<i.d/2+pad)}
for(let i=0;i<80;i++){let x=-62+rand()*124,z=-62+rand()*124;if(Math.abs(x)<11||Math.abs(z)<11||z<-64)continue;if(Math.abs(x)>62||Math.abs(z)>62)continue;if(insideInterior(x,z))continue;const shrub=new THREE.Group();shrub.position.set(x,0,z);world.add(shrub);cylinder(shrub,0,.24,0,.1,.15,.48,mats.rust,6);sphere(shrub,.04,.66,0,.44,rand()>.5?mats.green:mats.leaf)}

// ----- Chapters, objectives and interface -----
const chapters=[
  {name:'THE LOW QUARTER',tag:'Where the city keeps what it discards.'},
  {name:'THE MIDDLE TIER',tag:'Comfort is a controlled substance.'},
  {name:'AURELIS HEIGHTS',tag:'The view is paid for by everyone below.'}
];
// Chapter one is a night district lit by lamps, windows and burning bins. Later
// tiers lift toward a pale, cleaner sky while the low quarter stays remembered.
const chapterEnvironment=[
  {bg:'#0b191d',fog:'#102125',density:.0235,hemiSky:'#8fb0b0',hemiGround:'#0b1517',hemi:.92,sun:'#a6bfd0',sunI:.56,fill:'#4f7f79',fillI:.3,exposure:1.16},
  {bg:'#7e8c85',fog:'#84928b',density:.019,hemiSky:'#d7e2d8',hemiGround:'#293633',hemi:1.48,sun:'#ffd8aa',sunI:1.72,fill:'#a8c7bf',fillI:.48,exposure:1.04},
  {bg:'#acb5a8',fog:'#aeb8ab',density:.0155,hemiSky:'#f0f3e5',hemiGround:'#3b473f',hemi:1.95,sun:'#ffe5b6',sunI:2.35,fill:'#b8d6cc',fillI:.58,exposure:1.03}
];
const envState={bg:new THREE.Color(chapterEnvironment[0].bg),fog:new THREE.Color(chapterEnvironment[0].fog),density:chapterEnvironment[0].density,hemiSky:new THREE.Color(chapterEnvironment[0].hemiSky),hemiGround:new THREE.Color(chapterEnvironment[0].hemiGround),hemi:chapterEnvironment[0].hemi,sun:new THREE.Color(chapterEnvironment[0].sun),sunI:chapterEnvironment[0].sunI,fill:new THREE.Color(chapterEnvironment[0].fill),fillI:chapterEnvironment[0].fillI,exposure:chapterEnvironment[0].exposure};
const envTarget={bg:new THREE.Color(),fog:new THREE.Color(),density:1,hemiSky:new THREE.Color(),hemiGround:new THREE.Color(),hemi:1,sun:new THREE.Color(),sunI:1,fill:new THREE.Color(),fillI:1,exposure:1};
const envPrefs={lighting:100,fog:55};
function setChapterEnvironment(n,instant=false){
  const c=chapterEnvironment[Math.max(0,Math.min(2,(n||1)-1))];
  envTarget.bg.set(c.bg);envTarget.fog.set(c.fog);envTarget.density=c.density;envTarget.hemiSky.set(c.hemiSky);envTarget.hemiGround.set(c.hemiGround);envTarget.hemi=c.hemi;envTarget.sun.set(c.sun);envTarget.sunI=c.sunI;envTarget.fill.set(c.fill);envTarget.fillI=c.fillI;envTarget.exposure=c.exposure;
  if(instant||!isStarted){
    envState.bg.copy(envTarget.bg);envState.fog.copy(envTarget.fog);envState.density=envTarget.density;envState.hemiSky.copy(envTarget.hemiSky);envState.hemiGround.copy(envTarget.hemiGround);envState.hemi=envTarget.hemi;envState.sun.copy(envTarget.sun);envState.sunI=envTarget.sunI;envState.fill.copy(envTarget.fill);envState.fillI=envTarget.fillI;envState.exposure=envTarget.exposure;
    applyEnvironment();
  }
}
function applyEnvironment(){
  scene.background.copy(envState.bg);scene.fog.color.copy(envState.fog);scene.fog.density=envState.density*(.45+envPrefs.fog*.01);
  hemi.color.copy(envState.hemiSky);hemi.groundColor.copy(envState.hemiGround);hemi.intensity=envState.hemi;
  sun.color.copy(envState.sun);sun.intensity=envState.sunI;
  fill.color.copy(envState.fill);fill.intensity=envState.fillI;
  renderer.toneMappingExposure=envState.exposure*(.75+envPrefs.lighting*.0025);
}
function updateEnvironment(dt){
  const k=1-Math.exp(-dt*.8);
  envState.bg.lerp(envTarget.bg,k);envState.fog.lerp(envTarget.fog,k);envState.density+=(envTarget.density-envState.density)*k;
  envState.hemiSky.lerp(envTarget.hemiSky,k);envState.hemiGround.lerp(envTarget.hemiGround,k);envState.hemi+=(envTarget.hemi-envState.hemi)*k;
  envState.sun.lerp(envTarget.sun,k);envState.sunI+=(envTarget.sunI-envState.sunI)*k;
  envState.fill.lerp(envTarget.fill,k);envState.fillI+=(envTarget.fillI-envState.fillI)*k;envState.exposure+=(envTarget.exposure-envState.exposure)*k;
  applyEnvironment();
}
const objectives=[
  {title:'Find the Archive',desc:'The old transit archive has a lit doorway on its east side. Step inside and find the terminal.',text:'Enter the east door',target:archive,chapter:1},
  {title:'Recover the Pass',desc:'A transit pass is the only thing the perimeter scanners still recognize. The keeper may know where it is.',text:'Take the pass',target:archive,chapter:1},
  {title:'Wake Relay 01',desc:'The low quarter keeps its signal in the southern plaza. Bring the first relay back online.',text:'Activate Relay 01',target:relay1,chapter:1},
  {title:'Cross the Meridian',desc:'Relay 01 has opened the lower channel. Present your pass at the Meridian Check and enter the middle tier.',text:'Present the pass',target:checkpoint,chapter:2},
  {title:'Tune Relay 02',desc:'The Signal House monitors the middle tier. Its relay answers to three numbered promises, not tones.',text:'Calibrate Relay 02',target:relay2,chapter:2},
  {title:'Enter the Spire',desc:'Relay 02 has lifted the residential lock. The Aurelis Spire controls the last circuit above the city.',text:'Enter the Spire',target:spireDoor,chapter:3},
  {title:'Route Relay 03',desc:'The Spire’s private circuit keeps the outer rings lit and the core dark. Restore power to the gate.',text:'Route Relay 03',target:relay3,chapter:3},
  {title:'Find the Way Out',desc:'The gate has the current it needs. Walk beyond the city wall and see what waits.',text:'Reach the gate',target:exit,chapter:3},
  {title:'The world is yours',desc:'You made it outside. There is no map for what comes next.',text:'Keep walking',target:null,chapter:3}
];
let objectiveIndex=0,pass=false,solved=new Set(),fragments=0,nearby=null,puzzleLock=null,isStarted=false,gameEnded=false,dialogueOpen=false,dialogueNpc=null,dialogueIndex=0,currentChapter=0,chapterTimer=null;
const $=s=>document.querySelector(s);
function showChapter(n){
  const c=chapters[n-1];const b=$('#chapter-banner');if(!b)return;
  b.querySelector('small').textContent=`CHAPTER 0${n}`;b.querySelector('strong').textContent=c.name;b.querySelector('span').textContent=c.tag;
  b.classList.add('show');clearTimeout(chapterTimer);chapterTimer=setTimeout(()=>b.classList.remove('show'),3600);
}
function setObjective(i){
  objectiveIndex=Math.min(i,objectives.length-1);const o=objectives[objectiveIndex];
  const n=o.chapter||currentChapter||1;
  $('#mission-title').textContent=o.title;$('#mission-desc').textContent=o.desc;$('#objective-text').textContent=o.text;
  $('#step-count').textContent=`${String(Math.min(i+1,8)).padStart(2,'0')} / 08`;
  $('#mission-progress').style.width=`${Math.min(100,(i/8)*100)}%`;
  $('#chapter-label').textContent=`CHAPTER 0${n} · ${chapters[n-1].name}`;
  if(isStarted&&n!==currentChapter&&currentChapter!==0)showChapter(n);
  currentChapter=n;
  setChapterEnvironment(n);
}
setObjective(0);
const missionCard=$('#mission-card');
function setMissionCollapsed(collapsed){missionCard.classList.toggle('collapsed',collapsed);$('#mission-toggle').textContent=collapsed?'＋':'−';$('#mission-toggle').setAttribute('aria-expanded',String(!collapsed));$('#mission-toggle').setAttribute('aria-label',collapsed?'Expand mission directive':'Minimize mission directive');$('#mission-toggle').title=collapsed?'Expand directive (M)':'Minimize directive (M)'}
$('#mission-toggle').onclick=()=>setMissionCollapsed(!missionCard.classList.contains('collapsed'));
function showToast(text){$('#toast-text').textContent=text;$('#toast').classList.add('show');clearTimeout(showToast.timer);showToast.timer=setTimeout(()=>$('#toast').classList.remove('show'),3000)}
let subtitleTimer;
function say(text){const e=$('#subtitle');e.textContent=text;e.classList.add('show');clearTimeout(subtitleTimer);subtitleTimer=setTimeout(()=>e.classList.remove('show'),5200)}
let dialogueMode='listen',dialogueReplyIndex=-1;
function renderDialogue(){
  if(!dialogueNpc)return;
  $('#dialogue-role').textContent=dialogueNpc.role;
  $('#dialogue-name').textContent=dialogueNpc.name;
  const choices=$('#dialogue-choices');choices.innerHTML='';
  if(dialogueMode==='reply'&&dialogueReplyIndex>=0){
    const replies=dialogueNpc.replies||[];
    $('#dialogue-text').textContent=replies[dialogueReplyIndex]||dialogueNpc.lines[dialogueIndex];
    $('#dialogue-progress').textContent='RESPONSE';
    $('#dialogue-next span').textContent='KEEP TALKING';
  }else{
    $('#dialogue-text').textContent=dialogueNpc.lines[dialogueIndex];
    $('#dialogue-progress').textContent=`${String(dialogueIndex+1).padStart(2,'0')} / ${String(dialogueNpc.lines.length).padStart(2,'0')}`;
    $('#dialogue-next span').textContent=dialogueIndex===dialogueNpc.lines.length-1?'LEAVE':'KEEP LISTENING';
  }
  if(dialogueMode==='listen'){
    const prompts=(dialogueNpc.choices||[
      ['Ask for advice','What should I watch for here?'],
      ['Ask about the city','What is really keeping everyone here?']
    ]);
    for(const [label,reply] of prompts){const b=document.createElement('button');b.type='button';b.className='dialogue-choice';b.textContent=label;b.onclick=()=>chooseDialogue(reply);choices.append(b)}
  }
  audio.blip(dialogueNpc.name.charCodeAt(0)+dialogueIndex);
  const blipCode=dialogueNpc.name.charCodeAt(1);for(let i=0;i<2;i++)setTimeout(()=>audio.blip(blipCode+i),90+i*110)
}
function chooseDialogue(reply){dialogueMode='reply';dialogueReplyIndex=dialogueIndex%safeReplies(dialogueNpc).length;renderDialogue();say(reply)}
function safeReplies(npc){return npc.replies&&npc.replies.length?npc.replies:['People protect what they are afraid to lose.','The city keeps answers small enough to control.','Trust the directions, but verify the locks.']}
function setNpcLabelVisible(npc,visible){if(!npc)return;for(const c of npc.group.children)if(c.isSprite)c.visible=visible}
function openDialogue(npc){
  dialogueOpen=true;dialogueNpc=npc;dialogueIndex=0;dialogueMode='listen';dialogueReplyIndex=-1;npc.talkCount=(npc.talkCount||0)+1;npc.talkClock=0;
  npc.group.rotation.y=Math.atan2(player.position.x-npc.x,player.position.z-npc.z);
  setNpcLabelVisible(npc,false);$('#interact-hint').classList.remove('visible');$('#dialogue-screen').classList.remove('hidden');
  $('.dialogue-card').classList.add('bubble');positionDialogueBubble();document.exitPointerLock?.();renderDialogue();
}
function closeDialogue(){if(!dialogueOpen)return;setNpcLabelVisible(dialogueNpc,true);dialogueOpen=false;dialogueNpc=null;dialogueIndex=0;dialogueMode='listen';dialogueReplyIndex=-1;$('#dialogue-choices').innerHTML='';$('#dialogue-screen').classList.add('hidden');$('.dialogue-card').classList.remove('bubble','offscreen')}
function advanceDialogue(){if(!dialogueOpen)return;if(dialogueMode==='reply'){dialogueMode='listen';dialogueReplyIndex=-1;renderDialogue();return}if(dialogueIndex<dialogueNpc.lines.length-1){dialogueIndex++;renderDialogue()}else closeDialogue()}
const bubbleWorld=new THREE.Vector3(),bubbleNdc=new THREE.Vector3();
function positionDialogueBubble(){
  if(!dialogueOpen||!dialogueNpc)return;
  const card=$('.dialogue-card');if(!card)return;
  camera.updateMatrixWorld();
  dialogueNpc.rig.head.getWorldPosition(bubbleWorld);bubbleWorld.y+=.7;
  bubbleNdc.copy(bubbleWorld).project(camera);
  const visible=bubbleNdc.z>-1&&bubbleNdc.z<1&&bubbleNdc.x>-1.2&&bubbleNdc.x<1.2&&bubbleNdc.y>-1.15&&bubbleNdc.y<1.1;
  if(!visible){card.classList.add('offscreen');return}
  card.classList.remove('offscreen');
  const inset=Math.min(230,innerWidth*.35);
  const x=THREE.MathUtils.clamp((bubbleNdc.x*.5+.5)*innerWidth,inset,innerWidth-inset);
  const y=THREE.MathUtils.clamp((-bubbleNdc.y*.5+.5)*innerHeight,205,innerHeight-130);
  card.style.setProperty('--bubble-x',`${x}px`);
  card.style.setProperty('--bubble-y',`${y}px`);
}
$('#dialogue-next').onclick=advanceDialogue;$('#dialogue-close').onclick=closeDialogue;
function updateObjectiveDistance(){
  const o=objectives[objectiveIndex],target=o.target;
  if(!target){$('#objective-distance').textContent='SAFE';$('#mission-arrow').style.transform='rotate(0deg)';return}
  const dx=target.x-player.position.x,dz=target.z-player.position.z,d=Math.hypot(dx,dz);
  $('#objective-distance').textContent=d<10?'NEAR':`${Math.round(d)} M`;
  const ahead=dx*(-Math.sin(yaw))+dz*(-Math.cos(yaw));const right=dx*Math.cos(yaw)+dz*(-Math.sin(yaw));
  $('#mission-arrow').style.transform=`rotate(${Math.atan2(right,ahead)*180/Math.PI}deg)`;
}
function setLocation(){
  let name='THE LOW QUARTER';
  const x=player.position.x,z=player.position.z;
  if(insideInterior(x,z,0))name=interiorNameAt(x,z);
  else if(z>10)name='THE LOW QUARTER';
  else if(z>-22)name='THE MERIDIAN TIER';
  else if(z>-63)name='AURELIS HEIGHTS';
  else name='PERIMETER GATE';
  $('#location-name').textContent=name;
}
function interiorNameAt(x,z){
  if(Math.abs(x+27)<11&&Math.abs(z-14)<8)return 'TRANSIT ARCHIVE';
  if(Math.abs(x-29)<11&&Math.abs(z-3)<8)return 'THE SIGNAL HOUSE';
  if(Math.abs(x+51)<10&&Math.abs(z-27)<9)return 'MARKET 09';
  if(Math.abs(x+51)<9.5&&Math.abs(z-52)<8.5)return 'CIVIC POLICE';
  if(Math.abs(x-51)<10&&Math.abs(z-27)<9)return 'POST OFFICE';
  if(Math.abs(x-51)<10&&Math.abs(z-52)<8.5)return 'HOUSE 18';
  if(Math.abs(x-28)<9.5&&Math.abs(z+52)<9)return 'AURELIS SPIRE';
  return 'THE LOW QUARTER';
}
// ----- Puzzles: data-driven lock and puzzle-type registries -----
// Adding a puzzle type: add PUZZLE_TYPES.<name> with reset(), render(container, lock, api)
// and check(state, lock), plus optional fail(state, lock) and hint. render() builds
// the controls; call api.feedback(text) for the clue line and api.autoCheck() after a
// self-solving tap. Adding a lock: add LOCKS.<id> = {id, type, title, clue, code,
// onSolve(lock)} and call openPuzzle(LOCKS.<id>) from the world entity. `code` is passed
// to type.check; pipeConnect expects a 4x4 grid of {t:'straight'|'corner'|'tee'|'empty', r:0..3}.
const toneNames=['LOW','MID','HIGH','HUSH'],toneIcons=['⌄','◇','△','≋'];
const PIPE_DIRS=['N','E','S','W'],PIPE_INDEX={N:0,E:1,S:2,W:3},PIPE_OPPOSITE={N:'S',E:'W',S:'N',W:'E'};
const PIPE_BASE={straight:['N','S'],corner:['N','E'],tee:['N','E','W'],empty:[]};
function pipeDirs(tile,rot){return (PIPE_BASE[tile?.t]||[]).map(d=>PIPE_DIRS[(PIPE_INDEX[d]+(rot|0))%4])}
function pipeStartState(lock){return lock.code.map(row=>row.map(cell=>cell.r||0))}
function pipeTrace(state,lock){
  const out={live:new Set(),done:false};
  const rows=lock.code.length,cols=lock.code[0]?.length||0;
  if(rows<2||cols<1||!state||!pipeDirs(lock.code[1][0],state[1][0]).includes('W'))return out;
  const queue=[{r:1,c:0}];out.live.add('1,0');
  while(queue.length){
    const cur=queue.shift();
    for(const d of pipeDirs(lock.code[cur.r][cur.c],state[cur.r][cur.c])){
      if(d==='E'&&cur.c===cols-1){out.done=true;continue}
      const nr=cur.r+(d==='S'?1:d==='N'?-1:0),nc=cur.c+(d==='E'?1:d==='W'?-1:0);
      if(nr<0||nr>=rows||nc<0||nc>=cols)continue;
      const key=nr+','+nc;
      if(out.live.has(key))continue;
      if(!pipeDirs(lock.code[nr][nc],state[nr][nc]).includes(PIPE_OPPOSITE[d]))continue;
      out.live.add(key);queue.push({r:nr,c:nc});
    }
  }
  return out;
}
function pipeSvg(dirs){
  const ends={N:'50 4',E:'96 50',S:'50 96',W:'4 50'};
  const lines=dirs.map(d=>`<path d="M50 50 L${ends[d]}"/>`).join('');
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="12" stroke-linecap="round">${lines}</g><circle cx="50" cy="50" r="8" fill="currentColor"/></svg>`;
}
const PUZZLE_TYPES={
  tone:{
    state:[-1,-1,-1],
    reset(){this.state=[-1,-1,-1]},
    render(container,lock,api){
      container.className='tone-row';
      api.feedback('Choose a tone for each of the three slots.');
      for(let i=0;i<3;i++){
        const b=document.createElement('button');b.type='button';b.className='tone-button';b.dataset.slot=i;b.innerHTML='<b>＋</b><span>SLOT 0'+(i+1)+'</span>';
        b.onclick=()=>{this.state[i]=(this.state[i]+1)%4;b.classList.add('selected');b.innerHTML=`<b>${toneIcons[this.state[i]]}</b><span>${toneNames[this.state[i]]}</span>`};
        container.append(b);
      }
    },
    check(state,lock){return state.length===lock.code.length&&state.every((v,i)=>v===lock.code[i])},
    fail(state){return state.includes(-1)?'Every slot needs a tone.':'No match. Listen to the clue and try again.'}
  },
  dial:{
    state:[1,1,1],
    reset(){this.state=[1,1,1]},
    render(container,lock,api){
      container.className='tone-row';
      api.feedback('Each promise is numbered. Set all three dials.');
      const labels=['CLEAN STREET','LOCKED DOOR','QUIET VOICE'];
      for(let i=0;i<3;i++){
        const b=document.createElement('button');b.type='button';b.className='dial-button';b.dataset.slot=i;b.innerHTML=`<b>0${this.state[i]}</b><span>${labels[i]}</span>`;
        b.onclick=()=>{this.state[i]=this.state[i]%6+1;b.innerHTML=`<b>0${this.state[i]}</b><span>${labels[i]}</span>`};
        container.append(b);
      }
    },
    check(state,lock){return state.every((v,i)=>v===lock.code[i])},
    fail(){return 'The dials reject the promise. Re-read the clue.'}
  },
  circuit:{
    state:[0,0,0,0],
    reset(){this.state=[0,0,0,0]},
    render(container,lock,api){
      container.className='tone-row circuit';
      api.feedback('Toggle the four circuits until the pattern matches the clue.');
      const labels=['OUTER WEST','INNER WEST','CORE','OUTER EAST'];
      for(let i=0;i<4;i++){
        const b=document.createElement('button');b.type='button';b.className='switch-button';b.dataset.slot=i;b.innerHTML=`<b>OFF</b><span>${labels[i]}</span>`;
        b.onclick=()=>{this.state[i]=this.state[i]?0:1;b.classList.toggle('on',!!this.state[i]);b.innerHTML=`<b>${this.state[i]?'ON':'OFF'}</b><span>${labels[i]}</span>`};
        container.append(b);
      }
    },
    check(state,lock){return state.every((v,i)=>v===lock.code[i])},
    fail(){return 'The circuit trips. Check which ring should stay dark.'}
  },
  pipeConnect:{
    state:null,
    reset(){this.state=null},
    render(container,lock,api){
      container.className='pipe-board';
      const type=this;
      if(!type.state)type.state=pipeStartState(lock);
      const draw=(trace=pipeTrace(type.state,lock))=>{
        container.innerHTML='';
        const flow=document.createElement('div');flow.className='pipe-flow';flow.innerHTML='<span>WEST SOURCE</span><span>EAST OUTPUT</span>';
        container.append(flow);
        const grid=document.createElement('div');grid.className='pipe-grid';
        for(let r=0;r<lock.code.length;r++)for(let c=0;c<lock.code[r].length;c++){
          const spec=lock.code[r][c],dirs=pipeDirs(spec,type.state[r][c]);
          const b=document.createElement('button');b.type='button';
          b.className='pipe-tile'+(dirs.length?'':' empty')+(trace.live.has(r+','+c)?' live':'');
          b.setAttribute('aria-label',`Rotate ${spec.t} pipe, row ${r+1}, column ${c+1}`);
          b.innerHTML=pipeSvg(dirs);
          b.onclick=()=>{
            type.state[r][c]=(type.state[r][c]+1)%4;
            const next=pipeTrace(type.state,lock);
            if(next.done){api.feedback('PATH COMPLETE // POWER FLOWING');draw(next);api.autoCheck();return}
            draw(next);
            api.feedback(next.live.size?'Power is moving. Keep rotating.':'Power is cut at the west source.');
          };
          grid.append(b);
        }
        container.append(grid);
        const tools=document.createElement('div');tools.className='pipe-tools';
        const reset=document.createElement('button');reset.type='button';reset.className='pipe-reset';reset.textContent='RESET';
        reset.onclick=()=>{type.state=pipeStartState(lock);draw();api.feedback('Tap a pipe to rotate it. Connect the west source to the east output.')};
        tools.append(reset);container.append(tools);
      };
      api.feedback('Tap a pipe to rotate it. Connect the west source to the east output.');
      draw();
    },
    check(state,lock){return !!state&&pipeTrace(state,lock).done},
    fail(){return 'No connection yet. Rotate the pipes until power reaches the east output.'}
  }
};
function lightLockOrbs(ent){for(const m of ent.group.children)if(m.userData.orb)m.material=mats.lit}
const LOCKS={
  archive:{id:'archive',type:'tone',title:'ARCHIVE TERMINAL',clue:'A scratched note is taped to the screen: “Pass phrase: MID → LOW → HUSH.”',code:archive.code,hint:'Set the second slot LOW, then follow the scratched sequence exactly.',onSolve(){
    archive.active=true;lightLockOrbs(archive);pass=true;setObjective(2);showToast('TRANSIT PASS RECOVERED');say(archive.lore);
  }},
  relay1:{id:'relay1',type:'tone',title:'TUNE THE RELAY',clue:relay1.clue,code:relay1.code,hint:'For the relay tones, read the clue left to right: LOW → HIGH → HUSH.',onSolve(){
    relay1.active=true;lightLockOrbs(relay1);solved.add('relay1');setObjective(3);showToast('RELAY 01 // ONLINE');say(relay1.lore+' The Meridian Check is listening.');
  }},
  relay2:{id:'relay2',type:'dial',title:'CALIBRATE THE PROMISES',clue:relay2.clue,code:relay2.code,hint:'Set CLEAN STREET to 3, LOCKED DOOR to 1, and QUIET VOICE to 5.',onSolve(){
    relay2.active=true;lightLockOrbs(relay2);solved.add('relay2');setObjective(5);showToast('RELAY 02 // ONLINE');say(relay2.lore+' The residential lock above the city has released.');
  }},
  relay3:{id:'relay3',type:'circuit',title:'ROUTE THE SPIRE',clue:relay3.clue,code:relay3.code,hint:'Only OUTER WEST and OUTER EAST stay ON; INNER WEST and CORE stay OFF.',onSolve(){
    relay3.active=true;lightLockOrbs(relay3);solved.add('relay3');setObjective(7);showToast('RELAY 03 // ONLINE');say(relay3.lore+' The perimeter gate is drawing power again.');
  }},
  perimeter:{id:'perimeter',type:'pipeConnect',title:'PERIMETER RELEASE',clue:'Power from the west must reach the gate in the east.',hint:'Rotate the pipes into one connected line from the west source to the east output. RESET restores the starting layout.',code:[
    [{t:'empty'},{t:'empty'},{t:'empty'},{t:'empty'}],
    [{t:'straight',r:0},{t:'corner',r:0},{t:'empty'},{t:'empty'}],
    [{t:'empty'},{t:'straight',r:0},{t:'empty'},{t:'corner',r:0}],
    [{t:'empty'},{t:'tee',r:0},{t:'straight',r:0},{t:'corner',r:2}]
  ],onSolve(){
    solved.add('perimeter');openPerimeterGate();
  }}
};
let hintCooldown=0,hintTimer=null;
function puzzleHintText(lock){const type=PUZZLE_TYPES[lock?.type];return lock?.hint||type?.hint||'Use the clue and try again.'}
function setPuzzleFeedback(text){$('#puzzle-feedback').textContent=text}
function updateHintCooldown(){
  const btn=$('#puzzle-hint'),label=$('#puzzle-hint-label'),count=$('#puzzle-hint-count');
  if(!btn||!label||!count)return;
  if(hintCooldown>0){btn.disabled=true;label.textContent='HINT RECHARGING';count.textContent=hintCooldown+'s'}
  else{btn.disabled=false;label.textContent='REQUEST HINT';count.textContent='READY'}
}
function usePuzzleHint(){
  if(hintCooldown>0||!puzzleLock)return;
  setPuzzleFeedback(puzzleHintText(puzzleLock));
  hintCooldown=30;updateHintCooldown();clearInterval(hintTimer);
  hintTimer=setInterval(()=>{hintCooldown=Math.max(0,hintCooldown-1);updateHintCooldown();if(hintCooldown===0){clearInterval(hintTimer);hintTimer=null}},1000);
}
function openPuzzle(lock){
  const type=PUZZLE_TYPES[lock?.type];
  if(!lock||!type)return;
  puzzleLock=lock;document.exitPointerLock?.();type.reset(lock);
  const body=$('#tone-row');body.innerHTML='';body.className='tone-row';
  $('#puzzle-title').textContent=lock.title;
  $('#puzzle-clue').textContent=lock.clue;
  type.render(body,lock,{
    feedback:setPuzzleFeedback,
    autoCheck:()=>{if(puzzleLock===lock&&type.check(type.state,lock))completePuzzle(lock)}
  });
  $('#puzzle-screen').classList.remove('hidden');
  $('#puzzle-hint').onclick=usePuzzleHint;
  updateHintCooldown();
}
function closePuzzle(){$('#puzzle-screen').classList.add('hidden');puzzleLock=null}
function completePuzzle(lock){
  closePuzzle();
  if(typeof lock.onSolve==='function')lock.onSolve(lock);
  updateObjectiveDistance();
}
function submitPuzzle(){
  const lock=puzzleLock;if(!lock)return;
  const type=PUZZLE_TYPES[lock.type];if(!type)return;
  if(!type.check(type.state,lock)){setPuzzleFeedback(type.fail?type.fail(type.state,lock):'No match. Try again.');return}
  completePuzzle(lock);
}
$('#puzzle-submit').onclick=submitPuzzle;$('#puzzle-close').onclick=closePuzzle;
// ----- Cat petting -----
const heartTex=(()=>{const c=document.createElement('canvas');c.width=64;c.height=64;const x=c.getContext('2d');x.fillStyle='#ff9bb0';x.beginPath();x.moveTo(32,56);x.bezierCurveTo(6,38,8,16,22,14);x.bezierCurveTo(28,13,32,20,32,24);x.bezierCurveTo(32,20,36,13,42,14);x.bezierCurveTo(56,16,58,38,32,56);x.fill();return new THREE.CanvasTexture(c)})();
const petFx=[];
function petCat(cat){
  cat.petTimer=3.6;cat.petCount++;
  audio.init();audio.meow();audio.purr();
  showToast(`${cat.entity.name} // PURRING`);
  const lines=['The cat leans into your hand. For a moment the city is small enough to hold.','A low purr answers. Somewhere above, a window closes.','The cat blinks slowly, then presses its head against your palm.','It rolls onto one shoulder and shows you its belly. You have been chosen.'];
  say(lines[(cat.petCount-1)%lines.length]);
  for(let i=0;i<7;i++){
    const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:heartTex,transparent:true,color:'#ffb3c0',depthWrite:false}));
    sp.position.set(cat.group.position.x+(rand()-.5)*.8,.9+rand()*.6,cat.group.position.z+(rand()-.5)*.8);sp.scale.set(.22,.22,1);scene.add(sp);
    petFx.push({sp,life:1,vy:.5+rand()*.5,phase:rand()*5});
  }
}
function updatePetFx(dt,t){for(let i=petFx.length-1;i>=0;i--){const f=petFx[i];f.life-=dt*.42;f.sp.position.y+=f.vy*dt;f.sp.position.x+=Math.sin(t*4+f.phase)*dt*.08;f.sp.material.opacity=Math.max(0,f.life);if(f.life<=0){scene.remove(f.sp);f.sp.material.dispose();petFx.splice(i,1)}}}
// ----- Conversations and interactions -----
function interact(){
  if(!nearby)return;const ent=nearby;
  if(ent.type==='npc'){openDialogue(ent);return}
  if(ent.type==='cat'){petCat(ent.cat);return}
  if(ent.type==='archive'){
    if(!pass)openPuzzle(LOCKS.archive);
    else{showToast('TRANSIT PASS: CHECKED');say('The archive gives way to the route outside. Keep following the signal.')}
    return;
  }
  if(ent.type==='relay'){
    if(!pass){showToast('ACCESS DENIED // FIND THE TRANSIT PASS');return}
    if(solved.has(ent.id)){showToast(`${ent.name} // SIGNAL STABLE`);return}
    openPuzzle(LOCKS[ent.id]);return;
  }
  if(ent.type==='checkpoint'){
    if(!pass){showToast('MERIDIAN CHECK // PASS REQUIRED');say('The barrier wants a pass, and the pass wants a history you do not have yet.');return}
    if(solved.has('relay1')){
      if(objectiveIndex===3){setObjective(4);openChapterGate(gateA,true);showToast('MERIDIAN CHECK // OPEN');say('The barrier lifts for one. Behind it, the pavement is cleaner and the cameras are quieter.')}
      else showToast('MERIDIAN CHECK // PASS VERIFIED');
    }else{showToast('MERIDIAN CHECK // LOWER SIGNAL INCOMPLETE');say('The reader is dark. Wake Relay 01 in the low quarter first.')}
    return;
  }
  if(ent.type==='spireDoor'){
    if(solved.has('relay2')){
      if(objectiveIndex===5){setObjective(6);openChapterGate(gateB,true);showToast('SPIRE ACCESS // GRANTED');say('Gold light, cold air, and a lobby that costs more than the street outside.');}
      else showToast('SPIRE ACCESS // OPEN');
    }else{showToast('SPIRE ACCESS // RELAY 02 REQUIRED');say('The door reads your pass, then asks for the middle tier’s promise.')}
    return;
  }
  if(ent.type==='gateLever'){
    if(ent===perimeterLever){
      if(perimeterGate.opened){showToast('PERIMETER // OPEN');return}
      const done=['relay1','relay2','relay3'].filter(id=>solved.has(id)).length;
      if(done<3){showToast(`RELEASE LEVER // LOCKED // ${done} / 3 RELAYS`);say('Three sockets, three dead lights. The lever will not move until every relay is awake.');return}
      if(!pass){showToast('ACCESS DENIED // PASS REQUIRED');return}
      if(!solved.has('perimeter'))openPuzzle(LOCKS.perimeter);
      else openPerimeterGate();
      return;
    }
    const gate=ent.gate;
    if(!gate)return;
    if(gate.opened){showToast(`${gate.name} // OPEN`);return}
    const ready=solved.has(gate.requiredRelay);
    if(!ready){
      showToast(`${gate.name} // LEVER LOCKED`);
      say(gate===gateA?'The lever is cold. Wake Relay 01 in the low quarter and the counterweight will answer.':'The lever is cold. Calibrate Relay 02 in the Signal House first.');
      return;
    }
    openChapterGate(gate);return;
  }
  if(ent.type==='gate'){
    const done=['relay1','relay2','relay3'].filter(id=>solved.has(id)).length;
    if(done<3){showToast('GATE LOCKED // SIGNAL NETWORK INCOMPLETE');say('The terminal stays dark. Bring all three relays online first.');return}
    if(!pass){showToast('ACCESS DENIED // PASS REQUIRED');return}
    if(!solved.has('perimeter')&&!perimeterGate.opened)openPuzzle(LOCKS.perimeter);
    else if(!perimeterGate.opened)openPerimeterGate();
    else showToast('GATE // OPEN');
    return;
  }
}
function checkInteraction(){
  nearby=null;let best=999;
  for(const e of entities){
    const d=Math.hypot(player.position.x-e.x,player.position.z-e.z);
    if(d<(e.interactRange||4.2)&&d<best){best=d;nearby=e}
  }
  if(nearby===archive&&objectiveIndex===0)setObjective(1);
  $('#interact-hint').classList.toggle('visible',!!nearby&&!dialogueOpen);
  if(nearby){
    let text;
    if(nearby.type==='npc')text=`TALK TO ${nearby.name}`;
    else if(nearby.type==='cat')text=`PET ${nearby.name}`;
    else if(nearby.type==='archive')text=pass?'CHECK ARCHIVE':'ACCESS TERMINAL';
    else if(nearby.type==='gate')text='OPEN GATE';
    else if(nearby.type==='gateLever')text=nearby===perimeterLever?'PULL RELEASE LEVER':'PULL GATE LEVER';
    else if(nearby.type==='checkpoint')text='PRESENT PASS';
    else if(nearby.type==='spireDoor')text='ENTER SPIRE';
    else text=solved.has(nearby.id)?'CHECK RELAY':'TUNE RELAY';
    $('#interact-hint span:last-child').textContent=text;
  }
}
function collectMemories(){
  for(const m of memories){
    if(m.got)continue;
    if(player.position.distanceTo(m.group.position)<1.9){
      m.got=true;world.remove(m.group);fragments++;$('#fragment-count').textContent=`${fragments} / 3`;showToast(`MEMORY FRAGMENT ${fragments} / 3`);
      say(['“The river ran all the way to the sea.”','“I remember rain. Real rain.”','“There were birds over the rooftops.”'][m.index]);
    }
  }
}
function checkEnding(){
  if(objectiveIndex===7&&player.position.z<-78&&!gameEnded){
    gameEnded=true;$('#ending-screen').classList.remove('hidden');document.exitPointerLock?.();applyTorch();
  }
}

// ----- Input and camera -----
const keys={};let yaw=.06,pitch=.2,run=false,pointerLocked=false,lookDrag=null,menuOpen=false,menuFromCover=false,phoneOpen=false,lookSensitivity=1;
document.addEventListener('keydown',e=>{
  audio.init();
  if(phoneOpen){
    if(e.code==='Escape'){e.preventDefault();closePhone()}
    return;
  }
  keys[e.code]=true;
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();
  if(e.code==='KeyM'&&!e.repeat&&isStarted&&!menuOpen)setMissionCollapsed(!missionCard.classList.contains('collapsed'));
  if(e.code==='KeyK'&&!e.repeat)toggleAudio();
  if(e.code==='KeyE'&&!e.repeat){if(dialogueOpen)advanceDialogue();else if(isStarted&&!menuOpen&&$('#puzzle-screen').classList.contains('hidden'))interact()}
  if(e.code==='KeyP'&&!e.repeat&&isStarted&&!menuOpen&&$('#puzzle-screen').classList.contains('hidden')){e.preventDefault();openPhone();return}
  if(e.code==='KeyN'&&!e.repeat&&isStarted&&!menuOpen&&$('#puzzle-screen').classList.contains('hidden')){e.preventDefault();openPhone('notes');return}
  if(e.code==='Escape'){
    // Escape steps back one level at a time: settings/save panels return to the
    // pause menu, the pause menu closes to the city, and cover panels return to
    // the cover instead of silently swallowing the key.
    const panelOpen=!$('#menu-settings-panel').classList.contains('hidden')||!$('#menu-save-panel').classList.contains('hidden');
    if(menuOpen&&panelOpen)showMenuPanel('');
    else if(menuOpen||menuFromCover)closeMenu();
    else if(dialogueOpen)closeDialogue();
    else if(!$('#puzzle-screen').classList.contains('hidden'))closePuzzle();
    else if(isStarted)openMenu();
  }
});
document.addEventListener('keyup',e=>keys[e.code]=false);
document.addEventListener('pointerlockchange',()=>pointerLocked=document.pointerLockElement===canvas);
document.addEventListener('mousemove',e=>{
  if(!pointerLocked)return;
  yaw-=e.movementX*.0027*lookSensitivity;
  pitch=THREE.MathUtils.clamp(pitch-e.movementY*.0019*lookSensitivity,-.5,1.02);
});
function isMobile(){return matchMedia('(max-width: 700px)').matches||('ontouchstart'in window)}
if(isMobile())document.body.classList.add('mobile');
// Drag-to-look works everywhere: mouse drag on desktop, finger drag on touch.
// Pointer lock remains an optional convenience and is only requested on a clean tap.
const shell=$('#game-shell');
const uiTarget=target=>target.closest?.('button, a, input, .modal-screen, .dialogue-card, .map-panel, .mission-card, .location-card, .topbar, .help-card, .puzzle-card, .ending-card');
const lookSurface=canvas;
lookSurface.style.touchAction='none';
lookSurface.addEventListener('pointerdown',e=>{
  if(!isStarted||dialogueOpen)return;
  if(e.pointerType==='mouse'&&e.button!==0)return;
  if(uiTarget(e.target)||pointerLocked)return;
  audio.init();
  lookDrag={id:e.pointerId,x:e.clientX,y:e.clientY,moved:0,type:e.pointerType};
  try{lookSurface.setPointerCapture(e.pointerId)}catch(err){}
  if(e.cancelable)e.preventDefault();
},{passive:false});
lookSurface.addEventListener('pointermove',e=>{
  if(pointerLocked||!lookDrag||e.pointerId!==lookDrag.id)return;
  const dx=e.clientX-lookDrag.x,dy=e.clientY-lookDrag.y;
  lookDrag.x=e.clientX;lookDrag.y=e.clientY;lookDrag.moved+=Math.abs(dx)+Math.abs(dy);
  const sens=(e.pointerType==='touch'?1.15:1)*lookSensitivity;
  yaw-=dx*.0046*sens;
  pitch=THREE.MathUtils.clamp(pitch-dy*.0033*sens,-.5,1.02);
  if(e.cancelable)e.preventDefault();
},{passive:false});
function endLookDrag(e){
  if(!lookDrag||e.pointerId!==lookDrag.id)return;
  lookDrag=null;
}
lookSurface.addEventListener('pointerup',endLookDrag);
lookSurface.addEventListener('lostpointercapture',endLookDrag);
lookSurface.addEventListener('pointercancel',e=>{if(lookDrag&&e.pointerId===lookDrag.id)lookDrag=null});
const touchKeys={};
document.querySelectorAll('[data-move]').forEach(b=>{const key={forward:'KeyW',back:'KeyS',left:'KeyA',right:'KeyD'}[b.dataset.move];const down=e=>{e.preventDefault();audio.init();touchKeys[key]=true},up=e=>{e.preventDefault();touchKeys[key]=false};b.addEventListener('pointerdown',down);b.addEventListener('pointerup',up);b.addEventListener('pointerleave',up);b.addEventListener('pointercancel',up)});
$('#run-touch').addEventListener('pointerdown',e=>{e.preventDefault();touchKeys.ShiftLeft=true});
['pointerup','pointerleave','pointercancel'].forEach(ev=>$('#run-touch').addEventListener(ev,()=>touchKeys.ShiftLeft=false));
$('#interact-touch').addEventListener('pointerdown',e=>{e.preventDefault();audio.init();if(dialogueOpen)advanceDialogue();else interact()});
$('#help-button').onclick=()=>{$('#help-screen').classList.remove('hidden');document.exitPointerLock?.()};
$('#help-close').onclick=()=>$('#help-screen').classList.add('hidden');
$('#resume-button').onclick=()=>$('#help-screen').classList.add('hidden');
$('#start-button').onclick=()=>{audio.init();isStarted=true;$('#start-screen').classList.add('hidden');say('You wake in the Low Quarter. Find the Archive, and do not trust the clean streets above.');applyTorch();if(currentChapter===1)showChapter(1)};
$('#restart-button').onclick=()=>location.reload();
function toggleAudio(){audio.init();audio.setMuted(!audio.muted);settings.sound=!audio.muted;persistSettings();updateSettingsUI()}
$('#audio-toggle').onclick=toggleAudio;
const mapPanel=$('#map-panel');
$('#map-toggle').onclick=()=>{const collapsed=mapPanel.classList.toggle('collapsed');$('#map-toggle').textContent=collapsed?'＋':'−';$('#map-toggle').setAttribute('aria-expanded',String(!collapsed));$('#map-toggle').setAttribute('aria-label',collapsed?'Expand map':'Minimize map');$('#map-toggle').title=collapsed?'Expand map':'Minimize map'};
// ----- Minimap -----
const map=$('#minimap'),mctx=map.getContext('2d');
const mapBlocks=colliders.filter(c=>!c.open&&((c.x2-c.x1)*(c.z2-c.z1))>60);
function drawMap(){
  const w=map.width,h=map.height,s=.7;
  const pos=(x,z)=>[w/2+x*s,h/2+z*s];
  mctx.clearRect(0,0,w,h);
  const bg=mctx.createLinearGradient(0,0,0,h);
  bg.addColorStop(0,'#c4c5b2');bg.addColorStop(.45,'#929382');bg.addColorStop(1,'#765846');
  mctx.fillStyle=bg;mctx.fillRect(0,0,w,h);
  // Roads.
  mctx.fillStyle='rgba(28,38,40,.72)';
  mctx.fillRect(w/2-6.5*s,0,13*s,h);mctx.fillRect(0,h/2-5.5*s,w,11*s);
  // Buildings.
  for(const c of mapBlocks){
    const x=c.x1*s+w/2,y=c.z1*s+h/2;
    mctx.fillStyle='rgba(226,234,222,.14)';mctx.fillRect(x,y,(c.x2-c.x1)*s,(c.z2-c.z1)*s);
    mctx.strokeStyle='rgba(226,234,222,.22)';mctx.lineWidth=1;mctx.strokeRect(x,y,(c.x2-c.x1)*s,(c.z2-c.z1)*s);
  }
  for(const i of interiors){
    const x=(i.x-i.w/2)*s+w/2,y=(i.z-i.d/2)*s+h/2;
    mctx.fillStyle='rgba(212,239,106,.13)';mctx.fillRect(x,y,i.w*s,i.d*s);
    mctx.strokeStyle='rgba(212,239,106,.34)';mctx.lineWidth=1;mctx.strokeRect(x,y,i.w*s,i.d*s);
  }
  // Tier boundaries and perimeter.
  mctx.setLineDash([3,3]);mctx.strokeStyle='rgba(240,240,215,.32)';
  for(const z of [10,-22]){const y=h/2+z*s;mctx.beginPath();mctx.moveTo(0,y);mctx.lineTo(w,y);mctx.stroke()}
  mctx.setLineDash([]);mctx.strokeStyle='rgba(255,144,108,.55)';mctx.lineWidth=2;mctx.beginPath();mctx.moveTo(0,h/2-72*s);mctx.lineTo(w,h/2-72*s);mctx.stroke();
  // Stations and objectives.
  const now=performance.now()*.004;
  for(const e of entities){
    if(e.type==='npc'||e.type==='cat')continue;
    const [x,y]=pos(e.x,e.z);
    const isGoal=e===objectives[objectiveIndex]?.target;
    mctx.fillStyle=e.type==='gate'?'#ff906c':e.type==='checkpoint'||e.type==='spireDoor'?'#e9d79a':e.active?'#d4ef6a':'#b8c3b8';
    mctx.beginPath();mctx.arc(x,y,isGoal?4.5:2.5,0,Math.PI*2);mctx.fill();
    if(isGoal){mctx.strokeStyle='rgba(255,240,180,'+(.45+Math.sin(now)*.25)+')';mctx.lineWidth=2;mctx.beginPath();mctx.arc(x,y,7+Math.sin(now)*1.5,0,Math.PI*2);mctx.stroke()}
  }
  for(const mem of memories)if(!mem.got){const [x,y]=pos(mem.group.position.x,mem.group.position.z);mctx.fillStyle='#e7c479';mctx.fillRect(x-1.5,y-1.5,3,3)}
  // Cats and parked cars.
  for(const c of cats){const [x,y]=pos(c.group.position.x,c.group.position.z);mctx.fillStyle='#d8c7a4';mctx.fillRect(x-1,y-1,2,2)}
  for(const c of colliders){const a=(c.x2-c.x1)*(c.z2-c.z1);if(a>7&&a<16&&!c.open){const [x,y]=pos((c.x1+c.x2)/2,(c.z1+c.z2)/2);mctx.fillStyle='rgba(20,30,32,.75)';mctx.fillRect(x-2,y-1,4,2)}}
  // Player arrow: the map is north-up, so rotate by -yaw.
  const [px,py]=pos(player.position.x,player.position.z);
  mctx.save();mctx.translate(px,py);mctx.rotate(-yaw);
  mctx.fillStyle='#f4f8e2';mctx.beginPath();mctx.moveTo(0,-7);mctx.lineTo(5,5);mctx.lineTo(0,3);mctx.lineTo(-5,5);mctx.closePath();mctx.fill();
  mctx.strokeStyle='#1a2a24';mctx.lineWidth=1;mctx.stroke();mctx.restore();
  mctx.fillStyle='#eef3df';mctx.font='8px monospace';mctx.fillText('N',w/2-3,9);
  mctx.fillStyle='rgba(238,243,223,.55)';mctx.font='6px monospace';mctx.fillText('HIGH',3,11);mctx.fillText('MID',3,h/2-16);mctx.fillText('LOW',3,h-4);
}
// ----- Collision and movement -----
const PLAYER_RADIUS=.42;
function collidesAt(x,z,r=PLAYER_RADIUS,kind=null){
  for(const c of colliders){
    if(c.open)continue;
    if(kind&&c.kind!==kind)continue;
    if(x+r>c.x1&&x-r<c.x2&&z+r>c.z1&&z-r<c.z2)return true;
  }
  return false;
}
const playerMotion={speed:0,dirX:0,dirZ:1,anim:0,idle:0};
function updatePlayerPose(dt,moving,speed){
  const damp=1-Math.exp(-dt*(moving?15:9));
  const lookHeading=yaw+Math.PI;
  let relativeYaw=Math.atan2(Math.sin(lookHeading-player.rotation.y),Math.cos(lookHeading-player.rotation.y));
  // The head tracks the camera through a broad shoulder-check range. Once
  // yaw is farther than ~62°, the body eases around behind it smoothly.
  const headYaw=THREE.MathUtils.clamp(relativeYaw,-1.08,1.08);
  if(Math.abs(relativeYaw)>1.08){
    player.rotation.y+=relativeYaw*(1-Math.exp(-dt*2.8));
    relativeYaw=Math.atan2(Math.sin(lookHeading-player.rotation.y),Math.cos(lookHeading-player.rotation.y));
  }
  playerMotion.anim+=dt*(moving?6.0+speed*1.15:1.15);
  playerMotion.idle+=dt;
  const gait=Math.min(1,speed/6.2);
  const swing=Math.sin(playerMotion.anim);
  const doubleSwing=Math.sin(playerMotion.anim*2);
  const breath=Math.sin(playerMotion.idle*1.75);
  const lean=moving?Math.min(.11,speed*.013):0;
  const legTarget0=moving?swing*.74*gait:0;
  const legTarget1=moving?-swing*.74*gait:0;
  const armTarget0=moving?-swing*.58*gait:breath*.022;
  const armTarget1=moving?swing*.58*gait:-breath*.022;
  playerRig.legs[0].rotation.x+=(legTarget0-playerRig.legs[0].rotation.x)*damp;
  playerRig.legs[1].rotation.x+=(legTarget1-playerRig.legs[1].rotation.x)*damp;
  playerRig.arms[0].rotation.x+=(armTarget0-playerRig.arms[0].rotation.x)*damp;
  playerRig.arms[1].rotation.x+=(armTarget1-playerRig.arms[1].rotation.x)*damp;
  playerRig.arms[0].rotation.z+=((.1+(moving?Math.sin(playerMotion.anim)*.035:breath*.008))-playerRig.arms[0].rotation.z)*damp;
  playerRig.arms[1].rotation.z+=((-.1-(moving?Math.sin(playerMotion.anim)*.035:breath*.008))-playerRig.arms[1].rotation.z)*damp;
  const bob=moving?Math.abs(doubleSwing)*.038*gait:breath*.008;
  playerRig.body.position.y+=(bob-playerRig.body.position.y)*damp;
  playerRig.body.rotation.x+=(lean-playerRig.body.rotation.x)*damp;
  playerRig.body.rotation.z+=(((moving?swing*.018:breath*.004))-playerRig.body.rotation.z)*damp;
  const headPitch=THREE.MathUtils.clamp(pitch,-.5,1.02);
  const idlePitch=moving?-lean*.35:Math.sin(playerMotion.idle*.8)*.018;
  playerRig.head.rotation.x+=(headPitch*-1+idlePitch-playerRig.head.rotation.x)*damp;
  playerRig.head.rotation.y+=(headYaw-playerRig.head.rotation.y)*damp;
}
function movePlayer(dt){
  const forward=(keys.KeyW||keys.ArrowUp||touchKeys.KeyW?1:0)-(keys.KeyS||keys.ArrowDown||touchKeys.KeyS?1:0);
  const strafe=(keys.KeyD||keys.ArrowRight||touchKeys.KeyD?1:0)-(keys.KeyA||keys.ArrowLeft||touchKeys.KeyA?1:0);
  run=!!(keys.ShiftLeft||keys.ShiftRight||touchKeys.ShiftLeft);
  const moving=!!(forward||strafe);
  if(moving){
    const len=Math.hypot(forward,strafe),f=forward/len,st=strafe/len;
    playerMotion.dirX=-Math.sin(yaw)*f+Math.cos(yaw)*st;
    playerMotion.dirZ=-Math.cos(yaw)*f-Math.sin(yaw)*st;
  }
  const targetSpeed=moving?(run?10.2:6.2):0;
  playerMotion.speed+=(targetSpeed-playerMotion.speed)*(1-Math.exp(-dt*(moving?13:17)));
  if(!moving&&playerMotion.speed<.02)playerMotion.speed=0;
  if(playerMotion.speed>.001){
    // Substep so a slow frame cannot tunnel through a wall; distance travelled
    // stays identical, which makes movement feel the same at any frame rate.
    let remaining=playerMotion.speed*dt;
    const dx=playerMotion.dirX,dz=playerMotion.dirZ,minZ=gateBlocker.open?-100:-68;
    let guard=0;
    while(remaining>0&&guard++<8){
      const step=Math.min(remaining,.34);remaining-=step;
      const nx=THREE.MathUtils.clamp(player.position.x+dx*step,-64,64),nz=THREE.MathUtils.clamp(player.position.z+dz*step,minZ,64);
      if(!collidesAt(nx,player.position.z))player.position.x=nx;
      if(!collidesAt(player.position.x,nz))player.position.z=nz;
    }
  }
  if(moving){
    const want=Math.atan2(playerMotion.dirX,playerMotion.dirZ);
    const diff=Math.atan2(Math.sin(want-player.rotation.y),Math.cos(want-player.rotation.y));
    player.rotation.y+=diff*(1-Math.exp(-dt*18));
  }
  updatePlayerPose(dt,playerMotion.speed>.12,playerMotion.speed);
}
let activeRoom=null;
const camTarget=new THREE.Vector3(),camDesired=new THREE.Vector3(),camClipped=new THREE.Vector3();
function updateCamera(dt){
  const room=interiorAt(player.position.x,player.position.z,0);
  activeRoom=room;
  if(window.__freezeCamera)return;
  camTarget.set(player.position.x,player.position.y+1.45,player.position.z);
  if(room){
    // Render from the doorway's interior side. The reduced, wall-clamped room
    // camera prevents the exterior view from bleeding through thick wall sections.
    const distance=3.25,horizontal=distance*Math.cos(pitch);
    camDesired.set(camTarget.x+Math.sin(yaw)*horizontal,camTarget.y+.78+Math.sin(pitch)*distance,camTarget.z+Math.cos(yaw)*horizontal);
    camDesired.x=THREE.MathUtils.clamp(camDesired.x,room.x-room.w/2+.72,room.x+room.w/2-.72);
    camDesired.z=THREE.MathUtils.clamp(camDesired.z,room.z-room.d/2+.72,room.z+room.d/2-.72);
    camDesired.y=THREE.MathUtils.clamp(camDesired.y,1.30,room.h-.50);
    let cx=camTarget.x,cz=camTarget.z;
    let safe=1;
    for(let i=1;i<=24;i++){
      const f=i/24;
      cx=camTarget.x+(camDesired.x-camTarget.x)*f;cz=camTarget.z+(camDesired.z-camTarget.z)*f;
      if(collidesAt(cx,cz,.12,'wall')){safe=Math.max(.04,(i-1)/24);break}
    }
    camClipped.copy(camTarget).lerp(camDesired,safe);
    // Do not allow a nearby wall to be on the camera's near plane.
    if(collidesAt(camClipped.x,camClipped.z,.18,'wall'))camClipped.copy(camTarget);
    camera.position.lerp(camClipped,1-Math.exp(-dt*9));
    camera.lookAt(camTarget.x,camTarget.y+.45,camTarget.z);
    return;
  }
  const distance=7.8;
  const horizontal=distance*Math.cos(pitch);
  camDesired.set(camTarget.x+Math.sin(yaw)*horizontal,camTarget.y+2.2+Math.sin(pitch)*distance,camTarget.z+Math.cos(yaw)*horizontal);
  let safe=1;
  // Only tall wall volumes can hide the player; low props and parked cars sit
  // below the camera and must not yank it into a close-up.
  for(let i=1;i<=18;i++){const f=i/18,cx=camTarget.x+(camDesired.x-camTarget.x)*f,cz=camTarget.z+(camDesired.z-camTarget.z)*f;if(collidesAt(cx,cz,.24,'wall')){safe=Math.max(.14,(i-1)/18);break}}
  camClipped.copy(camTarget).lerp(camDesired,safe);
  camera.position.lerp(camClipped,1-Math.exp(-dt*8));
  camera.lookAt(camTarget.x,camTarget.y+1,camTarget.z);
}
// ----- Animated population -----
function animateHumans(dt,t){
  const damp=1-Math.exp(-dt*7);
  for(const e of entities){
    if(e.type!=='npc')continue;const rig=e.rig,plan=e.plan||{type:'idle'};
    const baseY=rig.body.userData.baseY??0;
    e.activityClock=(e.activityClock||0)+dt;
    if(e===dialogueNpc){
      e.talkClock+=dt;const w=e.talkClock,k=e.talkCount%4;
      const a0=rig.arms[0].rotation,a1=rig.arms[1].rotation;
      let t0x=0,t0z=.1,t1x=0,t1z=-.1,headX=Math.sin(w*3.4)*.07,headY=Math.sin(w*2.1)*.16,bodyZ=0;
      if(k===0){t0x=-.95+Math.sin(w*3.2)*.14;t0z=.52;headY=.24;bodyZ=.025}
      else if(k===1){t0x=-.45+Math.sin(w*2.7)*.1;t0z=.4;t1x=-.35+Math.cos(w*2.9)*.1;t1z=-.35;headX=-.03;headY=Math.sin(w*1.8)*.1}
      else if(k===2){t1x=-1.0+Math.sin(w*3.5)*.12;t1z=-.55;headY=-.2;bodyZ=-.02}
      else{t0x=-.5;t0z=.18;t1x=-.5;t1z=-.18;headX=.09;headY=0;bodyZ=.012}
      a0.x+=(t0x-a0.x)*damp;a0.z+=(t0z-a0.z)*damp;
      a1.x+=(t1x-a1.x)*damp;a1.z+=(t1z-a1.z)*damp;
      rig.head.rotation.x+=(headX-rig.head.rotation.x)*damp;
      rig.head.rotation.y+=(headY-rig.head.rotation.y)*damp;
      rig.body.rotation.z+=(bodyZ-rig.body.rotation.z)*damp;
      rig.body.rotation.x+=(0-rig.body.rotation.x)*damp;
      rig.body.position.y=baseY+Math.sin(w*2.2)*.006;
      rig.legs[0].rotation.x*=.9;rig.legs[1].rotation.x*=.9;
      continue;
    }
    if(e.pose==='lying'){
      rig.body.position.y=baseY+Math.sin(t*1.2+e.idlePhase)*.008;
      rig.head.rotation.y=Math.sin(t*.5+e.idlePhase)*.1;rig.head.rotation.x=Math.sin(t*.34+e.idlePhase)*.04;
      continue;
    }
    if(plan.type==='patrol'||plan.type==='walk'){
      e.activityTimer-=dt;
      if(!e.walkTarget||e.activityTimer<=0)chooseNpcTarget(e);
      if(e.walkTarget){
        const dx=e.walkTarget.x-e.group.position.x,dz=e.walkTarget.z-e.group.position.z,d=Math.hypot(dx,dz);
        if(d<.22){e.activityTimer=0;rig.legs[0].rotation.x*=.84;rig.legs[1].rotation.x*=.84;rig.arms[0].rotation.x*=.88;rig.arms[1].rotation.x*=.88;rig.body.position.y+=(baseY-rig.body.position.y)*damp}
        else{
          const sp=plan.speed||.55,step=sp*dt,nx=e.group.position.x+dx/d*step,nz=e.group.position.z+dz/d*step;
          if(collidesAt(nx,nz,.34)){chooseNpcTarget(e)}
          else{
            e.group.position.x=nx;e.group.position.z=nz;e.x=nx;e.z=nz;
            const want=Math.atan2(dx,dz);e.group.rotation.y+=Math.atan2(Math.sin(want-e.group.rotation.y),Math.cos(want-e.group.rotation.y))*Math.min(1,dt*6);
          }
          const gait=1-Math.exp(-dt*16);
          const stride=Math.sin(e.activityClock*(6.8+sp*4.2)+e.idlePhase);
          const legSwing=stride*.62;
          rig.legs[0].rotation.x+=(legSwing-rig.legs[0].rotation.x)*gait;
          rig.legs[1].rotation.x+=(-legSwing-rig.legs[1].rotation.x)*gait;
          rig.arms[0].rotation.x+=(legSwing*.5-rig.arms[0].rotation.x)*damp;
          rig.arms[1].rotation.x+=(-legSwing*.5-rig.arms[1].rotation.x)*damp;
          rig.arms[0].rotation.z+=((.08+stride*.018)-rig.arms[0].rotation.z)*damp;rig.arms[1].rotation.z+=((-.08-stride*.018)-rig.arms[1].rotation.z)*damp;
          rig.body.position.y+=(baseY+Math.abs(stride)*.024-rig.body.position.y)*gait;
          rig.body.rotation.z+=(stride*.022-rig.body.rotation.z)*gait;
          rig.body.rotation.x+=((plan.crouch?plan.crouch*.4:.035)-rig.body.rotation.x)*damp;
          rig.head.rotation.y+=((Math.sin(e.activityClock*1.5+e.idlePhase)*.09+Math.sin(e.activityClock*3.1)*.025)-rig.head.rotation.y)*damp;
          rig.head.rotation.x+=((Math.sin(e.activityClock*2.2+e.idlePhase)*.025)-rig.head.rotation.x)*damp;
        }
      }
    }else if(plan.type==='sit'){
      const settle=1-Math.exp(-dt*5);
      rig.body.position.y+=(baseY-.4-rig.body.position.y)*settle;
      rig.legs[0].rotation.x+=(-1.34-rig.legs[0].rotation.x)*settle;
      rig.legs[1].rotation.x+=(-1.26-rig.legs[1].rotation.x)*settle;
      rig.arms[0].rotation.x+=(-.2+Math.sin(t*.8+e.idlePhase)*.04-rig.arms[0].rotation.x)*damp;
      rig.arms[1].rotation.x+=(-.16-Math.sin(t*.75+e.idlePhase)*.04-rig.arms[1].rotation.x)*damp;
      rig.arms[0].rotation.z+=(.2-rig.arms[0].rotation.z)*damp;rig.arms[1].rotation.z+=(-.2-rig.arms[1].rotation.z)*damp;
      rig.head.rotation.y+=(Math.sin(t*.35+e.idlePhase)*.24-rig.head.rotation.y)*damp;
      rig.head.rotation.x+=(Math.sin(t*.7+e.idlePhase)*.045-rig.head.rotation.x)*damp;
      rig.body.rotation.z+=((e.pose==='slumped'?.10:0)-rig.body.rotation.z)*damp;
      rig.body.rotation.x+=(0-rig.body.rotation.x)*damp;
    }else if(plan.type==='work'){
      const settle=1-Math.exp(-dt*4.2);
      rig.body.position.y+=((baseY-(plan.crouch||0))-rig.body.position.y)*settle;
      rig.body.rotation.x+=((plan.crouch?plan.crouch*.8:0)-rig.body.rotation.x)*settle;
      rig.body.rotation.z+=((e.pose==='slumped'?.10:0)-rig.body.rotation.z)*damp;
      const cycle=Math.sin(e.activityClock*2.6+e.idlePhase);
      rig.arms[0].rotation.x+=((-0.52+cycle*.34)-rig.arms[0].rotation.x)*damp;
      rig.arms[1].rotation.x+=((-0.46-cycle*.3)-rig.arms[1].rotation.x)*damp;
      rig.arms[0].rotation.z+=(.16-rig.arms[0].rotation.z)*damp;rig.arms[1].rotation.z+=(-.16-rig.arms[1].rotation.z)*damp;
      rig.head.rotation.y+=(Math.sin(e.activityClock*.5+e.idlePhase)*.25-rig.head.rotation.y)*damp;
      rig.head.rotation.x+=((plan.crouch?.3:Math.sin(e.activityClock*.7+e.idlePhase)*.12)-rig.head.rotation.x)*damp;
      rig.legs[0].rotation.x+=((plan.crouch?.45:0)-rig.legs[0].rotation.x)*damp;
      rig.legs[1].rotation.x+=((plan.crouch?.3:0)-rig.legs[1].rotation.x)*damp;
    }else{
      const settle=1-Math.exp(-dt*2.4);
      rig.body.position.y+=(baseY+Math.sin(t*1.15+e.idlePhase)*.012-rig.body.position.y)*settle;
      rig.body.rotation.z+=((e.pose==='slumped'?.12:0)-rig.body.rotation.z)*damp;
      rig.body.rotation.x+=(0-rig.body.rotation.x)*damp;
      rig.head.rotation.x+=(Math.sin(t*.7+e.idlePhase)*.08-rig.head.rotation.x)*damp;
      rig.head.rotation.y+=(Math.sin(t*.45+e.idlePhase)*.22-rig.head.rotation.y)*damp;
      rig.arms[0].rotation.x+=(Math.sin(t*.8+e.idlePhase)*.03-rig.arms[0].rotation.x)*damp;
      rig.arms[1].rotation.x+=(-Math.sin(t*.8+e.idlePhase)*.03-rig.arms[1].rotation.x)*damp;
      rig.arms[0].rotation.z+=(.1-rig.arms[0].rotation.z)*damp;
      rig.arms[1].rotation.z+=(-.1-rig.arms[1].rotation.z)*damp;
      rig.legs[0].rotation.x*=.9;rig.legs[1].rotation.x*=.9;
    }
  }
}
for(const e of entities)if(e.type==='npc')e.rig.body.userData.baseY=e.rig.body.position.y;
// ----- World animation -----
function updateDoors(dt){
  for(const d of doors){
    const dx=player.position.x-d.x,dz=player.position.z-d.z,dist=Math.hypot(dx,dz);
    const want=isStarted&&!gameEnded&&dist<3.5?1:0;
    d.amount+=(want-d.amount)*(1-Math.exp(-dt*(want?7.2:3.6)));
    if(Math.abs(want-d.amount)<.004)d.amount=want;
    const e=d.amount*d.amount*(3-2*d.amount);
    d.pivot.rotation.y=d.rotSign*Math.PI*.52*e;
    // Keep the doorway passable whenever the leaf is open enough, and never
    // close it on someone standing in the threshold.
    d.blocker.open=e>.3||dist<1.45;
  }
}
function updateWorld(dt,t){
  if(dialogueOpen)positionDialogueBubble();
  for(const e of entities){
    if(e.type==='relay'&&!e.active)for(const child of e.group.children)if(child.userData.orb)child.position.y=2+Math.sin(t*2+child.position.x*5)*.11;
  }
  for(const m of memories){m.group.rotation.y+=dt*.7;m.group.position.y=.85+Math.sin(t*2+m.index)*.12}
  for(const tree of paradise.children)if(tree.geometry?.type==='SphereGeometry')tree.rotation.z=Math.sin(t*.3+tree.position.x)*.006;
  for(const s of neonSigns){const flick=.82+Math.sin(t*2.1+s.phase)*.07+Math.sin(t*11.7+s.phase*2)*.035;s.mesh.material.opacity=THREE.MathUtils.clamp(flick,.56,1)}
  for(const f of fires){
    const p=.88+Math.sin(t*9+f.phase)*.1+Math.sin(t*21+f.phase*2)*.05;
    f.light.intensity=(currentChapter===1?20:14)*p;
    for(const layer of f.layers){
      const s=1+Math.sin(t*layer.speed+layer.phase)*.13;
      if(layer.sway){layer.mesh.scale.set(layer.base*s,layer.height*(.62+Math.sin(t*layer.speed*.7+layer.phase)*.3),layer.base*s);layer.mesh.rotation.z=Math.sin(t*6.3+layer.phase)*.24}
      else{layer.mesh.scale.set(layer.base*s,layer.height*(.86+Math.sin(t*layer.speed+layer.phase)*.18),layer.base*s);layer.mesh.rotation.y+=dt*.5}
    }
    if(f.glowMat){f.glowMat.opacity=.3+Math.sin(t*8.7+f.phase)*.07+Math.sin(t*18.3+f.phase*2)*.03;f.glow.scale.setScalar(2.0+Math.sin(t*7.3+f.phase)*.15)}
    for(const e of f.embers){
      e.mesh.position.y+=e.vy*dt;e.mesh.position.x+=Math.sin(t*2.2+e.phase)*e.drift*dt;e.mesh.position.z+=Math.cos(t*1.7+e.phase)*e.drift*dt;
      e.mesh.scale.setScalar(.018+Math.abs(Math.sin(t*3+e.phase))*.015);
      if(e.mesh.position.y>2.6){e.mesh.position.set((rand()-.5)*.5,1.0,(rand()-.5)*.5)}
    }
    f.flameGroup.rotation.y=Math.sin(t*.7+f.phase)*.08;
  }
  for(const gate of chapterGates){
    if(gate.opening&&gate.openT<1)gate.openT=Math.min(1,gate.openT+dt*.52);
    const e=gate.openT*gate.openT*(3-2*gate.openT);
    gate.hingeL.rotation.y=-1.98*e;gate.hingeR.rotation.y=1.98*e;
    gate.blocker.open=e>.55;
    gate.lever.pivot.rotation.x=-1.08*e;
    gate.lever.lamp.material=gate.opened?mats.neon:mats.orange;
    gate.lever.light.intensity=gate.opened?4:2+Math.sin(t*3+gate.z)*.8;
    if(gate.openT>.92&&!gate.clank){gate.clank=true;audio.tone(70,1.2,{type:'square',gain:.05,filter:160});audio.noiseBurst(.4,{gain:.1,freq:260})}
  }
  if(perimeterGate.opening&&perimeterGate.openT<1)perimeterGate.openT=Math.min(1,perimeterGate.openT+dt*.42);
  const pe=perimeterGate.openT*perimeterGate.openT*(3-2*perimeterGate.openT);
  gateLeft.position.x=-2.4-pe*5.2;gateRight.position.x=2.4+pe*5.2;
  gateBlocker.open=pe>.5;
  perimeterLever.pivot.rotation.x=-1.08*pe;
  perimeterLever.lamp.material=perimeterGate.opened?mats.neon:mats.orange;
  perimeterLever.light.intensity=perimeterGate.opened?4:2+Math.sin(t*4)*1.2;
  if(perimeterGate.openT>.92&&!perimeterGate.clank){perimeterGate.clank=true;audio.tone(52,2.4,{type:'sawtooth',gain:.07,filter:150});audio.noiseBurst(.8,{gain:.12,freq:200})}
  for(const w of fogWisps){w.sp.position.x+=Math.sin(t*.05+w.phase)*dt*w.speed;w.sp.position.z+=dt*w.speed*.2;w.sp.material.opacity=.055+Math.sin(t*.4+w.phase)*.02}
  updateBirds(dt,t);updateCats(dt,t);animateHumans(dt,t);updatePetFx(dt,t);
  for(const label of labels){
    if(!label.visible)continue;label.getWorldPosition(labelPos);
    const d=camera.position.distanceTo(labelPos),base=label.userData.labelType==='npc'?.095:.17;
    const w=THREE.MathUtils.clamp(d*base,label.userData.labelType==='npc'?.35:.6,label.userData.labelType==='npc'?2.4:4.4);
    label.scale.set(w,w*.25,1);
  }
}
// ----- Static geometry batching -----
// Thousands of tiny props are authored as individual meshes for clarity. Merge
// the immovable ones by material and spatial cell so the GPU sees a few hundred
// draw calls instead of a few thousand. Anything animated is marked dynamic and
// left untouched.
const BATCH_CELL=28;
function batchStaticWorld(){
  world.updateMatrixWorld(true);
  const buckets=new Map();
  world.traverse(o=>{
    if(!o.isMesh||o.isInstancedMesh||o.isSkinnedMesh)return;
    if(o.userData.dynamic)return;
    for(let p=o.parent;p&&p!==world;p=p.parent)if(p.userData.dynamic)return;
    const mat=o.material;
    if(!mat||Array.isArray(mat)||mat.transparent)return;
    const geo=o.geometry;
    if(!geo||!geo.attributes.position)return;
    const wp=new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
    const cx=Math.floor(wp.x/BATCH_CELL),cz=Math.floor(wp.z/BATCH_CELL);
    const attrs=Object.keys(geo.attributes).sort().join(',');
    const key=mat.uuid+'|'+cx+'|'+cz+'|'+(o.castShadow?1:0)+'|'+(geo.index?1:0)+'|'+attrs;
    let b=buckets.get(key);
    if(!b){b={mat,cast:o.castShadow,geos:[]};buckets.set(key,b)}
    b.geos.push(o);
  });
  let batches=0,removed=0;
  for(const b of buckets.values()){
    if(b.geos.length<2)continue;
    const geos=[];
    for(const m of b.geos){const g=m.geometry.clone();g.applyMatrix4(m.matrixWorld);geos.push(g)}
    const merged=mergeGeometries(geos,false);
    geos.forEach(g=>g.dispose());
    if(!merged)continue;
    merged.computeBoundingSphere();
    const mesh=new THREE.Mesh(merged,b.mat);
    mesh.castShadow=b.cast&&merged.boundingSphere.radius>0.9;mesh.receiveShadow=true;mesh.matrixAutoUpdate=false;
    world.add(mesh);
    for(const m of b.geos)m.parent.remove(m);
    batches++;removed+=b.geos.length;
  }
  return {batches,removed};
}
const batchStats=batchStaticWorld();

// ----- Local light culling and frame loop -----
// The city has dozens of point lights. Only the nearest fixtures are submitted
// to the shader; distant lamps still glow through emissive glass and halos.
const localLights=[];
scene.traverse(o=>{if(o.isPointLight)localLights.push({light:o,pos:o.getWorldPosition(new THREE.Vector3())})});
let lightClock=0;
function updateNearbyLights(dt){
  lightClock-=dt;if(lightClock>0)return;lightClock=.28;
  const px=player.position.x,pz=player.position.z;
  for(const l of localLights){const dx=l.pos.x-px,dz=l.pos.z-pz;l.d2=dx*dx+dz*dz}
  localLights.sort((a,b)=>a.d2-b.d2);
  const budget=innerWidth<760?6:9;
  localLights.forEach((l,i)=>{l.light.visible=i<budget&&l.d2<36*36});
}
renderer.shadowMap.autoUpdate=true;
// Adaptive resolution: only weak or thermally throttled devices lose pixel
// density, and it climbs straight back once frames recover. Capable hardware
// stays at full resolution, so the art never changes on a normal machine.
let renderScale=1,perfTime=0,perfFrames=0;
function applyRenderScale(){
  renderer.setPixelRatio(maxDPR()*renderScale);
  renderer.setSize(innerWidth,innerHeight,false);
  renderer.shadowMap.needsUpdate=true;
}
function updatePerf(rawDt){
  if(!isStarted||rawDt>.5)return;
  perfFrames++;perfTime+=rawDt;
  if(perfTime<3)return;
  const fps=perfFrames/perfTime;perfFrames=0;perfTime=0;
  if(fps<45&&renderScale>.75){renderScale=Math.max(.75,renderScale-.1);applyRenderScale()}
  else if(fps>57&&renderScale<1){renderScale=Math.min(1,renderScale+.05);applyRenderScale()}
}
// ----- Menu, settings, field slots and autosave -----
const SAVE_KEY='outside.field-saves.v1',SAVE_BACKUP_KEY='outside.field-saves.v1.bak',SETTINGS_KEY='outside.field-settings.v1';
function readStore(key,fallback){
  try{const raw=localStorage.getItem(key);return raw?JSON.parse(raw):fallback}catch(e){return fallback}
}
let storageWarned=false;
function writeStore(key,value){
  try{localStorage.setItem(key,JSON.stringify(value));return true}
  catch(e){
    if(!storageWarned&&typeof showToast==='function'){storageWarned=true;showToast('FIELD STORAGE // WRITE FAILED')}
    return false;
  }
}
const settings={sound:true,sensitivity:1,autosave:true,lighting:100,fog:55,orientation:'auto',labels:true,torch:false,...readStore(SETTINGS_KEY,{})};
settings.sound=settings.sound!==false;
settings.autosave=settings.autosave!==false;
settings.labels=settings.labels!==false;
settings.torch=settings.torch===true;
settings.sensitivity=Math.max(.5,Math.min(1.6,Number.isFinite(+settings.sensitivity)?+settings.sensitivity:1));
settings.lighting=Math.max(70,Math.min(130,Number.isFinite(+settings.lighting)?+settings.lighting:100));
settings.fog=Math.max(0,Math.min(100,Number.isFinite(+settings.fog)?+settings.fog:55));
settings.orientation=['auto','landscape','portrait'].includes(settings.orientation)?settings.orientation:'auto';
lookSensitivity=settings.sensitivity;
let saveData=readStore(SAVE_KEY,null);
if(!saveData||typeof saveData!=='object')saveData=readStore(SAVE_BACKUP_KEY,null);
if(!saveData||typeof saveData!=='object')saveData={slots:[null,null,null],autosave:null};
if(!Array.isArray(saveData.slots))saveData.slots=[null,null,null];
saveData.slots=saveData.slots.slice(0,3);
while(saveData.slots.length<3)saveData.slots.push(null);
if(!Object.prototype.hasOwnProperty.call(saveData,'autosave'))saveData.autosave=null;
let activeSlot=-1;
try{if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{})}catch(e){}
let autosaveTimer=300;
function persistSaves(){
  const ok=writeStore(SAVE_KEY,saveData);
  writeStore(SAVE_BACKUP_KEY,saveData);
  return ok;
}
function persistSettings(){settings.sensitivity=lookSensitivity;writeStore(SETTINGS_KEY,settings)}
function formatStamp(ms){
  if(!ms)return '—';
  try{return new Date(ms).toLocaleString(undefined,{month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit'})}catch(e){return '—'}
}
function formatCountdown(seconds){
  const s=Math.max(0,Math.ceil(seconds));
  return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
}
function snapshotGates(){
  return {
    a:{opened:gateA.opened},
    b:{opened:gateB.opened},
    perimeter:{opened:perimeterGate.opened}
  };
}
function captureState(){
  return {
    version:1,
    savedAt:Date.now(),
    objective:objectiveIndex,
    pass,
    solved:[...solved],
    fragments,
    memories:memories.map(m=>!!m.got),
    player:{x:player.position.x,y:player.position.y,z:player.position.z,rot:player.rotation.y},
    yaw,pitch,elapsed,
    archiveActive:!!archive.active,
    gates:snapshotGates()
  };
}
function applyGateState(gate,state){
  const opened=!!state?.opened,e=opened?1:0;
  gate.opened=opened;gate.opening=false;gate.openT=e;gate.clank=opened;
  gate.hingeL.rotation.y=-1.98*e;gate.hingeR.rotation.y=1.98*e;
  gate.blocker.open=opened;
  gate.lever.pivot.rotation.x=-1.08*e;
  gate.lever.lamp.material=opened?mats.neon:mats.orange;
  gate.lever.light.intensity=opened?4:2;
}
function applyPerimeterState(state){
  const opened=!!state?.opened,e=opened?1:0;
  perimeterGate.opened=opened;perimeterGate.opening=false;perimeterGate.openT=e;perimeterGate.clank=opened;
  gateLeft.position.x=-2.4-e*5.2;gateRight.position.x=2.4+e*5.2;
  gateBlocker.open=opened;
  perimeterLever.pivot.rotation.x=-1.08*e;
  perimeterLever.lamp.material=opened?mats.neon:mats.orange;
  perimeterLever.light.intensity=opened?4:2;
}
function restoreState(state){
  if(!state||typeof state!=='object')return false;
  pass=!!state.pass;
  solved=new Set(Array.isArray(state.solved)?state.solved:[]);
  fragments=Math.max(0,Math.min(3,Number(state.fragments)||0));
  memories.forEach((m,i)=>{
    m.got=!!(state.memories?.[i]);
    if(m.got){if(m.group.parent)world.remove(m.group)}
    else if(!m.group.parent)world.add(m.group);
  });
  const p=state.player||{};
  player.position.set(Number(p.x)||0,Number(p.y)||0,Number(p.z)||0);
  player.rotation.y=Number.isFinite(p.rot)?p.rot:0;
  yaw=Number.isFinite(state.yaw)?state.yaw:yaw;
  pitch=Number.isFinite(state.pitch)?state.pitch:pitch;
  elapsed=Math.max(0,Number(state.elapsed)||0);
  applyGateState(gateA,state.gates?.a);
  applyGateState(gateB,state.gates?.b);
  applyPerimeterState(state.gates?.perimeter);
  for(const e of entities){
    if(e.type==='relay'&&solved.has(e.id)){
      e.active=true;
      for(const c of e.group.children)if(c.userData.orb)c.material=mats.lit;
    }
  }
  archive.active=!!state.archiveActive||pass;
  if(archive.active)for(const c of archive.group.children)if(c.userData.orb)c.material=mats.lit;
  isStarted=false;
  setObjective(Math.max(0,Math.min(objectives.length-1,Number(state.objective)||0)));
  isStarted=true;gameEnded=false;menuFromCover=false;
  applyTorch();
  closePuzzle();closeDialogue();
  $('#start-screen').classList.add('hidden');$('#ending-screen').classList.add('hidden');$('#help-screen').classList.add('hidden');
  $('#menu-screen').classList.add('hidden');menuOpen=false;
  $('#fragment-count').textContent=`${fragments} / 3`;
  playerMotion.speed=0;
  updateObjectiveDistance();setLocation();drawMap();
  autosaveTimer=300;
  return true;
}
function saveSlot(i){
  if(!isStarted||i<0||i>2)return;
  activeSlot=i;
  saveData.slots[i]=captureState();
  persistSaves();renderSaveSlots();updateAutosaveUI();
  showToast(`FIELD SLOT 0${i+1} // SAVED`);
}
function deleteSlot(i){
  if(!isStarted||i<0||i>2||!saveData.slots[i])return;
  if(!confirm(`Reset field slot 0${i+1}? This clears only that save file.`))return;
  saveData.slots[i]=null;
  if(activeSlot===i)activeSlot=-1;
  persistSaves();renderSaveSlots();updateAutosaveUI();
  showToast(`FIELD SLOT 0${i+1} // RESET`);
}
function loadSlot(i){
  if(i<0||i>2||!saveData.slots[i])return;
  if(!restoreState(saveData.slots[i])){showToast('FIELD SLOT // UNREADABLE');return}
  activeSlot=i;
  audio.init();closeMenu();
  showToast(`FIELD SLOT 0${i+1} // RESTORED`);
  say('The field record settles back into place. The city remembers where you left it.');
}
function loadAutosave(){
  if(!saveData.autosave)return;
  if(!restoreState(saveData.autosave)){showToast('AUTOSAVE // UNREADABLE');return}
  activeSlot=-1;
  audio.init();closeMenu();
  showToast('AUTOSAVE // RESTORED');
  say('The city returns exactly where the last field record closed.');
}
// The browser can close, background or evict a tab at any time. Write the live
// state on the way out so Continue never falls back to an older record.
function writeFieldRecord(){
  if(!isStarted||gameEnded)return;
  const snap=captureState();
  saveData.autosave=snap;
  if(activeSlot>=0)saveData.slots[activeSlot]=snap;
  persistSaves();
}
window.addEventListener('pagehide',writeFieldRecord);
window.addEventListener('beforeunload',writeFieldRecord);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')writeFieldRecord()});
function updateAutosaveClock(){
  const detail=$('#autosave-detail'),foot=$('#menu-autosave-state');
  if(!detail)return;
  if(!settings.autosave){
    detail.textContent=saveData.autosave?`Paused · last saved ${formatStamp(saveData.autosave.savedAt)}`:'Paused · no field record yet';
  }else{
    const last=saveData.autosave?` · last ${formatStamp(saveData.autosave.savedAt)}`:'';
    detail.textContent=`Next in ${formatCountdown(autosaveTimer)}${last}`;
  }
  if(foot)foot.textContent=settings.autosave?`AUTOSAVE ON · ${formatCountdown(autosaveTimer)}`:'AUTOSAVE OFF';
}
function updateAutosaveUI(){
  const auto=saveData.autosave;
  const load=$('#autosave-load');
  if(load)load.disabled=!auto;
  $('#autosave-toggle')?.classList.toggle('off',!settings.autosave);
  if($('#autosave-toggle')){$('#autosave-toggle').textContent=settings.autosave?'ON':'OFF';$('#autosave-toggle').setAttribute('aria-pressed',String(settings.autosave))}
  $('#setting-autosave')?.classList.toggle('off',!settings.autosave);
  if($('#setting-autosave')){$('#setting-autosave').textContent=settings.autosave?'ON':'OFF';$('#setting-autosave').setAttribute('aria-pressed',String(settings.autosave))}
  updateAutosaveClock();
}
function renderSaveSlots(){
  const host=$('#save-slots');
  if(!host)return;
  const canWrite=isStarted;
  host.innerHTML='';
  for(let i=0;i<3;i++){
    const data=saveData.slots[i],o=data?objectives[Math.max(0,Math.min(objectives.length-1,Number(data.objective)||0))]:null;
    const chapter=o?chapters[Math.max(0,Math.min(2,(o.chapter||1)-1))].name:'';
    const slot=document.createElement('div');
    slot.className='save-slot '+(data?'filled':'empty');
    slot.dataset.slot=i;
    slot.innerHTML=`
      <div class="slot-index">0${i+1}</div>
      <div class="slot-copy"><b>${data?`CH. 0${o.chapter||1} · ${chapter}`:'EMPTY SLOT'}</b><small>${data?`${formatStamp(data.savedAt)} · ${o.title} · ${data.fragments||0} / 3`:'Ready for a new field record.'}</small></div>
      <div class="slot-actions">
        <button class="slot-action" data-slot-action="save" data-slot-index="${i}" ${canWrite?'':'disabled'}>SAVE</button>
        <button class="slot-action" data-slot-action="load" data-slot-index="${i}" ${data?'':'disabled'}>LOAD</button>
        <button class="slot-action danger" data-slot-action="delete" data-slot-index="${i}" ${data&&canWrite?'':'disabled'}>RESET</button>
      </div>`;
    host.append(slot);
  }
  const note=$('#save-note');
  if(note)note.textContent=canWrite?'Each slot carries its own position, mission state, memories and gates. Deleting a slot clears only that record.':'Choose a field record to continue. Save management is available from the pause menu once you are in the city.';
  updateAutosaveUI();
}
function lockOrientation(mode){try{const p=screen.orientation?.lock?.(mode);if(p&&typeof p.catch==='function')p.catch(()=>{})}catch(e){}}
function unlockOrientation(){try{screen.orientation?.unlock?.()}catch(e){}}
function showMenuPanel(panel){
  const open=panel==='settings'||panel==='save';
  $('#menu-actions').classList.toggle('hidden',open);
  $('#menu-sub').classList.toggle('hidden',open);
  $('#menu-settings-panel').classList.toggle('hidden',panel!=='settings');
  $('#menu-save-panel').classList.toggle('hidden',panel!=='save');
  if(panel==='save')renderSaveSlots();
  updateSettingsUI();
}
function openCoverPanel(panel){
  menuFromCover=true;
  showMenuPanel(panel);
  $('#start-screen').classList.add('hidden');
  $('#menu-screen').classList.remove('hidden');
}
function returnToCover(){
  menuFromCover=false;menuOpen=false;
  $('#menu-screen').classList.add('hidden');
  showMenuPanel('');
  $('#start-screen').classList.remove('hidden');
  for(const k in keys)keys[k]=false;
  for(const k in touchKeys)touchKeys[k]=false;
}
function openMenu(panel=''){
  if(!isStarted)return;
  menuFromCover=false;
  if(dialogueOpen)closeDialogue();
  if(!$('#puzzle-screen').classList.contains('hidden'))closePuzzle();
  menuOpen=true;
  lookDrag=null;
  for(const k in keys)keys[k]=false;
  for(const k in touchKeys)touchKeys[k]=false;
  document.exitPointerLock?.();
  audio.init();
  showMenuPanel(panel);
  $('#menu-screen').classList.remove('hidden');
}
function closeMenu(){
  if(menuFromCover){returnToCover();return}
  if(!menuOpen)return;
  menuOpen=false;$('#menu-screen').classList.add('hidden');showMenuPanel('');
  for(const k in keys)keys[k]=false;
}
function updateSettingsUI(){
  const soundOn=!audio.muted;
  const audioButton=$('#setting-audio');
  if(audioButton){audioButton.textContent=soundOn?'ON':'OFF';audioButton.classList.toggle('off',!soundOn);audioButton.setAttribute('aria-pressed',String(soundOn))}
  const slider=$('#setting-sensitivity');
  if(slider)slider.value=String(Math.round(lookSensitivity*100));
  const output=$('#setting-sensitivity-value');
  if(output)output.textContent=`${Math.round(lookSensitivity*100)}%`;
  const lighting=$('#setting-lighting'),lightingValue=$('#setting-lighting-value');
  if(lighting){lighting.value=String(settings.lighting)}if(lightingValue)lightingValue.textContent=`${settings.lighting}%`;
  const fog=$('#setting-fog'),fogValue=$('#setting-fog-value');
  if(fog){fog.value=String(settings.fog)}if(fogValue)fogValue.textContent=`${settings.fog}%`;
  const orientation=$('#setting-orientation');
  if(orientation){orientation.textContent=settings.orientation.toUpperCase();orientation.classList.toggle('off',settings.orientation==='auto');orientation.setAttribute('aria-pressed',String(settings.orientation==='landscape'||settings.orientation==='portrait'))}
  const labels=$('#setting-labels');
  if(labels){labels.textContent=settings.labels?'ON':'OFF';labels.classList.toggle('off',!settings.labels);labels.setAttribute('aria-pressed',String(settings.labels))}
  updateAutosaveUI();
}
function toggleAutosave(){
  settings.autosave=!settings.autosave;
  if(settings.autosave)autosaveTimer=300;
  persistSettings();updateAutosaveUI();
  showToast(settings.autosave?'AUTOSAVE // ON':'AUTOSAVE // OFF');
}
function autosaveTick(dt){
  if(!settings.autosave||!isStarted||gameEnded)return;
  autosaveTimer-=dt;
  if(autosaveTimer<=0){
    autosaveTimer=300;
    saveData.autosave=captureState();
    persistSaves();updateAutosaveUI();
    showToast('AUTOSAVE // FIELD RECORD WRITTEN');
  }
}
$('#menu-button').onclick=()=>openMenu();
$('#menu-close').onclick=closeMenu;
$('#menu-continue').onclick=()=>{if(!isStarted){returnToCover();return}closeMenu()};
$('#menu-settings').onclick=()=>showMenuPanel('settings');
$('#menu-save').onclick=()=>showMenuPanel('save');
document.querySelectorAll('[data-menu-back]').forEach(b=>b.onclick=()=>{if(menuFromCover)returnToCover();else showMenuPanel('')});
$('#menu-screen').addEventListener('click',e=>{if(e.target.id==='menu-screen')closeMenu()});
$('#setting-audio').onclick=()=>{toggleAudio();updateSettingsUI()};
$('#setting-autosave').onclick=toggleAutosave;
$('#autosave-toggle').onclick=toggleAutosave;
$('#setting-sensitivity').oninput=e=>{lookSensitivity=Math.max(.5,Math.min(1.6,Number(e.target.value)/100));settings.sensitivity=lookSensitivity;persistSettings();updateSettingsUI()};
$('#setting-lighting').oninput=e=>{settings.lighting=Number(e.target.value);persistSettings();applyVisualSettings();updateSettingsUI()};
$('#setting-fog').oninput=e=>{settings.fog=Number(e.target.value);persistSettings();applyVisualSettings();updateSettingsUI()};
$('#setting-orientation').onclick=()=>{settings.orientation=settings.orientation==='auto'?'landscape':settings.orientation==='landscape'?'portrait':'auto';document.body.dataset.orientation=settings.orientation;if(settings.orientation==='landscape')lockOrientation('landscape');else if(settings.orientation==='portrait')lockOrientation('portrait');else unlockOrientation();persistSettings();updateSettingsUI()};
$('#setting-labels').onclick=()=>{settings.labels=!settings.labels;document.body.classList.toggle('hide-field-labels',!settings.labels);persistSettings();updateSettingsUI()};
$('#cover-continue').onclick=()=>openCoverPanel('save');
$('#cover-settings').onclick=()=>openCoverPanel('settings');
$('#cover-quit').onclick=()=>{try{window.close()}catch(e){}};
$('#autosave-load').onclick=loadAutosave;
$('#save-slots').addEventListener('click',e=>{
  const b=e.target.closest('[data-slot-action]');if(!b)return;
  const i=Number(b.dataset.slotIndex),action=b.dataset.slotAction;
  if(action==='save')saveSlot(i);else if(action==='load')loadSlot(i);else if(action==='delete')deleteSlot(i);
});
if(!settings.sound)audio.setMuted(true);
function applyVisualSettings(){
  document.documentElement.style.setProperty('--city-light',String(settings.lighting/100));
  document.documentElement.style.setProperty('--cover-fog',String(settings.fog/100));
  document.body.classList.toggle('hide-field-labels',!settings.labels);
  document.body.dataset.orientation=settings.orientation;
  envPrefs.lighting=settings.lighting;envPrefs.fog=settings.fog;
  applyEnvironment();
}
applyVisualSettings();
renderSaveSlots();updateSettingsUI();

// ----- Field handset: notes, torch, contacts, messages and photos -----
const PHONE_KEY='outside.field-handset.v1';
const PHONE_PHOTO_POOL=[
  {id:'roof',title:'ELEVEN QUIET MINUTES',with:'MARA',place:'ARCHIVE ROOF',date:'09.14',sky:'#4c615b',glow:'#e8a765',tint:'#d4ef6a',note:'The grid failed. Nobody screamed. We just looked up.'},
  {id:'river',title:'THE RIVER STORY',with:'NOMA',place:'SOUTH EMBANKMENT',date:'08.02',sky:'#2c4c50',glow:'#6ec3b1',tint:'#9fe4d4',note:'She said the water sounded like a door left open.'},
  {id:'market',title:'BREAD AND STATIC',with:'KESH',place:'LOW MARKET',date:'07.19',sky:'#6a5138',glow:'#ff906c',tint:'#ffb196',note:'We split a loaf while the scanners argued with the rain.'},
  {id:'spire',title:'ABOVE THE LIGHTS',with:'SERAPHINE',place:'AURELIS SPIRE',date:'09.27',sky:'#343c4e',glow:'#e2c477',tint:'#e8ddb5',note:'The city looked smaller from up there. It still does.'},
  {id:'gate',title:'BEFORE THE GATE',with:'PELL',place:'MERIDIAN CHECK',date:'08.30',sky:'#3b4a45',glow:'#cfe078',tint:'#d4ef6a',note:'Pell held the pass like it might bite.'},
  {id:'cafe',title:'ONE LAST CUP',with:'DARA',place:'CAFE BELOW',date:'07.03',sky:'#5b4438',glow:'#ffc08a',tint:'#ff9b76',note:'The coffee was terrible. We stayed for an hour.'},
  {id:'block12',title:'SIGNAL PRACTICE',with:'SABLE',place:'BLOCK 12',date:'06.21',sky:'#40504e',glow:'#a9c0b7',tint:'#d4ef6a',note:'She taught me which windows still answer back.'},
  {id:'underpass',title:'NO RETURN ZONE',with:'REN',place:'UNDERPASS 4',date:'05.12',sky:'#283b41',glow:'#7fa8b1',tint:'#9dc8d8',note:'Ren said the trick is to keep walking like you belong.'}
];
function phoneId(prefix){return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2,5)}`}
function phoneTime(){const d=new Date();return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`}
function defaultPhoneThreads(){
  return [
    {id:'mara',name:'MARA',role:'ARCHIVE KEEPER',about:'Keeps the old transit archive and remembers what the city edits out. She gave you the first way in.',messages:[
      {from:'them',text:'The archive is awake. East door, under the dead sign.',time:'06:02'},
      {from:'them',text:'Write the pass phrase into your handset. Walls remember too much.',time:'06:03'},
      {from:'me',text:'I am inside. The terminal is listening.',time:'06:08'}
    ]},
    {id:'pell',name:'PELL',role:'SIGNAL ENGINEER',about:'A relay engineer who still knows which cables the city forgot to cut. He talks in tones when he is nervous.',messages:[
      {from:'them',text:'Relay 01 still answers. Listen low before you listen high.',time:'06:15'},
      {from:'them',text:'If the sequence fights you, clear it and start from the first tone.',time:'06:16'}
    ]},
    {id:'noma',name:'NOMA',role:'NEARLY GONE',about:'Lives at the edge of the lower quarter. She remembers the river better than she remembers her own name.',messages:[
      {from:'them',text:'I can hear the river under the road some nights.',time:'05:48'},
      {from:'me',text:'I will find the photographs in the archive.',time:'06:20'},
      {from:'them',text:'Keep the one with the green in it.',time:'06:21'}
    ]},
    {id:'kesh',name:'KESH',role:'SCAVENGER',about:'Trades in salvage, bread and rumors. Claims every locked door is just a negotiation that has not started yet.',messages:[
      {from:'them',text:'If you need a code, write it down. Do not trust your memory after the bells.',time:'06:31'}
    ]},
    {id:'seraphine',name:'SERAPHINE',role:'SPIRE DIRECTOR',about:'Keeps the Aurelis Spire running. She has never once described the city as a prison in writing.',messages:[
      {from:'them',text:'The final circuit is not a lock. It is an argument.',time:'06:40'},
      {from:'them',text:'Come to the Spire before the city decides you are a malfunction.',time:'06:41'}
    ]},
    {id:'unknown',name:'UNKNOWN',role:'NO CARRIER',about:'This contact has no registry entry. The messages arrive even when the handset is switched off.',messages:[
      {from:'them',text:'YOU ARE STILL INSIDE.',time:'03:14'},
      {from:'them',text:'PUT THE HANDSET DOWN.',time:'03:14'}
    ]}
  ];
}
function buildPhoneData(){
  const photos=PHONE_PHOTO_POOL.slice();
  for(let i=photos.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[photos[i],photos[j]]=[photos[j],photos[i]]}
  return {
    notes:[{id:phoneId('note'),title:'FIELD CODES',body:'Write any code you find here.\n\nRELAY 01 // \nRELAY 02 // \nRELAY 03 // \nPERIMETER // ',updated:Date.now()}],
    threads:defaultPhoneThreads(),
    photos:photos.slice(0,5),
    battery:84
  };
}
let phoneData=readStore(PHONE_KEY,null);
if(!phoneData||typeof phoneData!=='object')phoneData=buildPhoneData();
if(!Array.isArray(phoneData.notes))phoneData.notes=buildPhoneData().notes;
if(!Array.isArray(phoneData.threads)||!phoneData.threads.length)phoneData.threads=defaultPhoneThreads();
if(!Array.isArray(phoneData.photos)||!phoneData.photos.length)phoneData.photos=buildPhoneData().photos;
phoneData.notes=phoneData.notes.filter(n=>n&&typeof n==='object').map(n=>({id:n.id||phoneId('note'),title:String(n.title||'UNTITLED NOTE').slice(0,60),body:String(n.body||''),updated:Number(n.updated)||Date.now()}));
phoneData.threads=phoneData.threads.filter(t=>t&&typeof t==='object'&&t.id).map(t=>({...t,messages:Array.isArray(t.messages)?t.messages.filter(m=>m&&typeof m.text==='string'):[]}));
phoneData.photos=phoneData.photos.filter(p=>p&&typeof p==='object');
phoneData.battery=Math.max(1,Math.min(100,Number(phoneData.battery)||84));
function persistPhone(){writeStore(PHONE_KEY,phoneData)}
const phoneState={app:'home',noteId:null,threadId:null,contactId:null,photoId:null};
const PHONE_APPS={home:['FIELD HANDSET','HANDSET'],notes:['LOCAL MEMORY','NOTES'],torch:['AUXILIARY CELL','TORCH'],contacts:['CIVIC DIRECTORY','PEOPLE'],messages:['MESSAGE RELAY','MESSAGES'],photos:['FIELD ARCHIVE','PHOTOS']};
const escPhone=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// The torch is carried in the player's hand: it lights the three metres around
// them, throws a strong central cone and fades out by its outer distance. Wet
// ground, glass and metal catch the specular highlight, so the beam reflects.
const torch=new THREE.SpotLight('#ffe7bd',0,8,.34,.38,1.4);
torch.castShadow=false;
const torchFill=new THREE.PointLight('#ffdba6',0,4.2,2);
scene.add(torch);scene.add(torch.target);scene.add(torchFill);
torch.visible=false;torchFill.visible=false;
function updateTorchPose(){
  if(!torch.visible)return;
  const cp=Math.cos(pitch),fx=-Math.sin(yaw)*cp,fz=-Math.cos(yaw)*cp,fy=-Math.sin(pitch);
  const hx=player.position.x+fx*.22,hz=player.position.z+fz*.22,hy=1.62;
  torch.position.set(hx,hy,hz);
  // Aim into the ground a few metres ahead so the beam reads as a pool of
  // light around the player, then fades out before its eight-metre limit.
  torch.target.position.set(hx+fx*4.2,Math.max(.08,hy+fy*4.2-1.3),hz+fz*4.2);
  torch.target.updateMatrixWorld();
  torchFill.position.set(hx,hy-.2,hz);
}
function applyTorch(){
  const on=!!settings.torch&&isStarted&&!gameEnded;
  torch.visible=on;torchFill.visible=on;
  torch.intensity=on?14:0;
  torchFill.intensity=on?.6:0;
  updateTorchPose();
  document.body.classList.toggle('torch-on',on);
}

function currentPhoneNote(){return phoneData.notes.find(n=>n.id===phoneState.noteId)||null}
function currentPhoneThread(){return phoneData.threads.find(t=>t.id===phoneState.threadId)||null}
function currentPhonePhoto(){return phoneData.photos.find(p=>p.id===phoneState.photoId)||null}
function goPhoneApp(app){
  phoneState.app=PHONE_APPS[app]?app:'home';
  phoneState.threadId=null;phoneState.contactId=null;phoneState.photoId=null;
  if(phoneState.app==='notes'&&!currentPhoneNote())phoneState.noteId=phoneData.notes[0]?.id||null;
  renderPhone();
}
function openPhoneThread(id){
  phoneState.app='messages';phoneState.threadId=id;phoneState.contactId=null;phoneState.photoId=null;
  renderPhone();
}
function openPhoneContact(id){
  phoneState.app='contacts';phoneState.contactId=id;phoneState.threadId=null;phoneState.photoId=null;
  renderPhone();
}
function openPhone(app='home'){
  if(!isStarted||gameEnded)return;
  if(menuFromCover){returnToCover();return}
  if(menuOpen)closeMenu();
  if(dialogueOpen)closeDialogue();
  if(!$('#puzzle-screen').classList.contains('hidden'))closePuzzle();
  phoneOpen=true;
  phoneState.app=PHONE_APPS[app]?app:'home';phoneState.threadId=null;phoneState.contactId=null;phoneState.photoId=null;
  if(phoneState.app==='notes')phoneState.noteId=phoneData.notes[0]?.id||null;
  lookDrag=null;
  for(const k in keys)keys[k]=false;
  for(const k in touchKeys)touchKeys[k]=false;
  document.exitPointerLock?.();
  audio.init();
  $('#phone-screen').classList.remove('hidden');
  $('#phone-clock').textContent=$('#clock').textContent;
  renderPhone();
}
function closePhone(){
  if(!phoneOpen)return;
  phoneOpen=false;$('#phone-screen').classList.add('hidden');
  for(const k in keys)keys[k]=false;
  for(const k in touchKeys)touchKeys[k]=false;
}
function phoneNotice(text){
  const el=document.createElement('div');el.className='phone-notice';el.textContent=text;
  $('#phone-screen').append(el);setTimeout(()=>el.remove(),1900);
}
function toggleTorch(){
  settings.torch=!settings.torch;persistSettings();applyTorch();
  if(phoneOpen&&phoneState.app==='torch')renderPhone();
  if(phoneOpen)phoneNotice(settings.torch?'TORCH // ON':'TORCH // OFF');
  else showToast(settings.torch?'HANDSET TORCH // ON':'HANDSET TORCH // OFF');
}
function noteItem(note){
  const preview=note.body.replace(/\s+/g,' ').trim()||'Blank note';
  return `<button class="phone-note-item${note.id===phoneState.noteId?' active':''}" data-note-id="${escPhone(note.id)}"><b>${escPhone(note.title||'UNTITLED NOTE')}</b><small>${escPhone(preview.slice(0,52))}</small></button>`;
}
function renderPhoneHome(){
  const o=objectives[Math.max(0,Math.min(objectives.length-1,objectiveIndex))]||objectives[0];
  const apps=[['notes','✎','NOTES','Codes and memory'],['torch','◉','TORCH',settings.torch?'Beam is on':'Light the dark'],['contacts','◍','PEOPLE','Six known voices'],['messages','▤','MESSAGES','Relay threads'],['photos','▧','PHOTOS','Five kept images']];
  const recent=phoneData.threads.filter(t=>t.id!=='unknown'&&t.messages.length).sort((a,b)=>String(b.messages[b.messages.length-1]?.time||'').localeCompare(String(a.messages[a.messages.length-1]?.time||'')))[0]||phoneData.threads.find(t=>t.messages.length);
  const last=recent?.messages[recent.messages.length-1];
  return `<div class="phone-home-view">
    <div class="phone-hero"><small>FIELD SYSTEM 09</small><h3>Your pocket still works.</h3><p>The city cannot hear this handset. Write down what matters before the bells start again.</p></div>
    <div class="phone-quick">${apps.map(([id,icon,label,sub])=>`<button data-phone-app="${id}"><i>${icon}</i><b>${label}</b><span>${sub}</span></button>`).join('')}</div>
    <div class="phone-card"><span>ACTIVE DIRECTIVE</span><b>${escPhone(o.title)}</b><small>${escPhone(o.text)} · ${escPhone(o.desc)}</small></div>
    ${last?`<button class="phone-card phone-recent" data-thread-id="${escPhone(recent.id)}"><span>LATEST RELAY · ${escPhone(recent.name)}</span><b>${escPhone(last.text)}</b><small>TAP TO OPEN THREAD</small></button>`:''}
    <div class="phone-card"><span>HANDSET STATUS</span><b>TORCH ${settings.torch?'ON':'OFF'} · CELL ${phoneData.battery}% · MEMORY ${fragments} / 3</b><small>No carrier. Local memory intact.</small></div>
  </div>`;
}
function renderPhoneNotes(){
  const note=currentPhoneNote();
  return `<div class="phone-list-head"><span>${phoneData.notes.length} SAVED NOTE${phoneData.notes.length===1?'':'S'}</span><button data-phone-action="new-note">+ NEW NOTE</button></div>
    <div class="phone-note-list">${phoneData.notes.map(noteItem).join('')||'<div class="phone-empty">No notes yet.</div>'}</div>
    ${note?`<div class="phone-editor">
      <input id="phone-note-title" maxlength="60" value="${escPhone(note.title)}" aria-label="Note title" spellcheck="false">
      <textarea id="phone-note-body" maxlength="4000" placeholder="Write any code, name or phrase here..." spellcheck="false">${escPhone(note.body)}</textarea>
      <div class="phone-note-foot"><span id="phone-note-count">${note.body.length} CHARACTERS</span><button data-phone-action="delete-note">DELETE NOTE</button></div>
    </div>`:`<div class="phone-empty">Select a note, or create one for the next code you find.</div>`}`;
}
function renderPhoneTorch(){
  const on=!!settings.torch;
  return `<div class="phone-torch-view">
    <button class="phone-torch${on?' on':''}" data-phone-action="toggle-torch" aria-pressed="${on}"><i>◉</i><b>${on?'TORCH ON':'TORCH OFF'}</b><span>${on?'TAP TO POWER DOWN':'TAP TO POWER UP'}</span></button>
    <div class="phone-card"><span>AUXILIARY CELL</span><b>${phoneData.battery}% REMAINING</b><small>${on?'The beam is steady. Keep the handset pointed at the dark.':'A narrow beam for alleys the streetlamps forgot.'}</small></div>
    <p class="phone-hint">The torch keeps burning after you pocket the handset. Press <b>P</b> to open it again.</p>
  </div>`;
}
function renderPhoneContacts(){
  if(phoneState.contactId){
    const t=phoneData.threads.find(x=>x.id===phoneState.contactId);
    if(t)return `<button class="phone-back" data-phone-action="contacts">← ALL CONTACTS</button>
      <div class="phone-contact-card">
        <div class="phone-avatar">${escPhone(t.name.slice(0,2))}</div>
        <div><h3>${escPhone(t.name)}</h3><small>${escPhone(t.role)}</small></div>
        <p>${escPhone(t.about||'No registry notes.')}</p>
        <div class="phone-contact-actions"><button data-thread-id="${escPhone(t.id)}">MESSAGE</button><button data-phone-action="call">CALL</button></div>
      </div>`;
  }
  return `<div class="phone-list-head"><span>KNOWN VOICES</span><span>${phoneData.threads.length} CONTACTS</span></div>
    <div class="phone-contact-list">${phoneData.threads.map(t=>`<button class="phone-contact" data-contact-id="${escPhone(t.id)}"><span class="phone-avatar small">${escPhone(t.name.slice(0,2))}</span><span><b>${escPhone(t.name)}</b><small>${escPhone(t.role)}</small></span><i>›</i></button>`).join('')}</div>`;
}
function renderPhoneMessages(){
  const thread=currentPhoneThread();
  if(thread){
    return `<button class="phone-back" data-phone-action="messages">← ALL THREADS</button>
      <div class="phone-thread-head"><span class="phone-avatar small">${escPhone(thread.name.slice(0,2))}</span><div><b>${escPhone(thread.name)}</b><small>${escPhone(thread.role)}</small></div></div>
      <div class="phone-thread" id="phone-thread-scroll">${thread.messages.map(m=>`<div class="phone-bubble ${m.from==='me'?'me':'them'}"><p>${escPhone(m.text)}</p><small>${escPhone(m.time||'')}</small></div>`).join('')}</div>
      <div class="phone-quick-replies">${['On my way.','I found something.','Stay where you are.'].map(r=>`<button data-phone-reply="${escPhone(r)}">${escPhone(r)}</button>`).join('')}</div>
      <form class="phone-composer" data-phone-form="message"><input id="phone-message-input" maxlength="220" placeholder="Write a message..." autocomplete="off"><button type="submit">SEND</button></form>`;
  }
  return `<div class="phone-list-head"><span>RELAY THREADS</span><span>NO CARRIER</span></div>
    <div class="phone-thread-list">${phoneData.threads.map(t=>{const last=t.messages[t.messages.length-1];return `<button class="phone-thread-row" data-thread-id="${escPhone(t.id)}"><span class="phone-avatar small">${escPhone(t.name.slice(0,2))}</span><span><b>${escPhone(t.name)}</b><small>${escPhone(last?last.text:'No messages.')}</small></span><i>›</i></button>`}).join('')}</div>`;
}
function photoMarkup(p,large=false){
  return `<button class="phone-photo${large?' large':''}" data-photo-id="${escPhone(p.id)}" style="--photo-sky:${escPhone(p.sky)};--photo-glow:${escPhone(p.glow)};--photo-tint:${escPhone(p.tint)}">
    <span class="photo-scene"><i class="photo-sun"></i><i class="photo-skyline"></i><i class="photo-figure you"></i><i class="photo-figure them"></i><i class="photo-grain"></i></span>
    <span class="photo-meta"><b>${escPhone(p.title)}</b><small>${escPhone(p.with)} · ${escPhone(p.place)}</small></span>
  </button>`;
}
function renderPhonePhotos(){
  const p=currentPhonePhoto();
  if(p)return `<button class="phone-back" data-phone-action="photos">← GALLERY</button>${photoMarkup(p,true)}<div class="phone-card"><span>CAPTION</span><b>${escPhone(p.with)} · ${escPhone(p.place)} · ${escPhone(p.date)}</b><small>${escPhone(p.note)}</small></div>`;
  return `<div class="phone-list-head"><span>KEPT IMAGES</span><span>${phoneData.photos.length} FRAMES</span></div>
    <div class="phone-photo-grid">${phoneData.photos.map(x=>photoMarkup(x)).join('')}</div>
    <p class="phone-hint">Some pictures were already in the handset when you woke up.</p>`;
}
function renderPhone(){
  if(!phoneOpen)return;
  const meta=PHONE_APPS[phoneState.app]||PHONE_APPS.home;
  let eyebrow=meta[0],title=meta[1];
  if(phoneState.app==='contacts'&&phoneState.contactId){const t=phoneData.threads.find(x=>x.id===phoneState.contactId);if(t)title=t.name}
  if(phoneState.app==='messages'&&phoneState.threadId){const t=currentPhoneThread();if(t)title=t.name}
  if(phoneState.app==='photos'&&phoneState.photoId)title='PHOTO';
  $('#phone-eyebrow').textContent=eyebrow;$('#phone-title').textContent=title;$('#phone-battery').textContent=`${phoneData.battery}%`;
  document.querySelectorAll('.phone-dock [data-phone-app]').forEach(b=>b.classList.toggle('active',b.dataset.phoneApp===phoneState.app));
  const view=$('#phone-app-view');
  view.innerHTML=phoneState.app==='notes'?renderPhoneNotes():phoneState.app==='torch'?renderPhoneTorch():phoneState.app==='contacts'?renderPhoneContacts():phoneState.app==='messages'?renderPhoneMessages():phoneState.app==='photos'?renderPhonePhotos():renderPhoneHome();
  if(phoneState.app==='messages'&&phoneState.threadId)requestAnimationFrame(()=>{const s=$('#phone-thread-scroll');if(s)s.scrollTop=s.scrollHeight});
}
function sendPhoneMessage(text){
  const thread=currentPhoneThread(),value=String(text||'').trim();
  if(!thread||!value)return;
  thread.messages.push({from:'me',text:value.slice(0,220),time:phoneTime()});
  persistPhone();renderPhone();
  requestAnimationFrame(()=>{const i=$('#phone-message-input');i?.focus();const s=$('#phone-thread-scroll');if(s)s.scrollTop=s.scrollHeight});
  if(thread.id==='unknown'){
    setTimeout(()=>{
      const again=phoneData.threads.find(t=>t.id==='unknown');if(!again)return;
      again.messages.push({from:'them',text:['THE SIGNAL DOES NOT ANSWER.','YOU ARE STILL HOLDING IT.','STOP WRITING BACK.'][again.messages.length%3],time:phoneTime()});
      persistPhone();if(phoneOpen&&phoneState.app==='messages'&&phoneState.threadId==='unknown')renderPhone();
    },1400);
  }
}
$('#phone-button').onclick=()=>{if(phoneOpen)closePhone();else openPhone()};
$('#phone-close').onclick=closePhone;
$('#phone-home').onclick=()=>{if(phoneState.app==='home')closePhone();else goPhoneApp('home')};
$('#phone-screen').addEventListener('click',e=>{if(e.target.id==='phone-screen')closePhone()});
document.querySelectorAll('.phone-dock [data-phone-app]').forEach(b=>b.onclick=()=>goPhoneApp(b.dataset.phoneApp));
$('#phone-app-view').addEventListener('click',e=>{
  const appBtn=e.target.closest('[data-phone-app]');
  if(appBtn){goPhoneApp(appBtn.dataset.phoneApp);return}
  const noteBtn=e.target.closest('[data-note-id]');
  if(noteBtn){phoneState.noteId=noteBtn.dataset.noteId;renderPhone();return}
  const contactBtn=e.target.closest('[data-contact-id]');
  if(contactBtn){openPhoneContact(contactBtn.dataset.contactId);return}
  const threadBtn=e.target.closest('[data-thread-id]');
  if(threadBtn){openPhoneThread(threadBtn.dataset.threadId);return}
  const photoBtn=e.target.closest('[data-photo-id]');
  if(photoBtn){phoneState.photoId=photoBtn.dataset.photoId;renderPhone();return}
  const replyBtn=e.target.closest('[data-phone-reply]');
  if(replyBtn){sendPhoneMessage(replyBtn.dataset.phoneReply);return}
  const action=e.target.closest('[data-phone-action]')?.dataset.phoneAction;
  if(!action)return;
  if(action==='new-note'){
    const n={id:phoneId('note'),title:'UNTITLED NOTE',body:'',updated:Date.now()};
    phoneData.notes.unshift(n);phoneState.noteId=n.id;persistPhone();renderPhone();
    requestAnimationFrame(()=>$('#phone-note-title')?.select());
  }else if(action==='delete-note'){
    if(!phoneState.noteId)return;
    phoneData.notes=phoneData.notes.filter(n=>n.id!==phoneState.noteId);
    phoneState.noteId=phoneData.notes[0]?.id||null;persistPhone();renderPhone();
  }else if(action==='toggle-torch'){toggleTorch()}
  else if(action==='call'){phoneNotice('CALL FAILED // NO CARRIER')}
  else if(action==='contacts'||action==='messages'||action==='photos'){goPhoneApp(action)}
});
$('#phone-app-view').addEventListener('input',e=>{
  const note=currentPhoneNote();if(!note)return;
  if(e.target.id==='phone-note-title')note.title=e.target.value.slice(0,60);
  else if(e.target.id==='phone-note-body')note.body=e.target.value;
  else return;
  note.updated=Date.now();persistPhone();
  const item=document.querySelector(`.phone-note-item[data-note-id="${note.id}"]`);
  if(item){const b=item.querySelector('b'),s=item.querySelector('small');if(b)b.textContent=note.title||'UNTITLED NOTE';if(s)s.textContent=(note.body.replace(/\s+/g,' ').trim()||'Blank note').slice(0,52)}
  const count=$('#phone-note-count');if(count)count.textContent=`${note.body.length} CHARACTERS`;
});
$('#phone-app-view').addEventListener('submit',e=>{
  if(!e.target.matches('[data-phone-form="message"]'))return;
  e.preventDefault();
  const input=$('#phone-message-input');
  sendPhoneMessage(input?.value||'');
});
let elapsed=0,mapClock=0,hudClock=0;
function frame(){
  requestAnimationFrame(frame);
  const rawDt=clock.getDelta();
  const dt=Math.min(rawDt,.1);elapsed+=dt;
  updateDoors(dt);
  if(isStarted&&!dialogueOpen&&!menuOpen&&!phoneOpen&&$('#puzzle-screen').classList.contains('hidden')){
    movePlayer(dt);checkInteraction();collectMemories();checkEnding();
    if(!gameEnded)autosaveTick(dt);
  }else if(isStarted){
    playerMotion.speed=0;updatePlayerPose(dt,false,0);
  }
  updateCamera(dt);updateTorchPose();updateEnvironment(dt);
  if(!menuOpen)updateWorld(dt,elapsed);
  updateNearbyLights(dt);
  mapClock-=dt;if(mapClock<=0){mapClock=.1;drawMap()}
  hudClock-=dt;
  if(hudClock<=0){
    hudClock=.12;
    setLocation();updateObjectiveDistance();
    if(menuOpen)updateAutosaveClock();
    $('#clock').textContent=`${String(6+Math.floor(elapsed/60)).padStart(2,'0')}:${String(Math.floor(elapsed%60)).padStart(2,'0')}`;
    if(phoneOpen)$('#phone-clock').textContent=$('#clock').textContent;
    const heading=((Math.round(((yaw*180/Math.PI)%360)+360)%360)+360)%360;
    $('#compass b').textContent=`${String(heading).padStart(3,'0')}°`;
  }
  updateSunShadow(player.position.x,player.position.z);
  audio.update(dt,elapsed,player.position);
  renderer.render(scene,camera);
  updatePerf(rawDt);
}
function resize(){camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setPixelRatio(maxDPR()*renderScale);renderer.setSize(innerWidth,innerHeight,false);renderer.shadowMap.needsUpdate=true;if(isMobile())document.body.classList.add('mobile')}
window.addEventListener('resize',resize);
camera.position.set(0,5,24);camera.lookAt(0,1,15);drawMap();frame();
// Temporary validation hook (removed after smoke testing).
window.__dbg={player,entities,interiors,cats,birds,colliders,doors,setObjective,openPuzzle,submitPuzzle,interact,petCat,relay1,relay2,relay3,checkpoint,spireDoor,archive,camera,keys,movePlayer,gateA,gateB,perimeterGate,perimeterLever,audio,scene,renderer,batchStats,saveSlot,loadSlot,deleteSlot,captureState,restoreState,autosaveTick,torch,torchFill,updateDoors,updateCamera,updateTorchPose,updateNearbyLights,settings,applyTorch,get menuOpen(){return menuOpen},get autosaveTimer(){return autosaveTimer},set autosaveTimer(v){autosaveTimer=v},get activeSlot(){return activeSlot},get yaw(){return yaw},set yaw(v){yaw=v},get pitch(){return pitch},set pitch(v){pitch=v},get pass(){return pass},get objectiveIndex(){return objectiveIndex},get solved(){return solved},teleport:(x,z)=>{player.position.set(x,0,z);},get nearby(){return nearby}};
