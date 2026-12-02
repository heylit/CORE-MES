import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Simge } from '../arayuz/index.ts';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { useTema } from '../veri/tema.ts';
import { three } from './kitaplik.ts';
import type { Gorunum3B } from './model.ts';
import { birimVektor, ekranKonumu, kamerayaDonuk, type Kamera3B, type Raptiye3B, type Vektor3 } from './isaret/raptiye3b.ts';
import './cizim.css';

// STEP 3B görüntüleyici (model-3b.ts Step3D). sade: araç çubuğu yok, dokunuşla dönmez, kendi etrafında yavaşça döner (terminal büyük ekranı).
// three r147 eski Arkon'un dosyasıdır; burada kullanılan yüzü tiplenir.
// Raptiye (4129): `raptiyeKoy` verilirse araç çubuğunda raptiye kipi açılır; kipteyken sürüklemeden yapılan dokunuş yüzeyi bulur ve
// nokta, yüzey yönü ve o anki kamera bildirilir. Raptiyeler modelin üstünde düğme olarak durur; `kamera` değişince model o açıya döner.

interface Vektor { x: number; y: number; z: number; set(x: number, y: number, z: number): void; normalize(): Vektor; multiplyScalar(s: number): Vektor; project(k: Kamera): Vektor }
interface Renk { set(c: number): void }
interface Atilir { dispose(): void }
interface Malzeme extends Atilir { color: Renk; visible: boolean; transparent?: boolean; opacity?: number }
interface Nesne { position: Vektor; rotation: Vektor; add(o: Nesne): void; material: Malzeme; geometry: Atilir }
interface Geometri extends Atilir { setAttribute(ad: string, a: unknown): void; setIndex(a: unknown): void; computeVertexNormals(): void }
interface Kamera extends Nesne { up: Vektor; aspect: number; updateProjectionMatrix(): void }
interface Denetim extends Atilir { target: Vektor; enableDamping: boolean; dampingFactor: number; autoRotate: boolean; autoRotateSpeed: number; enabled: boolean; update(): void }
interface Cizici { domElement: HTMLCanvasElement; localClippingEnabled: boolean; outputEncoding: unknown; setPixelRatio(r: number): void; setSize(w: number, h: number): void; render(s: Nesne, k: Kamera): void; dispose(): void; forceContextLoss(): void }
interface Duzlem { constant: number }
interface Kesisim { point: Vektor; face?: { normal: Vektor } | null }
interface Isin { setFromCamera(n: unknown, k: Kamera): void; intersectObjects(o: Nesne[], derin?: boolean): Kesisim[] }
type Kurucu<T> = new (...a: never[]) => T;
interface Three {
  WebGLRenderer: Kurucu<Cizici>; Scene: Kurucu<Nesne>; PerspectiveCamera: Kurucu<Kamera>; OrbitControls: Kurucu<Denetim>; Plane: Kurucu<Duzlem>;
  Vector3: Kurucu<Vektor>; MeshStandardMaterial: Kurucu<Malzeme>; Group: Kurucu<Nesne>; BufferGeometry: Kurucu<Geometri>; BufferAttribute: Kurucu<unknown>;
  Mesh: Kurucu<Nesne>; LineBasicMaterial: Kurucu<Malzeme>; LineSegments: Kurucu<Nesne>; HemisphereLight: Kurucu<Nesne>; DirectionalLight: Kurucu<Nesne>;
  GridHelper: Kurucu<Nesne>; sRGBEncoding: unknown; DoubleSide: unknown; Raycaster: Kurucu<Isin>; Vector2: Kurucu<unknown>;
}
const yeni = <T,>(K: Kurucu<T>, ...a: unknown[]): T => new (K as unknown as new (...x: unknown[]) => T)(...a);

type Gorus = 'front' | 'top' | 'left' | 'iso';
const GORUSLER: readonly [Gorus, string][] = [['front', 'Ön'], ['top', 'Üst'], ['left', 'Sol'], ['iso', 'İzo']];
interface Sahne {
  gorus(k: Gorus): void; denetim: Denetim; duzlem: Duzlem; malzeme: Malzeme; renklendir(): void; kapat(): void;
  kameraAl(): Kamera3B; kameraKur(k: Kamera3B): void; yuzeyBul(x: number, y: number): { nokta: Vektor3; normal: Vektor3 } | null;
}
const RAPTIYE_KIPI_SURUKLEME = 4;
const vek = (v: Vektor): Vektor3 => [v.x, v.y, v.z];

export interface Model3BOzellikleri {
  data: Gorunum3B; fa: number; sade?: boolean;
  raptiyeler?: readonly Raptiye3B[];
  raptiyeKoy?: (r: { nokta: Vektor3; normal: Vektor3; kamera: Kamera3B }) => void;
  raptiyeSec?: (id: Raptiye3B['id']) => void;
  kamera?: Kamera3B | null;
}

export function Model3B({ data, fa, sade = false, raptiyeler, raptiyeKoy, raptiyeSec, kamera }: Model3BOzellikleri) {
  const { tema } = useTema();
  const kutu = useRef<HTMLDivElement>(null), sahne = useRef<Sahne | null>(null);
  const [kesit, kesitYaz] = useState(100), [tel, telYaz] = useState(false), [don, donYaz] = useState(sade), [hazir, hazirYaz] = useState(false), [hata, hataYaz] = useState('');
  const [koyKipi, koyKipiYaz] = useState(false);
  // Çizim döngüsü raptiyeleri her karede yeniden konumlar; döngü sahne kurulurken bir kez başlar, güncel liste ref'ten okunur.
  const raptiyeRef = useRef<readonly Raptiye3B[]>(raptiyeler ?? []), dugmeler = useRef(new Map<Raptiye3B['id'], HTMLButtonElement>());
  raptiyeRef.current = raptiyeler ?? [];
  const basis = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let canli = true, raf = 0, ro: ResizeObserver | null = null;
    hazirYaz(false);
    (async () => {
      const T = await three() as Three; const el = kutu.current; if (!canli || !el) return;
      const R = yeni(T.WebGLRenderer, { antialias: true, alpha: true, preserveDrawingBuffer: true });
      R.setPixelRatio(Math.min(2, devicePixelRatio)); R.localClippingEnabled = true; R.outputEncoding = T.sRGBEncoding;
      el.appendChild(R.domElement);
      const S = yeni(T.Scene);
      const bb = data.bbox, c = [(bb.mn[0]! + bb.mx[0]!) / 2, (bb.mn[1]! + bb.mx[1]!) / 2, (bb.mn[2]! + bb.mx[2]!) / 2] as const, diag = data.diag;
      const cam = yeni(T.PerspectiveCamera, 35, 1, diag / 100, diag * 20);
      cam.up.set(0, 0, 1);
      const ctl = yeni(T.OrbitControls, cam, R.domElement); ctl.target.set(c[0], c[1], c[2]); ctl.enableDamping = true; ctl.dampingFactor = 0.08;
      const axisN = [0, 0, 0]; axisN[fa] = -1;
      const plane = yeni(T.Plane, yeni(T.Vector3, axisN[0], axisN[1], axisN[2]), bb.mx[fa]! + 1e-3);
      const mat = yeni(T.MeshStandardMaterial, {
        color: 0x9fb3cc, metalness: 0.55, roughness: 0.38, side: T.DoubleSide, clippingPlanes: [plane], polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
      });
      // Çizici kapanınca GPU'daki ağ ve malzeme kendiliğinden bırakılmaz: tablette her açılan model belleği büyütmesin diye kapanışta tek tek bırakılır.
      const atilacaklar: Atilir[] = [mat, ctl];
      const grp = yeni(T.Group), aglar: Nesne[] = [];
      for (const m of data.meshes) {
        const g = yeni(T.BufferGeometry); atilacaklar.push(g); g.setAttribute('position', yeni(T.BufferAttribute, m.p, 3));
        if (m.n) g.setAttribute('normal', yeni(T.BufferAttribute, m.n, 3));
        g.setIndex(yeni(T.BufferAttribute, m.i, 1)); if (!m.n) g.computeVertexNormals();
        const ag = yeni(T.Mesh, g, mat); aglar.push(ag); grp.add(ag);
      }
      const eg = yeni(T.BufferGeometry); eg.setAttribute('position', yeni(T.BufferAttribute, data.ep, 3));
      const emat = yeni(T.LineBasicMaterial, { color: 0xffffff, clippingPlanes: [plane] }); atilacaklar.push(eg, emat); grp.add(yeni(T.LineSegments, eg, emat));
      S.add(grp);
      S.add(yeni(T.HemisphereLight, 0xdfe8ff, 0x1a1e24, 0.9));
      const d1 = yeni(T.DirectionalLight, 0xffffff, 1.1); d1.position.set(1, 1.4, 2); S.add(d1);
      const d2 = yeni(T.DirectionalLight, 0xffd23f, 0.35); d2.position.set(-2, -1, -1); S.add(d2);
      // Zemin ızgarası; sade (uzak mod) görünümde model sayfanın zemininde döner, ızgara çizilmez.
      const gh = sade ? null : yeni(T.GridHelper, diag * 3, 30, 0x5d6675, 0x2a3038);
      if (gh) {
        gh.material.transparent = true; gh.material.opacity = 0.35;
        gh.rotation.x = Math.PI / 2; gh.position.set(c[0], c[1], bb.mn[2]! - diag * 0.002);
        S.add(gh); atilacaklar.push(gh.geometry, gh.material);
      }
      const setView = (dir: readonly number[]) => {
        const D = diag * 2.1, v = yeni(T.Vector3, dir[0], dir[1], dir[2]).normalize();
        if (Math.abs(v.z) > 0.999) v.y -= 0.002;
        v.normalize().multiplyScalar(D); cam.position.set(c[0] + v.x, c[1] + v.y, c[2] + v.z); ctl.update();
      };
      const u3 = [0, 0, 0], d3 = [0, 0, 0]; d3[fa] = 1; if (fa === 2) u3[1] = 1; else u3[2] = 1;
      const cr = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
      const rr = cr(u3, d3);
      const views: Record<Gorus, number[]> = { front: d3, top: u3, left: rr.map((v) => -v), iso: [rr[0]! + u3[0]! + d3[0]!, rr[1]! + u3[1]! + d3[1]!, rr[2]! + u3[2]! + d3[2]!] };
      setView(views.iso);
      // Fiziksel nesnenin rengi temaya göre (eskisi gibi); sabit renkler sahne malzemesidir, ekran rengi değildir.
      const renklendir = () => {
        const koyu = document.documentElement.getAttribute('data-theme') !== 'light';
        mat.color.set(koyu ? 0x8fa6c4 : 0xc3ccd8); emat.color.set(koyu ? 0xdfeaff : 0x12305e); gh?.material.color.set(koyu ? 0x2a3038 : 0xc9cfd8);
      };
      renklendir();
      const boyut = () => { const w = el.clientWidth, h = el.clientHeight; R.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); };
      ro = new ResizeObserver(boyut); ro.observe(el); boyut();
      const isin = yeni(T.Raycaster);
      const raptiyeKonumla = () => {
        const w = el.clientWidth, h = el.clientHeight;
        for (const r of raptiyeRef.current) {
          const d = dugmeler.current.get(r.id); if (!d) continue;
          const p = yeni(T.Vector3, r.nokta[0], r.nokta[1], r.nokta[2]).project(cam);
          const e = ekranKonumu(vek(p), w, h);
          d.style.setProperty('--r-x', `${String(Math.round(e.x))}px`); d.style.setProperty('--r-y', `${String(Math.round(e.y))}px`);
          d.hidden = !e.gorunur;
          d.classList.toggle('tc-ay5-3b-arkada', !kamerayaDonuk(r.normal, r.nokta, vek(cam.position)));
        }
      };
      const dongu = () => { ctl.update(); R.render(S, cam); raptiyeKonumla(); raf = requestAnimationFrame(dongu); }; dongu();
      sahne.current = {
        gorus: (k) => setView(views[k]), denetim: ctl, duzlem: plane, malzeme: mat, renklendir,
        kameraAl: () => ({ konum: vek(cam.position), hedef: vek(ctl.target) }),
        kameraKur: (k) => { cam.position.set(...k.konum); ctl.target.set(...k.hedef); ctl.update(); },
        yuzeyBul: (x, y) => {
          const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return null;
          isin.setFromCamera(yeni(T.Vector2, (x / w) * 2 - 1, -(y / h) * 2 + 1), cam);
          // Kesit düzleminin kestiği (görünmeyen) taraftaki yüzey seçilmez.
          const k = isin.intersectObjects(aglar, false).find((s) => vek(s.point)[fa]! <= plane.constant + 1e-6);
          if (!k?.face) return null;
          return { nokta: vek(k.point), normal: birimVektor(vek(k.face.normal)) };
        },
        // Bağlam da bırakılır: tarayıcı açık WebGL bağlamı sayısını sınırlar, sökülen tuvalin bağlamı çöp toplanana kadar yaşar.
        kapat: () => { cancelAnimationFrame(raf); ro?.disconnect(); for (const a of atilacaklar) a.dispose(); R.dispose(); R.forceContextLoss(); R.domElement.remove(); },
      };
      hazirYaz(true);
    })().catch((h: unknown) => { if (canli) hataYaz(h instanceof Error ? h.message : String(h)); });
    return () => { canli = false; sahne.current?.kapat(); sahne.current = null; };
  }, [data, fa, sade]);
  useEffect(() => {
    const a = sahne.current; if (!a) return;
    const lo = data.bbox.mn[fa]!, hi = data.bbox.mx[fa]!; a.duzlem.constant = lo + (hi - lo) * kesit / 100 + 1e-3;
  }, [kesit, hazir, data, fa]);
  useEffect(() => { const a = sahne.current; if (a) a.malzeme.visible = !tel; }, [tel, hazir]);
  useEffect(() => {
    const a = sahne.current; if (!a) return;
    a.denetim.autoRotate = don; a.denetim.autoRotateSpeed = sade ? 0.8 : 2.2; a.denetim.enabled = !sade;
  }, [don, hazir, sade]);
  useEffect(() => { sahne.current?.renklendir(); }, [tema, hazir]);
  useEffect(() => {
    const a = sahne.current; if (!a || !kamera) return;
    donYaz(false); a.denetim.autoRotate = false; a.kameraKur(kamera);
  }, [kamera, hazir]);
  useEffect(() => { if (!raptiyeKoy) koyKipiYaz(false); }, [raptiyeKoy]);

  const koyKipiAcik = koyKipi && !!raptiyeKoy && !sade;
  const bas = (e: ReactPointerEvent<HTMLDivElement>) => { if (koyKipiAcik) basis.current = { x: e.clientX, y: e.clientY }; };
  const birak = (e: ReactPointerEvent<HTMLDivElement>) => {
    const b = basis.current; basis.current = null;
    const a = sahne.current, el = kutu.current;
    if (!b || !a || !el || !raptiyeKoy || !(Math.hypot(e.clientX - b.x, e.clientY - b.y) <= RAPTIYE_KIPI_SURUKLEME)) return;
    const k = el.getBoundingClientRect();
    const y = a.yuzeyBul(e.clientX - k.left, e.clientY - k.top);
    if (y) raptiyeKoy({ ...y, kamera: a.kameraAl() });
  };

  const arac = (simge: SimgeAdi, acik: boolean, f: () => void, etiket: string) => (
    <button type="button" className={`tc-ay5-arac${acik ? ' tc-ay5-acik' : ''}`} onClick={f} aria-label={etiket} aria-pressed={acik} title={etiket}><Simge ad={simge} /></button>
  );
  return (
    <div className={`tc-ay5-3b${sade ? ' tc-ay5-sade' : ''}`}>
      <div ref={kutu} className={`tc-ay5-3b-sahne${koyKipiAcik ? ' tc-ay5-3b-koy' : ''}`} role="img" aria-label="3B model" onPointerDown={bas} onPointerUp={birak} />
      {raptiyeler && raptiyeler.length > 0 && (
        <div className="tc-ay5-3b-raptiyeler">
          {raptiyeler.map((r) => (
            <button key={r.id} type="button" ref={(d) => { if (d) dugmeler.current.set(r.id, d); else dugmeler.current.delete(r.id); }}
              className={`tc-ay5-3b-raptiye${r.kapali ? ' tc-ay5-cozuldu' : ''}`} aria-label={`Not ${String(r.no)}`} title={`Not ${String(r.no)}`}
              onClick={() => { raptiyeSec?.(r.id); }}>
              <span>{r.no > 99 ? '99+' : r.no}</span>
            </button>
          ))}
        </div>
      )}
      {hata && <div className="tc-ay5-mesgul" role="alert"><b>3B görünüm açılamadı</b><small>{hata}</small></div>}
      {!hazir && !hata && !sade && <div className="tc-ay5-mesgul" role="status"><span className="tc-ay5-tarama" aria-hidden="true" /><b>3B görünüm hazırlanıyor…</b></div>}
      {!sade && (
        <div className="tc-ay5-3b-cubuk">
          {GORUSLER.map(([k, l]) => <button key={k} type="button" className="tc-ay5-dilim" onClick={() => sahne.current?.gorus(k)}>{l}</button>)}
          <span className="tc-ay5-ayrac" aria-hidden="true" />
          {arac('rotate', don, () => donYaz(!don), 'Otomatik döndür')}
          {arac('grid', tel, () => telYaz(!tel), 'Tel kafes')}
          {raptiyeKoy && arac('pin', koyKipi, () => koyKipiYaz(!koyKipi), 'Raptiye koy')}
          <label className="tc-ay5-kesit">
            <span>Kesit</span>
            <input type="range" min="0" max="100" value={kesit} onChange={(e) => kesitYaz(+e.target.value)} aria-label="Kesit düzlemi" />
            <b>%{kesit}</b>
          </label>
        </div>
      )}
    </div>
  );
}
