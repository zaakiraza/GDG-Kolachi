// Loop Lounge: a live loop station. All sounds synthesized with Web Audio.
(() => {
  const STEPS = 16;
  const TRACKS = [
    { id: 'kick',  name: 'Kick',     c: '#EA4335', key: 'a' },
    { id: 'snare', name: 'Snare',    c: '#FBBC05', key: 's' },
    { id: 'clap',  name: 'Clap',     c: '#ff8a3d', key: 'd' },
    { id: 'hat',   name: 'Hi-hat',   c: '#34A853', key: 'f' },
    { id: 'ohat',  name: 'Open hat', c: '#2dd4bf', key: 'g' },
    { id: 'bass',  name: 'Bass',     c: '#4285F4', key: 'h' },
    { id: 'chord', name: 'Chords',   c: '#a78bfa', key: 'j' },
    { id: 'bell',  name: 'Bell',     c: '#f472b6', key: 'k' },
  ];
  // 4-bar progression (Am F C G) keeps every pattern sounding musical
  const PROG = [
    [57, 60, 64], // Am
    [53, 57, 60], // F
    [48, 52, 55], // C
    [55, 59, 62], // G
  ];
  const ARP = [0, 1, 2, 1, 2, 0, 1, 2];

  const PRESETS = {
    house: { bpm: 124, swing: 0, p: {
      kick:  'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.',
      ohat:  '..............x.', bass: '..x...x...x..x.x', chord: 'x.....x...x.....', bell: '........x.x.x...' } },
    hiphop: { bpm: 90, swing: 35, p: {
      kick:  'x......x..x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.xx',
      bass:  'x......x..x.....', chord: 'x...............', bell: '..x.......x...x.' } },
    reggaeton: { bpm: 96, swing: 0, p: {
      kick:  'x...x...x...x...', snare: '...x..x....x..x.', hat: 'x.x.x.x.x.x.x.x.',
      bass:  'x..x..x.x..x..x.', chord: '...x..x....x..x.', bell: 'x.......x.......' } },
    chill: { bpm: 78, swing: 45, p: {
      kick:  'x.....x...x.....', snare: '....x.......x...', hat: '..x...x...x...xx',
      ohat:  '......x.........', bass: 'x.....x...x.....', chord: 'x.......x.......', bell: 'x.x.x...x.x...x.' } },
  };

  // ---------- state ----------
  const grid = Object.fromEntries(TRACKS.map(t => [t.id, Array(STEPS).fill(false)]));
  const muted = new Set();
  let bpm = 112, swing = 0.10, playing = false, recording = false;
  let step = 0, bar = 0, nextTime = 0, timer = null;
  const visQueue = [];

  // ---------- audio graph ----------
  let ctx, master, filter, comp, analyser, noiseBuf, verb, verbSend;
  function initAudio() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.8;
    filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 20000; filter.Q.value = 1;
    comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    analyser = ctx.createAnalyser(); analyser.fftSize = 256;
    verb = ctx.createConvolver(); verb.buffer = makeImpulse(1.8);
    verbSend = ctx.createGain(); verbSend.gain.value = 0.25;
    master.connect(filter); verbSend.connect(verb); verb.connect(filter);
    filter.connect(comp); comp.connect(analyser); analyser.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function makeImpulse(sec) {
    const len = ctx.sampleRate * sec, b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    return b;
  }
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  function env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
  function noise(t, dur, type, freq, peak, out = master) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); env(g, t, 0.001, peak, dur);
    s.connect(f); f.connect(g); g.connect(out); s.start(t); s.stop(t + dur + 0.05);
    return g;
  }
  function tone(t, freq, type, dur, peak, send = 0) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = ctx.createGain(); env(g, t, 0.005, peak, dur);
    o.connect(g); g.connect(master); if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s); s.connect(verbSend); }
    o.start(t); o.stop(t + dur + 0.1);
  }
  const SOUND = {
    kick(t) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      env(g, t, 0.002, 1.0, 0.38); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.5);
    },
    snare(t) { noise(t, 0.18, 'highpass', 1500, 0.5); tone(t, 190, 'triangle', 0.1, 0.35); },
    clap(t) { for (let i = 0; i < 3; i++) noise(t + i * 0.011, i === 2 ? 0.16 : 0.03, 'bandpass', 1300, 0.55); const g = noise(t, 0.2, 'bandpass', 1300, 0.2, verbSend); },
    hat(t) { noise(t, 0.05, 'highpass', 8000, 0.28); },
    ohat(t) { noise(t, 0.3, 'highpass', 7000, 0.22); },
    bass(t, b) {
      const root = PROG[b % 4][0] - 24, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = mtof(root);
      f.type = 'lowpass'; f.Q.value = 8; f.frequency.setValueAtTime(1400, t); f.frequency.exponentialRampToValueAtTime(180, t + 0.22);
      env(g, t, 0.005, 0.5, 0.28); o.connect(f); f.connect(g); g.connect(master); o.start(t); o.stop(t + 0.4);
    },
    chord(t, b) { PROG[b % 4].forEach((n, i) => { tone(t, mtof(n), 'sawtooth', 0.35, 0.07, 0.6); tone(t, mtof(n) * 1.006, 'square', 0.3, 0.035, 0.6); }); },
    bell(t, b, s) {
      const n = PROG[b % 4][ARP[s % 8]] + 12;
      tone(t, mtof(n), 'sine', 0.6, 0.22, 0.9); tone(t, mtof(n) * 2.01, 'sine', 0.25, 0.06, 0.9);
    },
  };
  function trigger(id, t = ctx.currentTime, b = bar, s = step) { SOUND[id](t, b, s); }

  // ---------- scheduler ----------
  const stepDur = () => 60 / bpm / 4;
  function scheduler() {
    while (nextTime < ctx.currentTime + 0.12) {
      const t = nextTime + (step % 2 ? swing * stepDur() * 0.66 : 0);
      for (const tr of TRACKS) if (grid[tr.id][step] && !muted.has(tr.id)) trigger(tr.id, t, bar, step);
      visQueue.push({ step, time: t });
      nextTime += stepDur();
      step = (step + 1) % STEPS; if (step === 0) bar++;
    }
    timer = setTimeout(scheduler, 25);
  }
  function togglePlay() {
    initAudio(); ctx.resume();
    playing = !playing;
    $play.classList.toggle('on', playing); $play.textContent = playing ? '■ STOP' : '▶ PLAY';
    if (playing) { step = 0; bar = 0; nextTime = ctx.currentTime + 0.05; scheduler(); }
    else { clearTimeout(timer); visQueue.length = 0; setNow(-1); }
  }

  // ---------- UI ----------
  const $ = s => document.querySelector(s);
  const $grid = $('#grid'), $play = $('#play'), $pads = $('#pads');
  const cells = {};
  let paint = null;
  TRACKS.forEach(tr => {
    const row = document.createElement('div'); row.className = 'row'; row.style.setProperty('--c', tr.c);
    const name = document.createElement('div'); name.className = 'name'; name.innerHTML = `<i></i>${tr.name}`;
    name.title = 'Click to mute / unmute';
    name.onclick = () => { muted.has(tr.id) ? muted.delete(tr.id) : muted.add(tr.id); name.classList.toggle('muted', muted.has(tr.id)); };
    row.appendChild(name);
    cells[tr.id] = [];
    for (let s = 0; s < STEPS; s++) {
      const c = document.createElement('div'); c.className = 'cell' + (s % 4 === 0 ? ' beat' : '');
      c.onpointerdown = e => { e.preventDefault(); paint = !grid[tr.id][s]; setCell(tr.id, s, paint); if (paint) { initAudio(); ctx.resume(); trigger(tr.id); } };
      c.onpointerenter = () => { if (paint !== null) setCell(tr.id, s, paint); };
      row.appendChild(c); cells[tr.id].push(c);
    }
    $grid.appendChild(row);

    const pad = document.createElement('div'); pad.className = 'pad'; pad.style.setProperty('--c', tr.c);
    pad.innerHTML = `${tr.name}<small>${tr.id === 'bass' || tr.id === 'chord' || tr.id === 'bell' ? 'follows the chords' : 'drum'}</small><kbd>${tr.key.toUpperCase()}</kbd>`;
    pad.onpointerdown = e => { e.preventDefault(); hitPad(tr); };
    $pads.appendChild(pad); tr.pad = pad;
  });
  window.addEventListener('pointerup', () => paint = null);

  function setCell(id, s, v) { grid[id][s] = v; cells[id][s].classList.toggle('on', v); updateEnergy(); }
  function loadPattern(p) { TRACKS.forEach(tr => { const str = p[tr.id] || ''; for (let s = 0; s < STEPS; s++) setCell(tr.id, s, str[s] === 'x'); }); }
  let lastNow = -1;
  function setNow(s) {
    if (lastNow >= 0) TRACKS.forEach(tr => cells[tr.id][lastNow].classList.remove('now'));
    if (s >= 0) TRACKS.forEach(tr => cells[tr.id][s].classList.add('now'));
    lastNow = s;
  }
  function hitPad(tr) {
    initAudio(); ctx.resume();
    let s = step, b = bar;
    if (playing) { // quantize to nearest step
      const cur = (step - 1 + STEPS) % STEPS, since = ctx.currentTime - (nextTime - stepDur());
      s = since > stepDur() / 2 ? step : cur;
      if (recording) setCell(tr.id, s, true);
    }
    trigger(tr.id, ctx.currentTime, b, s);
    tr.pad.classList.add('hit'); setTimeout(() => tr.pad.classList.remove('hit'), 110);
    pulse += 0.6;
  }

  function updateEnergy() {
    const n = TRACKS.reduce((a, tr) => a + grid[tr.id].filter(Boolean).length, 0);
    const e = Math.min(100, Math.round(n * 1.6 + (bpm - 70) * 0.35));
    $('#energy').style.width = e + '%';
    $('#energyTxt').textContent = e < 25 ? 'chill' : e < 50 ? 'warm' : e < 75 ? 'lit 🔥' : 'PEAK 🚀';
  }

  // transport controls
  $play.onclick = togglePlay;
  $('#bpm').oninput = e => { bpm = +e.target.value; $('#bpmVal').textContent = bpm; updateEnergy(); };
  $('#swing').oninput = e => { swing = e.target.value / 100; $('#swingVal').textContent = e.target.value + '%'; };
  function setBpm(v) { bpm = v; $('#bpm').value = v; $('#bpmVal').textContent = v; }
  function setSwing(v) { swing = v / 100; $('#swing').value = v; $('#swingVal').textContent = v + '%'; }
  document.querySelectorAll('.vibe').forEach(b => b.onclick = () => {
    const p = PRESETS[b.dataset.preset]; loadPattern(p.p); setBpm(p.bpm); setSwing(p.swing); updateEnergy();
    document.querySelectorAll('.vibe').forEach(x => x.classList.toggle('active', x === b));
    if (!playing) togglePlay();
    toast(`${b.textContent.trim()} loaded`);
  });
  $('#clear').onclick = () => { loadPattern({}); document.querySelectorAll('.vibe').forEach(x => x.classList.remove('active')); };
  $('#random').onclick = () => {
    const dens = { kick: .3, snare: .12, clap: .12, hat: .55, ohat: .08, bass: .3, chord: .12, bell: .3 };
    TRACKS.forEach(tr => { for (let s = 0; s < STEPS; s++) setCell(tr.id, s, Math.random() < dens[tr.id]); });
    setCell('kick', 0, true); setCell('kick', 8, true); setCell('chord', 0, true);
    if (!grid.snare[4] && !grid.clap[4]) setCell('clap', 4, true);
    if (!grid.snare[12] && !grid.clap[12]) setCell('clap', 12, true);
    document.querySelectorAll('.vibe').forEach(x => x.classList.remove('active'));
    if (!playing) togglePlay();
    toast('🎲 Fresh loop!');
  };
  $('#rec').onclick = () => { recording = !recording; $('#rec').classList.toggle('on', recording); };

  // drop: hold to build tension, release to drop
  let riser = null;
  function dropStart() {
    initAudio(); ctx.resume(); if (riser) return;
    $('#drop').classList.add('on');
    const t = ctx.currentTime;
    filter.frequency.cancelScheduledValues(t); filter.frequency.setValueAtTime(filter.frequency.value, t);
    filter.frequency.exponentialRampToValueAtTime(350, t + 4); filter.Q.setValueAtTime(10, t);
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 6; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(9000, t + 4);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 4);
    s.connect(f); f.connect(g); g.connect(comp); s.start(t);
    riser = { s, g };
  }
  function dropEnd() {
    if (!riser) return;
    $('#drop').classList.remove('on');
    const t = ctx.currentTime;
    riser.g.gain.cancelScheduledValues(t); riser.g.gain.setValueAtTime(0.0001, t); riser.s.stop(t + 0.05); riser = null;
    filter.frequency.cancelScheduledValues(t); filter.frequency.setValueAtTime(20000, t); filter.Q.setValueAtTime(1, t);
    SOUND.kick(t); noise(t, 1.4, 'highpass', 3000, 0.4); noise(t, 1.2, 'highpass', 2000, 0.4, verbSend);
    pulse += 3; document.body.animate([{ filter: 'brightness(2.2)' }, { filter: 'brightness(1)' }], 500);
  }
  const $drop = $('#drop');
  $drop.onpointerdown = e => { e.preventDefault(); dropStart(); };
  ['pointerup', 'pointerleave'].forEach(ev => $drop.addEventListener(ev, dropEnd));

  // keyboard
  const held = new Set();
  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
    const k = e.key.toLowerCase();
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) togglePlay(); return; }
    if (e.repeat) return;
    if (e.key === 'Shift') { dropStart(); return; }
    if (k === 'r') { $('#rec').click(); return; }
    const tr = TRACKS.find(t => t.key === k); if (tr) { held.add(k); hitPad(tr); }
  });
  window.addEventListener('keyup', e => { if (e.key === 'Shift') dropEnd(); });

  // share via URL hash
  function encode() {
    const bits = TRACKS.map(tr => parseInt(grid[tr.id].map(v => v ? 1 : 0).join(''), 2).toString(16).padStart(4, '0')).join('');
    return `${bits}-${bpm}-${Math.round(swing * 100)}`;
  }
  function decode(h) {
    const [bits, b, sw] = h.split('-'); if (!bits || bits.length !== TRACKS.length * 4) return false;
    TRACKS.forEach((tr, i) => { const v = parseInt(bits.slice(i * 4, i * 4 + 4), 16).toString(2).padStart(16, '0'); for (let s = 0; s < STEPS; s++) setCell(tr.id, s, v[s] === '1'); });
    if (+b) setBpm(+b); if (sw !== undefined) setSwing(+sw); return true;
  }
  $('#share').onclick = async () => {
    const url = `${location.origin}${location.pathname}#${encode()}`; history.replaceState(null, '', url);
    try { await navigator.clipboard.writeText(url); toast('🔗 Link copied, send it to the group chat!'); } catch { toast('Link is in the address bar'); }
  };

  let toastT; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1800); }

  // ---------- visualizer ----------
  const cv = $('#viz'), g2 = cv.getContext('2d');
  let pulse = 0, data;
  const COLORS = ['#4285F4', '#EA4335', '#FBBC05', '#34A853'];
  function resize() { cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; }
  addEventListener('resize', resize); resize();
  function draw() {
    requestAnimationFrame(draw);
    if (ctx) {
      while (visQueue.length && visQueue[0].time <= ctx.currentTime) {
        const v = visQueue.shift(); setNow(v.step);
        if (grid.kick[v.step] && !muted.has('kick')) pulse += 1;
      }
    }
    pulse *= 0.9;
    const W = cv.width, H = cv.height;
    g2.fillStyle = 'rgba(7,7,12,0.25)'; g2.fillRect(0, 0, W, H);
    if (!analyser) return;
    data = data || new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    const cx = W / 2, cy = H / 2, base = Math.min(W, H) * (0.18 + pulse * 0.02), n = 64;
    for (let i = 0; i < n; i++) {
      const v = data[i] / 255, a = (i / n) * Math.PI * 2 + performance.now() / 4000;
      const r1 = base, r2 = base + v * Math.min(W, H) * 0.32;
      g2.strokeStyle = COLORS[i % 4]; g2.lineWidth = 4 * devicePixelRatio; g2.globalAlpha = 0.35 + v * 0.65;
      g2.beginPath(); g2.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g2.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); g2.stroke();
    }
    g2.globalAlpha = 1;
  }
  draw();

  // ---------- boot ----------
  if (!(location.hash.length > 1 && decode(location.hash.slice(1)))) {
    loadPattern(PRESETS.house.p); setBpm(PRESETS.house.bpm); setSwing(0);
    document.querySelector('[data-preset="house"]').classList.add('active');
  }
  updateEnergy();
})();
