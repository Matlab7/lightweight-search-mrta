// The live replay: two recorded plans for one mission, side by side on the same clock, drawn by the engine of the films.
import { Stage, clamp, mix } from './engine.js';
import { Mission, Fireworks } from './mission.js';

const SHOW = 36; // seconds a whole mission takes at normal speed
const FIRE = ['#ffc23d', '#ff5a4d', '#35c9ff', '#ff6fb1', '#5fe08a', '#b58bff'];
const MISSIONS = {
  25: { file: 'data/mission-25.json', label: '25 robots, 50 jobs', size: 37, gap: 45, k: 1.2, mast: .72, fade: 3.2, keep: .1, glyphs: true, detail: 24, sparks: 14, rise: 15, R: 7.5 },
  150: { file: 'data/mission-150.json', label: '150 robots, 500 jobs', size: 58, gap: 65, k: .84, mast: .55, fade: 4, keep: .14, glyphs: false, detail: 16, sparks: 7, rise: 20, R: 10 },
};
const f1 = x => x.toFixed(1);
const between = (x, ks) => { let i = 1; while (i < ks.length - 1 && ks[i][0] < x) i++; const [a, u] = ks[i - 1], [b, v] = ks[i]; return mix(u, v, clamp((x - a) / (b - a))); };

export async function mount(root, { calm = false } = {}) {
  const canvas = root.querySelector('canvas');
  if (!document.createElement('canvas').getContext('webgl2')) throw new Error('no WebGL 2');
  const cache = {}, load = id => cache[id] ??= fetch(MISSIONS[id].file).then(r => { if (!r.ok) throw new Error(`${r.status} ${r.url}`); return r.json(); });
  const S = { id: 25, keys: ['ALNS2', 'RL'], t: 0, speed: 1, playing: !calm, yaw: 0, tilt: .6, zoom: 1, auto: !calm, dirty: true, seen: false };
  const stage = new Stage(canvas, { shadow: 2048, reflect: .5 });
  stage.wet = .5; stage.vignette = .2;
  let data = await load(S.id), M, plans, fire, end, total, scale = Math.min(devicePixelRatio || 1, 2);

  // ---- controls ----
  const make = (tag, cls, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
  const icon = n => `<svg aria-hidden="true"><use href="#${n}"/></svg>`;
  const sides = ['a', 'b'].map((c, i) => {
    const el = make('div', `side ${c}`), pick = document.createElement('select'), jobs = make('p', ''), waited = make('p', '');
    pick.setAttribute('aria-label', `Planner on the ${i ? 'right' : 'left'}`);
    data.methods.forEach(m => pick.add(new Option(m.name, m.key, false, m.key === S.keys[i])));
    pick.addEventListener('change', () => { S.keys[i] = pick.value; build(); });
    el.append(pick, jobs, waited);
    return { el, pick, jobs, waited };
  });
  const now = make('div', 'now');
  const group = (cls, title, name, options, chosen, act) => {
    const f = make('fieldset', `pick ${cls}`, `<legend>${title}</legend>`);
    for (const [value, text] of options) {
      const l = make('label', '', `<input type="radio" name="${name}" value="${value}"${value === chosen ? ' checked' : ''}><span>${text}</span>`);
      l.firstChild.addEventListener('change', () => act(value));
      f.append(l);
    }
    return f;
  };
  const go = make('button', 'round go', icon('pause')); go.type = 'button';
  const time = Object.assign(make('input', 'time'), { type: 'range', min: 0, max: 1000, value: 0, step: 1 });
  time.setAttribute('aria-label', 'Mission time');
  const zoom = make('div', 'zoom');
  for (const [s, label, f] of [['−', 'Zoom out', 1.25], ['+', 'Zoom in', .8]]) {
    const b = make('button', 'round', `<span aria-hidden="true">${s}</span>`); b.type = 'button'; b.setAttribute('aria-label', label);
    b.addEventListener('click', () => near(f)); zoom.append(b);
  }
  const controls = make('div', 'controls');
  controls.append(go, time, group('mission', 'Mission', 'mission', Object.keys(MISSIONS).map(k => [+k, `${k} robots`]), S.id, async id => { data = await load(id); S.id = id; build(); }),
    group('speed', 'Speed', 'speed', [[.5, '½×'], [1, '1×'], [2, '2×']], 1, v => { S.speed = v; }), zoom);
  root.append(sides[0].el, now, sides[1].el, controls);

  const near = f => { S.zoom = clamp(S.zoom * f, .22, 1.35); S.dirty = true; };
  const play = on => { S.playing = on; if (on && S.t >= total) S.t = 0; go.innerHTML = icon(on ? 'pause' : 'play'); go.setAttribute('aria-label', on ? 'Pause' : 'Play'); S.dirty = true; wake(); };
  go.addEventListener('click', () => play(!S.playing));
  time.addEventListener('input', () => { S.t = time.value / 1000 * total; S.dirty = true; wake(); });

  // ---- looking around: drag, two fingers, arrow keys ----
  const fingers = new Map();
  let spread = 0;
  canvas.addEventListener('pointerdown', e => { fingers.set(e.pointerId, e); canvas.setPointerCapture(e.pointerId); spread = 0; });
  canvas.addEventListener('pointermove', e => {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    fingers.set(e.pointerId, e);
    if (fingers.size === 2) { const [p, q] = [...fingers.values()], d = Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY); if (spread) near(spread / d); spread = d; return; }
    S.yaw -= (e.clientX - last.clientX) * .005; S.tilt = clamp(S.tilt + (e.clientY - last.clientY) * .004, .07, 1.45); S.auto = false; S.dirty = true; wake();
  });
  for (const k of ['pointerup', 'pointercancel']) canvas.addEventListener(k, e => { fingers.delete(e.pointerId); spread = 0; });
  canvas.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); near(Math.exp(e.deltaY * .01)); wake(); }, { passive: false });
  canvas.addEventListener('keydown', e => {
    const act = { ArrowLeft: () => { S.yaw -= .1; }, ArrowRight: () => { S.yaw += .1; }, ArrowUp: () => { S.tilt = clamp(S.tilt + .07, .07, 1.45); }, ArrowDown: () => { S.tilt = clamp(S.tilt - .07, .07, 1.45); },
      '+': () => near(.85), '=': () => near(.85), '-': () => near(1.18), ' ': () => play(!S.playing) }[e.key];
    if (act) { e.preventDefault(); act(); if (e.key.startsWith('Arrow')) S.auto = false; S.dirty = true; wake(); }
  });

  // ---- the two missions ----
  function build() {
    const o = MISSIONS[S.id], tall = root.clientWidth < root.clientHeight * .95, d = o.gap / 2;
    M?.forEach(m => m.dispose()); if (fire) stage.scene.remove(fire.root);
    plans = S.keys.map(k => data.methods.find(m => m.key === k));
    M = plans.map((p, i) => new Mission(stage, data, p.robots, { ...o, sparkLife: 2.2, [tall ? 'oz' : 'ox']: (i ? 1 : -1) * d }));
    S.tall = tall; root.classList.toggle('tall', tall);
    end = Math.max(...plans.map(p => p.makespan)); total = end + 4;
    const rate = total / SHOW, w = plans[0].makespan <= plans[1].makespan ? 0 : 1, t0 = plans[w].makespan / rate; // fireworks for the fleet that is home first
    const h = (i, q) => (i * q + .37) % 1, n = Math.min(26, Math.ceil((SHOW - t0) * 2.2));
    fire = new Fireworks(stage, Array.from({ length: n }, (_, i) => [t0 + .4 + (SHOW - t0 - 1) * i / n, (tall ? 0 : (w ? 1 : -1) * d) + (h(i, .618) - .5) * o.size, o.rise * (.8 + .5 * h(i, .445)),
      (tall ? (w ? 1 : -1) * d - 8 : -o.size * .55) - h(i, .27) * 9, FIRE[i % FIRE.length], o.R * (.75 + .5 * h(i, .83))]));
    if (S.t > total) S.t = total;
    S.dirty = true; wake();
  }

  function draw(clock) {
    const o = MISSIONS[S.id], t = S.t, w = root.clientWidth, h = root.clientHeight, q = Math.max(1, Math.round(w * scale));
    if (S.tall !== (w < h * .95)) build();
    stage.size(q, Math.round(h * scale));
    const p = Math.min(t, end) / end;
    if (S.auto) { S.yaw = Math.sin(clock * .11) * .26; S.tilt = between(t / total, S.tall ? [[0, .9], [.55, .85], [1, .42]] : [[0, .6], [.5, .56], [.72, .3], [.9, .17], [1, .17]]); } // until the reader takes over: down to the horizon as night falls
    stage.day = between(p, [[0, .1], [.3, .3], [.55, .6], [.75, .8], [.88, .89], [1, 1]]); stage.time = clock;
    const wide = S.tall ? o.size : o.size + o.gap, deep = S.tall ? o.size + o.gap : o.size, fov = 40, half = Math.tan(fov * Math.PI / 360);
    const fit = Math.max(wide / 2 / half / (w / h) * (S.tall ? 1 : 1.05) + deep * .3, deep * .62 / half), far = fit * S.zoom, { yaw } = S;
    stage.cam.at.set(0, S.tall ? 0 : o.size * mix(.16, 0, clamp((S.tilt - .15) / .4)), S.tall ? o.size * .06 : 0);
    stage.cam.pos.set(Math.sin(yaw) * Math.cos(S.tilt) * far, Math.max(1.2, Math.sin(S.tilt) * far), Math.cos(yaw) * Math.cos(S.tilt) * far);
    stage.cam.fov = fov; stage.camera.near = stage.mirrorCam.near = far * .02; // from far away, light on the ground needs the depth precision
    stage.focus.set(0, 0, 0); stage.shadowRadius = (o.size + o.gap) * .62; stage.fog = [far * 1.5, .5 / far];
    stage._light(0, 0); // the lamps ask how dark it is: a jump in time while paused draws only one picture
    M.forEach((m, i) => {
      const done = t >= plans[i].makespan, s = m.stats(t);
      m.update(t, clock);
      sides[i].jobs.textContent = done ? `all home at ${f1(plans[i].makespan)}` : `${s.done} of ${data.tasks.length} jobs done`;
      sides[i].jobs.className = done ? 'home' : '';
      sides[i].waited.textContent = `${f1(s.waited)} spent waiting`;
    });
    fire.update(t / (total / SHOW));
    now.textContent = f1(Math.min(t, end));
    time.value = t / total * 1000; time.style.setProperty('--p', `${t / total * 100}%`);
    time.setAttribute('aria-valuetext', `${f1(Math.min(t, end))} of ${f1(end)}`);
    stage.render();
  }

  // ---- clock: runs only while there is something to see ----
  let id = 0, last = 0, clock = 0, slow = 0, frames = 0;
  function frame(ms) {
    id = 0;
    const dt = Math.min((ms - last) / 1000 || 0, .1), first = !last;
    last = ms;
    if (S.playing) {
      clock += dt; S.t += dt * S.speed * total / SHOW; S.dirty = true;
      if (S.t >= total) { S.t = total; play(false); }
    }
    if (S.dirty) { S.dirty = false; draw(clock); }
    if (!first && S.playing) { // a slow machine gets fewer pixels, not fewer frames
      slow += dt; frames++;
      if (frames === 24) { if (slow / frames > 1 / 34 && scale > .55) scale = Math.max(.55, scale * .8); slow = frames = 0; }
    }
    if (S.seen && !document.hidden && S.playing) wake();
  }
  function wake() { if (!id && S.seen && !document.hidden) { if (!S.playing) last = 0; id = requestAnimationFrame(frame); } }
  new IntersectionObserver(([e]) => { S.seen = e.isIntersecting; last = 0; wake(); }, { threshold: .05 }).observe(root);
  document.addEventListener('visibilitychange', () => { last = 0; wake(); });
  new ResizeObserver(() => { S.dirty = true; wake(); }).observe(root);
  build(); play(S.playing);
  root.classList.add('live');
}
