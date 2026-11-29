// Marin Lachenaud — Portfolio 2026-2027 : visite du musee au defilement.
import * as THREE from 'three';
import { ARTIST, WORKS } from './config.js';
import { Tour } from './tour.js';
import { Museum } from './museum.js';
import { Artworks } from './artworks.js';
import { Post } from './post.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const coarse = matchMedia('(pointer: coarse)').matches;
const mobile = coarse || Math.min(innerWidth, innerHeight) < 700;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const damp = (cur, target, k, dt) => cur + (target - cur) * (1 - Math.exp(-k * dt));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const tour = new Tour();

// ============================================================================ interface (DOM)
function buildDOM() {
  const panels = $('#panels');
  const about = $('.panel--about');
  const art = ['guetteur', 'tendresse', 'etude', 'slot4', 'slot5'];
  const realCount = art.filter((id) => WORKS[id].image).length;
  const align = { guetteur: 'right', tendresse: 'left', etude: 'right', slot4: 'left', slot5: 'right' };
  art.forEach((id) => {
    const w = WORKS[id];
    const s = tour.stops.find((x) => x.id === id);
    const el = document.createElement('section');
    el.className = 'panel panel--work';
    el.dataset.stop = id; el.dataset.align = align[id];
    if (id.startsWith('slot') && !w.image) el.classList.add('panel--light');
    const real = !!w.image;
    el.innerHTML = `
      <p class="work__num">Salle ${ROMAN[s.index]} <b>${real ? `${w.number} / ${String(realCount).padStart(2, '0')}` : 'Prochainement'}</b></p>
      <h2 class="work__title">${w.title}</h2>
      <p class="work__meta">${w.technique}${w.year ? ` · ${w.year}` : ''}</p>
      <p class="work__text">${w.text}</p>
      ${w.hint ? `<p class="work__hint">${w.hint}</p>` : ''}
      ${real ? `<button class="btn" type="button" data-view="${id}">Voir l'œuvre <i aria-hidden="true">↗</i></button>` : ''}`;
    panels.insertBefore(el, about);
  });
  // index des oeuvres (salle "a propos") et plan du musee
  const idx = $('.index');
  ['guetteur', 'tendresse', 'etude', 'slot4', 'slot5'].filter((id) => WORKS[id].image).forEach((id) => {
    const li = document.createElement('li');
    li.innerHTML = `<button type="button" data-goto="${id}"><span>${WORKS[id].title}</span><span>${WORKS[id].technique}</span></button>`;
    idx.appendChild(li);
  });
  const plan = $('.plan__list');
  const rail = $('.rail');
  tour.stops.forEach((s, i) => {
    const li = document.createElement('li');
    const title = WORKS[s.id]?.title || s.label;
    li.innerHTML = `<button type="button" data-goto="${s.id}"><b>${ROMAN[i]}</b><span>${title}</span><small>${s.label}</small></button>`;
    plan.appendChild(li);
    li.querySelector('button').style.transitionDelay = `${0.05 + i * 0.04}s`;
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.goto = s.id; b.setAttribute('aria-label', `Salle ${ROMAN[i]} — ${title}`);
    b.innerHTML = `<span>${title}</span><i></i>`;
    rail.appendChild(b);
  });
  const contact = $('.contact');
  if (ARTIST.email) contact.insertAdjacentHTML('beforeend', `<a href="mailto:${ARTIST.email}">${ARTIST.email}</a>`);
  if (ARTIST.instagram) contact.insertAdjacentHTML('beforeend', `<a href="https://instagram.com/${ARTIST.instagram.replace('@', '')}" target="_blank" rel="noopener">Instagram · ${ARTIST.instagram}</a>`);
  if (!ARTIST.email && !ARTIST.instagram) contact.remove();
}

function buildFallback() {
  document.body.classList.add('no-webgl');
  document.body.classList.remove('is-loading');
  const fb = $('#fallback'); fb.hidden = false;
  const list = $('.fallback__list');
  ['guetteur', 'tendresse', 'etude', 'slot4', 'slot5'].filter((id) => WORKS[id].image).forEach((id) => {
    const w = WORKS[id];
    list.insertAdjacentHTML('beforeend', `<figure><img src="${w.image}" alt="${w.title}, ${w.technique}" loading="lazy">
      <figcaption><p class="work__title">${w.title}</p><p class="work__meta">${w.technique}</p><p class="work__text">${w.text}</p></figcaption></figure>`);
  });
  $('#loader').remove();
}

buildDOM();

// ============================================================================ WebGL
const canvas = $('#scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  if (!renderer.capabilities.isWebGL2) throw new Error('WebGL2 requis');
} catch (e) {
  console.warn(e);
  buildFallback();
  throw e;
}
let pixelRatio = Math.min(devicePixelRatio, mobile ? 1.5 : 1.75);
renderer.setPixelRatio(pixelRatio);
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0.004, 0.0035, 0.003);
const camera = new THREE.PerspectiveCamera(44, innerWidth / innerHeight, 0.05, 140);
camera.layers.enable(1);

const opts = { mobile, reflections: true, cartelSide: { guetteur: -1, tendresse: 1, etude: -1, slot4: 1, slot5: -1 } };
const manager = new THREE.LoadingManager();
const pctEl = $('.loader__pct'), barEl = $('.loader__bar i');
let loadTarget = 0, loadShown = 0;
manager.onProgress = (_url, loaded, total) => { loadTarget = Math.max(loadTarget, loaded / Math.max(total, 1)); };

const post = new Post(renderer, scene, camera, opts);
const museum = new Museum(renderer, scene, manager, opts);
let artworks;

// ============================================================================ defilement
let vh = innerHeight;
const scrollSpace = $('#scroll-space');
function layoutScroll() {
  vh = innerHeight;
  scrollSpace.style.height = `${(tour.total + 1) * vh}px`;
}
function scrollToStop(id, instant = false) {
  const y = tour.timeOf(id) * vh;
  window.scrollTo({ top: y, behavior: instant || reduced ? 'auto' : 'smooth' });
}
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-goto]');
  if (g) { e.preventDefault(); closePlan(); scrollToStop(g.dataset.goto); }
  const v = e.target.closest('[data-view]');
  if (v) openLightbox(v.dataset.view);
});

// ============================================================================ plan + visionneuse
const planEl = $('#plan'), menuBtn = $('.hud__menu');
function openPlan() { planEl.hidden = false; requestAnimationFrame(() => planEl.classList.add('is-open')); menuBtn.setAttribute('aria-expanded', 'true'); }
function closePlan() { if (planEl.hidden) return; planEl.classList.remove('is-open'); menuBtn.setAttribute('aria-expanded', 'false'); setTimeout(() => { planEl.hidden = true; }, 600); }
menuBtn.addEventListener('click', () => (planEl.hidden ? openPlan() : closePlan()));
planEl.addEventListener('click', (e) => { if (e.target === planEl) closePlan(); });

const lb = $('#lightbox');
function openLightbox(id) {
  const w = WORKS[id];
  if (!w || !w.image) return;
  lb.querySelector('img').src = w.image;
  lb.querySelector('img').alt = `${w.title} — ${w.technique}`;
  lb.querySelector('.lb__title').textContent = w.title;
  lb.querySelector('.lb__meta').textContent = w.technique;
  lb.hidden = false;
  requestAnimationFrame(() => lb.classList.add('is-open'));
}
function closeLightbox() { lb.classList.remove('is-open'); setTimeout(() => { lb.hidden = true; }, 600); }
lb.addEventListener('click', closeLightbox);
addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeLightbox(); closePlan(); } });

// ============================================================================ pointeur
const pointer = { x: 0, y: 0, sx: 0, sy: 0, inside: false, cx: innerWidth / 2, cy: innerHeight / 2 };
const ndc = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const cursor = $('.cursor');
const cursorLabel = cursor.querySelector('span');
if (!coarse) document.documentElement.classList.add('has-cursor');
addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / innerHeight) * 2 + 1;
  pointer.cx = e.clientX; pointer.cy = e.clientY; pointer.inside = true;
  const link = e.target.closest('a, button');
  cursor.classList.toggle('is-link', !!link);
}, { passive: true });
document.addEventListener('pointerleave', () => { pointer.inside = false; });
let hovered = null;
addEventListener('pointerdown', (e) => {
  // clic sur l'oeuvre a travers les panneaux transparents
  if (e.target.closest('a, button, .panel.is-on > *')) return;
  if (hovered && e.button === 0) openLightbox(hovered);
});

// ============================================================================ taille
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h, false);
  post.setSize(w, h, pixelRatio);
  museum.setSize(w, h, pixelRatio);
  artworks?.setPixelRatio(pixelRatio);
  camera.aspect = w / h;
  // ecran vertical : on remonte le cadre pour que l'oeuvre reste au-dessus du panneau de texte
  if (w / h < 0.8) camera.setViewOffset(w, h, 0, h * 0.17, w, h); else camera.clearViewOffset();
  layoutScroll();
}
addEventListener('resize', resize);
resize();

// ============================================================================ demarrage
const pos = new THREE.Vector3(), look = new THREE.Vector3(), tmp = new THREE.Vector3();
const right = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3();
let T = 0, startTime = 0, ready = false, t0 = performance.now(), last = t0;
const gradeCur = { tint: new THREE.Vector3(1, 1, 1), sat: 1, contrast: 1, vignette: 0.5, exposure: 1 };
const panelEls = $$('.panel');
const railBtns = $$('.rail button');
const roomNum = $('.room__num'), roomLabel = $('.room__label');
let currentStop = -1;
const perf = { acc: 0, n: 0, checked: 0 };

function fovFor(base) {
  // garde un champ horizontal suffisant sur les ecrans etroits (portrait)
  const aspect = camera.aspect, ref = 1.5;
  if (aspect >= ref) return base;
  const v = THREE.MathUtils.degToRad(base);
  const f = 2 * Math.atan(Math.tan(v / 2) * Math.pow(ref / aspect, 0.82));
  return Math.min(78, THREE.MathUtils.radToDeg(f));
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = (now - t0) / 1000;

  // --- progression du parcours (defilement amorti)
  const target = Math.min(tour.total, Math.max(0, scrollY / vh));
  T = damp(T, target, reduced ? 20 : 3.4, dt);

  // --- camera
  let fov = tour.sample(T, pos, look);
  const intro = ready ? easeInOut(clamp01((t - startTime) / 3.6)) : 0;
  fwd.subVectors(look, pos).normalize();
  // ouverture : on part tout pres des lettres gravees, puis la camera recule et devoile le foyer
  pos.addScaledVector(fwd, (1 - intro) * 2.2);
  pos.y += (1 - intro) * 0.45;
  pointer.sx = damp(pointer.sx, pointer.inside && !coarse ? pointer.x : 0, 2.2, dt);
  pointer.sy = damp(pointer.sy, pointer.inside && !coarse ? pointer.y : 0, 2.2, dt);
  right.crossVectors(fwd, camera.up).normalize();
  up.crossVectors(right, fwd).normalize();
  const amp = reduced ? 0 : 1;
  tmp.copy(look).addScaledVector(right, pointer.sx * 0.32 * amp).addScaledVector(up, pointer.sy * 0.16 * amp);
  pos.addScaledVector(right, pointer.sx * 0.05 * amp).addScaledVector(up, Math.sin(t * 0.7) * 0.006 * amp);
  camera.position.copy(pos);
  camera.lookAt(tmp);
  // --- etats des salles
  const states = tour.states(T);
  // entree : le nom grave doit tenir en largeur, meme sur un telephone
  let f = fovFor(fov);
  if (camera.aspect < 1) {
    const need = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(29)) / camera.aspect));
    f += (Math.max(f, Math.min(need, 104)) - f) * states[0].presence;
  }
  camera.fov = f;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  let best = 0;
  states.forEach((s, i) => { if (s.presence > states[best].presence) best = i; });

  // --- etalonnage melange selon la presence dans chaque salle
  let wsum = 0;
  const g = { tint: new THREE.Vector3(), sat: 0, contrast: 0, vignette: 0, exposure: 0 };
  states.forEach((s, i) => {
    const w = s.presence; if (w <= 0) return;
    const gr = tour.stops[i].grade;
    g.tint.x += gr.tint[0] * w; g.tint.y += gr.tint[1] * w; g.tint.z += gr.tint[2] * w;
    g.sat += gr.sat * w; g.contrast += gr.contrast * w; g.vignette += gr.vignette * w; g.exposure += gr.exposure * w;
    wsum += w;
  });
  if (wsum < 1) {
    const r = 1 - wsum; const gr = tour.stops[1].grade;
    g.tint.x += r; g.tint.y += r; g.tint.z += r; g.sat += gr.sat * r; g.contrast += gr.contrast * r; g.vignette += gr.vignette * r; g.exposure += r;
    wsum = 1;
  }
  const k = 1 - Math.exp(-dt * 3);
  gradeCur.tint.lerp(g.tint.divideScalar(wsum), k);
  gradeCur.sat += (g.sat / wsum - gradeCur.sat) * k;
  gradeCur.contrast += (g.contrast / wsum - gradeCur.contrast) * k;
  gradeCur.vignette += (g.vignette / wsum - gradeCur.vignette) * k;
  gradeCur.exposure += (g.exposure / wsum - gradeCur.exposure) * k;
  const u = post.u;
  u.uTint.value.copy(gradeCur.tint);
  u.uSat.value = gradeCur.sat; u.uContrast.value = gradeCur.contrast;
  u.uVignette.value = gradeCur.vignette; u.uExposure.value = gradeCur.exposure;
  // ouverture : la lumiere monte dans le foyer
  const fade = ready ? easeInOut(clamp01((t - startTime) / 2.8)) : 0;
  u.uFade.value = fade;

  // --- oeuvres + batiment
  if (artworks) {
    ndc.set(pointer.x, pointer.y);
    raycaster.setFromCamera(ndc, camera);
    artworks.update(t, dt, states, pointer.inside && !coarse ? raycaster : null, camera);
    // survol : uniquement l'oeuvre de la salle courante
    hovered = null;
    const cur = states[best];
    if (cur.presence > 0.7 && pointer.inside && !coarse && lb.hidden && planEl.hidden) {
      const it = artworks.items.find((x) => x.id === cur.id);
      if (it && WORKS[it.id]?.image) {
        const hit = raycaster.intersectObject(it.fx.pick, false)[0];
        if (hit) hovered = it.id;
      }
    }
  }
  for (const s of states) if (museum.beams[s.id]) museum.beams[s.id].uniforms.uBoost.value = s.presence * 0.05;
  if (museum.beams.sun) museum.beams.sun.material.uniforms.uStrength.value = 0.08 * fade * (0.35 + 0.65 * states[0].presence);
  museum.update(t, camera, artworks ? artworks.transient : []);

  post.render(t);

  // --- interface
  if (!coarse) {
    cursor.style.transform = `translate3d(${pointer.cx}px, ${pointer.cy}px, 0)`;
    cursor.classList.toggle('is-art', !!hovered);
    if (hovered) cursorLabel.textContent = 'Voir';
  }
  states.forEach((s) => {
    const el = panelEls.find((p) => p.dataset.stop === s.id);
    if (!el) return;
    const p = ready ? s.presence : 0;
    el.style.opacity = p.toFixed(3);
    el.classList.toggle('is-visible', p > 0.01);
    el.classList.toggle('is-on', p > 0.6 && (s.id !== 'entree' || t - startTime > 2.2));
  });
  document.body.style.setProperty('--cue', (1 - clamp01(T / 0.5)).toFixed(3));
  if (best !== currentStop) {
    currentStop = best;
    railBtns.forEach((b, i) => b.classList.toggle('is-active', i === best));
    const s = tour.stops[best];
    roomNum.textContent = ROMAN[best];
    roomLabel.textContent = WORKS[s.id]?.title || s.label;
  }
  document.body.classList.toggle('is-light', states[7].presence + states[8].presence > 0.55);

  // --- qualite adaptative : si l'image saccade, on allege
  if (ready && t - startTime > 4 && perf.checked < 3) {
    perf.acc += dt; perf.n++;
    if (perf.n >= 120) {
      const avg = perf.acc / perf.n;
      if (avg > 1 / 38) {
        if (pixelRatio > 1.01) { pixelRatio = Math.max(1, pixelRatio - 0.35); resize(); }
        else if (museum.reflector) { museum.floorMat.uniforms.uStrength.value = 0; museum.reflector = null; }
      }
      perf.acc = 0; perf.n = 0; perf.checked++;
    }
  }

  // --- barre de chargement
  if (!ready) {
    loadShown = damp(loadShown, loadTarget, 4, dt);
    barEl.style.transform = `scaleX(${loadShown.toFixed(3)})`;
    pctEl.textContent = Math.round(loadShown * 100);
  }
}

async function start() {
  requestAnimationFrame(frame);
  const layout = await fetch('assets/scene/layout.json').then((r) => r.json());
  // les cartels et les emplacements a venir utilisent les polices du site
  await Promise.race([
    Promise.all([
      document.fonts.load('500 58px "Cormorant Garamond"'), document.fonts.load('italic 400 34px "Cormorant Garamond"'),
      document.fonts.load('italic 300 60px "Cormorant Garamond"'), document.fonts.load('400 24px "Inter Tight"'),
    ]),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
  artworks = new Artworks(scene, manager, layout, opts);
  await Promise.all([museum.load(layout), artworks.load()]);
  artworks.setPixelRatio(pixelRatio);
  // precompilation des shaders avant la premiere image
  renderer.compile(scene, camera);
  loadTarget = 1;
  await new Promise((r) => setTimeout(r, 450));
  barEl.style.transform = 'scaleX(1)'; pctEl.textContent = '100';
  if (scrollY < 4) window.scrollTo(0, 0);
  T = Math.min(tour.total, scrollY / vh);
  ready = true;
  startTime = (performance.now() - t0) / 1000;
  document.body.classList.remove('is-loading');
  document.body.classList.add('is-ready');
}

start().catch((e) => {
  console.error(e);
  $('.loader__meta span').textContent = 'Le musée n\'a pas pu ouvrir';
  setTimeout(buildFallback, 1500);
});
