// Le batiment : geometrie exportee de Blender + lumiere cuite (Cycles), sol en beton cire reflechissant,
// rayons de lumiere volumetriques et poussiere en suspension.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { B } from './tour.js';

const ATLAS = { SHELL_floor: 'floor', SHELL_walls: 'walls', SHELL_ceiling: 'ceiling', PROPS_all: 'props' };
// couleur lineaire * intensite (HDR : au-dela de 1 -> halo de bloom)
const EMIT = {
  EMIT_verriere: [0.96, 0.98, 1.0, 1.7],
  EMIT_oculus: [1.0, 0.92, 0.8, 2.6],
  EMIT_fenetre: [0.95, 0.97, 1.0, 1.05],
};

const NOISE_GLSL = /* glsl */`
  float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
    return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
  float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
`;

// ------------------------------------------------------------------------------------ reflet du sol
class FloorReflector {
  constructor(scale) {
    this.scale = scale;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.rt.texture.generateMipmaps = false;
    this.cam = new THREE.PerspectiveCamera();
    this.cam.layers.set(0);
    this.textureMatrix = new THREE.Matrix4();
    this._v = {
      n: new THREE.Vector3(0, 1, 0), p: new THREE.Vector3(), cw: new THREE.Vector3(), view: new THREE.Vector3(),
      look: new THREE.Vector3(), target: new THREE.Vector3(), rot: new THREE.Matrix4(),
      plane: new THREE.Plane(), clip: new THREE.Vector4(), q: new THREE.Vector4(),
    };
  }
  setSize(w, h) { this.rt.setSize(Math.max(4, Math.floor(w * this.scale)), Math.max(4, Math.floor(h * this.scale))); }
  update(renderer, scene, camera, hide) {
    const v = this._v, vc = this.cam;
    v.cw.setFromMatrixPosition(camera.matrixWorld);
    v.view.subVectors(v.p, v.cw);
    if (v.view.dot(v.n) > 0) return;
    v.view.reflect(v.n).negate().add(v.p);
    v.rot.extractRotation(camera.matrixWorld);
    v.look.set(0, 0, -1).applyMatrix4(v.rot).add(v.cw);
    v.target.subVectors(v.p, v.look).reflect(v.n).negate().add(v.p);
    vc.position.copy(v.view);
    vc.up.set(0, 1, 0).applyMatrix4(v.rot).reflect(v.n);
    vc.lookAt(v.target);
    vc.near = camera.near; vc.far = camera.far;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);
    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    // plan de coupe oblique (rien sous le sol)
    v.plane.setFromNormalAndCoplanarPoint(v.n, v.p).applyMatrix4(vc.matrixWorldInverse);
    v.clip.set(v.plane.normal.x, v.plane.normal.y, v.plane.normal.z, v.plane.constant);
    const e = vc.projectionMatrix.elements;
    v.q.set((Math.sign(v.clip.x) + e[8]) / e[0], (Math.sign(v.clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    v.clip.multiplyScalar(2 / v.clip.dot(v.q));
    e[2] = v.clip.x; e[6] = v.clip.y; e[10] = v.clip.z + 1 - 0.003; e[14] = v.clip.w;
    for (const o of hide) o.visible = false;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, vc);
    renderer.setRenderTarget(prev);
    for (const o of hide) o.visible = true;
  }
}

function floorMaterial(map, reflector) {
  return new THREE.ShaderMaterial({
    uniforms: {
      tBake: { value: map }, tRefl: { value: reflector ? reflector.rt.texture : null },
      textureMatrix: { value: reflector ? reflector.textureMatrix : new THREE.Matrix4() },
      uStrength: { value: reflector ? 0.5 : 0.0 }, uCam: { value: new THREE.Vector3() },
    },
    vertexShader: /* glsl */`
      uniform mat4 textureMatrix;
      varying vec2 vUv; varying vec4 vRefl; varying vec3 vW;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vRefl = textureMatrix * w;
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tBake; uniform sampler2D tRefl; uniform float uStrength; uniform vec3 uCam;
      varying vec2 vUv; varying vec4 vRefl; varying vec3 vW;
      ${NOISE_GLSL}
      const vec2 PD[10] = vec2[](vec2(-0.326,-0.406), vec2(-0.840,-0.074), vec2(-0.696,0.457), vec2(-0.203,0.621),
        vec2(0.962,-0.195), vec2(0.473,-0.480), vec2(0.519,0.767), vec2(0.185,-0.893), vec2(0.507,0.064), vec2(0.896,0.412));
      void main(){
        vec3 base = texture(tBake, vUv).rgb;
        // grain du beton (micro-variations)
        float grain = vnoise(vW.xz * 38.0) * 0.6 + vnoise(vW.xz * 140.0) * 0.4;
        base *= 0.95 + 0.1 * grain;
        if (uStrength <= 0.0) { gl_FragColor = vec4(base, 1.0); return; }
        vec3 V = normalize(uCam - vW);
        float fres = 0.05 + 0.95 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
        vec2 d = vec2(fbm(vW.xz * 0.9), fbm(vW.xz * 0.9 + 17.3)) - 0.5;
        vec2 ruv = vRefl.xy / vRefl.w + d * 0.009;
        float gloss = smoothstep(0.25, 0.75, fbm(vW.xz * 0.45 + 3.0));
        float rough = mix(0.012, 0.004, gloss);
        vec3 r = vec3(0.0);
        for (int i = 0; i < 10; i++) r += texture(tRefl, ruv + PD[i] * rough).rgb;
        r /= 10.0;
        float k = uStrength * mix(0.18, 1.0, fres) * mix(0.55, 1.0, gloss);
        gl_FragColor = vec4(base * (1.0 - 0.35 * fres) + r * k, 1.0);
      }`,
  });
}

// ------------------------------------------------------------------------------------ rayons / poussiere
function beamMaterial(color, strength) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(...color) }, uStrength: { value: strength }, uBoost: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz);
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uColor; uniform float uStrength; uniform float uBoost;
      varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;
      ${NOISE_GLSL}
      void main(){
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float core = pow(facing, 2.2);
        float along = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.55, vUv.y);  // uv.y : 0 bas, 1 haut
        float n = fbm(vec2(vUv.x * 6.0, vUv.y * 2.0 + uTime * 0.05)) * 0.8 + 0.4;
        float a = core * along * n * (uStrength + uBoost);
        gl_FragColor = vec4(uColor * a, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
  });
}

function makeCone(top, bottom, rTop, rBottom, mat) {
  const dir = new THREE.Vector3().subVectors(bottom, top);
  const L = dir.length();
  const geo = new THREE.CylinderGeometry(rTop, rBottom, L, 48, 1, true);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(top).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.clone().normalize());
  m.layers.set(1);
  m.frustumCulled = false;
  m.renderOrder = 5;
  return m;
}

function dustMaterial(color, size) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(...color) }, uSize: { value: size }, uOpacity: { value: 1 }, uPR: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec4 aCone; // s, angle, radial, speed
      attribute float aSeed;
      uniform float uTime; uniform float uSize; uniform float uPR;
      uniform vec3 uTop; uniform vec3 uAxis; uniform vec3 uU; uniform vec3 uV; uniform float uLen; uniform vec2 uR;
      varying float vA;
      void main(){
        float s = fract(aCone.x + uTime * aCone.w);
        float ang = aCone.y + uTime * 0.07 * (aSeed - 0.5);
        float r = mix(uR.x, uR.y, s) * aCone.z;
        vec3 p = uTop + uAxis * s * uLen + (cos(ang) * uU + sin(ang) * uV) * r;
        p += vec3(sin(uTime * 0.3 + aSeed * 40.0), cos(uTime * 0.23 + aSeed * 17.0), sin(uTime * 0.27 + aSeed * 9.0)) * 0.05;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aSeed) + aSeed * 30.0);
        vA = tw * smoothstep(0.0, 0.12, s) * smoothstep(1.0, 0.8, s) * (1.0 - aCone.z * 0.6);
        gl_PointSize = min(uSize * uPR * (0.5 + aSeed) / max(0.8, -mv.z), 4.0 * uPR);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uOpacity; varying float vA;
      void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); if (d > 0.25) discard;
        float a = exp(-d * 16.0) * vA * uOpacity * 0.6; gl_FragColor = vec4(uColor * a, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

function makeDust(top, bottom, rTop, rBottom, count, color, size) {
  const geo = new THREE.BufferGeometry();
  const cone = new Float32Array(count * 4), seed = new Float32Array(count), pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    cone.set([Math.random(), Math.random() * Math.PI * 2, Math.sqrt(Math.random()), (Math.random() * 0.6 + 0.4) * 0.006 * (Math.random() < 0.5 ? -1 : 1)], i * 4);
    seed[i] = Math.random();
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aCone', new THREE.BufferAttribute(cone, 4));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = dustMaterial(color, size);
  const axis = new THREE.Vector3().subVectors(bottom, top);
  const len = axis.length(); axis.normalize();
  const u = new THREE.Vector3(1, 0, 0); if (Math.abs(axis.x) > 0.9) u.set(0, 0, 1);
  u.sub(axis.clone().multiplyScalar(u.dot(axis))).normalize();
  const v = new THREE.Vector3().crossVectors(axis, u);
  Object.assign(mat.uniforms, { uTop: { value: top.clone() }, uAxis: { value: axis }, uU: { value: u }, uV: { value: v }, uLen: { value: len }, uR: { value: new THREE.Vector2(rTop, rBottom) } });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.layers.set(1);
  pts.renderOrder = 6;
  return pts;
}

// ------------------------------------------------------------------------------------ musee
export class Museum {
  constructor(renderer, scene, manager, opts) {
    this.renderer = renderer; this.scene = scene; this.manager = manager; this.opts = opts;
    this.reflector = opts.reflections ? new FloorReflector(opts.mobile ? 0.35 : 0.5) : null;
    this.animated = [];
    this.beams = {};
  }

  async load(layout) {
    const suffix = this.opts.mobile ? '_m' : '';
    const texLoader = new THREE.TextureLoader(this.manager);
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const tex = {};
    for (const name of ['floor', 'walls', 'ceiling', 'props']) {
      const t = texLoader.load(`assets/scene/bake_${name}${suffix}.webp`);
      t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
      tex[name] = t;
    }
    const gltf = await new GLTFLoader(this.manager).loadAsync('assets/scene/musee.glb');
    this.root = gltf.scene;
    const mats = {};
    const flat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.012, 0.013) });
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      let key = o.name, p = o;
      // les maillages a plusieurs materiaux arrivent en groupe : "SHELL_walls" > "SHELL_walls_1", ...
      while (p) {
        if (ATLAS[p.name] || EMIT[p.name] || p.name === 'SHELL_floor' || p.name.startsWith('FLAT_')) { key = p.name; break; }
        p = p.parent;
      }
      if (key === 'SHELL_floor') {
        o.material = this.floorMat || (this.floorMat = floorMaterial(tex.floor, this.reflector));
        this.floor = o;
      } else if (ATLAS[key]) {
        o.material = mats[key] || (mats[key] = new THREE.MeshBasicMaterial({ map: tex[ATLAS[key]] }));
      } else if (EMIT[key]) {
        const [r, g, b, k] = EMIT[key];
        o.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(r * k, g * k, b * k), side: THREE.DoubleSide });
      } else if (key.startsWith('FLAT_')) {
        o.material = flat;
      }
      o.matrixAutoUpdate = false; o.updateMatrix();
    });
    this.scene.add(this.root);
    this.root.updateMatrixWorld(true);
    this.addLightVolumes(layout);
  }

  addLightVolumes(layout) {
    const q = this.opts.mobile ? 0.5 : 1;
    // soleil a travers l'oculus du foyer (memes positions que dans Blender)
    const spot = B([0.9, 7.4, 9.3]), floorHit = B([-0.4, 3.2, 0]);
    const top = spot.clone().lerp(floorHit, (9.3 - 8.0) / 9.3);
    const sunMat = beamMaterial([1.0, 0.9, 0.75], 0.08);
    this.beams.sun = makeCone(top, floorHit, 0.33, 1.55, sunMat);
    this.scene.add(this.beams.sun);
    this.animated.push(sunMat);
    const dust = makeDust(top, floorHit, 0.33, 1.5, Math.round(240 * q), [1.0, 0.86, 0.66], 4.5);
    this.scene.add(dust); this.animated.push(dust.material);
    this.sunDust = dust;
    // cones des projecteurs sur les oeuvres
    for (const a of layout.art) {
      const from = new THREE.Vector3(...a.light).add(new THREE.Vector3(0, -0.1, 0));
      const to = new THREE.Vector3(...a.center);
      const n = new THREE.Vector3(...a.normal);
      to.addScaledVector(n, 0.02);
      const dist = from.distanceTo(to);
      const r = dist * Math.tan(THREE.MathUtils.degToRad(a.kind === 'empty' ? 8.5 : 7.5));
      const mat = beamMaterial(a.id === 'etude' ? [0.9, 0.95, 1.0] : [1.0, 0.82, 0.6], 0.05);
      const cone = makeCone(from, to, 0.05, r, mat);
      this.scene.add(cone);
      this.animated.push(mat);
      this.beams[a.id] = mat;
      if (a.kind !== 'empty') {
        const d = makeDust(from, to, 0.05, r * 0.95, Math.round(160 * q), a.id === 'etude' ? [0.85, 0.9, 1.0] : [1.0, 0.85, 0.65], 5);
        this.scene.add(d); this.animated.push(d.material);
      }
    }
  }

  setSize(w, h, pr) {
    if (this.reflector) this.reflector.setSize(w * pr, h * pr);
    for (const m of this.animated) if (m.uniforms.uPR) m.uniforms.uPR.value = pr;
  }

  update(t, camera, hideForReflection) {
    for (const m of this.animated) m.uniforms.uTime.value = t;
    if (this.floorMat) this.floorMat.uniforms.uCam.value.copy(camera.position);
    if (this.reflector && this.floor) this.reflector.update(this.renderer, this.scene, camera, [this.floor, ...hideForReflection]);
  }
}
