// Les oeuvres et leurs effets. Chaque oeuvre a un effet qui prolonge ce qu'elle raconte :
//  - Le Guetteur : le regard suit le visiteur, la peinture coule hors de la toile, la toile prend du relief.
//  - Tendresse   : le dessin se trace au fil du defilement, les chiens respirent, le graphite brille sous la lumiere.
//  - Etude de dos: la figure se forme a partir d'un nuage de poussiere de fusain, lumiere rasante sur la matiere.
//  - Emplacements a venir : animation standard (apparition du texte et du cartel), sans effet dedie.
import * as THREE from 'three';
import { WORKS } from './config.js';

const NOISE = /* glsl */`
  float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
    return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
  float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
`;
const VERT = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const damp = (cur, target, k, dt) => cur + (target - cur) * (1 - Math.exp(-k * dt));

// ============================================================================ Le Guetteur
const DRIPS = `
  #define ND 9
  uniform float uDX[ND]; uniform float uDY[ND]; uniform float uDW[ND]; uniform float uDL[ND];
  vec2 drips(vec2 p){
    float cov = 0.0, hl = 0.0;
    for (int i = 0; i < ND; i++){
      float L = uDL[i];
      if (L <= 0.0005) continue;
      float y0 = uDY[i], yEnd = y0 - L, fi = float(i);
      float wob = sin(p.y * 23.0 + fi * 1.7) * 0.0016 + sin(p.y * 61.0 + fi) * 0.0006;
      float dx = p.x - uDX[i] - wob;
      float t = clamp((y0 - p.y) / L, 0.0, 1.0);
      float w = uDW[i] * (0.45 + 0.55 * smoothstep(0.0, 0.35, t));
      float body = step(yEnd, p.y) * step(p.y, y0) * smoothstep(w, w * 0.55, abs(dx));
      float hr = uDW[i] * 1.45;
      float head = smoothstep(hr, hr * 0.62, length(vec2(dx, (p.y - (yEnd + hr * 0.55)) * 0.78)));
      float c = max(body, head);
      cov = max(cov, c);
      hl = max(hl, c * smoothstep(w * 0.5, w * 0.12, abs(dx - w * 0.38)));
    }
    return vec2(cov, hl);
  }`;

function guetteur(a, tex, mask, meta) {
  const w = a.width, h = a.height;
  const eyes = meta.guetteur.eyes_uv_topleft.map(([u, v]) => new THREE.Vector2(u, 1 - v));
  // coulures : x (m, relatif au centre), depart y (m), largeur, longueur max, vitesse, retard
  const N = 9;
  const xs = [0.355, 0.385, 0.415, 0.452, 0.49, 0.522, 0.556, 0.592, 0.628];
  const drips = xs.map((u, i) => ({
    x: (u - 0.5) * w + (Math.random() - 0.5) * 0.008,
    y: (0.24 + Math.random() * 0.08 - 0.5) * h,
    w: 0.0045 + Math.random() * 0.0045,
    max: [0.28, 0.9, 0.42, 1.55, 0.6, 1.2, 0.35, 1.7, 0.5][i] * (0.85 + Math.random() * 0.3),
    speed: 0.05 + Math.random() * 0.06,
    delay: Math.random() * 2.2,
    len: 0,
  }));
  const shared = {
    uDX: { value: drips.map((d) => d.x) }, uDY: { value: drips.map((d) => d.y) },
    uDW: { value: drips.map((d) => d.w) }, uDL: { value: new Array(N).fill(0) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...shared, tMap: { value: tex }, tMask: { value: mask }, uSize: { value: new THREE.Vector2(w, h) },
      uE0: { value: eyes[0] }, uE1: { value: eyes[1] }, uLook: { value: new THREE.Vector2() },
      uPar: { value: new THREE.Vector2() }, uGlow: { value: 0 }, uTime: { value: 0 }, uLight: { value: 0.86 },
    },
    vertexShader: VERT,
    fragmentShader: /* glsl */`
      uniform sampler2D tMap; uniform sampler2D tMask; uniform vec2 uSize; uniform vec2 uE0; uniform vec2 uE1;
      uniform vec2 uLook; uniform vec2 uPar; uniform float uGlow; uniform float uTime; uniform float uLight;
      varying vec2 vUv;
      ${DRIPS}
      void main(){
        vec2 asp = vec2(uSize.x / uSize.y, 1.0);
        vec2 uv = vUv;
        // profondeur (2.5D) : poteau devant, chat au milieu, fond derriere
        float m = texture(tMask, uv).r;
        float post = 1.0 - smoothstep(0.305, 0.335, uv.x);
        float depth = mix(mix(-0.6, 0.25, m), 0.7, post);
        uv += uPar * depth * 0.011;
        // le regard suit
        vec2 d0 = (uv - uE0) * asp, d1 = (uv - uE1) * asp;
        float m0 = smoothstep(0.03, 0.011, length(d0)), m1 = smoothstep(0.03, 0.011, length(d1));
        uv -= (m0 + m1) * uLook * 0.0062 / asp;
        vec3 col = texture(tMap, uv).rgb;
        // eclairage du projecteur
        vec2 c = (vUv - vec2(0.5, 0.56)) * asp;
        col *= (1.0 - 0.38 * dot(c, c)) * uLight;
        // reflets dans les yeux
        vec2 g0 = d0 + vec2(0.0075, -0.0065) + uLook * 0.004, g1 = d1 + vec2(0.0075, -0.0065) + uLook * 0.004;
        float glint = exp(-dot(g0, g0) / 0.000016) + exp(-dot(g1, g1) / 0.000016);
        float halo = exp(-dot(d0, d0) / 0.00045) + exp(-dot(d1, d1) / 0.00045);
        float pulse = 0.85 + 0.15 * sin(uTime * 1.3);
        col += vec3(0.85, 1.0, 0.96) * glint * uGlow * 2.2 * pulse;
        col += vec3(0.25, 0.7, 0.62) * halo * uGlow * 0.22;
        // peinture fraiche qui coule
        vec2 p = (vUv - 0.5) * uSize;
        vec2 dr = drips(p);
        col = mix(col, vec3(0.006, 0.012, 0.014), dr.x * 0.96);
        col += vec3(0.2, 0.28, 0.28) * dr.y * 0.55;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  // les coulures continuent sur le mur, sous la toile, jusqu'au sol
  const H2 = a.center[1] - h / 2 - 0.015;
  const wallMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uSize: { value: new THREE.Vector2(w, h) }, uH2: { value: H2 } },
    vertexShader: VERT,
    fragmentShader: /* glsl */`
      uniform vec2 uSize; uniform float uH2; varying vec2 vUv;
      ${DRIPS}
      void main(){
        vec2 p = vec2((vUv.x - 0.5) * uSize.x, -uSize.y * 0.5 - (1.0 - vUv.y) * uH2);
        vec2 dr = drips(p);
        if (dr.x < 0.01) discard;
        vec3 col = vec3(0.006, 0.012, 0.014) + vec3(0.2, 0.28, 0.28) * dr.y * 0.5;
        gl_FragColor = vec4(col, dr.x);
      }`,
    transparent: true, depthWrite: false,
  });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(w, H2), wallMat);
  wall.position.set(0, -h / 2 - H2 / 2, -0.038);
  wall.renderOrder = 2;

  let focusTime = 0, glow = 0, look = new THREE.Vector2(), par = new THREE.Vector2();
  return {
    meshes: [plane, wall], pick: plane,
    update({ t, dt, st, pointer, camLocal }) {
      const focused = st.presence > 0.6 && st.phase > -0.25;
      focusTime = focused ? focusTime + dt : Math.max(0, focusTime - dt * 3);
      for (let i = 0; i < N; i++) {
        const d = drips[i];
        const k = clamp01((focusTime - d.delay) * d.speed / d.max);
        d.len = d.max * (1 - Math.pow(1 - k, 2.2));
        shared.uDL.value[i] = d.len * smooth(0.0, 0.5, st.presence);
      }
      glow = damp(glow, focused ? 1 : 0, 1.6, dt);
      mat.uniforms.uGlow.value = glow;
      mat.uniforms.uTime.value = t;
      // direction du regard : vers le pointeur (souris) ou, a defaut, vers la camera
      const tgt = pointer.active ? pointer.uv : camLocal;
      const eye = mat.uniforms.uE0.value.clone().add(mat.uniforms.uE1.value).multiplyScalar(0.5);
      const v = new THREE.Vector2((tgt.x - eye.x) * w / h, tgt.y - eye.y);
      const len = v.length();
      if (len > 1e-4) v.multiplyScalar(Math.min(1, len * 2.2) / len);
      look.lerp(v, 1 - Math.exp(-dt * 5));
      mat.uniforms.uLook.value.copy(look).multiplyScalar(st.presence);
      const pv = new THREE.Vector2(camLocal.x - 0.5, camLocal.y - 0.5).multiplyScalar(2.0);
      pv.clampLength(0, 1);
      par.lerp(pv, 1 - Math.exp(-dt * 4));
      mat.uniforms.uPar.value.copy(par);
    },
  };
}

// ============================================================================ Tendresse
function tendresse(a, tex, opts) {
  const w = a.width, h = a.height;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      tMap: { value: tex }, uReveal: { value: 0 }, uTime: { value: 0 }, uFocus: { value: 0 },
      uMouse: { value: new THREE.Vector2(0.5, 0.5) }, uSize: { value: new THREE.Vector2(w, h) }, uLight: { value: 0.93 },
    },
    vertexShader: VERT,
    fragmentShader: /* glsl */`
      uniform sampler2D tMap; uniform float uReveal; uniform float uTime; uniform float uFocus; uniform vec2 uMouse;
      uniform vec2 uSize; uniform float uLight;
      varying vec2 vUv;
      ${NOISE}
      void main(){
        vec2 asp = vec2(uSize.x / uSize.y, 1.0);
        vec2 uv = vUv;
        // les deux chiens respirent (deux rythmes)
        vec2 c1 = vec2(0.40, 0.40), c2 = vec2(0.56, 0.70);
        float b1 = 0.5 + 0.5 * sin(uTime * 1.25), b2 = 0.5 + 0.5 * sin(uTime * 1.07 + 1.9);
        vec2 d1 = uv - c1; uv -= d1 * exp(-dot(d1, d1) / 0.07) * b1 * 0.011 * uFocus;
        vec2 d2 = uv - c2; uv -= d2 * exp(-dot(d2, d2) / 0.05) * b2 * 0.009 * uFocus;
        vec3 tex = texture(tMap, uv).rgb;
        vec2 q = (vUv - 0.5) * vec2(1.6, 1.3);
        vec3 paper = vec3(0.905, 0.862, 0.795) * (1.0 - 0.115 * dot(q, q));
        float lum = dot(tex, vec3(0.299, 0.587, 0.114));
        float dark = clamp(1.0 - lum / (paper.g + 0.02), 0.0, 1.0);
        // ordre de trace : traits appuyes d'abord, du coeur du dessin vers les bords, avec du hasard
        float n = fbm(vUv * vec2(5.0, 7.0));
        float ord = 0.42 * n + 0.36 * length((vUv - vec2(0.47, 0.52)) * vec2(1.0, 0.85)) + 0.26 * (1.0 - dark);
        float R = uReveal * 1.22;
        float a = smoothstep(ord, ord + 0.045, R);
        float front = smoothstep(ord - 0.01, ord + 0.02, R) * (1.0 - smoothstep(ord + 0.03, ord + 0.11, R));
        float hatch = step(0.42, fract((vUv.x * 0.8 + vUv.y) * 210.0 + n * 6.0));
        a *= mix(1.0, hatch, front * 0.9);
        vec3 col = mix(paper, tex, a);
        col *= 1.0 - 0.18 * front * dark;
        // le graphite accroche la lumiere sous le pointeur
        vec2 md = (vUv - uMouse) * asp;
        float sheen = exp(-dot(md, md) / 0.010) * pow(dark, 1.25) * a;
        col += vec3(0.6, 0.62, 0.68) * sheen * 0.42 * uFocus;
        vec2 c = (vUv - vec2(0.5, 0.56)) * asp;
        col *= (1.0 - 0.28 * dot(c, c)) * uLight;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);

  // poussiere de graphite qui tombe lentement devant le dessin
  const n = opts.mobile ? 50 : 110;
  const g = new THREE.BufferGeometry();
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const dmat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uSize: { value: new THREE.Vector2(w, h) }, uPR: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec4 aSeed; uniform float uTime; uniform vec2 uSize; uniform float uPR; varying float vA;
      void main(){
        float fall = fract(aSeed.y - uTime * (0.015 + aSeed.z * 0.02));
        vec3 p = vec3((aSeed.x - 0.5) * uSize.x * 1.5 + sin(uTime * 0.5 + aSeed.w * 20.0) * 0.03,
                      (fall - 0.5) * uSize.y * 1.5, 0.05 + aSeed.w * 0.55);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        vA = smoothstep(0.0, 0.15, fall) * smoothstep(1.0, 0.8, fall);
        gl_PointSize = min((1.0 + aSeed.z * 1.6) * uPR * 2.0 / max(0.6, -mv.z), 2.2 * uPR);
      }`,
    fragmentShader: /* glsl */`
      uniform float uOpacity; varying float vA;
      void main(){ vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard; gl_FragColor = vec4(vec3(0.16, 0.15, 0.14), vA * uOpacity * 0.45); }`,
    transparent: true, depthWrite: false,
  });
  const dust = new THREE.Points(g, dmat);
  dust.frustumCulled = false; dust.layers.set(1); dust.renderOrder = 4;

  let focus = 0, reveal = 0;
  return {
    meshes: [plane, dust], pick: plane, dustMat: dmat,
    update({ t, dt, st, pointer }) {
      // le dessin se trace pendant l'approche et l'arret ; il s'efface si l'on remonte
      const target = clamp01((st.phase + 0.55) / 1.25);
      reveal = damp(reveal, target, 3.0, dt);
      focus = damp(focus, st.presence > 0.6 ? 1 : 0, 1.4, dt);
      mat.uniforms.uReveal.value = reveal;
      mat.uniforms.uFocus.value = focus;
      mat.uniforms.uTime.value = t;
      if (pointer.active) mat.uniforms.uMouse.value.lerp(pointer.uv, 1 - Math.exp(-dt * 10));
      dmat.uniforms.uTime.value = t;
      dmat.uniforms.uOpacity.value = focus;
    },
  };
}

// ============================================================================ Etude de dos
function sampleDarkPixels(img, count) {
  const W = 220, H = Math.round(W * img.height / img.width);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const weights = new Float32Array(W * H);
  let total = 0;
  for (let i = 0; i < W * H; i++) {
    const l = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
    const dark = Math.max(0, 1 - l / 0.9);
    const wgt = Math.pow(dark, 1.5);
    weights[i] = wgt; total += wgt;
  }
  const out = new Float32Array(count * 3);
  // echantillonnage par cumul
  const cdf = new Float32Array(W * H);
  let acc = 0;
  for (let i = 0; i < W * H; i++) { acc += weights[i] / total; cdf[i] = acc; }
  for (let k = 0; k < count; k++) {
    const r = Math.random();
    let lo = 0, hi = W * H - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < r) lo = mid + 1; else hi = mid; }
    const x = (lo % W) + Math.random(), y = Math.floor(lo / W) + Math.random();
    const l = (d[lo * 4] * 0.299 + d[lo * 4 + 1] * 0.587 + d[lo * 4 + 2] * 0.114) / 255;
    out.set([x / W, 1 - y / H, l], k * 3);
  }
  return out;
}

function etude(a, tex, img, opts) {
  const w = a.width, h = a.height;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      tMap: { value: tex }, uImg: { value: 0 }, uTime: { value: 0 }, uFocus: { value: 0 },
      uMouse: { value: new THREE.Vector2(0.5, 0.6) }, uTexel: { value: new THREE.Vector2(1 / img.width, 1 / img.height) },
      uSize: { value: new THREE.Vector2(w, h) }, uLight: { value: 0.86 },
    },
    vertexShader: VERT,
    fragmentShader: /* glsl */`
      uniform sampler2D tMap; uniform float uImg; uniform float uTime; uniform float uFocus; uniform vec2 uMouse;
      uniform vec2 uTexel; uniform vec2 uSize; uniform float uLight;
      varying vec2 vUv;
      float L(vec2 p){ return dot(texture(tMap, p).rgb, vec3(0.333)); }
      void main(){
        vec3 tex = texture(tMap, vUv).rgb;
        // relief de la matiere : lumiere rasante qui tourne lentement et suit le pointeur
        float lx = L(vUv + vec2(uTexel.x * 1.5, 0.0)) - L(vUv - vec2(uTexel.x * 1.5, 0.0));
        float ly = L(vUv + vec2(0.0, uTexel.y * 1.5)) - L(vUv - vec2(0.0, uTexel.y * 1.5));
        vec3 N = normalize(vec3(-lx * 7.0, -ly * 7.0, 1.0));
        vec3 Ld = normalize(vec3(cos(uTime * 0.31) * 0.55 + (uMouse.x - 0.5) * 1.2, 0.45 + sin(uTime * 0.23) * 0.3 + (uMouse.y - 0.5) * 0.8, 0.7));
        float sh = dot(N, Ld) / Ld.z;
        tex *= mix(1.0, sh, 0.6 * uFocus);
        vec3 paper = vec3(0.80, 0.793, 0.774);
        vec3 col = mix(paper, tex, uImg);
        vec2 c = (vUv - vec2(0.5, 0.56)) * vec2(uSize.x / uSize.y, 1.0);
        col *= (1.0 - 0.3 * dot(c, c)) * uLight;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);

  // nuage de poussiere de fusain -> la figure
  const count = opts.mobile ? 16000 : 52000;
  const s = sampleDarkPixels(img, count);
  const g = new THREE.BufferGeometry();
  const target = new Float32Array(count * 3), rnd = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    target.set([(s[i * 3] - 0.5) * w, (s[i * 3 + 1] - 0.5) * h, 0.004], i * 3);
    rnd.set([Math.random(), Math.random(), Math.random(), s[i * 3 + 2]], i * 4);
  }
  g.setAttribute('position', new THREE.BufferAttribute(target, 3));
  g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
  const pmat = new THREE.ShaderMaterial({
    uniforms: { uAssemble: { value: 0 }, uTime: { value: 0 }, uPR: { value: 1 }, uVis: { value: 0 }, uSize: { value: opts.mobile ? 5.5 : 4.2 } },
    vertexShader: /* glsl */`
      attribute vec4 aRnd; uniform float uAssemble; uniform float uTime; uniform float uPR; uniform float uSize;
      varying float vA; varying float vT; varying float vL;
      void main(){
        float t = clamp(uAssemble * 1.45 - aRnd.x * 0.45, 0.0, 1.0);
        t = t * t * (3.0 - 2.0 * t);
        float ang = aRnd.y * 6.2832 + uTime * (0.12 + aRnd.z * 0.18);
        float rad = 0.25 + aRnd.z * 0.9;
        vec3 cloud = vec3(position.x * 0.6 + cos(ang) * rad * 0.55,
                          position.y * 0.5 + 0.15 + sin(ang * 1.3) * rad * 0.35 + sin(uTime * 0.2 + aRnd.x * 9.0) * 0.12,
                          0.25 + aRnd.w * 0.15 + aRnd.z * 0.75 + sin(ang) * 0.18);
        vec3 p = mix(cloud, position, t);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        vT = t; vL = aRnd.w;
        vA = mix(0.35, 0.85, t);
        gl_PointSize = uSize * uPR * mix(1.5, 1.0, t) / max(0.3, -mv.z);
      }`,
    fragmentShader: /* glsl */`
      uniform float uVis; uniform float uAssemble; varying float vA; varying float vT; varying float vL;
      void main(){
        vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); if (d > 0.25) discard;
        vec3 col = mix(vec3(0.42, 0.42, 0.45), vec3(0.03 + vL * 0.25), vT);
        float a = vA * uVis * exp(-d * 6.0) * (1.0 - smoothstep(0.9, 1.0, uAssemble));
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true, depthWrite: false,
  });
  const pts = new THREE.Points(g, pmat);
  pts.frustumCulled = false; pts.layers.set(1); pts.renderOrder = 4;

  let assemble = 0, focus = 0;
  return {
    meshes: [plane, pts], pick: plane, dustMat: pmat,
    update({ t, dt, st, pointer }) {
      const ph = st.phase;
      const target = ph <= 0.5 ? smooth(-0.75, 0.42, ph) : 1 - smooth(1.05, 1.55, ph);
      assemble = damp(assemble, target, 2.6, dt);
      focus = damp(focus, st.presence > 0.6 ? 1 : 0, 1.2, dt);
      pmat.uniforms.uAssemble.value = assemble;
      pmat.uniforms.uTime.value = t;
      pmat.uniforms.uVis.value = smooth(0.0, 0.08, assemble) * smooth(0, 0.3, st.presence + assemble);
      mat.uniforms.uImg.value = smooth(0.8, 0.98, assemble);
      mat.uniforms.uFocus.value = focus;
      mat.uniforms.uTime.value = t;
      if (pointer.active) mat.uniforms.uMouse.value.lerp(pointer.uv, 1 - Math.exp(-dt * 6));
    },
  };
}

// ============================================================================ emplacements a venir
function textCanvas(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function placeholder(a) {
  const w = a.width, h = a.height;
  const px = 900, py = Math.round(px * h / w);
  const tex = textCanvas(px, py, (ctx, W, H) => {
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(52, 46, 40, 0.78)';
    ctx.font = `italic 300 ${Math.round(W * 0.085)}px "Cormorant Garamond", serif`;
    ctx.fillText('Œuvre à venir', W / 2, H / 2);
    ctx.fillStyle = 'rgba(52, 46, 40, 0.5)';
    ctx.font = `400 ${Math.round(W * 0.026)}px "Inter Tight", sans-serif`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(W * 0.008)}px`;
    ctx.fillText('SAISON 2026 — 2027', W / 2, H / 2 + W * 0.075);
    ctx.strokeStyle = 'rgba(52, 46, 40, 0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W / 2 - W * 0.06, H / 2 + W * 0.03); ctx.lineTo(W / 2 + W * 0.06, H / 2 + W * 0.03); ctx.stroke();
  });
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false });
  mat.color.setScalar(0.85);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  plane.position.z = 0.001;
  let o = 0;
  return {
    meshes: [plane], pick: plane,
    update({ t, dt, st }) {
      o = damp(o, st.presence > 0.3 ? 1 : 0.25, 1.5, dt);
      mat.opacity = o * (0.88 + 0.12 * Math.sin(t * 0.8));
    },
  };
}

// ============================================================================ oeuvre simple (emplacement rempli plus tard)
function plain(a, tex) {
  const w = a.width, h = a.height;
  const img = tex.image;
  const mat = new THREE.ShaderMaterial({
    uniforms: { tMap: { value: tex }, uFit: { value: new THREE.Vector2(1, 1) }, uOpacity: { value: 0 } },
    vertexShader: VERT,
    fragmentShader: /* glsl */`
      uniform sampler2D tMap; uniform vec2 uFit; uniform float uOpacity; varying vec2 vUv;
      void main(){
        vec2 uv = (vUv - 0.5) / uFit + 0.5;   // l'image tient dans le cadre sans etre deformee
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
        vec3 col = texture(tMap, uv).rgb;
        vec2 c = vUv - vec2(0.5, 0.56);
        col *= (1.0 - 0.3 * dot(c, c)) * 0.9;
        gl_FragColor = vec4(col, uOpacity);
      }`,
    transparent: true,
  });
  const ia = img.width / img.height, fa = w / h;
  mat.uniforms.uFit.value.set(ia < fa ? ia / fa : 1, ia < fa ? 1 : fa / ia);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  plane.position.z = 0.002;
  let o = 0;
  return {
    meshes: [plane], pick: plane,
    update({ dt, st }) { o = damp(o, st.presence > 0.2 ? 1 : 0.6, 2, dt); mat.uniforms.uOpacity.value = o; },
  };
}

// ============================================================================ cartels muraux
function cartel(work) {
  const W = 640, H = 400;
  const tex = textCanvas(W, H, (ctx) => {
    ctx.fillStyle = '#efebe4'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(0,0,0,0.06)'; ctx.fillRect(0, H - 6, W, 6);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7b7268';
    ctx.font = '500 22px "Inter Tight", sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '5px';
    ctx.fillText(`N° ${work.number}`, 44, 70);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.fillStyle = '#1d1a17';
    ctx.font = '500 58px "Cormorant Garamond", serif';
    ctx.fillText(work.title, 44, 150);
    ctx.fillStyle = '#4c453e';
    ctx.font = 'italic 400 34px "Cormorant Garamond", serif';
    ctx.fillText(work.technique, 44, 205);
    ctx.font = '400 24px "Inter Tight", sans-serif';
    ctx.fillStyle = '#6a6259';
    ctx.fillText('Marin Lachenaud' + (work.year ? ` · ${work.year}` : ''), 44, 330);
  });
  const mat = new THREE.MeshBasicMaterial({ map: tex });
  mat.color.setScalar(0.7);
  return new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.125), mat);
}

// ============================================================================ ensemble
export class Artworks {
  constructor(scene, manager, layout, opts) {
    this.scene = scene; this.manager = manager; this.layout = layout; this.opts = opts;
    this.items = [];
  }

  async load() {
    const meta = await fetch('assets/art/art-meta.json').then((r) => r.json());
    const loader = new THREE.TextureLoader(this.manager);
    const loadTex = (url) => new Promise((res, rej) => loader.load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; res(t); }, undefined, rej));
    const loadImg = (url) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const [tG, mG, tT, tE, iE] = await Promise.all([
      loadTex('assets/art/guetteur.jpg'), new THREE.TextureLoader(this.manager).loadAsync('assets/art/guetteur_mask.png'),
      loadTex('assets/art/tendresse.jpg'), loadTex('assets/art/etude.jpg'), loadImg('assets/art/etude.jpg'),
    ]);
    for (const a of this.layout.art) {
      let fx;
      if (a.id === 'guetteur') fx = guetteur(a, tG, mG, meta);
      else if (a.id === 'tendresse') fx = tendresse(a, tT, this.opts);
      else if (a.id === 'etude') fx = etude(a, tE, iE, this.opts);
      else if (WORKS[a.id]?.image) fx = plain(a, await loadTex(WORKS[a.id].image));
      else fx = placeholder(a);
      const group = new THREE.Group();
      const c = new THREE.Vector3(...a.center), n = new THREE.Vector3(...a.normal);
      group.position.copy(c);
      group.lookAt(c.clone().add(n));
      for (const m of fx.meshes) group.add(m);
      // cartel a droite du cadre, contre le mur
      const work = WORKS[a.id];
      if (work && !this.opts.mobile) {
        const cl = cartel(work);
        const front = a.kind === 'canvas' ? 0.041 : 0.017;
        const side = this.opts.cartelSide?.[a.id] ?? 1;
        cl.position.set(side * (a.frame[0] / 2 + 0.26), -0.36, -front + 0.004);
        group.add(cl);
      }
      this.scene.add(group);
      group.updateMatrixWorld(true);
      fx.pick.userData.artId = a.id;
      this.items.push({ id: a.id, a, fx, group, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, c) });
    }
  }

  get pickables() { return this.items.map((i) => i.fx.pick); }
  get transient() { return this.items.flatMap((i) => i.fx.meshes.filter((m) => m.isPoints)); }

  setPixelRatio(pr) {
    for (const i of this.items) if (i.fx.dustMat) i.fx.dustMat.uniforms.uPR.value = pr;
  }

  update(t, dt, states, ray, camera) {
    const byId = Object.fromEntries(states.map((s) => [s.id, s]));
    const hit = new THREE.Vector3(), local = new THREE.Vector3();
    for (const it of this.items) {
      const st = byId[it.id] || { phase: -2, presence: 0 };
      // pointeur projete sur le plan de l'oeuvre (uv, meme hors cadre)
      const pointer = { active: false, uv: new THREE.Vector2(0.5, 0.5) };
      if (ray && ray.ray.intersectPlane(it.plane, hit)) {
        local.copy(hit); it.group.worldToLocal(local);
        pointer.active = true;
        pointer.uv.set(local.x / it.a.width + 0.5, local.y / it.a.height + 0.5);
      }
      local.copy(camera.position); it.group.worldToLocal(local);
      const camLocal = new THREE.Vector2(local.x / it.a.width + 0.5, local.y / it.a.height + 0.5);
      if (st.presence > 0.001 || it.wasActive) it.fx.update({ t, dt, st, pointer, camLocal });
      it.wasActive = st.presence > 0.001;
    }
  }
}
