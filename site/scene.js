// The 3D ride behind the home page. Each .chapter in index.html has a pose here;
// scrolling blends from one pose to the next while the road keeps moving.
import * as THREE from "./lib/three.module.min.js";
import { car } from "./vehicles.js";

const { PI, sin, cos, min, max, abs, floor } = Math;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(20261);

const BLUE = "#2e9bff", PINK = "#ff2e93";
const rgb = hex => { const n = parseInt(hex.slice(1), 16); return new THREE.Vector3((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };

/* ------------------------------------------------------------------ renderer */

const canvas = document.getElementById("stage");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 700);

// shared by every shader; colours stay in sRGB from texture to screen
const G = {
  uTime: { value: 0 }, uTravel: { value: 0 }, uNeon: { value: 0 }, uSpeed: { value: 0 },
  uAccent: { value: rgb(BLUE) }, uBend: { value: new THREE.Vector2() },
  uCar: { value: new THREE.Vector4(0, -60, 1, 0) },   // x, z, visible, brake
  uPulse: { value: new THREE.Vector4(0, 0, 0, 0) },   // x, z, strength
  uSky: { value: new THREE.Vector4(0, 0, 0, 0) },     // day, sunset, rain, snow (all 0 = clear night)
};
const COMMON = `
  uniform float uTime, uTravel, uNeon, uSpeed; uniform vec3 uAccent; uniform vec2 uBend; uniform vec4 uCar, uPulse, uSky;
  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  vec3 sky(vec3 night, vec3 day, vec3 dusk, vec3 rain, vec3 snow){ return night * max(0., 1. - dot(uSky, vec4(1.))) + day*uSky.x + dusk*uSky.y + rain*uSky.z + snow*uSky.w; }
  vec3 horizon(){ return mix(sky(uAccent * .30 + vec3(.0,.012,.04), vec3(.38,.62,.82), vec3(.93,.47,.27), vec3(.085,.125,.18), vec3(.47,.55,.65)), vec3(.86,.30,.40), uNeon); }
  vec4 bend(vec4 p){ float d = max(0., -p.z); p.xy += uBend * d * d; return p; }
  float haze(float z){ return smoothstep(25., 175., -z); }
`;
const mat = (vertexShader, fragmentShader, o = {}) => {
  const { uniforms, ...rest } = o;
  return new THREE.ShaderMaterial({ uniforms: { ...G, ...uniforms }, vertexShader: COMMON + vertexShader, fragmentShader: COMMON + fragmentShader, ...rest });
};
const GLOW = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };

const loader = new THREE.TextureLoader();
const cache = new Map();
function texture(url, premultiply = false) {
  if (cache.has(url)) return cache.get(url);
  const t = loader.load(url, () => { t.ready = true; wake(); });
  t.anisotropy = min(8, renderer.capabilities.getMaxAnisotropy());
  t.generateMipmaps = true; t.premultiplyAlpha = premultiply;
  cache.set(url, t);
  return t;
}

/* ------------------------------------------------------------------ sky, hills, ground */

scene.add(new THREE.Mesh(new THREE.SphereGeometry(400, 48, 32), mat(`
  varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position.z = gl_Position.w * .99999; }`, `
  varying vec3 vD;
  void main(){
    vec3 d = normalize(vD); float h = d.y, az = atan(d.x, -d.z);
    float dark = clamp(1. - uSky.x - uSky.z - uSky.w - uSky.y*.7, 0., 1.);
    vec3 night = mix(horizon(), sky(vec3(.012,.035,.09), vec3(.13,.38,.68), vec3(.55,.20,.32), vec3(.035,.055,.085), vec3(.30,.37,.47)), smoothstep(0., .16, h));
    night = mix(night, sky(vec3(.004,.010,.030), vec3(.035,.16,.40), vec3(.10,.07,.24), vec3(.012,.020,.034), vec3(.16,.21,.29)), smoothstep(.12, .55, h));
    night += vec3(1.,.55,.25) * uSky.y * .7 * exp(-length(vec2(az - .10, (h - .02)*1.6))*5.);
    float cloud = smoothstep(.45, .85, noise(vec2(az*4. + uTime*.02, h*13.)) * .65 + noise(vec2(az*11. - uTime*.03, h*30.)) * .35) * smoothstep(.03, .12, h) * smoothstep(.75, .3, h);
    night = mix(night, sky(night, vec3(.72,.84,.94), vec3(.98,.55,.45), vec3(.10,.13,.17), vec3(.50,.57,.66)), cloud * .6);
    float band = noise(vec2(az*3. + uTime*.03, h*4. - uTime*.02)) * noise(vec2(az*9. - uTime*.05, 2.));
    night += uAccent * band * .30 * smoothstep(.05, .22, h) * smoothstep(.62, .25, h) * dark;
    vec2 g = vec2(az*70., h*90.), id = floor(g); float s = hash(id);
    float star = step(.965, s) * smoothstep(.32, .0, length(fract(g) - .5)) * (.55 + .45*sin(uTime*(1.+s*2.) + s*90.));
    night += star * smoothstep(.06, .3, h) * dark;
    vec3 dusk = mix(vec3(1.,.56,.27), vec3(.84,.18,.50), smoothstep(0., .12, h));
    dusk = mix(dusk, vec3(.36,.07,.45), smoothstep(.10, .30, h));
    dusk = mix(dusk, vec3(.10,.024,.20), smoothstep(.26, .62, h)) + star * .5 * smoothstep(.25, .5, h);
    vec2 q = vec2(az, h - .165); float r = length(q), disc = smoothstep(.172, .169, r);
    float low = clamp((.05 - q.y) / .22, 0., 1.), cut = smoothstep(-.03, .03, fract(q.y*30. + uTime*.12) - low*.62);
    vec3 sun = mix(vec3(1.,.18,.55), vec3(1.,.89,.48), smoothstep(-.16, .15, q.y));
    dusk += vec3(1.,.42,.30) * .55 * exp(-r*7.);
    dusk = mix(dusk, sun, disc * mix(1., cut, step(q.y, .05)*step(.001, low)));
    gl_FragColor = vec4(mix(night, dusk, uNeon), 1.);
  }`, { side: THREE.BackSide, depthWrite: false })));

for (const [z, height, seed, dark] of [[-300, 62, 3, .55], [-260, 40, 11, .2]]) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1100, height), mat(`
    varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }`, `
    varying vec2 vUv; uniform float uSeed, uDark;
    void main(){
      float x = vUv.x*26. + uSeed, r = noise(vec2(x, uSeed))*.55 + noise(vec2(x*2.7, uSeed))*.27 + noise(vec2(x*8., uSeed))*.08;
      r *= .45 + .9*smoothstep(.0, .22, abs(vUv.x - .5));
      if (vUv.y > r) discard;
      vec3 c = mix(sky(uAccent*.10 + vec3(.004,.012,.03), vec3(.10,.24,.34), vec3(.24,.11,.20), vec3(.03,.045,.065), vec3(.36,.43,.52)), vec3(.20,.05,.32), uNeon);
      c = mix(c, horizon(), (1. - vUv.y/r) * .5 + uDark*.35);
      c += (uAccent*.35*(1.-uNeon)*max(0., 1. - dot(uSky, vec4(1.))) + vec3(1.,.4,.5)*.5*uNeon) * smoothstep(.035, 0., r - vUv.y);
      gl_FragColor = vec4(c, 1.);
    }`, { uniforms: { uSeed: { value: seed }, uDark: { value: dark } } }));
  m.position.set(0, height / 2 - 1, z);
  scene.add(m);
}

const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 300, 40, 150).rotateX(-PI / 2), mat(`
  varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * bend(w); }`, `
  varying vec3 vP;
  float line(float x, float w){ float a = fwidth(x); return smoothstep(w + a, w - a, abs(x)) * min(1., w / a * 1.6); }
  void main(){
    float x = vP.x, s = vP.z - uTravel, ax = abs(x);
    float road = smoothstep(5.6, 5.4, ax);
    vec3 dirt = mix(sky(vec3(.008,.018,.040), vec3(.045,.13,.12), vec3(.11,.06,.10), vec3(.010,.018,.026), vec3(.42,.49,.58) + noise(vec2(x, s)*1.3)*.06), vec3(.085,.022,.16), uNeon);
    vec2 g = abs(fract(vec2(x, s) / 4. + .5) - .5) * 4.; vec2 a = fwidth(vec2(x, s));
    float grid = max(smoothstep(.03 + a.x, .03, g.x), smoothstep(.03 + a.y, .03, g.y));
    dirt += uAccent * grid * mix(.10, .75, uNeon);
    vec3 tar = mix(sky(vec3(.022,.034,.062), vec3(.075,.10,.135), vec3(.075,.055,.085), vec3(.012,.020,.034), vec3(.15,.18,.22)), vec3(.07,.03,.12), uNeon) + noise(vec2(x, s)*22.)*.012;
    float far = -vP.z;
    tar += horizon() * .55 * smoothstep(20., 150., far) + uAccent*.05*exp(-ax*.7);
    tar += uSky.z * (horizon()*1.1 + uAccent*.10) * smoothstep(.35, .8, noise(vec2(x*2.6, s*.35))) * smoothstep(0., 26., far + 8.);   // wet road
    tar = mix(tar, vec3(.50,.57,.66), uSky.w * smoothstep(3.2, 5.4, ax + noise(vec2(x*2., s*.6))*1.2) * .8);                       // snow at the edges
    float dash = step(.5, fract(s / 9.));
    vec3 paint = vec3(0.);
    paint += vec3(.86,.92,1.) * line(ax - 1.75, .06) * dash;
    paint += vec3(.45,.52,.62) * line(x, .035) * dash * .6;
    paint += vec3(.4,.46,.55) * line(ax - 5.2, .05);
    paint += uAccent * (line(ax - 2.05, .04)*.9 + .26*exp(-abs(ax - 2.05)*5.)) + vec3(.22)*line(ax - 2.05, .02);
    vec3 col = mix(dirt, tar + paint, road);
    float cx = x - uCar.x, cz = vP.z - uCar.y;                         // light thrown by our car
    float beam = smoothstep(1.5, -5., cz) * exp(-pow(cx / (1.3 + max(0.,-cz)*.13), 2.)) * exp(cz*.045);
    col += (vec3(.55,.70,1.) * beam * .30 + vec3(1.,.05,.09) * (.34 + uCar.w*.8) * exp(-(cx*cx*.5 + pow(cz - 2.1, 2.)*.4))) * uCar.z;
    float lane = smoothstep(.92 + fwidth(x), .92 - fwidth(x), ax) * smoothstep(6.5, 1.5, cz) * uCar.z;   // our lane, painted like on the Home screen
    col = mix(col, uAccent * (.82 + .10*exp(cz*.05)), lane);
    col *= 1. - .85 * uCar.z * exp(-(pow(cx/1.05, 6.) + pow(cz/.55, 4.)));
    float r = length(vP.xz - uPulse.xy);                               // sound waves
    float w = fract(r*.32 - uTime*.55); col += uAccent * uPulse.z * smoothstep(.72, 1., w) * exp(-r*.16) * .8;
    gl_FragColor = vec4(mix(col, horizon(), haze(vP.z)), 1.);
  }`));
ground.position.z = -130;
scene.add(ground);

/* ------------------------------------------------------------------ things that fly past */

function flock(n, geometry, place, vertex, fragment, opt) {
  const g = new THREE.InstancedBufferGeometry().copy(geometry);
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set(place(i), i * 4);
  g.setAttribute("seat", new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = n;
  const m = new THREE.Mesh(g, mat("attribute vec4 seat; varying vec2 vUv; varying float vZ, vR;" + vertex, "varying vec2 vUv; varying float vZ, vR;" + fragment, opt));
  m.frustumCulled = false;
  scene.add(m);
  return m;
}
function paint(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d"), t = new THREE.CanvasTexture(c); t.anisotropy = 4;
  draw(x, w, h);
  document.fonts?.load("700 104px Poppins").then(() => { x.clearRect(0, 0, w, h); draw(x, w, h); t.needsUpdate = true; });
  return t;
}
const pine = paint(256, 512, (c, w, h) => {
  c.fillStyle = "#fff"; c.fillRect(w / 2 - 6, h - 60, 12, 60);
  for (let i = 0; i < 17; i++) {
    const y = 8 + i * 26, r = 12 + i * 6.6;
    c.beginPath(); c.moveTo(w / 2, y - 14);
    for (let k = 0; k <= 8; k++) c.lineTo(w / 2 + r * (k / 4 - 1) * -1, y + 34 + (k % 2 ? -11 : 6) + abs(k - 4) * 4);
    c.fill();
  }
});
const palm = paint(1024, 1024, c => {
  c.setTransform(2, 0, 0, 2, 0, 0);
  c.strokeStyle = c.fillStyle = "#fff"; c.lineCap = "round";
  c.beginPath(); c.moveTo(236, 512); c.quadraticCurveTo(222, 300, 268, 150); c.lineTo(280, 152); c.quadraticCurveTo(244, 300, 262, 512); c.fill();
  for (const [dx, dy, up] of [[-210, 10, 90], [-190, 120, 60], [-120, 200, 40], [205, 0, 90], [200, 110, 70], [130, 195, 40], [-120, -110, 40], [130, -115, 40], [20, -140, 10]]) {
    const at = t => [274 + dx * t, 150 + dy * t - up * 4 * t * (1 - t) * .8];
    for (let t = 0; t < 1; t += .022) {
      const [x, y] = at(t), l = 48 * sin(PI * min(1, t * .8 + .18));
      c.lineWidth = 5; c.beginPath(); c.moveTo(x, y); c.lineTo(x + dx * .06, y + l); c.stroke();
    }
    c.lineWidth = 6; c.beginPath(); c.moveTo(274, 150); for (let t = 0; t <= 1; t += .1) c.lineTo(...at(t)); c.stroke();
  }
});
const quad = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0);
const small = innerWidth < 800;
for (const [map, n, neon, ratio] of [[pine, small ? 150 : 300, 0, .5], [palm, small ? 40 : 70, 1, 1]])
  flock(n, quad, () => [(rnd() < .5 ? -1 : 1) * (neon ? 7.5 + rnd() ** 2 * 26 : 9 + rnd() ** 1.6 * 60), rnd() * 200, (neon ? 6 : 5) + rnd() * 5, rnd()], `
    uniform float uKind, uRatio;
    void main(){
      float grow = mix(1. - uNeon, uNeon, uKind); grow = smoothstep(seat.w*.4, seat.w*.4 + .6, grow);
      float z = mod(-seat.y + uTravel, 200.) - 185.; vUv = vec2(seat.w > .5 ? uv.x : 1. - uv.x, uv.y); vR = seat.w;
      vec4 w = vec4(seat.x + position.x*seat.z*uRatio, position.y*seat.z*grow, z, 1.); w.x += sin(uTime*.8 + seat.w*40.)*.06*position.y; vZ = z;
      gl_Position = projectionMatrix * viewMatrix * bend(w); }`, `
    uniform sampler2D uMap;
    void main(){ float a = texture2D(uMap, vUv).a; a = clamp((a - .5) / max(fwidth(a), .001) + .5, 0., 1.); if (a < .02) discard;
      vec3 c = mix(sky(uAccent*.05 + vec3(.004,.010,.022), vec3(.02,.10,.09), vec3(.09,.045,.09), vec3(.008,.014,.022), mix(vec3(.10,.17,.20), vec3(.62,.69,.77), smoothstep(.2, 1., vUv.y))), vec3(.07,.012,.12), uNeon) + uAccent*.10*vUv.y;
      gl_FragColor = vec4(mix(c, horizon(), haze(vZ)*.85), a); }`,
    { side: THREE.DoubleSide, alphaToCoverage: true, uniforms: { uMap: { value: map }, uKind: { value: neon }, uRatio: { value: ratio } } });

const box = new THREE.BoxGeometry(1, 1, 1);
flock(48, box, i => [i % 2 ? 5.75 : -5.75, floor(i / 2) * 8, 0, 0], `
  void main(){ float z = mod(-seat.y + uTravel, 192.) - 180.; vZ = z; vUv = uv; vR = position.y + .5;
    gl_Position = projectionMatrix * viewMatrix * bend(vec4(seat.x + position.x*.07, vR*.75, z + position.z*.07, 1.)); }`, `
  void main(){ gl_FragColor = vec4(mix(mix(vec3(.05,.07,.11), uAccent + .12, step(.72, vR)), horizon(), haze(vZ)), 1.); }`);
flock(small ? 70 : 150, box, () => { const a = rnd() * PI, r = 5 + rnd() * 13; return [cos(a) * r, rnd() * 160, .3 + sin(a) * r * .8, rnd()]; }, `
  void main(){ float z = mod(-seat.y + uTravel*(1.4 + seat.w), 160.) - 145.; vZ = z; vUv = uv; vR = position.z + .5;
    gl_Position = projectionMatrix * viewMatrix * vec4(seat.xz + position.xy*.022, z + position.z*(.3 + 7.*uSpeed), 1.).xyzw; }`, `
  void main(){ gl_FragColor = vec4((uAccent + .25) * vR * min(1., uSpeed*.8) * smoothstep(-145., -90., vZ) * .8, 1.); }`, GLOW);

const rain = flock(small ? 260 : 620, box, () => [(rnd() - .5) * 26, rnd() * 9, 6 - rnd() ** 1.5 * 38, rnd()], `
  void main(){ vR = position.y + .5; vZ = seat.w; vUv = uv; vec3 p = vec3(seat.x, mod(seat.y - uTime*(10. + 5.*seat.w), 9.), seat.z);
    p += vec3(position.x*.011 + position.y*.05, position.y*(.45 + .4*seat.w), position.z*.011); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`, `
  void main(){ gl_FragColor = vec4(vec3(.62,.74,.92) * vR * (.22 + .30*vZ) * uSky.z, 1.); }`, GLOW);
const snow = flock(small ? 240 : 560, new THREE.PlaneGeometry(1, 1), () => [(rnd() - .5) * 24, rnd() * 8, 6 - rnd() ** 1.4 * 28, rnd()], `
  void main(){ vR = seat.w; vZ = 0.; vUv = uv; vec4 p = vec4(seat.x + sin(uTime*(.5 + seat.w) + seat.y*9.)*.35, mod(seat.y - uTime*(.55 + .6*seat.w), 8.), seat.z, 1.);
    p = viewMatrix * p; p.xy += position.xy * (.05 + .06*seat.w); gl_Position = projectionMatrix * p; }`, `
  void main(){ float a = smoothstep(.5, .12, length(vUv - .5)); gl_FragColor = vec4(vec3(1.), a * (.45 + .5*vR) * uSky.w); }`, { transparent: true, depthWrite: false });
rain.renderOrder = snow.renderOrder = 50;

/* ------------------------------------------------------------------ tablet */

const TINT = `
  uniform float uTint;
  vec3 tint(vec3 c, float k){                                          // blue of the interface → chosen colour
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), d = mx - mn;
    if (d < .02 || mx != c.b) return c;
    float hue = 4. + (c.r - c.g) / d, w = smoothstep(3.0, 3.25, hue) * smoothstep(4.3, 4.05, hue) * k * uTint;
    float am = max(uAccent.r, max(uAccent.g, uAccent.b)), an = min(uAccent.r, min(uAccent.g, uAccent.b));
    return mix(c, mn + d * (uAccent - an) / (am - an + .001), w) + vec3(.035,.0,.085) * uNeon * w * (1. - mx);
  }
  float rbox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }`;
const uTint = { value: 0 }, uFade = { value: 1 };
const tablet = new THREE.Group();
scene.add(tablet);

const outline = (w, h, r) => { const s = new THREE.Shape(), x = w / 2, y = h / 2; s.absarc(x - r, y - r, r, 0, PI / 2); s.absarc(-x + r, y - r, r, PI / 2, PI); s.absarc(-x + r, -y + r, r, PI, PI * 1.5); s.absarc(x - r, -y + r, r, PI * 1.5, PI * 2); return s; };
const shell = new THREE.Mesh(new THREE.ExtrudeGeometry(outline(3.4, 2.2, .15), { depth: .07, bevelThickness: .025, bevelSize: .025, bevelSegments: 4, curveSegments: 14 }).translate(0, 0, -.045), mat(`
  varying vec3 vN, vV; void main(){ vec4 v = viewMatrix * modelMatrix * vec4(position,1.); vV = normalize(-v.xyz); vN = mat3(viewMatrix * modelMatrix) * normal; gl_Position = projectionMatrix * v; }`, `
  varying vec3 vN, vV; uniform float uFade;
  void main(){ vec3 n = normalize(vN); float rim = pow(1. - abs(dot(n, vV)), 2.5);
    float k = pow(max(0., dot(n, normalize(vec3(-.4,.8,.45)))), 6.), soft = max(0., dot(n, normalize(vec3(-.3,.9,.2))));
    vec3 c = vec3(.028,.034,.05) + vec3(.16,.20,.28)*soft*.5 + vec3(.6)*k*.35 + (uAccent*.8 + .1)*rim*.6;
    gl_FragColor = vec4(c, uFade); }`, { transparent: true, uniforms: { uFade } }));
tablet.add(shell);

const LAYER_VS = `varying vec2 vQ; void main(){ vQ = position.xy; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }`;
// The Home screen in two pictures: the road and map at the back, and what floats over them (transparent).
// Each floating piece: x0, y0, x1, y1 on a 1280 × 800 screen, corner (0 = no card, only its outline), depth, flight direction
const PIECES = [
  [30, 50, 272, 212, 0, .45, [-5, 3, 3]], [104, 454, 376, 658, 0, .7, [-3, -2, 6]], [590, 28, 950, 110, 24, .62, [2, 5, 3]],
  [984, 28, 1184, 88, 28, .85, [5, 4, 4]], [1196, 28, 1252, 84, 28, 1.1, [7, 3, 4]], [590, 626, 880, 702, 24, .75, [2, -5, 5]],
  [892, 626, 1148, 702, 24, 1, [6, -4, 5]], [0, 720, 1280, 800, 30, .5, [0, -5, 5]],
];
const homeBack = { value: null }, homeTop = { value: null };                         // what is showing…
const nextBack = { value: null }, nextTop = { value: null }, uTurn = { value: 1 };   // …and what it is turning into
const base = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2), mat(LAYER_VS, TINT + `
  varying vec2 vQ; uniform sampler2D uMap, uNext; uniform float uFade, uTurn;
  void main(){ vec2 u = vQ / vec2(3.2, 2.) + .5; float a = smoothstep(.004, -.004, rbox(vQ, vec2(1.6,1.), .06));
    vec3 c = mix(texture2D(uMap, u).rgb, texture2D(uNext, u).rgb, uTurn);
    c = tint(c, smoothstep(.25, .45, c.b - c.r) * (1. - step(.55, u.y) * smoothstep(.45, .40, u.x)));     // the lane and the route change colour, the sky does not
    gl_FragColor = vec4(c, a * uFade); }`, { transparent: true, uniforms: { uMap: homeBack, uNext: nextBack, uTurn, uFade, uTint } }));
base.position.z = .056;
tablet.add(base);
const layers = PIECES.map(([x0, y0, x1, y1, r, depth, from]) => {
  const w = (x1 - x0) / 400, h = (y1 - y0) / 400;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w + .12, h + .12), mat(LAYER_VS, TINT + `
    varying vec2 vQ; uniform sampler2D uMap, uNext; uniform vec4 uRect; uniform vec2 uHalf; uniform float uFade, uA, uR, uLift, uTurn;
    void main(){
      float d = rbox(vQ, uHalf, uR), a = smoothstep(.004, -.004, d), card = step(.001, uR);
      vec2 u = mix(uRect.xy, uRect.zw, vQ / uHalf * .5 + .5); vec4 t = mix(texture2D(uMap, u), texture2D(uNext, u), uTurn);   // premultiplied, so edges stay clean
      vec3 c = t.rgb / max(t.a, .001); c = tint(c, smoothstep(.25, .45, c.b - c.r));
      float glow = exp(-max(d, 0.)*48.) * (1. - a) * .75 * card * uLift;
      gl_FragColor = vec4(mix(uAccent, c, a), max(a * t.a, glow) * uFade * uA); }`, {
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uMap: homeTop, uNext: nextTop, uTurn, uFade, uTint, uA: { value: 1 }, uLift: { value: 0 }, uR: { value: r / 400 }, uHalf: { value: new THREE.Vector2(w / 2, h / 2) },
      uRect: { value: new THREE.Vector4(x0 / 1280, 1 - y1 / 800, x1 / 1280, 1 - y0 / 800) } },
  }));
  m.userData = { x: (x0 + x1) / 800 - 1.6, y: 1 - (y0 + y1) / 800, depth, from };
  m.renderOrder = 10 + depth * 10;
  tablet.add(m);
  return m;
});
const screen = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2), mat(LAYER_VS, TINT + `
  varying vec2 vQ; uniform sampler2D uA, uB; uniform float uFade, uMix, uShow, uSoft;
  void main(){ vec2 u = vQ / vec2(3.2, 2.) + .5; float a = smoothstep(.004, -.004, rbox(vQ, vec2(1.6,1.), .06));
    float e = u.x*.7 + (1.-u.y)*.3, cut = uMix*1.3 - .15, k = mix(smoothstep(cut, cut - .02, e), uMix, uSoft);
    vec3 c = tint(mix(texture2D(uA, u).rgb, texture2D(uB, u).rgb, k), 1.);
    c += uAccent * smoothstep(.09, 0., abs(e - cut)) * step(.001, uMix) * step(uMix, .999) * (1. - uSoft);
    gl_FragColor = vec4(c, a * uFade * uShow); }`, { transparent: true, depthWrite: false, uniforms: { uA: { value: null }, uB: { value: null }, uMix: { value: 0 }, uShow: { value: 0 }, uSoft: { value: 0 }, uFade, uTint } }));
screen.position.z = .064; screen.renderOrder = 30;
const glass = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2), mat(LAYER_VS, `
  varying vec2 vQ; uniform float uFade, uSlide;
  void main(){ float d = vQ.x + vQ.y*.55 + uSlide; float s = smoothstep(.0,.02,d)*smoothstep(.62,.6,d) + .6*smoothstep(.74,.76,d)*smoothstep(.9,.88,d);
    gl_FragColor = vec4(vec3(.7,.85,1.) * s * .055 * (vQ.y*.4 + .7) * uFade, 1.); }`, { ...GLOW, uniforms: { uFade, uSlide: { value: 0 } } }));
glass.position.z = .068; glass.renderOrder = 31;
const halo = new THREE.Mesh(new THREE.PlaneGeometry(8, 6.4), mat(LAYER_VS, TINT + `
  varying vec2 vQ; uniform float uFade; void main(){ float d = max(0., rbox(vQ, vec2(1.72,1.12), .16)); float e = smoothstep(4., 2.6, abs(vQ.x)) * smoothstep(3.2, 2., abs(vQ.y));
    gl_FragColor = vec4(uAccent * (.55*exp(-d*9.) + .26*exp(-d*2.2)) * e * uFade, 1.); }`, { ...GLOW, side: THREE.DoubleSide, uniforms: { uFade, uTint } }));
halo.position.z = -.08; halo.renderOrder = -1;
const logo = texture("img/icon-192.png"); logo.colorSpace = THREE.SRGBColorSpace;
const badge = new THREE.Mesh(new THREE.PlaneGeometry(.7, .7), new THREE.MeshBasicMaterial({ transparent: true, map: logo }));
badge.rotation.y = PI; badge.position.z = -.075;
tablet.add(screen, glass, halo, badge);

/* ------------------------------------------------------------------ navigation: a city rising from the tablet */

const PAINT = (extra = {}) => mat(`
  attribute vec4 paint; varying vec4 vC; varying vec3 vN, vL;
  void main(){ vC = paint; vec4 w = modelMatrix * vec4(position,1.); vN = mat3(modelMatrix) * normal; vL = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`, `
  varying vec4 vC; varying vec3 vN, vL;
  void main(){ vec3 n = normalize(vN); if (dot(n, vL) < 0.) n = -n; vec3 l = normalize(vec3(-.42,.86,.3)); float lit = step(.5, vC.a)*step(vC.a, 1.5);
    vec3 c = vC.rgb * (.42 + .68*max(0., dot(n,l))) + lit*(.4*pow(max(0., dot(n, normalize(l+vL))), 28.) + uAccent*.35*pow(1.-max(0.,dot(n,vL)), 3.));
    gl_FragColor = vec4(vC.a > 1.5 ? vC.rgb : c, 1.); }`, extra);
const city = new THREE.Group(); city.position.z = .09; tablet.add(city);
const uRise = { value: 0 }, uTrip = { value: 0 };
const CELL = .2, PATH = [[-1.4, -.8], [-1.4, -.4], [-.6, -.4], [-.6, .2], [.2, .2], [.2, -.2], [1, -.2], [1, .6]];
{
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2), mat(LAYER_VS, TINT + `
    varying vec2 vQ; uniform float uRise; void main(){ float a = smoothstep(.004,-.004, rbox(vQ, vec2(1.6,1.), .06)); vec2 g = abs(fract(vQ/.2 + .5) - .5)*.2;
      float st = smoothstep(.022, .016, min(g.x, g.y)); gl_FragColor = vec4(mix(vec3(.012,.030,.062), vec3(.10,.15,.23), st) + uAccent*.05, a*uRise*.97); }`, { transparent: true, depthWrite: false, uniforms: { uRise } }));
  plate.position.z = -.015; plate.renderOrder = 32;
  const spots = [];
  // buildings next to the route, and just in front of it, stay low so the route is always in view
  const nearRoute = (x, y) => PATH.slice(1).some(([bx, by], i) => {
    const [ax, ay] = PATH[i], dx = clamp(x, min(ax, bx), max(ax, bx)) - x, dy = clamp(y, min(ay, by), max(ay, by)) - y;
    return abs(dx) < .13 && dy > -.13 && dy < .33;
  });
  for (let i = -1; i < 15; i++) for (let j = -1; j < 9; j++) {
    const x = -1.4 + CELL * (i + .5), y = -.8 + CELL * (j + .5);
    if (rnd() < .12) continue;
    const n = rnd() < .5 ? 2 : 1, tower = smooth(1.3, .2, Math.hypot(x + .2, y - .5)) * .5 + .28;
    for (let k = 0; k < n; k++) spots.push([x + (n > 1 ? (k - .5) * .078 : 0), y, n > 1 ? .066 : .144, nearRoute(x, y) ? .03 + rnd() * .05 : .06 + rnd() ** 2 * tower * 1.35]);
  }
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, .5));
  g.setAttribute("seat", new THREE.InstancedBufferAttribute(new Float32Array(spots.flat()), 4)); g.instanceCount = spots.length;
  const blocks = new THREE.Mesh(g, mat(`
    attribute vec4 seat; uniform float uRise; varying vec3 vN, vS; varying float vH, vI;
    void main(){ float t = clamp(uRise*1.9 - (seat.x + 1.4)*.32, 0., 1.); t = 1. - pow(1.-t, 3.) * cos(t*9.); vH = seat.w; vN = normal; vI = hash(seat.xy);
      vS = position * vec3(seat.z, .138, seat.w); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(seat.xy + vS.xy, vS.z * max(t, .001), 1.); }`, `
    varying vec3 vN, vS; varying float vH, vI;
    void main(){ vec2 f = abs(vN.x) > .5 ? vS.yz : abs(vN.y) > .5 ? vS.xz : vS.xy;
      vec3 c = mix(vec3(.022,.050,.105) + vec3(.02,.035,.06)*step(.5, vN.x), vec3(.055,.105,.19), step(.5, vN.z)) + uAccent*.10*vS.z*1.6 + vec3(.02)*max(0., -vN.y);
      if (vN.z < .5) { vec2 w = f / vec2(.022, .034), id = floor(w); float on = step(.80, hash(id + vI*50.)) * step(.2, fract(w.x))*step(.3, fract(w.y)); c += mix(uAccent, vec3(1.,.86,.6), step(.6, hash(id*1.7 + vI))) * on * .55; }
      c += uAccent * .8 * smoothstep(.012, .0, abs(vS.z - vH)) * step(vN.z, .5);
      gl_FragColor = vec4(c, 1.); }`, { uniforms: { uRise } }));
  blocks.frustumCulled = false; blocks.renderOrder = 33;
  const curve = new THREE.CurvePath();
  const pts = PATH.map(p => new THREE.Vector3(...p, .012)), R = .05;
  let prev = pts[0];
  pts.slice(1).forEach((p, i) => {
    const next = pts[i + 2]; if (!next) return curve.add(new THREE.LineCurve3(prev, p));
    const a = p.clone().add(prev.clone().sub(p).setLength(R)), b = p.clone().add(next.clone().sub(p).setLength(R));
    curve.add(new THREE.LineCurve3(prev, a)); curve.add(new THREE.QuadraticBezierCurve3(a, p, b)); prev = b;
  });
  city.userData.curve = curve;
  const route = new THREE.Mesh(new THREE.TubeGeometry(curve, 420, .013, 6), mat(`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position,1.); }`, `
    varying vec2 vUv; uniform float uTrip, uRise; void main(){ if (vUv.x > smoothstep(.35, 1., uRise)) discard; float flow = .75 + .45*step(.6, fract(vUv.x*26. - uTime*1.6));
      gl_FragColor = vec4(vUv.x < uTrip ? vec3(.45,.5,.58) : (uAccent*1.1 + .12)*flow, 1.); }`, { uniforms: { uTrip, uRise } }));
  route.renderOrder = 34;
  const rider = new THREE.Mesh(car(0xf6f8fb), PAINT()); rider.scale.setScalar(.042); rider.renderOrder = 35;
  const pin = new THREE.Group(), pinMat = mat(`varying vec3 vN; void main(){ vN = mat3(modelMatrix)*normal; gl_Position = projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); }`, `varying vec3 vN; void main(){ gl_FragColor = vec4(mix(uAccent*.75, uAccent + .35, max(0., dot(normalize(vN), vec3(-.4,.8,.45)))), 1.); }`);
  pin.add(new THREE.Mesh(new THREE.SphereGeometry(.075, 24, 16).translate(0, 0, .27), pinMat), new THREE.Mesh(new THREE.ConeGeometry(.066, .2, 24).rotateX(-PI / 2).translate(0, 0, .135), pinMat),
    new THREE.Mesh(new THREE.SphereGeometry(.034, 16, 12).translate(0, -.05, .295), new THREE.MeshBasicMaterial({ color: 0xffffff })));
  pin.position.set(...PATH.at(-1), 0); pin.children.forEach(m => m.renderOrder = 36);
  city.userData.rider = rider; city.userData.pin = pin;
  city.add(plate, blocks, route, rider, pin);
}

/* ------------------------------------------------------------------ music: a ring of sound */

const uSound = { value: 0 }, uAt = { value: new THREE.Vector3() };
flock(120, box.clone().translate(0, .5, 0), i => [i / 120 * PI * 2, 0, 0, rnd()], `
  uniform float uSound; uniform vec3 uAt;
  void main(){ float a = seat.x + uTime*.12, t = uTime, k = seat.x;
    float v = .34 + .33*sin(k*5. + t*3.1)*sin(k*3. - t*1.7) + .33*pow(abs(sin(k*11. + t*2.3 + seat.w)), 3.); v *= .72 + .28*pow(abs(sin(t*3.8)), 4.);
    float back = .5 - .5*sin(a), H = (.12 + v*mix(.5, 2.7, back)) * uSound; vR = position.y; vZ = back; vUv = uv;
    vec3 p = vec3(position.x*.085, position.y*H, position.z*.05); float c = cos(a), s = sin(a), R = 2.5;
    p.xz = vec2(-s*p.x + c*p.z, c*p.x + s*p.z); p += uAt + vec3(c*R, .02, s*R);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`, `
  uniform float uSound; void main(){ if (uSound < .01) discard; gl_FragColor = vec4(mix(uAccent*.35, uAccent*1.15 + .18, vR) * mix(.8, 1., vZ), 1.); }`, { uniforms: { uSound, uAt } });

/* ------------------------------------------------------------------ cars */

const SPRITE_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }`;
const rear = new THREE.Group(); scene.add(rear);
{
  const body = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 2.3 * 662 / 880).translate(0, 2.3 * 331 / 880 - .04, 0), mat(SPRITE_VS, `
    varying vec2 vUv; uniform sampler2D uMap; void main(){ vec4 t = texture2D(uMap, vUv); if (t.a < .02) discard;
      vec3 c = t.rgb * mix(vec3(1.), vec3(1.25,.92,1.1), uNeon); float red = smoothstep(.25, .6, t.r - max(t.g, t.b)); c += red * vec3(1.,.15,.2) * (.15 + uCar.w);
      c += horizon() * .35 * smoothstep(.75, 1., vUv.y); gl_FragColor = vec4(c, t.a); }`, { transparent: true, uniforms: { uMap: { value: texture("img/3d/car-rear.webp") } } }));
  const lamp = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.5).translate(0, 1.0, .05), mat(SPRITE_VS, `
    varying vec2 vUv; void main(){ vec2 p = vUv*2. - 1.; float x = max(0., abs(p.x) - .30); float g = exp(-(x*x*26. + p.y*p.y*16.)) * (1.-smoothstep(.7,1.,abs(p.x)));
      gl_FragColor = vec4(vec3(1.,.10,.14) * g * (.32 + uCar.w*.9), 1.); }`, GLOW));
  body.renderOrder = 40; lamp.renderOrder = 41;
  rear.add(body, lamp);
}

const FLEET = ["ardena", "falx", "aeris", "kestrel", "lumo", "ardena_touring"];
const garage = new THREE.Group(); scene.add(garage);
const uPlat = { value: 0 };
const cars = FLEET.map(id => {
  const u = { uMap: { value: null }, uDim: { value: 1 }, uPlat };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 4.5 * 448 / 1024 * 2), mat(SPRITE_VS, `
    varying vec2 vUv; uniform sampler2D uMap; uniform float uDim, uPlat;
    void main(){ bool up = vUv.y > .5; vec2 u = vec2(vUv.x, up ? vUv.y*2. - 1. : 1. - vUv.y*2. - .055); if (u.y < 0.) discard;
      vec4 t = texture2D(uMap, u); float a = t.a * (up ? 1. : .30*pow(1. - u.y, 3.)); if (a < .01) discard;
      vec3 c = t.rgb * (1. + .25*smoothstep(.4,1.,uDim)) + uAccent * .10 * smoothstep(.5, 1., u.y);
      gl_FragColor = vec4(mix(horizon()*.25, c, uDim), a * uPlat); }`, { transparent: true, depthWrite: false, uniforms: u }));
  m.userData.u = u; garage.add(m);
  return m;
});
const plat = new THREE.Mesh(new THREE.PlaneGeometry(9, 9).rotateX(-PI / 2), mat(SPRITE_VS, `
  varying vec2 vUv; uniform float uPlat; void main(){ vec2 p = (vUv*2. - 1.)*4.5; float r = length(p), a = atan(p.y, p.x) + uTime*.25;
    float g = smoothstep(.03,.0,abs(r-2.9)) + .35*exp(-abs(r-2.9)*7.) + smoothstep(.02,.0,abs(r-3.3))*step(.35, fract(a*9.55)) + .5*smoothstep(.10,.08,abs(r-3.75))*step(.86, fract(a*3.82)) + .28*exp(-r*r*.35);
    gl_FragColor = vec4(uAccent * g * uPlat * smoothstep(4.5, 4., r), 1.); }`, { ...GLOW, uniforms: { uPlat } }));
plat.position.y = .02; garage.add(plat);

/* signs over the road */
const sign = (w, h, draw) => {
  draw.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group(), steel = new THREE.MeshBasicMaterial({ color: 0x0b1424 });
  for (const s of [-1, 1]) { const p = new THREE.Mesh(box, steel); p.scale.set(.22, 6.4, .22); p.position.set(s * 6.3, 3.2, 0); g.add(p); }
  const beam = new THREE.Mesh(box, steel); beam.scale.set(12.8, .3, .3); beam.position.y = 6.3; g.add(beam);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: draw, transparent: true })); face.position.set(0, 6.1, .2); g.add(face);
  const line = new THREE.Mesh(box, mat(SPRITE_VS, `void main(){ gl_FragColor = vec4(uAccent*1.2 + .1, 1.); }`)); line.scale.set(12.4, .05, .05); line.position.set(0, 6.5, .16); g.add(line);
  scene.add(g); return g;
};
const board = (c, w, h) => { c.fillStyle = "#050c1a"; c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 34); c.fill(); c.lineWidth = 6; c.strokeStyle = "#cfe3ff"; c.stroke(); };
const signs = [
  sign(4.6, 1.9, paint(736, 304, (c, w, h) => {
    board(c, w, h); c.fillStyle = "#fff"; c.beginPath(); c.arc(w / 2, h / 2, 118, 0, 7); c.fill(); c.lineWidth = 26; c.strokeStyle = "#ff2a35"; c.beginPath(); c.arc(w / 2, h / 2, 105, 0, 7); c.stroke();
    c.fillStyle = "#0a0f18"; c.font = "700 104px Poppins, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("90", w / 2, h / 2 + 8);
  })),
  sign(4.6, 1.9, paint(736, 304, (c, w, h) => {
    board(c, w, h); c.fillStyle = "#ffc93c"; c.beginPath(); c.roundRect(86, 96, 176, 116, 22); c.fill(); c.fillRect(128, 76, 60, 30);
    c.fillStyle = "#050c1a"; c.beginPath(); c.arc(174, 154, 40, 0, 7); c.fill(); c.fillStyle = "#ffc93c"; c.beginPath(); c.arc(174, 154, 20, 0, 7); c.fill();
    c.fillStyle = "#fff"; c.font = "700 104px Poppins, sans-serif"; c.textBaseline = "middle"; c.fillText("500 m", 310, 160);
  })),
];
const traffic = [[-3.65, .1, .8, car(0x26436b)], [3.65, .34, .95, car(0x8d99aa, { length: 4.6, width: 1.95, belt: 1.2, hood: 1.12, roof: 1.78, rear: -2.12, front: 1.05, rearSlope: .42, frontSlope: .85, clearance: .32, wheel: .4 })]].map(([x, a, b, g]) => {
  const m = new THREE.Mesh(g, PAINT()); m.rotation.x = -PI / 2; m.userData = { x, a, b }; scene.add(m); return m;
});

/* ------------------------------------------------------------------ every screen on a carousel */

const SHOW = ["home", "nav", "music", "phone", "car", "themes", "apps", "settings"];
const wheel = new THREE.Group(); scene.add(wheel);
const uWheel = { value: 0 };
const panes = SHOW.map((name, i) => {
  const R = 3.45, W = 2.36, H = W * .625, g = new THREE.PlaneGeometry(W, H, 16, 1), p = g.attributes.position;
  for (let k = 0; k < p.count; k++) { const a = p.getX(k) / R; p.setXYZ(k, sin(a) * R, p.getY(k), cos(a) * R); }
  const u = { uMap: { value: null }, uWheel, uTint };
  const m = new THREE.Mesh(g, mat(`varying vec2 vUv; varying float vF; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.); vF = dot(normalize(mat3(modelMatrix)*vec3(0,0,1)), normalize(cameraPosition - w.xyz)); gl_Position = projectionMatrix*viewMatrix*w; }`, TINT + `
    varying vec2 vUv; varying float vF; uniform sampler2D uMap; uniform float uWheel;
    void main(){ vec2 q = (vUv - .5)*vec2(3.2, 2.); float d = rbox(q, vec2(1.6,1.), .1), a = smoothstep(.006,-.006,d); vec3 c = tint(texture2D(uMap, vUv).rgb, 1.);
      c += uAccent*.9*smoothstep(-.022, -.01, d); c *= gl_FrontFacing ? mix(.45, 1.05, smoothstep(.1, .9, vF)) : .16; gl_FragColor = vec4(c, a*uWheel); }`, { side: THREE.DoubleSide, transparent: true, uniforms: u }));
  m.rotation.y = i / SHOW.length * PI * 2; m.userData = { u, name }; wheel.add(m);
  return m;
});

/* ------------------------------------------------------------------ poses */

const TURN = PI * 2;
let tall = false, fit = 1;
// c = camera, l = look at, t = tablet, r = its rotation, s = scale, a = alpha, x = exploded, k = our car (x, z), n = neon
const POSE = {
  c: [0, 2.2, 8.5], l: [0, 2, 0], t: [2.05, 2.3, 0], r: [0, 0, 0], s: 1, a: 1, x: 0, k: [0, -70], city: 0, eq: 0, plat: 0, wheel: 0, n: 0, spd: 1, sky: [0, 0, 0, 0],
};
const side = (x, y, z = 0) => tall ? [0, y + .75, z] : [x, y, z];
// The sky chapter goes through these; the numbers are the weights in uSky
const SKIES = ["day", "dusk", "night", "rain", "snow"], WEIGHT = { day: [1, 0, 0, 0], dusk: [0, 1, 0, 0], night: [0, 0, 0, 0], rain: [0, 0, 1, 0], snow: [0, 0, 0, 1] };
const skyAt = h => { const u = h * 4, i = min(3, floor(u)), t = smooth(.35, .65, u - i); return WEIGHT[SKIES[i]].map((v, k) => lerp(v, WEIGHT[SKIES[i + 1]][k], t)); };
const poses = {
  hero: h => ({ t: side(2.2, 2.3), r: [-.05, -.42 + h * .2, .015], x: .16, s: tall ? 1 : 1.14, k: [0, -70] }),
  panel: h => ({ t: tall ? [.42, 3.1, -.3] : [2.2, 2.25, -.3], r: [.14, lerp(-.92, -.5, h), .03], x: 1.1 * smooth(-.1, .35, h), s: tall ? .86 : 1.02, k: [0, -70], spd: .5 }),
  sky: h => ({ t: side(2.2, 2.35), r: [.02, -.34 + h * .5, .01], s: tall ? 1 : 1.12, x: .22, k: [0, -70], spd: .8, sky: skyAt(h) }),
  // the car on the tablet lands exactly over the car on the road, then the tablet fades away
  drive: h => ({
    c: [0, 2.35, 8.5], l: [0, tall ? 1.1 : 2, -6], t: h < .2 ? [fit, 2.35 - .035 * fit, 8.5 - (tall ? 2.38 : 2.045) * fit] : [0, -5, -2], a: 1 - smooth(0, .1, h), k: [sin(h * 9) * .12, tall ? .2 : 1.4], spd: 1.3 + h,
  }),
  city: h => ({
    c: [0, 3.9, 8], l: tall ? [0, .6, 0] : [.2, 1.6, 0], t: tall ? [0, 1.75, .2] : [2.05, 1.35, .2], r: [-1.12, 0, lerp(-.55, .3, h)], s: tall ? 1 : 1.18, k: [0, -70], city: smooth(.02, .5, h), spd: .5, trip: smooth(.3, 1, h),
  }),
  music: h => ({ t: side(2.15, 2.45, -.2), r: [0, TURN - .38 + h * .3, 0], eq: smooth(0, .2, h), spd: .6 }),
  garage: h => ({ c: [0, 1.9, 8.8], l: [0, tall ? .9 : 1.5, 0], t: [2, 11, -3], r: [0, TURN * 2, 0], plat: smooth(0, .08, h), pick: h * (FLEET.length - 1), spd: .25 }),
  themes: h => ({ c: [0, 1.75, 8.5], l: [0, 2.15, 0], s: tall ? 1 : 1.1, t: side(2.2, 2.3), r: [0, TURN * 2 - .36 + h * .25, 0], n: 1, spd: .9 }),
  screens: h => ({ c: [0, 2.3, 8.8], l: [0, tall ? 1.7 : 2.1, 0], t: [2, 11, -3], r: [0, TURN * 3, 0], wheel: smooth(0, .1, h), roll: -h * TURN * .875, spd: .4 }),
  go: h => ({ c: [0, 2.35, 8.5], l: [0, 2.35, -6], t: [0, 11, -3], r: [0, TURN * 3, 0], k: [0, lerp(1.6, -60, h ** 2)], spd: 1 + h * 1.6 }),
};
const SCREEN = { city: "nav", music: h => h < .45 ? "picker" : "radio", garage: "car", themes: "themes" };
const mixv = (a, b, t) => Array.isArray(a) ? a.map((v, i) => lerp(v, b[i], t)) : lerp(a, b, t);
const full = (id, h) => ({ pick: 0, roll: 0, trip: 0, ...POSE, ...poses[id](h) });

/* ------------------------------------------------------------------ state from the page */

const chapters = [...document.querySelectorAll("[data-pose]")].map(el => ({ el, id: el.dataset.pose, top: 0, h: 1 }));
const solid = document.querySelector(".solid");
let W = 1, H = 1, dpr = 1, colour = BLUE, choice = null, lang = "", current = "";

function resize() {
  W = canvas.clientWidth; H = canvas.clientHeight;
  dpr = min(devicePixelRatio || 1, small ? 1.6 : 1.75, dprCap);
  renderer.setPixelRatio(dpr); renderer.setSize(W, H, false);
  camera.aspect = W / H; tall = W / H < 1;
  camera.fov = tall ? 52 : lerp(46, 40, smooth(1, 1.5, W / H)); camera.updateProjectionMatrix();
  const wide = 2 * 8.5 * Math.tan(camera.fov * PI / 360) * W / H;
  fit = tall ? min(1.3, .9 * wide / 3.45) : min(1, .5 * wide / 3.5);
  for (const c of chapters) { const r = c.el.getBoundingClientRect(); c.top = r.top + scrollY; c.h = r.height; }
  wake();
}
let dprCap = 2;

function use(name) { return texture(`img/3d/${name}-${lang}.webp?v=3`); }   // raise v when a screenshot changes: browsers keep them for days
function setLang() {
  const l = document.documentElement.lang === "pt" ? "pt" : "en";
  if (l === lang) return;
  lang = l;
  sky = ""; showSky("night");
  current = ""; screen.material.uniforms.uA.value = null;
  if (warm) loadRest();
  wake();
}
// The Home screen under a given sky: one background for every language, and what floats over it
let sky = "", turn = 1;
function skyTextures(name) { return [texture(`img/3d/home-back-${name}.webp?v=3`), texture(`img/3d/home-top-${name}-${lang}.webp?v=3`, true)]; }
function showSky(name) {
  if (sky === name) return;
  const [back, top] = skyTextures(name);
  if (!back.ready || !top.ready) return;
  const first = !sky || still;
  if (!first && turn < .999) return;                // one change at a time
  const gone = [homeBack.value, homeTop.value, nextBack.value, nextTop.value];
  homeBack.value = first ? back : nextBack.value; homeTop.value = first ? top : nextTop.value;
  nextBack.value = back; nextTop.value = top; turn = first ? 1 : 0; sky = name;
  // phones have little graphics memory: keep only the two skies on screen there (the others are sent again when needed)
  for (const t of gone) if (t && ![homeBack, homeTop, nextBack, nextTop].some(u => u.value === t)) t.dispose();
}
let warm = false;
function loadRest() {
  warm = true;
  panes.forEach(p => p.userData.u.uMap.value = use(p.userData.name));
  cars.forEach((m, i) => m.userData.u.uMap.value = texture(`img/3d/car-${FLEET[i]}.webp`));
  use("radio"); use("picker"); SKIES.forEach(skyTextures);
}
new MutationObserver(setLang).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });

/** Themes chapter: null = follow the page, "neon" or a colour = the visitor's choice. */
addEventListener("lane-theme", e => { choice = e.detail; if (choice && choice !== "neon") colour = choice; wake(); });

// The colours and themes drawn on the tablet's Themes screen (1280 × 800) work too: they press the matching button of the page.
const HOT = [[24, 64, 354, 358, BLUE], [368, 64, 698, 358, "neon"],
  ...[BLUE, "#22c57a", "#ff8a2a", "#ff4d5e", "#8f6bff", "#f5c400"].map((c, i) => [732 + i * 54, 277, 786 + i * 54, 337, c])];
const ray = new THREE.Raycaster(), spot = new THREE.Vector2();
function themeAt(e) {
  if (current !== "themes" || !tablet.visible || e.target.closest?.("a, button, .solid")) return null;
  ray.setFromCamera(spot.set(e.clientX / W * 2 - 1, 1 - e.clientY / H * 2), camera);
  const hit = ray.intersectObject(screen)[0];
  if (!hit) return null;
  const x = hit.uv.x * 1280, y = (1 - hit.uv.y) * 800, h = HOT.find(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1);
  return h && document.querySelector(`[data-theme="${h[4]}"]`);
}
document.querySelector("[data-pose=themes]").addEventListener("click", e => themeAt(e)?.click());   // on the section: iPhone ignores taps heard only by the window
addEventListener("pointermove", e => { document.documentElement.style.cursor = themeAt(e) ? "pointer" : ""; }, { passive: true });

/* ------------------------------------------------------------------ frame */

const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
if (matchMedia("(hover: hover)").matches) addEventListener("pointermove", e => { pointer.x = e.clientX / W * 2 - 1; pointer.y = e.clientY / H * 2 - 1; });

const hud = document.getElementById("speed");
const pickers = document.querySelectorAll("[data-car]"), skyPickers = document.querySelectorAll("[data-sky]");
const press = (list, n) => list.forEach((b, i) => { if ((b.getAttribute("aria-pressed") === "true") !== (i === n)) b.setAttribute("aria-pressed", i === n); });
const HELLO = 3.4;
let hello = still ? HELLO : 0, patience = 0;
let at = -1, vel = 0, brake = 0, neon = 0, intro = still ? 9 : 0, wipe = 1, last = 0, tint = 0, slow = 0, lastCss = "";
const accent = rgb(BLUE), goal = new THREE.Vector3();

function where() {
  const y = scrollY;
  let i = 0;
  while (i < chapters.length - 1 && y >= chapters[i + 1].top) i++;
  return i + clamp((y - chapters[i].top) / chapters[i].h, 0, .9999);
}

function draw(now) {
  const dt = min(.05, (now - last) / 1000 || .016); last = now;
  const target = where(), before = at;
  at = at < 0 || still || abs(target - at) > 2.5 ? target : lerp(at, target, 1 - Math.exp(-dt * 7));
  vel = lerp(vel, (at - before) / dt, .15);
  brake = lerp(brake, vel < -.02 ? 1 : 0, .15);

  const i = min(chapters.length - 1, floor(at)), c = chapters[i], pin = max(.05, (c.h - H) / c.h);
  const f = at - i, hold = clamp(f / pin), go = i < chapters.length - 1 ? smooth(0, 1, (f - pin) / (1 - pin)) : 0;
  const A = full(c.id, hold), B = go > 0 ? full(chapters[i + 1].id, 0) : A, p = {};
  for (const k in A) p[k] = go > 0 ? mixv(A[k], B[k], go) : A[k];
  // switches that should not fade in half-way
  if (go > 0) { p.pick = go < .5 ? A.pick : B.pick; p.roll = go < .5 ? A.roll : B.roll; p.trip = go < .5 ? A.trip : B.trip; }

  const T = still ? 3 : G.uTime.value + dt;
  G.uTime.value = T;
  const boost = clamp(abs(vel) * 1.6);
  G.uTravel.value = still ? at * 60 : G.uTravel.value + dt * (p.spd * 17 + boost * 70 * (vel < 0 ? -.35 : 1));
  G.uSpeed.value = clamp(p.spd * .32 - .1 + boost, 0, 1.4);
  G.uBend.value.set(sin(T * .21) * .0011 + sin(at * 2.3) * .0009, sin(T * .13) * .00018);

  /* colours */
  const wantNeon = choice === "neon" ? 1 : choice ? 0 : p.n;
  neon = still ? wantNeon : lerp(neon, wantNeon, 1 - Math.exp(-dt * 5));
  G.uNeon.value = neon;
  goal.copy(rgb(colour)).lerp(rgb(PINK), smooth(.3, .8, neon));
  accent.lerp(goal, still ? 1 : 1 - Math.exp(-dt * 8)); G.uAccent.value.copy(accent);
  tint = clamp(accent.distanceTo(rgb(BLUE)) * 3); uTint.value = tint;
  const css = "#" + ["x", "y", "z"].map(k => Math.round(accent[k] * 255).toString(16).padStart(2, "0")).join("");
  if (css !== lastCss) document.documentElement.style.setProperty("--accent", lastCss = css);

  /* camera */
  pointer.sx = lerp(pointer.sx, pointer.x, .06); pointer.sy = lerp(pointer.sy, pointer.y, .06);
  camera.position.set(p.c[0] + pointer.sx * .35, p.c[1] - pointer.sy * .16, p.c[2]);
  camera.lookAt(p.l[0], p.l[1], p.l[2]);
  camera.rotateZ(-G.uBend.value.x * 14 * p.spd);
  const kick = camera.fov + boost * 9; camera.projectionMatrix.makePerspective(...lens(kick)); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

  /* tablet */
  G.uSky.value.set(...p.sky); rain.visible = p.sky[2] > .02; snow.visible = p.sky[3] > .02;
  const stage = go < .5 ? c.id === "sky" ? Math.round(hold * 4) : 2 : chapters[i + 1].id === "sky" ? 0 : 2;
  if (lang) showSky(SKIES[stage]);
  turn = min(1, turn + dt * 2.2); uTurn.value = turn;
  if (c.id === "sky") press(skyPickers, stage);
  // First the car says hello, as in the app: lights off, lights on and greeting, and only then Home. Scrolling skips it.
  if (homeTop.value) {
    const [off, on] = [use("intro1"), use("intro2")];
    if (at > .3) hello = HELLO;
    if (off.ready && on.ready) hello += dt; else if ((patience += dt) > 1.5) hello = HELLO;
    if (hello >= HELLO) intro += dt;
  }
  const s = p.s * fit, bob = still ? 0 : sin(T * .9) * .035;
  tablet.visible = p.a > .01 && p.t[1] < 10 && homeTop.value != null;
  tablet.position.set(p.t[0], p.t[1] + bob, p.t[2]); tablet.scale.setScalar(s);
  tablet.rotation.set(p.r[0] + pointer.sy * .10, p.r[1] + pointer.sx * .16 + (still ? 0 : sin(T * .6) * .02), p.r[2]);
  uFade.value = p.a * max(smooth(0, .7, hello < HELLO ? hello : 0), hello < HELLO ? 0 : patience > 1.5 || still ? smooth(0, .5, intro) : 1);
  shell.material.depthWrite = base.material.depthWrite = p.a > .995;     // while it fades, what is behind shows through
  glass.material.uniforms.uSlide.value = sin(p.r[1]) * 1.6 + pointer.sx * .6;

  const pick = SCREEN[go < .5 ? c.id : chapters[i + 1].id] || "home", want = typeof pick === "function" ? pick(go < .5 ? hold : 0) : pick;
  if (want !== current) {
    const u = screen.material.uniforms;
    const t = use(want);
    if (t.ready) { u.uA.value = u.uB.value || t; u.uB.value = t; wipe = current && !still ? 0 : 1; current = want; }
  }
  wipe = min(1, wipe + dt * 1.6);
  screen.material.uniforms.uMix.value = wipe;
  const flat = p.x < .02, home = current === "home" || !current;
  screen.material.uniforms.uShow.value = home && (wipe >= 1 || !flat) ? 0 : 1;
  const greet = screen.material.uniforms, greeting = home && hello > 0 && intro < .5 && !still && patience <= 1.5;
  greet.uSoft.value = greeting ? 1 : 0;
  if (greeting) { greet.uA.value = use("intro1"); greet.uB.value = use("intro2"); greet.uMix.value = smooth(1.1, 1.35, hello); greet.uShow.value = 1 - smooth(0, .5, intro); }
  else if (greet.uB.value === use("intro2")) { greet.uA.value = greet.uB.value = use("home"); use("intro1").dispose(); use("intro2").dispose(); }
  layers.forEach((m, n) => {
    const d = m.userData, t = clamp((intro - .15 - n * .13) / 1.15), e = 1 - (1 - t) ** 4, off = 1 - e, breathe = still ? 0 : sin(T * 1.1 + n * 1.7) * .03 * p.x;
    m.visible = home;
    m.position.set(d.x * (1 + p.x * .10) + d.from[0] * off, d.y * (1 + p.x * .10) + d.from[1] * off, .058 + n * .0006 + d.depth * p.x + breathe + d.from[2] * off);
    m.rotation.set(d.from[1] * off * .4, d.from[0] * off * .4, off * .8);
    m.material.uniforms.uA.value = smooth(0, .35, t); m.material.uniforms.uLift.value = smooth(0, .4, p.x) + off;
  });

  /* city */
  const rise = p.city; uRise.value = rise; city.visible = rise > .005;
  if (city.visible) {
    const { curve, rider, pin } = city.userData, u = clamp(p.trip * .96 + .02);
    uTrip.value = u;
    const q = curve.getPointAt(u), d = curve.getTangentAt(u);
    rider.position.set(q.x, q.y, .012); rider.rotation.z = Math.atan2(d.y, d.x) - PI / 2; rider.visible = rise > .6;
    pin.scale.setScalar(max(.001, smooth(.8, 1, rise))); pin.position.z = still ? 0 : abs(sin(T * 2.2)) * .05;
  }

  /* sound, cars, signs, screens */
  uSound.value = p.eq; uAt.value.set(p.t[0], 0, p.t[2]); G.uPulse.value.set(p.t[0], p.t[2], p.eq, 0);
  rear.visible = p.k[1] > -62; rear.position.set(p.k[0], 0, p.k[1]);
  const kd = max(0, -p.k[1]); rear.position.x += G.uBend.value.x * kd * kd; rear.position.y = G.uBend.value.y * kd * kd;
  rear.rotation.z = -G.uBend.value.x * 9 + (still ? 0 : sin(T * 17) * .0012 * p.spd);
  G.uCar.value.set(p.k[0], p.k[1], rear.visible ? smooth(-62, -40, p.k[1]) : 0, brake);

  uPlat.value = p.plat; garage.visible = p.plat > .01;
  if (garage.visible) {
    garage.position.set(tall ? 0 : 2, tall ? 1.1 : .42, 0); garage.scale.setScalar(tall ? min(1, fit * .82) : lerp(.8, 1, smooth(1.2, 1.7, W / H)));
    const near = Math.round(p.pick), pick = near + Math.sign(p.pick - near) * smooth(.22, .5, abs(p.pick - near)) * .5;
    cars.forEach((m, n) => {
      const a = (n - pick) / FLEET.length * TURN, z = cos(a);
      m.position.set(sin(a) * 5.2, .02, (z - 1) * 4.2); m.userData.u.uDim.value = smooth(.55, 1, z) * .9 + .1; m.renderOrder = 20 + z * 10; m.visible = z > -.6 && !!m.userData.u.uMap.value?.ready;
    });
    press(pickers, near);
  }
  const driving = c.id === "drive" ? hold : -1;
  signs.forEach((g, n) => { const u = (driving - [.12, .5][n]) / .42; g.visible = u > 0 && u < 1; const z = lerp(-120, 12, clamp(u)); g.position.set(G.uBend.value.x * z * z * (z < 0), G.uBend.value.y * z * z * (z < 0), z); });
  traffic.forEach(m => { const { x, a, b } = m.userData, u = (driving - a) / (b - a); m.visible = u > 0 && u < 1; const z = lerp(-110, 12, clamp(u)); m.position.set(x + G.uBend.value.x * z * z * (z < 0), 0, z); });
  if (hud && driving >= 0) { const v = String(Math.round(smooth(.02, .5, hold) * 90)); if (hud.textContent !== v) hud.textContent = v; }

  uWheel.value = p.wheel; wheel.visible = p.wheel > .01;
  if (wheel.visible) {
    wheel.position.set(tall ? 0 : 2.15, tall ? 3 : 2.3, tall ? -2.6 : -1.3); wheel.rotation.set(.10, p.roll + (still ? 0 : sin(T * .3) * .06), -.05);
    wheel.scale.setScalar((tall ? fit * 1.2 : lerp(.8, 1, smooth(1.2, 1.7, W / H))) * lerp(.4, 1, p.wheel));
    panes.forEach((m, n) => { m.visible = !!m.userData.u.uMap.value?.ready; m.position.y = sin(m.rotation.y * 2 + T * .7) * .10; m.renderOrder = 20 + cos(m.rotation.y + wheel.rotation.y) * 9; });
  }
  renderer.render(scene, camera);
}
function lens(fov) { const n = .05, t = n * Math.tan(fov * PI / 360), r = t * W / H; return [-r, r, t, -t, n, 700]; }

/* ------------------------------------------------------------------ loop */

let queued = false, times = [];
function wake() { if (!queued) { queued = true; requestAnimationFrame(tick); } }
function tick(now) {
  queued = false;
  const r = solid.getBoundingClientRect(), covered = r.top <= 0 && r.bottom >= H;
  if (!document.hidden && !covered) {
    const gap = now - last;
    draw(now);
    // slower devices: fewer pixels before fewer frames
    if (!still && gap < 200 && intro > 2) { times.push(gap); if (times.length > 50) { times.sort((a, b) => a - b); if (times[25] > 24 && dprCap > .8) { dprCap = max(.8, dpr * .8); resize(); } times = []; } }
  } else last = now;
  if (!still && !document.hidden) wake();
}

addEventListener("resize", resize);
addEventListener("scroll", wake, { passive: true });
document.addEventListener("visibilitychange", wake);
new ResizeObserver(resize).observe(document.body);
canvas.addEventListener("webglcontextlost", () => document.documentElement.classList.remove("gl"));

setLang(); resize();
addEventListener("load", () => setTimeout(loadRest, 300));
if (document.readyState === "complete") loadRest();
document.fonts?.ready.then(wake);
document.documentElement.classList.add("gl");
