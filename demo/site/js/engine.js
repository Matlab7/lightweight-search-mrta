// The salt flat: sky, ground, light and lens shared by the films (demo/film) and the live replay (replay.js).
// One number drives the look, `day`: 0 first light, 0.5 noon, 0.8 sunset, 1 night.
import * as THREE from 'three';

export const SKILLS = [
  { name: 'circle', color: '#1c63ff' }, { name: 'triangle', color: '#ffb400' }, { name: 'square', color: '#0bb36a' },
  { name: 'plus', color: '#8a45ff' }, { name: 'star', color: '#10c6ea' },
];
export const WAIT = '#ff2433';

export const lin = hex => new THREE.Color(hex);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const easeOut = t => 1 - (1 - clamp(t)) ** 3;
export const easeInOut = t => { t = clamp(t); return t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2; };
export const backOut = t => { t = clamp(t) - 1; return 1 + 2.7 * t ** 3 + 1.7 * t ** 2; };

// day, sun elevation (deg), sky top / middle / horizon, sun colour x strength, light from the sky, bounce from the
// ground, salt colour, night (lamps and stars), exposure
const DAY = [
  [0.00, -3, '#26356f', '#7f6bb0', '#ff9f8a', '#ff8a5c', 0.0, '#8f8fd0', 0.62, '#8a6a90', '#f4ded8', .55, 1.10],
  [0.07, 5, '#3f62b4', '#c597bf', '#ffc09a', '#ff9a5e', 1.9, '#b3a4dc', 0.62, '#b0897f', '#fbe9e0', .16, 1.02],
  [0.22, 27, '#2f7edb', '#86c0f2', '#e6eef2', '#ffdcae', 1.30, '#9cc6f6', 0.40, '#c9b8a6', '#fdf3e8', 0, 1.0],
  [0.45, 58, '#1f74dc', '#6db4f3', '#d6ecfa', '#fff1da', 0.86, '#93c4fa', 0.36, '#cfc6b8', '#fff8ef', 0, 1.0],
  [0.62, 34, '#2c74d2', '#8abbe6', '#ffe9c2', '#ffdc9c', 1.18, '#9dbff0', 0.38, '#d3b896', '#fff1dc', 0, 1.0],
  [0.73, 14, '#3f69c0', '#d8a9a8', '#ffb964', '#ffa548', 1.75, '#a9a0dc', 0.46, '#d49a72', '#ffe6cd', .06, 1.0],
  [0.81, 3, '#38409a', '#cf6491', '#ff7c43', '#ff6a30', 2.1, '#a183c4', 0.66, '#c76f66', '#ffdccb', .30, 1.05],
  [0.87, -4, '#1e2266', '#8a3f94', '#f4587c', '#ff5a50', 0.0, '#7d68c4', 0.60, '#7a4a7c', '#efd2df', .66, 1.12],
  [1.00, -14, '#050a26', '#111c55', '#33387f', '#7f9cff', 0.0, '#4a5cb4', 0.52, '#2b3068', '#cfd6f4', 1, 1.18],
].map(k => k.map(v => typeof v === 'string' ? lin(v) : v));

function dayAt(d) { // past 1 the night turns back into first light (1.2 = 0)
  if (d > 1) { const t = clamp((d - 1) / .2), z = DAY[DAY.length - 1]; return z.map((v, k) => v.isColor ? v.clone().lerp(DAY[0][k], t) : mix(v, DAY[0][k], t)); }
  d = clamp(d);
  let i = 0;
  while (i < DAY.length - 2 && DAY[i + 1][0] < d) i++;
  const a = DAY[i], b = DAY[i + 1], t = clamp((d - a[0]) / (b[0] - a[0]));
  return a.map((v, k) => v.isColor ? v.clone().lerp(b[k], t) : mix(v, b[k], t));
}

const SKY_GLSL = /* glsl */`
uniform vec3 uSkyTop, uSkyMid, uSkyLow, uSun, uSunTint;
uniform float uNight, uTime;
uniform sampler2D uSalt;
vec3 skyBase(vec3 d) {
  float h = max(d.y, 0.);
  vec3 c = mix(uSkyLow, uSkyMid, smoothstep(0., .22, h));
  c = mix(c, uSkyTop, smoothstep(.12, .75, h));
  float s = max(dot(d, uSun), 0.), up = smoothstep(-.16, .02, uSun.y);
  c += uSunTint * (pow(s, 6.) * .16 + pow(s, 48.) * .34) * up;
  return c;
}`;
const SHADOW_GLSL = /* glsl */`
uniform mediump sampler2DShadow uShadow;
uniform mat4 uShadowM;
uniform float uShadowSoft;
float shadowAt(vec3 w) {
  vec4 q = uShadowM * vec4(w, 1.);
  vec3 p = q.xyz / q.w * .5 + .5;
  if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1. || p.z > 1.) return 1.;
  p.z -= .0012;
  float e = uShadowSoft;
#ifdef FILM
  return texture(uShadow, p); // softened by the moving light of the sub-frames
#else
  return .25 * (texture(uShadow, p + vec3(e, e * .4, 0.)) + texture(uShadow, p + vec3(-e * .4, e, 0.))
    + texture(uShadow, p + vec3(-e, -e * .4, 0.)) + texture(uShadow, p + vec3(e * .4, -e, 0.)));
#endif
}`;
const FOG_GLSL = /* glsl */`
uniform vec3 uFogCol; uniform vec2 uFog;
vec3 fogged(vec3 c, float dist) { return mix(uFogCol, c, exp(-pow(max(dist - uFog.x, 0.) * uFog.y, 1.4))); }`;

/** Place, scale and colour of one copy in a swarm: iA = (position, turn), iB = (scale, emission), iC = (colour, opacity).
 *  Software rendering draws every instance as a call of its own, so the films use one big geometry and a data texture. */
export const COPY_GLSL = /* glsl */`
#ifdef FILM
in float iId; uniform highp sampler2D uCopies;
#define COPY vec4 iA = texelFetch(uCopies, ivec2(0, int(iId)), 0), iB = texelFetch(uCopies, ivec2(1, int(iId)), 0), iC = texelFetch(uCopies, ivec2(2, int(iId)), 0);
#else
in vec4 iA, iB, iC;
#define COPY
#endif
vec3 turned(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }
vec3 placed(vec3 p, vec4 a, vec4 b) { return turned(p * b.xyz, a.w) + a.xyz; }
`;

const FULL = `out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

export class Stage {
  /** film: accumulate `samples` jittered sub-frames, each at `low` x the output size, into one sharp frame with soft
   *  light, depth of field and motion blur; live: one multisampled pass. */
  constructor(canvas, { film = false, samples = 8, mirror = true, shadow = 2048, reflect = .5, bloom = true, low = 2 / 3 } = {}) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance',
      preserveDrawingBuffer: film });
    this.r.autoClear = false;
    this.r.outputColorSpace = THREE.LinearSRGBColorSpace;
    Object.assign(this, { film, samples, low: film ? low : 1, mirror, reflectScale: reflect, bloomOn: bloom, wet: .25, day: .3, sunAz: -.6,
      time: 0, focus: new THREE.Vector3(), shadowRadius: 30, bloom: .55, vignette: .28, grain: film ? .012 : 0,
      aperture: 0, fog: [70, .011], frame: 0, night: 0 });
    this.scene = new THREE.Scene();
    this.swarms = new Set();
    this.cam = { pos: new THREE.Vector3(0, 12, 30), at: new THREE.Vector3(), fov: 32, roll: 0, shift: 0 };
    this.camera = new THREE.PerspectiveCamera(32, 1, .3, 900);
    this.mirrorCam = new THREE.PerspectiveCamera(32, 1, .3, 900);
    this.sunCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 220);
    this.sunCam.layers.set(1);
    this.mirrorCam.layers.set(2);
    const v = x => ({ value: x });
    this.u = {
      uSkyTop: v(lin('#000')), uSkyMid: v(lin('#000')), uSkyLow: v(lin('#000')), uSun: v(new THREE.Vector3(0, 1, 0)),
      uSunTint: v(lin('#fff')), uSunCol: v(lin('#fff')), uAmbSky: v(lin('#fff')), uAmbLow: v(lin('#fff')),
      uSaltCol: v(lin('#fff')), uFogCol: v(lin('#fff')), uFog: v(new THREE.Vector2()), uNight: v(0), uTime: v(0),
      uShadow: v(null), uShadowM: v(new THREE.Matrix4()), uShadowSoft: v(1 / shadow), uSalt: v(null), uRefl: v(null),
      uReflM: v(new THREE.Matrix4()), uWet: v(.25), uMirror: v(mirror ? 1 : 0), uStars: v(1),
    };
    this.shadowRT = new THREE.WebGLRenderTarget(shadow, shadow, { depthBuffer: true, colorSpace: '' });
    this.shadowRT.depthTexture = new THREE.DepthTexture(shadow, shadow, THREE.UnsignedIntType);
    this.shadowRT.depthTexture.compareFunction = THREE.LessEqualCompare;
    this.shadowRT.depthTexture.minFilter = this.shadowRT.depthTexture.magFilter = THREE.LinearFilter;
    this.u.uShadow.value = this.shadowRT.depthTexture;
    this.depthMat = this.mat(`${COPY_GLSL} void main(){ COPY gl_Position = projectionMatrix * viewMatrix * vec4(placed(position, iA, iB), 1.); }`,
      'void main(){}', {}, { colorWrite: false, side: THREE.DoubleSide });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.flat = new THREE.Scene();
    this.flat.add(this.quad);
    this.flatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._salt();
    this._land();
    this._post();
  }

  mat(vertexShader, fragmentShader, uniforms = {}, more = {}) {
    return new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...this.u, uCopies: { value: null }, ...uniforms },
      glslVersion: THREE.GLSL3, defines: this.film ? { FILM: 1 } : {}, ...more });
  }

  /** Tiling texture of the salt crust: r grain, g raised cell edges, b slow noise, a clouds. */
  _salt() {
    const n = this.film ? 1024 : 512;
    const rt = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping, anisotropy: this.film ? 1 : 8 });
    const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FULL, fragmentShader: /* glsl */`
      in vec2 vUv; out vec4 o;
      vec2 h2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
      float vn(vec2 p, float w){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        float a = h2(mod(i, w)).x, b = h2(mod(i+vec2(1,0), w)).x, c = h2(mod(i+vec2(0,1), w)).x, d = h2(mod(i+vec2(1,1), w)).x;
        return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
      float fbm(vec2 p, float w){ float s = 0., a = .5; for(int i=0;i<5;i++){ s += a*vn(p, w); p *= 2.; w *= 2.; a *= .5; } return s; }
      void main(){
        vec2 p = vUv * 12.; vec2 q = p + (vec2(fbm(vUv*8., 8.), fbm(vUv*8.+3., 8.)) - .5) * .7;
        vec2 ip = floor(q); float d1 = 9., d2 = 9.;
        for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++) { vec2 c = ip + vec2(x,y);
          vec2 e = c + .5 + (h2(mod(c, 12.)) - .5) * .72 - q; float d = length(e);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
        float edge = 1. - smoothstep(.0, .13, d2 - d1);
        float cl = fbm(vUv * vec2(5., 5.), 5.);
        o = vec4(fbm(vUv * 48., 48.), edge * (.55 + .45 * vn(vUv*36., 36.)), fbm(vUv * 6., 6.), smoothstep(.48, .78, cl));
      }` });
    this.quad.material = m;
    this.r.setRenderTarget(rt);
    this.r.render(this.flat, this.flatCam);
    this.r.setRenderTarget(null);
    this.u.uSalt.value = rt.texture;
  }

  _land() {
    const sky = this.sky = new THREE.Mesh(new THREE.SphereGeometry(700, 48, 24), this.mat(/* glsl */`
      out vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.);
        gl_Position = p.xyww; }`, /* glsl */`
      precision highp float; in vec3 vD; out vec4 o; ${SKY_GLSL}
      uniform float uStars; float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      void main(){
        vec3 d = normalize(vD), c = skyBase(d);
        if (d.y > .015) {
          vec2 q = d.xz / (d.y + .16) * .085;
          float cl = texture(uSalt, q + vec2(uTime * .0009, 0.)).a * .7 + texture(uSalt, q * 2.3 - vec2(uTime * .0013, .3)).a * .35;
          cl *= smoothstep(.015, .16, d.y) * (1. - smoothstep(.5, .95, d.y)) * (1. - uNight * .72);
          vec3 lit = mix(uSkyLow, vec3(1.), .42) * 1.02 + uSunTint * pow(max(dot(d, uSun), 0.), 5.) * .5;
          c = mix(c, lit, cl * .62);
        }
        float s = dot(d, uSun);
        c += uSunTint * (smoothstep(.99925, .99965, s) * 9. + pow(max(s, 0.), 700.) * 1.6) * step(-.02, uSun.y);
        if (uNight > .02 && d.y > .0) {
          vec3 g = d * 210., id = floor(g); float r = hash(id);
          float st = step(.9935, r) * smoothstep(.42, .0, length(fract(g) - .5)) * (.4 + .6 * fract(r * 917.));
          c += vec3(.86, .92, 1.) * st * 2.4 * smoothstep(.35, .95, uNight) * uStars * smoothstep(.02, .22, d.y) * (.75 + .25 * sin(uTime * 2. + r * 5e3));
          float band = exp(-pow(dot(d, normalize(vec3(.42, .34, .84))) * 3.6, 2.));
          c += vec3(.30, .33, .62) * band * uNight * .20 * (.5 + texture(uSalt, d.xz * .7).b);
        }
        o = vec4(c, 1.); }`, {}, { side: THREE.BackSide, depthWrite: false }));
    sky.frustumCulled = false;
    sky.renderOrder = 5;
    sky.layers.enable(2);

    // far ridges, paler with distance
    const pos = [], shade = [], idx = [];
    [[330, 17, .34, 3.1], [420, 31, .62, 1.7], [540, 52, .84, .6]].forEach(([rad, h, pale, seed]) => {
      const n = 900, base = pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const a = i / n * Math.PI * 2, k = x => Math.sin(a * x + seed * x);
        const y = h * Math.max(.05, .42 + .26 * k(3) + .2 * k(7) + .12 * k(17) + .07 * k(41) + .04 * k(89));
        pos.push(Math.cos(a) * rad, -1, Math.sin(a) * rad, Math.cos(a) * rad, y, Math.sin(a) * rad);
        shade.push(pale + .12, pale);
        if (i < n) idx.push(base + 2 * i, base + 2 * i + 1, base + 2 * i + 2, base + 2 * i + 1, base + 2 * i + 3, base + 2 * i + 2);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
    g.setIndex(idx);
    const ridges = new THREE.Mesh(g, this.mat(/* glsl */`
      in float shade; out float vS; void main(){ vS = shade; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
      /* glsl */`precision highp float; in float vS; out vec4 o; uniform vec3 uFogCol, uAmbSky, uSkyTop;
      void main(){ o = vec4(mix(mix(uAmbSky, uSkyTop, .6) * .55, uFogCol, vS), 1.); }`, {}, { side: THREE.DoubleSide }));
    ridges.frustumCulled = false;
    ridges.layers.enable(2);

    // In many small cells: over two huge triangles the depth of the ground is so inexact that it hides the light lying on it.
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400, 128, 128).rotateX(-Math.PI / 2), this.mat(/* glsl */`
      out vec3 vW; out vec4 vR; uniform mat4 uReflM;
      void main(){ vW = (modelMatrix * vec4(position, 1.)).xyz; vR = uReflM * vec4(vW, 1.);
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`, /* glsl */`
      precision highp float; in vec3 vW; in vec4 vR; out vec4 o;
      uniform vec3 uSunCol, uAmbSky, uSaltCol; uniform sampler2D uRefl; uniform float uWet, uMirror;
      ${SKY_GLSL}${SHADOW_GLSL}${FOG_GLSL}
      void main(){
        vec3 v = cameraPosition - vW; float dist = length(v); v /= dist;
        vec2 p = vW.xz / 15.; vec4 a = texture(uSalt, p), b = texture(uSalt, vW.xz / 71. + .31);
        float far = smoothstep(130., 20., dist);
        float em = (a.g - texture(uSalt, p + uSun.xz * .0055).g) * far;
        float sh = shadowAt(vW);
        vec3 alb = uSaltCol * (.80 + .10 * a.r + .09 * a.g + .10 * (b.b - .5));
        float ndl = max(uSun.y, 0.);
        vec3 c = alb * (uSunCol * (ndl * .92 + .05 * step(.0, uSun.y)) * sh * (1. + em * 1.5) + uAmbSky * (1. - .10 * a.g));
        float wet = smoothstep(.62, .30, b.b + a.g * .28 - uWet + .12) * smoothstep(0., .2, uWet);
        float fr = .03 + .97 * pow(1. - max(v.y, 0.), 4.);
        vec3 rd = reflect(-v, vec3(0., 1., 0.)); vec3 sky = skyBase(rd);
        if (uMirror > .5) { vec2 q = vR.xy / vR.w * .5 + .5; q += (a.rg - vec2(.5, .3)) * .010 * (1. - wet * .8);
          sky = texture(uRefl, clamp(q, .002, .998)).rgb; }
        c = mix(c, sky, clamp(fr * (.40 + .60 * wet) + wet * .12, 0., .96));
        o = vec4(fogged(c, dist), 1.); }`));
    ground.frustumCulled = false;
    ground.renderOrder = 4; // after the solids, so that what they hide is never shaded; before the sky and all glass
    this.ground = ground;
    this.scene.add(ground, ridges, sky);
  }

  _post() {
    const q = (frag, uniforms = {}, more = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FULL,
      fragmentShader: 'precision highp float; in vec2 vUv; out vec4 o;' + frag, uniforms, depthTest: false,
      depthWrite: false, ...more });
    const t = () => ({ value: null });
    this.pp = {
      add: q(`uniform sampler2D tex; uniform vec2 px, jit; void main(){ vec2 p = vUv * px, c = floor(p + jit) + .5, d = c - jit - p;
        vec3 q = min(texelFetch(tex, ivec2(clamp(c, vec2(0.), px - 1.)), 0).rgb, vec3(24.));
        float w = exp(-dot(d, d) * 3.2) / (1. + .35 * max(q.r, max(q.g, q.b))); o = vec4(q * w, w); }`,
        { tex: t(), px: { value: new THREE.Vector2() }, jit: { value: new THREE.Vector2() } }, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
          blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true }),
      // four taps cover the whole 4 x 4 block, so that small lamps do not flicker as they cross pixels
      bright: q(`uniform sampler2D tex; uniform vec2 px; uniform float uLo; vec3 tap(vec2 d){ vec4 t = texture(tex, vUv + d * px); vec3 c = min(t.rgb / max(t.a, 1e-4), vec3(12.));
        return c * smoothstep(uLo, uLo + .9, max(c.r, max(c.g, c.b))); }
        void main(){ o = vec4((tap(vec2(1.)) + tap(vec2(-1.)) + tap(vec2(1., -1.)) + tap(vec2(-1., 1.))) * .25, 1.); }`, { tex: t(), px: { value: new THREE.Vector2() }, uLo: { value: 1.05 } }),
      down: q(`uniform sampler2D tex; uniform vec2 px; void main(){ vec3 c = texture(tex, vUv).rgb * 4.;
        c += texture(tex, vUv + px).rgb + texture(tex, vUv - px).rgb + texture(tex, vUv + px * vec2(1, -1)).rgb
          + texture(tex, vUv + px * vec2(-1, 1)).rgb; o = vec4(c / 8., 1.); }`, { tex: t(), px: { value: new THREE.Vector2() } }),
      up: q(`uniform sampler2D tex, low; uniform vec2 px; void main(){ vec3 c = vec3(0.);
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
          c += texture(low, vUv + vec2(x, y) * px).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.);
        o = vec4(texture(tex, vUv).rgb + c / 16. * .92, 1.); }`, { tex: t(), low: t(), px: { value: new THREE.Vector2() } }),
      out: q(`uniform sampler2D tex, glow; uniform float uExp, uBloom, uVig, uGrain, uSeed;
        vec3 tone(vec3 c){ c *= uExp; float l = max(c.r, max(c.g, c.b)); const float s = .72;
          if (l > s) { float n = 1. - (1. - s) * (1. - s) / (l + 1. - 2. * s); c *= n / l;
            float g = 1. - 1. / (.13 * (l - n) + 1.); c = mix(c, vec3(n), g); } return c; }
        void main(){ vec4 t = texture(tex, vUv); vec3 c = t.rgb / max(t.a, 1e-4) + texture(glow, vUv).rgb * uBloom;
          vec2 q = vUv - .5; c *= 1. - uVig * smoothstep(.18, .75, dot(q, q) * 1.7);
          c = tone(c); c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
          c = mix(c, c * c * (3. - 2. * c), .20);
          c += (fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - .5) * uGrain;
          o = vec4(c, 1.); }`, { tex: t(), glow: t(), uExp: { value: 1 }, uBloom: { value: .5 }, uVig: { value: .3 },
        uGrain: { value: 0 }, uSeed: { value: 0 } }),
    };
  }

  size(w, h) {
    if (this.w === w && this.h === h) return;
    Object.assign(this, { w, h });
    this.r.setSize(w, h, false);
    for (const x of [this.main, this.acc, this.refl, ...(this.mips || [])]) x?.dispose();
    const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.max(2, Math.round(w)), Math.max(2, Math.round(h)),
      { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    this.main = rt(w * this.low, h * this.low, { depthBuffer: true, samples: this.film ? 0 : 4 });
    this.acc = this.film ? rt(w, h) : null;
    const m = this.mirror ? this.low * this.reflectScale : 0;
    this.refl = rt(w * m, h * m, { depthBuffer: true });
    this.u.uRefl.value = this.refl.texture;
    this.mips = [];
    for (let i = 0, a = w / 4, b = h / 4; i < 5 && b > 8; i++, a /= 2, b /= 2) this.mips.push(rt(a, b), rt(a, b));
  }

  _pass(mat, target, clear = true) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    if (clear) this.r.clear();
    this.r.render(this.flat, this.flatCam);
  }

  _aim(cam, lens, jitter, flip) {
    const c = this.cam, up = new THREE.Vector3(0, 1, 0);
    cam.fov = c.fov;
    cam.aspect = this.w / this.h;
    cam.position.copy(c.pos);
    const f = c.at.clone().sub(c.pos).normalize(), r = f.clone().cross(up).normalize(), u = r.clone().cross(f);
    if (lens) cam.position.addScaledVector(r, lens[0]).addScaledVector(u, lens[1]);
    const at = c.at.clone();
    if (flip) { cam.position.y *= -1; at.y *= -1; }
    cam.up.copy(up).applyAxisAngle(f, c.roll);
    cam.lookAt(at);
    cam.updateProjectionMatrix();
    const e = cam.projectionMatrix.elements;
    e[9] += c.shift * 2 * (flip ? -1 : 1);
    if (jitter) { e[8] -= jitter[0] * 2 / this.main.width; e[9] -= jitter[1] * 2 / this.main.height; }
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.updateMatrixWorld();
  }

  _light(jx, jy) {
    const k = dayAt(this.day), el = k[1] * Math.PI / 180, az = mix(1.05, -1.0, clamp((this.day - .02) / .82)) + this.sunAz * 0;
    const u = this.u, sun = u.uSun.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    // high sun swings behind the camera so that noon is front-lit, dawn and dusk back-lit
    const back = smooth(12, 45, k[1]);
    sun.z = mix(sun.z, Math.abs(sun.z) * .55 + .18, back);
    sun.normalize();
    u.uSkyTop.value.copy(k[2]); u.uSkyMid.value.copy(k[3]); u.uSkyLow.value.copy(k[4]); u.uSunTint.value.copy(k[5]);
    u.uSunCol.value.copy(k[5]).multiplyScalar(k[6]); u.uAmbSky.value.copy(k[7]).multiplyScalar(k[8]);
    u.uAmbLow.value.copy(k[9]).multiplyScalar(k[8]); u.uSaltCol.value.copy(k[10]); u.uNight.value = k[11];
    u.uFogCol.value.copy(k[4]).lerp(k[3], .25); u.uFog.value.set(this.fog[0], this.fog[1]);
    u.uTime.value = this.time; u.uWet.value = this.wet;
    this.exposure = k[12];
    this.night = k[11];
    const s = this.sunCam, R = this.shadowRadius, dir = sun.clone();
    dir.y = Math.max(dir.y, .075);
    dir.x += jx; dir.z += jy;
    dir.normalize();
    s.left = s.bottom = -R; s.right = s.top = R;
    s.position.copy(this.focus).addScaledVector(dir, 110);
    s.up.set(0, 1, 0);
    s.lookAt(this.focus);
    s.updateProjectionMatrix();
    s.updateMatrixWorld();
    u.uShadowM.value.multiplyMatrices(s.projectionMatrix, s.matrixWorldInverse);
  }

  /** Tell every swarm what the camera sees, so that it draws only that. */
  _pack() {
    const { pos, at, fov } = this.cam, f = at.clone().sub(pos).normalize(), q = Math.hypot(f.x, f.z) || 1, tan = Math.tan(fov * Math.PI / 360);
    const view = { x: pos.x, y: pos.y, z: pos.z, fx: f.x, fy: f.y, fz: f.z, rx: -f.z / q, rz: f.x / q, wide: tan * this.w / this.h, px: this.h / 2 / tan };
    for (const s of this.swarms) if (s.mesh.visible) s.pack(view);
  }

  _draw(target) {
    const r = this.r, sc = this.scene;
    if (this.day < .86 && this.night < .6) {
      r.setRenderTarget(this.shadowRT);
      r.clear();
      sc.overrideMaterial = this.depthMat;
      r.render(sc, this.sunCam);
      sc.overrideMaterial = null;
    } else { r.setRenderTarget(this.shadowRT); r.clear(); }
    if (this.mirror) { r.setRenderTarget(this.refl); r.clear(); this.u.uStars.value = clamp(1.2 - this.cam.pos.y / 7); r.render(sc, this.mirrorCam); this.u.uStars.value = 1; }
    r.setRenderTarget(target);
    r.clear();
    r.render(sc, this.camera);
  }

  /** Draw one frame. `update(dt)` poses the scene at `dt` seconds after the frame time (used for motion blur). */
  render(update = () => {}, shutter = 0) {
    const n = this.film ? this.samples : 1, post = this.pp;
    if (this.film) { this.r.setRenderTarget(this.acc); this.r.setClearColor(0, 0); this.r.clear(); this.r.setClearColor(0, 1); }
    for (let i = 0; i < n; i++) {
      update(n > 1 ? shutter * (i + .5) / n : 0);
      const a = i * 2.39996, rad = Math.sqrt((i + .5) / n), dx = Math.cos(a) * rad, dy = Math.sin(a) * rad;
      const hx = (i * .5 + .25) % 1 - .5, hy = (i * .618034 + .3) % 1 - .5;
      this._light(n > 1 ? dx * .032 : 0, n > 1 ? dy * .032 : 0);
      const lens = n > 1 && this.aperture ? [dx * this.aperture, dy * this.aperture] : null;
      this._aim(this.camera, lens, this.film ? [hx, hy] : null, false);
      if (this.mirror) {
        this._aim(this.mirrorCam, lens, this.film ? [hx, hy] : null, true);
        this.u.uReflM.value.multiplyMatrices(this.mirrorCam.projectionMatrix, this.mirrorCam.matrixWorldInverse);
      }
      this._pack();
      this._draw(this.main);
      if (this.film) { const v = post.add.uniforms; v.tex.value = this.main.texture; v.px.value.set(this.main.width, this.main.height); v.jit.value.set(hx, hy); this._pass(post.add, this.acc, false); }
    }
    const src = (this.film ? this.acc : this.main).texture;
    if (this.bloomOn) this._bloom(src);
    const o = post.out.uniforms;
    o.tex.value = src;
    o.glow.value = this.bloomOn ? this.mips[1].texture : null;
    o.uExp.value = this.exposure;
    o.uBloom.value = this.bloomOn ? this.bloom * mix(.55, .95, this.night) : 0;
    o.uVig.value = this.vignette;
    o.uGrain.value = this.grain;
    o.uSeed.value = this.frame++ % 97;
    this._pass(post.out, null);
  }

  _bloom(src) {
    const { bright, down, up } = this.pp, m = this.mips, L = m.length / 2;
    bright.uniforms.tex.value = src;
    bright.uniforms.px.value.set(1 / this.w, 1 / this.h);
    this._pass(bright, m[0]);
    for (let i = 1; i < L; i++) {
      down.uniforms.tex.value = m[2 * i - 2].texture;
      down.uniforms.px.value.set(1 / m[2 * i - 2].width, 1 / m[2 * i - 2].height);
      this._pass(down, m[2 * i]);
    }
    for (let i = L - 2; i >= 0; i--) {
      const low = i === L - 2 ? m[2 * L - 2] : m[2 * i + 3];
      up.uniforms.tex.value = m[2 * i].texture;
      up.uniforms.low.value = low.texture;
      up.uniforms.px.value.set(1 / low.width, 1 / low.height);
      this._pass(up, m[2 * i + 1]);
    }
  }

  /** Screen position (px) of a world point in the last frame. */
  project(x, y, z) {
    const p = new THREE.Vector3(x, y, z).project(this.camera);
    return [(p.x * .5 + .5) * this.w, (.5 - p.y * .5) * this.h, p.z];
  }
}

// ---- lit solids ------------------------------------------------------------------------------------------------

/** Lit, shadowed material for swarms. Vertex attributes: color, tint (how much of the copy's own colour), glow. */
export function solid(stage, { transparent = false } = {}) {
  return stage.mat(/* glsl */`
    in vec3 color; in float tint, glow; out vec3 vN, vW, vC; out vec2 vE; ${COPY_GLSL}
    void main(){ COPY
      vW = placed(position, iA, iB); vN = turned(normal / iB.xyz, iA.w);
      vC = mix(color, iC.rgb, tint); vE = vec2(max(iB.w * tint, glow), iC.a);
      gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`, /* glsl */`
    precision highp float; in vec3 vN, vW, vC; in vec2 vE; out vec4 o;
    uniform vec3 uSunCol, uAmbSky, uAmbLow; ${SKY_GLSL}${SHADOW_GLSL}${FOG_GLSL}
    void main(){
      vec3 n = normalize(vN), v = cameraPosition - vW; float dist = length(v); v /= dist;
      float l = dot(n, uSun), sh = l > 0. ? shadowAt(vW + n * .03) : 0.;
      vec3 c = vC * (uSunCol * max(l, 0.) * sh * .82 + mix(uAmbLow, uAmbSky, n.y * .5 + .5) * 1.06 * (.72 + .28 * smoothstep(0., .5, vW.y)));
      float f = pow(1. - max(dot(n, v), 0.), 4.);
      c = mix(c, skyBase(reflect(-v, n)), f * .55 + .035);
      c += uSunCol * pow(max(dot(n, normalize(uSun + v)), 0.), 90.) * sh * .5;
      c += vC * vE.x * (1. + 1.6 * uNight);
      o = vec4(fogged(c, dist), vE.y); }`, {}, { transparent, depthWrite: true });
}

/** One plain geometry with a copy of `base` for every row of `rows`: {name: [size, values]}. */
export function spread(base, rows) {
  const g = new THREE.BufferGeometry(), V = base.attributes.position.count, I = base.index.array, [size, first] = Object.values(rows)[0], n = first.length / size;
  for (const [name, a] of Object.entries(base.attributes)) {
    const out = new Float32Array(n * a.array.length);
    for (let i = 0; i < n; i++) out.set(a.array, i * a.array.length);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  for (const [name, [k, v]] of Object.entries(rows)) {
    const out = new Float32Array(n * V * k);
    for (let i = 0; i < n * V; i++) for (let c = 0; c < k; c++) out[i * k + c] = v[Math.floor(i / V) * k + c];
    g.setAttribute(name, new THREE.BufferAttribute(out, k));
  }
  const idx = new Uint32Array(n * I.length);
  for (let i = 0; i < idx.length; i++) idx[i] = I[i % I.length] + Math.floor(i / I.length) * V;
  return g.setIndex(new THREE.BufferAttribute(idx, 1));
}

export class Swarm {
  /** Many copies of one solid, each with its own place, colour, emission and opacity. Copies that are out of sight are not
   *  drawn, and copies smaller than about 44 px use the simpler solid `far`. */
  constructor(stage, geometry, count, material, { shadow = true, reflect = true, far = null } = {}) {
    Object.assign(this, { count, all: new Float32Array(count * 12), big: new Float32Array(count), reach: shadow ? 9 : 1 }); // reach: how far out of sight a copy may still cast a shadow into view
    this.all.forEach((_, i, a) => { a[i] = i % 12 > 7 ? 1 : 0; });
    this.lods = [geometry, far].filter(Boolean).map(solid => {
      const g = solid.attributes.tint ? solid : merge([[solid, '#fff', 1]]), l = { n: 0, size: g.index.count, data: new Float32Array(count * 12) }; // plain: all the copy's own colour
      if (stage.film) {
        l.mesh = new THREE.Mesh(spread(g, { iId: [1, Array.from({ length: count }, (_, i) => i)] }), material);
        l.buffer = new THREE.DataTexture(l.data, 3, count, THREE.RGBAFormat, THREE.FloatType);
        l.mesh.onBeforeRender = (r, s, c, geo, m) => { m.uniforms.uCopies.value = l.buffer; m.uniformsNeedUpdate = true; };
      } else {
        l.mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry().copy(g), material);
        l.buffer = new THREE.InstancedInterleavedBuffer(l.data, 12).setUsage(THREE.DynamicDrawUsage);
        ['iA', 'iB', 'iC'].forEach((name, k) => l.mesh.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(l.buffer, 4, 4 * k)));
      }
      l.mesh.frustumCulled = false;
      if (shadow) l.mesh.layers.enable(1);
      if (reflect) l.mesh.layers.enable(2);
      return l;
    });
    geometry.computeBoundingSphere();
    this.rad = geometry.boundingSphere.center.length() + geometry.boundingSphere.radius;
    this.mesh = this.lods[0].mesh;
    if (far) { this.mesh = new THREE.Group(); this.mesh.add(...this.lods.map(l => l.mesh)); }
    stage.swarms.add(this);
  }
  set(i, x, y, z, ry = 0, sx = 1, sy = sx, sz = sx) {
    const a = this.all, m = 12 * i;
    a[m] = x; a[m + 1] = y; a[m + 2] = z; a[m + 3] = ry; a[m + 4] = sx; a[m + 5] = sy; a[m + 6] = sz;
    this.big[i] = Math.min(sx, sy, sz) < 1e-3 ? 0 : Math.max(sx, sy, sz);
  }
  color(i, c, emission = 0, alpha = 1) {
    const a = this.all, m = 12 * i;
    a[m + 7] = emission; a[m + 8] = c.r; a[m + 9] = c.g; a[m + 10] = c.b; a[m + 11] = alpha;
  }
  /** Copy what the camera sees to the graphics card. */
  pack(v) {
    const { all, big, lods } = this, near = lods[0], far = lods[1] || near, slope = Math.hypot(1, v.wide);
    near.n = far.n = 0;
    for (let i = 0; i < this.count; i++) {
      if (!big[i]) continue;
      const m = 12 * i, x = all[m] - v.x, z = all[m + 2] - v.z, d = x * v.fx + (all[m + 1] - v.y) * v.fy + z * v.fz, r = this.rad * big[i] + this.reach;
      if (d < -r || Math.abs(x * v.rx + z * v.rz) > Math.max(d, 0) * v.wide + r * slope) continue;
      const l = big[i] * v.px < 44 * d ? far : near;
      for (let k = 0, o = 12 * l.n++; k < 12; k++) l.data[o + k] = all[m + k];
    }
    for (const { mesh, n, size, buffer } of lods) {
      if (buffer.isTexture) mesh.geometry.setDrawRange(0, n * size);
      else { mesh.geometry.instanceCount = n; buffer.clearUpdateRanges(); buffer.addUpdateRange(0, n * 12); }
      buffer.needsUpdate = n > 0;
    }
  }
}

/** Merge parts [geometry, colour, tint, glow] into one indexed geometry with the attributes `solid` reads. */
export function merge(parts) {
  const seen = new Map(), pos = [], nor = [], col = [], tint = [], glow = [], idx = [];
  for (const [g, c, t = 0, e = 0] of parts) {
    const k = lin(c), p = g.attributes.position.array, n = g.attributes.normal.array, id = i => g.index ? g.index.array[i] : i;
    for (let i = 0; i < (g.index || g.attributes.position).count; i++) {
      const j = id(i) * 3, key = [p[j], p[j + 1], p[j + 2], n[j], n[j + 1], n[j + 2]].map(v => Math.round(v * 2e3)).join() + c + t;
      if (!seen.has(key)) {
        seen.set(key, pos.length / 3);
        pos.push(p[j], p[j + 1], p[j + 2]); nor.push(n[j], n[j + 1], n[j + 2]);
        col.push(k.r, k.g, k.b); tint.push(t); glow.push(e);
      }
      idx.push(seen.get(key));
    }
  }
  const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.Float32BufferAttribute(a, n);
  g.setAttribute('position', f(pos, 3)); g.setAttribute('normal', f(nor, 3)); g.setAttribute('color', f(col, 3));
  g.setAttribute('tint', f(tint, 1)); g.setAttribute('glow', f(glow, 1));
  g.setIndex(idx);
  return g;
}

/** Outline of a skill's shape with "radius" 1. */
export function skillShape(k, r = 1) {
  const s = new THREE.Shape(), pts = [];
  if (k === 0) { s.absarc(0, 0, r * .92, 0, Math.PI * 2); return s; }
  if (k === 1) for (let i = 0; i < 3; i++) pts.push([Math.sin(i * 2.0944) * r * 1.16, Math.cos(i * 2.0944) * r * 1.16 - .16 * r]);
  if (k === 2) pts.push([-.82, -.82], [.82, -.82], [.82, .82], [-.82, .82]);
  if (k === 3) { const a = .36, b = 1.02; pts.push([-a, -b], [a, -b], [a, -a], [b, -a], [b, a], [a, a], [a, b], [-a, b], [-a, a], [-b, a], [-b, -a], [-a, -a]); }
  if (k === 4) for (let i = 0; i < 10; i++) { const q = i % 2 ? .52 : 1.16; pts.push([Math.sin(i * .62832) * q, Math.cos(i * .62832) * q]); }
  const m = k === 1 ? 1 : r;
  pts.forEach(([x, y], i) => i ? s.lineTo(x * m, y * m) : s.moveTo(x * m, y * m));
  s.closePath();
  return s;
}

/** A skill's shape as a solid standing on y = 0 (height h, flat side up). */
export function skillSolid(k, r, h, bevel = .12, curve = 10) {
  const g = new THREE.ExtrudeGeometry(skillShape(k), { depth: Math.max(.01, h / r - 2 * bevel), bevelEnabled: bevel > 0, bevelSize: bevel,
    bevelThickness: bevel, bevelSegments: 1, curveSegments: curve, bevelOffset: -bevel });
  g.translate(0, 0, bevel).scale(r, r, r).rotateX(-Math.PI / 2);
  return g;
}
