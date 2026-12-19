import { describe, expect, test } from 'vitest';
import { alternatifEksigi, type AlternatifBag } from './alternatif.tsx';
import { BOS_KOSUL, kosulDurumu, kosulEksigi, kosulOzeti, kosulYazimi } from './kosullar.tsx';

// 4280 D3 (M1 a, M2 b): koşul durumu ve yazımı (saf). Ekran testleri 4629 D3'te alternatifler/alternatif-kosullari.test.tsx'e taşındı.
const KOSULSUZ = { kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null };

describe('Alternatif koşulları (saf)', () => {
  test('okunan koşul sihirbaz durumuna ve geri yazıma döner; Hepsinde seçilen tür yazılmaz', () => {
    const okuma = {
      kosullar: [
        { tur: 'mamul' as const, mamulNo: 9, firmaId: null, operasyon: null, ad: 'ORN-MM-0009' },
        { tur: 'musteri' as const, mamulNo: null, firmaId: 31, operasyon: null, ad: 'ORN Musteri A' },
        { tur: 'operasyon' as const, mamulNo: null, firmaId: null, operasyon: 'Kaba tornalama', ad: 'Kaba tornalama' },
      ],
      ekIslem: 'ORN ek', onayGerekir: true, bitis: '2027-01-31', miktarSiniri: 500,
    };
    const d = kosulDurumu(okuma);
    expect(d).toMatchObject({ mamulKip: 'bunlar', musteriKip: 'bunlar', adimKip: 'bunlar', sureKip: 'sinirli', miktar: '500' });
    expect(kosulYazimi(d)).toEqual({ ...okuma, kosullar: okuma.kosullar.map(({ ad: _ad, ...k }) => k) });
    expect(kosulYazimi({ ...d, musteriKip: 'hepsi', sureKip: 'suresiz' })).toMatchObject({ bitis: null, miktarSiniri: null });
    expect(kosulYazimi({ ...d, musteriKip: 'hepsi' }).kosullar.map((k) => k.tur)).toEqual(['mamul', 'operasyon']);
    expect(kosulYazimi({ ...d, mamulKip: 'hepsi' }).kosullar.map((k) => k.tur)).toEqual(['musteri', 'operasyon']);
    expect(kosulDurumu({ ...KOSULSUZ, miktarSiniri: 200 })).toMatchObject({ sureKip: 'sinirli', bitis: '', miktar: '200' });
    expect(kosulYazimi({ ...BOS_KOSUL, ekIslem: '  ' })).toEqual({ kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null });
    expect(kosulDurumu(KOSULSUZ)).toEqual(BOS_KOSUL);
    expect(kosulOzeti(d)).toEqual(['yalnız ORN-MM-0009', 'müşteri ORN Musteri A', 'adım Kaba tornalama', 'ek işlem: ORN ek', 'müşteri onayıyla', '31.01.2027 tarihine kadar', 'en çok 500 kg']);
  });

  test('boş "Yalnız bunlarda", sınırsız "sınırlı" ve sıfır miktar ileri geçmez', () => {
    expect(kosulEksigi({ ...BOS_KOSUL, mamulKip: 'bunlar' })).toBe('Yalnız bunlarda seçilen mamul listesi boş.');
    expect(kosulEksigi({ ...BOS_KOSUL, mamulKip: 'bunlar', mamuller: [{ no: 9, ad: 'ORN-MM-0009' }] })).toBeNull();
    expect(kosulEksigi({ ...BOS_KOSUL, musteriKip: 'bunlar' })).toBe('Yalnız bunlarda seçilen müşteri listesi boş.');
    expect(kosulEksigi({ ...BOS_KOSUL, sureKip: 'sinirli' })).toBe('Sınırlı geçerlilikte bitiş tarihi ya da toplam miktar girin.');
    expect(kosulEksigi({ ...BOS_KOSUL, sureKip: 'sinirli', miktar: '0' })).toBe('Toplam miktar sıfırdan büyük bir sayı olmalı.');
    expect(kosulEksigi({ ...BOS_KOSUL, sureKip: 'sinirli', bitis: '2027-01-31' })).toBeNull();
    const bag: AlternatifBag = {
      anaKimlik: 'mornek1', anaKod: 'ORN-HM-0001', anaNo: 1, ad: '', tur: 'tam', yerler: ['talep'],
      kipler: { kalite: { kip: 'ayni', degerler: [], alt: '', ust: '' } }, kosul: { ...BOS_KOSUL, adimKip: 'bunlar' },
    };
    expect(alternatifEksigi(bag)).toBe('Yalnız bu adımlarda seçilen üretim adımı listesi boş.');
    expect(alternatifEksigi({ ...bag, kosul: undefined })).toBeNull();
  });
});
