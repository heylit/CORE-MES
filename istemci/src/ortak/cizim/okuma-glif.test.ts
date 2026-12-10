import { describe, expect, it } from 'vitest';
import { altYol, glifHucreleri, glifleOku, glifOgren, komutlardanAltYollar, type AltYol } from './glif.ts';
import { olcuOnerileri, type MetinOgesi } from './okuma.ts';

// Eğriye çevrilmiş yazı (4346). Harfler uydurma tek çizgili şekillerdir (piksel, yazı boyu 20, üstten aşağı); aynı harf her yerde aynı yol.
const SEKIL: Record<string, number[][]> = {
  '1': [[5, 0, 5, 20], [3, 2, 5, 0]],
  '3': [[0, 0, 10, 0, 5, 9, 10, 14, 5, 20, 0, 20]],
  '4': [[8, 20, 8, 0, 0, 14, 10, 14]],
  '5': [[10, 0, 0, 0, 0, 9, 8, 9, 10, 12, 10, 18, 8, 20, 0, 20]],
  '0': [[0, 0, 10, 0, 10, 20, 0, 20, 0, 0]],
  '.': [[4, 19, 5, 20]],
  '(': [[6, 0, 2, 5, 2, 15, 6, 20]],
  ')': [[0, 0, 4, 5, 4, 15, 0, 20]],
  '±': [[0, 6, 10, 6], [5, 1, 5, 11], [0, 16, 10, 16]],
  '7': [[0, 0, 10, 0, 3, 20]],
};
const ADIM = 12, BOY = 28, BIRIM = 2;
// Yatay sözcük: x sol, taban çizgisi y. Dikey (aşağıdan yukarı): x taban çizgisi (sağ kenar), y başlangıç (alt).
function kelime(metin: string, x: number, y: number, ocr: string, conf = 90, dikey = false): { yollar: AltYol[]; oge: MetinOgesi } {
  const yollar: AltYol[] = [];
  let u = 0;
  for (const ch of metin) {
    if (ch === ' ') { u += 12; continue; }
    for (const s of SEKIL[ch]!) {
      const p: number[] = [];
      for (let i = 0; i < s.length; i += 2) {
        const gx = u + s[i]!, gy = s[i + 1]! - 20;
        p.push(...(dikey ? [x + gy, y - gx] : [x + gx, y + gy]));
      }
      yollar.push(altYol(p));
    }
    u += ADIM;
  }
  return { yollar, oge: { s: ocr, x, y, h: BOY, a: dikey ? -Math.PI / 2 : 0, w: u - 2, conf, font: 'ocr' } };
}
const birlestir = (...k: { yollar: AltYol[]; oge: MetinOgesi }[]) => ({ yollar: k.flatMap((q) => q.yollar), ogeler: k.map((q) => q.oge) });

describe('harf hücreleri', () => {
  it('okuma yönünde örtüşen çizgiler tek harf ("±" üç çizgi); ayrı harfler ayrı hücre', () => {
    const k = kelime('4±0.5', 100, 100, '4±0.5');
    expect(glifHucreleri(k.yollar, k.oge, BIRIM)).toHaveLength(5);
  });
  it('sözcük çerçevesinin kenarı ve uzun ölçü çizgisi hücreye girmez', () => {
    const k = kelime('40', 100, 100, '40');
    const kenar = [altYol([97, 78, 130, 78]), altYol([97, 102, 97, 78]), altYol([60, 99, 300, 99])];
    const h = glifHucreleri([...k.yollar, ...kenar], k.oge, BIRIM);
    expect(h).toHaveLength(2);
    expect(h.map((c) => c.imza)).toEqual(glifHucreleri(k.yollar, k.oge, BIRIM).map((c) => c.imza));
    // Sözcüğün altını çizen çizgi kutunun içinde kalsa da harften uzundur: harfleri tek hücrede birleştirmez.
    const u = kelime('(1.5)', 100, 100, '(1.5)');
    expect(glifHucreleri([...u.yollar, altYol([100, 100.5, 158, 100.5])], u.oge, BIRIM)).toHaveLength(5);
  });
  it('aynı harfin ötelenmiş kopyası aynı imza, başka harf başka imza; dikey yazıda da aynı imza', () => {
    const a = kelime('5', 100, 100, '5'), b = kelime('5', 731, 412, '5'), c = kelime('3', 100, 100, '3'), d = kelime('5', 500, 600, '5', 90, true);
    const imza = (k: typeof a) => glifHucreleri(k.yollar, k.oge, BIRIM)[0]!.imza;
    expect(imza(b)).toBe(imza(a));
    expect(imza(c)).not.toBe(imza(a));
    expect(imza(d)).toBe(imza(a));
  });
  it('eğik yazı ve boş sayfa hücre vermez', () => {
    const k = kelime('5', 100, 100, '5'), d = kelime('5', 100, 100, '5', 90, true);
    expect(glifHucreleri(k.yollar, { ...k.oge, a: 0.5 }, BIRIM)).toEqual([]);
    expect(glifHucreleri(d.yollar, { ...d.oge, a: -1.2 }, BIRIM)).toEqual([]);
    expect(glifHucreleri([], k.oge, BIRIM)).toEqual([]);
  });
});

describe('şekil-harf sözlüğü', () => {
  it('hücre sayısı tutan güvenli sözcük oy verir; tutmayan ve %60 altı vermez (iki %55 oy toplamı 0.8 eşiğini geçse de)', () => {
    const k = birlestir(kelime('40', 100, 100, '40'), kelime('3', 300, 100, '3', 55), kelime('3', 350, 100, '3', 55), kelime('5', 400, 100, '55'));
    const s = glifOgren(k.ogeler, k.yollar, BIRIM);
    expect([...s.values()].sort()).toEqual(['0', '4']);
  });
  it('tek düşük güvenli oy (0.8 altı) harf vermez; eşit oyda harf yok; çoğunluk kazanır', () => {
    const tek = birlestir(kelime('3', 100, 100, '3', 70));
    expect(glifOgren(tek.ogeler, tek.yollar, BIRIM).size).toBe(0);
    const esit = birlestir(kelime('5', 100, 100, '5'), kelime('5', 200, 100, 'S'));
    expect(glifOgren(esit.ogeler, esit.yollar, BIRIM).size).toBe(0);
    const cok = birlestir(kelime('5', 100, 100, '5'), kelime('5', 200, 100, '5'), kelime('5', 300, 100, 'S'));
    expect([...glifOgren(cok.ogeler, cok.yollar, BIRIM).values()]).toEqual(['5']);
  });
});

describe('şekillerden yeniden okuma', () => {
  const ogren = birlestir(kelime('(1.5)', 100, 100, '(1.5)'), kelime('(3.5)', 300, 100, '(3.5)'), kelime('40 ±0.1', 500, 100, '40 ±0.1'));
  it('OCR\'ın yanlış okuduğu sözcük şekil okumasıyla düzelir; dikey sözcük de', () => {
    const yanlis = kelime('(1.5)', 100, 300, '(15)', 70), dik = kelime('(3.5)', 400, 500, 'G9)', 65, true);
    const l = glifleOku([...ogren.ogeler, yanlis.oge, dik.oge], [...ogren.yollar, ...yanlis.yollar, ...dik.yollar], BIRIM);
    expect(l.map((o) => o.s).slice(-2)).toEqual(['(1.5)', '(3.5)']);
    expect(l.at(-2)?.conf).toBe(90);
    expect(l.at(-2)?.glif).toBe(true);
    expect(l.slice(0, -2).some((o) => o.glif)).toBe(false);
  });
  it('harf şekliyle düzeltilen yazıdan gelen öneri bunu söyler ve en çok "kontrol et" düzeyinde gelir (Risk n1)', () => {
    const oge = (glif: boolean): MetinOgesi => ({ s: 'Ø12 ±0.05', x: 400, y: 300, h: 20, a: 0, w: 110, conf: 95, font: 'ocr', glif });
    const oku = (glif: boolean) => olcuOnerileri([oge(glif)], 'm', { w: 1200, h: 800, ink: null, ocr: true, auto: 'low' })[0]!;
    expect([oku(false).lvl, oku(false).why]).toEqual(['high', expect.not.stringContaining('harf şekliyle')]);
    expect([oku(true).lvl, oku(true).why]).toEqual(['mid', expect.stringContaining('harf şekliyle düzeltildi')]);
  });
  it('OCR doğru okuduysa sözcük ve güveni aynen kalır; boşluk hücre aralığından', () => {
    const l = glifleOku(ogren.ogeler, ogren.yollar, BIRIM);
    expect(l).toEqual(ogren.ogeler);
    // Düşük güvenli doğru okuma ve yalnız boşluğu eksik okuma da değişmez (güven 90'a çekilmez).
    const dogru = kelime('(1.5)', 100, 300, '(1.5)', 70), bitisik = kelime('40 ±0.1', 100, 400, '40±0.1', 75);
    const d = glifleOku([...ogren.ogeler, dogru.oge, bitisik.oge], [...ogren.yollar, ...dogru.yollar, ...bitisik.yollar], BIRIM);
    expect(d.slice(-2)).toEqual([dogru.oge, bitisik.oge]);
    const bos = kelime('40 ±0.1', 100, 300, '40+0.1', 80);
    expect(glifleOku([...ogren.ogeler, bos.oge], [...ogren.yollar, ...bos.yollar], BIRIM).at(-1)?.s).toBe('40 ±0.1');
  });
  it('bilinmeyen şekilli hücre ya da OCR harfinden az hücre varsa OCR okuması kalır', () => {
    const bilinmez = kelime('(1.5)7', 100, 300, '(15)7', 70);
    const sozluk = glifOgren(ogren.ogeler, ogren.yollar, BIRIM);
    expect(glifleOku([bilinmez.oge], bilinmez.yollar, BIRIM, sozluk)[0]!.s).toBe('(15)7');
    // Bozuk OCR kutusu yalnız son harfi kapsar: tek hücre, OCR üç harf okudu.
    const kisa = kelime('5', 100, 300, '105', 70);
    expect(glifleOku([kisa.oge], kisa.yollar, BIRIM, sozluk)[0]!.s).toBe('105');
  });
  it('OCR\'ın "±" okuduğu harf, sözlük o şekli "+" öğrense de "±" kalır; OCR\'ın koyduğu boşluk dar aralıkta da kalır', () => {
    // OCR "±" şeklini iki yerde güvenle "+" okudu: sözlükte "±" şekli "+".
    const arti = birlestir(kelime('±0.1', 100, 100, '+0.1'), kelime('±0.5', 300, 100, '+0.5'), kelime('(1.5)', 500, 100, '(1.5)'));
    const dogru = kelime('±0.5', 100, 300, '±0.5', 40), yanlis = kelime('±0.1', 300, 300, '10.1', 70);
    const l = glifleOku([...arti.ogeler, dogru.oge, yanlis.oge], [...arti.yollar, ...dogru.yollar, ...yanlis.yollar], BIRIM);
    expect(l.slice(-2).map((o) => o.s)).toEqual(['±0.5', '+0.1']);
    // Harf harf eşleşen sözcükte rakam rakam olmayana dönmez (OCR "(105)" okudu, şekil okuması "(1.5)" derdi).
    const rakam = kelime('(1.5)', 100, 500, '(105)', 70);
    expect(glifleOku([...arti.ogeler, rakam.oge], [...arti.yollar, ...rakam.yollar], BIRIM).at(-1)?.s).toBe('(105)');
    // Yazı boyuna göre dar boşluk: geometri boşluk saymaz, OCR'ın boşluğu kalır.
    const dar = kelime('1.5 0.5', 100, 400, '1.5 6.5', 70);
    const d = glifleOku([...arti.ogeler, { ...dar.oge, h: 40 }], [...arti.yollar, ...dar.yollar], BIRIM, glifOgren(birlestir(kelime('0.5', 700, 100, '0.5'), kelime('1.5', 800, 100, '1.5')).ogeler,
      birlestir(kelime('0.5', 700, 100, '0.5'), kelime('1.5', 800, 100, '1.5')).yollar, BIRIM));
    expect(d.at(-1)?.s).toBe('1.5 0.5');
  });
  it('boş girdi boş çıktı', () => {
    expect(glifleOku([], [], BIRIM)).toEqual([]);
    expect(glifleOku(ogren.ogeler, [], BIRIM)).toEqual(ogren.ogeler);
  });
});

describe('çizim komutlarından alt yollar', () => {
  const O = { save: 10, restore: 11, transform: 12, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, constructPath: 91 };
  // Sayfa 100 pt yüksek, 2 piksel/pt: y aşağı döner.
  const vt = [2, 0, 0, -2, 0, 200];
  const yol = (...d: number[]) => [22, [Float32Array.from(d)], null];
  it('save/transform/restore, form matrisi ve eğrinin ucu sayfa pikseline taşınır', () => {
    const fn = [O.save, O.transform, O.constructPath, O.restore, O.constructPath, O.paintFormXObjectBegin, O.constructPath, O.paintFormXObjectEnd, O.constructPath];
    const args = [null, [1, 0, 0, 1, 10, 20], yol(0, 0, 0, 1, 2, 0), null, yol(0, 1, 1, 2, 0, 0, 0, 0, 3, 3), [[1, 0, 0, 1, 50, 0], null], yol(0, 0, 0, 1, 0, 4), null, yol(0, 5, 5, 3, 6, 6, 7, 7, 4)];
    const l = komutlardanAltYollar(fn, args, O, vt, 1000);
    expect(l.map((y) => [...y.p])).toEqual([[20, 160, 24, 160], [2, 198, 6, 194], [100, 200, 100, 192], [10, 190, 14, 186]]);
  });
  it('büyük alt yol (çizgi, çerçeve) alınmaz; aynı yolda küçük alt yol kalır', () => {
    const l = komutlardanAltYollar([O.constructPath], [yol(0, 0, 0, 1, 90, 0, 0, 10, 10, 1, 12, 10)], O, vt, 20);
    expect(l).toHaveLength(1);
    expect([...l[0]!.p]).toEqual([20, 180, 24, 180]);
  });
});
