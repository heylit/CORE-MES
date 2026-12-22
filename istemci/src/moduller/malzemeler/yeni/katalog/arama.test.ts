import { describe, expect, test } from 'vitest';
import { kuralBaglami } from '../kurallar/index.ts';
import { ORNEK_AYAR, ORNEK_KARTLAR } from '../ornek-veri.ts';
import type { KartKaydi, KatalogKarti } from '../tipler.ts';
import { ortamKur } from '../veri.ts';
import { malzemeYetkisi } from '../yetki.ts';
import { aramayaUyanlar, sozcukler } from './arama.ts';

const ortam = ortamKur(ORNEK_AYAR);
const TABAN = ORNEK_KARTLAR.satirlar.find((s) => s.kayit)!;
const b = kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });

const kart = (kimlik: string, kayit: Partial<KartKaydi>, com: Record<string, unknown>): KatalogKarti => {
  const bos = structuredClone(TABAN.kayit) as unknown as KartKaydi;
  const temiz = { ...bos, id: kimlik, fam: null, cls: null, grade: null, form: null, dims: {}, opts: {}, g: {}, ...kayit };
  return { kimlik, no: 1, surum: 1, kayit: { ...temiz, com: { ...bos.com, ad: '', ted: '', tkod: '', eskiKod: '', ac1: '', ac2: '', ac3: '', ...com } } };
};
const hammadde = (kimlik: string, grade: string, form: string, dims: Record<string, number>, kod: string, durum?: string) =>
  kart(kimlik, { tur: 'hammadde', fam: 'metal', grade, form, dims, opts: durum ? { durum } : {} }, { kod });

const KARTLAR = [
  hammadde('cubuk50', '6082', 'cubuk', { d: 50, l: 3000 }, 'HM-ALU-00059', 'T6'),
  hammadde('cubuk50-t651', '6082', 'cubuk', { d: 50, l: 3000 }, 'HM-ALU-00060', 'T651'),
  hammadde('cubuk150', '6082', 'cubuk', { d: 150, l: 3000 }, 'HM-ALU-00061', 'T6'),
  // Önceki formundan 50 ölçüsü kalmış lama.
  hammadde('lama40', '6082', 'lama', { a: 40, b: 5, l: 3000, w: 50 }, 'HM-ALU-00062', 'T6'),
  hammadde('paslanmaz30', '304', 'cubuk', { d: 30, l: 3000 }, 'HM-PAS-00012'),
  hammadde('levha316', '316L', 'levha', { t: 3, w: 1250, l: 2500 }, 'HM-PAS-00013'),
  kart('mamul', { tur: 'mamul', g: { ad: 'Flanş', resim: 'ORN-40014', musteri: 'ORN-MK-7002' } }, { kod: 'MM-ORN-40014', ad: 'ORNEK Flanş', eskiKod: '150.9999' }),
];
const bul = (ara: string) => aramayaUyanlar(KARTLAR, ara, {}, b).map((k) => k.kimlik);

describe('4715: katalogda çok sözcüklü arama', () => {
  test.each([
    ['6082 Ø50', ['cubuk50', 'cubuk50-t651']],
    ['6082 50', ['cubuk50', 'cubuk50-t651']],
    ['Ø 50 6082', ['cubuk50', 'cubuk50-t651']],
    ['çap 50', ['cubuk50', 'cubuk50-t651']],
    ['6082 T6 Ø50', ['cubuk50']],
    ['6082-T6 çubuk 50', ['cubuk50']],
    ['50x3000', ['cubuk50', 'cubuk50-t651']],
    ['6082 lama 40x5', ['lama40']],
    ['1.4301 Ø30', ['paslanmaz30']],
    ['AISI 304', ['paslanmaz30']],
    ['paslanmaz çubuk 30', ['paslanmaz30']],
    ['6082 mil 50', ['cubuk50', 'cubuk50-t651']],
    ['316L sac', ['levha316']],
    ['PASLANMAZ LEVHA', ['levha316']],
    ['flans', ['mamul']],
    ['orn-40014', ['mamul']],
    ['orn-mk-7002', ['mamul']],
    ['ALU 59', ['cubuk50']],
  ])('%s', (ara, beklenen) => { expect(bul(ara)).toEqual(beklenen); });

  test('bir sözcüğü tutmayan kart gelmez', () => {
    expect(bul('6082 bronz')).toEqual([]);
    expect(bul('304 Ø50')).toEqual([]);
  });

  test('sayı yazılırken baştan tutan, kodun ortasından yazılınca içinde geçen kart gelir', () => {
    expect(bul('608')).toEqual(['cubuk50', 'cubuk50-t651', 'cubuk150', 'lama40']);
    expect(bul('Ø15 608')).toEqual(['cubuk150']);
    expect(bul('HM-ALU-0006')).toEqual(['cubuk50-t651', 'cubuk150', 'lama40']);
    expect(bul('LU-0005')).toEqual(['cubuk50']);
    expect(bul('9999')).toEqual(['mamul']);
  });

  test('iki harf sözcük başında aranır: "al" metal ya da malzemede geçince gelmez', () => {
    expect(bul('al')).toEqual(['cubuk50', 'cubuk50-t651', 'cubuk150', 'lama40']);
  });

  test('boş arama bütün kartları verir; kart değişince yeni bilgisi aranır', () => {
    expect(bul('  ')).toHaveLength(KARTLAR.length);
    const yeni = { ...KARTLAR[0]!, kayit: { ...KARTLAR[0]!.kayit, dims: { d: 77, l: 3000 } } };
    expect(aramayaUyanlar([yeni], '6082 Ø77', {}, b)).toHaveLength(1);
    expect(aramayaUyanlar([yeni], '6082 Ø50', {}, b)).toHaveLength(0);
  });

  test('sözcüklere ayırma: ölçü çarpanı, çap ve mm', () => {
    expect(sozcukler('6082 T6 ⌀ 48,3 × 2 mm')).toEqual(['6082', 't6', 'ø48.3', '2']);
  });
});
