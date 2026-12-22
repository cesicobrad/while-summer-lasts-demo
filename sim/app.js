import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const setStatus = (t) => { statusEl.textContent = t; };

// ---------- UI values ----------
const sliders = ['eyeSmooth','panMax','tiltMax','jitter','lead','gain','thresh','jawMax','attack','release','lag','steps',
                 'panC','tiltC','jawC','eyeRatio','jawRatio','camGain','camYOff','eyeSize','eyeFwd','eyeSpread','socketBlend','creep','farSize','nearSize','proxManual'];
const P = {};
const qp = new URLSearchParams(location.search);
for (const id of sliders) {
  const el = $(id), out = $(id + 'V');
  if (qp.has(id)) el.value = qp.get(id);
  const upd = () => { P[id] = parseFloat(el.value); if (out) out.textContent = el.value; };
  el.addEventListener('input', upd); upd();
}
const toggles = { invPan:false, invTilt:false, invJaw:false };
for (const id of Object.keys(toggles)) {
  $(id).addEventListener('click', () => { toggles[id] = !toggles[id]; $(id).classList.toggle('on', toggles[id]); });
}

// ---------- three.js scene ----------
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = (THREE.AgXToneMapping ?? THREE.ACESFilmicToneMapping);
renderer.toneMappingExposure = 1.2;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;   // soft-edged shadows instead of hard ones
view.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0e0e10);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.75;   // soft wrap-around light, like the big softboxes in the Blender render
const camera = new THREE.PerspectiveCamera(28, 1, 0.01, 10);
camera.position.set(0, 0.11, 0.78);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.1, 0);
controls.enableDamping = true;
// gallery lighting: warm soft key, cool fill, strong rim from behind
const key = new THREE.DirectionalLight(0xffe9d2, 1.3); key.position.set(-0.55, 0.55, 0.7);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 14; key.shadow.blurSamples = 25; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.002;
Object.assign(key.shadow.camera, { left: -0.25, right: 0.25, top: 0.35, bottom: -0.25, near: 0.1, far: 3 });
scene.add(key);
const fill = new THREE.DirectionalLight(0xd8e4ff, 0.5); fill.position.set(0.7, 0.05, 0.6); scene.add(fill);
const rim = new THREE.DirectionalLight(0xfff6ea, 1.1); rim.position.set(0.45, 0.45, -0.6); scene.add(rim);
scene.add(new THREE.HemisphereLight(0xfff7ee, 0x2a2622, 0.35));
const floor = new THREE.Mesh(new THREE.CircleGeometry(0.6, 64), new THREE.ShadowMaterial({ opacity: 0.35 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = -0.16; floor.receiveShadow = true; scene.add(floor);

function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view); resize();

// ---------- model ----------
const rig = { eyes: [], jaw: null, crosshead: null, crossBase: null, shells: [], hatch: [] };
const EYE_CENTERS = { L: new THREE.Vector3(-0.0323, 0.1186, 0.054), R: new THREE.Vector3(0.0323, 0.1186, 0.054) };
const JAW_PIVOT = new THREE.Vector3(0, 0.055, -0.005);   // hinge axis; jaw is closed at rest and drops open

new GLTFLoader().load('../3d/head_assembly.glb', (gltf) => {
  const root = gltf.scene;
  scene.add(root);
  root.updateMatrixWorld(true);
  const byName = (n) => root.getObjectByName(n);
  for (const s of ['L', 'R']) {
    const pivot = new THREE.Object3D();
    pivot.position.copy(EYE_CENTERS[s]);
    root.add(pivot); pivot.updateMatrixWorld(true);
    for (const n of [`Glass_eye_${s}`, `Iris_${s}`, `Pupil_${s}`, `Eye_stub_${s}`]) { const o = byName(n); if (o) pivot.attach(o); }
    rig.eyes.push(pivot);
  }
  const jp = new THREE.Object3D(); jp.position.copy(JAW_PIVOT); root.add(jp); jp.updateMatrixWorld(true);
  for (const n of ['Jaw', 'Jaw_arms', 'Jaw_lever']) { const o = byName(n); if (o) jp.attach(o); }
  root.traverse((m) => {
    if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true;
    const mat = m.material;
    if (mat && mat.map && /Paraffin/.test(mat.name)) {
      // wax: matte with a soft sheen instead of hard plastic highlights
      const wax = new THREE.MeshPhysicalMaterial({
        map: mat.map, normalMap: mat.normalMap, normalScale: new THREE.Vector2(1.1, 1.1),
        roughness: 0.62, metalness: 0, sheen: 0.6, sheenRoughness: 0.8, sheenColor: new THREE.Color(0xfff1e2),
        clearcoat: 0.08, clearcoatRoughness: 0.5, envMapIntensity: 1.0,
      });
      wax.name = mat.name; m.material = wax;
    }
  });
  rig.jaw = jp;
  // keep the original face so the socket warp can be re-applied when the eye sliders move
  rig.warp = ['Face_shell', 'Eye_cup_L', 'Eye_cup_R'].map(byName).filter(Boolean).map((m) => {
    const pos = m.geometry.attributes.position, world = new Float32Array(pos.count * 3), v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); world.set([v.x, v.y, v.z], i * 3); }
    return { m, world, inv: m.matrixWorld.clone().invert() };
  });
  warpKey = '';
  window.sim = { THREE, scene, camera, controls, rig, root };   // for debugging from the console
  rig.crosshead = byName('Crosshead'); if (rig.crosshead) rig.crossBase = rig.crosshead.position.clone();
  for (const n of ['Face_shell', 'Back_hatch', 'Neck_shell', 'Jaw']) {
    const o = byName(n); if (!o) continue;
    o.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); rig.shells.push(m); } });
  }
  const hatch = byName('Back_hatch'), spk = byName('Speaker_57mm');
  rig.hatch = [hatch, spk].filter(Boolean);
  setStatus('Model loaded. Move the mouse over the head, or turn on the webcam.');
  dispatchEvent(new Event('model-ready'));
}, (e) => { if (e.total) setStatus(`Loading model… ${Math.round(100 * e.loaded / e.total)}%`); },
   (err) => setStatus('Could not load ../3d/head_assembly.glb — serve the Art Project folder over http.\n' + err));

// ---------- view buttons ----------
let xray = false, hatchHidden = false;
function setXray(on) {
  xray = on; $('btnXray').classList.toggle('on', xray); $('vXray')?.classList.toggle('on', xray);
  for (const m of rig.shells) { m.material.transparent = xray; m.material.opacity = xray ? 0.22 : 1; m.material.depthWrite = !xray; }
}
function setHatch(hidden) { hatchHidden = hidden; $('btnHatch').classList.toggle('on', hatchHidden); $('vHatch')?.classList.toggle('on', hatchHidden); rig.hatch.forEach((o) => { o.visible = !hatchHidden; }); }
$('btnXray').onclick = () => setXray(!xray);
$('btnHatch').onclick = () => setHatch(!hatchHidden);
$('btnFront').onclick = () => { camera.position.set(0, 0.11, 0.75); controls.target.set(0, 0.1, 0); };
$('btnSide').onclick = () => { camera.position.set(-0.75, 0.13, 0.05); controls.target.set(0, 0.1, 0); };

// ---------- gaze targets: mouse or webcam ----------
let gazeMode = 'mouse';
// ?mouse=1: no webcam at all. The normal-eyed head follows the mouse, and the pointer near the face counts as standing close.
const MOUSE_ONLY = new URLSearchParams(location.search).get('mouse') === '1';
const target = { x: 0, y: 0, seen: false };   // -1..1, +x = head's left (viewer's right), +y = up
view.addEventListener('pointermove', (e) => {
  if (gazeMode !== 'mouse') return;
  const r = view.getBoundingClientRect();
  target.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  target.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
  target.seen = true;
});
let mouseOut = true;
view.addEventListener('pointerenter', () => { mouseOut = false; });
view.addEventListener('pointerleave', () => { mouseOut = true; });

// People tracking: MediaPipe PoseLandmarker (lite) finds whole bodies, so it still works at 1–4 m
// where a face detector gives up. We aim at the head (nose/eyes/ears) of the biggest (closest) person,
// stick with that person while they stay in view, and let the eyes wander when nobody is there.
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const POSE_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
let detector = null, video = $('cam'), lastVideoTime = -1, lastDetect = 0, camMirror = false;
const trk = { x: 0, y: 0, has: false, lastSeen: -1e9, people: 0 };   // smoothed head position, image coords 0..1
const idle = { x: 0, y: 0, next: 0 };
$('btnMouse').onclick = () => { gazeMode = 'mouse'; $('btnMouse').classList.add('on'); $('btnWebcam').classList.remove('on'); video.style.display = 'none'; $('dot').style.display = 'none'; };
async function startWebcam() {
  try {
    setStatus('Starting webcam + people tracker…');
    if (!detector) {
      const vision = await import(MP);
      const fileset = await vision.FilesetResolver.forVisionTasks(MP + '/wasm');
      const opts = (delegate) => ({
        baseOptions: { modelAssetPath: POSE_MODEL, delegate }, runningMode: 'VIDEO', numPoses: 4,
        minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4, minTrackingConfidence: 0.4 });
      try { detector = await vision.PoseLandmarker.createFromOptions(fileset, opts('GPU')); }
      catch { detector = await vision.PoseLandmarker.createFromOptions(fileset, opts('CPU')); }
    }
    if (!video.srcObject) {
      video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      await video.play();
    }
    gazeMode = 'webcam'; video.style.display = 'block';
    $('btnWebcam').classList.add('on'); $('btnMouse').classList.remove('on');
    setStatus('Webcam on: the eyes follow the closest person.');
  } catch (err) { setStatus('Webcam failed: ' + err.message); }
}
$('btnWebcam').onclick = startWebcam;
$('btnCamMirror').onclick = () => { camMirror = !camMirror; $('btnCamMirror').classList.toggle('on', camMirror); };

const HEAD_PTS = [0, 2, 5, 7, 8];   // nose, eyes, ears
function personInfo(lm) {
  let sx = 0, sy = 0, sw = 0;
  for (const i of HEAD_PTS) { const p = lm[i], w = Math.max(0, (p.visibility ?? 1) - 0.2); sx += p.x * w; sy += p.y * w; sw += w; }
  if (sw < 0.2) return null;
  const sh = Math.hypot(lm[11].x - lm[12].x, lm[11].y - lm[12].y);
  const ears = Math.hypot(lm[7].x - lm[8].x, lm[7].y - lm[8].y) * 2.2;
  return { x: sx / sw, y: sy / sw, size: Math.max(sh, ears) };
}
function pollPeople(now) {
  if (gazeMode !== 'webcam' || !detector || video.readyState < 2 || video.currentTime === lastVideoTime) return;
  if (now - lastDetect < 33) return;   // ~30 detections/s max, keeps the render loop smooth
  lastVideoTime = video.currentTime; lastDetect = now;
  let res; try { res = detector.detectForVideo(video, now); } catch { return; }
  const people = (res.landmarks || []).map(personInfo).filter(Boolean);
  trk.people = people.length;
  if (!people.length) return;
  // biggest person wins, but whoever we're already watching gets a bonus so the eyes don't flick between people
  let best = null, bestScore = -1;
  for (const p of people) {
    const near = trk.has && now - trk.lastSeen < 1500 && Math.hypot(p.x - trk.x, p.y - trk.y) < 0.15;
    const score = p.size * (near ? 1.6 : 1);
    if (score > bestScore) { bestScore = score; best = p; }
  }
  if (!trk.has || now - trk.lastSeen > 1500) { trk.x = best.x; trk.y = best.y; }
  else {
    // adaptive smoothing: steady when still, quick when the person moves
    const d = Math.hypot(best.x - trk.x, best.y - trk.y), a = clamp(0.35 + d * 8, 0.35, 0.9);
    trk.x += (best.x - trk.x) * a; trk.y += (best.y - trk.y) * a;
  }
  trk.size = best.size; trk.has = true; trk.lastSeen = now;
}
function idleDrift(now) {
  // nobody there: drift between slow, random looks around the room
  if (now > idle.next) { idle.x = (Math.random() * 2 - 1) * 0.6; idle.y = (Math.random() * 2 - 1) * 0.3; idle.next = now + 1800 + Math.random() * 2500; }
  target.x += (idle.x - target.x) * 0.02; target.y += (idle.y - target.y) * 0.02; target.seen = true;
}
function updateGazeTarget(now) {
  if (gazeMode !== 'webcam') { if (mouseOut) idleDrift(now); return; }
  const dot = $('dot');
  if (trk.has && now - trk.lastSeen < 900) {
    // Raw (unmirrored) camera image: a person on the image's left is on the head's left (viewer's right, +x).
    const cx = camMirror ? 1 - trk.x : trk.x;
    target.x = (0.5 - cx) * 2 * P.camGain; target.y = (0.5 - trk.y) * 2 * P.camGain + P.camYOff; target.seen = true;
    if (!document.body.classList.contains('present') && video.style.display !== 'none') {
      const vr = video.getBoundingClientRect(), r = view.getBoundingClientRect();
      dot.style.display = 'block';
      dot.style.left = (vr.left - r.left + (1 - trk.x) * vr.width - 5) + 'px';   // preview is shown mirrored
      dot.style.top = (vr.top - r.top + trk.y * vr.height - 5) + 'px';
    }
    idle.next = 0;
  } else {
    dot.style.display = 'none';
    idleDrift(now);
  }
}

// ---------- audio / jaw ----------
const AC = window.AudioContext || window.webkitAudioContext;
let actx = null, analyser = null, srcNode = null, audioBuffer = null, demoNodes = [];
let jawBuffer = null, jawNode = null;   // optional vocals stem: drives the jaw while the full song plays
const tbuf = new Float32Array(2048);
// Audio graph: sources -> tap -> speakers (full song)
//                         tap -> [voice band 350-3200 Hz] -> analyser (drives the jaw)
// The filter ignores drones, bass and cymbals so the jaw follows the singing, not the backing.
const VOICE_LO = 350, VOICE_HI = 3200;
let tap = null, hp = null, lp = null;
const voiceEl = $('voiceOnly');
function routeAnalysis() {
  if (!tap) return;
  tap.disconnect(); tap.connect(actx.destination);
  tap.connect(voiceEl.checked ? hp : analyser);
}
function ctx() {
  if (!actx) {
    actx = new AC();
    analyser = actx.createAnalyser(); analyser.fftSize = 2048;
    hp = actx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = VOICE_LO; hp.Q.value = 0.7;
    lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = VOICE_HI; lp.Q.value = 0.7;
    hp.connect(lp).connect(analyser);
    tap = actx.createGain();
    routeAnalysis();
    buildMood();
    crushReady = loadCrusher();
  }
  return actx;
}

const VOICE_URL = '../audio/mee-ree-yeh/part1_loop_clean.mp3';   // Suno lead vocal, part 1, seamless loop

// ---------- proximity mood ----------
// Far away the song plays normally in a big room. As a viewer comes closer the band gets muffled and
// distant, and the isolated vocal comes forward: first clear and intimate (diction, presence), then
// doubled, warbling, gritty and trembling when someone is right in front of the head.
const mood = {};
function buildMood() {
  const c = actx, g = (v) => { const n = c.createGain(); n.gain.value = v; return n; };
  mood.songIn = g(1);
  mood.songLP = c.createBiquadFilter(); mood.songLP.type = 'lowpass'; mood.songLP.frequency.value = 18000; mood.songLP.Q.value = 0.5;
  mood.songDry = g(1); mood.songWet = g(0.4);
  const rev = c.createConvolver(), len = Math.floor(c.sampleRate * 2.4), ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
  rev.buffer = ir;
  mood.songIn.connect(mood.songLP); mood.songLP.connect(mood.songDry).connect(c.destination);
  mood.songLP.connect(rev).connect(mood.songWet).connect(c.destination);
  // vocal layer (the vocals stem, played in sync on top of the song)
  mood.voxIn = g(1);
  mood.presence = c.createBiquadFilter(); mood.presence.type = 'peaking'; mood.presence.frequency.value = 3500; mood.presence.Q.value = 0.9; mood.presence.gain.value = 0;
  mood.low = c.createBiquadFilter(); mood.low.type = 'highshelf'; mood.low.frequency.value = 6000; mood.low.gain.value = 0;
  const shaper = c.createWaveShaper(), curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * 6) * 0.6; }
  shaper.curve = curve; shaper.oversample = '2x';
  mood.voxDry = g(1); mood.drive = g(0);
  const mix = g(1);
  mood.voxIn.connect(mood.presence).connect(mood.low);
  mood.low.connect(mood.voxDry).connect(mix); mood.low.connect(shaper).connect(mood.drive).connect(mix);
  // detuned double: a short, wobbling delay mixed back in sounds like a second, slightly wrong voice
  const dly = c.createDelay(0.1); dly.delayTime.value = 0.028;
  const wob = c.createOscillator(); wob.frequency.value = 0.35; const wobG = g(0.006); wob.connect(wobG).connect(dly.delayTime); wob.start();
  mood.double = g(0);
  mix.connect(dly).connect(mood.double);
  mood.voxOut = g(0);
  mix.connect(mood.voxOut); mood.double.connect(mood.voxOut);
  // tremble: fast amplitude wobble when very close
  mood.trem = g(1); const lfo = c.createOscillator(); lfo.frequency.value = 6.5; mood.tremDepth = g(0); lfo.connect(mood.tremDepth).connect(mood.trem.gain); lfo.start();
  mood.voxOut.connect(mood.trem).connect(c.destination);
}
let prox = 0, creepLvl = 0, lastMood = 0, demoMode = 0;
window.simAudio = { get actx() { return actx; }, get analyser() { return analyser; }, mood };   // debugging
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function updateMood(now, dt) {
  let raw = 0;
  if (gazeMode === 'webcam' && trk.has && now - trk.lastSeen < 900) raw = clamp((trk.size - P.farSize) / Math.max(0.01, P.nearSize - P.farSize), 0, 1);
  if (MOUSE_ONLY && !mouseOut) raw = clamp(1.15 - Math.hypot(target.x, target.y) * 1.3, 0, 1);
  if (P.proxManual >= 0) raw = P.proxManual;
  const tau = raw > prox ? 0.6 : 1.5;   // creeps in fairly fast, lets go slowly
  prox += (raw - prox) * (1 - Math.exp(-dt / tau));
  creepLvl = demoMode === 0 || demoMode === 4 ? prox * P.creep : 0;   // demo modes 1-3 stay calm
  if (!actx || !mood.songIn || now - lastMood < 50) return;
  lastMood = now;
  const c = creepLvl, t = actx.currentTime, set = (p, v) => p.setTargetAtTime(v, t, 0.12);
  set(mood.songLP.frequency, 18000 * Math.pow(650 / 18000, Math.pow(c, 1.3)));
  set(mood.songDry.gain, 1 - 0.7 * c);
  set(mood.songWet.gain, 0.4 * (1 - c));
  set(mood.voxOut.gain, demoMode === 4 ? 1 : 1.5 * ss(0.12, 0.65, c));
  set(mood.presence.gain, 9 * ss(0.1, 0.6, c));
  set(mood.low.gain, -10 * ss(0.75, 1, c));
  set(mood.drive.gain, 0.6 * ss(0.55, 1, c));
  set(mood.double.gain, 0.85 * ss(0.35, 0.85, c));
  set(mood.tremDepth.gain, 0.5 * ss(0.7, 1, c));
}
voiceEl.addEventListener('change', () => { routeAnalysis(); if (jawBuffer || audioBuffer) prepareLevels(jawBuffer || audioBuffer); });
let voxNode = null;
function stopAudio() {
  stopVoice();
  try { srcNode?.stop(); } catch {} srcNode = null;
  try { voxNode?.stop(); } catch {} voxNode = null;
  try { jawNode?.stop(); } catch {} jawNode = null;
  demoNodes.forEach((n) => { try { n.stop?.(); n.disconnect(); } catch {} }); demoNodes = [];
}
$('file').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  setStatus('Decoding ' + f.name + '…');
  audioBuffer = await ctx().decodeAudioData(await f.arrayBuffer());
  await prepareLevels(jawBuffer || audioBuffer);
  setStatus(`Loaded ${f.name} (${audioBuffer.duration.toFixed(1)} s). Press Play.`);
};
// load a song by URL too, e.g. put song.mp3 in this folder and open index.html?audio=song.mp3
async function loadAudioUrl(url) {
  const buf = await (await fetch(url)).arrayBuffer();
  audioBuffer = await ctx().decodeAudioData(buf);
  await prepareLevels(jawBuffer || audioBuffer);
  setStatus(`Loaded ${url} (${audioBuffer.duration.toFixed(1)} s)${jawBuffer ? ' + vocals for the jaw' : ''}. Press Play.`);
}
async function loadJawUrl(url) {
  jawBuffer = await ctx().decodeAudioData(await (await fetch(url)).arrayBuffer());
  await prepareLevels(jawBuffer);
}
$('jawFile').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  jawBuffer = await ctx().decodeAudioData(await f.arrayBuffer());
  await prepareLevels(jawBuffer);
  setStatus(`Jaw now follows ${f.name}. The speakers still play the full song.`);
};
window.simLoadAudio = loadAudioUrl;
// the presentation song and its vocals stem load by default; ?audio= / ?jaw= override them, ?audio=none skips
const qs = new URLSearchParams(location.search);
const qAudio = qs.get('audio') === 'none' ? null : (qs.get('audio') || VOICE_URL);
const qJaw = qs.get('audio') === 'none' ? null : qs.get('jaw');
(async () => {
  try { if (qJaw) await loadJawUrl(qJaw); if (qAudio) await loadAudioUrl(qAudio); }
  catch (e) { setStatus('Could not load audio: ' + e.message); }
})();
$('btnPlay').onclick = () => {
  if (!audioBuffer) { setStatus('Choose an audio file first (your Suno song), or press Demo voice.'); return; }
  stopAudio(); ctx().resume();
  if (songPeak) liveShaper = makeJawShaper(songPeak);
  srcNode = actx.createBufferSource(); srcNode.buffer = audioBuffer;
  if (jawBuffer) {
    // full song through the proximity "mood" chain; the vocals stem drives the jaw silently and also
    // plays as a separate layer that comes forward when someone is close
    srcNode.connect(mood.songIn);
    jawNode = actx.createBufferSource(); jawNode.buffer = jawBuffer;
    jawNode.connect(voiceEl.checked ? hp : analyser);
    voxNode = actx.createBufferSource(); voxNode.buffer = jawBuffer; voxNode.connect(mood.voxIn);
    const t0 = actx.currentTime + 0.05; srcNode.start(t0); jawNode.start(t0); voxNode.start(t0);
  } else {
    srcNode.connect(tap); srcNode.start();
  }
  const me = srcNode;
  me.onended = () => { if (me === srcNode && $('loop').checked) $('btnPlay').onclick(); };
};
$('btnStop').onclick = stopAudio;
$('btnDemo').onclick = () => {
  liveShaper = makeJawShaper();
  stopAudio(); const c = ctx(); c.resume();
  // crude sung "voice": sawtooth through a vowel filter, amplitude chopped into syllables
  const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 196;
  const vib = c.createOscillator(); vib.frequency.value = 5; const vibG = c.createGain(); vibG.gain.value = 3; vib.connect(vibG).connect(osc.frequency);
  const f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 700; f1.Q.value = 3;
  const amp = c.createGain(); amp.gain.value = 0;
  osc.connect(f1).connect(amp).connect(tap);
  const t0 = c.currentTime + 0.05; let t = t0;
  const notes = [196, 220, 247, 220, 196, 175, 196, 165, 196, 220, 262, 247, 220, 196];
  for (let i = 0; t < t0 + 14; i++) {
    const dur = [0.35, 0.25, 0.5, 0.3, 0.7][i % 5], gap = [0.08, 0.05, 0.25, 0.06, 0.4][i % 5];
    osc.frequency.setValueAtTime(notes[i % notes.length], t);
    f1.frequency.setValueAtTime([700, 450, 900, 350, 600][i % 5], t);
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(0.5, t + 0.04);
    amp.gain.setValueAtTime(0.45, t + dur - 0.06); amp.gain.linearRampToValueAtTime(0, t + dur);
    t += dur + gap;
  }
  osc.start(t0); vib.start(t0); osc.stop(t); vib.stop(t);
  demoNodes = [osc, vib, f1, amp];
};

// envelope -> jaw angle (shared by live sim and the offline export)
function makeJawShaper(fixedPeak) {
  let env = 0, peak = 0.02;
  const fn = (rmsRaw, dt) => {
    // auto-level: divide by a slowly decaying peak so any song uses the full jaw range
    if (fixedPeak) peak = fixedPeak; else peak = Math.max(rmsRaw, peak * Math.pow(0.85, dt), 0.01);
    const rms = Math.min(1, rmsRaw / peak);
    fn.level = rmsRaw < 0.003 ? 0 : rms;
    const k = rms > env ? P.attack : P.release;
    env += (rms - env) * (1 - Math.pow(1 - k, dt * 60));
    let open = Math.max(0, env - P.thresh) * P.gain;
    open = Math.min(1, open);
    const steps = creepLvl > 0.75 ? 3 : P.steps;   // puppet-like snapping when someone is very close
    if (steps > 0) open = Math.round(open * steps) / steps;
    return open * P.jawMax;
  };
  fn.level = 0;
  return fn;
}
let liveShaper = makeJawShaper();   // auto-level for the demo voice; replaced by a fixed level for loaded songs
const lagBuf = [];   // [time, angle]
function liveRms() {
  if (!analyser) return 0;
  analyser.getFloatTimeDomainData(tbuf);
  let s = 0; for (let i = 0; i < tbuf.length; i++) s += tbuf[i] * tbuf[i];
  return Math.sqrt(s / tbuf.length);
}

// ---------- jaw track export ----------
// same voice-band filter as the live jaw, rendered offline
async function analysisSamples(buf) {
  if (!voiceEl.checked) return buf.getChannelData(0);
  const off = new OfflineAudioContext(1, buf.length, buf.sampleRate);
  const s = off.createBufferSource(); s.buffer = buf;
  const h = off.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = VOICE_LO; h.Q.value = 0.7;
  const l = off.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = VOICE_HI; l.Q.value = 0.7;
  s.connect(h).connect(l).connect(off.destination); s.start();
  return (await off.startRendering()).getChannelData(0);
}
// measure the whole song once (same way as the export), so live playback and the exported track match
async function prepareLevels(buf) {
  const s = await analysisSamples(buf), win = Math.floor(buf.sampleRate / 50), r = [];
  for (let i = 0; i * win < s.length; i++) {
    let q = 0; const a = i * win, b = Math.min(s.length, a + win);
    for (let j = a; j < b; j++) q += s[j] * s[j];
    r.push(Math.sqrt(q / Math.max(1, b - a)));
  }
  r.sort((x, y) => x - y);
  songPeak = Math.max(0.01, r[Math.floor(r.length * 0.98)] || 0.01);
  liveShaper = makeJawShaper(songPeak);
}
let songPeak = 0;
$('btnTrack').onclick = async () => {
  if (!audioBuffer) { setStatus('Load the song first, then export.'); return; }
  const src = jawBuffer || audioBuffer;
  const hz = 50, ch = await analysisSamples(src), sr = src.sampleRate, win = Math.floor(sr / hz);
  const rmsList = [];
  for (let i = 0; i * win < ch.length; i++) {
    let s = 0; const a = i * win, b = Math.min(ch.length, a + win);
    for (let j = a; j < b; j++) s += ch[j] * ch[j];
    rmsList.push(Math.sqrt(s / Math.max(1, b - a)));
  }
  const sorted = [...rmsList].sort((x, y) => x - y), p98 = Math.max(0.01, sorted[Math.floor(sorted.length * 0.98)] || 0.01);
  const shaper = makeJawShaper(p98), lagFrames = Math.round((P.lag / 1000) * hz), out = rmsList.map((r) => shaper(r, 1 / hz));
  const delayed = new Array(lagFrames).fill(0).concat(out).slice(0, out.length);
  const servo = delayed.map((deg) => Math.round(clamp(P.jawC + (toggles.invJaw ? -1 : 1) * deg * P.jawRatio, 0, 180)));
  const lines = [];
  for (let i = 0; i < servo.length; i += 25) lines.push('  ' + servo.slice(i, i + 25).join(','));
  const h = `// jaw_track.h — generated by the head simulator\n// ${audioBuffer.duration.toFixed(2)} s, ${hz} frames/s, jaw servo angles in degrees\n` +
    `#pragma once\n#include <Arduino.h>\nconst uint16_t JAW_TRACK_HZ = ${hz};\nconst uint32_t JAW_TRACK_LEN = ${servo.length};\n` +
    `const uint8_t JAW_TRACK[] = {\n${lines.join(',\n')}\n};\n`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([h], { type: 'text/plain' })); a.download = 'jaw_track.h'; a.click();
  setStatus(`Exported jaw_track.h (${servo.length} frames). Put it next to head_serial.ino.`);
};

// ---------- serial ----------
let writer = null;
$('btnSerial').onclick = async () => {
  if (!('serial' in navigator)) { setStatus('Web Serial is not available in this browser. Use Chrome or Edge.'); return; }
  try {
    const port = await navigator.serial.requestPort(); await port.open({ baudRate: 115200 });
    writer = port.writable.getWriter(); $('btnSerial').classList.add('on'); $('btnSerial').textContent = 'Arduino connected';
  } catch (err) { setStatus('Serial: ' + err.message); }
};
const enc = new TextEncoder(); let lastSend = 0;

// ---------- giant eyes: grow the sockets with the eyeballs ----------
// Around each eye, the face shell (lids, socket rim) is scaled up about the eye centre by the same factor as the
// eyeball, then blended smoothly back to the untouched face further out, so the head itself has giant eyes
// instead of normal sockets with oversized balls stuck on top.
let warpKey = null;
const EYE_R = 0.0118;   // eyeball radius at size 1
function eyeTransform(s) {
  const c = EYE_CENTERS[s], S = P.eyeSize;
  return { c, S, t: new THREE.Vector3(c.x * (S - 1) * P.eyeSpread, 0, P.eyeFwd / 1000) };
}
function applySocketWarp() {
  const key = `${P.eyeSize}|${P.eyeSpread}|${P.eyeFwd}|${P.socketBlend}`;
  if (!rig.warp || key === warpKey) return;
  warpKey = key;
  const eyes = ['L', 'R'].map(eyeTransform), v = new THREE.Vector3();
  for (const { m, world, inv } of rig.warp) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = world[i * 3], y = world[i * 3 + 1], z = world[i * 3 + 2];
      let dx = 0, dy = 0, dz = 0;
      for (const { c, S, t } of eyes) {
        const R0 = EYE_R * 1.2, R1 = R0 * (1.6 + 1.6 * (S - 1)) * P.socketBlend;   // inner: pure scale, outer: blend out
        const px = x - c.x, py = y - c.y, pz = z - c.z, d = Math.hypot(px, py);
        if (d >= R1 || z < c.z - 0.03) continue;
        const front = z > c.z - 0.01 ? 1 : (z - (c.z - 0.03)) / 0.02;   // leave the back of the head alone
        const tt = d <= R0 ? 0 : (d - R0) / (R1 - R0), w = (1 - tt * tt * (3 - 2 * tt)) * front;
        const k = (S - 1) * (d > R0 ? R0 / d : 1);   // scale inside R0, constant-size push beyond it
        dx += w * (px * k + t.x); dy += w * (py * k + t.y); dz += w * (pz * (S - 1) * (d > R0 ? (R0 / d) ** 3 : 1) + t.z);
      }
      v.set(x + dx, y + dy, z + dz).applyMatrix4(inv);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true; m.geometry.computeBoundingSphere();
  }
}

// ---------- main loop ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const eye = { pan: 0, tilt: 0 }; let jit = { x: 0, y: 0, next: 0 }, jawDeg = 0, prev = performance.now();
let soundStart = -1;
function tick(now) {
  const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
  pollPeople(now); updateGazeTarget(now); applySocketWarp(); updateMood(now, dt); updateDist(now, dt);
  // gaze
  const jj = P.jitter * (1 - 0.85 * creepLvl);   // close up: a locked, unblinking stare
  if (now > jit.next) { jit = { x: (Math.random() * 2 - 1) * jj, y: (Math.random() * 2 - 1) * jj, next: now + 300 + Math.random() * 1500 }; }
  let tp = 0, tt = 0;
  if (target.seen) { tp = clamp(target.x, -1, 1) * P.panMax; tt = clamp(target.y, -1, 1) * P.tiltMax; }
  tp += jit.x; tt += jit.y;
  // jaw
  const rms = liveRms();
  const raw = liveShaper(rms, dt);
  lagBuf.push([now, raw]);
  while (lagBuf.length > 1 && now - lagBuf[0][0] > P.lag + 160 * creepLvl) lagBuf.shift();   // dubbed-voice lag grows up close
  jawDeg = lagBuf[0][1];
  // look-ahead: when sound begins, the eyes jump to the target a beat early (they "listen" first)
  if (liveShaper.level > P.thresh && soundStart < 0) soundStart = now;
  if (liveShaper.level <= P.thresh * 0.5) soundStart = -1;
  const k = soundStart > 0 && now - soundStart < P.lead ? 0.5 : P.eyeSmooth * (1 - 0.35 * creepLvl);
  const a = 1 - Math.pow(k, dt * 60);
  eye.pan += (tp - eye.pan) * a; eye.tilt += (tt - eye.tilt) * a;
  // apply to rig
  const yaw = THREE.MathUtils.degToRad(eye.pan), pitch = THREE.MathUtils.degToRad(-eye.tilt);
  for (let i = 0; i < rig.eyes.length; i++) {
    const p = rig.eyes[i], c = EYE_CENTERS[i ? 'R' : 'L'];
    p.rotation.set(pitch, yaw, 0, 'YXZ');
    p.scale.setScalar(P.eyeSize);
    p.position.set(c.x * (1 + (P.eyeSize - 1) * P.eyeSpread), c.y, c.z + P.eyeFwd / 1000);
  }
  if (rig.crosshead && rig.crossBase) {
    rig.crosshead.position.set(rig.crossBase.x - 0.028 * Math.sin(yaw), rig.crossBase.y + 0.028 * Math.sin(-pitch) * -1, rig.crossBase.z);
  }
  if (rig.jaw) rig.jaw.rotation.x = THREE.MathUtils.degToRad(jawDeg);
  // servo values
  const sp = Math.round(clamp(P.panC + (toggles.invPan ? -1 : 1) * eye.pan * P.eyeRatio, 0, 180));
  const st = Math.round(clamp(P.tiltC + (toggles.invTilt ? -1 : 1) * eye.tilt * P.eyeRatio, 0, 180));
  const sj = Math.round(clamp(P.jawC + (toggles.invJaw ? -1 : 1) * jawDeg * P.jawRatio, 0, 180));
  $('readout').textContent = `eye pan ${eye.pan.toFixed(1)}°  tilt ${eye.tilt.toFixed(1)}°  jaw ${jawDeg.toFixed(1)}°\nservo  P${sp}  T${st}  J${sj}${writer ? '  → sending' : ''}\n` +
    `person size ${trk.has && now - trk.lastSeen < 900 ? (trk.size ?? 0).toFixed(2) : '—'}  proximity ${prox.toFixed(2)}  mood ${creepLvl < 0.3 ? 'far: song' : creepLvl < 0.7 ? 'near: voice comes forward' : 'close: creepy'}`;
  if (writer && now - lastSend > 20) { lastSend = now; writer.write(enc.encode(`P${sp} T${st} J${sj}\n`)).catch(() => {}); }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---------- presentation mode ----------
// P (or the button) hides the panel and webcam preview, frames the head to fill the screen and goes fullscreen.
// Esc leaves fullscreen and presentation mode together.
let savedCam = null;
function setPresent(on) {
  if (on === document.body.classList.contains('present')) return;
  document.body.classList.toggle('present', on);
  if (on) {
    savedCam = { pos: camera.position.clone(), tgt: controls.target.clone() };
    camera.position.set(0, 0.115, 0.56); controls.target.set(0, 0.095, 0);
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    if (savedCam) { camera.position.copy(savedCam.pos); controls.target.copy(savedCam.tgt); }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
}
$('btnPresent').onclick = () => setPresent(true);
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
  if (e.key === 'p' || e.key === 'P' || e.key === 'F2') { e.preventDefault(); setPresent(!document.body.classList.contains('present')); }
});
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setPresent(false); });
if (qp.get('webcam') === '1' && !MOUSE_ONLY) startWebcam();
if (qp.get('present') === '1') { document.body.classList.add('present'); camera.position.set(0, 0.115, 0.56); controls.target.set(0, 0.095, 0); }

// =====================================================================================
// ---------- demo screen: four modes (keys 1-4), P = fullscreen, H = old controls ----------
// =====================================================================================
// Bit-crusher as an AudioWorklet loaded from a blob, so the page stays a single folder.
let crushReady = null;
const CRUSH_SRC = `
class Crush extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [
    { name: 'bits', defaultValue: 16, minValue: 1, maxValue: 16, automationRate: 'k-rate' },
    { name: 'down', defaultValue: 1, minValue: 1, maxValue: 64, automationRate: 'k-rate' } ]; }
  constructor() { super(); this.h = [0, 0]; this.c = 0; }
  process(inputs, outputs, p) {
    const i = inputs[0], o = outputs[0];
    if (!i || !i.length) return true;
    const step = Math.pow(0.5, p.bits[0] - 1), down = p.down[0];
    let c = this.c;
    for (let ch = 0; ch < o.length; ch++) {
      const x = i[ch] || i[0], y = o[ch]; let h = this.h[ch] || 0; c = this.c;
      for (let n = 0; n < y.length; n++) { if (c <= 0) { h = step * Math.round(x[n] / step); c += down; } c--; y[n] = h; }
      this.h[ch] = h;
    }
    this.c = c; return true;
  }
}
registerProcessor('crush', Crush);`;
function loadCrusher() {
  if (!actx.audioWorklet) return Promise.resolve(false);
  return actx.audioWorklet.addModule(URL.createObjectURL(new Blob([CRUSH_SRC], { type: 'application/javascript' })))
    .then(() => true).catch(() => false);
}

// Distortion chain for mode 4. Everything ends in `tap`, which feeds the speakers AND the jaw analyser,
// so the jaw follows the broken voice, not the clean one.
//   voice -> crush -> drive (dry/saturated) -> stutter (dry / frozen delay loop) -> radio (dry / band-pass) -> gate -> tap
const dist = {}; window.simAudio.dist = dist;
async function buildDist() {
  if (dist.in) return;
  const c = actx, g = (v) => { const n = c.createGain(); n.gain.value = v; return n; };
  dist.in = g(1);
  let head = dist.in;
  if (await crushReady) {
    dist.crush = new AudioWorkletNode(c, 'crush', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
    head.connect(dist.crush); head = dist.crush;
  }
  // saturation
  const sh = c.createWaveShaper(), curve = new Float32Array(2048);
  for (let i = 0; i < 2048; i++) { const x = i / 1023.5 - 1; curve[i] = Math.tanh(x * 3) / Math.tanh(3); }
  sh.curve = curve; sh.oversample = '4x';
  dist.pre = g(1); dist.driveDry = g(1); dist.driveWet = g(0); const dOut = g(1);
  head.connect(dist.driveDry).connect(dOut);
  head.connect(dist.pre).connect(sh).connect(dist.driveWet).connect(dOut);
  // stutter: a short delay line that can be frozen into a loop
  dist.sDry = g(1); dist.sFeed = g(1); dist.sDly = c.createDelay(1); dist.sDly.delayTime.value = 0.1;
  dist.sFb = g(0); dist.sWet = g(0); const sOut = g(1);
  dOut.connect(dist.sDry).connect(sOut);
  dOut.connect(dist.sFeed).connect(dist.sDly); dist.sDly.connect(dist.sFb).connect(dist.sDly); dist.sDly.connect(dist.sWet).connect(sOut);
  // radio: narrow band-pass with a bit of extra grit, at the far end of the range
  dist.rDry = g(1); dist.rWet = g(0); const rOut = g(1);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 2.2;
  const bp2 = c.createBiquadFilter(); bp2.type = 'highpass'; bp2.frequency.value = 600;
  sOut.connect(dist.rDry).connect(rOut);
  sOut.connect(bp).connect(bp2).connect(g(1.5)).connect(dist.rWet).connect(rOut);
  // gate: short drop-outs; level: keeps loudness roughly even as the drive goes up
  dist.gate = g(1); dist.level = g(1);
  const lim = c.createDynamicsCompressor();   // keeps the broken voice from clipping
  lim.threshold.value = -10; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.15;
  rOut.connect(dist.gate).connect(dist.level).connect(lim).connect(tap);
  // tape wobble LFOs (connected to each new voice source's playbackRate)
  dist.wob = c.createOscillator(); dist.wob.frequency.value = 0.6; dist.wobG = g(0); dist.wob.connect(dist.wobG); dist.wob.start();
  dist.flut = c.createOscillator(); dist.flut.frequency.value = 7; dist.flutG = g(0); dist.flut.connect(dist.flutG); dist.flut.start();
  dist.events = { stutterEnd: 0, jumpEnd: 0, gateEnd: 0 };
}

let voiceSrc = null, voiceMode = 0;
function stopVoice() {
  if (voiceSrc) { try { voiceSrc.stop(); voiceSrc.disconnect(); } catch {} voiceSrc = null; }
  if (dist.wobG) { dist.wobG.disconnect(); dist.flutG.disconnect(); }
  voiceMode = 0;
  if (dist.in) {   // reset the chain so the next start is clean
    const t = actx.currentTime;
    for (const [n, v] of [[dist.sDry, 1], [dist.sWet, 0], [dist.sFeed, 1], [dist.sFb, 0], [dist.gate, 1]]) { n.gain.cancelScheduledValues(t); n.gain.setValueAtTime(v, t); }
  }
}
async function playVoice(distorted) {
  if (!audioBuffer) { setStatus('Voice still loading…'); return; }
  stopAudio(); ctx().resume();
  if (songPeak) liveShaper = makeJawShaper(songPeak);
  const s = actx.createBufferSource(); s.buffer = audioBuffer; s.loop = true;   // the file is crossfaded to loop seamlessly
  if (distorted) { s.connect(mood.voxIn); s.connect(voiceEl.checked ? hp : analyser); }   // sound: mood vocal chain; jaw: analyser
  else s.connect(tap);   // tap -> speakers + jaw analyser, exactly like the old demo
  s.start(actx.currentTime + 0.03);
  voiceSrc = s; voiceMode = distorted ? 4 : 3;
}

// called every frame: drive the distortion from proximity (prox is smoothed in updateMood)
const rnd = (a, b) => a + Math.random() * (b - a);
function updateDist(now, dt) {
  const el = $('distBar');
  if (voiceMode !== 4 || !dist.in || !voiceSrc) { if (el) el.style.width = '0%'; return; }
  const a = clamp(prox * P.creep, 0, 1), t = actx.currentTime, set = (p, v, k = 0.08) => p.setTargetAtTime(v, t, k);
  if (el) el.style.width = Math.round(a * 100) + '%';
  // continuous parts
  if (dist.crush) {
    dist.crush.parameters.get('bits').setValueAtTime(16 - 11 * ss(0.3, 1, a), t);
    dist.crush.parameters.get('down').setValueAtTime(1 + Math.round(18 * ss(0.4, 1, a) ** 1.5), t);
  }
  set(dist.pre.gain, 1 + 14 * ss(0.05, 0.9, a));
  set(dist.driveWet.gain, ss(0.05, 0.55, a)); set(dist.driveDry.gain, 1 - ss(0.05, 0.55, a));
  set(dist.wobG.gain, 0.05 * ss(0.15, 1, a)); set(dist.flutG.gain, 0.012 * ss(0.3, 1, a));
  set(dist.rWet.gain, ss(0.72, 1, a)); set(dist.rDry.gain, 1 - 0.9 * ss(0.72, 1, a));
  set(dist.level.gain, 1 - 0.35 * ss(0.05, 0.9, a));
  const ev = dist.events, sec = now / 1000;
  // random speed jumps (pitch lurches down or up, then snaps back)
  if (sec > ev.jumpEnd && Math.random() < dt * 0.9 * ss(0.25, 1, a)) {
    const dur = rnd(0.15, 0.6), r = Math.random() < 0.7 ? rnd(0.55, 0.9) : rnd(1.1, 1.3);
    const pr = voiceSrc.playbackRate; pr.cancelScheduledValues(t);
    pr.setTargetAtTime(1 + (r - 1) * (0.4 + 0.6 * a), t, 0.03); pr.setTargetAtTime(1, t + dur, 0.05);
    ev.jumpEnd = sec + dur + rnd(0.3, 1.2);
  }
  // stutters: freeze the last 60-180 ms and repeat it a few times
  if (sec > ev.stutterEnd && Math.random() < dt * 1.3 * ss(0.35, 1, a)) {
    const d = rnd(0.06, 0.18), reps = Math.floor(rnd(2, 6)), end = t + d + d * reps, x = 0.006;
    dist.sDly.delayTime.setValueAtTime(d, t);
    dist.sFb.gain.setValueAtTime(0.97, t + d);
    dist.sFeed.gain.setValueAtTime(1, t + d); dist.sFeed.gain.linearRampToValueAtTime(0, t + d + x);
    dist.sDry.gain.setValueAtTime(1, t + d); dist.sDry.gain.linearRampToValueAtTime(0, t + d + x);
    dist.sWet.gain.setValueAtTime(0, t + d); dist.sWet.gain.linearRampToValueAtTime(1, t + d + x);
    dist.sDry.gain.setValueAtTime(0, end); dist.sDry.gain.linearRampToValueAtTime(1, end + x);
    dist.sWet.gain.setValueAtTime(1, end); dist.sWet.gain.linearRampToValueAtTime(0, end + x);
    dist.sFeed.gain.setValueAtTime(0, end); dist.sFeed.gain.linearRampToValueAtTime(1, end + x);
    dist.sFb.gain.setValueAtTime(0.97, end); dist.sFb.gain.linearRampToValueAtTime(0, end + x);
    ev.stutterEnd = (end - t) + sec + rnd(0.4, 1.5);
  }
  // skips: the signal drops out for a moment, like a damaged tape
  if (sec > ev.gateEnd && Math.random() < dt * 1.0 * ss(0.5, 1, a)) {
    const dur = rnd(0.05, 0.18);
    dist.gate.gain.setValueAtTime(1, t); dist.gate.gain.linearRampToValueAtTime(0, t + 0.005);
    dist.gate.gain.setValueAtTime(0, t + dur); dist.gate.gain.linearRampToValueAtTime(1, t + dur + 0.005);
    ev.gateEnd = sec + dur + rnd(0.3, 1.0);
  }
}

// ---------- modes ----------
const MODES = {
  1: { name: 'Head + mechanism', eye: 1, xray: false, hatch: false, voice: 0 },
  2: { name: 'Eye tracking', eye: 1.7, xray: false, hatch: false, voice: 0 },
  3: { name: 'Voice (clean)', eye: 1.7, xray: false, hatch: false, voice: 3 },
  4: { name: 'Voice (proximity)', eye: 1.7, xray: false, hatch: false, voice: 4 },
};
function setSlider(id, v) { const el = $(id); el.value = v; el.dispatchEvent(new Event('input')); }
function frameCamera() {
  const present = document.body.classList.contains('present');
  if (demoMode === 1) { camera.position.set(-0.36, 0.15, present ? 0.5 : 0.62); controls.target.set(0, 0.09, 0); }
  else if (present) { camera.position.set(0, 0.115, 0.56); controls.target.set(0, 0.095, 0); }
  else { camera.position.set(0, 0.11, 0.72); controls.target.set(0, 0.1, 0); }
}
function setMode(n) {
  const m = MODES[n]; if (!m) return;
  demoMode = n;
  setSlider('eyeSize', MOUSE_ONLY ? 1 : m.eye);
  setXray(m.xray); setHatch(m.hatch);
  frameCamera();
  if (!MOUSE_ONLY && gazeMode !== 'webcam' && n !== 1) startWebcam();
  if (m.voice) playVoice(m.voice === 4); else stopAudio();
  document.querySelectorAll('#demoPanel .mode').forEach((b) => b.classList.toggle('on', +b.dataset.mode === n));
  $('distRow').style.display = 'none';
  setStatus(m.name);
}
document.querySelectorAll('#demoPanel .mode').forEach((b) => { b.onclick = () => setMode(+b.dataset.mode); });
$('btnPresent2').onclick = () => setPresent(true);
// view toggles from the old panel: X-ray shell, back hatch off (half-open head), front / side / 3-4 views
$('vXray').onclick = () => setXray(!xray);
$('vHatch').onclick = () => setHatch(!hatchHidden);
const VIEWS = { front: [[0, 0.11, 0.72], [0, 0.1, 0]], side: [[-0.72, 0.13, 0.05], [0, 0.1, 0]], three: [[-0.36, 0.15, 0.62], [0, 0.09, 0]], back: [[0.3, 0.16, -0.62], [0, 0.09, 0]] };
function setView(v) { const [p, t] = VIEWS[v]; camera.position.set(...p); controls.target.set(...t); }
for (const v of Object.keys(VIEWS)) $('v_' + v).onclick = () => setView(v);
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
  if (/^[1-4]$/.test(e.key)) { e.preventDefault(); setMode(+e.key); }
  if (e.key === 'x' || e.key === 'X') setXray(!xray);
  if (e.key === 'b' || e.key === 'B') setHatch(!hatchHidden);
  if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('advanced');
  if (e.key === 's' || e.key === 'S') { stopAudio(); }
});
// frame the camera again when entering/leaving fullscreen so the head fills the screen in every mode
new MutationObserver(() => { if (demoMode) frameCamera(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
// start in mode 1 once the model is in (silent, so no autoplay problem); the camera starts on the first mode that needs it
addEventListener('model-ready', () => { if (qp.get('advanced') === '1') document.body.classList.add('advanced'); setMode(+(qp.get('mode') || (MOUSE_ONLY ? 2 : 1))); });
if (rig.shells.length) setMode(+(qp.get('mode') || (MOUSE_ONLY ? 2 : 1)));
