// Tools of the films: captions, keyframes, small staged missions, solid text, arcs and the schedule in blocks.
import * as THREE from 'three';
import { Swarm, spread, solid, merge, lin, clamp, mix, smooth, easeInOut, easeOut, SKILLS, WAIT } from 'engine';
import { SKILL_COLORS } from 'mission';

export const W = 1920, H = 1080, FPS = 30;
export const INK = '#1d1440';

/** Keyframes [[time, value | [values]], ...], eased per segment. */
export function kf(t, ks, e = easeInOut) {
  if (t <= ks[0][0]) return ks[0][1];
  for (let i = 1; i < ks.length; i++) if (t < ks[i][0]) {
    const [a, p] = ks[i - 1], [b, q] = ks[i], u = e((t - a) / (b - a));
    return Array.isArray(p) ? p.map((v, k) => mix(v, q[k], u)) : mix(p, q, u);
  }
  return ks[ks.length - 1][1];
}
/** Camera flight through [[time, [values]], ...]: a monotone cubic, so the camera glides through its marks and never overshoots. */
export function fly(t, ks) {
  const n = ks.length, h = j => ks[j + 1][0] - ks[j][0], d = (j, c) => (ks[j + 1][1][c] - ks[j][1][c]) / h(j);
  if (t <= ks[0][0]) return ks[0][1];
  if (t >= ks[n - 1][0]) return ks[n - 1][1];
  let i = 1; while (t >= ks[i][0]) i++;
  const slope = (j, c) => {
    if (j === 0) return d(0, c);
    if (j === n - 1) return d(n - 2, c) * .4;
    const a = d(j - 1, c), b = d(j, c), w = 2 * h(j) + h(j - 1), v = h(j) + 2 * h(j - 1);
    return a * b <= 0 ? 0 : (w + v) / (w / a + v / b);
  };
  const H = h(i - 1), u = (t - ks[i - 1][0]) / H, u2 = u * u, u3 = u2 * u;
  return ks[i][1].map((q, c) => (2 * u3 - 3 * u2 + 1) * ks[i - 1][1][c] + (u3 - 2 * u2 + u) * slope(i - 1, c) * H + (3 * u2 - 2 * u3) * q + (u3 - u2) * slope(i, c) * H);
}
/** Camera from [x, y, z, look x, y, z, fov]. */
export function look(stage, v, shift = 0) {
  stage.cam.pos.set(v[0], v[1], v[2]); stage.cam.at.set(v[3], v[4], v[5]); stage.cam.fov = v[6]; stage.cam.shift = shift;
}

export class Hud {
  constructor(ctx) { this.c = ctx; this.ink = '#fff'; }
  font(size, w = 600) { this.c.font = `${w} ${size}px Jost`; }
  /** Text with digits on a fixed pitch. */
  text(s, x, y, size, { w = 600, a = 1, align = 'left', color = this.ink, shade = true, mono = /\d/.test(s) } = {}) {
    const c = this.c; s = String(s);
    if (a <= 0) return 0;
    this.font(size, w);
    const dig = c.measureText('0').width, wide = ch => ch >= '0' && ch <= '9' ? dig : c.measureText(ch).width;
    const total = mono ? [...s].reduce((p, ch) => p + wide(ch), 0) : c.measureText(s).width;
    let px = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
    c.save();
    c.globalAlpha = a; c.fillStyle = color; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    if (shade && color !== INK) { c.shadowColor = 'rgba(20,8,50,.45)'; c.shadowBlur = size * .28; c.shadowOffsetY = size * .03; }
    if (mono) for (const ch of s) { const k = wide(ch); c.fillText(ch, px + (k - c.measureText(ch).width) / 2, y); px += k; } else c.fillText(s, px, y);
    c.restore();
    return total;
  }
  /** A line that rises in word by word at t0 and leaves at t1. */
  say(s, t, t0, t1, { x = 96, y = H - 92, size = 78, align = 'left', color = this.ink, w = 600 } = {}) {
    if (t < t0 || t > t1) return;
    const lines = s.split('\n'), out = smooth(t1 - .35, t1, t);
    let n = 0;
    lines.forEach((line, l) => {
      this.font(size, w);
      const words = line.split(' '), space = this.c.measureText(' ').width, total = this.c.measureText(line).width;
      let px = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
      const py = y - (lines.length - 1 - l) * size * 1.12;
      for (const word of words) {
        const u = easeOut((t - t0 - n++ * .055) / .5);
        this.text(word, px, py + (1 - u) * size * .55 - out * size * .25, size, { a: u * (1 - out), color, w, mono: false });
        this.font(size, w);
        px += this.c.measureText(word).width + space;
      }
    });
  }
  /** Darken (or lighten) one edge of the frame so that text on it stays readable. */
  scrim(edge, color, a, depth = .42) {
    const c = this.c, g = edge === 'top' ? c.createLinearGradient(0, 0, 0, H * depth) : c.createLinearGradient(0, H, 0, H * (1 - depth));
    g.addColorStop(0, `rgba(${color},${a})`); g.addColorStop(1, `rgba(${color},0)`);
    c.fillStyle = g; c.fillRect(0, edge === 'top' ? 0 : H * (1 - depth), W, H * depth);
  }
}

/** A staged mission in world units: tasks {at, need, dur}, robots {from, traits, e: [[task, arrive, start, finish]], t0, r}. */
export function staged(tasks, robots, S = 40) {
  const n = ([x, z]) => [x / S + .5, .5 - z / S];
  return [{ tasks: tasks.map(t => [...n(t.at), t.dur ?? 1, t.need]), species: robots.map(r => ({ depot: n(r.from), traits: r.traits })), robots: robots.map((_, i) => i) },
    robots.map(r => ({ e: r.e, r: r.r ?? 999, t0: r.t0 }))];
}

export const box = (r = .06) => {
  const s = new THREE.Shape([[-.5 + r, -.5], [.5 - r, -.5], [.5, -.5 + r], [.5, .5 - r], [.5 - r, .5], [-.5 + r, .5], [-.5, .5 - r], [-.5, -.5 + r]].map(p => new THREE.Vector2(...p)));
  return new THREE.ExtrudeGeometry(s, { depth: 1 - 2 * r, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelOffset: -r, bevelSegments: 1 })
    .translate(0, 0, r).rotateX(-Math.PI / 2); // 1 x 1 x 1, standing on y = 0
};

/** Solid lettering standing on the ground, centred on x. */
export function lettering(glyphs, s, size, depth) {
  const shapes = []; let x = 0;
  const path = [...s].map(ch => { const g = glyphs[ch], at = x; x += g.w; return [g, at]; });
  for (const [g, at] of path) {
    const p = new THREE.ShapePath(), o = at - x / 2;
    for (const [k, ...v] of g.d) {
      if (k === 'M') p.moveTo(v[0] + o, v[1]); if (k === 'L') p.lineTo(v[0] + o, v[1]);
      if (k === 'Q') p.quadraticCurveTo(v[0] + o, v[1], v[2] + o, v[3]);
      if (k === 'C') p.bezierCurveTo(v[0] + o, v[1], v[2] + o, v[3], v[4] + o, v[5]);
    }
    for (const q of p.subPaths) q.autoClose = true;
    shapes.push(...p.toShapes(true));
  }
  return new THREE.ExtrudeGeometry(shapes, { depth: depth / size, bevelEnabled: true, bevelSize: .008, bevelThickness: .012, bevelSegments: 1, curveSegments: 8 }).scale(size, size, size);
}
export class Letters {
  constructor(stage, glyphs, s, size, { color = '#fff4e2', depth = size * .16, glow = .12, lit = .30 } = {}) {
    this.swarm = new Swarm(stage, lettering(glyphs, s, size, depth), 1, solid(stage));
    Object.assign(this, { color: lin(color), glow, lit, size });
    stage.scene.add(this.swarm.mesh);
  }
  set(x, z, up, ry = 0, night = 0) { // up: 0 below ground, 1 standing
    this.swarm.mesh.visible = up > .001;
    this.swarm.set(0, x, 0, z, ry, 1, up, 1); // grows, so that nothing under the ground shows in the mirror
    this.swarm.color(0, this.color, this.glow + night * this.lit);
  }
}

/** Arcs between places on a line, revealed from left to right. */
export class Arcs {
  constructor(stage, list) { // [x0, x1, z, colour]
    const seg = 28, pos = [], idx = [];
    for (let i = 0; i <= seg; i++) { pos.push(i / seg, -1, 0, i / seg, 1, 0); if (i < seg) idx.push(2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3); }
    const strip = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setIndex(idx);
    const g = spread(strip, { iX: [3, list.flatMap(l => [l[0], l[1], l[2]])], iC: [3, list.flatMap(l => l[3].toArray())] });
    this.u = { uFront: { value: -99 }, uClock: { value: 0 }, uDim: { value: 1 }, uThick: { value: .085 } };
    this.mesh = new THREE.Mesh(g, stage.mat(/* glsl */`
      in vec3 iX, iC; uniform float uThick; out vec3 vC, vW; out float vU, vV, vL;
      void main(){ float a = position.x * 3.14159265, dx = iX.y - iX.x, hgt = pow(dx, .82) * .62 + .3;
        vec2 c = vec2(mix(iX.x, iX.y, .5 - .5 * cos(a)), .35 + sin(a) * hgt), d = normalize(vec2(.5 * sin(a) * dx, cos(a) * hgt) + 1e-4);
        c += vec2(-d.y, d.x) * position.y * uThick; vC = iC; vU = position.x; vV = position.y; vL = dx; vW = vec3(c, iX.z);
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`, /* glsl */`
      precision highp float; in vec3 vC, vW; in float vU, vV, vL; out vec4 o; uniform float uFront, uClock, uDim, uNight; uniform vec3 uAmbSky, uSunCol;
      void main(){ if (vW.x > uFront) discard; float hot = exp(-(uFront - vW.x) * .55);
        float run = fract(uClock * .32 + vW.x * .0 + vC.r * 3. + vL * .37), d = abs(vU - run), p = exp(-d * d * 900.);
        vec3 c = vC * (uAmbSky + uSunCol * .55) * .9 + vC * .25 + mix(vC, vec3(1.), .55) * (hot * 1.3 + p * 1.1);
        o = vec4(c, uDim * (.86 + .14 * p)); }`, this.u, { transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    this.mesh.frustumCulled = false; this.mesh.layers.enable(2); this.mesh.renderOrder = 2;
    stage.scene.add(this.mesh);
  }
}

/** A plan as blocks on the ground: one lane per robot, time to the right; work in the robot's colour, waiting in red. */
export class Schedule {
  constructor(stage, { robots, livery, tasks = 50, x0 = -17, dx = 1, dz = .92, z0 = 0 }) {
    Object.assign(this, { stage, x0, dx, dz, z0, A: robots.length, T: tasks });
    this.hue = robots.map(s => SKILL_COLORS[livery[s]]);
    this.M = 5;
    const mat = solid(stage), add = (g, n, o) => { const s = new Swarm(stage, g, n, mat, o); stage.scene.add(s.mesh); return s; };
    this.work = add(box(.07), tasks * this.M); this.wait = add(box(.07), tasks * this.M); this.lane = add(box(.02), this.A, { shadow: false });
    this.red = lin(WAIT); this.gold = lin('#ffcf5e'); this.grey = lin('#cfc8d6');
  }
  x(t) { return this.x0 + t * this.dx; }
  z(a) { return this.z0 + (a - (this.A - 1) / 2) * this.dz; }
  /** A plan as [task][seat] = [robot, arrive, start, finish] | null, seats kept from `prev` where a robot stays. */
  seats(plan, prev) {
    const out = Array.from({ length: this.T }, () => Array(this.M).fill(null)), late = [];
    plan.robots.forEach((r, a) => r.e.forEach(([t, arr, st, fi]) => {
      const k = prev ? prev[t].findIndex(s => s && s[0] === a) : -1;
      if (k >= 0) out[t][k] = [a, arr, st, fi]; else late.push([t, [a, arr, st, fi]]);
    }));
    late.forEach(([t, s]) => { let k = out[t].findIndex((v, i) => !v && prev?.[t][i]); if (k < 0) k = out[t].findIndex(v => !v); out[t][k] = s; });
    out.ret = plan.robots.map(r => r.r);
    return out;
  }
  /** Draw between two seatings. up(j): height and gold(j): highlight of a task, grow: 0..1 rise from the ground. */
  draw(p, q, u, { up = () => 0, gold = () => 0, grow = () => 1 } = {}) {
    for (let j = 0; j < this.T; j++) for (let k = 0; k < this.M; k++) {
      const a = p[j][k] || q[j][k], b = q[j][k] || p[j][k], i = j * this.M + k;
      if (!a) { this.work.set(i, 0, -9, 0, 0, 0); this.wait.set(i, 0, -9, 0, 0, 0); continue; }
      const s = (p[j][k] ? 1 - u : 0) + (q[j][k] ? u : 0), m = n => mix(a[n], b[n], u), g = grow(m(2)) * s, y = up(j), hop = a[0] === b[0] ? 0 : Math.sin(Math.PI * u) * 2.2;
      const z = mix(this.z(a[0]), this.z(b[0]), u), w = Math.max(m(3) - m(2), .05) * this.dx, r = Math.max(m(2) - m(1), 0) * this.dx;
      this.work.set(i, this.x(m(2)) + w / 2, y + hop, z, 0, w * .97, .62 * g, this.dz * .8 * Math.min(1, s * 3));
      this.work.color(i, this.hue[a[0]].clone().lerp(this.hue[b[0]], u).lerp(this.gold, gold(j)), .16 + gold(j) * .5);
      this.wait.set(i, this.x(m(1)) + r / 2, y + hop, z, 0, r > .05 ? r * .96 : 0, 1.05 * g, this.dz * .42);
      this.wait.color(i, this.red, .5);
    }
    for (let a = 0; a < this.A; a++) {
      const L = mix(p.ret[a], q.ret[a], u) * grow(0) * this.dx;
      this.lane.set(a, this.x(0) + L / 2, 0, this.z(a), 0, L, .07, .1); this.lane.color(a, this.grey, .05);
    }
  }
}

/** An upright pane of light across the lanes. */
export class Pane {
  constructor(stage, depth, height, color = '#ffffff', alpha = .3) {
    this.glass = new Swarm(stage, box(.0), 1, solid(stage, { transparent: true }), { shadow: false });
    this.edge = new Swarm(stage, box(.0), 3, solid(stage), { shadow: false });
    this.glass.mesh.renderOrder = 3;
    Object.assign(this, { depth, height, alpha, c: lin(color) });
    stage.scene.add(this.glass.mesh, this.edge.mesh);
  }
  set(x, z = 0, a = 1) {
    const { depth: d, height: h, c } = this, h1 = h * easeOut(a);
    this.glass.set(0, x, 0, z, 0, .05, h1, d); this.glass.color(0, c, .5, this.alpha * a);
    this.edge.set(0, x, h1, z, 0, .09, .09, d); this.edge.set(1, x, 0, z - d / 2, 0, .09, h1, .09); this.edge.set(2, x, 0, z + d / 2, 0, .09, h1, .09);
    for (let i = 0; i < 3; i++) this.edge.color(i, c, .8);
    this.glass.mesh.visible = this.edge.mesh.visible = a > .01;
  }
}
export { SKILLS };
