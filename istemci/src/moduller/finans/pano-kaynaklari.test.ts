import { describe, expect, it } from 'vitest';
import type { FinansOzetiCevabi } from '#paylasilan/sozlesme/finans.ts';
import { anaSayfaKaynaklari, finansKalemleri, finansOlculeri } from './pano-kaynaklari.tsx';

const OZET = {
  kurlar: [], gecikenTahsilat: { sayi: 2, tutarTl: '15400.50' }, yaklasanOdeme: { sayi: 3, tutarTl: '8200' }, yaklasanSiparis: { sayi: 0, tutarTl: null },
  portfoyCek: { sayi: 4, tutarTl: '1000' }, nakitTl: '1234567.89', alacakTl: '500400', borcTl: '250600', aylikKarTl: '0',
} as unknown as FinansOzetiCevabi;

describe('finans rol panosu kaynakları (4594 D5)', () => {
  it('vadesi geçen tahsilat gecikmiş, yaklaşan ödeme haftalık; tutar ayrıntıda', () => {
    const k = finansKalemleri(OZET);
    expect(k.map((x) => [x.anahtar, x.aciliyet])).toEqual([['geciken-tahsilat', 'gecikmis'], ['yaklasan-odeme', 'hafta']]);
    expect(k[0]?.ayrinti).toBe('Toplam 15.401 TL');
  });

  it('sayı sıfırsa kalem yok', () => {
    expect(finansKalemleri({ ...OZET, gecikenTahsilat: { sayi: 0, tutarTl: '0' }, yaklasanOdeme: { sayi: 0, tutarTl: '0' } })).toEqual([]);
  });

  it('halkada tutar bin TL; nakit kuru eksikse null, sıfır yazılmaz', () => {
    expect(finansOlculeri(OZET).map((o) => [o.anahtar, o.deger, o.birim])).toEqual([
      ['nakit', 1235, 'bin TL'], ['alacak', 500, 'bin TL'], ['borc', 251, 'bin TL'], ['portfoy-cek', 4, 'adet'],
    ]);
    expect(finansOlculeri({ ...OZET, nakitTl: null })[0]?.deger).toBeNull();
  });

  it('kaynaklar finans.oku ister (uç ve kartlarla aynı)', () => {
    expect(anaSayfaKaynaklari.map((k) => k.islem)).toEqual(['finans.oku', 'finans.oku']);
  });
});
