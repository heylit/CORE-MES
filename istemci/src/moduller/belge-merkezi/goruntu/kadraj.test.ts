import { describe, expect, it } from 'vitest';
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Group, LineBasicMaterial, LineSegments, MathUtils, Mesh, Object3D, Vector3 } from 'three';
import { BAKIS_YUKSEKLIGI, KARE_SAYISI } from '../onizleme-kurallari.ts';
import { AZAMI_KADRAJ_NOKTASI, DOLULUK, dunyaNoktalari, kadrajlar, kenarlariEkle } from './kadraj.ts';
import type { Bakis } from './kadraj.ts';

// Bakışın görüş düzleminde ağ noktalarının kapladığı alan (kamera -Z'ye bakar; Object3D aynı konum ve dönüşle görüşü verir).
function kaplanan(model: Object3D, b: Bakis) {
  const goz = new Object3D();
  goz.position.copy(b.konum); goz.quaternion.copy(b.donus); goz.updateMatrixWorld();
  const ters = goz.matrixWorld.clone().invert();
  model.updateMatrixWorld(true);
  let solX = Infinity; let sagX = -Infinity; let altY = Infinity; let ustY = -Infinity; let onde = true;
  model.traverse((c) => {
    if (!(c instanceof Mesh)) return;
    const k = c.geometry.getAttribute('position');
    for (let i = 0; i < k.count; i++) {
      const v = new Vector3().fromBufferAttribute(k, i).applyMatrix4(c.matrixWorld).applyMatrix4(ters);
      solX = Math.min(solX, v.x); sagX = Math.max(sagX, v.x); altY = Math.min(altY, v.y); ustY = Math.max(ustY, v.y);
      if (v.z >= 0) onde = false;
    }
  });
  return { solX, sagX, altY, ustY, onde };
}

const disk = () => { const g = new Group(); g.add(new Mesh(new CylinderGeometry(50, 50, 10, 64))); return g; };
// Kutu merkezine göre bakışımsız parça: izdüşümün ortası kutu merkezinin izdüşümünden kayar.
const koseli = () => {
  const g = new Group();
  const taban = new Mesh(new BoxGeometry(80, 8, 50)); taban.position.set(40, 4, 0);
  const dik = new Mesh(new BoxGeometry(8, 60, 50)); dik.position.set(4, 30, 0);
  g.add(taban, dik); return g;
};
const mil = () => { const g = new Group(); const m = new Mesh(new CylinderGeometry(10, 10, 200, 32)); m.rotation.z = Math.PI / 2; g.add(m); return g; };

describe('STEP önizleme kadrajı (4365)', () => {
  it('ilk kare (kapak) dörtte üç açıdan ve yukarıdan bakar', () => {
    const { bakislar } = kadrajlar(disk());
    expect(bakislar).toHaveLength(KARE_SAYISI);
    const y = bakislar[0]!.yon;
    expect(y.x).toBeCloseTo(y.z, 6);
    expect(y.x).toBeGreaterThan(0);
    expect(Math.asin(y.y)).toBeCloseTo(MathUtils.degToRad(BAKIS_YUKSEKLIGI), 6);
  });

  it('kamera parçanın önündedir ve parçaya bakar; bakışımsız parça da her karede ortalanır', () => {
    const m = koseli();
    for (const b of kadrajlar(m).bakislar) {
      const k = kaplanan(m, b);
      expect(k.onde).toBe(true);
      expect((k.solX + k.sagX) / 2).toBeCloseTo((b.sol + b.sag) / 2, 6);
      expect((k.altY + k.ustY) / 2).toBeCloseTo((b.alt + b.ust) / 2, 6);
    }
  });

  it('yuvarlak parça kutu köşesine göre değil kendi noktalarına göre kadrajlanır: en geniş görünüş kareyi DOLULUK kadar doldurur', () => {
    const m = disk();
    const { bakislar } = kadrajlar(m);
    const oranlar = bakislar.map((b) => { const k = kaplanan(m, b); return Math.max(k.sagX - k.solX, k.ustY - k.altY) / (b.sag - b.sol); });
    expect(Math.max(...oranlar)).toBeCloseTo(DOLULUK, 3);
    expect(oranlar[0]).toBeCloseTo(DOLULUK, 3);
  });

  it('ölçek bütün karelerde aynı ve kare: dönerken parça büyüyüp küçülmez, hiçbir karede taşmaz', () => {
    const m = mil();
    const { bakislar } = kadrajlar(m);
    const en = bakislar[0]!.sag - bakislar[0]!.sol;
    for (const b of bakislar) {
      expect(b.sag - b.sol).toBeCloseTo(en, 6);
      expect(b.ust - b.alt).toBeCloseTo(en, 6);
      const k = kaplanan(m, b);
      expect(Math.max(k.sagX - k.solX, k.ustY - k.altY) / en).toBeLessThanOrEqual(DOLULUK + 1e-9);
    }
    // Mil uzun kenarından görünen karede kareyi doldurur; ucundan görünen karede küçük kalır (ölçek sabit).
    const oranlar = bakislar.map((b) => { const k = kaplanan(m, b); return (k.sagX - k.solX) / en; });
    expect(Math.max(...oranlar)).toBeCloseTo(DOLULUK, 3);
    expect(Math.min(...oranlar)).toBeLessThan(DOLULUK / 2);
  });
});

describe('STEP önizleme kadrajı uç durumlar (4365)', () => {
  it('boş (ağsız) model düşürmez: sekiz bakışın sınırları sonlu ve kare', () => {
    const { r, bakislar } = kadrajlar(new Object3D());
    expect(r).toBe(1);
    expect(bakislar).toHaveLength(KARE_SAYISI);
    for (const b of bakislar) {
      for (const d of [b.sol, b.sag, b.alt, b.ust]) expect(Number.isFinite(d)).toBe(true);
      expect(b.sag - b.sol).toBeGreaterThan(0);
      expect(b.sag - b.sol).toBeCloseTo(b.ust - b.alt, 9);
    }
  });

  it('çok noktalı ağda kadraj en çok AZAMI_KADRAJ_NOKTASI noktaya bakar ve yine kareyi DOLULUK kadar doldurur', () => {
    // Kutunun 8 köşesi 60 bin kez tekrarlanır (480 bin nokta): adım 3 ile de her köşe örneklenir (3 ile 8 aralarında asal).
    const kose = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [i & 1 ? 100 : 0, i & 2 ? 40 : 0, i & 4 ? 20 : 0]);
    const konum = new Float32Array(kose.length * 60_000);
    for (let i = 0; i < 60_000; i++) konum.set(kose, i * kose.length);
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(konum, 3));
    const m = new Group(); m.add(new Mesh(g));
    const sayi = dunyaNoktalari(m).length / 3;
    expect(sayi).toBeLessThanOrEqual(AZAMI_KADRAJ_NOKTASI);
    expect(sayi).toBeGreaterThan(AZAMI_KADRAJ_NOKTASI / 2);
    const { bakislar } = kadrajlar(m);
    const tek = new Group(); tek.add(new Mesh(new BoxGeometry(100, 40, 20).translate(50, 20, 10)));
    const oranlar = bakislar.map((b) => { const k = kaplanan(tek, b); return Math.max(k.sagX - k.solX, k.ustY - k.altY) / (b.sag - b.sol); });
    expect(Math.max(...oranlar)).toBeCloseTo(DOLULUK, 3);
  });
});

describe('STEP önizleme kenar çizgisi (4365)', () => {
  it('her ağa keskin kenarlar çocuk çizgi olarak eklenir: kutuda 12 kenar', () => {
    const g = new Group(); const ag = new Mesh(new BoxGeometry(10, 20, 30)); g.add(ag);
    const malzeme = new LineBasicMaterial();
    const cizgiler = kenarlariEkle(g, malzeme);
    expect(cizgiler).toHaveLength(1);
    expect(cizgiler[0]!.parent).toBe(ag);
    expect(cizgiler[0]).toBeInstanceOf(LineSegments);
    expect(cizgiler[0]!.material).toBe(malzeme);
    expect(cizgiler[0]!.geometry.getAttribute('position').count).toBe(12 * 2);
  });

  it('silindirin yan yüz dikişleri kenar sayılmaz; yalnız iki uç çemberi çizilir', () => {
    const g = new Group(); g.add(new Mesh(new CylinderGeometry(10, 10, 40, 32)));
    const [c] = kenarlariEkle(g, new LineBasicMaterial());
    expect(c!.geometry.getAttribute('position').count).toBe(2 * 32 * 2);
  });
});
