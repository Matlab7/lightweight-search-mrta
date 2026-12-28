// The films of the project page. Each is a function of time: pose(t) sets world, light and lens, hud(t) draws the text.
// Missions, search steps and slot scores are the recorded data written by demo/build_data.py; only the two teaching
// scenes "team" and "knot" are staged.
import * as THREE from 'three';
import { Stage, Swarm, solid, merge, skillSolid, lin, clamp, mix, smooth, easeOut, easeInOut, backOut, WAIT } from 'engine';
import { Mission, Pools, Sparks, Fireworks, SKILL_COLORS, liveries, robotGeometry, blockSpots } from 'mission';
import { W, H, FPS, INK, kf, fly, look, Hud, staged, box, Letters, Arcs, Schedule, Pane } from 'kit';

const get = async p => (await fetch(p)).json();
const plan = (d, key) => d.methods.find(m => m.key === key);
const f1 = x => x.toFixed(1);
const LILAC = '40,18,80', PAPER = '255,247,238';

/** Seconds waited, floating over each waiting robot's mast. */
function waits(stage, m, hud, { min = .6, size = 40, scale = 1, color } = {}) {
  m.P.forEach(p => {
    if (p.state !== 'wait' || p.wait < min) return;
    const [x, y, z] = stage.project(p.x, .6 * m.k + p.wait * m.mast + .42 * m.k, p.z);
    if (z < 1 && y > 30) hud.text(f1(p.wait * scale), x, y, size, { align: 'center', w: 700, a: smooth(min, min + .5, p.wait), color });
  });
}

/** Bursts of fireworks from t0 to t1 over (x, z), spread sideways by `wide`. */
const FIRE = ['#ffc23d', '#ff5a4d', '#35c9ff', '#ff6fb1', '#5fe08a', '#b58bff'];
const show = (t0, t1, n, x, z, wide, y = 15, R = 6.5) => Array.from({ length: n }, (_, i) => { const h = q => (i * q + .37) % 1;
  return [t0 + (t1 - t0) * (i + .35 * h(.71)) / n, x + (h(.618) - .5) * wide, y + (h(.445) - .4) * y * .55, z - h(.27) * 9, FIRE[i % FIRE.length], R * (.75 + .5 * h(.83))]; });

const FILMS = {
  // ---- 1 --------------------------------------------------------------------------------------------------------
  team: { dur: 15, samples: 8, async make(stage) {
    const [data, pl] = staged([{ at: [0, 0], need: [1, 1, 1, 0, 1], dur: 2 }], [
      { from: [-10, 2.5], traits: [1, 0, 0, 0, 0], e: [[0, 1.7, 11, 13]], r: 22 },
      { from: [-7, -9], traits: [0, 1, 0, 0, 0], e: [[0, 3.0, 11, 13]], r: 22 },
      { from: [9, 5], traits: [0, 0, 1, 0, 0], e: [[0, 4.2, 11, 13]], r: 22 },
      { from: [20, -40], traits: [0, 0, 0, 0, 1], e: [[0, 11, 11, 13]], r: 30 }]);
    const m = new Mission(stage, data, pl, { pads: false, mast: .36, fade: 6, keep: .3, sparks: 46 });
    stage.wet = .62; stage.reflectScale = 1; stage.shadowRadius = 16; stage.fog = [60, .012];
    return {
      pose(t) {
        stage.day = kf(t, [[0, .035], [11, .115], [15, .15]], x => x);
        stage.time = t;
        if (t < 4.3) look(stage, kf(t, [[0, [-7.4, 1.0, 5.4, 1.4, 1.25, -.9, 40]], [4.3, [-5.0, 1.35, 5.2, .4, .75, -.2, 40]]], x => x));
        else if (t < 10.9) look(stage, fly(t, [[4.3, [3.4, 1.9, 8.4, -.2, 1.35, -1.5, 42]], [10.9, [2.5, 2.9, 10.6, .5, 1.6, -3, 42]]]));
        else look(stage, kf(t, [[10.9, [4.6, 1.9, 5.4, 0, .9, 0, 42]], [15, [2.2, 2.7, 7.4, 0, .75, 0, 42]]], easeOut));
        stage.aperture = t < 4.3 ? .035 : t < 10.9 ? .012 : .03;
        m.update(t);
      },
      hud(t, h) {
        h.scrim('bottom', LILAC, .55);
        waits(stage, m, h, { size: 52 });
        h.say('This job needs four robots.', t, .5, 4.1);
        h.say('Early robots wait.', t, 4.6, 7.4);
        h.say('Work starts when the last one arrives.', t, 7.7, 14.7);
      } };
  } },

  // ---- 2 --------------------------------------------------------------------------------------------------------
  knot: { dur: 16, samples: 6, async make(stage) {
    const [data, pl] = staged([{ at: [-4.2, 0], need: [1, 1, 0, 0, 0] }, { at: [4.2, 0], need: [1, 1, 0, 0, 0] }], [
      { from: [-15, 4], traits: [1, 0, 0, 0, 0], e: [[0, 1.6, Infinity, Infinity]] },
      { from: [15, 4], traits: [0, 1, 0, 0, 0], e: [[1, 1.9, Infinity, Infinity]] }]);
    const m = new Mission(stage, data, pl, { pads: false, mast: .5, k: 1.35 });
    const big = await get('/site/data/mission-150.json');
    const swarm = new Mission(stage, big, plan(big, 'ALNS2').robots, { size: 92, k: .92, glyphs: false, detail: 12, fade: 3, keep: .10, mast: .7 });
    stage.wet = .6; stage.reflectScale = 1;
    return {
      pose(t) {
        stage.time = t;
        const part = t < 10.4;
        m.root.visible = part; swarm.root.visible = !part;
        if (part) {
          const mt = t < 3.4 ? t : 3.4 + (t - 3.4) * 1.2 + Math.max(t - 3.4, 0) ** 2.15 * .42;
          stage.day = t < 3.4 ? .12 + t * .05 : (.29 + easeInOut((t - 3.4) / 8.2) * 3.62) % 1.2;
          look(stage, fly(t, [[0, [0, 1.5, 13, 0, 1.7, 0, 44]], [4.4, [0, 1.3, 12, 0, 2.4, 0, 46]], [10.4, [0, 1.0, 13.5, 0, 6.6, 0, 58]]]));
          stage.shadowRadius = 18; stage.fog = [60, .012]; stage.aperture = 0; stage.focus.set(0, 0, 0);
          m.update(mt, t);
        } else {
          stage.day = kf(t, [[10.4, .74], [16, .845]], x => x);
          look(stage, kf(t, [[10.4, [-20, 13, 46, -4, 0, 6, 46]], [16, [14, 30, 66, 2, 0, -2, 46]]], easeOut));
          stage.shadowRadius = 62; stage.fog = [120, .007];
          swarm.update(5 + (t - 10.4) * 1.5, t);
        }
      },
      hud(t, h) {
        h.scrim('bottom', LILAC, .6);
        if (t < 10.4) waits(stage, m, h, { size: 46 });
        h.say('Two jobs. Each needs both robots.', t, .4, 3.7, { x: W / 2, align: 'center' });
        h.say('Each robot waits for the other.', t, 3.9, 7.0, { x: W / 2, align: 'center' });
        h.say('Forever.', t, 7.2, 10.2, { x: W / 2, align: 'center', size: 104 });
        h.say('Now plan 150 robots and 500 jobs.', t, 10.9, 15.8, { x: W / 2, align: 'center' });
      } };
  } },

  // ---- 3 --------------------------------------------------------------------------------------------------------
  others: { dur: 19, samples: 7, async make(stage) {
    const d = await get('/site/data/mission-25.json'), res = await get('/site/data/results.json');
    const m = new Mission(stage, d, plan(d, 'RL').robots, { k: 1.1, mast: .5, fade: 2.5, keep: .12, sparks: 30 });
    const J = 28, s = m.site[J], spare = 14, seat = m.dock[spare][m.plan[spare].e.findIndex(e => e[0] === J)];
    const e = m.plan[spare].e.find(e => e[0] === J), waited = e[2] - e[1];
    // 300 test missions of the exact solver, six settings of fifty
    const cells = Object.values(res.ctas).flatMap((bits, b) => [...bits].map((v, i) => ({ on: v === '1', b,
      x: (b % 3 - 1) * 24.5 + (i % 10 - 4.5) * 2.16, z: (b < 3 ? -7.6 : 7.6) + (Math.floor(i / 10) - 2) * 2.16, at: 11.2 + ((i * 37 + b * 11) % 50) / 50 * 3.2 })));
    const grid = new THREE.Group(), mat = solid(stage);
    const disc = new Swarm(stage, new THREE.CylinderGeometry(.86, .9, .14, 24).translate(0, .07, 0), 300, mat), lamp = new Swarm(stage, new THREE.SphereGeometry(.42, 14, 10).translate(0, .62, 0), 300, mat), pool = new Pools(stage, 300);
    const pop = new Sparks(stage, cells.filter(c => c.on).map(c => [c.x, c.z, c.at, [lin('#ffd27a'), lin('#ff9d3c'), lin('#fff1cf')], 12]), { k: .9, life: 1.1 });
    grid.add(disc.mesh, lamp.mesh, pool.mesh, pop.mesh); stage.scene.add(grid);
    const gold = lin('#ffd27a'), dull = lin('#6e6a9c');
    return {
      pose(t) {
        const a = t < 10.6;
        stage.time = t; m.root.visible = a; grid.visible = !a;
        if (a) {
          stage.wet = .55; stage.day = kf(t, [[0, .17], [10.6, .25]], x => x);
          stage.shadowRadius = 20; stage.focus.set(s.x, 0, s.z); stage.fog = [60, .01]; stage.aperture = .02;
          look(stage, fly(t, [[0, [s.x - 8.6, 3.6, s.z + 5.6, s.x + 1.4, .9, s.z - .6, 40]], [6.8, [s.x - 5.6, 2.9, s.z + 8.2, s.x + .7, .95, s.z - .4, 42]], [8.0, [s.x - 4.4, 3.6, s.z + 8.4, s.x + .7, .8, s.z, 42]], [10.6, [s.x + .4, 7.8, s.z + 6.4, s.x + .7, 0, s.z + 1.3, 42]]]));
          m.update(kf(t, [[0, 24.2], [8.0, 30.3], [10.6, 31.9]], x => x), t);
        } else {
          stage.wet = .45; stage.day = kf(t, [[10.6, .93], [19, 1]], x => x); stage.aperture = 0;
          stage.shadowRadius = 60; stage.fog = [90, .008];
          look(stage, fly(t, [[10.6, [-15, 7, 29, -4, 0, 2, 46]], [16, [0, 27, 41, 0, 0, 1.2, 46]]]));
          cells.forEach((c, i) => {
            const u = c.on ? backOut(clamp((t - c.at) / .5)) : 0;
            disc.set(i, c.x, 0, c.z); disc.color(i, c.on && u > .1 ? gold : dull, c.on ? u * .25 : 0);
            lamp.set(i, c.x, 0, c.z, 0, c.on ? u : 0); lamp.color(i, gold, 1.0);
            pool.put(i, c.x, c.z, 3.4, gold, u * .26);
          });
          pop.u.uNow.value = t;
        }
      },
      hud(t, h) {
        if (t < 10.6) {
          h.scrim('bottom', LILAC, .62);
          waits(stage, m, h, { size: 56, color: INK });
          const a = smooth(8.5, 8.9, t);
          if (a > 0) { const [x, y] = stage.project(seat.x, .35, seat.z), [, y1] = stage.project(seat.x, 1.7, seat.z), c = h.c;
            c.save(); c.globalAlpha = a; c.strokeStyle = WAIT; c.lineWidth = 9; c.beginPath(); c.ellipse(x, y, 104, 100, 0, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * a); c.stroke(); c.restore();
            h.text(`waited ${f1(waited)}, not needed`, x, y1 - 30, 66, { align: 'center', w: 700, a, color: INK }); }
          h.say('A learned policy picks for one robot at a time.', t, .4, 4.2);
          h.say('Teams gather late,\nand some robots turn out to be spare.', t, 4.5, 10.4);
        } else {
          h.scrim('bottom', '6,8,40', .8, .36);
          const on = cells.filter(c => c.on && t > c.at + .2).length;
          h.text(on, W / 2 - 346, 196, 180, { align: 'right', w: 700, a: smooth(11, 11.5, t), color: '#ffd98a' });
          h.text(`of ${cells.length} planned in time`, W / 2 - 302, 196, 84, { a: smooth(11, 11.5, t) });
          h.say('An exact solver runs out of time on the rest.', t, 14.4, 18.8, { x: W / 2, align: 'center' });
        }
      } };
  } },

  // ---- 4 --------------------------------------------------------------------------------------------------------
  order: { dur: 18, samples: 6, async make(stage) {
    const d = await get('/site/data/mission-25.json'), best = plan(d, 'ALNS2').robots;
    const m = new Mission(stage, d, best, { k: 1.0, size: 40, keep: .75, fade: 1 });
    const rank = m.site.map((s, j) => j).sort((a, b) => m.site[a].st - m.site[b].st), pos = [], gap = 2.35;
    rank.forEach((j, i) => { pos[j] = (i - 24.5) * gap; });
    const from = m.site.map(s => [s.x, s.z]);
    const arcs = new Arcs(stage, best.flatMap((r, a) => r.e.slice(1).map((e, i) => [pos[r.e[i][0]], pos[e[0]], (a / 24 - .5) * .9, SKILL_COLORS[m.livery[d.robots[a]]]])));
    const [d2, p2] = staged([{ at: [0, 0], need: [1, 1, 0, 1, 0], dur: 4 }, { at: [13, -9], need: [1, 0, 0, 0, 0], dur: 9 }], [
      { from: [-9, 3], traits: [1, 1, 0, 0, 0], e: [[0, 1.0, 3.3, 9]] }, { from: [8, 7], traits: [1, 0, 0, 0, 0], e: [[0, .6, 1.9, 1.9], [1, 5.4, 5.4, 14]] },
      { from: [-4, -15], traits: [0, 0, 0, 1, 0], e: [[0, 3.3, 3.3, 9]] }]);
    p2[1].e[0][2] = 1.9;
    const small = new Mission(stage, d2, p2, { pads: false, k: 1.25, mast: .4 });
    small.site[0].st = 3.3; small.site[0].fi = 9;
    stage.wet = .5;
    return {
      pose(t) {
        stage.time = t;
        stage.day = kf(t, [[0, .22], [18, .42]], x => x);
        const a = t < 12.6;
        m.root.visible = a; arcs.mesh.visible = a && t > 5; small.root.visible = !a;
        if (a) {
          m.site.forEach((s, j) => {
            const i = (pos[j] / gap + 24.5) / 49, u = easeInOut((t - 2.2 - i * 1.5) / 1.6);
            s.x = mix(from[j][0], pos[j], u); s.z = mix(from[j][1], 0, u); s.y = Math.sin(Math.PI * u) * (3 + 2 * Math.sin(j * 7.1)); s.k = mix(1, .92, u); s.show = u > .5;
          });
          const st = m.site.map(s => [s.st, s.fi]);
          m.site.forEach(s => { s.st = s.fi = 1e9; });
          m.update(0, t);
          m.site.forEach((s, j) => { [s.st, s.fi] = st[j]; });
          m.trailU.uNow.value = 1e3; m.trailU.uKeep.value = .8 * (1 - smooth(1.6, 2.8, t));
          const away = 1 - smooth(1.8, 2.6, t); // robots and stations leave the picture before the line forms
          m.bodies.mesh.visible = m.blocks.every(b => { if (b) b.swarm.mesh.visible = away > .02; return true; }) && away > .02;
          m.root.children.filter(o => o.userData.pad).forEach(o => { o.visible = away > .02; });
          arcs.u.uFront.value = kf(t, [[5.0, -62], [10.0, 62]], x => x); arcs.u.uClock.value = t;
          look(stage, fly(t, [[0, [0, 36, 37, 0, 0, 3.4, 40]], [2.2, [0, 33, 36, 0, 0, 3.4, 40]], [5.3, [-52, 5.0, 14, -42, 2.6, 0, 42]], [9.4, [-38, 8.5, 30, -12, 4.6, 0, 44]], [12.6, [2, 15, 72, 0, 5, 0, 44]]])); // the wave of arcs runs away from the camera: arcs that sweep across the picture would flicker
          stage.shadowRadius = 62; stage.focus.set(0, 0, 0); stage.fog = [95, .008]; stage.aperture = 0;
        } else {
          stage.shadowRadius = 18; stage.fog = [60, .01]; stage.aperture = .02;
          look(stage, kf(t, [[12.6, [-5.6, 3.2, 8.6, .4, .8, 0, 38]], [18, [-1.8, 4.4, 9.2, .9, .6, -.6, 38]]], easeOut));
          small.update(t - 12.6, t);
        }
      },
      hud(t, h) {
        h.scrim('bottom', t < 12.6 ? '30,60,130' : LILAC, .55);
        h.say('A plan is one tangle of routes.', t, .3, 2.6);
        const free = { x: 624 }; // the line of jobs starts at the bottom left
        h.say('Put every job in one shared order.', t, 2.8, 6.4, free);
        h.say('Every robot follows it, left to right.\nNo two can wait for each other.', t, 6.7, 12.4, free);
        h.say('A team keeps only the robots it needs.', t, 12.9, 17.8);
        if (t > 13.2 && t < 15.4) { const p = small.P[1], pole = small.mast * clamp(t - 13.2, 0, 1.3) * (1 - smooth(14.5, 14.9, t)), [x, y] = stage.project(p.x, 1.38 + pole, p.z); h.text('spare', x, y, 60, { align: 'center', w: 700, color: INK, a: smooth(13.4, 13.8, t) * (1 - smooth(14.8, 15.3, t)) }); }
      } };
  } },

  // ---- 5 --------------------------------------------------------------------------------------------------------
  slot: { dur: 18, samples: 6, async make(stage, G) {
    const d = await get('/site/data/mission-25.json'), I = await get('/film/data/insertion.json');
    const mat = solid(stage), add = (g, n, o) => { const s = new Swarm(stage, g, n, mat, o); stage.scene.add(s.mesh); return s; };
    const L = 5, liv = liveries(d.species), n = I.slots.length, best = I.slots.findIndex(s => s.m <= I.base + 1e-6), x0 = -20, dx = 1.02, lane = i => -6.2 + i * 2.5, sx = i => x0 + .4 + i * .82, sz = -11.5, up = .42;
    const bars = [0, 1, 2, 3].map(() => add(box(.045), L)), score = add(box(.05), n), base = add(box(.02), 1, { shadow: false });
    const body = add(robotGeometry(24), L), blocks = SKILL_COLORS.map((_, q) => add(skillSolid(q, .118, .15, .1), L));
    const pane = new Pane(stage, 12.4, 3.2, '#ffe9b0', .34);
    const past = lin('#f4eee9'), job = lin('#ffb81c'), tail = lin('#3f7dff'), red = lin(WAIT), good = lin('#ffb81c'), poor = lin('#c9bfd8');
    const slotAt = t => kf(t, [[0, 0], [3.1, 0], [3.7, 3], [4.4, 3], [5.0, 9], [6.0, 9], [6.4, 14], [9.6, 49], [10.2, 49], [11.4, best]]);
    const pop = new Sparks(stage, [[sx(best), sz, 11.4, [lin('#ffd27a'), lin('#ff9d3c'), lin('#ffffff')], 40], ...[0, 1, 2, 3].map(i => [x0 + (I.slots[best].start + I.dur / 2) * dx, lane(i), 11.5, SKILL_COLORS, 22])], { k: 1.25, life: 1.3 });
    stage.scene.add(pop.mesh);
    stage.wet = .6; stage.reflectScale = 1;
    let now;
    return {
      pose(t) {
        stage.time = t; pop.u.uNow.value = t;
        stage.day = kf(t, [[0, .795], [11, .845], [18, .885]], x => x);
        stage.shadowRadius = 34; stage.focus.set(0, 0, 0); stage.fog = [70, .009];
        look(stage, fly(t, [[0, [-21, 4.0, 12, -9, .8, -3.4, 44]], [4.6, [-9, 7.6, 29, -1.6, 1.7, -3.4, 44]], [9.4, [-4, 9.2, 31, -1.0, 1.9, -3.4, 44]], [11.6, [-5, 6.2, 26, .2, 2.1, -3.6, 44]], [18, [-8, 4.8, 29, -1.0, 2.3, -3.6, 44]]]));
        const s = slotAt(t), a = Math.floor(s), u = smooth(.12, .88, s - a), A = I.slots[a], B = I.slots[Math.min(a + 1, n - 1)], intro = easeOut(t / 1.2);
        now = { i: Math.round(s), m: mix(A.m, B.m, u) };
        for (let i = 0; i < L; i++) {
          const p = A.team[i], q = B.team[i], g = clamp((p ? 1 - u : 0) + (q ? u : 0)) * intro, v = k => mix((p || q || [0, 0, 0])[k], (q || p || [0, 0, 0])[k], u);
          const arr = v(1), st = mix(A.start, B.start, u), len = [[0, arr, past, .02, .62], [arr, st - arr, red, .5, .95], [st, I.dur, job, .3, 1.25], [st + I.dur, v(2), tail, .12, .62]];
          len.forEach(([x, w, c, e, hh], k) => { bars[k].set(i, x0 + (x + w / 2) * dx, 0, lane(i), 0, g && w > .06 ? w * dx * .985 : 0, hh * g, 1.12); bars[k].color(i, c, e); });
          const r = u < .5 ? p : q, pop1 = g * (p?.[0] === q?.[0] ? 1 : Math.abs(1 - 2 * u) ** .5), tr = r ? d.species[d.robots[r[0]]].traits : [0, 0, 0, 0, 0], bx = x0 - 1.6, k = 1.7 * pop1;
          body.set(i, bx, 0, lane(i), Math.PI / 2, k); if (r) body.color(i, SKILL_COLORS[liv[d.robots[r[0]]]], .15);
          const spots = blockSpots(tr);
          blocks.forEach((w, qk) => { const b = spots.find(v => v[0] === qk); w.set(i, b ? bx + b[2] * k : 0, b ? .475 * k : -9, b ? lane(i) - b[1] * k : 0, Math.PI / 2, b ? k : 0); w.color(i, SKILL_COLORS[qk], .2); });
        }
        const seen = t < 9.6 ? s : 99, fin = smooth(11.2, 11.8, t);
        I.slots.forEach((sl, i) => {
          const g = backOut(clamp((seen - i + .4) / .9)), hh = .3 + (sl.m - I.base) * up, hit = sl.m <= I.base + 1e-6;
          score.set(i, sx(i), 0, sz, 0, .64, hh * g, .95);
          const cur = Math.exp(-((i - s) ** 2) * 3);
          score.color(i, (hit ? good : poor).clone().lerp(red, hit ? 0 : clamp((sl.m - I.base) / 13) * .9).lerp(lin('#ffffff'), cur * .5), .38 + cur * .5 + (hit ? .3 + .5 * fin : 0));
        });
        base.set(0, sx(24.5), 0, sz, 0, 50 * .82 + .5, .05, 1.35); base.color(0, lin('#efe8e2'), 0);
        pane.set(x0 + I.base * dx, -1.2, smooth(.8, 1.8, t));
      },
      hud(t, h) {
        h.scrim('bottom', '34,14,72', .7, .36);
        const lab = (s, x, y, z, a, o = {}) => { const [px, py] = stage.project(x, y, z); h.text(s, px, py, 54, { align: 'center', w: 700, a, ...o }); };
        const a = smooth(.9, 1.3, t) * (1 - smooth(3.0, 3.3, t)), s = I.slots[Math.min(now.i, 49)]; // gone before the scores rise behind them
        const wall = [x0 + I.base * dx + 1.5, 3.6, 5.0]; lab(`finish ${f1(I.base)}`, ...wall, smooth(4.0, 4.5, t));
        if (a > 0) { lab('new job', x0 + (s.start + I.dur / 2) * dx + 1.6, 1.75, lane(0) - .6, a); lab('rest of each route', x0 + (s.start + I.dur + 9) * dx, 1.1, lane(0) - .8, a); }
        if (t > 4.4) { const over = now.m - I.base, ok = over <= .05, [px, py] = stage.project(sx(slotAt(t)), .8 + over * up, sz), [wx, wy] = stage.project(...wall), near = 1 - smooth(200, 290, Math.abs(px - wx)); // above the label of the wall when it passes
          const flag = smooth(11.4, 12, t), top = mix(py, Math.min(py, wy - 60), near) - 104 * flag, foot = stage.project(sx(best), .4, sz)[1]; // at rest on a pole, clear of the bars
          h.c.fillStyle = `rgba(255,224,138,${flag})`; h.c.fillRect(px - 2, top + 18, 4, foot - top - 18);
          h.text(ok ? 'fits' : `+${f1(over)}`, px, top, 54, { align: 'center', w: 700, a: smooth(4.9, 5.3, t), color: ok ? '#ffe08a' : '#fff' }); }
        h.say('Where should a new job go? Try every slot.', t, .4, 5.0);
        h.say('Add up one line per robot in the team.\nPast the wall, the mission ends later.', t, 5.3, 10.8);
        h.say('No replay of the mission,\nand exactly the simulator’s answer.', t, 11.3, 17.8);
      } };
  } },

  // ---- 6 --------------------------------------------------------------------------------------------------------
  search: { dur: 22, samples: 6, async make(stage, G) {
    const d = await get('/site/data/mission-25.json'), S = await get('/film/data/search.json'), liv = liveries(d.species);
    const sc = new Schedule(stage, { robots: d.robots, livery: liv, x0: -18.5, dx: 1.05, dz: .86 });
    const a0 = sc.seats(S.start), a1 = sc.seats(S.first[1].trial, a0), a2 = sc.seats(S.first[2].trial, a1), a3 = sc.seats(S.first[3].trial, a2);
    const run = []; let prev = a2; for (const c of S.current) run.push(prev = sc.seats(c, prev));
    const last = sc.seats(S.best[S.best.length - 1], prev); run.push(last);
    const pane = new Pane(stage, 24, 2.6, '#fff3d0', .32), it0 = 10.4, it1 = 17.4, N = S.iterations;
    const itAt = t => N * clamp((t - it0) / (it1 - it0)) ** 1.6;
    const bestAt = it => { let m = Math.min(S.start.m, S.first[1].trial.m); for (const b of S.best) if (b.it <= it) m = b.m; return m; };
    const rivals = [['RL', 'RL policy', WAIT], ['CPSAT', 'CP-LNS', '#ff8a1c']].map(([k, name, c]) => { const m = plan(d, k).makespan, p = new Pane(stage, 24, 1.5, c, .22); return { m, name, p, c }; });
    const cut = [21, 34, 49], bad = [3, 14, 32, 47], cp = rivals[1].m;
    let cross = it0; while (bestAt(itAt(cross)) > cp) cross += .02;
    const pop = new Sparks(stage, Array.from({ length: 13 }, (_, i) => [sc.x(cp), (i - 6) * 1.8, cross + i * .02, [lin('#ffd27a'), lin('#ff9d3c'), lin('#fff1cf')], 16]), { k: 1.4, life: 1.4 });
    stage.scene.add(pop.mesh);
    stage.wet = .4;
    let wall = S.start.m;
    return {
      pose(t) {
        stage.time = t;
        pop.u.uNow.value = t;
        stage.day = kf(t, [[0, .58], [10, .66], [22, .782]], x => x);
        stage.shadowRadius = 34; stage.focus.set(1, 0, 0); stage.fog = [80, .009];
        look(stage, fly(t, [[0, [-17, 9, 19, -5, 0, 0, 44]], [3, [-4, 17, 26, .5, 0, 1.6, 44]], [10, [3, 19, 27, 2.2, 0, 1.8, 44]], [cross, [11, 14, 28, 4.2, 0, 1.2, 44]], [22, [20, 6.6, 25, 6.4, 1.2, -1, 44]]]));
        const lift = (t0, set) => j => set.includes(j) ? 2.9 * smooth(t0, t0 + .7, t) * (1 - smooth(t0 + 1.5, t0 + 2.2, t)) : 0;
        const glow = (t0, set) => j => set.includes(j) ? smooth(t0, t0 + .4, t) * (1 - smooth(t0 + 2.4, t0 + 3, t)) : 0;
        if (t < 6.3) {
          sc.draw(a0, a1, easeInOut((t - 4.0) / .9), { up: lift(3.0, cut), gold: glow(3.0, cut), grow: s => easeOut((t - .2 - s * .045) / .7) });
          wall = mix(S.start.m, S.first[1].trial.m, smooth(4.8, 5.4, t));
        } else if (t < 6.6) { sc.draw(a1, a2, easeInOut((t - 6.3) / .3)); wall = S.first[1].trial.m; }
        else if (t < 10.4) { // a step that makes the plan longer is undone
          const back = easeInOut((t - 9.4) / .7);
          sc.draw(back > 0 ? a3 : a2, back > 0 ? a2 : a3, back > 0 ? back : easeInOut((t - 7.6) / .9), { up: lift(6.6, bad), gold: glow(6.6, bad) });
          wall = S.first[2].trial.m;
        } else {
          const f = itAt(t) / 393, i = Math.min(Math.floor(f), run.length - 2);
          sc.draw(run[i], run[i + 1], t > it1 ? smooth(it1, it1 + .4, t) * (i === run.length - 2) : smooth(0, 1, f - i));
          if (t > it1 + .4) sc.draw(last, last, 1);
          wall = bestAt(itAt(t));
        }
        pane.set(sc.x(wall), 0, smooth(1.4, 2.2, t));
        rivals.forEach((r, i) => r.p.set(sc.x(r.m), 0, smooth(11 + i * .3, 11.8 + i * .3, t)));
      },
      hud(t, h) {
        h.scrim('bottom', '70,24,70', .62, .36); h.scrim('top', '90,30,80', .5, .3);
        const at = (m, y) => stage.project(sc.x(m), y, -12.6), a = smooth(1.8, 2.4, t), [px, py] = at(wall, 3.1);
        h.text(f1(wall), px, py - 8, 96, { align: 'center', w: 700, a, color: t > cross ? '#ffe08a' : '#fff' });
        rivals.forEach((r, i) => { const [x, y] = at(r.m, 1.8), q = smooth(11.2 + i * .3, 11.8 + i * .3, t); h.text(`${r.name} ${f1(r.m)}`, x + (i ? 26 : 0), y - 6, 48, { align: i ? 'left' : 'center', w: 700, a: i ? q * smooth(cross - .4, cross + .4, t) : q * (1 - smooth(cross - .4, cross, t)) }); });
        const ok = smooth(5.0, 5.4, t) * (1 - smooth(6.0, 6.3, t)), no = smooth(8.5, 8.9, t) * (1 - smooth(9.9, 10.2, t));
        h.text('shorter: keep it', 96, 170, 84, { w: 700, a: ok, color: '#ffe08a' });
        h.text('longer: undo it', 96, 170, 84, { w: 700, a: no });
        h.say('Start from a quick plan.', t, .4, 2.8);
        h.say('Take a few jobs out. Put them back better.', t, 3.0, 10.2);
        if (t > 10.4) { const b = smooth(10.5, 11, t), w = h.text(Math.round(itAt(t)).toLocaleString('en-US'), 96, 186, 140, { w: 700, a: b }); h.text('steps', 96 + w + 22, 186, 60, { a: b }); }
        h.say('Two seconds of search on one core,\nslowed down to watch.', t, 10.7, cross + .6);
        h.say(`Past what every rival reaches\nwith eight cores and ${Math.round(d.budget_s)} seconds.`, t, cross + .9, 21.8);
      } };
  } },

  // ---- 7 --------------------------------------------------------------------------------------------------------
  race25: { dur: 29, samples: 6, async make(stage, G) {
    const d = await get('/site/data/mission-25.json'), A = plan(d, 'ALNS2'), B = plan(d, 'RL'), off = 22.6, S = 37;
    const o = { size: S, k: 1.2, mast: .72, fade: 3.2, keep: .10, sparkLife: 2.2 }, a = new Mission(stage, d, A.robots, { ...o, ox: -off }), b = new Mission(stage, d, B.robots, { ...o, ox: off });
    const num = [[A, -26, '#ffc64a'], [B, 26, '#e9dcff']].map(([m, x, color]) => ({ m, x, w: new Letters(stage, G, f1(m.makespan), 19, { color }) }));
    const t1 = 23.6, clock = t => kf(t, [[0, 0], [1.6, 0], [t1, B.makespan + .05], [29, B.makespan + .05]], x => x), when = c => 1.6 + c / (B.makespan + .05) * (t1 - 1.6);
    const home = when(A.makespan), p = a.site[24], q = b.site[7];
    const fire = new Fireworks(stage, [...show(home + .5, t1 - .4, 13, -off, -28, 38, 16, 8.5), ...show(t1 + .8, 28.4, 18, -off - 3, -40, 50, 23, 12)]);
    stage.wet = .5;
    let c;
    return {
      pose(t) {
        c = clock(t); stage.time = t;
        stage.day = kf(c, [[0, .05], [10, .30], [20, .60], [A.makespan, .812], [33, .90], [B.makespan, 1]], x => x);
        stage.shadowRadius = 50; stage.focus.set(0, 0, 0); stage.fog = [100, .007];
        look(stage, fly(t, [[0, [0, 9, 57, 0, 2.6, 0, 44]], [2.6, [0, 36, 48, 0, 0, 3.0, 46]], [4.6, [0, 36, 47, 0, 0, 3.0, 46]], [6.9, [p.x - 5.2, 4.6, p.z + 9.4, p.x, .7, p.z, 42]], [8.7, [p.x + .6, 4.0, p.z + 9.6, p.x + .2, .8, p.z, 42]],
          [10.1, [q.x + 4.8, 3.9, q.z + 9.2, q.x, 1.3, q.z - .4, 44]], [12.0, [q.x - 1.0, 4.4, q.z + 10, q.x, 1.2, q.z - .4, 44]], [14.6, [0, 36, 47, 0, 0, 3.0, 46]], [16.6, [0, 31, 50, 0, 0, 2.6, 46]],
          [home + .4, [-2, 14, 58, -1, 3.4, -4, 46]], [t1 - 1.0, [4, 11, 58, 2, 4, -6, 46]], [t1 + 1.4, [0, 8, 62, 0, 7.4, -10, 46]], [29, [0, 6.8, 58, 0, 7.8, -10, 46]]]));
        a.update(Math.min(c, 60), t); b.update(c, t); fire.update(t);
        num.forEach(({ m, x, w }) => w.set(x, -25, m === A ? backOut((t - home - .2) / 1.1) : backOut((t - t1 - .1) / 1.0), 0, stage.night));
      },
      hud(t, h) {
        const close = smooth(5.2, 6.2, t) * (1 - smooth(12.6, 13.6, t)), side = smooth(8.9, 9.7, t), end = smooth(t1 - .2, t1 + .5, t);
        h.scrim('top', LILAC, .45, .30); h.scrim('bottom', LILAC, .5, .28);
        const in1 = smooth(1.0, 1.6, t), sa = a.stats(Math.min(c, 60)), sb = b.stats(c);
        h.text(f1(Math.min(c, B.makespan)), W / 2, 168, 160, { align: 'center', w: 700, a: in1 * (1 - end) });
        [['ALNS (ours)', sa, A, -1], ['RL policy', sb, B, 1]].forEach(([name, s, m, k]) => {
          const x = W / 2 + k * 530, a = in1 * (1 - .72 * close * (k < 0 ? side : 1 - side)), done = c >= m.makespan;
          h.text(name, x, 116, 82, { align: 'center', w: 700, a });
          h.text(done ? 'all home' : `${s.done} of 50 jobs`, x, 186, 58, { align: 'center', a, color: done ? '#ffe08a' : '#fff' });
          h.text(f1(s.waited), x, H - 86, 96, { align: 'center', w: 700, a: a * (1 - end), color: '#ffc9c4' });
          h.text('spent waiting', x, H - 34, 50, { align: 'center', a: a * (1 - end), color: '#ffe1dc' });
        });
        h.say('Same robots.\nSame jobs.', t, 1.6, 5.0, { x: W / 2, y: H - 60, align: 'center', size: 72 });
        h.say(`Home ${Math.round((1 - A.makespan / B.makespan) * 100)}% sooner,\nwith about a third of the waiting.`, t, t1 + 1.0, 28.9, { x: W / 2, y: H - 64, align: 'center', size: 84 });
      } };
  } },

  // ---- 8 --------------------------------------------------------------------------------------------------------
  race150: { dur: 23, samples: 6, async make(stage, G) {
    const d = await get('/site/data/mission-150.json'), keys = ['ALNS2', 'CPSAT', 'RL'], S = 42, gap = 45.5;
    const o = { size: S, k: .62, mast: .5, fade: 4, keep: .17, glyphs: false, detail: 12, sparks: 7, sparkLife: 2.2 };
    const T = keys.map((k, i) => { const m = plan(d, k), x = (i - 1) * gap; return { m, x, w: new Mission(stage, d, m.robots, { ...o, ox: x }), n: new Letters(stage, G, f1(m.makespan), 18, { color: ['#ffc64a', '#ffe9d6', '#e9dcff'][i] }) }; });
    const end = T[2].m.makespan, t1 = 18, clock = t => kf(t, [[0, 0], [.6, 0], [t1, end + .05], [23, end + .05]], x => x), when = c => .6 + c / (end + .05) * (t1 - .6);
    const home = when(T[0].m.makespan), fire = new Fireworks(stage, [...show(home + .4, t1 - .2, 12, -gap, -32, 42, 17, 9), ...show(t1 + .7, 22.6, 17, -gap + 3, -44, 52, 25, 13)]);
    stage.wet = .45; T.forEach(({ w }) => { w.trailU.uWide.value = .30; });
    let c;
    return {
      pose(t) {
        c = clock(t); stage.time = t;
        stage.day = kf(c, [[0, .745], [8, .805], [14, .87], [21, .93], [T[0].m.makespan, .975], [end, 1]], x => x);
        stage.shadowRadius = 74; stage.fog = [130, .006]; stage.focus.set(0, 0, 0);
        look(stage, fly(t, [[0, [-62, 2.4, 25, -54, .7, 12, 46]], [4.4, [-45, 5.4, 15, -30, .6, -4, 48]], [7.2, [0, 44, 72, 0, 0, 1.0, 50]], [9.2, [0, 39, 74, 0, 0, 0, 50]], [10.9, [59, 6.5, 19, 47, .6, 2, 48]], [12.0, [55, 7.0, 21, 45, .6, 2, 48]],
          [home + .5, [-3, 25, 80, -2, 3, -4, 50]], [t1 - 1, [3, 17, 80, 1, 4, -6, 50]], [t1 + 1.3, [0, 9, 74, 0, 8.2, -12, 50]], [23, [0, 7.6, 70, 0, 8.6, -12, 50]]]));
        T.forEach(({ m, x, w, n }, i) => { w.update(c, t); n.set((i - 1) * 46, -27, i === 2 ? backOut((t - t1 - .1) / 1) : backOut((t - when(m.makespan) - .2) / 1.1), 0, stage.night); });
        fire.update(t);
      },
      hud(t, h) {
        h.scrim('top', LILAC, .48, .3); h.scrim('bottom', LILAC, .5, .28);
        const a = smooth(5.6, 6.4, t), close = smooth(9.6, 10.3, t) * (1 - smooth(12.4, 13.2, t));
        T.forEach(({ m, w }, i) => { const x = W / 2 + (i - 1) * 600, s = w.stats(c), done = c >= m.makespan, b = a * (i < 2 ? 1 - .72 * close : 1);
          h.text(['ALNS (ours)', 'CP-LNS', 'RL policy'][i], x, 112, 78, { align: 'center', w: 700, a: b });
          h.text(done ? 'all home' : `${s.done} of 500 jobs`, x, 180, 56, { align: 'center', a: b, color: done ? '#ffe08a' : '#fff' }); });
        h.say('150 robots, 500 jobs.', t, .4, 5.2);
        h.say('Three plans for the same mission.', t, 5.8, 9.6, { x: W / 2, align: 'center' });
        h.say(`${Math.round((1 - T[0].m.makespan / T[1].m.makespan) * 100)}% sooner than CP-LNS,\n${Math.round((1 - T[0].m.makespan / end) * 100)}% sooner than the learned policy.`, t, t1 + 1, 22.9, { x: W / 2, y: H - 64, align: 'center', size: 80 });
      } };
  } },

  // ---- 9 --------------------------------------------------------------------------------------------------------
  results: { dur: 18, samples: 6, async make(stage, G) {
    const R = await get('/site/data/results.json'), rivals = [['CPSAT', 'CP-LNS'], ['PCPSAT', 'Parallel CP-LNS'], ['CPFULL', 'CP-SAT full model'], ['CONSTRUCT', 'Greedy restarts'], ['RL', 'RL policy']];
    const hue = ['#1c63ff', '#10c6ea', '#0bb36a', '#ffb400', '#ff4f7a'].map(lin), mat = solid(stage), n = R.settings.length;
    const col = new Swarm(stage, box(.05), n * 5, mat), foot = new Swarm(stage, box(.02), n * 5, mat, { shadow: false }), pool = new Pools(stage, n * 5);
    stage.scene.add(col.mesh, foot.mesh, pool.mesh);
    const gain = (k, i, r) => (1 - R[k][R.settings[i].id][rivals[r][0]].ratio) * 100, X = i => (i - 3.5) * 4.6, Z = r => (2 - r) * 3.7, Hh = .42;
    const fire = new Fireworks(stage, show(4.9, 10.4, 17, 20, -46, 50, 17, 10));
    stage.wet = .55; stage.reflectScale = 1;
    let mixv = 0;
    return {
      pose(t) {
        stage.time = t; fire.update(t);
        stage.day = t < 11 ? kf(t, [[0, .97], [11, 1.12]], x => x) : kf(t, [[11, 1.12], [13, 1.2]], x => x);
        if (t >= 13) stage.day = kf(t, [[13, 0], [18, .085]], x => x);
        stage.shadowRadius = 34; stage.fog = [80, .009];
        look(stage, fly(t, [[0, [-24, 4.4, 24, -6, 3.6, 0, 48]], [5.0, [-10, 12, 36, -1.4, 5.0, 0, 48]], [10.4, [5, 12.4, 37, -.8, 5.0, 0, 48]], [18, [8, 9.4, 37, -.6, 5.2, 0, 48]]]));
        mixv = easeInOut((t - 10.8) / 1.6);
        for (let i = 0; i < n; i++) for (let r = 0; r < 5; r++) {
          const q = i * 5 + r, g = backOut(clamp((t - .5 - i * .28 - r * .34) / .8)), v = mix(gain('equal', i, r), gain('onecore', i, r), mixv);
          col.set(q, X(i), 0, Z(r), 0, 2.0, Math.max(v, .12) * Hh * g, 2.0); col.color(q, hue[r], .30 + stage.night * .25);
          foot.set(q, X(i), 0, Z(r), 0, 2.7, .07, 2.7); foot.color(q, lin('#e9e2ee'), 0); pool.put(q, X(i), Z(r), 4.6, hue[r], stage.night * .22 * g);
        }
      },
      hud(t, h) {
        h.scrim('bottom', '20,12,60', .75, .34);
        for (let i = 0; i < n; i++) for (const r of [0, 1, 2, 3, 4]) {
          const v = mix(gain('equal', i, r), gain('onecore', i, r), mixv), a = smooth(0, .4, t - 1.1 - i * .28 - r * .34) * (r === 4 || r === 0 ? 1 : 0), [x, y] = stage.project(X(i), Math.max(v, .1) * Hh + .45, Z(r));
          if (a) h.text(`${Math.round(v)}%`, x, y, r === 4 ? 46 : 42, { align: 'center', w: 700, a });
        }
        rivals.slice().reverse().forEach(([, name], i) => { const a = smooth(3.0 + i * .12, 3.5 + i * .12, t), y = 116 + i * 62, r = 4 - i; // back row first
          h.c.save(); h.c.globalAlpha = a; h.c.fillStyle = '#' + hue[r].getHexString(); h.c.fillRect(96, y - 34, 36, 36); h.c.restore(); h.text(name, 150, y, 48, { a }); });
        h.say('How much shorter are our plans?', t, .4, 4.2);
        h.say('8 settings, 400 test missions.\nShorter than every rival in all 8.', t, 4.5, 10.6);
        h.say('Cut to one core and two seconds,\nit still beats them all in 7 of 8.', t, 11.2, 17.8);
      } };
  } },

  // ---- opening loop of the page: no text; the last second is dissolved into the first by the encoder ------------
  hero: { dur: 15, samples: 8, async make(stage) {
    const d = await get('/site/data/mission-150.json'), m = new Mission(stage, d, plan(d, 'ALNS2').robots, { size: 96, k: 1.3, detail: 20, mast: .8, fade: 3.4, keep: .10, sparks: 10 });
    stage.wet = .72; stage.reflectScale = 1;
    return {
      pose(t) {
        const u = t / 15; stage.time = t;
        stage.day = mix(.715, .835, u); stage.shadowRadius = 60; stage.fog = [90, .0075]; stage.aperture = .02;
        const f = mix(.93, 1.24, u), v = easeInOut(u * .5 + .0) * 2, x = mix(58, 48, v), z = mix(13.5, 6, v); // follow a fleet out of its station; the sun stays right of centre
        look(stage, [x, mix(2.7, 4.4, u), z, x - Math.sin(f) * 40, 1.7, z - Math.cos(f) * 40, 42], .13);
        m.update(-.3 + u * 6.6, t);
      },
      hud() {} };
  } },
};

// ---- host ----------------------------------------------------------------------------------------------------------
const out = document.getElementById('out'), ctx = out.getContext('2d');
let S, F, hud, film;
window.film = {
  names: Object.keys(FILMS),
  get stage() { return S; },
  async init(name, { width = W, samples } = {}) {
    await document.fonts.load('600 40px Jost'); await document.fonts.load('700 40px Jost');
    const G = await get('/film/data/glyphs.json');
    film = FILMS[name];
    const gl = document.createElement('canvas');
    out.width = width; out.height = Math.round(width * H / W);
    S = new Stage(gl, { film: true, samples: samples || film.samples });
    S.size(out.width, out.height);
    F = await film.make(S, G);
    hud = new Hud(ctx);
    const project = S.project.bind(S); // the text is laid out at 1920 x 1080 whatever the output size
    S.project = (...p) => { const [x, y, z] = project(...p); return [x * W / out.width, y * W / out.width, z]; };
    return Math.round(film.dur * FPS);
  },
  frame(i, type = 'image/jpeg', q = .96) {
    const t = i / FPS;
    F.pose(t); S._light(0, 0); // light that depends on the time of day is right from the first sub-frame
    S.render(dt => F.pose(t + dt), .5 / FPS);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(S.r.domElement, 0, 0);
    ctx.setTransform(out.width / W, 0, 0, out.width / W, 0, 0);
    hud.ink = '#fff';
    F.hud(t, hud);
    return out.toDataURL(type, q);
  },
};
window.ready = true;
