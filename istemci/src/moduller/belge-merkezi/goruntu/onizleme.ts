import {
  DirectionalLight, HemisphereLight, LineBasicMaterial, NeutralToneMapping, OrthographicCamera, SRGBColorSpace, Scene, Vector3, WebGLRenderer,
} from 'three';
import type { Object3D } from 'three';
import { AZAMI_MODEL_BAYT, OnizlemeAtlandi, sinirdaKareler, webglVarMi } from '../onizleme-kurallari.ts';
import { kadrajlar, kenarlariEkle } from './kadraj.ts';
import { birak, modelOku } from './model.ts';
import type { ModelBicimi } from './model.ts';
import { renk } from './sahne-renk.ts';

export interface OnizlemeKaresi {
  icerik: Uint8Array;
  boyut: number;
}

function pngYap(tuval: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((coz, reddet) => {
    tuval.toBlob((b) => {
      if (b === null) { reddet(new OnizlemeAtlandi('Önizleme görüntüsü üretilemedi.')); return; }
      b.arrayBuffer().then((a) => { coz(new Uint8Array(a)); }, reddet);
    }, 'image/png');
  });
}

// Ekran dışı çizim: şeffaf arka plan, eş ölçekli (perspektifsiz) kamera modelin çevresinde Y ekseninde eşit açılarla döner,
// yukarıdan bakar; her karede parçanın o açıdaki izdüşümü kareyi doldurur.
async function kareleriCiz(model: Object3D, cozunurluk: number): Promise<OnizlemeKaresi[]> {
  let cizer: WebGLRenderer;
  try {
    cizer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch {
    throw new OnizlemeAtlandi('Bu cihazda üç boyutlu çizim açılamadı; önizleme üretilmedi.');
  }
  const stil = getComputedStyle(document.documentElement);
  const kenarMalzemesi = new LineBasicMaterial({ color: renk(stil, '--sahne3b-onizleme-kenar') });
  const kenarlar = kenarlariEkle(model, kenarMalzemesi);
  try {
    cizer.setPixelRatio(1);
    cizer.setSize(cozunurluk, cozunurluk, false);
    cizer.setClearAlpha(0);
    cizer.outputColorSpace = SRGBColorSpace;
    cizer.toneMapping = NeutralToneMapping;
    const sahne = new Scene();
    sahne.add(new HemisphereLight(renk(stil, '--sahne3b-gok'), renk(stil, '--sahne3b-yer'), 0.25 * Math.PI));
    // Ana ışık kameranın sol üstünden, dolgu sağ alttan: karşılıklı yüzler ayrı tonda kalır, düz önden ışık yüzleri eşitlemez.
    const ana = new DirectionalLight(renk(stil, '--sahne3b-isik'), 1.5 * Math.PI);
    const dolgu = new DirectionalLight(renk(stil, '--sahne3b-gok'), 0.35 * Math.PI);
    sahne.add(ana, dolgu, model);

    const { merkez, r, bakislar } = kadrajlar(model);
    const kamera = new OrthographicCamera(-r, r, r, -r, r / 100, r * 10);

    const kareler: OnizlemeKaresi[] = [];
    for (const b of bakislar) {
      kamera.position.copy(b.konum);
      kamera.quaternion.copy(b.donus);
      kamera.left = b.sol; kamera.right = b.sag; kamera.bottom = b.alt; kamera.top = b.ust;
      kamera.updateProjectionMatrix();
      const sol = new Vector3(-1, 0, 0).applyQuaternion(kamera.quaternion);
      const yukari = new Vector3(0, 1, 0).applyQuaternion(kamera.quaternion);
      ana.position.copy(kamera.position).addScaledVector(sol, r * 2).addScaledVector(yukari, r * 2.5);
      dolgu.position.copy(merkez).addScaledVector(sol, -r * 2).addScaledVector(yukari, -r).addScaledVector(b.yon, r);
      ana.target.position.copy(merkez); dolgu.target.position.copy(merkez);
      ana.target.updateMatrixWorld(); dolgu.target.updateMatrixWorld();
      cizer.render(sahne, kamera);
      const icerik = await pngYap(cizer.domElement);
      kareler.push({ icerik, boyut: icerik.length });
    }
    return kareler;
  } finally {
    for (const k of kenarlar) { k.removeFromParent(); k.geometry.dispose(); }
    kenarMalzemesi.dispose();
    cizer.forceContextLoss();
    cizer.dispose();
  }
}

// 3B modelden (STEP, IGES, STL, glTF) 8 PNG kare üretir. Üretilemezse `OnizlemeAtlandi` fırlar (ileti kullanıcıya gösterilir).
export async function onizlemeKareleri(veri: Uint8Array, bicim: ModelBicimi): Promise<Uint8Array[]> {
  if (!webglVarMi()) throw new OnizlemeAtlandi('Bu cihazda üç boyutlu çizim yok; önizleme üretilmedi.');
  if (veri.length > AZAMI_MODEL_BAYT) throw new OnizlemeAtlandi('Model 25 MB sınırından büyük; önizleme üretilmedi.');
  const model = await modelOku(veri, bicim, renk(getComputedStyle(document.documentElement), '--sahne3b-onizleme-govde'));
  try {
    return (await sinirdaKareler((cozunurluk) => kareleriCiz(model, cozunurluk))).map((k) => k.icerik);
  } finally {
    birak(model);
  }
}
