// Dawnwater Reel — an original, offline fishing game.
// One canvas, no libraries, no network requests, no external assets:
// every shape is drawn with Canvas 2D and every sound is synthesized
// with WebAudio. Play with keyboard (Space / B / 1-4 / M / R) or mouse.
//
// The loop: hold to charge a cast, release to throw the bobber, wait for
// the bite, strike in time, then hold/release to reel against the fish's
// runs without pushing the line tension into the red. Every catch is
// weighed, priced, logged, and sold into coins that buy better gear.

const W = 1280, H = 720;          // logical stage; the canvas scales to fit
const SCENE_W = 952;              // the pier scene; the panel takes the rest
const WATER_Y = 348;              // waterline
const DECK_Y = 408;               // pier deck top
const FISHER_X = 238;             // where the fisher stands

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

// ---- deterministic RNG (seeded for screenshots, free-running in play) ----
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');                 // cast | reel | shop | dawn
let rngState = (Number(params.get('seed')) || 20261213) >>> 0;
function rnd() {
  rngState |= 0; rngState = (rngState + 0x6D2B79F5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rr = (a, b) => a + rnd() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---- species -------------------------------------------------------------
// weight in kg, price in coins per kg, rarity weight for the bite roll.
const SPECIES = [
  { name: 'Sunny Dace',      min: 0.2, max: 0.9,  price: 14,  rarity: 30, body: '#f2c14e', belly: '#fbe8b8', fin: '#e08a2e', pattern: 'stripe', depth: 0.25 },
  { name: 'Glass Perch',     min: 0.4, max: 1.6,  price: 22,  rarity: 24, body: '#9fd8d2', belly: '#e6f7f2', fin: '#4fa8a0', pattern: 'bands',  depth: 0.4 },
  { name: 'Copper Bream',    min: 0.8, max: 3.2,  price: 30,  rarity: 18, body: '#c97b4a', belly: '#f0c9a3', fin: '#96502a', pattern: 'scales', depth: 0.55 },
  { name: 'Reed Pike',       min: 1.2, max: 5.5,  price: 44,  rarity: 12, body: '#5f9e5a', belly: '#dcebc4', fin: '#3c6e3a', pattern: 'spots',  depth: 0.45 },
  { name: 'Violet Carp',     min: 1.5, max: 7.0,  price: 58,  rarity: 8,  body: '#8a6fc9', belly: '#ddd2f2', fin: '#5f4596', pattern: 'scales', depth: 0.65 },
  { name: 'Ember Trout',     min: 0.9, max: 4.2,  price: 86,  rarity: 5,  body: '#e2603f', belly: '#ffd9b0', fin: '#a83a20', pattern: 'spots',  depth: 0.35 },
  { name: 'Moon Koi',        min: 2.0, max: 9.0,  price: 140, rarity: 2.4, body: '#f4f1e8', belly: '#ffffff', fin: '#d8c9a8', pattern: 'patch', depth: 0.5 },
  { name: 'Old Lanternfish', min: 3.0, max: 14.0, price: 230, rarity: 0.8, body: '#2e4a6b', belly: '#7fa6c9', fin: '#1c3049', pattern: 'glow',  depth: 0.8 },
];

const UPGRADES = [
  { id: 'rod',    name: 'Longer Rod',   desc: 'cast farther, rarer fish', base: 60 },
  { id: 'line',   name: 'Braided Line', desc: 'wider safe tension zone',  base: 55 },
  { id: 'lure',   name: 'Glow Lure',    desc: 'faster bites, better odds', base: 70 },
  { id: 'cooler', name: 'Ice Cooler',   desc: '+12% sale price per level', base: 80 },
];

// ---- game state ----------------------------------------------------------
const G = {
  mode: 'ready',            // ready | charging | casting | waiting | bite | reeling | caught | dayend
  t: 0,                     // scene clock (seconds)
  dayT: 0.12,               // 0 dawn -> 1 dusk
  day: 1,
  coins: 40,
  catches: [],              // {species, kg, value}
  dayValue: 0,
  best: null,
  levels: { rod: 0, line: 0, lure: 0, cooler: 0 },
  power: 0, powerDir: 1,
  bobber: null,             // {x, y, vx, vy, landed}
  hook: null,               // {species, kg, value, dist, progress, tension, pull, pullT}
  biteAt: 0, biteWindow: 0,
  lastCatch: null,
  message: 'Hold SPACE (or mouse) to charge your cast',
  messageT: 0,
  muted: false,
  shopFlash: 0,
};
const fish = [];            // ambient swimmers
const particles = [];
const ripples = [];
const clouds = [];
const gulls = [];

function say(msg) { G.message = msg; G.messageT = 4; if (statusEl) statusEl.textContent = msg; }

function spawnAmbient() {
  fish.length = 0;
  for (let i = 0; i < 16; i++) {
    const sp = SPECIES[Math.floor(rnd() * 6)];
    fish.push({
      sp, x: rr(360, SCENE_W - 40), y: WATER_Y + 46 + sp.depth * 300 + rr(-24, 24),
      dir: rnd() < 0.5 ? -1 : 1, speed: rr(9, 26), size: rr(0.5, 1.05),
      phase: rr(0, Math.PI * 2),
    });
  }
  clouds.length = 0;
  for (let i = 0; i < 7; i++) clouds.push({ x: rr(0, SCENE_W), y: rr(28, 150), s: rr(0.6, 1.5), v: rr(2, 6) });
  gulls.length = 0;
  for (let i = 0; i < 5; i++) gulls.push({ x: rr(80, SCENE_W - 80), y: rr(60, 170), phase: rr(0, 9), v: rr(7, 13) });
}

// ---- synthesized sound ---------------------------------------------------
let audio = null;
function ensureAudio() {
  if (audio || G.muted) return;
  try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; }
}
function tone(freq, dur, type = 'sine', gain = 0.12, slide = 0, delay = 0) {
  if (!audio || G.muted) return;
  const t0 = audio.currentTime + delay;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(audio.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
function noiseBurst(dur, gain = 0.15, freq = 900, delay = 0) {
  if (!audio || G.muted) return;
  const t0 = audio.currentTime + delay;
  const len = Math.max(1, Math.floor(audio.sampleRate * dur));
  const buf = audio.createBuffer(1, len, audio.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audio.createBufferSource(); src.buffer = buf;
  const f = audio.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = audio.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(audio.destination); src.start(t0);
}
const sfx = {
  cast()  { noiseBurst(0.35, 0.10, 1600); },
  splash(){ noiseBurst(0.28, 0.16, 700); tone(320, 0.18, 'sine', 0.05, -180); },
  bite()  { tone(880, 0.12, 'triangle', 0.14); tone(1320, 0.16, 'triangle', 0.12, 0, 0.09); },
  hook()  { noiseBurst(0.2, 0.14, 1000); tone(520, 0.14, 'triangle', 0.1, 240); },
  reel()  { tone(1900, 0.03, 'square', 0.025); },
  snap()  { noiseBurst(0.12, 0.2, 2600); tone(1400, 0.3, 'sawtooth', 0.06, -1100); },
  caught(){ [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.12, 0, i * 0.09)); },
  coin()  { tone(1568, 0.1, 'square', 0.05); tone(2093, 0.18, 'square', 0.05, 0, 0.07); },
  buy()   { tone(784, 0.12, 'triangle', 0.12); tone(1175, 0.2, 'triangle', 0.12, 0, 0.08); },
  denied(){ tone(196, 0.2, 'square', 0.06); },
};

// ---- core loop logic -----------------------------------------------------
function rollSpecies(castFrac) {
  // Farther casts and a better lure shift the odds toward rare species.
  const lureBoost = 1 + G.levels.lure * 0.35;
  let total = 0;
  const weights = SPECIES.map((sp, i) => {
    const rare = i / (SPECIES.length - 1);
    const w = sp.rarity * (0.35 + castFrac * 1.5 * rare) * (rare > 0.5 ? lureBoost : 1);
    total += w; return w;
  });
  let roll = rnd() * total;
  for (let i = 0; i < SPECIES.length; i++) { roll -= weights[i]; if (roll <= 0) return SPECIES[i]; }
  return SPECIES[0];
}

function makeCatch(castFrac) {
  const sp = rollSpecies(castFrac);
  const kg = sp.min + Math.pow(rnd(), 1.6) * (sp.max - sp.min);
  const value = Math.max(1, Math.round(kg * sp.price * (1 + G.levels.cooler * 0.12)));
  return { species: sp, kg, value };
}

function splash(x, y, n = 16, spread = 90) {
  for (let i = 0; i < n; i++) {
    particles.push({
      x, y, vx: rr(-spread, spread), vy: rr(-190, -40),
      life: rr(0.35, 0.8), age: 0, r: rr(1.4, 3.4),
    });
  }
  ripples.push({ x, y: WATER_Y + 4, r: 6, age: 0 });
}

function startCharge() {
  if (G.mode !== 'ready') return;
  G.mode = 'charging'; G.power = 0; G.powerDir = 1;
  say('Release to cast — farther water, rarer fish');
}

function releaseCast() {
  if (G.mode !== 'charging') return;
  const reach = 0.45 + G.levels.rod * 0.09;
  const dist = clamp(G.power, 0.06, 1);
  const tx = 400 + dist * (SCENE_W - 470) * Math.min(1, reach + 0.55);
  const from = rodTip();
  const flight = 0.85 + dist * 0.5;
  G.bobber = {
    x: from.x, y: from.y, landed: false, castFrac: dist,
    vx: (tx - from.x) / flight,
    vy: (WATER_Y - from.y) / flight - 0.5 * 620 * flight,
  };
  G.mode = 'casting';
  sfx.cast();
  say('Cast away…');
}

function scheduleBite() {
  const base = rr(2.2, 5.2) / (1 + G.levels.lure * 0.22);
  G.biteAt = G.t + base;
  G.mode = 'waiting';
  say('Waiting for a bite… watch the bobber');
}

function strike() {
  if (G.mode === 'bite') {
    const c = makeCatch(G.bobber ? G.bobber.castFrac : 0.5);
    G.hook = {
      ...c, progress: 0.12, tension: 0.45,
      pull: 0, pullT: rr(0.7, 1.4), strength: clamp(c.kg / 6, 0.25, 1),
      jumpT: 0,
    };
    G.mode = 'reeling';
    sfx.hook(); splash(G.bobber.x, WATER_Y, 26, 130);
    say(`Hooked a ${c.species.name}! Hold to reel, ease off in the red`);
  } else if (G.mode === 'waiting') {
    G.mode = 'ready'; G.bobber = null;
    say('Too soon — you scared it off. Cast again');
  }
}

function landFish() {
  const h = G.hook;
  G.lastCatch = { species: h.species, kg: h.kg, value: h.value };
  G.catches.push(G.lastCatch);
  G.coins += h.value;
  G.dayValue += h.value;
  if (!G.best || h.value > G.best.value) G.best = G.lastCatch;
  G.hook = null; G.bobber = null;
  G.mode = 'caught';
  sfx.caught(); sfx.coin();
  say(`Landed a ${h.species.name}, ${h.kg.toFixed(2)} kg — sold for ${h.value} coins`);
  saveGame();
}

function loseFish(why) {
  G.hook = null; G.bobber = null; G.mode = 'ready';
  sfx.snap();
  say(why);
}

function upgradeCost(u) { return Math.round(u.base * Math.pow(1.75, G.levels[u.id])); }
function buyUpgrade(u) {
  if (G.levels[u.id] >= 5) { say(`${u.name} is already maxed out`); sfx.denied(); return; }
  const cost = upgradeCost(u);
  if (G.coins < cost) { say(`Not enough coins for ${u.name} (needs ${cost})`); sfx.denied(); return; }
  G.coins -= cost; G.levels[u.id]++; G.shopFlash = 0.6;
  sfx.buy();
  say(`${u.name} upgraded to level ${G.levels[u.id]}`);
  saveGame();
}

let holding = false;
function pressDown() {
  ensureAudio();
  if (holding) return;
  holding = true;
  if (G.mode === 'ready') startCharge();
  else if (G.mode === 'bite' || G.mode === 'waiting') strike();
  else if (G.mode === 'caught') { G.mode = 'ready'; say('Hold SPACE (or mouse) to charge your cast'); }
  else if (G.mode === 'dayend') nextDay();
}
function pressUp() {
  holding = false;
  if (G.mode === 'charging') releaseCast();
}

function nextDay() {
  G.day++; G.dayT = 0.05; G.catches = []; G.dayValue = 0; G.best = null;
  G.mode = 'ready'; G.bobber = null; G.hook = null;
  spawnAmbient();
  say(`Day ${G.day} — the water is calm and the fish are hungry`);
  saveGame();
}

function update(dt) {
  G.t += dt;
  if (G.messageT > 0) G.messageT -= dt;
  if (G.shopFlash > 0) G.shopFlash -= dt;
  if (!SHOT && G.mode !== 'dayend') {
    G.dayT += dt / 240;                       // a four-minute day
    if (G.dayT >= 1) {
      G.dayT = 1; G.mode = 'dayend'; G.bobber = null; G.hook = null;
      say('Dusk. Press SPACE to start the next day');
    }
  }

  for (const c of clouds) { c.x += c.v * dt; if (c.x > SCENE_W + 160) c.x = -160; }
  for (const g of gulls) {
    g.x += g.v * dt; g.y += Math.sin(G.t * 1.7 + g.phase) * 6 * dt;
    if (g.x > SCENE_W + 40) g.x = -40;
  }
  for (const f of fish) {
    // A waiting bobber draws the nearest fish in to inspect it.
    let tx = null;
    if ((G.mode === 'waiting' || G.mode === 'bite') && G.bobber) tx = G.bobber.x;
    if (tx !== null && Math.abs(f.x - tx) < 260) {
      f.dir = tx > f.x ? 1 : -1;
      f.x += f.dir * f.speed * 1.7 * dt;
      f.y += ((WATER_Y + 52) - f.y) * dt * 0.7;
    } else {
      f.x += f.dir * f.speed * dt;
      f.y += Math.sin(G.t * 1.3 + f.phase) * 5 * dt;
      if (f.x < 356) f.dir = 1;
      if (f.x > SCENE_W - 30) f.dir = -1;
      const homeY = WATER_Y + 46 + f.sp.depth * 300;
      f.y += (homeY - f.y) * dt * 0.25;
    }
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.age += dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt;
    if (p.age > p.life) particles.splice(i, 1);
  }
  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i]; r.age += dt; r.r += 46 * dt;
    if (r.age > 1.6) ripples.splice(i, 1);
  }

  if (G.mode === 'charging') {
    G.power += G.powerDir * dt * 0.95;
    if (G.power >= 1) { G.power = 1; G.powerDir = -1; }
    if (G.power <= 0) { G.power = 0; G.powerDir = 1; }
  } else if (G.mode === 'casting' && G.bobber) {
    const b = G.bobber;
    b.vy += 620 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.y >= WATER_Y && b.vy > 0) {
      b.y = WATER_Y; b.landed = true;
      splash(b.x, WATER_Y, 18, 80); sfx.splash();
      scheduleBite();
    }
  } else if (G.mode === 'waiting' && G.bobber) {
    if (G.t >= G.biteAt) {
      G.mode = 'bite'; G.biteWindow = 0.95;
      splash(G.bobber.x, WATER_Y, 22, 110); sfx.bite();
      say('BITE! Strike now — SPACE or click!');
    }
  } else if (G.mode === 'bite') {
    G.biteWindow -= dt;
    if (G.biteWindow <= 0) {
      G.mode = 'ready'; G.bobber = null;
      say('It slipped the hook. Cast again');
    }
  } else if (G.mode === 'reeling' && G.hook) {
    const h = G.hook;
    h.pullT -= dt;
    if (h.pullT <= 0) {
      h.pull = rnd() < 0.62 ? rr(0.5, 1) * h.strength : rr(0.05, 0.3);
      h.pullT = rr(0.6, 1.5);
      if (h.pull > 0.55) { splash(hookX(), WATER_Y, 14, 100); h.jumpT = 0.55; }
    }
    if (h.jumpT > 0) h.jumpT -= dt;
    const safeTop = 0.78 + G.levels.line * 0.035;
    if (holding) {
      h.tension += dt * (0.55 + h.pull * 0.85);
      h.progress += dt * (0.16 - h.pull * 0.07);
      if (Math.floor(G.t * 14) !== Math.floor((G.t - dt) * 14)) sfx.reel();
    } else {
      h.tension -= dt * 0.85;
      h.progress -= dt * (0.015 + h.pull * 0.05);
    }
    h.tension = clamp(h.tension, 0, 1.15);
    h.progress = clamp(h.progress, 0, 1);
    if (h.tension >= 1) loseFish('The line snapped! Ease off when the fish runs');
    else if (h.progress <= 0) loseFish('It shook free and vanished into the deep');
    else if (h.progress >= 1) landFish();
    void safeTop;
  }
}

function rodTip() {
  const bend = G.mode === 'reeling' && G.hook ? G.hook.tension * 46
    : G.mode === 'charging' ? G.power * 22 : 6;
  return { x: FISHER_X + 118 - bend * 0.55, y: DECK_Y - 196 + bend };
}
function hookX() {
  if (!G.hook) return G.bobber ? G.bobber.x : 600;
  return lerp(430, G.bobber ? G.bobber.x : 780, 1 - G.hook.progress);
}

// ---- drawing -------------------------------------------------------------
function skyColors() {
  // dawn -> noon -> dusk keyframes over the day
  const stops = [
    { t: 0,    top: '#2c4a7c', mid: '#e8906f', low: '#ffd9a0', sun: '#fff3c4' },
    { t: 0.35, top: '#3d8fd1', mid: '#8fd0ee', low: '#dff4fb', sun: '#fffbe8' },
    { t: 0.75, top: '#35709e', mid: '#f2b879', low: '#ffd9a8', sun: '#ffe9b8' },
    { t: 1,    top: '#2a3560', mid: '#c96f5e', low: '#f7b267', sun: '#ffd9a0' },
  ];
  let a = stops[0], b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (G.dayT >= stops[i].t && G.dayT <= stops[i + 1].t) { a = stops[i]; b = stops[i + 1]; break; }
  }
  const f = clamp((G.dayT - a.t) / Math.max(0.001, b.t - a.t), 0, 1);
  const mix = (c1, c2) => {
    const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const A = p(c1), B = p(c2);
    return `rgb(${A.map((v, i) => Math.round(lerp(v, B[i], f))).join(',')})`;
  };
  return { top: mix(a.top, b.top), mid: mix(a.mid, b.mid), low: mix(a.low, b.low), sun: mix(a.sun, b.sun) };
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawFishShape(x, y, len, sp, dir, alpha = 1, wiggle = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir, 1);
  ctx.globalAlpha = alpha;
  const h = len * 0.34;
  const tailSwing = Math.sin(wiggle) * len * 0.07;
  // tail
  ctx.fillStyle = sp.fin;
  ctx.beginPath();
  ctx.moveTo(-len * 0.34, 0);
  ctx.lineTo(-len * 0.58, -h * 0.62 + tailSwing);
  ctx.lineTo(-len * 0.5, 0);
  ctx.lineTo(-len * 0.58, h * 0.62 + tailSwing);
  ctx.closePath(); ctx.fill();
  // body
  const grad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  grad.addColorStop(0, sp.body); grad.addColorStop(0.62, sp.body); grad.addColorStop(1, sp.belly);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(len * 0.5, 0);
  ctx.bezierCurveTo(len * 0.28, -h * 0.58, -len * 0.18, -h * 0.52, -len * 0.38, -h * 0.1);
  ctx.bezierCurveTo(-len * 0.42, 0, -len * 0.42, 0, -len * 0.38, h * 0.1);
  ctx.bezierCurveTo(-len * 0.18, h * 0.52, len * 0.28, h * 0.58, len * 0.5, 0);
  ctx.closePath(); ctx.fill();
  // pattern, clipped to the body
  ctx.save(); ctx.clip();
  ctx.fillStyle = sp.fin; ctx.globalAlpha = alpha * 0.55;
  if (sp.pattern === 'bands' || sp.pattern === 'stripe') {
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse(len * (0.22 - i * 0.17), 0, len * 0.045, h * 0.55, 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (sp.pattern === 'spots') {
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.arc(len * (0.3 - (i % 4) * 0.17), (i % 3 - 1) * h * 0.24, len * 0.035, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (sp.pattern === 'scales') {
    ctx.strokeStyle = sp.fin; ctx.lineWidth = 1.4; ctx.globalAlpha = alpha * 0.4;
    for (let row = 0; row < 3; row++) for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(len * (0.26 - i * 0.14), -h * 0.26 + row * h * 0.26, len * 0.075, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }
  } else if (sp.pattern === 'patch') {
    ctx.fillStyle = '#e2603f'; ctx.globalAlpha = alpha * 0.85;
    ctx.beginPath(); ctx.ellipse(len * 0.08, -h * 0.16, len * 0.17, h * 0.3, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-len * 0.24, h * 0.14, len * 0.12, h * 0.24, 0.3, 0, Math.PI * 2); ctx.fill();
  } else if (sp.pattern === 'glow') {
    ctx.fillStyle = '#ffe9a8'; ctx.globalAlpha = alpha * 0.95;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(len * (0.28 - i * 0.15), h * 0.08, len * 0.028, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  // dorsal + pectoral fins
  ctx.fillStyle = sp.fin; ctx.globalAlpha = alpha * 0.9;
  ctx.beginPath();
  ctx.moveTo(len * 0.08, -h * 0.42);
  ctx.quadraticCurveTo(-len * 0.08, -h * 0.78, -len * 0.24, -h * 0.4);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(len * 0.14, h * 0.18);
  ctx.quadraticCurveTo(len * 0.02, h * 0.52, -len * 0.08, h * 0.34);
  ctx.closePath(); ctx.fill();
  // gill + eye
  ctx.strokeStyle = 'rgba(20,40,50,0.35)'; ctx.lineWidth = Math.max(1, len * 0.016);
  ctx.beginPath(); ctx.arc(len * 0.3, 0, h * 0.34, -1.1, 1.1); ctx.stroke();
  ctx.fillStyle = '#10222e';
  ctx.beginPath(); ctx.arc(len * 0.36, -h * 0.12, Math.max(1.6, len * 0.035), 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.arc(len * 0.375, -h * 0.16, Math.max(0.8, len * 0.014), 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawScene() {
  const sky = skyColors();
  const g = ctx.createLinearGradient(0, 0, 0, WATER_Y);
  g.addColorStop(0, sky.top); g.addColorStop(0.62, sky.mid); g.addColorStop(1, sky.low);
  ctx.fillStyle = g; ctx.fillRect(0, 0, SCENE_W, WATER_Y);

  // sun + glow, travelling across the day
  const sunX = lerp(150, SCENE_W - 190, G.dayT);
  const sunY = WATER_Y - 40 - Math.sin(G.dayT * Math.PI) * 205;
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 130);
  glow.addColorStop(0, 'rgba(255,244,200,0.85)');
  glow.addColorStop(1, 'rgba(255,244,200,0)');
  ctx.fillStyle = glow; ctx.fillRect(sunX - 140, sunY - 140, 280, 280);
  ctx.fillStyle = sky.sun;
  ctx.beginPath(); ctx.arc(sunX, sunY, 27, 0, Math.PI * 2); ctx.fill();

  // clouds
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  for (const c of clouds) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.scale(c.s, c.s * 0.62);
    for (const [dx, dy, r] of [[0, 0, 34], [30, 6, 26], [-32, 8, 24], [8, -14, 26]]) {
      ctx.beginPath(); ctx.arc(dx, dy, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  // gulls
  ctx.strokeStyle = 'rgba(30,55,75,0.75)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  for (const gl of gulls) {
    const flap = Math.sin(G.t * 6 + gl.phase) * 5;
    ctx.beginPath();
    ctx.moveTo(gl.x - 13, gl.y + flap);
    ctx.quadraticCurveTo(gl.x - 4, gl.y - 5, gl.x, gl.y);
    ctx.quadraticCurveTo(gl.x + 4, gl.y - 5, gl.x + 13, gl.y + flap);
    ctx.stroke();
  }

  // distant headland + lighthouse
  ctx.fillStyle = 'rgba(58,92,110,0.55)';
  ctx.beginPath();
  ctx.moveTo(560, WATER_Y);
  ctx.quadraticCurveTo(680, WATER_Y - 92, 800, WATER_Y - 58);
  ctx.quadraticCurveTo(890, WATER_Y - 34, SCENE_W, WATER_Y - 44);
  ctx.lineTo(SCENE_W, WATER_Y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(42,72,92,0.7)';
  ctx.beginPath();
  ctx.moveTo(0, WATER_Y);
  ctx.quadraticCurveTo(120, WATER_Y - 66, 300, WATER_Y - 30);
  ctx.quadraticCurveTo(420, WATER_Y - 8, 520, WATER_Y);
  ctx.closePath(); ctx.fill();
  // lighthouse on the headland
  const lx = 846, ly = WATER_Y - 52;
  ctx.fillStyle = '#f4efe4';
  ctx.beginPath(); ctx.moveTo(lx - 9, ly); ctx.lineTo(lx - 6, ly - 52); ctx.lineTo(lx + 6, ly - 52); ctx.lineTo(lx + 9, ly); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d9534a';
  ctx.fillRect(lx - 7.6, ly - 40, 15.2, 9); ctx.fillRect(lx - 8.6, ly - 20, 17.2, 9);
  ctx.fillStyle = '#33475b'; ctx.fillRect(lx - 7, ly - 62, 14, 10);
  ctx.fillStyle = '#ffe9a8'; ctx.fillRect(lx - 4, ly - 60, 8, 6);
  ctx.beginPath(); ctx.moveTo(lx - 9, ly - 62); ctx.lineTo(lx, ly - 74); ctx.lineTo(lx + 9, ly - 62); ctx.closePath();
  ctx.fillStyle = '#22384c'; ctx.fill();

  // water body
  const wg = ctx.createLinearGradient(0, WATER_Y, 0, H);
  wg.addColorStop(0, '#3fa7c4'); wg.addColorStop(0.35, '#22779c'); wg.addColorStop(1, '#0d3d5c');
  ctx.fillStyle = wg; ctx.fillRect(0, WATER_Y, SCENE_W, H - WATER_Y);

  // sun glitter path
  ctx.save();
  ctx.globalAlpha = 0.5;
  for (let i = 0; i < 46; i++) {
    const y = WATER_Y + 8 + i * 7.6;
    const wob = Math.sin(G.t * 2.2 + i * 1.7) * (8 + i * 0.7);
    const len = 14 + i * 1.5 + Math.sin(G.t * 3 + i) * 7;
    ctx.fillStyle = i % 3 ? 'rgba(255,236,180,0.55)' : 'rgba(255,255,255,0.5)';
    roundRect(sunX + wob - len / 2, y, len, 2.6, 1.3); ctx.fill();
  }
  ctx.restore();

  // ambient fish under the surface
  for (const f of fish) {
    drawFishShape(f.x, f.y, 54 * f.size, f.sp, f.dir, 0.78, G.t * 7 + f.phase);
  }
  // light rays + rising bubbles
  ctx.save();
  ctx.globalAlpha = 0.07; ctx.fillStyle = '#dff6ff';
  for (let i = 0; i < 5; i++) {
    const x = 430 + i * 115 + Math.sin(G.t * 0.4 + i) * 12;
    ctx.beginPath();
    ctx.moveTo(x, WATER_Y); ctx.lineTo(x + 42, WATER_Y);
    ctx.lineTo(x + 96, H); ctx.lineTo(x + 18, H);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(230,250,255,0.55)';
  for (let i = 0; i < 26; i++) {
    const bx = 380 + ((i * 173) % 540);
    const by = H - ((G.t * (14 + (i % 5) * 5) + i * 61) % (H - WATER_Y - 30));
    ctx.beginPath(); ctx.arc(bx + Math.sin(G.t * 2 + i) * 4, by, 1.6 + (i % 3), 0, Math.PI * 2); ctx.fill();
  }
  // seaweed + rocks on the bottom
  ctx.strokeStyle = 'rgba(46,140,110,0.8)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const x = 392 + i * 66;
    ctx.beginPath(); ctx.moveTo(x, H);
    ctx.quadraticCurveTo(x + Math.sin(G.t * 1.4 + i * 2) * 13, H - 44, x + Math.sin(G.t * 1.1 + i) * 18, H - 82 - (i % 3) * 16);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(24,58,80,0.85)';
  for (const [x, w] of [[430, 90], [640, 120], [850, 100]]) {
    ctx.beginPath(); ctx.ellipse(x, H + 6, w, 26, 0, Math.PI, Math.PI * 2); ctx.fill();
  }

  // surface waves
  for (let row = 0; row < 3; row++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.5 - row * 0.13})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= SCENE_W; x += 14) {
      const y = WATER_Y + row * 13 + Math.sin(x * 0.045 + G.t * (2.1 - row * 0.4) + row * 2) * 2.6;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (const r of ripples) {
    ctx.strokeStyle = `rgba(255,255,255,${0.65 * (1 - r.age / 1.6)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.26, 0, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawPierAndFisher() {
  // posts
  ctx.fillStyle = '#6d4a2f';
  for (const x of [26, 118, 210, 302]) {
    ctx.fillRect(x, DECK_Y, 17, H - DECK_Y - 60);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x, WATER_Y + 2, 17, 7);
    ctx.fillStyle = '#6d4a2f';
  }
  // deck planks
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#96683f' : '#a57447';
    ctx.fillRect(i * 44, DECK_Y - 13, 42, 15);
  }
  ctx.fillStyle = '#7c5533'; ctx.fillRect(0, DECK_Y + 2, 352, 9);
  ctx.strokeStyle = 'rgba(70,44,22,0.5)'; ctx.lineWidth = 1.4;
  for (let i = 0; i < 8; i++) {
    ctx.beginPath(); ctx.moveTo(i * 44 + 6, DECK_Y - 6); ctx.lineTo(i * 44 + 36, DECK_Y - 6); ctx.stroke();
  }
  // crate + bucket with yesterday's catch peeking out
  ctx.fillStyle = '#8a5f36'; ctx.fillRect(52, DECK_Y - 52, 58, 40);
  ctx.strokeStyle = '#654321'; ctx.lineWidth = 3; ctx.strokeRect(52, DECK_Y - 52, 58, 40);
  ctx.beginPath(); ctx.moveTo(52, DECK_Y - 52); ctx.lineTo(110, DECK_Y - 12);
  ctx.moveTo(110, DECK_Y - 52); ctx.lineTo(52, DECK_Y - 12); ctx.stroke();
  ctx.fillStyle = '#3f7d99';
  ctx.beginPath();
  ctx.moveTo(128, DECK_Y - 44); ctx.lineTo(168, DECK_Y - 44);
  ctx.lineTo(163, DECK_Y - 12); ctx.lineTo(133, DECK_Y - 12);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5ea8c4'; ctx.fillRect(126, DECK_Y - 50, 44, 8);
  drawFishShape(148, DECK_Y - 56, 44, SPECIES[1], 1, 1, G.t * 9);
  // lantern post
  ctx.fillStyle = '#5a3d24'; ctx.fillRect(330, DECK_Y - 128, 8, 116);
  ctx.fillRect(330, DECK_Y - 128, 34, 7);
  const lampGlow = ctx.createRadialGradient(356, DECK_Y - 104, 2, 356, DECK_Y - 104, 44);
  lampGlow.addColorStop(0, 'rgba(255,220,150,0.9)'); lampGlow.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = lampGlow; ctx.fillRect(310, DECK_Y - 150, 92, 92);
  ctx.fillStyle = '#2e3d4d'; roundRect(346, DECK_Y - 120, 20, 30, 4); ctx.fill();
  ctx.fillStyle = '#ffd98a'; roundRect(350, DECK_Y - 115, 12, 20, 3); ctx.fill();

  // ---- the fisher ----
  const fx = FISHER_X, fy = DECK_Y - 13;
  const lean = G.mode === 'reeling' && G.hook ? -G.hook.tension * 7
    : G.mode === 'charging' ? -G.power * 5 : Math.sin(G.t * 1.6) * 1.4;
  ctx.save();
  ctx.translate(fx, fy);
  // shadow
  ctx.fillStyle = 'rgba(40,26,12,0.3)';
  ctx.beginPath(); ctx.ellipse(4, 4, 42, 8, 0, 0, Math.PI * 2); ctx.fill();
  // legs + boots
  ctx.strokeStyle = '#33566e'; ctx.lineWidth = 15; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-4, -74); ctx.lineTo(-13, -8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(8, -74); ctx.lineTo(22, -8); ctx.stroke();
  ctx.fillStyle = '#22384c';
  roundRect(-27, -13, 27, 11, 4); ctx.fill();
  roundRect(12, -13, 29, 11, 4); ctx.fill();
  ctx.translate(lean, 0);
  // torso: teal rain jacket with a cream stripe
  ctx.fillStyle = '#1f7a7d';
  ctx.beginPath();
  ctx.moveTo(-21, -78); ctx.quadraticCurveTo(-26, -128, -14, -148);
  ctx.lineTo(20, -148); ctx.quadraticCurveTo(30, -118, 24, -78);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f2d492'; ctx.fillRect(-23, -104, 49, 9);
  ctx.fillStyle = '#176165'; ctx.fillRect(-2, -148, 5, 70);
  // head + straw hat
  ctx.fillStyle = '#f0bd93';
  ctx.beginPath(); ctx.arc(5, -164, 17, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e8b34b';
  ctx.beginPath(); ctx.ellipse(5, -176, 31, 8, -0.06, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(5, -178, 17, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#c94f42'; ctx.fillRect(-12, -183, 34, 6);
  ctx.fillStyle = '#20313f';
  ctx.beginPath(); ctx.arc(14, -164, 2.4, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#b97a52'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(11, -156, 6, 0.2, 1.7); ctx.stroke();
  // arms to the rod grip
  const grip = { x: 44, y: -116 };
  ctx.strokeStyle = '#1f7a7d'; ctx.lineWidth = 13;
  ctx.beginPath(); ctx.moveTo(14, -140); ctx.quadraticCurveTo(34, -128, grip.x, grip.y); ctx.stroke();
  ctx.strokeStyle = '#176165';
  ctx.beginPath(); ctx.moveTo(2, -136); ctx.quadraticCurveTo(22, -112, grip.x - 12, grip.y + 8); ctx.stroke();
  ctx.fillStyle = '#f0bd93';
  ctx.beginPath(); ctx.arc(grip.x, grip.y, 7, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(grip.x - 13, grip.y + 9, 6.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // rod (bends with charge / tension) + reel
  const tip = rodTip();
  const base = { x: fx + 34 + lean, y: fy - 108 };
  ctx.strokeStyle = '#7a4a26'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(base.x - 16, base.y + 14); ctx.lineTo(base.x, base.y); ctx.stroke();
  ctx.strokeStyle = '#a06a35'; ctx.lineWidth = 4.4;
  ctx.beginPath();
  ctx.moveTo(base.x, base.y);
  ctx.quadraticCurveTo((base.x + tip.x) / 2 + 8, (base.y + tip.y) / 2 - 16, tip.x, tip.y);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(240,240,230,0.85)'; ctx.lineWidth = 1.6;
  for (let i = 1; i <= 4; i++) {
    const t = i / 5;
    const gx = lerp(base.x, tip.x, t) + Math.sin(t * Math.PI) * 8;
    const gy = lerp(base.y, tip.y, t) - Math.sin(t * Math.PI) * 8;
    ctx.beginPath(); ctx.arc(gx, gy + 3, 3.2, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = '#33475b';
  ctx.beginPath(); ctx.arc(base.x + 4, base.y + 13, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#c8d6e2';
  ctx.beginPath(); ctx.arc(base.x + 4, base.y + 13, 4.6, 0, Math.PI * 2); ctx.fill();
  if (G.mode === 'reeling' && holding) {
    const a = G.t * 16;
    ctx.strokeStyle = '#c8d6e2'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(base.x + 4, base.y + 13);
    ctx.lineTo(base.x + 4 + Math.cos(a) * 15, base.y + 13 + Math.sin(a) * 15);
    ctx.stroke();
  }
  return tip;
}

function drawLineAndBobber(tip) {
  let end = null;
  if (G.mode === 'casting' && G.bobber) end = { x: G.bobber.x, y: G.bobber.y };
  else if ((G.mode === 'waiting' || G.mode === 'bite') && G.bobber) {
    const dip = G.mode === 'bite' ? 13 + Math.sin(G.t * 26) * 4 : Math.sin(G.t * 2.6) * 3.2;
    end = { x: G.bobber.x, y: WATER_Y + dip };
  } else if (G.mode === 'reeling' && G.hook) {
    const jump = G.hook.jumpT > 0 ? Math.sin((0.55 - G.hook.jumpT) / 0.55 * Math.PI) * 74 : 0;
    end = { x: hookX(), y: WATER_Y + 16 - jump };
  } else if (G.mode === 'ready' || G.mode === 'charging') {
    end = { x: tip.x + 4, y: tip.y + 46 + Math.sin(G.t * 2.2) * 4 };
  }
  if (!end) return;
  const sag = G.mode === 'reeling' ? 6 : 34;
  ctx.strokeStyle = 'rgba(250,252,255,0.92)'; ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.quadraticCurveTo((tip.x + end.x) / 2, (tip.y + end.y) / 2 + sag, end.x, end.y);
  ctx.stroke();

  if (G.mode === 'reeling' && G.hook) {
    const h = G.hook;
    const jump = h.jumpT > 0 ? Math.sin((0.55 - h.jumpT) / 0.55 * Math.PI) : 0;
    const fy = WATER_Y + 34 - jump * 92;
    const len = 74 + h.kg * 7;
    ctx.save();
    ctx.translate(end.x, fy);
    ctx.rotate(-0.5 * jump + Math.sin(G.t * 13) * 0.16);
    ctx.translate(-end.x, -fy);
    drawFishShape(end.x, fy, len, h.species, -1, 1, G.t * 16);
    ctx.restore();
    if (jump > 0.25 && Math.floor(G.t * 20) % 3 === 0) splash(end.x, WATER_Y, 2, 70);
    return;
  }
  // bobber: red/white with a stem
  ctx.save(); ctx.translate(end.x, end.y);
  ctx.strokeStyle = '#33475b'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(0, 2); ctx.stroke();
  ctx.fillStyle = '#e8f2f6';
  ctx.beginPath(); ctx.arc(0, 4, 9, 0, Math.PI); ctx.fill();
  ctx.fillStyle = '#e0483e';
  ctx.beginPath(); ctx.arc(0, 4, 9, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd98a';
  ctx.beginPath(); ctx.arc(0, -17, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (G.mode === 'bite') {
    // exclamation bubble
    const bx = end.x + 26, by = WATER_Y - 64 + Math.sin(G.t * 10) * 4;
    ctx.fillStyle = '#fff7e0';
    ctx.beginPath(); ctx.arc(bx, by, 21, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(bx - 8, by + 16); ctx.lineTo(end.x + 4, WATER_Y - 18); ctx.lineTo(bx + 8, by + 15);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d93a2e';
    ctx.font = '900 32px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('!', bx, by + 1);
    // shrinking strike ring
    ctx.strokeStyle = 'rgba(217,58,46,0.85)'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(end.x, WATER_Y + 6, 30, -Math.PI / 2, -Math.PI / 2 + (G.biteWindow / 0.95) * Math.PI * 2);
    ctx.stroke();
  }
}

function drawParticles() {
  ctx.fillStyle = 'rgba(235,250,255,0.92)';
  for (const p of particles) {
    ctx.globalAlpha = 1 - p.age / p.life;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function pill(x, y, text, fill = 'rgba(10,34,52,0.72)', color = '#f4fbff') {
  ctx.font = '700 17px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 30;
  ctx.fillStyle = fill; roundRect(x, y, w, 34, 17); ctx.fill();
  ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 15, y + 18);
  return w;
}

function drawHud() {
  // title plaque
  ctx.fillStyle = 'rgba(10,34,52,0.66)';
  roundRect(18, 16, 408, 66, 16); ctx.fill();
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '900 31px Georgia, serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText('Dawnwater Reel', 36, 50);
  ctx.fillStyle = 'rgba(230,246,255,0.92)';
  ctx.font = '600 14.5px system-ui, sans-serif';
  ctx.fillText(`Day ${G.day} on the pier — cast, strike, reel, sell, upgrade`, 37, 72);

  let x = 18;
  x += pill(x, 94, `◉ ${G.coins} coins`, 'rgba(122,84,10,0.82)', '#fff3d0') + 10;
  x += pill(x, 94, `🎣 ${G.catches.length} caught today`) + 10;
  x += pill(x, 94, `Day's haul: ${G.dayValue} coins`, 'rgba(16,84,64,0.8)', '#dcffef') + 10;
  if (G.best) pill(x, 94, `Best: ${G.best.species.name} ${G.best.kg.toFixed(1)} kg`);

  // day progress (sun arc)
  const dx = SCENE_W - 196, dy = 30;
  ctx.fillStyle = 'rgba(10,34,52,0.66)'; roundRect(dx, dy, 178, 44, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,233,184,0.65)'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(dx + 89, dy + 40, 62, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  const a = Math.PI * (1.08 + G.dayT * 0.84);
  ctx.fillStyle = '#ffd98a';
  ctx.beginPath();
  ctx.arc(dx + 89 + Math.cos(a) * 62, dy + 40 + Math.sin(a) * 62, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#eaf6ff'; ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(G.dayT < 0.3 ? 'morning' : G.dayT < 0.68 ? 'midday' : 'golden hour', dx + 89, dy + 38);

  // message bar
  if (G.message && (G.messageT > 0 || G.mode === 'ready' || G.mode === 'bite')) {
    ctx.font = '700 19px system-ui, sans-serif';
    const w = ctx.measureText(G.message).width + 44;
    const mx = (SCENE_W - w) / 2, my = H - 58;
    ctx.fillStyle = G.mode === 'bite' ? 'rgba(160,34,24,0.88)' : 'rgba(10,34,52,0.78)';
    roundRect(mx, my, w, 42, 21); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(G.message, SCENE_W / 2, my + 22);
  }

  // cast power meter
  if (G.mode === 'charging') {
    const mx = 330, my = 150, mw = 380;
    ctx.fillStyle = 'rgba(10,34,52,0.75)'; roundRect(mx - 14, my - 34, mw + 28, 76, 16); ctx.fill();
    ctx.fillStyle = '#eaf6ff'; ctx.font = '800 16px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('CAST POWER — release to throw', mx, my - 12);
    const grad = ctx.createLinearGradient(mx, 0, mx + mw, 0);
    grad.addColorStop(0, '#57c98a'); grad.addColorStop(0.62, '#f2c14e'); grad.addColorStop(1, '#e2603f');
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; roundRect(mx, my, mw, 22, 11); ctx.fill();
    ctx.fillStyle = grad; roundRect(mx, my, Math.max(22, mw * G.power), 22, 11); ctx.fill();
    // dotted aim arc
    const tip = rodTip();
    const tx = 400 + G.power * (SCENE_W - 470);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 1; i <= 12; i++) {
      const t = i / 13;
      const px = lerp(tip.x, tx, t);
      const py = lerp(tip.y, WATER_Y, t) - Math.sin(t * Math.PI) * (90 + G.power * 70);
      ctx.beginPath(); ctx.arc(px, py, 3.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,217,138,0.9)'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(tx, WATER_Y + 5, 26, 7, 0, 0, Math.PI * 2); ctx.stroke();
  }

  // reeling meters: tension + progress
  if (G.mode === 'reeling' && G.hook) {
    const h = G.hook;
    const mx = 286, my = H - 132, mw = 470;
    ctx.fillStyle = 'rgba(10,34,52,0.82)'; roundRect(mx - 18, my - 44, mw + 36, 118, 18); ctx.fill();
    ctx.fillStyle = '#ffe9b8'; ctx.font = '900 19px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(`${h.species.name} · ${h.kg.toFixed(2)} kg · worth ${h.value} coins`, mx, my - 18);
    // tension bar with safe zone
    const safeTop = 0.78 + G.levels.line * 0.035;
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; roundRect(mx, my, mw, 24, 12); ctx.fill();
    ctx.fillStyle = 'rgba(87,201,138,0.55)';
    roundRect(mx, my, mw * safeTop, 24, 12); ctx.fill();
    ctx.fillStyle = 'rgba(226,72,62,0.75)';
    ctx.fillRect(mx + mw * safeTop, my, mw * (1 - safeTop), 24);
    const tcol = h.tension > safeTop ? '#ff5a4a' : '#ffd98a';
    ctx.fillStyle = tcol;
    roundRect(mx, my, Math.max(24, mw * clamp(h.tension, 0, 1)), 24, 12); ctx.fill();
    ctx.fillStyle = '#0b2233'; ctx.font = '900 14px system-ui, sans-serif';
    ctx.fillText(h.tension > safeTop ? 'LINE TENSION — EASE OFF!' : 'LINE TENSION', mx + 12, my + 17);
    // progress bar
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; roundRect(mx, my + 36, mw, 20, 10); ctx.fill();
    ctx.fillStyle = '#57c9e8';
    roundRect(mx, my + 36, Math.max(20, mw * h.progress), 20, 10); ctx.fill();
    ctx.fillStyle = '#0b2233'; ctx.font = '900 13px system-ui, sans-serif';
    ctx.fillText(`REELING IN — ${Math.round(h.progress * 100)}%`, mx + 12, my + 51);
    if (h.pull > 0.55) {
      ctx.fillStyle = '#ffb3a3'; ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'right';
      ctx.fillText('IT RUNS! 💨', mx + mw, my - 18);
    }
  }
}

const shopButtons = [];
function drawPanel() {
  const x = SCENE_W, w = W - SCENE_W;
  const grad = ctx.createLinearGradient(x, 0, W, 0);
  grad.addColorStop(0, '#10334c'); grad.addColorStop(1, '#0a2438');
  ctx.fillStyle = grad; ctx.fillRect(x, 0, w, H);
  ctx.fillStyle = 'rgba(255,217,138,0.5)'; ctx.fillRect(x, 0, 3, H);
  const px = x + 22, pw = w - 44;

  ctx.fillStyle = '#ffe9b8';
  ctx.font = '900 23px Georgia, serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText("Today's Catch Log", px, 42);
  ctx.fillStyle = 'rgba(220,240,250,0.85)';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText(`${G.catches.length} fish · ${G.dayValue} coins of haul`, px, 64);

  // log rows (latest first)
  const rows = [...G.catches].slice(-5).reverse();
  let y = 80;
  if (rows.length === 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    roundRect(px, y, pw, 64, 12); ctx.fill();
    ctx.fillStyle = 'rgba(220,240,250,0.8)';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText('Nothing yet — the first cast', px + 16, y + 28);
    ctx.fillText('is always the lucky one.', px + 16, y + 50);
    y += 76;
  } else {
    for (const c of rows) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      roundRect(px, y, pw, 46, 12); ctx.fill();
      drawFishShape(px + 40, y + 23, 56, c.species, 1, 1, G.t * 6);
      ctx.fillStyle = '#f4fbff'; ctx.font = '800 15.5px system-ui, sans-serif';
      ctx.fillText(c.species.name, px + 80, y + 21);
      ctx.fillStyle = 'rgba(220,240,250,0.82)'; ctx.font = '600 13.5px system-ui, sans-serif';
      ctx.fillText(`${c.kg.toFixed(2)} kg`, px + 80, y + 39);
      ctx.fillStyle = '#ffd98a'; ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(`+${c.value}`, px + pw - 14, y + 30);
      ctx.textAlign = 'left';
      y += 54;
    }
  }

  // shop
  y = 392;
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '900 23px Georgia, serif';
  ctx.fillText('Pier Shop', px, y);
  ctx.fillStyle = G.shopFlash > 0 ? '#9fe8b8' : 'rgba(220,240,250,0.85)';
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillText(`You have ${G.coins} coins — keys 1-4 or click`, px, y + 22);
  y += 36;
  shopButtons.length = 0;
  UPGRADES.forEach((u, i) => {
    const lvl = G.levels[u.id];
    const cost = upgradeCost(u);
    const afford = G.coins >= cost && lvl < 5;
    ctx.fillStyle = afford ? 'rgba(255,217,138,0.14)' : 'rgba(255,255,255,0.06)';
    roundRect(px, y, pw, 52, 12); ctx.fill();
    ctx.strokeStyle = afford ? 'rgba(255,217,138,0.55)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.6; roundRect(px, y, pw, 52, 12); ctx.stroke();
    ctx.fillStyle = '#f4fbff'; ctx.font = '800 15.5px system-ui, sans-serif';
    ctx.fillText(`${i + 1}. ${u.name}`, px + 14, y + 21);
    ctx.fillStyle = 'rgba(220,240,250,0.8)'; ctx.font = '600 12.5px system-ui, sans-serif';
    ctx.fillText(u.desc, px + 14, y + 40);
    // level pips
    for (let p = 0; p < 5; p++) {
      ctx.fillStyle = p < lvl ? '#ffd98a' : 'rgba(255,255,255,0.2)';
      ctx.beginPath(); ctx.arc(px + pw - 118 + p * 15, y + 17, 5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = lvl >= 5 ? '#9fe8b8' : afford ? '#ffd98a' : 'rgba(220,240,250,0.55)';
    ctx.font = '900 15px system-ui, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText(lvl >= 5 ? 'MAX' : `${cost} ◉`, px + pw - 14, y + 42);
    ctx.textAlign = 'left';
    shopButtons.push({ x: px, y, w: pw, h: 52, upgrade: u });
    y += 60;
  });

  ctx.fillStyle = 'rgba(220,240,250,0.66)';
  ctx.font = '600 12.5px system-ui, sans-serif';
  ctx.fillText('SPACE / mouse: cast · strike · reel', px, H - 34);
  ctx.fillText('M: sound   R: new day', px, H - 15);
}

function drawCaughtCard() {
  if (G.mode !== 'caught' || !G.lastCatch) return;
  const c = G.lastCatch;
  const cx = SCENE_W / 2, cy = 300;
  ctx.fillStyle = 'rgba(6,24,38,0.45)'; ctx.fillRect(0, 0, SCENE_W, H);
  ctx.fillStyle = '#fdf6e3';
  roundRect(cx - 250, cy - 168, 500, 336, 24); ctx.fill();
  ctx.strokeStyle = '#e8b34b'; ctx.lineWidth = 4;
  roundRect(cx - 250, cy - 168, 500, 336, 24); ctx.stroke();
  ctx.fillStyle = '#8a5a1d'; ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('★  C A T C H   O F   T H E   D A Y  ★', cx, cy - 128);
  // water disc behind the fish
  const disc = ctx.createRadialGradient(cx, cy - 30, 10, cx, cy - 30, 150);
  disc.addColorStop(0, '#bfe9f5'); disc.addColorStop(1, '#5ea8c4');
  ctx.fillStyle = disc;
  ctx.beginPath(); ctx.ellipse(cx, cy - 28, 205, 86, 0, 0, Math.PI * 2); ctx.fill();
  drawFishShape(cx, cy - 28 + Math.sin(G.t * 3) * 4, 300, c.species, 1, 1, G.t * 10);
  ctx.fillStyle = '#173a52'; ctx.font = '900 38px Georgia, serif';
  ctx.fillText(c.species.name, cx, cy + 84);
  ctx.font = '700 20px system-ui, sans-serif'; ctx.fillStyle = '#3c5a72';
  ctx.fillText(`${c.kg.toFixed(2)} kg  ·  sold for ${c.value} coins`, cx, cy + 116);
  ctx.font = '600 15px system-ui, sans-serif'; ctx.fillStyle = '#7a8b99';
  ctx.fillText('SPACE or click to cast again', cx, cy + 146);
}

function drawDayEnd() {
  if (G.mode !== 'dayend') return;
  const cx = SCENE_W / 2, cy = 320;
  ctx.fillStyle = 'rgba(6,24,38,0.5)'; ctx.fillRect(0, 0, SCENE_W, H);
  ctx.fillStyle = '#fdf6e3'; roundRect(cx - 260, cy - 180, 520, 360, 24); ctx.fill();
  ctx.strokeStyle = '#e8b34b'; ctx.lineWidth = 4;
  roundRect(cx - 260, cy - 180, 520, 360, 24); ctx.stroke();
  ctx.fillStyle = '#173a52'; ctx.font = '900 36px Georgia, serif'; ctx.textAlign = 'center';
  ctx.fillText(`Day ${G.day} — Dusk`, cx, cy - 118);
  ctx.font = '700 20px system-ui, sans-serif'; ctx.fillStyle = '#3c5a72';
  ctx.fillText(`${G.catches.length} fish caught`, cx, cy - 66);
  ctx.fillText(`The day was worth ${G.dayValue} coins`, cx, cy - 32);
  if (G.best) {
    drawFishShape(cx, cy + 38, 230, G.best.species, 1, 1, G.t * 8);
    ctx.fillText(`Best catch: ${G.best.species.name}, ${G.best.kg.toFixed(2)} kg (${G.best.value} coins)`, cx, cy + 104);
  }
  ctx.font = '600 15px system-ui, sans-serif'; ctx.fillStyle = '#7a8b99';
  ctx.fillText('SPACE or click to start the next day', cx, cy + 146);
}

function render() {
  ctx.clearRect(0, 0, W, H);
  drawScene();
  const tip = drawPierAndFisher();
  drawLineAndBobber(tip);
  drawParticles();
  drawHud();
  drawPanel();
  drawCaughtCard();
  drawDayEnd();
}

// ---- input, save, screenshot staging, main loop --------------------------
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  const scale = Math.min(r.width / W, r.height / H);
  const ox = (r.width - W * scale) / 2, oy = (r.height - H * scale) / 2;
  return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
}
canvas.addEventListener('pointerdown', (e) => {
  const p = canvasPos(e);
  const btn = shopButtons.find((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
  if (btn) { ensureAudio(); buyUpgrade(btn.upgrade); return; }
  pressDown();
});
window.addEventListener('pointerup', pressUp);
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Space') { e.preventDefault(); pressDown(); }
  else if (e.key >= '1' && e.key <= '4') { ensureAudio(); buyUpgrade(UPGRADES[Number(e.key) - 1]); }
  else if (e.key === 'm' || e.key === 'M') {
    G.muted = !G.muted;
    say(G.muted ? 'Sound off' : 'Sound on');
    if (!G.muted) ensureAudio();
  } else if (e.key === 'r' || e.key === 'R') { nextDay(); }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') { e.preventDefault(); pressUp(); }
});

function saveGame() {
  if (SHOT) return;
  try {
    localStorage.setItem('dawnwater-reel', JSON.stringify({
      coins: G.coins, levels: G.levels, day: G.day,
    }));
  } catch { /* private mode: play on without saving */ }
}
function loadGame() {
  if (SHOT) return;
  try {
    const s = JSON.parse(localStorage.getItem('dawnwater-reel') || 'null');
    if (!s) return;
    if (Number.isFinite(s.coins)) G.coins = s.coins;
    if (s.levels) for (const u of UPGRADES) {
      if (Number.isFinite(s.levels[u.id])) G.levels[u.id] = clamp(s.levels[u.id], 0, 5);
    }
    if (Number.isFinite(s.day)) G.day = Math.max(1, s.day);
  } catch { /* corrupted save: start fresh */ }
}

// Screenshot staging (?shot=cast|reel|shop|dawn): the same code paths a
// player reaches, frozen at a photogenic moment with a day already fished.
function stageShot() {
  G.coins = 186;
  G.levels = { rod: 2, line: 1, lure: 2, cooler: 1 };
  const preset = [
    [SPECIES[5], 2.84], [SPECIES[3], 3.41], [SPECIES[2], 1.92],
    [SPECIES[6], 4.67], [SPECIES[1], 1.18], [SPECIES[4], 5.26],
  ];
  G.catches = preset.map(([sp, kg]) => ({
    species: sp, kg, value: Math.round(kg * sp.price * 1.12),
  }));
  G.dayValue = G.catches.reduce((s, c) => s + c.value, 0);
  G.best = G.catches.reduce((a, b) => (b.value > a.value ? b : a));
  G.dayT = SHOT === 'dawn' ? 0.04 : 0.42;
  G.t = 12.6;
  if (SHOT === 'cast') {
    G.mode = 'bite';
    G.bobber = { x: 742, y: WATER_Y, landed: true, castFrac: 0.82 };
    G.biteWindow = 0.72;
    say('BITE! Strike now — SPACE or click!');
    splash(742, WATER_Y, 20, 110);
  } else if (SHOT === 'reel') {
    G.mode = 'reeling';
    G.bobber = { x: 806, y: WATER_Y, landed: true, castFrac: 0.9 };
    G.hook = {
      species: SPECIES[6], kg: 6.42, value: 1007,
      progress: 0.64, tension: 0.71, pull: 0.85, pullT: 0.8,
      strength: 1, jumpT: 0.34,
    };
    say('Hooked a Moon Koi! Hold to reel, ease off in the red');
    splash(612, WATER_Y, 24, 120);
  } else if (SHOT === 'shop') {
    G.lastCatch = { species: SPECIES[7], kg: 8.35, value: 2151 };
    G.catches.push(G.lastCatch);
    G.dayValue += G.lastCatch.value;
    G.best = G.lastCatch;
    G.coins += G.lastCatch.value;
    G.mode = 'caught';
    say('Landed an Old Lanternfish, 8.35 kg — sold for 2151 coins');
  } else {
    G.mode = 'charging';
    G.power = 0.78;
    say('Release to cast — farther water, rarer fish');
  }
}

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

spawnAmbient();
loadGame();
if (SHOT) stageShot();
say(G.message);

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!SHOT) update(dt);
  else { // gentle idle motion so staged shots still feel alive, state frozen
    G.t += dt;
    for (const f of fish) {
      f.x += f.dir * f.speed * dt;
      if (f.x < 356) f.dir = 1;
      if (f.x > SCENE_W - 30) f.dir = -1;
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]; p.age += dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt;
      if (p.age > p.life) particles.splice(i, 1);
    }
    for (const r of ripples) { r.age += dt; r.r += 46 * dt; }
  }
  // letterbox-fit the 1280x720 stage into the window
  const scale = Math.min(canvas.width / W, canvas.height / H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b2233';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale,
    (canvas.width - W * scale) / 2, (canvas.height - H * scale) / 2);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
