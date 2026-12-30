import { describe, expect, it } from 'vitest';
import type { BugunCevabi } from '#paylasilan/sozlesme/idari-isler.ts';
import { anaSayfaKaynaklari, idariKalemler, idariOlculer } from './pano-kaynaklari.tsx';

const sayilar = { acikTalep: 5, acilTalep: 2, bugunKapanan: 1, gecenKontrol: 1, yakinKontrol: 3, aracUyarisi: 1 };
const bugun = (s: Partial<typeof sayilar> = {}) => ({ sayilar: { ...sayilar, ...s } }) as unknown as BugunCevabi;

describe('idari işler rol panosu kaynakları (4594 D6)', () => {
  // Masaüstü kartı sayıyı `adet`ten okur, başlıktan çıkarmaz.
  it('başlıkta yazan sayı kaleme de yazılır (5699 K5)', () => {
    const kalemler = idariKalemler(bugun());
    expect(kalemler.length).toBeGreaterThan(0);
    expect(kalemler.map((k) => [k.anahtar, k.adet])).toEqual(kalemler.map((k) => [k.anahtar, Number(/\d+/.exec(k.baslik)?.[0])]));
  });
  it('süresi geçen kontrol gecikmiş, acil talep bugün, olağan talep acilden ayrı sayılır', () => {
    const k = idariKalemler(bugun());
    expect(k.map((x) => [x.anahtar, x.aciliyet])).toEqual([
      ['gecen-kontrol', 'gecikmis'], ['acil-talep', 'bugun'], ['acik-talep', 'hafta'], ['yakin-kontrol', 'hafta'], ['arac', 'hafta'],
    ]);
    expect(k[2]?.baslik).toBe('3 tesis talebi açık');
  });

  it('hepsi sıfırsa kalem yok', () => {
    expect(idariKalemler(bugun({ acikTalep: 0, acilTalep: 0, gecenKontrol: 0, yakinKontrol: 0, aracUyarisi: 0 }))).toEqual([]);
  });

  it('halkalar: açık talep, bugün kapanan, geçen ya da yaklaşan kontrol', () => {
    expect(idariOlculer(bugun()).map((o) => [o.anahtar, o.deger])).toEqual([['acik-talep', 5], ['bugun-kapanan', 1], ['kontrol', 4]]);
  });

  it('kaynaklar bugün ucunun yetkisini ister', () => {
    expect(anaSayfaKaynaklari.map((k) => k.islem)).toEqual(['idari-isler.oku', 'idari-isler.oku']);
  });
});
