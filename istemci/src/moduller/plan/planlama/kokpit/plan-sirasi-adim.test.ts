import { describe, expect, it } from 'vitest';
import type { KokpitEmri, KokpitIsi, KokpitModeli } from './kurallar.ts';
import { adimSatirlari, kaynakBaslangici, kaynakTuru } from './plan-sirasi-adim.ts';

// 4288: Plan sırasında açılan emrin adım satırları. Uydurma örnek (ORN-): makineli Torna (T1, T2), insanlı Son kontrol (kisi-4, kisi-5),
// fason Kaplama (@F1). Saatler plan saati; şimdi 8.
const isi = (id: string, m: string, S: number, C: number, ek: Partial<KokpitIsi> = {}): KokpitIsi =>
  ({ id, job: 'E', ad: 'ORN-adim', m, S, C, basladi: false, fason: false, kilitli: false, sira: 0, ...ek });
const EMIR: KokpitEmri = {
  id: 'E', no: 'ORN-UE-1', urun: 'ORN-Mil', adet: 44, termin: 100, bitis: 40, durum: 'iyi', gecikme: null,
  adimlar: [
    { id: 'E.10', ad: 'Torna', adaylar: ['T1', 'T2'] },
    { id: 'E.20', ad: 'Son kontrol', adaylar: ['kisi-4', 'kisi-5'] },
    { id: 'E.30', ad: 'Kaplama', adaylar: ['@F1'] },
  ],
};
const TEZGAHLAR = [
  { id: 'T1', kod: 'ORN-T1', ad: 'Torna bir', fason: false, grup: 'g1', grupAdi: 'ORN-Torna' },
  { id: 'T2', kod: 'ORN-T2', ad: 'Torna iki', fason: false, grup: 'g1', grupAdi: 'ORN-Torna' },
  { id: 'kisi-4', kod: 'ORN Operatör Bir', ad: 'ORN Operatör Bir', fason: false, grup: 'g2', grupAdi: 'ORN-Son kontrol' },
  { id: 'kisi-5', kod: 'ORN Operatör İki', ad: 'ORN Operatör İki', fason: false, grup: 'g2', grupAdi: 'ORN-Son kontrol' },
];
const model = (isler: Record<string, KokpitIsi>, ek: Partial<KokpitModeli> = {}) => ({ isler, tezgahlar: TEZGAHLAR, acik: {}, simdi: 8, ...ek });
const PLANLI = { 'E.10': isi('E.10', 'T1', 8, 12), 'E.20': isi('E.20', 'kisi-4', 12, 14, { sira: 1 }), 'E.30': isi('E.30', '@F1', 14, 30, { fason: true, sira: 2 }) };

describe('Plan sırası adım satırları (4288)', () => {
  it('T3 kaynak türü: kişi önekli adaylar kişi, karışık ve makine makine, adayların hepsi fasonsa fason; aday yoksa kaynağı yok', () => {
    expect(kaynakTuru(['kisi-4', 'kisi-5'])).toBe('kisi');
    expect(kaynakTuru(['T1', 'kisi-4'])).toBe('makine');
    expect(kaynakTuru(['T1'])).toBe('makine');
    expect(kaynakTuru(['@F1'])).toBe('fason');
    expect(kaynakTuru([])).toBe('yok');
  });

  it('5525: adayı olmayan adım fason değildir, kaynağı yoktur; adayı sonradan kalkan planlı adım durduğu kaynağın türündedir', () => {
    const bos: KokpitEmri = { ...EMIR, durum: 'plansiz', adimlar: EMIR.adimlar.map((a) => (a.id === 'E.20' ? { ...a, adaylar: [] } : a)) };
    const [, iki, uc] = adimSatirlari(model({}), bos, true);
    expect([iki!.tur, iki!.kaynakNedeni, iki!.bolNedeni]).toEqual(['yok', 'Uygun kaynak yok', 'Uygun kaynak yok']);
    expect([uc!.tur, uc!.kaynakNedeni]).toEqual(['fason', 'Fason adım']);
    expect(adimSatirlari(model(PLANLI), bos, true)[1]!.tur).toBe('kisi');
  });

  it('T3 satırlar: istasyon, tür, adaylar, plan saati ve durum; bölünmüş adımda paylar ve S/C payların en erken/en geç saati', () => {
    const l = adimSatirlari(model(PLANLI), EMIR, true);
    expect(l.map((a) => [a.no, a.ad, a.istasyon, a.tur, a.kaynak, a.S, a.C, a.durum])).toEqual([
      [1, 'Torna', 'ORN-Torna', 'makine', 'T1', 8, 12, 'bekliyor'],
      [2, 'Son kontrol', 'ORN-Son kontrol', 'kisi', 'kisi-4', 12, 14, 'bekliyor'],
      [3, 'Kaplama', null, 'fason', '@F1', 14, 30, 'bekliyor'],
    ]);
    expect(l[0]!.adaylar).toEqual([{ id: 'T1', ad: 'ORN-T1 · Torna bir' }, { id: 'T2', ad: 'ORN-T2 · Torna iki' }]);
    expect(l[1]!.adaylar.map((a) => a.ad)).toEqual(['ORN Operatör Bir', 'ORN Operatör İki']);
    expect(l.map((a) => [a.kaynakNedeni, a.bolNedeni, a.enCokParca])).toEqual([[null, null, 2], [null, null, 2], ['Fason adım', 'Fason adım', 1]]);
    const bolunmus = adimSatirlari(model({
      ...PLANLI,
      'E.10': isi('E.10', 'T1', 8, 11, { pay: { no: 1, n: 2, asil: 'E.10', adet: 22 } }),
      'E.10~2': isi('E.10~2', 'T2', 9, 13, { adim: 'E.10', pay: { no: 2, n: 2, asil: 'E.10', adet: 22 } }),
    }), EMIR, true)[0]!;
    expect([bolunmus.kaynak, bolunmus.paylar, bolunmus.S, bolunmus.C, bolunmus.parca, bolunmus.kaynakNedeni]).toEqual([
      null, [{ kaynak: 'ORN-T1 · Torna bir', adet: 22 }, { kaynak: 'ORN-T2 · Torna iki', adet: 22 }], 8, 13, 2, 'Bölünmüş adımın kaynakları Böl panelinde',
    ]);
  });

  it('T8 tek aday: makine ve kişi adımında kaynak ve parça nedeni', () => {
    const tek: KokpitEmri = { ...EMIR, adimlar: [{ id: 'E.10', ad: 'Torna', adaylar: ['T1'] }, { id: 'E.20', ad: 'Son kontrol', adaylar: ['kisi-4'] }] };
    const l = adimSatirlari(model(PLANLI), tek, true);
    expect(l.map((a) => [a.kaynakNedeni, a.bolNedeni])).toEqual([
      ['Tek makine var', 'Tek makine var; bölünecek yer yok'],
      ['Tek kişi var', 'Tek kişi var; bölünecek yer yok'],
    ]);
  });

  it('parça sayısı adet ve aday sayısının küçüğüyle sınırlı', () => {
    const uc: KokpitEmri = { ...EMIR, adimlar: [{ id: 'E.10', ad: 'Torna', adaylar: ['T1', 'T2', 'T3'] }] };
    expect(adimSatirlari(model(PLANLI), uc, true)[0]!.enCokParca).toBe(3);
    expect(adimSatirlari(model(PLANLI), { ...uc, adet: 2 }, true)[0]!.enCokParca).toBe(2);
    const tek = adimSatirlari(model(PLANLI), { ...uc, adet: 1 }, true)[0]!;
    expect([tek.enCokParca, tek.bolNedeni]).toEqual([1, 'Adedi bölmeye yetmiyor (en az 2)']);
  });

  it('plansız emir, biten adım ve yazamayan kişi: seçiciler kapalı ve nedeni', () => {
    const plansiz = adimSatirlari(model({}), { ...EMIR, durum: 'plansiz', bitis: null }, true)[0]!;
    expect([plansiz.durum, plansiz.kaynakNedeni, plansiz.bolNedeni]).toEqual(['plansiz', 'Önce emri yerleştirin', 'Önce emri yerleştirin']);
    // Plansız sayılan emrin eski yeri modelde kalmış olsa da seçilmez: taşıma yerleşmemiş emre yazılmaz.
    const eskiYerli = adimSatirlari(model(PLANLI), { ...EMIR, durum: 'plansiz', bitis: null }, true)[0]!;
    expect([eskiYerli.kaynakNedeni, eskiYerli.bolNedeni]).toEqual(['Önce emri yerleştirin', 'Önce emri yerleştirin']);
    const biten = adimSatirlari(model({ ...PLANLI, 'E.10': isi('E.10', 'T1', 4, 7, { bitti: true, basladi: true }) }), EMIR, true)[0]!;
    expect([biten.durum, biten.kaynakNedeni, biten.bolNedeni]).toEqual(['bitti', 'Biten adım', 'Bitmiş adım bölünmez']);
    const yetkisiz = adimSatirlari(model(PLANLI), EMIR, false);
    expect(yetkisiz.every((a) => a.kaynakNedeni === 'Planı yalnız yazabilen kişi değiştirir' && a.bolNedeni === a.kaynakNedeni)).toBe(true);
  });

  it('T5 kaynak başlangıcı: öncül adımın bitişinden sonra seçilen kaynaktaki ilk boşluk; öncülsüz adım şimdiden', () => {
    // kisi-5'te 12-15 dolu: Son kontrol öncülü Torna 12'de biter, kisi-5 15'te boşalır; kendi yeri (kisi-4) boşluk sayılır.
    const m = model({ ...PLANLI, 'X.10': isi('X.10', 'kisi-5', 12, 15) });
    expect(kaynakBaslangici(m, EMIR, 'E.20', 'kisi-5')).toBe(15);
    expect(kaynakBaslangici(m, EMIR, 'E.20', 'kisi-4')).toBe(12);
    expect(kaynakBaslangici(m, EMIR, 'E.10', 'T2')).toBe(8);
    expect(kaynakBaslangici(model({}), EMIR, 'E.10', 'T2')).toBeNull();
  });
});
