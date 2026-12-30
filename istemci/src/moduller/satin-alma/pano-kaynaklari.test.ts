import { describe, expect, it } from 'vitest';
import type { SatinAlmaOzetiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { akisSatirlari, anaSayfaKaynaklari, malKabulKalemi, onayKalemi, planlamaOnayiKalemi, satinAlmaKalemleri, tedarikOlculeri } from './pano-kaynaklari.tsx';

const BOS: SatinAlmaOzetiCevabi = {
  onayBekleyen: null, acikTalep: null, teslimBekleyenSatir: null, acikSiparis: null, acikSiparisTutari: null, gecikenTeslim: null,
  buHaftaGelecekTeslim: null, siparisVerilecek: null, kararVerilecek: null, ihtiyaciGecen: null, gecikenEnEskiGun: null, ihtiyaciGecenEnEskiGun: null,
};
const DOLU: SatinAlmaOzetiCevabi = {
  ...BOS, onayBekleyen: 2, acikTalep: 7, teslimBekleyenSatir: 5, acikSiparis: 4, gecikenTeslim: 1, buHaftaGelecekTeslim: 3, siparisVerilecek: 2,
  kararVerilecek: 1, ihtiyaciGecen: 2, gecikenEnEskiGun: 6, ihtiyaciGecenEnEskiGun: 3,
};

describe('satın alma rol panosu kaynakları (4594 D3)', () => {
  // Masaüstü kartı sayıyı `adet`ten okur, başlıktan çıkarmaz.
  it('başlıkta yazan sayı kaleme de yazılır (5699 K5)', () => {
    const kalemler = [...satinAlmaKalemleri(DOLU), ...onayKalemi(DOLU), ...malKabulKalemi(DOLU)];
    expect(kalemler.length).toBeGreaterThan(0);
    expect(kalemler.map((k) => [k.anahtar, k.adet])).toEqual(kalemler.map((k) => [k.anahtar, Number(/\d+/.exec(k.baslik)?.[0])]));
  });
  it('geciken teslim ve ihtiyacı geçen talep gecikmiş, karar ve sipariş bugün, bu hafta gelecekler haftalık', () => {
    const k = satinAlmaKalemleri(DOLU);
    expect(k.map((x) => [x.anahtar, x.aciliyet])).toEqual([
      ['geciken-teslim', 'gecikmis'], ['ihtiyaci-gecen', 'gecikmis'], ['karar', 'bugun'], ['siparis', 'bugun'], ['bu-hafta', 'hafta'],
    ]);
    expect(k[0]?.ayrinti).toBe('En eskisi 6 gündür bekliyor');
  });

  it('yetkisiz (null) ya da sıfır sayı kalem yazmaz', () => {
    expect(satinAlmaKalemleri(BOS)).toEqual([]);
    expect(satinAlmaKalemleri({ ...BOS, gecikenTeslim: 0 })).toEqual([]);
    expect(onayKalemi(BOS)).toEqual([]);
    expect(malKabulKalemi(BOS)).toEqual([]);
  });

  it('onay başkasını bekletir ve Onaylar sayfasına; mal kabul depoyu stok mal kabule götürür', () => {
    expect(onayKalemi(DOLU).map((x) => [x.aciliyet, x.yol])).toEqual([['bekliyor', '/satin-alma/onaylar']]);
    expect(malKabulKalemi(DOLU).map((x) => x.yol)).toEqual(['/stok/mal-kabul']);
  });

  it('5450: 1. onay bekleyen sayısı yalnız geldiğinde kalem yazar ve onay bekleyen taleplere götürür', () => {
    expect([planlamaOnayiKalemi(BOS), planlamaOnayiKalemi({ ...BOS, planlamaBekleyen: null }), planlamaOnayiKalemi({ ...BOS, planlamaBekleyen: 0 })]).toEqual([[], [], []]);
    expect(planlamaOnayiKalemi({ ...BOS, planlamaBekleyen: 3 }).map((x) => [x.baslik, x.aciliyet, x.yol, x.adet]))
      .toEqual([['3 satın alma talebi 1. onayınızı bekliyor', 'bekliyor', '/satin-alma/talepler?durum=talep-onayi', 3]]);
    expect(anaSayfaKaynaklari.find((k) => k.anahtar === 'satin-alma-planlama-onayi-is')?.islem).toBe('satin-alma.planlama-onayi');
  });

  it('halkalar görülemeyen sayıyı boş bırakır; akış görülemeyen adımı yazmaz', () => {
    expect(tedarikOlculeri(BOS).map((o) => o.deger)).toEqual([null, null, null]);
    expect(tedarikOlculeri(DOLU).map((o) => o.deger)).toEqual([7, 4, 5]);
    expect(akisSatirlari({ ...BOS, acikTalep: 3 }).map((s) => s.etiket)).toEqual(['Açık talep']);
  });

  it('kaynakların işlemleri eski kartlarınki: onay satin-alma.onayla, mal kabul stok.giris', () => {
    const islem = (a: string) => anaSayfaKaynaklari.find((k) => k.anahtar === a)?.islem;
    expect([islem('satin-alma-onay-is'), islem('satin-alma-mal-kabul-is'), islem('satin-alma-is')]).toEqual(['satin-alma.onayla', 'stok.giris', 'satin-alma.yaz']);
  });
});
