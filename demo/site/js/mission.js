// One team carrying out one plan on the flat. Everything is a pure function of mission time: robots, sites, trails,
// and the red masts whose height is how long a robot has been waiting for its team.
import * as THREE from 'three';
import { SKILLS, WAIT, COPY_GLSL, Swarm, spread, solid, merge, skillSolid, lin, clamp, mix, smooth, easeOut, backOut } from './engine.js';

const ease = u => { u = clamp(u); return mix(u, u * u * (3 - 2 * u), .6); };
const turn = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const GOLD = lin('#ffd27a'), PALE = lin('#f7f3ee'), RED = lin(WAIT);
export const SKILL_COLORS = SKILLS.map(s => lin(s.color));

// ---- models ------------------------------------------------------------------------------------------------------

const lathe = (pts, seg = 28) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), seg);

export function robotGeometry(seg = 28) {
  if (!seg) { // as seen from far away
    const eye = s => new THREE.PlaneGeometry(.085, .13).rotateY(s * .3).translate(Math.sin(s * .3) * .49, .352, Math.cos(s * .3) * .49);
    return merge([[lathe([[.40, .06], [.49, .17], [.472, .225]], 12), '#23242e'], [lathe([[.492, .225], [.492, .285]], 12), '#ffffff', 1],
      [lathe([[.475, .285], [.455, .42], [.32, .487], [0, .495]], 12), '#fbf7f1'],
      [new THREE.CylinderGeometry(.46, .486, .15, 5, 1, true, -.72, 1.44).translate(0, .352, .012), '#14151d'], [eye(1), '#c9f4ff', 0, 1.3], [eye(-1), '#c9f4ff', 0, 1.3]]);
  }
  const eye = s => new THREE.SphereGeometry(.042, 8, 6).scale(1, 1.55, .6).rotateY(s * .3).translate(Math.sin(s * .3) * .475, .352, Math.cos(s * .3) * .475);
  const visor = new THREE.CylinderGeometry(.452, .478, .15, 14, 1, true, -.72, 1.44).translate(0, .352, .012);
  const wheel = s => new THREE.CylinderGeometry(.13, .13, .1, 12).rotateZ(Math.PI / 2).translate(s * .43, .13, 0);
  return merge([
    [lathe([[0, .06], [.40, .06], [.47, .11], [.49, .19], [.47, .225]], seg), '#23242e'],
    [lathe([[.472, .222], [.492, .235], [.492, .272], [.475, .285]], seg), '#ffffff', 1],
    [lathe([[.475, .285], [.468, .39], [.42, .455], [.32, .487], [0, .495]], seg), '#fbf7f1'],
    [visor, '#14151d'], [eye(1), '#c9f4ff', 0, 1.3], [eye(-1), '#c9f4ff', 0, 1.3], [wheel(1), '#33343f'], [wheel(-1), '#33343f'],
  ]);
}

/** Where a robot's skill blocks sit on its back: [x, z] per skill. */
export function blockSpots(traits) {
  const on = traits.flatMap((v, k) => v ? [k] : []), n = on.length, r = n === 1 ? 0 : n === 2 ? .175 : n === 3 ? .2 : .225;
  return on.map((k, i) => [k, Math.sin(i / n * 2 * Math.PI + Math.PI / n) * r, Math.cos(i / n * 2 * Math.PI + Math.PI / n) * r - .02]);
}

const RING_VERT = /* glsl */`
out vec2 vP; out vec3 vW; flat out vec4 vA; ${COPY_GLSL}
void main(){ COPY vP = position.xz; vA = iC; vW = placed(position, iA, iB); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`;
const RING_FRAG = /* glsl */`
precision highp float; in vec2 vP; in vec3 vW; flat in vec4 vA; out vec4 o;
uniform vec3 uSkill[5], uSunCol, uAmbSky, uFogCol, uSun; uniform vec2 uFog; uniform float uNight, uLit;
uniform mediump sampler2DShadow uShadow; uniform mat4 uShadowM; uniform float uShadowSoft;
float shadowAt(vec3 w){ vec3 p = (uShadowM * vec4(w, 1.)).xyz * .5 + .5; if (p.z > 1.) return 1.; p.z -= .0015;
  return .5 * (texture(uShadow, p + vec3(uShadowSoft, 0., 0.)) + texture(uShadow, p - vec3(0., uShadowSoft, 0.))); }
void main(){
  float r = length(vP), a = fract(atan(vP.x, vP.y) / 6.2831853 + 1.), n = 0., w = fwidth(r) + .004;
  float req = vA.x, cov = vA.y;
  for (int k = 0; k < 5; k++) { n += mod(req, 8.); req = floor(req / 8.); }
  float s = a * n, id = floor(s), f = fract(s), acc = 0.; vec3 c = vec3(.8); float on = 0.;
  req = vA.x;
  for (int k = 0; k < 5; k++) { float q = mod(req, 8.), v = mod(cov, 8.); req = floor(req / 8.); cov = floor(cov / 8.);
    if (id >= acc && id < acc + q) { c = uSkill[k]; on = step(id - acc + .5, v); } acc += q; }
  float gap = .055 * n / 6.2831853 / max(r, .3);
  float seg = smoothstep(gap, gap + .03 * n / 6.28, f) * smoothstep(gap, gap + .03 * n / 6.28, 1. - f);
  float band = smoothstep(.60 - w, .60 + w, r) * smoothstep(.955 + w, .955 - w, r);
  float done = vA.w, prog = vA.z;
  vec3 base = vec3(.93, .91, .89);
  vec3 pale = mix(base, c, .42);
  vec3 col = mix(base, mix(pale, c, on), band * seg);
  float em = band * seg * on * (.22 + .9 * uNight);
  float arc = smoothstep(.40 - w, .40 + w, r) * smoothstep(.53 + w, .53 - w, r) * step(a, prog) * (1. - done);
  col = mix(col, vec3(1., .74, .18), arc); em = max(em, arc * (.5 + uNight));
  vec3 gold = mix(vec3(1., .80, .42), vec3(1., .90, .70), r);
  col = mix(col, gold, done * .92); em = mix(em, .08 + .26 * uNight * (1. - r * .8), done);
  float ndl = max(uSun.y, 0.);
  vec3 l = uSunCol * ndl * shadowAt(vW) * .85 + uAmbSky;
  float d = length(cameraPosition - vW);
  vec3 q = col * l + col * em * (1. + uNight);
  o = vec4(mix(uFogCol, q, exp(-pow(max(d - uFog.x, 0.) * uFog.y, 1.4))), smoothstep(1. + w, 1. - w, r)); }`;

const TRAIL_VERT = /* glsl */`
in vec4 iP; in vec2 iT; in vec3 iC; uniform float uNow, uWide, uLift; out float vS, vX, vHead, vLen; out vec2 vT; out vec3 vC, vW;
void main(){ vec2 d = iP.zw - iP.xy; float L = max(length(d), 1e-3); vec2 n = vec2(-d.y, d.x) / L;
  float u = clamp((uNow - iT.x) / max(iT.y - iT.x, 1e-4), 0., 1.); vHead = mix(u, u*u*(3.-2.*u), .6);
  if (uNow < iT.x) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vS = position.x * vHead; vX = position.z * 2.; vLen = L; vT = iT; vC = iC;
  vec2 p = iP.xy + d * vS + n * position.z * uWide; vW = vec3(p.x, uLift, p.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`;
const TRAIL_FRAG = /* glsl */`
precision highp float; in float vS, vX, vHead, vLen; in vec2 vT; in vec3 vC, vW; out vec4 o;
uniform float uNow, uFade, uKeep, uNight, uGlow; uniform vec3 uFogCol, uAmbSky, uSunCol, uSun; uniform vec2 uFog;
void main(){
  float age = (vHead - vS) * (vT.y - vT.x) + max(uNow - vT.y, 0.);
  float a = max(uKeep, exp(-age / uFade)), hot = exp(-age * 3.2);
  float e = smoothstep(1., .55, abs(vX)), core = smoothstep(.5, .0, abs(vX));
  vec3 l = uAmbSky * .9 + uSunCol * max(uSun.y, 0.) * .7;
  vec3 c = vC * l + vC * (.25 + uGlow * uNight * (.5 + a)) + mix(vC, vec3(1.), .6) * hot * core * (.5 + 1.6 * uNight);
  float d = length(cameraPosition - vW);
  o = vec4(mix(uFogCol, c, exp(-pow(max(d - uFog.x, 0.) * uFog.y, 1.4))), e * a); }`;

const SHOCK_FRAG = /* glsl */`
precision highp float; in vec2 vQ; in vec4 vK; out vec4 o;
void main(){ float r = length(vQ); o = vec4(vK.rgb, vK.a * smoothstep(.80, .95, r) * smoothstep(1., .96, r)); }`;
const ADD = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
const POOL_FRAG = /* glsl */`
precision highp float; in vec2 vQ; in vec4 vK; out vec4 o;
void main(){ float r = length(vQ); float f = max(0., 1. - r); o = vec4(vK.rgb * f * f * vK.a, 0.); }`;

/** Soft pools of lamp light on the ground (additive), or rings of light that run outwards. */
export class Pools extends Swarm {
  constructor(stage, n, shock = false) {
    super(stage, merge([[new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), '#fff']]), n, stage.mat(/* glsl */`out vec2 vQ; out vec4 vK; ${COPY_GLSL}
      void main(){ COPY vQ = position.xz; vK = iC; gl_Position = projectionMatrix * viewMatrix * vec4(placed(position, iA, iB), 1.); }`,
      shock ? SHOCK_FRAG : POOL_FRAG, {}, shock ? { transparent: true, depthWrite: false } : ADD), { shadow: false, reflect: false });
    this.mesh.renderOrder = -2;
  }
  put(i, x, z, r, c, a) { this.set(i, x, .012, z, 0, a > .002 ? r : 0, 1, r); this.color(i, c, 0, a); }
}

/** Quads that all share one shader, one per row of each attribute: {name: [size, values]}. */
function quads(stage, rows, vertex, fragment, uniforms, more) {
  const mesh = new THREE.Mesh(spread(merge([[new THREE.PlaneGeometry(2, 2), '#fff']]), rows), stage.mat(vertex, fragment, uniforms, { side: THREE.DoubleSide, ...more }));
  mesh.frustumCulled = false; mesh.layers.enable(2); mesh.renderOrder = 4;
  return mesh;
}

/** Shards thrown up at given moments: list of [x, z, time, colours, count]. */
export class Sparks {
  constructor(stage, list, { k = 1, life = 1.2 } = {}) {
    const o = [], c = [];
    list.forEach(([x, z, t, colors, n], j) => { for (let i = 0; i < n && isFinite(t); i++) { o.push(x, z, t, (j * .754877 + i * .618034) % 1); c.push(...colors[i % colors.length].toArray()); } });
    this.u = { uNow: { value: 0 }, uK: { value: k }, uLife: { value: life } };
    this.mesh = quads(stage, { iO: [4, o.length ? o : [0, 0, 1e9, 0]], iC: [3, c.length ? c : [0, 0, 0]] }, /* glsl */`
      in vec4 iO; in vec3 iC; uniform float uNow, uK, uLife; out vec2 vQ; out vec4 vC;
      void main(){ float h = iO.w, h2 = fract(h * 13.71), h3 = fract(h * 47.13), a = (uNow - iO.z) / (uLife * (.65 + .5 * h3)); vQ = position.xy;
        if (a < 0. || a > 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
        float ang = h * 6.2831853, out_ = (.5 + 2.5 * h2) * (1. - (1. - a) * (1. - a)), up = (2.2 + 4.2 * h3) * a * (1. - a) * 2.;
        vec4 p = viewMatrix * vec4(iO.x + cos(ang) * out_ * uK, (.35 + up) * uK, iO.y + sin(ang) * out_ * uK, 1.);
        p.xy += position.xy * uK * .105 * (1. - a * .65); vC = vec4(iC, smoothstep(1., .7, a) * smoothstep(2., 4.5, -p.z)); gl_Position = projectionMatrix * p; }`, /* glsl */`
      precision highp float; in vec2 vQ; in vec4 vC; out vec4 o; uniform float uNight; uniform vec3 uAmbSky, uSunCol;
      void main(){ float r = length(vQ); if (r > 1.) discard;
        o = vec4(vC.rgb * (uAmbSky + uSunCol * .5 + .35 + 2.2 * uNight) + mix(vC.rgb, vec3(1.), .6) * smoothstep(.6, .0, r) * (.25 + uNight), vC.a * smoothstep(1., .7, r)); }`,
      this.u, { transparent: true, depthWrite: false });
  }
}

/** Fireworks: bursts [time (s), x, y, z, colour, radius], drawn as streaks of light and mirrored in the wet salt. */
export class Fireworks {
  constructor(stage, bursts, n = 130) {
    const b = [], d = [], c = [];
    bursts.forEach(([t, x, y, z, color, R], j) => {
      const k = lin(color), pale = k.clone().lerp(lin('#fff'), .55);
      for (let i = 0; i < n; i++) { const v = 1 - 2 * (i + .5) / n, a = i * 2.39996 + j, s = Math.sqrt(1 - v * v), w = R * (.82 + .18 * ((i * .618) % 1)) * (i % 5 ? 1 : .5);
        b.push(x, y, z, t); d.push(Math.cos(a) * s * w, v * w, Math.sin(a) * s * w, (i * .754877 + j * .33) % 1); c.push(...(i % 5 ? k : pale).toArray()); }
      b.push(x, y, z, t); d.push(0, 0, 0, -1); c.push(...lin('#ffd9a0').toArray()); // the rocket
    });
    this.bursts = bursts;
    this.u = { uClock: { value: 0 }, uGain: { value: 1 } };
    this.mesh = quads(stage, { iB: [4, b], iD: [4, d], iC: [3, c] }, /* glsl */`
      in vec4 iB, iD; in vec3 iC; uniform float uClock; out vec2 vQ; out vec3 vC;
      vec3 at(float s) { if (iD.w < 0.) { float u = clamp(s / .8 + 1., 0., 1.); return vec3(iB.x, iB.y * (1. - (1. - u) * (1. - u)), iB.z); }
        s = max(s, 0.); return iB.xyz + iD.xyz * (1. - exp(-2.7 * s)) - vec3(0., .9 * s * s, 0.); }
      void main(){ float t = uClock - iB.w, life = 1.35 + .75 * iD.w; bool rocket = iD.w < 0.; vQ = position.xy;
        if (rocket ? (t < -.8 || t > 0.) : (t < 0. || t > life)) { gl_Position = vec4(2., 2., 2., 1.); return; }
        vec4 a = viewMatrix * vec4(at(t - (rocket ? .16 : .05 + .16 * smoothstep(0., .4, t))), 1.), b = viewMatrix * vec4(at(t), 1.);
        vec2 e = b.xy / -b.z - a.xy / -a.z; e = length(e) > 1e-6 ? normalize(e) : vec2(0., 1.);
        vec4 p = mix(a, b, position.y * .5 + .5); float w = -p.z * .0017 + .03; p.xy += vec2(e.y, -e.x) * position.x * w + e * position.y * w;
        float f = rocket ? 1.2 : (3.2 * exp(-3.2 * t) + 1.25) * smoothstep(life, life * .5, t) * mix(1., .55 + .45 * sin(t * 70. + iD.w * 90.), smoothstep(.5, 1.1, t));
        vC = iC * f; gl_Position = projectionMatrix * p; }`, /* glsl */`
      precision highp float; in vec2 vQ; in vec3 vC; out vec4 o; uniform float uGain;
      void main(){ float f = smoothstep(1., .1, abs(vQ.x)) * (.15 + .85 * smoothstep(-1., 1., vQ.y)); o = vec4(vC * f * uGain, 0.); }`, this.u, ADD);
    this.flash = new Pools(stage, bursts.length);
    this.root = new THREE.Group(); this.root.add(this.mesh, this.flash.mesh);
    stage.scene.add(this.root);
  }
  update(clock) {
    this.u.uClock.value = clock;
    this.bursts.forEach(([t, x, , z, color, R], i) => { const a = clock - t; this.flash.put(i, x, z, R * 3.4, lin(color), a > 0 ? .55 * Math.exp(-a * 2.6) : 0); });
  }
}

// ---- the mission -------------------------------------------------------------------------------------------------

/** A distinct colour for each robot type, always the colour of one of its own skills. */
export function liveries(species) {
  const pick = Array(species.length).fill(-1), order = species.map((s, i) => i).sort((a, b) =>
    species[a].traits.reduce((x, y) => x + y, 0) - species[b].traits.reduce((x, y) => x + y, 0));
  const go = i => {
    if (i === order.length) return true;
    for (let k = 0; k < 5; k++) if (species[order[i]].traits[k] && !pick.includes(k)) { pick[order[i]] = k; if (go(i + 1)) return true; pick[order[i]] = -1; }
    return false;
  };
  if (!go(0)) species.forEach((s, i) => { pick[i] = s.traits.findIndex(v => v); });
  return pick;
}

export class Mission {
  /** data: {tasks: [[x, y, duration, needs[5]]], species: [{depot, traits}], robots: [species]}, plan: [{e, r}].
   *  size: side of the field in world units, k: scale of robots and sites, mast: metres per unit of waiting. */
  constructor(stage, data, plan, { size = 40, k = 1, ox = 0, oz = 0, mast = .8, glyphs = true, fade = 5, keep = .16, pads = true, detail = 28, sparks = 14, sparkLife = 1.2 } = {}) {
    Object.assign(this, { stage, data, plan, size, k, ox, oz, mast, now: 0 });
    this.root = new THREE.Group();
    this.X = x => ox + (x - .5) * size;
    this.Z = y => oz - (y - .5) * size;
    this.livery = liveries(data.species);
    this._layout();
    const A = data.robots.length, T = data.tasks.length, add = this._add = (g, n, o) => { const s = new Swarm(stage, g, n, this.solid, o); this.swarms.push(s); this.root.add(s.mesh); return s; };
    this.solid = solid(stage);
    this.swarms = [];
    this.bodies = add(robotGeometry(detail), A, { far: robotGeometry(0) });
    data.robots.forEach((s, a) => this.bodies.color(a, SKILL_COLORS[this.livery[s]], .15));
    this.blocks = SKILLS.map((_, q) => {
      const own = data.robots.flatMap((s, a) => data.species[s].traits[q] ? [[a, blockSpots(data.species[s].traits).find(b => b[0] === q)]] : []);
      return own.length ? { own, swarm: add(skillSolid(q, .118, .15, .1), own.length, { far: skillSolid(q, .118, .15, 0, 4) }) } : null;
    });
    this.masts = add(new THREE.CylinderGeometry(.5, .5, 1, 10, 1, true).translate(0, .5, 0), A);
    this.caps = add(new THREE.SphereGeometry(.5, 16, 10), A, { far: new THREE.SphereGeometry(.5, 8, 5) });
    // sites: the rim of a low plinth, the needs ring that covers it, a lantern
    const rim = (seg, pts) => merge([[lathe(pts, seg), '#efeae4']]), lamp = (a, b, c) => merge([[new THREE.CylinderGeometry(.13, .16, .55, a, 1, true).translate(0, .275, 0), '#4a4652'],
      [new THREE.SphereGeometry(.24, b, c).translate(0, .74, 0), '#ffffff', 1]]);
    this.plinths = add(rim(40, [[1.03, 0], [1.05, .05], [1.0, .1], [.9, .1]]), T, { shadow: false, far: rim(20, [[1.04, 0], [1.0, .1], [.9, .1]]) });
    this.rings = new Swarm(stage, merge([[new THREE.CircleGeometry(1.06, 10).rotateX(-Math.PI / 2), '#fff']]), T,
      stage.mat(RING_VERT, RING_FRAG, { uSkill: { value: SKILL_COLORS } }, { transparent: true, depthWrite: false }), { shadow: false });
    this.rings.mesh.renderOrder = 1;
    this.lamps = add(lamp(12, 18, 12), T, { far: lamp(6, 9, 6) });
    this.need = data.tasks.map(t => t[3].reduce((s, v, q) => s + v * 8 ** q, 0));
    if (glyphs) {
      this.glyphs = SKILLS.map((_, q) => {
        const own = [];
        data.tasks.forEach((t, j) => { const n = t[3].reduce((a, b) => a + b, 0); let i = t[3].slice(0, q).reduce((a, b) => a + b, 0);
          for (let c = 0; c < t[3][q]; c++, i++) own.push([j, c, (i + .5) / n * Math.PI * 2]); });
        return own.length ? { own, swarm: add(skillSolid(q, .17, .07, .1).rotateX(Math.PI / 2), own.length, { shadow: false, far: skillSolid(q, .17, .07, 0, 4).rotateX(Math.PI / 2) }) } : null;
      });
    }
    this._trails(fade, keep);
    if (pads) this._pads();
    this.pools = new Pools(stage, A + T);
    this.shock = new Pools(stage, T, true); // a ring runs out when a team is complete
    this.swarms.push(this.rings, this.pools, this.shock);
    this.sparks = sparks ? new Sparks(stage, this.site.flatMap((s, j) => [[s.x, s.z, s.st, data.tasks[j][3].flatMap((v, q) => v ? [SKILL_COLORS[q]] : []), sparks],
      [s.x, s.z, s.fi, [GOLD, lin('#fff1cf'), lin('#ff9d3c')], sparks]]), { k: k * 1.15, life: sparkLife }) : null;
    this.root.add(this.rings.mesh, this.pools.mesh, this.shock.mesh);
    if (this.sparks) this.root.add(this.sparks.mesh);
    stage.scene.add(this.root);
  }


  _layout() {
    const { data, plan, k } = this, { tasks, species, robots } = data, T = tasks.length;
    const slot = Array(species.length).fill(0), total = species.map((_, s) => robots.filter(r => r === s).length);
    this.home = robots.map(s => { // parking bays in rings around the depot
      let i = slot[s]++, ring = 0, cap = Math.min(total[s], 6), r = .92;
      while (i >= cap) { i -= cap; ring++; r += 1.06; cap = Math.floor(2 * Math.PI * r / 1.1); }
      const n = Math.min(cap, total[s]), a = i / n * Math.PI * 2 + ring * .4 + .3, [x, y] = species[s].depot;
      return { x: this.X(x) + Math.sin(a) * r * k, z: this.Z(y) + Math.cos(a) * r * k, a };
    });
    this.teams = tasks.map(() => []);
    plan.forEach((p, a) => { let from = species[robots[a]].depot;
      p.e.forEach(([t, arr, st, fi], i) => { this.teams[t].push({ a, i, arr, st, fi, from }); from = tasks[t]; }); });
    this.dock = plan.map(p => p.e.map(() => null));
    this.site = tasks.map(([x, y], t) => {
      const m = this.teams[t], n = m.length, R = Math.max(1.66, n * .19 + .6) * k, gap = Math.min(1.12 * k / R, 2 * Math.PI / Math.max(n, 1) * .98);
      m.forEach(e => { e.ang = Math.atan2(this.X(e.from[0]) - this.X(x), this.Z(e.from[1]) - this.Z(y)); });
      m.sort((p, q) => p.ang - q.ang || p.a - q.a);
      for (let it = 0; it < 60; it++) for (let i = 0; i < n && n > 1; i++) { // spread the bays around the rim
        const p = m[i], q = m[(i + 1) % n]; let d = q.ang - p.ang + (i === n - 1 ? 2 * Math.PI : 0);
        if (d < gap) { p.ang -= (gap - d) / 2; q.ang += (gap - d) / 2; }
      }
      const cx = this.X(x), cz = this.Z(y);
      m.forEach(e => { this.dock[e.a][e.i] = { x: cx + Math.sin(e.ang) * R, z: cz + Math.cos(e.ang) * R, a: e.ang + Math.PI }; });
      const st = n ? Math.max(...m.map(e => e.st)) : Infinity, fi = n ? Math.max(...m.map(e => e.fi)) : Infinity;
      const cover = m.map(e => [e.arr, species[robots[e.a]].traits]).sort((p, q) => p[0] - q[0]);
      return { x: cx, z: cz, st, fi, cover, R };
    });
    this.legs = [];
    this.track = plan.map((p, a) => {
      let from = this.home[a], t0 = p.t0 || 0;
      const legs = p.e.map(([t, arr, st, fi], i) => { const to = this.dock[a][i], l = { from, to, t0, t1: arr, st, fi, t }; from = to; t0 = fi; return l; });
      if (p.e.length) legs.push({ from, to: this.home[a], t0, t1: p.r, st: Infinity, fi: Infinity, t: -1 });
      legs.forEach(l => this.legs.push([l, a]));
      return legs;
    });
    this.end = Math.max(...plan.map(p => p.r));
  }

  _trails(fade, keep) {
    const bar = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -.5, 1, 0, -.5, 1, 0, .5, 0, 0, .5], 3)).setIndex([0, 3, 1, 1, 3, 2]), L = this.legs;
    const g = spread(bar, { iP: [4, L.flatMap(([l]) => [l.from.x, l.from.z, l.to.x, l.to.z])], iT: [2, L.flatMap(([l]) => [l.t0, l.t1])],
      iC: [3, L.flatMap(([, a]) => SKILL_COLORS[this.livery[this.data.robots[a]]].toArray())] });
    this.trailU = { uNow: { value: 0 }, uWide: { value: .3 * this.k }, uLift: { value: .02 }, uFade: { value: fade }, uKeep: { value: keep }, uGlow: { value: .9 } };
    this.trails = new THREE.Mesh(g, this.stage.mat(TRAIL_VERT, TRAIL_FRAG, this.trailU, { transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.trails.frustumCulled = false; this.trails.renderOrder = -1;
    this.root.add(this.trails);
  }

  _pads() {
    const { species, robots } = this.data, n = species.length, k = this.k;
    const most = Math.max(...species.map((_, s) => robots.filter(r => r === s).length)), R = most <= 6 ? 1.62 : 1.62 + 1.06 * Math.ceil((most - 6) / 14);
    this.padR = R;
    const pad = this._add(merge([[lathe([[0, 0], [R - .02, 0], [R, .025], [R - .04, .05], [0, .05]], 44), '#f3eee8'],
      [lathe([[R - .02, .02], [R + .13, .02], [R + .13, .07], [R - .02, .07]], 44), '#ffffff', 1]]), n, { shadow: false });
    species.forEach((s, i) => { pad.set(i, this.X(s.depot[0]), 0, this.Z(s.depot[1]), 0, k); pad.color(i, SKILL_COLORS[this.livery[i]], .35); });
    const stack = species.flatMap((s, i) => s.traits.flatMap((v, q) => v ? [[i, q]] : []));
    SKILLS.forEach((_, q) => {
      const own = stack.filter(e => e[1] === q);
      if (!own.length) return;
      const w = this._add(skillSolid(q, .3, .24, .12), own.length);
      own.forEach(([i], n) => { const lvl = species[i].traits.slice(0, q).reduce((a, b) => a + b, 0), [x, y] = species[i].depot;
        w.set(n, this.X(x), (.05 + lvl * .26) * k, this.Z(y), lvl * .5, k); w.color(n, SKILL_COLORS[q], .22); });
    });
  }

  /** Where robot `a` is and what it is doing at time t. */
  pose(a, t) {
    const legs = this.track[a];
    if (!legs.length) return { ...this.home[a], ry: this.home[a].a, state: 'home', wait: 0 };
    for (let i = 0; i < legs.length; i++) {
      const l = legs[i], last = l.t < 0;
      if (t >= l.fi && !last) continue;
      const T = Math.max(l.t1 - l.t0, 1e-4), dx = l.to.x - l.from.x, dz = l.to.z - l.from.z, dir = Math.atan2(dx, dz), sp = Math.min(.45, T * .4);
      if (t < l.t1) {
        const s = ease((t - l.t0) / T), out = i ? l.from.a : l.from.a;
        let ry = turn(out, dir, smooth(0, sp, t - l.t0));
        if (t > l.t1 - sp) ry = turn(ry, last ? l.to.a : l.to.a, smooth(l.t1 - sp, l.t1, t));
        return { x: l.from.x + dx * s, z: l.from.z + dz * s, ry, state: t < l.t0 ? 'home' : 'move', wait: 0, site: -1 };
      }
      if (last) return { x: l.to.x, z: l.to.z, ry: l.to.a, state: 'home', wait: 0, site: -1 };
      const w = t < l.st ? t - l.t1 : (l.st - l.t1) * (1 - easeOut((t - l.st) / .35));
      return { x: l.to.x, z: l.to.z, ry: l.to.a, state: t < l.st ? 'wait' : 'work', wait: w, site: l.t };
    }
  }

  /** Counts at time t: robots per state, tasks finished, robot-time spent waiting so far. */
  stats(t) {
    const c = { home: 0, move: 0, wait: 0, work: 0, done: 0, waited: 0 };
    this.track.forEach((legs, a) => { c[this.pose(a, t).state]++; for (const l of legs) if (l.t >= 0 && t > l.t1) c.waited += Math.min(t, l.st) - l.t1; });
    this.site.forEach(s => { c.done += t >= s.fi; });
    return c;
  }

  update(t, clock = t) {
    this.now = t;
    const { k, stage } = this, night = stage.night ?? 0, { robots, species, tasks } = this.data, A = robots.length;
    const P = this.P = robots.map((_, a) => this.pose(a, t));
    P.forEach((p, a) => {
      const hop = p.state === 'work' ? Math.abs(Math.sin(clock * 9 + a * 1.7)) * .07 : 0;
      p.y = hop * k;
      this.bodies.set(a, p.x, p.y, p.z, p.ry, k);
      const h = p.wait * this.mast, w = h > .02 ? k * .17 : 0;
      this.masts.set(a, p.x, .60 * k, p.z, 0, w, h, w);
      this.masts.color(a, RED, .55);
      this.caps.set(a, p.x, .60 * k + h, p.z, 0, w * 2.1);
      this.caps.color(a, RED, 1.1);
      const lamp = SKILL_COLORS[this.livery[robots[a]]];
      this.pools.put(a, p.x + Math.sin(p.ry) * .5 * k, p.z + Math.cos(p.ry) * .5 * k, (p.state === 'wait' ? 2.4 : 2.0) * k, p.state === 'wait' ? RED : lamp,
        night * (p.state === 'home' ? .12 : p.state === 'wait' ? .8 : .5));
    });
    for (const b of this.blocks) if (b) {
      b.own.forEach(([a, [q, bx, bz]], i) => {
        const p = P[a], c = Math.cos(p.ry), s = Math.sin(p.ry), up = p.state === 'work' ? .05 + .05 * Math.sin(clock * 7 + a + q * 1.3) : 0;
        b.swarm.set(i, p.x + (bx * c + bz * s) * k, p.y + (.475 + up) * k, p.z + (-bx * s + bz * c) * k, p.ry, k);
        b.swarm.color(i, SKILL_COLORS[q], p.state === 'work' ? .5 : .14 + night * .35);
      });
    }
    this.site.forEach((s, j) => {
      const need = tasks[j][3], got = s.show ? need.slice() : [0, 0, 0, 0, 0]; // show: the full ring, whoever is there
      for (const [arr, tr] of s.cover) if (t >= arr) tr.forEach((v, q) => { got[q] += v; });
      const prog = clamp((t - s.st) / Math.max(s.fi - s.st, 1e-3)), done = smooth(0, .35, t - s.fi), pulse = t >= s.st && t < s.fi;
      const ring = [this.need[j], need.reduce((a, v, q) => a + Math.min(v, got[q]) * 8 ** q, 0), prog];
      const pop = 1 + .16 * Math.exp(-Math.max(t - s.st, 0) * 5) * (t >= s.st ? 1 : 0);
      const y0 = s.y || 0, g = (s.k ?? 1) * k, age = t - s.st, w = clamp(age / 1.1);
      this.plinths.set(j, s.x, y0, s.z, 0, g * pop, g * (1 - done * .55), g * pop);
      this.shock.put(j, s.x, s.z, age > 0 && w < 1 ? (1 + 3.4 * easeOut(w)) * g : 0, GOLD, .95 * (1 - w));
      this.rings.set(j, s.x, y0 + .1 * g * (1 - done * .55) + .006, s.z, 0, g * pop * .985); this.rings.color(j, { r: ring[0], g: ring[1], b: ring[2] }, 0, done);
      const lit = backOut(clamp((t - s.fi) / .5)), rise = pulse ? .5 + .12 * Math.sin(clock * 10 + j) : 0;
      this.lamps.set(j, s.x, y0 + .08 * g, s.z, 0, g * Math.max(rise, lit * .95));
      this.lamps.color(j, pulse ? PALE : GOLD, pulse ? .3 : .22 + night * 1.3);
      this.pools.put(A + j, s.x, s.z, 3.6 * k, GOLD, night * done * .30);
    });
    if (this.glyphs) for (const [q, g] of this.glyphs.entries()) if (g) {
      g.own.forEach(([j, c, ang], i) => {
        const s = this.site[j]; let n = s.show ? 9 : 0;
        for (const [arr, tr] of s.cover) if (t >= arr) n += tr[q];
        const on = n > c, gone = smooth(0, .3, t - s.st), g1 = (s.k ?? 1) * k, y = .32 + (on ? 0 : .05 * Math.sin(clock * 2.2 + ang * 3 + j));
        g.swarm.set(i, s.x + Math.sin(ang) * .78 * g1, (s.y || 0) + y * g1, s.z + Math.cos(ang) * .78 * g1, ang, g1 * (1 - gone) * (on ? 1.15 : .92));
        g.swarm.color(i, on ? SKILL_COLORS[q] : SKILL_COLORS[q].clone().lerp(PALE, .5), on ? .5 : 0);
      });
    }
    this.pools.mesh.visible = night > .01;
    this.trailU.uNow.value = t;
    if (this.sparks) this.sparks.u.uNow.value = t;
  }

  dispose() {
    this.stage.scene.remove(this.root);
    this.swarms.forEach(s => this.stage.swarms.delete(s));
    this.root.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });
  }
}
