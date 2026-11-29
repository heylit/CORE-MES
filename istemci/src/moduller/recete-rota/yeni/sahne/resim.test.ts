import { describe, expect, it } from 'vitest';
import {
  AZAMI_ISARET, BOS_DURUM, icerikKutusu, ciktiBoyutu, degisti, mozaikHucresi, dikdortgen, dondur, donukBoyut, donusMatrisi, gorunenAlan, isaretEkle, okKanatlari, resimNoktasi,
  sonIsaretiKaldir, sonrakiNumara, type DuzenDurumu, type Isaret,
} from './resim.ts';

const kenar = { en: 1000, boy: 800 };
const ok = (x: number): Isaret => ({ tur: 'ok', bas: { x: 0, y: 0 }, son: { x, y: 0 } });

describe('talimat resmi düzenleyicisi (3846 dilim 2)', () => {
  it('döndürme saat yönünde ilerler, 90 ve 270 derecede en ile boy yer değiştirir, kırpma ve işaretler düşer', () => {
    const d: DuzenDurumu = { aci: 270, kirp: { x: 1, y: 1, en: 10, boy: 10 }, isaretler: [ok(50)] };
    expect(dondur(d)).toEqual(BOS_DURUM);
    expect(dondur(BOS_DURUM).aci).toBe(90);
    expect(donukBoyut(1000, 800, 90)).toEqual({ en: 800, boy: 1000 });
    expect(donukBoyut(1000, 800, 180)).toEqual({ en: 1000, boy: 800 });
  });

  it('dönüş matrisi kaynak köşelerini döndürülmüş tuvalin içine taşır', () => {
    const uygula = (m: number[], x: number, y: number) => [m[0]! * x + m[2]! * y + m[4]!, m[1]! * x + m[3]! * y + m[5]!];
    for (const aci of [0, 90, 180, 270] as const) {
      const m = donusMatrisi(aci, 1000, 800);
      const b = donukBoyut(1000, 800, aci);
      const koseler = [[0, 0], [1000, 0], [0, 800], [1000, 800]].map(([x, y]) => uygula(m, x!, y!));
      for (const [x, y] of koseler) {
        expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(b.en);
        expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(b.boy);
      }
    }
    expect(uygula(donusMatrisi(90, 1000, 800), 0, 0)).toEqual([800, 0]);
  });

  it('kırpma ters yöne sürüklenince de doğru köşeyi alır, orana uyar, resim dışına taşmaz', () => {
    expect(dikdortgen({ x: 300, y: 300 }, { x: 100, y: 200 }, 'serbest', kenar)).toEqual({ x: 100, y: 200, en: 200, boy: 100 });
    expect(dikdortgen({ x: 0, y: 0 }, { x: 400, y: 10 }, '4:3', kenar)).toEqual({ x: 0, y: 0, en: 400, boy: 300 });
    const kare = dikdortgen({ x: 900, y: 700 }, { x: 1500, y: 750 }, '1:1', kenar);
    expect(kare.y + kare.boy).toBeLessThanOrEqual(800);
    expect(kare.x + kare.en).toBeLessThanOrEqual(1000);
    expect(kare.en).toBe(kare.boy);
    // Sabit oranda alt kenara gelince boy sınırlanır, en orana göre küçülür.
    expect(dikdortgen({ x: 0, y: 700 }, { x: 400, y: 900 }, '4:3', kenar)).toEqual({ x: 0, y: 700, en: 400 / 3, boy: 100 });
  });

  it('mozaik hücresi resimle büyür, küçük resimde 12 pikselin altına inmez', () => {
    expect(mozaikHucresi(4000, 3000)).toBe(120);
    expect(mozaikHucresi(200, 100)).toBe(12);
  });

  it('ekran noktası görünen (kırpılmış) resmin pikseline çevrilir ve dışarı çıkmaz', () => {
    const gorunen = { x: 100, y: 50, en: 400, boy: 200 };
    expect(resimNoktasi({ x: 200, y: 100 }, 400, 200, gorunen)).toEqual({ x: 300, y: 150 });
    expect(resimNoktasi({ x: -50, y: 900 }, 400, 200, gorunen)).toEqual({ x: 100, y: 250 });
    expect(icerikKutusu(400, 400, 800, 400)).toEqual({ x: 0, y: 100, en: 400, boy: 200 });
    expect(gorunenAlan(BOS_DURUM, { en: 1000, boy: 800 })).toEqual({ x: 0, y: 0, en: 1000, boy: 800 });
    expect(gorunenAlan({ ...BOS_DURUM, aci: 90 }, { en: 1000, boy: 800 })).toEqual({ x: 0, y: 0, en: 800, boy: 1000 });
  });

  it('numara silinse de en büyüğün bir fazlasından devam eder; geri al son işareti kaldırır', () => {
    let d: DuzenDurumu = BOS_DURUM;
    for (const no of [1, 2, 3]) {
      const r = isaretEkle(d, { tur: 'numara', yer: { x: no, y: no }, no: sonrakiNumara(d.isaretler) }, kenar);
      if ('hata' in r) throw new Error(r.hata);
      d = r;
    }
    expect(d.isaretler.map((i) => (i.tur === 'numara' ? i.no : 0))).toEqual([1, 2, 3]);
    const geri = sonIsaretiKaldir(d);
    expect(sonrakiNumara(geri.isaretler)).toBe(3);
    expect(sonrakiNumara([{ tur: 'numara', yer: { x: 0, y: 0 }, no: 5 }])).toBe(6);
  });

  it('kısa sürükleme, boş yazı ve sınır üstü işaret eklenmez; yazı kırpılır', () => {
    expect(isaretEkle(BOS_DURUM, ok(3), kenar)).toEqual({ hata: 'Sürükleyerek çizin; tek dokunuş yalnız numara ve yazı koyar.' });
    expect(isaretEkle(BOS_DURUM, { tur: 'yazi', yer: { x: 0, y: 0 }, metin: '  ' }, kenar)).toEqual({ hata: 'Yazı boş olamaz; önce kutuya yazın.' });
    const dolu: DuzenDurumu = { ...BOS_DURUM, isaretler: Array.from({ length: AZAMI_ISARET }, () => ok(50)) };
    expect(isaretEkle(dolu, ok(50), kenar)).toEqual({ hata: `Bir resimde en çok ${String(AZAMI_ISARET)} işaret olur.` });
    const yazi = isaretEkle(BOS_DURUM, { tur: 'yazi', yer: { x: 0, y: 0 }, metin: ` ${'a'.repeat(100)} ` }, kenar);
    expect('hata' in yazi ? '' : yazi.isaretler[0]?.tur === 'yazi' && yazi.isaretler[0].metin.length).toBe(80);
  });

  it('çıktı uzun kenarı 2560 pikseli geçmez, küçük resim büyütülmez; değişmemiş durum bilinir', () => {
    expect(ciktiBoyutu({ x: 0, y: 0, en: 5120, boy: 2000 })).toEqual({ en: 2560, boy: 1000, olcek: 0.5 });
    expect(ciktiBoyutu({ x: 0, y: 0, en: 640, boy: 480 })).toEqual({ en: 640, boy: 480, olcek: 1 });
    expect(degisti(BOS_DURUM)).toBe(false);
    expect(degisti({ ...BOS_DURUM, aci: 90 })).toBe(true);
  });

  it('ok kanatları ucun gerisinde ve gövdenin iki yanındadır', () => {
    const [a, b] = okKanatlari({ x: 0, y: 0 }, { x: 100, y: 0 }, 20);
    expect(a.x).toBeLessThan(100); expect(b.x).toBeLessThan(100);
    expect(Math.sign(a.y)).toBe(-Math.sign(b.y));
  });
});
