import { describe, expect, it } from 'vitest';
import type { PanelCevabi, StokOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { anaSayfaKaynaklari, dusukKalemi, eksikEmirKalemi, hareketOlcusu, istekKalemi, istekOlcusu, kritikOlcusu, sayimKalemi } from './pano-kaynaklari.tsx';

const ozet = (eksikEmir: number | null) => ({ eksikEmir }) as unknown as StokOzetiCevabi;
const OZET: StokOzetiCevabi = { acikIstek: 3, dusukStok: 2, sayimBekleyen: 4, eksikEmir: 1 };
const panel = (gunluk: PanelCevabi['gunluk']) => ({ kritik: 2, eksi: 1, gunluk }) as unknown as PanelCevabi;

describe('stok rol panosu kaynağı (4594 D2)', () => {
  // Masaüstü kartı sayıyı `adet`ten okur, başlıktan çıkarmaz.
  it('başlıkta yazan sayı kaleme de yazılır (5699 K5)', () => {
    const kalemler = [...eksikEmirKalemi(ozet(4)), ...istekKalemi(OZET), ...dusukKalemi(OZET), ...sayimKalemi(OZET)];
    expect(kalemler.length).toBeGreaterThan(0);
    expect(kalemler.map((k) => [k.anahtar, k.adet])).toEqual(kalemler.map((k) => [k.anahtar, Number(/\d+/.exec(k.baslik)?.[0])]));
  });
  it('malzemesi eksik emir sayısı emir listesine götüren tek kalemdir', () => {
    const [k] = eksikEmirKalemi(ozet(4));
    expect(k?.baslik).toBe('4 emrin malzemesi stokta yetmiyor');
    expect(k?.yol).toBe('/uretim-emirleri');
  });

  it('sıfır ya da yetkisiz (null) sayıda kalem yok', () => {
    expect(eksikEmirKalemi(ozet(0))).toEqual([]);
    expect(eksikEmirKalemi(ozet(null))).toEqual([]);
  });

  it('istek bugün, kritik stok ve sayım haftalık; null ya da sıfırda kalem yok', () => {
    expect([...istekKalemi(OZET), ...dusukKalemi(OZET), ...sayimKalemi(OZET)].map((k) => [k.anahtar, k.aciliyet]))
      .toEqual([['istek', 'bugun'], ['dusuk', 'hafta'], ['sayim', 'hafta']]);
    const bos: StokOzetiCevabi = { acikIstek: null, dusukStok: 0, sayimBekleyen: null, eksikEmir: null };
    expect([...istekKalemi(bos), ...dusukKalemi(bos), ...sayimKalemi(bos)]).toEqual([]);
  });

  it('kaynaklar eski kartların işlemiyle: istek stok.transfer, sayım stok.sayim', () => {
    const islem = (a: string) => anaSayfaKaynaklari.find((k) => k.anahtar === a)?.islem;
    expect([islem('stok-istek-is'), islem('stok-sayim-is'), islem('stok-dusuk-is')]).toEqual(['stok.transfer', 'stok.sayim', 'sayfa.stok']);
  });

  it('bugünkü hareket kaydı yoksa değer null, kıyas son kayıtlı gün; kritik ve eksi toplanır; istek sayısı null kalabilir', () => {
    const gunluk = [{ gun: '2026-12-15', giris: 2, cikis: 1 }, { gun: '2026-12-16', giris: 4, cikis: 3 }];
    const [h] = hareketOlcusu(panel(gunluk), '2026-12-17');
    expect(h?.deger).toBeNull();
    expect(h?.kiyas).toEqual({ etiket: '16.12', deger: 7, iyiYon: null });
    expect(h?.seri).toEqual([3, 7]);
    expect(hareketOlcusu(panel(gunluk), '2026-12-16')[0]?.deger).toBe(7);
    expect(kritikOlcusu(panel(gunluk))[0]?.deger).toBe(3);
    expect(istekOlcusu({ ...OZET, acikIstek: null })[0]?.deger).toBeNull();
  });

  it('istek halkası istek taşıyana (stok.transfer), kritik ve hareket stoğu okuyana', () => {
    const islem = (a: string) => anaSayfaKaynaklari.find((k) => k.anahtar === a)?.islem;
    expect([islem('stok-istek-olcu'), islem('stok-kritik-olcu'), islem('stok-hareket-olcu')]).toEqual(['stok.transfer', 'sayfa.stok', 'sayfa.stok']);
  });
});
