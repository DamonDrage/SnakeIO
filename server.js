// ============================================================================
//  NEON SNAKE .IO  —  authoritative multiplayer game server
//  Node.js + Express (static) + ws (WebSocket). Server-authoritative sim.
// ============================================================================
import express from 'express';
import { WebSocketServer } from 'ws';
import http from 'http';
import os from 'os';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

// ----------------------------------------------------------------------------
//  World / tuning constants
// ----------------------------------------------------------------------------
const WORLD = 6400;                 // world is WORLD x WORLD, centered on 0,0
const HALF = WORLD / 2;
const TICK = 1000 / 30;             // 30 simulation ticks / second
const FOOD_TARGET = 900;            // food orbs kept alive in the world
const BOT_TARGET = 14;              // keep at least this many snakes alive (bots fill)
const NODE_SPACING = 18;            // distance between spine nodes
const BASE_SPEED = 3.4;             // px / tick
const BOOST_SPEED = 6.6;
const MIN_BOOST_MASS = 32;          // can't boost below this
const START_MASS = 24;
const MAX_NODES = 520;
const VIEW_RADIUS = 2050;           // server only sends entities within this of a player head

let nextId = 1;
const snakes = new Map();           // id -> snake
const food = new Map();             // id -> {id,x,y,hue,v,r}
let nextFoodId = 1;

// ----------------------------------------------------------------------------
//  Helpers
// ----------------------------------------------------------------------------
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
const angLerp = (a, target, max) => {
  let d = target - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  d = clamp(d, -max, max);
  return a + d;
};
const radiusForMass = (m) => 7 + Math.sqrt(m) * 0.62;
const targetNodesForMass = (m) => Math.min(MAX_NODES, Math.floor(18 + m * 0.22));

const BOT_NAMES = ['Slinky', 'Viper', 'Noodle', 'Zappy', 'Coil', 'Fang', 'Hiss', 'Turbo',
  'Neon', 'Blitz', 'Rex', 'Ghost', 'Pixel', 'Comet', 'Wriggle', 'Dash', 'Zephyr', 'Bolt',
  'Slither', 'Cobra', 'Mamba', 'Racer', 'Sizzle', 'Glow'];
const SKINS = ['solid', 'gradient', 'rainbow', 'stripes', 'neon'];

function spawnFood(x, y, hue, v) {
  const id = nextFoodId++;
  const f = {
    id,
    x: x ?? rand(-HALF + 40, HALF - 40),
    y: y ?? rand(-HALF + 40, HALF - 40),
    hue: hue ?? Math.floor(rand(0, 360)),
    v: v ?? rand(1, 3),
  };
  f.r = 4 + f.v * 1.6;
  food.set(id, f);
  return f;
}

function makeSnake({ name, skin, isBot, ws }) {
  const id = nextId++;
  const ang = rand(-Math.PI, Math.PI);
  // spawn away from the very edge
  const x = rand(-HALF * 0.7, HALF * 0.7);
  const y = rand(-HALF * 0.7, HALF * 0.7);
  const spine = [];
  for (let i = 0; i < 20; i++) spine.push({ x: x - Math.cos(ang) * i * NODE_SPACING, y: y - Math.sin(ang) * i * NODE_SPACING });
  const s = {
    id,
    name: (name || (isBot ? BOT_NAMES[Math.floor(rand(0, BOT_NAMES.length))] : 'Anon')).slice(0, 16),
    skin: skin && skin.type && SKINS.includes(skin.type) ? skin : { type: 'gradient', c1: '#00e5ff', c2: '#7b2ff7', glow: true },
    isBot,
    ws: ws || null,
    x, y,
    angle: ang,
    targetAngle: ang,
    speed: BASE_SPEED,
    boosting: false,
    mass: START_MASS,
    r: radiusForMass(START_MASS),
    spine,
    distAccum: 0,
    alive: true,
    score: 0,
    kills: 0,
    // bot brain
    brainTimer: 0,
    wander: ang,
  };
  snakes.set(id, s);
  return s;
}

// ----------------------------------------------------------------------------
//  Bot AI — steer toward food, flee bigger heads, avoid the wall.
// ----------------------------------------------------------------------------
function botThink(s) {
  s.brainTimer--;
  const hx = s.x, hy = s.y;

  // Wall avoidance: if near the border, steer toward the center hard.
  const edge = HALF - 260;
  if (Math.abs(hx) > edge || Math.abs(hy) > edge) {
    s.targetAngle = Math.atan2(-hy, -hx) + rand(-0.3, 0.3);
    s.boosting = false;
    return;
  }

  // Danger: another snake's head coming close and it's bigger-or-equal → flee its body direction.
  let flee = null, fleeD = 320 * 320;
  for (const o of snakes.values()) {
    if (o === s || !o.alive) continue;
    const d = dist2(hx, hy, o.x, o.y);
    if (d < fleeD && o.r >= s.r * 0.9) { fleeD = d; flee = o; }
  }
  if (flee) {
    s.targetAngle = Math.atan2(hy - flee.y, hx - flee.x) + rand(-0.4, 0.4);
    s.boosting = s.mass > MIN_BOOST_MASS + 20;
    return;
  }

  if (s.brainTimer <= 0) {
    s.brainTimer = Math.floor(rand(8, 22));
    // Seek nearest decent food.
    let best = null, bestD = 900 * 900;
    for (const f of food.values()) {
      const d = dist2(hx, hy, f.x, f.y);
      if (d < bestD) { bestD = d; best = f; }
    }
    if (best) {
      s.wander = Math.atan2(best.y - hy, best.x - hx);
    } else {
      s.wander += rand(-0.6, 0.6);
    }
    s.boosting = Math.random() < 0.05 && s.mass > MIN_BOOST_MASS + 40;
  }
  s.targetAngle = s.wander;
}

// ----------------------------------------------------------------------------
//  Death — scatter the snake's mass as food, then remove it.
// ----------------------------------------------------------------------------
function killSnake(s, killer) {
  if (!s.alive) return;
  s.alive = false;
  if (killer && killer !== s) { killer.kills++; }
  // scatter food along the spine
  const drops = clamp(Math.floor(s.mass / 6), 6, 140);
  for (let i = 0; i < drops; i++) {
    const n = s.spine[Math.floor(rand(0, s.spine.length))];
    if (!n) continue;
    spawnFood(n.x + rand(-14, 14), n.y + rand(-14, 14), (Math.floor(rand(0, 360))), rand(2, 5));
  }
  if (s.ws) {
    try { s.ws.send(JSON.stringify({ t: 'dead', score: Math.floor(s.score), mass: Math.floor(s.mass), kills: s.kills })); } catch {}
  }
  snakes.delete(s.id);
}

// ----------------------------------------------------------------------------
//  Simulation step
// ----------------------------------------------------------------------------
function step() {
  // --- move + grow each snake ---
  for (const s of snakes.values()) {
    if (!s.alive) continue;
    if (s.isBot) botThink(s);

    // boosting drains mass and drops a little food behind you
    let boosting = s.boosting && s.mass > MIN_BOOST_MASS;
    s.speed = boosting ? BOOST_SPEED : BASE_SPEED;
    if (boosting) {
      s.mass -= 0.28;
      if ((nextFoodId & 3) === 0) {
        const tail = s.spine[s.spine.length - 1];
        if (tail) spawnFood(tail.x + rand(-6, 6), tail.y + rand(-6, 6), s.skin.type === 'rainbow' ? Math.floor(rand(0, 360)) : 45, 1.5);
      }
    }

    // steering — bigger snakes turn a touch slower
    const turn = 0.16 * (28 / (28 + s.r));
    s.angle = angLerp(s.angle, s.targetAngle, turn * 1.6);

    // move head
    s.x += Math.cos(s.angle) * s.speed;
    s.y += Math.sin(s.angle) * s.speed;

    // wall = death
    if (s.x < -HALF || s.x > HALF || s.y < -HALF || s.y > HALF) {
      s.x = clamp(s.x, -HALF, HALF); s.y = clamp(s.y, -HALF, HALF);
      killSnake(s, null);
      continue;
    }

    // lay down spine nodes at fixed spacing
    s.distAccum += s.speed;
    while (s.distAccum >= NODE_SPACING) {
      s.distAccum -= NODE_SPACING;
      s.spine.unshift({ x: s.x, y: s.y });
    }
    const want = targetNodesForMass(s.mass);
    while (s.spine.length > want) s.spine.pop();
    if (s.spine.length < 6) { // shouldn't happen, safety
      s.spine.push({ x: s.x, y: s.y });
    }

    s.r = radiusForMass(s.mass);
    // score IS your size — grows as you eat, shrinks as you burn mass boosting
    s.score = Math.max(0, s.mass - START_MASS);
  }

  // --- eating food ---
  for (const s of snakes.values()) {
    if (!s.alive) continue;
    const eatR = s.r + 22;
    const eatR2 = eatR * eatR;
    for (const f of food.values()) {
      if (dist2(s.x, s.y, f.x, f.y) < eatR2) {
        s.mass += f.v;
        food.delete(f.id);
      }
    }
  }

  // --- collisions: head vs other snakes' bodies ---
  const list = [...snakes.values()].filter(s => s.alive);
  for (const s of list) {
    if (!s.alive) continue;
    for (const o of list) {
      if (o === s || !o.alive) continue;
      const hitR = s.r + o.r;
      const hitR2 = hitR * hitR;
      // skip o's first couple of nodes near the head to avoid mutual head jitter kills
      const spine = o.spine;
      for (let i = 2; i < spine.length; i += 1) {
        const n = spine[i];
        if (dist2(s.x, s.y, n.x, n.y) < hitR2) {
          killSnake(s, o);
          break;
        }
      }
      if (!s.alive) break;
    }
  }

  // --- top up food & bots ---
  while (food.size < FOOD_TARGET) spawnFood();
  let alive = 0; for (const s of snakes.values()) if (s.alive) alive++;
  while (alive < BOT_TARGET) { makeSnake({ isBot: true }); alive++; }

  broadcast();
}

// ----------------------------------------------------------------------------
//  Networking — send each human a culled view around their head.
// ----------------------------------------------------------------------------
function leaderboard() {
  return [...snakes.values()]
    .filter(s => s.alive)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map(s => ({ name: s.name, score: Math.floor(s.score), bot: s.isBot }));
}

function serializeSnake(s) {
  // pack spine as flat rounded int array to keep payloads small.
  // The true head position leads the array — spine nodes are only laid every
  // NODE_SPACING px, so without it the client would see stepped movement.
  const nodes = new Array((s.spine.length + 1) * 2);
  nodes[0] = Math.round(s.x); nodes[1] = Math.round(s.y);
  for (let i = 0; i < s.spine.length; i++) { nodes[(i + 1) * 2] = Math.round(s.spine[i].x); nodes[(i + 1) * 2 + 1] = Math.round(s.spine[i].y); }
  return { id: s.id, name: s.name, skin: s.skin, r: Math.round(s.r * 10) / 10, b: s.boosting ? 1 : 0, a: Math.round(s.angle * 100) / 100, n: nodes };
}

function broadcast() {
  const lead = leaderboard();
  const totalPlayers = [...snakes.values()].filter(s => s.alive).length;
  for (const me of snakes.values()) {
    if (me.isBot || !me.ws || me.ws.readyState !== 1) continue;
    const vr = VIEW_RADIUS, vr2 = vr * vr;
    const outSnakes = [];
    for (const s of snakes.values()) {
      if (!s.alive) continue;
      if (s === me) { outSnakes.push(serializeSnake(s)); continue; }
      // include if any spine node within view (cheap: test head + tail + midpoint)
      const sp = s.spine;
      const mid = sp[Math.floor(sp.length / 2)] || sp[0];
      const tail = sp[sp.length - 1] || sp[0];
      if (dist2(me.x, me.y, s.x, s.y) < vr2 ||
          dist2(me.x, me.y, mid.x, mid.y) < vr2 ||
          dist2(me.x, me.y, tail.x, tail.y) < vr2) {
        outSnakes.push(serializeSnake(s));
      }
    }
    const outFood = [];
    for (const f of food.values()) {
      if (dist2(me.x, me.y, f.x, f.y) < vr2) outFood.push([Math.round(f.x), Math.round(f.y), f.hue, Math.round(f.r)]);
    }
    // minimap blips: coarse positions of all alive snakes
    const blips = [];
    for (const s of snakes.values()) if (s.alive) blips.push([Math.round(s.x), Math.round(s.y), s === me ? 1 : 0]);

    const msg = JSON.stringify({
      t: 'state',
      me: { id: me.id, x: Math.round(me.x), y: Math.round(me.y), r: Math.round(me.r * 10) / 10, mass: Math.floor(me.mass), score: Math.floor(me.score), kills: me.kills },
      snakes: outSnakes,
      food: outFood,
      lead,
      players: totalPlayers,
      blips,
    });
    try { me.ws.send(msg); } catch {}
  }
}

// ----------------------------------------------------------------------------
//  HTTP + WebSocket wiring
// ----------------------------------------------------------------------------
const app = express();
app.use(express.static(join(__dirname, 'public')));
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  let snake = null;
  ws.on('message', (buf) => {
    let m; try { m = JSON.parse(buf); } catch { return; }
    if (m.t === 'join') {
      if (snake && snake.alive) return;
      snake = makeSnake({ name: m.name, skin: m.skin, isBot: false, ws });
      ws.send(JSON.stringify({ t: 'init', id: snake.id, world: WORLD }));
    } else if (m.t === 'input' && snake && snake.alive) {
      if (typeof m.a === 'number') snake.targetAngle = m.a;
      snake.boosting = !!m.b;
    } else if (m.t === 'respawn') {
      if (snake && snake.alive) return;
      snake = makeSnake({ name: m.name, skin: m.skin, isBot: false, ws });
      ws.send(JSON.stringify({ t: 'init', id: snake.id, world: WORLD }));
    }
  });
  ws.on('close', () => { if (snake && snake.alive) killSnake(snake, null); });
  ws.on('error', () => {});
});

// prime the world
for (let i = 0; i < FOOD_TARGET; i++) spawnFood();
for (let i = 0; i < BOT_TARGET; i++) makeSnake({ isBot: true });

setInterval(step, TICK);

function lanAddresses() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
    }
  }
  return out;
}

server.listen(PORT, '0.0.0.0', () => {
  const ips = lanAddresses();
  console.log(`\n  🐍  NEON SNAKE .IO is running`);
  console.log(`  ${'─'.repeat(46)}`);
  console.log(`   On this computer:   http://localhost:${PORT}`);
  if (ips.length) {
    console.log(`   Others on your Wi-Fi/LAN, share one of these:`);
    for (const ip of ips) console.log(`       →  http://${ip}:${PORT}`);
  } else {
    console.log(`   (No LAN address detected — connect to a network to share.)`);
  }
  console.log(`  ${'─'.repeat(46)}`);
  console.log(`   World ${WORLD}x${WORLD} · ${BOT_TARGET} bots · ${FOOD_TARGET} food`);
  console.log(`   Press Ctrl+C to stop the server.\n`);
});
