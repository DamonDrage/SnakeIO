// ============================================================================
//  NEON SNAKE .io — client (3D rendering, input, networking, UI)
//  Third-person chase camera, Three.js + bloom. Server sim is unchanged 2D —
//  the world plane maps to the 3D ground (game x,y -> three x,z).
// ============================================================================
'use strict';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const canvas = document.getElementById('game');
let W = window.innerWidth, H = window.innerHeight;

// ---------------------------------------------------------------------------
//  UI elements
// ---------------------------------------------------------------------------
const el = id => document.getElementById(id);
const menu = el('menu'), hud = el('hud'), deathScreen = el('death');
const nickIn = el('nick'), playBtn = el('play'), connStatus = el('conn-status');
const c1In = el('c1'), c2In = el('c2'), glowIn = el('glow'), c2wrap = el('c2wrap');

// ---------------------------------------------------------------------------
//  Skin state + customization UI
// ---------------------------------------------------------------------------
const skin = { type: 'gradient', c1: '#00e5ff', c2: '#7b2ff7', glow: true };
nickIn.value = localStorage.getItem('nsnake_name') || '';
(function restore() {
  try {
    const s = JSON.parse(localStorage.getItem('nsnake_skin') || 'null');
    if (s) { Object.assign(skin, s); c1In.value = s.c1; c2In.value = s.c2; glowIn.checked = s.glow;
      document.querySelectorAll('.skin-btn').forEach(b => b.classList.toggle('active', b.dataset.skin === s.type)); }
  } catch {}
  updateC2Visibility();
})();

document.querySelectorAll('.skin-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.skin-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    skin.type = btn.dataset.skin;
    updateC2Visibility();
  });
});
c1In.addEventListener('input', () => skin.c1 = c1In.value);
c2In.addEventListener('input', () => skin.c2 = c2In.value);
glowIn.addEventListener('change', () => skin.glow = glowIn.checked);
function updateC2Visibility() {
  const single = (skin.type === 'solid' || skin.type === 'neon' || skin.type === 'rainbow');
  c2wrap.style.opacity = single ? .3 : 1;
  c2wrap.style.pointerEvents = single ? 'none' : 'auto';
}

// preset swatches
const PRESETS = [
  ['#00e5ff', '#7b2ff7'], ['#ff2fb9', '#ffb300'], ['#00ff9d', '#00b3ff'],
  ['#ff5252', '#ff9800'], ['#a8ff00', '#00ffe0'], ['#ff00e5', '#5b00ff'],
  ['#ffffff', '#00e5ff'], ['#ffd000', '#ff2f2f'], ['#7CFC00', '#228B22'],
  ['#ff6ec7', '#845ec2'],
];
const swatchWrap = el('swatches');
PRESETS.forEach(([a, b]) => {
  const d = document.createElement('div');
  d.className = 'swatch';
  d.style.background = `linear-gradient(135deg,${a},${b})`;
  d.addEventListener('click', () => {
    skin.c1 = a; skin.c2 = b; c1In.value = a; c2In.value = b;
  });
  swatchWrap.appendChild(d);
});

// ---------------------------------------------------------------------------
//  Skin colour helpers
// ---------------------------------------------------------------------------
function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function lerpColorCss(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return `rgb(${A[0] + (B[0] - A[0]) * t | 0},${A[1] + (B[1] - A[1]) * t | 0},${A[2] + (B[2] - A[2]) * t | 0})`;
}
// CSS-string colour for the 2D menu preview
function nodeColor(sk, i, n, phase = 0) {
  switch (sk.type) {
    case 'solid': return sk.c1;
    case 'neon': return sk.c1;
    case 'gradient': return lerpColorCss(sk.c1, sk.c2, n <= 1 ? 0 : i / (n - 1));
    case 'stripes': return (Math.floor(i / 2) % 2 === 0) ? sk.c1 : sk.c2;
    case 'rainbow': return `hsl(${(i * 12 + phase) % 360},90%,60%)`;
    default: return sk.c1;
  }
}
function skinGlow(sk) { return sk.type === 'neon' || sk.glow; }

// THREE.Color version — writes into `out`, no string parsing in the hot path
const hexCache = new Map();
function cachedHex(h) {
  let c = hexCache.get(h);
  if (!c) { c = new THREE.Color(h); hexCache.set(h, c); }
  return c;
}
function nodeColor3(sk, i, n, phase, out) {
  switch (sk.type) {
    case 'solid':
    case 'neon': out.copy(cachedHex(sk.c1)); break;
    case 'gradient': out.copy(cachedHex(sk.c1)).lerp(cachedHex(sk.c2), n <= 1 ? 0 : i / (n - 1)); break;
    case 'stripes': out.copy(cachedHex((Math.floor(i / 2) % 2 === 0) ? sk.c1 : sk.c2)); break;
    case 'rainbow': out.setHSL((((i * 12 + phase) % 360) + 360) % 360 / 360, 0.9, 0.6); break;
    default: out.copy(cachedHex(sk.c1));
  }
  return out;
}

// ---------------------------------------------------------------------------
//  Menu preview — a little wiggling 2D snake (unchanged from the 2D version)
// ---------------------------------------------------------------------------
const pv = el('preview'), pctx = pv.getContext('2d');
function drawPreview(ts) {
  const w = pv.width, h = pv.height;
  pctx.clearRect(0, 0, w, h);
  const n = 26, r = 15, t = ts * 0.004;
  pctx.lineCap = 'round';
  for (let i = n - 1; i >= 0; i--) {
    const x = 40 + (i / (n - 1)) * (w - 80);
    const y = h / 2 + Math.sin(t - i * 0.4) * 16;
    const col = nodeColor(skin, i, n, ts * 0.05);
    pctx.beginPath();
    pctx.arc(x, y, r, 0, 7);
    pctx.fillStyle = col;
    if (skinGlow(skin)) { pctx.shadowBlur = 18; pctx.shadowColor = col; } else pctx.shadowBlur = 0;
    pctx.fill();
  }
  pctx.shadowBlur = 0;
  const hx = 40 + (w - 80), hy = h / 2 + Math.sin(t) * 16;
  eye2d(pctx, hx, hy, r, 0);
  requestAnimationFrame(drawPreview);
}
function eye2d(c, hx, hy, r, ang) {
  for (const s of [-1, 1]) {
    const ex = hx + Math.cos(ang + s * 0.5) * r * 0.5;
    const ey = hy + Math.sin(ang + s * 0.5) * r * 0.5;
    c.beginPath(); c.arc(ex, ey, r * 0.38, 0, 7); c.fillStyle = '#fff'; c.shadowBlur = 0; c.fill();
    c.beginPath(); c.arc(ex + Math.cos(ang) * r * 0.15, ey + Math.sin(ang) * r * 0.15, r * 0.19, 0, 7); c.fillStyle = '#06101f'; c.fill();
  }
}
requestAnimationFrame(drawPreview);

// ---------------------------------------------------------------------------
//  Networking
// ---------------------------------------------------------------------------
let ws = null, myId = null, worldSize = 6400;
let connected = false;

function connect(onOpen) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);
  ws.onopen = () => { connected = true; connStatus.textContent = ''; onOpen && onOpen(); };
  ws.onclose = () => { connected = false; connStatus.textContent = 'Disconnected — retrying…'; connStatus.classList.add('err'); };
  ws.onerror = () => { connStatus.textContent = 'Connection error'; connStatus.classList.add('err'); };
  ws.onmessage = (e) => onMessage(JSON.parse(e.data));
}

let state = { snakes: [], food: [], lead: [], me: null, players: 0, blips: [] };
const renderSnakes = new Map(); // id -> {nodes:[{x,y}], target, r, skin, name, boost, angle}

// Re-space the received path at even intervals measured from the true head.
// Spine nodes are laid every ~18px server-side, so raw nodes advance in pops;
// arc-length resampling makes every rendered sphere glide with the head.
const RESAMPLE_SPACING = 18;
function resamplePath(pts, spacing) {
  if (pts.length < 2) return pts;
  const out = [{ x: pts[0].x, y: pts[0].y }];
  let need = spacing;
  let px = pts[0].x, py = pts[0].y;
  for (let i = 1; i < pts.length; i++) {
    const qx = pts[i].x, qy = pts[i].y;
    let dx = qx - px, dy = qy - py;
    let d = Math.hypot(dx, dy);
    while (d >= need && d > 0) {
      const t = need / d;
      px += dx * t; py += dy * t;
      out.push({ x: px, y: py });
      dx = qx - px; dy = qy - py;
      d = Math.hypot(dx, dy);
      need = spacing;
    }
    need -= d;
    px = qx; py = qy;
  }
  return out;
}

function onMessage(m) {
  if (m.t === 'init') { myId = m.id; if (m.world !== worldSize) { worldSize = m.world; buildArena(); } return; }
  if (m.t === 'dead') { showDeath(m); return; }
  if (m.t === 'state') {
    state = m;
    const seen = new Set();
    for (const s of m.snakes) {
      seen.add(s.id);
      let rs = renderSnakes.get(s.id);
      const raw = [];
      for (let i = 0; i < s.n.length; i += 2) raw.push({ x: s.n[i], y: s.n[i + 1] });
      const nodes = resamplePath(raw, RESAMPLE_SPACING);
      if (!rs) {
        rs = { nodes: nodes.map(p => ({ x: p.x, y: p.y })), target: nodes, r: s.r, skin: s.skin, name: s.name, boost: s.b, angle: s.a };
        renderSnakes.set(s.id, rs);
      } else {
        rs.target = nodes; rs.r = s.r; rs.skin = s.skin; rs.name = s.name; rs.boost = s.b; rs.angle = s.a;
      }
    }
    for (const id of [...renderSnakes.keys()]) if (!seen.has(id)) renderSnakes.delete(id);
  }
}

// ---------------------------------------------------------------------------
//  Three.js scene
// ---------------------------------------------------------------------------
const BG = 0x05060f;
let renderer, composer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  connStatus.textContent = 'WebGL not available in this browser';
  connStatus.classList.add('err');
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(W, H);

const scene = new THREE.Scene();
scene.background = new THREE.Color(BG);
scene.fog = new THREE.Fog(BG, 500, 2100);

const camera = new THREE.PerspectiveCamera(60, W / H, 1, 6000);
camera.position.set(0, 500, 700);
camera.lookAt(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xcdd6ff, 0x2a3050, 2.1));
const dir = new THREE.DirectionalLight(0xaebcff, 1.1);
dir.position.set(0.4, 1, 0.3);
scene.add(dir);

// bloom for the neon look
composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.55, 0.5, 0.32);
composer.addPass(bloom);
composer.addPass(new OutputPass());

window.addEventListener('resize', () => {
  W = window.innerWidth; H = window.innerHeight;
  camera.aspect = W / H; camera.updateProjectionMatrix();
  renderer.setSize(W, H);
  composer.setSize(W, H);
});

// -- arena: ground plane, neon grid, glowing pink walls -----------------------
let arenaGroup = null;
function buildArena() {
  if (arenaGroup) { scene.remove(arenaGroup); arenaGroup.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); }
  arenaGroup = new THREE.Group();
  const half = worldSize / 2, WALL_H = 140;

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(worldSize + 3000, worldSize + 3000),
    new THREE.MeshBasicMaterial({ color: 0x070a18 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.6;
  arenaGroup.add(ground);

  const grid = new THREE.GridHelper(worldSize, worldSize / 80, 0x2a4a7a, 0x18294a);
  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  arenaGroup.add(grid);

  // translucent glowing walls
  const wallMat = new THREE.MeshBasicMaterial({
    color: 0xff2fb9, transparent: true, opacity: 0.10,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const wallGeo = new THREE.PlaneGeometry(worldSize, WALL_H);
  const walls = [
    [0, -half, 0], [0, half, Math.PI],
    [-half, 0, Math.PI / 2], [half, 0, -Math.PI / 2],
  ];
  for (const [x, z, ry] of walls) {
    const w = new THREE.Mesh(wallGeo, wallMat);
    w.position.set(x, WALL_H / 2, z);
    w.rotation.y = ry;
    arenaGroup.add(w);
  }
  // bright edge lines at floor + top of the walls (these bloom hard)
  const edgeMat = new THREE.LineBasicMaterial({ color: 0xff2fb9 });
  for (const y of [1, WALL_H]) {
    const pts = [
      new THREE.Vector3(-half, y, -half), new THREE.Vector3(half, y, -half),
      new THREE.Vector3(half, y, half), new THREE.Vector3(-half, y, half),
    ];
    arenaGroup.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), edgeMat));
  }
  scene.add(arenaGroup);
}
buildArena();

// -- instanced meshes ---------------------------------------------------------
const BODY_CAP = 14000, FOOD_CAP = 1400, EYE_CAP = 128, PART_CAP = 300;
const tmpObj = new THREE.Object3D();
const tmpColor = new THREE.Color();
const white = new THREE.Color(0xffffff);

function makeInstanced(geo, mat, cap, withColor) {
  const m = new THREE.InstancedMesh(geo, mat, cap);
  if (withColor) { for (let i = 0; i < cap; i++) m.setColorAt(i, white); m.instanceColor.setUsage(THREE.DynamicDrawUsage); }
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  m.count = 0;
  scene.add(m);
  return m;
}
const bodyMesh = makeInstanced(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshLambertMaterial(), BODY_CAP, true);
const foodMesh = makeInstanced(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial(), FOOD_CAP, true);
const eyeMesh = makeInstanced(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), EYE_CAP, false);
const pupilMesh = makeInstanced(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0x06101f }), EYE_CAP, false);
const partMesh = makeInstanced(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshBasicMaterial(), PART_CAP, true);

function setInstance(mesh, idx, x, y, z, s) {
  tmpObj.position.set(x, y, z);
  tmpObj.scale.setScalar(s);
  tmpObj.updateMatrix();
  mesh.setMatrixAt(idx, tmpObj.matrix);
}

// -- name labels: one sprite per snake ---------------------------------------
const nameSprites = new Map(); // id -> {sprite, name}
function makeNameSprite(name) {
  const cnv = document.createElement('canvas');
  cnv.width = 512; cnv.height = 128;
  const c = cnv.getContext('2d');
  c.font = '600 56px Rajdhani, sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = 12;
  c.fillStyle = 'rgba(230,240,255,0.92)';
  c.fillText(name, 256, 64);
  const tex = new THREE.CanvasTexture(cnv);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  return sprite;
}
function syncNameSprites() {
  for (const [id, rs] of renderSnakes) {
    let ns = nameSprites.get(id);
    if (!ns || ns.name !== rs.name) {
      if (ns) { scene.remove(ns.sprite); ns.sprite.material.map.dispose(); ns.sprite.material.dispose(); }
      ns = { sprite: makeNameSprite(rs.name || ''), name: rs.name };
      scene.add(ns.sprite);
      nameSprites.set(id, ns);
    }
    const head = rs.nodes[0];
    if (head) {
      ns.sprite.position.set(head.x, rs.r * 2.4 + 16, head.y);
      const sc = Math.max(44, rs.r * 4.5);
      ns.sprite.scale.set(sc, sc * 0.25, 1);
    }
  }
  for (const [id, ns] of nameSprites) {
    if (!renderSnakes.has(id)) {
      scene.remove(ns.sprite); ns.sprite.material.map.dispose(); ns.sprite.material.dispose();
      nameSprites.delete(id);
    }
  }
}

// ---------------------------------------------------------------------------
//  Input — raycast the cursor onto the ground: your snake steers toward that
//  point. Boost with space / mouse / touch, exactly like before.
// ---------------------------------------------------------------------------
let mouseX = W / 2, mouseY = H / 2, boosting = false;
let aimAngle = 0;
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const ndc = new THREE.Vector2();
const hitPoint = new THREE.Vector3();

window.addEventListener('mousemove', e => { mouseX = e.clientX; mouseY = e.clientY; });
window.addEventListener('mousedown', e => { if (e.button === 0) boosting = true; });
window.addEventListener('mouseup', e => { if (e.button === 0) boosting = false; });
window.addEventListener('keydown', e => { if (e.code === 'Space') boosting = true; });
window.addEventListener('keyup', e => { if (e.code === 'Space') boosting = false; });
window.addEventListener('touchstart', e => { const t = e.touches[0]; mouseX = t.clientX; mouseY = t.clientY; boosting = true; }, { passive: true });
window.addEventListener('touchmove', e => { const t = e.touches[0]; mouseX = t.clientX; mouseY = t.clientY; }, { passive: true });
window.addEventListener('touchend', () => { boosting = false; });

let inputTimer = 0;
function sendInput() {
  if (!connected || !state.me) return;
  ndc.set((mouseX / W) * 2 - 1, -((mouseY / H) * 2 - 1));
  raycaster.setFromCamera(ndc, camera);
  if (raycaster.ray.intersectPlane(groundPlane, hitPoint)) {
    aimAngle = Math.atan2(hitPoint.z - state.me.y, hitPoint.x - state.me.x);
  }
  ws.send(JSON.stringify({ t: 'input', a: aimAngle, b: boosting }));
}

// ---------------------------------------------------------------------------
//  Third-person chase camera — sits behind and above your head, looks ahead,
//  pulls back as you grow.
// ---------------------------------------------------------------------------
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function angLerp(a, target, max) {
  let d = target - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  d = clamp(d, -max, max);
  return a + d;
}
let camYaw = 0;
const camPos = new THREE.Vector3(0, 500, 700);
const camLook = new THREE.Vector3(0, 0, 0);
let camSnap = true;

function updateCamera() {
  const mine = renderSnakes.get(myId);
  if (!mine || !state.me) return;
  const head = mine.nodes[0];
  if (!head) return;
  const r = state.me.r;
  camYaw = angLerp(camYaw, mine.angle ?? camYaw, 0.09);
  const dx = Math.cos(camYaw), dz = Math.sin(camYaw);
  const dist = 90 + r * 7;
  const height = 55 + r * 4.5;
  const tx = head.x - dx * dist, ty = height, tz = head.y - dz * dist;
  const lx = head.x + dx * 60, lz = head.y + dz * 60;
  if (camSnap) {
    camPos.set(tx, ty, tz); camLook.set(lx, r, lz); camYaw = mine.angle ?? 0; camSnap = false;
  } else {
    camPos.x += (tx - camPos.x) * 0.12; camPos.y += (ty - camPos.y) * 0.12; camPos.z += (tz - camPos.z) * 0.12;
    camLook.x += (lx - camLook.x) * 0.2; camLook.y += (r - camLook.y) * 0.2; camLook.z += (lz - camLook.z) * 0.2;
  }
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

// ---------------------------------------------------------------------------
//  Render loop
// ---------------------------------------------------------------------------
let phase = 0;
const particles = [];

function frame(ts) {
  phase = ts * 0.06;

  // smooth render snakes toward server targets
  for (const rs of renderSnakes.values()) {
    const tgt = rs.target, cur = rs.nodes;
    const n = tgt.length;
    while (cur.length < n) { const s = tgt[cur.length]; cur.push({ x: s.x, y: s.y }); }
    while (cur.length > n) cur.pop();
    for (let i = 0; i < n; i++) {
      cur[i].x += (tgt[i].x - cur[i].x) * 0.35;
      cur[i].y += (tgt[i].y - cur[i].y) * 0.35;
    }
  }
  updateCamera();
  drawSnakes();
  drawFood();
  drawParticles();
  syncNameSprites();

  if (state.me) updateHUD();

  composer.render();
  inputTimer++; if (inputTimer >= 2) { inputTimer = 0; sendInput(); }
  requestAnimationFrame(frame);
}

function drawSnakes() {
  let bi = 0, ei = 0, pi = 0;
  for (const [id, rs] of renderSnakes) {
    const nodes = rs.nodes;
    if (nodes.length < 2) continue;
    const r = rs.r;
    const sk = rs.skin || skin;
    const n = nodes.length;
    const boostGain = rs.boost ? 1.7 : 1;

    // body spheres, tail -> head so the head overlaps on top; a midpoint
    // sphere per segment keeps the body looking like a continuous tube
    for (let i = n - 1; i >= 0 && bi < BODY_CAP - 1; i--) {
      const node = nodes[i];
      nodeColor3(sk, i, n, phase, tmpColor);
      if (boostGain > 1) tmpColor.multiplyScalar(boostGain); // HDR push -> extra bloom while boosting
      if (i < n - 1) {
        const prev = nodes[i + 1];
        setInstance(bodyMesh, bi, (node.x + prev.x) / 2, r, (node.y + prev.y) / 2, r);
        bodyMesh.setColorAt(bi, tmpColor);
        bi++;
      }
      const s = r * (i === 0 ? 1.15 : 1);
      setInstance(bodyMesh, bi, node.x, s, node.y, s);
      bodyMesh.setColorAt(bi, tmpColor);
      bi++;
    }

    // eyes on the head
    const head = nodes[0];
    const ang = rs.angle ?? Math.atan2(nodes[0].y - nodes[1].y, nodes[0].x - nodes[1].x);
    const hr = r * 1.15, hy = hr;
    for (const side of [-1, 1]) {
      if (ei >= EYE_CAP) break;
      const ex = head.x + Math.cos(ang + side * 0.5) * hr * 0.72;
      const ez = head.y + Math.sin(ang + side * 0.5) * hr * 0.72;
      const ey = hy + hr * 0.42;
      setInstance(eyeMesh, ei, ex, ey, ez, r * 0.38);
      setInstance(pupilMesh, ei, ex + Math.cos(ang) * r * 0.22, ey + hr * 0.06, ez + Math.sin(ang) * r * 0.22, r * 0.2);
      ei++;
    }

    // boost trail particles from my own tail
    if (id === myId && rs.boost && nodes.length > 3 && particles.length < PART_CAP - 2) {
      const t = nodes[nodes.length - 1];
      nodeColor3(sk, n - 1, n, phase, tmpColor);
      particles.push({
        x: t.x + (Math.random() - 0.5) * 8, z: t.y + (Math.random() - 0.5) * 8, y: r,
        vx: (Math.random() - 0.5) * 1.5, vz: (Math.random() - 0.5) * 1.5, vy: 0.8 + Math.random(),
        life: 1, color: tmpColor.clone(),
      });
    }
  }
  bodyMesh.count = bi;
  bodyMesh.instanceMatrix.needsUpdate = true;
  bodyMesh.instanceColor.needsUpdate = true;
  eyeMesh.count = ei; eyeMesh.instanceMatrix.needsUpdate = true;
  pupilMesh.count = ei; pupilMesh.instanceMatrix.needsUpdate = true;
}

function drawFood() {
  let fi = 0;
  for (const f of state.food) {
    if (fi >= FOOD_CAP) break;
    const pulse = 0.8 + Math.sin(phase * 0.6 + f[0] * 0.05) * 0.25;
    const bob = Math.sin(phase * 0.3 + f[1] * 0.03) * 2;
    const r = f[3] * pulse;
    setInstance(foodMesh, fi, f[0], 5 + r + bob, f[1], r);
    tmpColor.setHSL(f[2] / 360, 0.9, 0.6);
    foodMesh.setColorAt(fi, tmpColor);
    fi++;
  }
  foodMesh.count = fi;
  foodMesh.instanceMatrix.needsUpdate = true;
  foodMesh.instanceColor.needsUpdate = true;
}

function drawParticles() {
  let pi = 0;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx; p.z += p.vz; p.y += p.vy; p.life -= 0.04;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    if (pi >= PART_CAP) continue;
    setInstance(partMesh, pi, p.x, p.y, p.z, 3.2 * p.life);
    partMesh.setColorAt(pi, p.color);
    pi++;
  }
  partMesh.count = pi;
  partMesh.instanceMatrix.needsUpdate = true;
  if (partMesh.instanceColor) partMesh.instanceColor.needsUpdate = true;
}

// ---------------------------------------------------------------------------
//  HUD, leaderboard, minimap
// ---------------------------------------------------------------------------
function updateHUD() {
  el('score').textContent = state.me.score;
  el('length').textContent = state.me.mass;
  el('kills').textContent = state.me.kills;
  const list = el('lb-list');
  list.innerHTML = '';
  for (const p of state.lead) {
    const li = document.createElement('li');
    if (!p.bot && state.me && p.name === (nickIn.value || 'Anon') && p.score === state.me.score) li.classList.add('me');
    if (p.bot) li.classList.add('bot');
    li.innerHTML = `<span class="nm">${escapeHtml(p.name)}</span><span class="sc">${p.score}</span>`;
    list.appendChild(li);
  }
  el('playercount').textContent = `${state.players} snakes in arena`;
  drawMinimap();
}
function escapeHtml(s) { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

const mm = el('minimap'), mmctx = mm.getContext('2d');
function drawMinimap() {
  const w = mm.width, h = mm.height;
  mmctx.clearRect(0, 0, w, h);
  const scale = w / worldSize;
  const off = worldSize / 2;
  for (const b of (state.blips || [])) {
    const x = (b[0] + off) * scale, y = (b[1] + off) * scale;
    mmctx.beginPath();
    if (b[2]) { mmctx.arc(x, y, 4, 0, 7); mmctx.fillStyle = '#ff2fb9'; mmctx.shadowBlur = 8; mmctx.shadowColor = '#ff2fb9'; }
    else { mmctx.arc(x, y, 2, 0, 7); mmctx.fillStyle = '#00e5ff'; mmctx.shadowBlur = 0; }
    mmctx.fill();
  }
  mmctx.shadowBlur = 0;
}

// ---------------------------------------------------------------------------
//  Screen flow: menu -> play -> death -> respawn
// ---------------------------------------------------------------------------
function startGame() {
  const name = (nickIn.value || '').trim() || 'Anon';
  localStorage.setItem('nsnake_name', name);
  localStorage.setItem('nsnake_skin', JSON.stringify(skin));
  camSnap = true;
  const join = () => ws.send(JSON.stringify({ t: 'join', name, skin }));
  menu.classList.add('hidden'); deathScreen.classList.add('hidden'); hud.classList.remove('hidden');
  if (connected) join(); else connect(join);
}
playBtn.addEventListener('click', startGame);
nickIn.addEventListener('keydown', e => { if (e.key === 'Enter') startGame(); });

function showDeath(m) {
  el('d-score').textContent = m.score;
  el('d-mass').textContent = m.mass;
  el('d-kills').textContent = m.kills;
  hud.classList.add('hidden');
  deathScreen.classList.remove('hidden');
  renderSnakes.clear();
}
el('respawn').addEventListener('click', () => {
  const name = (nickIn.value || '').trim() || 'Anon';
  deathScreen.classList.add('hidden'); hud.classList.remove('hidden');
  camSnap = true;
  ws.send(JSON.stringify({ t: 'respawn', name, skin }));
});
el('tomenu').addEventListener('click', () => {
  deathScreen.classList.add('hidden'); menu.classList.remove('hidden');
});

// debug handle (harmless in production)
window.__ns = { renderSnakes, get state() { return state; }, get myId() { return myId; },
  get dbg() { return { aimAngle, camYaw, mouseX, mouseY, hit: { x: hitPoint.x, z: hitPoint.z }, cam: camera.position.toArray(), boosting }; } };

// prime a connection early so PLAY is instant
connect();
requestAnimationFrame(frame);
