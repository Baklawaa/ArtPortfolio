// Parcours de la camera : arrets (hold) relies par des trajets (leg) en courbes de Catmull-Rom.
import * as THREE from 'three';
import { STOPS } from './config.js';

// Blender (x, y, z) -> three (x, z, -y)
export const B = (a) => new THREE.Vector3(a[0], a[2], -a[1]);

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Tour {
  constructor() {
    this.stops = STOPS.map((s) => ({ ...s, P: B(s.pos), L: B(s.look) }));
    this.segments = [];
    let t = 0;
    this.stops.forEach((s, i) => {
      s.index = i;
      s.t0 = t; t += s.hold; s.t1 = t;
      this.segments.push({ type: 'hold', i, t0: s.t0, t1: s.t1 });
      const next = this.stops[i + 1];
      if (next) {
        const pts = [s.P, ...s.via.map((v) => B(v.pos)), next.P];
        const lks = [s.L, ...s.via.map((v) => B(v.look)), next.L];
        const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
        const look = new THREE.CatmullRomCurve3(lks, false, 'centripetal', 0.5);
        this.segments.push({ type: 'leg', i, t0: t, t1: t + s.leg, curve, look });
        t += s.leg;
      }
    });
    this.total = t;
    this._dir = new THREE.Vector3();
  }

  segmentAt(T) {
    T = Math.min(Math.max(T, 0), this.total);
    for (const s of this.segments) if (T <= s.t1) return s;
    return this.segments[this.segments.length - 1];
  }

  // position / cible / fov a l'instant T
  sample(T, pos, look) {
    const seg = this.segmentAt(T);
    const u = seg.t1 > seg.t0 ? (T - seg.t0) / (seg.t1 - seg.t0) : 0;
    let fov;
    if (seg.type === 'hold') {
      const s = this.stops[seg.i];
      pos.copy(s.P); look.copy(s.L);
      // legere avancee puis recul pendant l'arret : la camera respire
      this._dir.subVectors(s.L, s.P).normalize();
      pos.addScaledVector(this._dir, Math.sin(Math.PI * u) * 0.16);
      fov = s.fov;
    } else {
      const e = easeInOut(u);
      seg.curve.getPointAt(e, pos);
      seg.look.getPointAt(e, look);
      const a = this.stops[seg.i], b = this.stops[seg.i + 1];
      fov = a.fov + (b.fov - a.fov) * e;
    }
    return fov;
  }

  // Pour chaque arret : phase (-1..0 arrivee, 0..1 arret, 1..2 depart) et presence (0..1)
  states(T) {
    return this.stops.map((s, i) => {
      let phase;
      if (T < s.t0) {
        const prev = this.stops[i - 1];
        const legLen = prev ? prev.leg : 1;
        phase = Math.max(-1.5, (T - s.t0) / Math.max(legLen, 1e-3));
      } else if (T <= s.t1) {
        phase = s.hold > 0 ? (T - s.t0) / s.hold : 0.5;
      } else {
        phase = 1 + Math.min(1.5, (T - s.t1) / Math.max(s.leg, 1e-3));
      }
      const presence = phase < 0 ? smooth(-0.45, 0, phase) : phase <= 1 ? 1 : 1 - smooth(1, 1.45, phase);
      return { id: s.id, phase, presence };
    });
  }

  // instant (en unites de parcours) du milieu de l'arret
  timeOf(id) {
    const s = this.stops.find((x) => x.id === id);
    return s ? s.t0 + s.hold * 0.5 : 0;
  }
}
