import { describe, expect, test } from 'vitest';
import { ORNEK_AYAR, ornekKayit } from '../ornek-veri.ts';
import type { KartKaydi } from '../tipler.ts';
import { ortamKur } from '../veri.ts';
import { malzemeYetkisi } from '../yetki.ts';
import { cekirdek, foyVerisi, kuralBaglami, newDraft, type KuralBaglami } from './index.ts';
import { tedarikOku, tedarikSecenekleri, tedarikSecimi, tedarikTipleri, tedarikYaz } from './tedarik-tipi.ts';

function baglam(): KuralBaglami {
  const ortam = ortamKur(ORNEK_AYAR);
  return kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
}
function kart(b: KuralBaglami, tur: string, tedarik: unknown): KartKaydi {
  if (tur === 'hammadde') return { ...ornekKayit('k1', 'HM-ORN-1', 'ORN çubuk'), g: { tedarik } } as unknown as KartKaydi;
  const d = newDraft(b) as KartKaydi;
  return { ...d, id: 'k1', tur, g: { ad: 'ORN parça', ...(tur === 'sarf' ? { kat: 'asindirici', tur: 'Kesme diski' } : { tip: 'Tornalanmış parça' }), tedarik } } as unknown as KartKaydi;
}

describe('5459 tedarik tipi', () => {
  test('"Müşteri malzemesi" dört türde de vardır; hammadde ve sarf atölyede üretilmez; öteki türlerde alan yoktur', () => {
    for (const t of ['hammadde', 'sarf']) expect(tedarikTipleri(t)).toEqual(['Satın alma', 'Müşteri malzemesi']);
    for (const t of ['yarimamul', 'mamul']) expect(tedarikTipleri(t)).toEqual(['Üretim', 'Fason üretim', 'Satın alma', 'Müşteri malzemesi']);
    for (const t of ['hizmet', 'demirbas', 'ticari_mal', null]) expect(tedarikTipleri(t)).toEqual([]);
  });

  test('eski kartın tek metni tek seçim okunur; listede olmayan kayıtlı değer seçeneklerde durur', () => {
    expect([undefined, null, '', 'Üretim', ['Üretim', 'Satın alma']].map(tedarikSecimi)).toEqual([[], [], [], ['Üretim'], ['Üretim', 'Satın alma']]);
    expect(tedarikSecenekleri('sarf', 'Stoklu')).toEqual(['Satın alma', 'Müşteri malzemesi', 'Stoklu']);
  });

  test('seçip vazgeçmek kartı değiştirmez: kayıtlı seçime dönülünce kayıtlı değer, boşalınca alan yok', () => {
    expect(tedarikYaz(['Üretim'], 'Üretim')).toBe('Üretim');
    expect(tedarikYaz(['Satın alma', 'Üretim'], ['Üretim', 'Satın alma'])).toEqual(['Üretim', 'Satın alma']);
    expect(tedarikYaz([], undefined)).toBeUndefined();
    expect(tedarikYaz([], [])).toEqual([]);
    expect(tedarikYaz([], 'Üretim')).toBeUndefined();
    expect(tedarikYaz(['Üretim', 'Satın alma'], 'Üretim')).toEqual(['Üretim', 'Satın alma']);
  });

  test('sarfta tedarik tipi kartı ayırmaz: seçimi farklı ikinci kart aynı malzeme uyarısı verir', () => {
    const b = baglam();
    const m = cekirdek(b);
    const eski = kart(b, 'sarf', undefined);
    for (const [t, sahip] of [[undefined], [[]], [['Satın alma']], [['Satın alma', 'Müşteri malzemesi']], [['Müşteri malzemesi'], { sahipId: 7, sahipNedeni: 'ORN neden' }]] as const) {
      const k = kart(b, 'sarf', t);
      const yeni = { ...k, id: 'k2', g: { ...(k as { g: object }).g, ...sahip } };
      expect(m.benzerKartlar(yeni as never, [eski] as never)).toMatchObject([{ seviye: 'ayni', neden: 'Aynı kategori ve özellikler' }]);
      expect(m.kartAnahtari(yeni as never)).toBe(m.kartAnahtari(eski as never));
    }
  });

  test('Excel hücresi: büyük küçük harf farkı listedeki değere çekilir, aynı seçim kartın kendi değerini korur, tanınmayan değer söylenir', () => {
    expect(tedarikOku(['satın alma', 'MÜŞTERİ MALZEMESİ'], 'mamul', undefined)).toEqual({ deger: ['Satın alma', 'Müşteri malzemesi'], listedeYok: [] });
    expect(tedarikOku(['Üretim'], 'mamul', 'Üretim').deger).toBe('Üretim');
    expect(tedarikOku([], 'mamul', ['Üretim'])).toEqual({ deger: undefined, listedeYok: [] });
    expect(tedarikOku(['Üretim', 'Kiralık'], 'hammadde', undefined).listedeYok).toEqual(['Üretim', 'Kiralık']);
  });

  test.each(['hammadde', 'sarf', 'yarimamul', 'mamul'] as const)('%s: kart bilgisinde ve karşılaştırmada seçimler birlikte yazar; seçilmemişse satır yoktur', (tur) => {
    const b = baglam();
    const satir = (t: unknown) => foyVerisi(kart(b, tur, t), b).bolumler.flatMap((x) => x.satirlar).find((x) => x.ad === 'Tedarik tipi')?.deger;
    expect(satir(['Satın alma', 'Müşteri malzemesi'])).toBe('Satın alma, Müşteri malzemesi');
    expect(satir('Satın alma')).toBe('Satın alma');
    expect([satir(undefined), satir([])]).toEqual([undefined, undefined]);
    const duz = cekirdek(b).flatItem(kart(b, tur, ['Satın alma', 'Müşteri malzemesi']) as never) as [string, string, string][];
    expect(duz.find((x) => x[1] === 'Tedarik tipi')?.[2]).toBe('Satın alma, Müşteri malzemesi');
  });

  test.each(['hammadde', 'sarf', 'yarimamul', 'mamul'] as const)('%s: Excel gidiş dönüşü çoklu seçimi ve eski tek metni bozmaz', (tur) => {
    const b = baglam();
    const m = cekirdek(b);
    for (const t of [['Satın alma', 'Müşteri malzemesi'], 'Satın alma']) {
      const x = kart(b, tur, t);
      const r = m.xlSatir(x as never, tur);
      expect(r['g.tedarik']).toBe(Array.isArray(t) ? 'Satın alma, Müşteri malzemesi' : t);
      const s = m.xlSatirdanKart(tur, r, x as never) as unknown as { hatalar: string[]; uyarilar: string[]; kayit: KartKaydi };
      expect(s.hatalar).toEqual([]);
      expect(s.kayit.g['tedarik']).toEqual(t);
    }
    const bos = kart(b, tur, undefined);
    const yeni = m.xlSatirdanKart(tur, { ...m.xlSatir(bos as never, tur), 'g.tedarik': 'Satın alma, Kiralık' }, bos as never) as unknown as { uyarilar: string[] };
    expect(yeni.uyarilar).toContain('Listede olmayan tedarik tipi: Kiralık');
  });
});
