import {
  BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, Points, PointsMaterial, Raycaster, Vector2, Vector3,
} from 'three';
import type { Color, Material, Object3D, PerspectiveCamera } from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { kenarlariBul, yuzeyTani, type KenarDizini, type OlcumAgi, type Secim, type V3, type Yuzey } from './olcum.ts';

// Ölçü almanın sahne tarafı: ekrandaki tıktan yüz, kenar ya da köşe seçimi ve seçilenin vurgusu. Hesap olcum.ts'tedir.

interface Parca { mesh: Mesh; ag: OlcumAgi; kenarlar: KenarDizini | null; yuzeyler: Map<number, Yuzey> }
// ic: CAD koordinatlı iç grup (dış grup Z'yi yukarı çevirir); vurgu buna eklenir.
export interface OlcumModeli { ic: Object3D; parcalar: Parca[] }

// Yüz aralığı vermeyen modelde (STL, GLB, glTF) null: orada ölçü alınmaz.
export function olcumModeli(model: Object3D): OlcumModeli | null {
  const ic = model.children[0] ?? model;
  const parcalar: Parca[] = [];
  ic.traverse((n) => {
    if (!(n instanceof Mesh)) return;
    const g = n.geometry as BufferGeometry, dizin = g.getIndex(), yuzler: unknown = n.userData['yuzler'];
    if (dizin === null || !(yuzler instanceof Uint32Array) || yuzler.length === 0) return;
    parcalar.push({ mesh: n, ag: { konum: g.getAttribute('position').array, normal: g.getAttribute('normal').array, dizin: dizin.array, yuzler }, kenarlar: null, yuzeyler: new Map() });
  });
  return parcalar.length === 0 ? null : { ic, parcalar };
}

// Üçgenin yüzü: aralıklar sıralıdır, ikili arama.
export function ucgenYuzu(yuzler: ArrayLike<number>, ucgen: number): number | null {
  let alt = 0, ust = yuzler.length / 2 - 1;
  while (alt <= ust) {
    const o = (alt + ust) >> 1;
    if (ucgen < yuzler[2 * o]!) ust = o - 1;
    else if (ucgen > yuzler[2 * o + 1]!) alt = o + 1;
    else return o;
  }
  return null;
}

export interface Bakis { kamera: PerspectiveCamera; en: number; boy: number }
// Yakalama uzaklığı (piksel): parmak fareden kabadır.
const YAKALA = { fare: { kose: 8, kenar: 6 }, parmak: { kose: 16, kenar: 12 } } as const;
// Tıklanan noktadan bu kadar piksellik derinlikten uzak kenar ya da köşe, yüzün görünmeyen arka tarafındadır.
const DERINLIK_PX = 60;

const isinci = new Raycaster();
const vek = (p: V3): Vector3 => new Vector3(p[0], p[1], p[2]);

interface Vurus { parca: Parca; sira: number; yuz: number; dunya: Vector3 }
function vur(m: OlcumModeli, b: Bakis, x: number, y: number): Vurus | null {
  isinci.setFromCamera(new Vector2((x / b.en) * 2 - 1, -(y / b.boy) * 2 + 1), b.kamera);
  const v = isinci.intersectObjects(m.parcalar.map((p) => p.mesh), false)[0];
  if (v === undefined || v.faceIndex === undefined || v.faceIndex === null) return null;
  const sira = m.parcalar.findIndex((p) => p.mesh === v.object), parca = m.parcalar[sira]!;
  const yuz = ucgenYuzu(parca.ag.yuzler, v.faceIndex);
  return yuz === null ? null : { parca, sira, yuz, dunya: v.point };
}

// Seçim sırası köşe, kenar, yüz. Tık boşluğa (geçen deliğin içine) düşerse çevresindeki kenar ve köşe aranır.
export function secimBul(m: OlcumModeli, b: Bakis, x: number, y: number, parmak: boolean): Secim | null {
  const sinir = parmak ? YAKALA.parmak : YAKALA.fare;
  m.ic.updateWorldMatrix(true, true);
  const v = vur(m, b, x, y);
  if (v !== null) return yakala(m, b, v, x, y, sinir) ?? yuzSecimi(m, v);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const c = vur(m, b, x + Math.cos(a) * sinir.kenar, y + Math.sin(a) * sinir.kenar);
    const s = c === null ? null : yakala(m, b, c, x, y, sinir);
    if (s !== null) return s;
  }
  return null;
}

function yuzSecimi(m: OlcumModeli, v: Vurus): Secim {
  let yuzey = v.parca.yuzeyler.get(v.yuz);
  if (yuzey === undefined) { yuzey = yuzeyTani(v.parca.ag, v.yuz); v.parca.yuzeyler.set(v.yuz, yuzey); }
  const p = m.ic.worldToLocal(v.dunya.clone());
  return { tur: 'yuz', ag: v.sira, yuz: v.yuz, yuzey, nokta: [p.x, p.y, p.z] };
}

function yakala(m: OlcumModeli, b: Bakis, v: Vurus, x: number, y: number, sinir: { kose: number; kenar: number }): Secim | null {
  const d = (v.parca.kenarlar ??= kenarlariBul(v.parca.ag));
  const goz = b.kamera.position, vurusUzakligi = goz.distanceTo(v.dunya);
  const pikselBoyu = (2 * vurusUzakligi * Math.tan((b.kamera.fov * Math.PI) / 360)) / b.boy;
  const ekranda = (p: V3): { x: number; y: number; yakin: boolean } => {
    const w = vek(p).applyMatrix4(m.ic.matrixWorld), uzak = goz.distanceTo(w) - vurusUzakligi;
    w.project(b.kamera);
    return { x: ((w.x + 1) / 2) * b.en, y: ((1 - w.y) / 2) * b.boy, yakin: uzak <= DERINLIK_PX * pikselBoyu };
  };
  let kose: V3 | null = null, enAz: number = sinir.kose;
  for (const p of d.yuzKoseleri.get(v.yuz) ?? []) {
    const e = ekranda(p), u = Math.hypot(e.x - x, e.y - y);
    if (e.yakin && u <= enAz) { enAz = u; kose = p; }
  }
  if (kose !== null) return { tur: 'kose', nokta: kose };
  let kenar: number | null = null;
  enAz = sinir.kenar;
  for (const k of d.yuzKenarlari.get(v.yuz) ?? []) {
    const l = d.kenarlar[k]!.noktalar.map(ekranda);
    for (let i = 1; i < l.length; i++) {
      const p = l[i - 1]!, q = l[i]!, dx = q.x - p.x, dy = q.y - p.y, kare = dx * dx + dy * dy;
      const t = kare === 0 ? 0 : Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / kare));
      const u = Math.hypot(p.x + t * dx - x, p.y + t * dy - y);
      if ((p.yakin || q.yakin) && u <= enAz) { enAz = u; kenar = k; }
    }
  }
  return kenar === null ? null : { tur: 'kenar', kenar: d.kenarlar[kenar]! };
}

function cizgi(parcalar: readonly (readonly [V3, V3])[], renk: Color, kalinlik: number): LineSegments2 {
  const g = new LineSegmentsGeometry();
  g.setPositions(parcalar.flatMap(([a, b]) => [...a, ...b]));
  const c = new LineSegments2(g, new LineMaterial({ color: renk, linewidth: kalinlik, depthTest: false, transparent: true, toneMapped: false }));
  c.renderOrder = 11;
  return c;
}
function noktaCiz(l: readonly V3[], renk: Color): Points {
  const g = new BufferGeometry().setFromPoints(l.map(vek));
  const n = new Points(g, new PointsMaterial({ color: renk, size: 7, sizeAttenuation: false, depthTest: false, transparent: true, toneMapped: false }));
  n.renderOrder = 12;
  return n;
}

// Seçilen yerler ve aradaki ölçü çizgisi. Yüz kendi üçgenleriyle boyanır; köşeleri kopyalanır, modelin tamponuna dokunulmaz.
export function vurguKur(m: OlcumModeli, secimler: readonly Secim[], renkler: readonly Color[], olcu: readonly [V3, V3] | null, olcuRengi: Color): Group {
  const g = new Group();
  secimler.forEach((s, i) => {
    const renk = renkler[i % renkler.length]!;
    if (s.tur === 'kose') { g.add(noktaCiz([s.nokta], renk)); return; }
    if (s.tur === 'kenar') { g.add(cizgi(s.kenar.noktalar.slice(1).map((p, k) => [s.kenar.noktalar[k]!, p] as const), renk, 4)); return; }
    const { ag } = m.parcalar[s.ag]!;
    const ilk = ag.yuzler[2 * s.yuz]!, son = ag.yuzler[2 * s.yuz + 1]!;
    const konum = new Float32Array((son - ilk + 1) * 9);
    for (let k = 0; k < konum.length / 3; k++) for (let e = 0; e < 3; e++) konum[3 * k + e] = ag.konum[3 * ag.dizin[3 * ilk + k]! + e]!;
    const yuz = new BufferGeometry();
    yuz.setAttribute('position', new BufferAttribute(konum, 3));
    g.add(new Mesh(yuz, new MeshBasicMaterial({
      color: renk, transparent: true, opacity: 0.6, side: DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false,
    })));
    if (s.yuzey.tur === 'egri') g.add(noktaCiz([s.nokta], renk));
  });
  if (olcu !== null) g.add(cizgi([olcu], olcuRengi, 3), noktaCiz(olcu, olcuRengi));
  return g;
}

export function vurguBirak(g: Group): void {
  for (const n of g.children) {
    const c = n as Mesh;
    c.geometry.dispose();
    (c.material as Material).dispose();
  }
}
