import { describe, expect, test } from 'vitest';
import { ORNEK_AYAR } from '../ornek-veri.ts';
import type { KartKaydi } from '../tipler.ts';
import { ortamKur } from '../veri.ts';
import { malzemeYetkisi } from '../yetki.ts';
import { benzerKartlar, cakismaBosAlanlari, kartAnahtari, kuralBaglami, mukerrerGruplari, newDraft, type KuralBaglami } from './index.ts';

// 1879: ayarda çakışma alanı seçiliyken ekran ve sunucu aynı kartları "aynı" sayar. Aynı örnek tablosu sunucuda
// `sunucu/moduller/malzemeler/cakisma-kurali.test.ts` içinde `katalogKuralAnahtari` ile sınanır; biri değişirse öteki de değişir.
// Veri sentetiktir (kalite K1/K2, adlar "Deneme"); varsayılan kural örneklerinde ekranın kalite tablosundaki genel C45 kullanılır.

type Kart = Partial<KartKaydi> & { tur: string };
const HM = (ek: Partial<KartKaydi> = {}): Kart => ({
  tur: 'hammadde', fam: 'metal', grade: 'K1', form: 'cubuk', dims: { d: 20, l: 3000 }, opts: { durum: 'D1', yuzey: 'Y1' },
  com: { ad: 'Deneme bir' } as KartKaydi['com'], g: {}, ...ek,
});
const HMV = (ek: Partial<KartKaydi> = {}): Kart => HM({ grade: 'C45', cls: 'islah', ...ek });
const ORNEKLER: { ad: string; alanlar: string[]; a: Kart; b: Kart; sonuc: 'ayni' | 'farkli' | 'denetimsiz' }[] = [
  { ad: 'kalite, form, ölçü: yalnız adı farklı kart aynı', alanlar: ['_kalite', '_form', '_olcu'], a: HM(), b: HM({ com: { ad: 'Deneme iki' } as KartKaydi['com'] }), sonuc: 'ayni' },
  { ad: 'ölçü binde bire yuvarlanır', alanlar: ['_kalite', '_olcu'], a: HM(), b: HM({ dims: { d: 20.0004, l: 3000 } }), sonuc: 'ayni' },
  { ad: 'ölçüde noktalama karışmaz (12,5 ile 1,25)', alanlar: ['_olcu'], a: HM({ dims: { d: 12.5, l: 3000 } }), b: HM({ dims: { d: 1.25, l: 3000 } }), sonuc: 'farkli' },
  { ad: 'aynı sayılar başka formda farklı ölçüdür', alanlar: ['_olcu'], a: HM(), b: HM({ form: 'altigen', dims: { s: 20, l: 3000 } }), sonuc: 'farkli' },
  { ad: 'farklı kalite', alanlar: ['_kalite', '_form', '_olcu'], a: HM(), b: HM({ grade: 'K2' }), sonuc: 'farkli' },
  {
    ad: 'özel kalite kodu harf ve noktalama farkı yok sayılarak', alanlar: ['_kalite'],
    a: HM({ grade: '__ozel', custom: { kod: 'OZ-1', ad: 'Deneme A' } as KartKaydi['custom'] }),
    b: HM({ grade: '__ozel', custom: { kod: 'oz 1', ad: 'Deneme B' } as KartKaydi['custom'] }), sonuc: 'ayni',
  },
  { ad: 'durum farkı', alanlar: ['_kalite', '_durum'], a: HM(), b: HM({ opts: { durum: 'D2', yuzey: 'Y1' } }), sonuc: 'farkli' },
  { ad: 'yüzey aynı', alanlar: ['_yuzey'], a: HM(), b: HM({ opts: { durum: 'D2', yuzey: 'y 1' } }), sonuc: 'ayni' },
  { ad: 'yalnız kart adı seçiliyse kalite ve ölçüsü aynı, adı farklı kart çakışmaz', alanlar: ['_ad'], a: HM(), b: HM({ com: { ad: 'Deneme iki' } as KartKaydi['com'] }), sonuc: 'farkli' },
  { ad: 'eksik ölçülü kart denetlenmez', alanlar: ['_kalite', '_olcu'], a: HM({ dims: { d: 20 } }), b: HM({ dims: { d: 20 } }), sonuc: 'denetimsiz' },
  { ad: 'boş durumlu kart denetlenmez', alanlar: ['_durum'], a: HM({ opts: {} }), b: HM({ opts: {} }), sonuc: 'denetimsiz' },
  { ad: 'başka türde g alanı okunur', alanlar: ['musteri'], a: { tur: 'mamul', g: { musteri: 'M-1' }, com: { ad: 'Deneme' } as KartKaydi['com'] }, b: { tur: 'mamul', g: { musteri: 'm1' }, com: { ad: 'Deneme 2' } as KartKaydi['com'] }, sonuc: 'ayni' },
  // Varsayılan kural seçim olarak (1879): değeri kartın varsayılan anahtarıdır; kalite tablodaki bir kalite olmalı (ekran kaliteyi tablodan okur).
  { ad: 'varsayılan ve kart adı: ikisi de aynıysa aynı', alanlar: ['_varsayilan', '_ad'], a: HMV(), b: HMV(), sonuc: 'ayni' },
  { ad: 'varsayılan ve kart adı: adı farklıysa farklı', alanlar: ['_varsayilan', '_ad'], a: HMV(), b: HMV({ com: { ad: 'Deneme iki' } as KartKaydi['com'] }), sonuc: 'farkli' },
  { ad: 'varsayılan ve kart adı: ölçüsü farklıysa farklı', alanlar: ['_varsayilan', '_ad'], a: HMV(), b: HMV({ dims: { d: 25, l: 3000 } }), sonuc: 'farkli' },
  { ad: 'varsayılanın ölçüsünde noktalama karışmaz', alanlar: ['_varsayilan', '_ad'], a: HMV({ dims: { d: 12.5, l: 3000 } }), b: HMV({ dims: { d: 125, l: 3000 } }), sonuc: 'farkli' },
  { ad: 'varsayılan anahtarı kurulamayan kart denetlenmez', alanlar: ['_varsayilan', '_ad'], a: HMV({ grade: null }), b: HMV({ grade: null }), sonuc: 'denetimsiz' },
  { ad: 'mamulde varsayılan ve kart adı', alanlar: ['_varsayilan', '_ad'], a: { tur: 'mamul', g: { resim: 'R-1' }, com: { ad: 'Deneme' } as KartKaydi['com'] }, b: { tur: 'mamul', g: { resim: 'r1' }, com: { ad: 'deneme' } as KartKaydi['com'] }, sonuc: 'ayni' },
];

function baglam(tur: string, alanlar: string[]): KuralBaglami {
  const ortam = ortamKur({ ...ORNEK_AYAR, malzeme: { ...(ORNEK_AYAR.malzeme as object), kurallar: { [tur]: { cakisma: alanlar } } } });
  return kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
}

const kart = (b: KuralBaglami, k: Kart, id: string): KartKaydi => ({ ...(newDraft(b) as KartKaydi), ...k, id } as KartKaydi);

describe('1879 çakışma kuralı, ekran tarafı', () => {
  for (const o of ORNEKLER) {
    test(o.ad, () => {
      const b = baglam(o.a.tur, o.alanlar);
      const a = kart(b, o.a, 'a');
      const x = kart(b, o.b, 'x');
      const ayni = benzerKartlar(a, [x], b).some((r) => r.seviye === 'ayni');
      const bos = cakismaBosAlanlari(a, b);
      expect(o.sonuc === 'denetimsiz' ? bos.length > 0 && !ayni : ayni === (o.sonuc === 'ayni') && bos.length === 0).toBe(true);
    });
  }
});

test('5784 karttan kalkan alan çakışma ayarında seçili kalmışsa yok sayılır', () => {
  const b = baglam('yarimamul', ['cikisOp', 'proje']);
  const k = (id: string, proje: string) => kart(b, { tur: 'yarimamul', g: { proje }, com: { ad: id } as KartKaydi['com'] }, id);
  expect(cakismaBosAlanlari(k('a', 'ORN-P'), b)).toEqual([]);
  expect(benzerKartlar(k('a', 'ORN-P'), [k('x', 'orn-p')], b).map((r) => r.seviye)).toEqual(['ayni']);
});

// 4351: varsayılan kuralda kimlik alanı (resim no, müşteri, ERP, seri ...) normlanınca boşsa yoktur. "-", "—", "." gibi yer tutucu iki
// kartı "aynı" yapmaz; sıradaki kurala geçilir. Sunucu eşi `sunucu/moduller/malzemeler/kart-kurallari.test.ts` (4351).
describe('4351 yer tutucu kimlik, ekran tarafı (varsayılan kural)', () => {
  const YER_TUTUCULAR = ['-', '—', '.', ' ', '/ -'];
  const MM = (g: Record<string, unknown>, ad: string, ek: Partial<KartKaydi> = {}): Kart => ({ tur: 'mamul', g, com: { ad } as KartKaydi['com'], ...ek });
  const sonuc = (a: Kart, x: Kart) => { const b = baglam(a.tur, ['_varsayilan']); return benzerKartlar(kart(b, a, 'a'), [kart(b, x, 'x')], b); };

  for (const y of YER_TUTUCULAR) {
    test(`resim "${y}" ve aynı revizyon: aynı değil`, () => {
      expect(sonuc(MM({ resim: y, rev: 'A' }, 'Deneme bir'), MM({ resim: y, rev: 'A' }, 'Deneme iki')).some((r) => r.seviye === 'ayni')).toBe(false);
    });
  }
  test('resim yer tutucu, müşteri kodu aynı: müşteri koduyla aynı', () => {
    const r = sonuc(MM({ resim: '-', rev: 'A', musteri: 'ORN-M 1' }, 'Deneme bir'), MM({ resim: '—', rev: 'B', musteri: 'orn-m1' }, 'Deneme iki'));
    expect(r.map((x) => [x.seviye, x.neden])).toEqual([['ayni', 'Aynı müşteri parça no']]);
  });
  test('gerçek resim no ve revizyon aynı: aynı (değişmez)', () => {
    const r = sonuc(MM({ resim: 'ORN-TR 9', rev: 'A' }, 'Deneme bir'), MM({ resim: 'orn-tr-9', rev: 'a' }, 'Deneme iki'));
    expect(r.map((x) => [x.seviye, x.neden])).toEqual([['ayni', 'Aynı teknik resim ve revizyon']]);
  });
  test('5784 yarı mamulde parça tipi ayırır: aynı resim, müşteri no ya da ad, tip farklıysa benzer; tip aynıysa aynı', () => {
    const YM = (g: Record<string, unknown>, tip: string): Kart => ({ ...MM({ ...g, tip }, 'Deneme'), tur: 'yarimamul' });
    const T1 = 'Tornalanmış parça', T2 = 'Frezelenmiş parça';
    for (const [g, neden] of [[{ resim: 'ORN-R1', rev: 'A', musteri: 'ORN-M1' }, 'Aynı teknik resim ve revizyon'], [{ musteri: 'ORN-M1' }, 'Aynı müşteri parça no'], [{}, 'Aynı ad']] as const) {
      expect(sonuc(YM(g, T1), YM(g, T1)).map((r) => [r.seviye, r.neden])).toEqual([['ayni', neden]]);
      expect(sonuc(YM(g, T1), YM(g, T2)).map((r) => [r.seviye, r.neden])).toEqual([['benzer', `${neden}; parça tipi farklı (${T2})`]]);
    }
    // Yarı mamule kendi resmi yazılmışsa aynı müşteri numarası onu aynı kart yapmaz; tip seçilmeden de aynı denmez.
    const M1 = { rev: 'A', musteri: 'ORN-M1' };
    expect(sonuc(YM({ ...M1, resim: 'ORN-R1' }, T1), YM({ ...M1, resim: 'ORN-R2' }, T1)).map((r) => r.seviye)).toEqual(['benzer']);
    expect(sonuc(YM({ ...M1, resim: 'ORN-R1' }, ''), YM({ ...M1, resim: 'ORN-R1' }, T1)).map((r) => r.neden)).toEqual([`Aynı teknik resim ve revizyon; parça tipi seçilmedi (bu kartın tipi ${T1})`]);
    // Ait olduğu mamul kimliğe girmez: resim, revizyon ve tip aynıysa aynı karttır.
    expect(sonuc(YM({ ...M1, resim: 'ORN-R1', mamul: 'MM-ORN-1' }, T1), YM({ ...M1, resim: 'ORN-R1' }, T1)).map((r) => r.seviye)).toEqual(['ayni']);
    const b = baglam('yarimamul', ['_varsayilan']);
    const k = (x: Kart) => kartAnahtari(kart(b, x, 'a'), b);
    expect([k(YM({ resim: 'ORN-R1', rev: 'A' }, T1)), k(YM({ musteri: 'ORN-M1' }, T1)), k(YM({ resim: 'ORN-R1', rev: 'A' }, ''))]).toEqual(['YM|R|ornr1|a|tornalanmışparça', 'YM|M|ornm1|tornalanmışparça', 'YM|R|ornr1|a']);
    expect(k({ ...MM({ resim: 'ORN-R1', rev: 'A', tip: T1 }, 'Deneme') }), 'mamulde tip kimliğe girmez').toBe('MM|R|ornr1|a');
  });
  test('yalnız revizyon aynı, resim no farklı: uyarı yok', () => {
    expect(sonuc(MM({ resim: 'ORN-R1', rev: 'A' }, 'Deneme bir'), MM({ resim: 'ORN-R2', rev: 'A' }, 'Deneme iki'))).toEqual([]);
  });
  test('ERP kodu yer tutucu: "Aynı eski / ERP kodu" çıkmaz', () => {
    const a = MM({ resim: 'ORN-R1' }, 'Deneme bir', { com: { ad: 'Deneme bir', eskiKod: '-' } as KartKaydi['com'] });
    const x = MM({ resim: 'ORN-R2' }, 'Deneme iki', { com: { ad: 'Deneme iki', eskiKod: '—' } as KartKaydi['com'] });
    expect(sonuc(a, x)).toEqual([]);
  });
  test('demirbaş seri yer tutucu ve aynı marka: aynı değil; plakaya geçilir', () => {
    const DB = (g: Record<string, unknown>): Kart => ({ tur: 'demirbas', g: { kat: 'k1', marka: 'Deneme', ...g }, com: { ad: 'Deneme' } as KartKaydi['com'] });
    expect(sonuc(DB({ seri: '-' }), DB({ seri: '.' })).some((r) => r.seviye === 'ayni')).toBe(false);
    expect(sonuc(DB({ seri: '-', plaka: 'ORN 01' }), DB({ seri: '-', plaka: 'orn01' })).map((r) => r.neden)).toEqual(['Aynı plaka']);
  });
  test('Birleştir listesi yer tutuculu kartları gruplamaz', () => {
    const b = baglam('mamul', ['_varsayilan']);
    const l = [kart(b, MM({ resim: '-', rev: 'A' }, 'Deneme bir'), 'a'), kart(b, MM({ resim: '—', rev: 'A' }, 'Deneme iki'), 'x')];
    expect(mukerrerGruplari(l, b)).toEqual([]);
  });
  test('ekran anahtarı sunucuyla aynı: yer tutucu anahtar kurmaz, harfli ya da rakamlı değer kimliktir', () => {
    const b = baglam('mamul', ['_varsayilan']);
    const k = (x: Kart) => kartAnahtari(kart(b, x, 'a'), b);
    for (const y of YER_TUTUCULAR) {
      expect(k(MM({ resim: y, rev: 'A' }, 'Deneme'))).toBe('');
      expect(k(MM({ resim: y, rev: 'A', musteri: 'ORN-M 1' }, 'Deneme'))).toBe('MM|M|ornm1');
      expect(k({ tur: 'ticari_mal', g: { urunKodu: y, marka: 'Deneme' }, com: { ad: 'Deneme' } as KartKaydi['com'] })).toBe('');
      expect(k({ tur: 'demirbas', g: { seri: y, plaka: 'DENEME 01' }, com: { ad: 'Deneme' } as KartKaydi['com'] })).toBe('DB|P|deneme01');
    }
    expect(k(MM({ resim: 'N/A', rev: 'A' }, 'Deneme'))).toBe('MM|R|na|a');
    expect(k(MM({ resim: '0', rev: 'A' }, 'Deneme'))).toBe('MM|R|0|a');
    expect(k(MM({ resim: 'YOK', rev: 'A' }, 'Deneme'))).toBe('MM|R|yok|a');
  });
});
