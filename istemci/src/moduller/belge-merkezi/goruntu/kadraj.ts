import { Box3, EdgesGeometry, LineSegments, MathUtils, Mesh, Object3D, Vector3 } from 'three';
import type { BufferGeometry, LineBasicMaterial, Matrix4, Quaternion } from 'three';
import { BAKIS_YUKSEKLIGI, KARE_SAYISI, kareAcisi } from '../onizleme-kurallari.ts';

// 4365: küçük resimde parçanın ne olduğu okunsun: ilk kare (kapak) önden değil dörtte üç açıdan bakar, parça kareyi doldurur,
// keskin kenarlar koyu çizgiyle çizilir. Kare açıları (kareAcisi) eşit aralıklı kalır, hepsi aynı kadar kayar.
export const ACI_KAYMASI = Math.PI / 4;
// Parçanın kareye oranı; kalan pay kenar çizgisi ve yumuşatma için.
export const DOLULUK = 0.9;
// Bu açıdan keskin yüz geçişi kenar sayılır (silindirin üçgen dikişleri çizilmez).
const KENAR_ACISI = 30;
// Çok noktalı ağda kadraj için her noktaya bakılmaz; adım toplamı bu sayıda tutar.
export const AZAMI_KADRAJ_NOKTASI = 200_000;

// Keskin kenarlar ağın kendi çocuğu olur; dönüşü ve ölçeği ağdan alır. Görüntüleyici (Model3B) kenarsız kalır; çağıran çizimden
// sonra çizgileri ağdan ayırıp geometrilerini bırakır.
export function kenarlariEkle(model: Object3D, malzeme: LineBasicMaterial): LineSegments[] {
  const agler: Mesh[] = [];
  model.traverse((c) => { if (c instanceof Mesh) agler.push(c); });
  return agler.map((ag) => {
    const cizgi = new LineSegments(new EdgesGeometry(ag.geometry as BufferGeometry, KENAR_ACISI), malzeme);
    ag.add(cizgi);
    return cizgi;
  });
}

// Kadraj kutu köşesine göre değil ağın kendi noktalarına göre kurulur: yuvarlak parçada köşe boşluğu parçayı küçültürdü.
export function dunyaNoktalari(model: Object3D): Float32Array {
  const agler: Mesh[] = [];
  model.updateMatrixWorld(true);
  model.traverse((c) => { if (c instanceof Mesh) agler.push(c); });
  const toplam = agler.reduce((t, a) => t + (a.geometry as BufferGeometry).getAttribute('position').count, 0);
  const adim = Math.max(1, Math.ceil(toplam / AZAMI_KADRAJ_NOKTASI));
  const cikti: number[] = [];
  const v = new Vector3();
  for (const ag of agler) {
    const konum = (ag.geometry as BufferGeometry).getAttribute('position');
    for (let i = 0; i < konum.count; i += adim) {
      v.fromBufferAttribute(konum, i).applyMatrix4(ag.matrixWorld);
      cikti.push(v.x, v.y, v.z);
    }
  }
  return new Float32Array(cikti);
}

interface Izdusum { solX: number; sagX: number; altY: number; ustY: number }
function izdusum(noktalar: Float32Array, gorus: Matrix4): Izdusum {
  let solX = Infinity; let sagX = -Infinity; let altY = Infinity; let ustY = -Infinity;
  const v = new Vector3();
  for (let i = 0; i < noktalar.length; i += 3) {
    v.set(noktalar[i] ?? 0, noktalar[i + 1] ?? 0, noktalar[i + 2] ?? 0).applyMatrix4(gorus);
    solX = Math.min(solX, v.x); sagX = Math.max(sagX, v.x); altY = Math.min(altY, v.y); ustY = Math.max(ustY, v.y);
  }
  return solX === Infinity ? { solX: -1, sagX: 1, altY: -1, ustY: 1 } : { solX, sagX, altY, ustY };
}

export interface Bakis {
  yon: Vector3; konum: Vector3; donus: Quaternion;
  // Eş ölçekli kameranın görüş düzlemindeki sınırları.
  sol: number; sag: number; alt: number; ust: number;
}

// Kameralar modelin çevresinde Y ekseninde eşit açılarla döner ve yukarıdan bakar. Ölçek bütün karelerde aynıdır (dönerken parça
// büyüyüp küçülmez): en geniş izdüşüm kareyi DOLULUK kadar kaplar; her karede parça ortalanır.
export function kadrajlar(model: Object3D): { merkez: Vector3; r: number; bakislar: Bakis[] } {
  const kutu = new Box3().setFromObject(model);
  const merkez = kutu.getCenter(new Vector3());
  const r = Math.max(1, kutu.getSize(new Vector3()).length() / 2);
  const noktalar = dunyaNoktalari(model);
  const yukseklik = MathUtils.degToRad(BAKIS_YUKSEKLIGI);
  const goz = new Object3D();
  const ham = Array.from({ length: KARE_SAYISI }, (_, sira) => {
    const aci = kareAcisi(sira) + ACI_KAYMASI;
    const yon = new Vector3(Math.sin(aci) * Math.cos(yukseklik), Math.sin(yukseklik), Math.cos(aci) * Math.cos(yukseklik));
    goz.position.copy(merkez).addScaledVector(yon, r * 3);
    // Object3D.lookAt +Z'yi hedefe çevirir; kamera -Z'ye baktığı için ters yönden bakılır.
    goz.lookAt(goz.position.clone().addScaledVector(yon, 1));
    goz.updateMatrixWorld();
    return { yon, konum: goz.position.clone(), donus: goz.quaternion.clone(), iz: izdusum(noktalar, goz.matrixWorld.clone().invert()) };
  });
  const yari = Math.max(r / 100, ...ham.map(({ iz }) => Math.max(iz.sagX - iz.solX, iz.ustY - iz.altY))) / 2 / DOLULUK;
  const bakislar = ham.map(({ yon, konum, donus, iz }) => {
    const ox = (iz.solX + iz.sagX) / 2; const oy = (iz.altY + iz.ustY) / 2;
    return { yon, konum, donus, sol: ox - yari, sag: ox + yari, alt: oy - yari, ust: oy + yari };
  });
  return { merkez, r, bakislar };
}
