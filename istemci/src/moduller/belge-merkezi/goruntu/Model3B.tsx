import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  ACESFilmicToneMapping, Box3, DirectionalLight, Group, HemisphereLight, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import type { Object3D } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Dugme, DurumKutusu } from '../../../ortak/arayuz/index.ts';
import { MODEL_AYARI } from './model-ayari.ts';
import { birak, modelOku, type ModelBicimi } from './model.ts';
import { ayniSecim, etiketYeri, olcuMetni as olcuYazisi, type Secim, type V3 } from './olcum.ts';
import { OlcuKutusu, secimSonucu } from './OlcuKutusu.tsx';
import { olcumModeli, secimBul, vurguBirak, vurguKur, type OlcumModeli } from './olcum-sahnesi.ts';
import { renk } from './sahne-renk.ts';

interface Kurulum {
  cizer: WebGLRenderer;
  kamera: PerspectiveCamera;
  kontrol: OrbitControls;
  kok: Group;
  isik: DirectionalLight;
  kare: number;
  // Ölçü etiketinin CAD koordinatındaki yeri; her karede ekrana izdüşürülür.
  etiket: { ic: Object3D; yer: V3; ustunde: readonly V3[] } | null;
}

// Bu kadar pikselden çok kayan basış modeli çevirmektir, seçim değildir.
const SURUKLEME_PX = 4;

const OLCU_YOK = 'Ölçü yalnız STEP ve IGES modelde alınır.';
const olcuMetni = (mm: number): string => mm.toLocaleString('tr-TR', { maximumFractionDigits: 1 });

export function Model3B({ veri, bicim }: { veri: Uint8Array; bicim: ModelBicimi }) {
  const kap = useRef<HTMLDivElement>(null);
  const kurulum = useRef<Kurulum | null>(null);
  const [model, modelYaz] = useState<Object3D | null>(null);
  const [olcu, olcuYaz] = useState<Vector3 | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const [olcumKaynagi, olcumKaynagiYaz] = useState<OlcumModeli | null>(null);
  const [olcum, olcumYaz] = useState(false);
  const [secimler, secimlerYaz] = useState<readonly Secim[]>([]);
  const etiketRef = useRef<HTMLSpanElement>(null);
  const basis = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = kap.current;
    if (!el || typeof WebGLRenderingContext === 'undefined') return undefined;
    let cizer: WebGLRenderer;
    try {
      cizer = new WebGLRenderer({ antialias: true });
    } catch {
      hataYaz('Bu cihazda üç boyutlu görüntü açılamadı; dosyayı indirip CAD programında açın.');
      return undefined;
    }
    const stil = getComputedStyle(document.documentElement);
    cizer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    cizer.outputColorSpace = SRGBColorSpace;
    cizer.toneMapping = ACESFilmicToneMapping;
    cizer.toneMappingExposure = 0.9;
    cizer.domElement.classList.add('tc-cz-tuval');
    el.appendChild(cizer.domElement);
    const sahne = new Scene();
    sahne.background = renk(stil, '--sahne-arka', false);
    sahne.add(new HemisphereLight(renk(stil, '--sahne3b-gok'), renk(stil, '--sahne3b-yer'), 0.6 * Math.PI));
    const isik = new DirectionalLight(renk(stil, '--sahne3b-isik'), 2 * Math.PI);
    sahne.add(isik);
    const kok = new Group();
    sahne.add(kok);
    const kamera = new PerspectiveCamera(35, 1, 0.1, 100000);
    kamera.position.set(200, 150, 250);
    const kontrol = new OrbitControls(kamera, cizer.domElement);
    kontrol.enableDamping = true;
    const boyutla = () => {
      const en = Math.max(1, el.clientWidth);
      const boy = Math.max(1, el.clientHeight);
      cizer.setSize(en, boy, false);
      kamera.aspect = en / boy;
      kamera.updateProjectionMatrix();
    };
    const gozcu = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(boyutla);
    gozcu?.observe(el);
    boyutla();
    const k: Kurulum = { cizer, kamera, kontrol, kok, isik, kare: 0, etiket: null };
    const dongu = () => {
      k.kare = requestAnimationFrame(dongu);
      kontrol.update();
      // Işık kamerayla döner: modelin her yüzü aydınlık görünür.
      isik.position.copy(kamera.position);
      cizer.render(sahne, kamera);
      const e = etiketRef.current;
      if (e !== null && k.etiket !== null) {
        const { ic, yer, ustunde } = k.etiket;
        const ekranda = (v: V3) => ic.localToWorld(new Vector3(...v)).project(kamera);
        const p = ekranda(yer), ust = ustunde.reduce((y, v) => Math.max(y, ekranda(v).y), p.y);
        e.style.setProperty('--e-x', `${String(Math.round(((p.x + 1) / 2) * el.clientWidth))}px`);
        e.style.setProperty('--e-y', `${String(Math.round(((1 - ust) / 2) * el.clientHeight))}px`);
        e.hidden = p.z > 1;
      }
    };
    dongu();
    kurulum.current = k;
    return () => {
      cancelAnimationFrame(k.kare);
      gozcu?.disconnect();
      kontrol.dispose();
      birak(sahne);
      cizer.forceContextLoss();
      cizer.dispose();
      cizer.domElement.remove();
      kurulum.current = null;
    };
  }, []);

  useEffect(() => {
    modelYaz(null);
    hataYaz(null);
    let iptal = false;
    const varsayilan = renk(getComputedStyle(document.documentElement), '--sahne3b-celik');
    modelOku(veri, bicim, varsayilan).then(
      (m) => { if (iptal) birak(m); else modelYaz(m); },
      (e: unknown) => { if (!iptal) hataYaz(e instanceof Error ? e.message : 'Model okunamadı.'); },
    );
    return () => { iptal = true; };
  }, [veri, bicim]);

  const cercevele = () => {
    const k = kurulum.current;
    if (!k || !model) return;
    const kutu = new Box3().setFromObject(model);
    const merkez = kutu.getCenter(new Vector3());
    const r = Math.max(1, kutu.getSize(new Vector3()).length() / 2);
    k.kontrol.target.copy(merkez);
    // Modeli saran küre dikey ve yatay görüş açısından dar olanına sığar (telefonda yatay daha dardır); payıyla.
    // Bakış yönü önden, sağdan ve yukarıdan.
    const dikey = (k.kamera.fov * Math.PI) / 360;
    const yatay = Math.atan(Math.tan(dikey) * k.kamera.aspect);
    const uzaklik = (r / Math.sin(Math.min(dikey, yatay))) * 1.15;
    k.kamera.position.copy(merkez).add(new Vector3(1.4, 1.0, 1.8).normalize().multiplyScalar(uzaklik));
    k.kamera.near = r / 100;
    k.kamera.far = r * 100;
    k.kamera.updateProjectionMatrix();
  };

  useEffect(() => {
    const k = kurulum.current;
    if (!k || !model) return undefined;
    k.kok.add(model);
    olcuYaz(new Box3().setFromObject(model).getSize(new Vector3()));
    olcumKaynagiYaz(olcumModeli(model));
    cercevele();
    return () => { k.kok.remove(model); birak(model); olcumKaynagiYaz(null); olcumYaz(false); secimlerYaz([]); };
  }, [model]);

  const sonuc = secimSonucu(secimler);
  const anaOlcu = sonuc?.satirlar.find((x) => x.ana);
  useEffect(() => {
    const k = kurulum.current;
    if (!k || !olcumKaynagi || secimler.length === 0) return undefined;
    const stil = getComputedStyle(document.documentElement);
    const s = secimSonucu(secimler), cizgi = s?.cizgi ?? null, yer = s === null ? null : etiketYeri(secimler, s);
    const g = vurguKur(olcumKaynagi, secimler, [renk(stil, '--sahne3b-vurgu', false), renk(stil, '--sahne3b-turuncu', false)], cizgi, renk(stil, '--sahne3b-kirmizi', false));
    olcumKaynagi.ic.add(g);
    if (yer) k.etiket = { ic: olcumKaynagi.ic, ...yer };
    return () => { k.etiket = null; olcumKaynagi.ic.remove(g); vurguBirak(g); };
  }, [olcumKaynagi, secimler]);

  const sec = (e: ReactPointerEvent<HTMLDivElement>) => {
    const b = basis.current, k = kurulum.current, el = kap.current;
    basis.current = null;
    if (!olcum || !b || !k || !el || !olcumKaynagi || Math.hypot(e.clientX - b.x, e.clientY - b.y) > SURUKLEME_PX) return;
    const r = el.getBoundingClientRect();
    const s = secimBul(olcumKaynagi, { kamera: k.kamera, en: r.width, boy: r.height }, e.clientX - r.left, e.clientY - r.top, e.pointerType === 'touch');
    if (s === null) return;
    // İkinci yer aradaki ölçüyü verir; üçüncü yer yeni ölçü başlatır. Aynı yere ikinci tık seçimi değiştirmez.
    secimlerYaz((o) => (o.length !== 1 ? [s] : ayniSecim(o[0]!, s) ? o : [o[0]!, s]));
  };

  return (
    <div className="tc-cz-model">
      <div className="tc-cz-sahne-kap">
        <div
          ref={kap} className={olcum ? 'tc-cz-sahne tc-cz-sahne-olcu' : 'tc-cz-sahne'} role="img" aria-label="Üç boyutlu model"
          onPointerDown={(e) => { basis.current = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; }} onPointerUp={sec}
        />
        {olcum && anaOlcu && <span ref={etiketRef} className="tc-cz-olcu-etiket mono" aria-hidden="true">{olcuYazisi(anaOlcu)}</span>}
        {olcum && <OlcuKutusu secimler={secimler} payMm={olcu ? ((olcu.x + olcu.y + olcu.z) / 3) * MODEL_AYARI.linearDeflection : 0} temizle={() => secimlerYaz([])} />}
      </div>
      {hata && <DurumKutusu durum="hata" mesaj={hata} />}
      {!model && !hata && <DurumKutusu durum="yukleniyor" mesaj="Model hazırlanıyor" />}
      {model && (
        <div className="tc-cz-arac">
          <Dugme simge="fit" onClick={cercevele}>Sığdır</Dugme>
          <Dugme
            tur={olcum ? 'birincil' : 'ikincil'} simge="ruler" aria-pressed={olcum} disabled={!olcumKaynagi} onClick={() => { olcumYaz(!olcum); secimlerYaz([]); }}
            title={olcumKaynagi ? 'Modele tıklayarak ölçü al' : OLCU_YOK}
          >
            Ölç
          </Dugme>
          {!olcumKaynagi && <span className="tc-cz-ipucu">{OLCU_YOK}</span>}
          {olcu && (
            <span className="tc-cz-ipucu">
              Kutu ölçüsü: <b className="mono">{olcuMetni(olcu.x)} × {olcuMetni(olcu.z)} × {olcuMetni(olcu.y)} mm</b>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
