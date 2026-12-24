import { describe, expect, it } from 'vitest';
import type { IleriListesi, TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import type { Komut } from './komut.ts';
import { aralikHatasi, ayMetni, bekleyenleriBul, duzeltmeSatirlari, ileriHatasi, komutunSatirlari, satirMetni, sonrakiPazartesi, taslagaUygula } from './taslak.ts';

const T: TakvimCevabi = {
  vardiyalar: [
    { id: 1, ad: 'Gündüz', baslangic: '08:00', bitis: '16:00', aktif: true, surum: 4, molalar: [], netDakika: 480 },
    { id: 2, ad: 'Akşam', baslangic: '16:00', bitis: '00:00', aktif: true, surum: 1, molalar: [], netDakika: 480 },
  ],
  matris: [{ isMerkeziId: 10, gun: 1, vardiyaId: 1 }, { isMerkeziId: 10, gun: 2, vardiyaId: 1 }, { isMerkeziId: 12, gun: 1, vardiyaId: 1 }],
  gunler: [],
  isMerkezleri: [10, 11, 12].map((id) => ({ id, kod: `IM-${String(id)}`, ad: `Deneme ${String(id)}`, aktif: id !== 12, haftalikDakika: 0 })),
  kadro: [], kisiVardiyalari: [{ kisiId: 7, vardiyaId: 1 }], bugun: '2026-10-10',
  vardiyaGunleri: [{ vardiyaId: 1, gun: 1 }], departmanVardiyalari: [{ departmanNo: 5, vardiyaId: 1 }], varsayilanVardiyaId: null,
};
const satirlar = (...k: Komut[]) => duzeltmeSatirlari(T, k.reduce(taslagaUygula, T));
const matris = (hedefId: number, gun: number, ...deger: number[]) => ({ tur: 'matris', hedefId, gun, deger });

describe('4931: geçmiş düzeltmesinin taslağı', () => {
  it('ekranın her düzen komutu yalnız değişen kaydı satır yapar', () => {
    const { id: _id, netDakika: _n, ...gunduz } = T.vardiyalar[0]!;
    const beklenen: [Komut, unknown[]][] = [
      [{ yol: '/vardiya-matrisi/degistir', govde: { isMerkeziId: 10, gun: 1, vardiyaId: 2, acik: true } }, [matris(10, 1, 1, 2)]],
      [{ yol: '/vardiya-matrisi/degistir', govde: { isMerkeziId: 10, gun: 1, vardiyaId: 1, acik: false } }, [matris(10, 1)]],
      [{ yol: '/vardiya-matrisi/toplu-yaz', govde: { isMerkeziIdleri: [10, 11], gunler: [1, 2], vardiyaIdleri: [1], kip: 'ekle' } }, [matris(11, 1, 1), matris(11, 2, 1)]],
      [{ yol: '/vardiya-matrisi/toplu-yaz', govde: { isMerkeziIdleri: [10, 11], gunler: [1], vardiyaIdleri: [1], kip: 'kaldir' } }, [matris(10, 1)]],
      [{ yol: '/vardiya-matrisi/toplu-yaz', govde: { isMerkeziIdleri: [10], gunler: [2, 3], vardiyaIdleri: [2], kip: 'ayarla' } }, [matris(10, 2, 2), matris(10, 3, 2)]],
      [{ yol: '/vardiya-matrisi/kopyala', govde: { kaynakIsMerkeziId: 11, hedefIsMerkeziIdleri: [10] } }, [matris(10, 1), matris(10, 2)]],
      // Pasif iş merkezinin (12) haftası değişmez.
      [{ yol: '/vardiya-matrisi/hafta-uygula', govde: { kaynakIsMerkeziId: 11 } }, [matris(10, 1), matris(10, 2)]],
      [{ yol: '/vardiyalar/1/guncelle', govde: { ...gunduz, bitis: '17:00' } }, [{ tur: 'vardiya', hedefId: 1, deger: { baslangic: '08:00', bitis: '17:00', aktif: true, molalar: [] } }]],
      [{ yol: '/vardiyalar/1/guncelle', govde: { ...gunduz, molalar: [{ baslangic: '12:00', bitis: '12:30' }] } },
        [{ tur: 'vardiya', hedefId: 1, deger: { baslangic: '08:00', bitis: '16:00', aktif: true, molalar: [{ baslangic: '12:00', bitis: '12:30' }] } }]],
      [{ yol: '/vardiya-gunleri/degistir', govde: { vardiyaId: 1, gunler: [2] } }, [{ tur: 'vardiya-gunu', hedefId: 1, gun: 1, deger: false }, { tur: 'vardiya-gunu', hedefId: 1, gun: 2, deger: true }]],
      [{ yol: '/kisi-vardiyalari/7/belirle', govde: { vardiyaId: null } }, [{ tur: 'kisi', hedefId: 7, deger: null }]],
      [{ yol: '/kisi-vardiyalari/8/belirle', govde: { vardiyaId: 2 } }, [{ tur: 'kisi', hedefId: 8, deger: 2 }]],
      [{ yol: '/departman-vardiyalari/5/belirle', govde: { vardiyaId: 2 } }, [{ tur: 'departman', hedefId: 5, deger: 2 }]],
      [{ yol: '/vardiya-varsayilani/belirle', govde: { vardiyaId: 1 } }, [{ tur: 'varsayilan', deger: 1 }]],
    ];
    for (const [k, b] of beklenen) expect(satirlar(k), k.yol).toEqual(b);
  });

  it('geri çevrilen değişiklik satır bırakmaz; karşılığı olmayan komut sessizce kaybolmaz', () => {
    const h = { isMerkeziId: 10, gun: 1, vardiyaId: 1 };
    expect(satirlar({ yol: '/vardiya-matrisi/degistir', govde: { ...h, acik: false } }, { yol: '/vardiya-matrisi/degistir', govde: { ...h, acik: true } })).toEqual([]);
    expect(() => satirlar({ yol: '/vardiyalar', govde: {} })).toThrow('/vardiyalar');
    expect(() => satirlar({ yol: '/takvim-gunleri/temizle' })).toThrow();
  });

  it('satır, ay ve aralık metinleri', () => {
    expect(satirMetni({ tur: 'matris', hedefId: 10, gun: 5, deger: [1, 9] }, 'Deneme', T.vardiyalar)).toBe('Deneme, Cum: Gündüz, silinmiş vardiya');
    expect(satirMetni({ tur: 'kisi', hedefId: 7, deger: null }, null, T.vardiyalar)).toBe('Silinmiş kayıt: vardiya seçilmedi');
    expect(ayMetni('2026-02')).toBe('Şubat 2026');
    expect([
      aralikHatasi('2026-10-09', '2026-10-09', T.bugun), aralikHatasi('2026-10-01', null, T.bugun),
    ]).toEqual([null, null]);
    for (const [ilk, son] of [['2026-10-10', null], ['2026-10-01', '2026-10-10'], ['2026-10-05', '2026-10-04']] as const) expect(aralikHatasi(ilk, son, T.bugun)).not.toBeNull();
  });
});

describe('4931: ileri tarihli değişiklik', () => {
  it('önerilen ilk gün her zaman bugünden sonraki pazartesidir', () => {
    // 12.10.2026 pazartesidir.
    expect(['2026-10-10', '2026-10-11', '2026-10-12', '2026-10-13', '2026-12-31'].map(sonrakiPazartesi)).toEqual(['2026-10-12', '2026-10-12', '2026-10-19', '2026-10-19', '2027-01-04']);
  });
  it('ilk gün yarından bir yıl sonrasına kadardır', () => {
    expect(['2026-10-09', '2026-10-10', '2026-10-11', '2027-10-11', '2027-10-12'].map((g) => ileriHatasi(g, '2026-10-10') === null)).toEqual([false, false, true, true, false]);
  });
  it('bekleyen kayıt aynı hedefte aranır: aynı günden başlayanın yerine geçilir, sonraki gününde geçerli olur', () => {
    const satir = matris(10, 1, 2) as IleriListesi['degisiklikler'][number]['satirlar'][number]['satir'];
    const kayit = (ilkGun: string, ek: Partial<IleriListesi['degisiklikler'][number]['satirlar'][number]> = {}, durum: 'bekliyor' | 'islenemedi' = 'bekliyor'): IleriListesi['degisiklikler'][number] => (
      { ilkGun, yazan: null, yazildi: '2026-10-10T08:00:00Z', durum, iptalEdilebilir: true, satirlar: [{ id: 1, surum: 1, satir, hedefAd: null, uygulanir: true, ...ek }] });
    const l = { degisiklikler: [kayit('2026-10-12'), kayit('2026-10-26'), kayit('2026-10-26'), kayit('2026-10-19'), kayit('2026-11-02', { uygulanir: false }), kayit('2026-11-03', { satir: null }), kayit('2026-11-04', {}, 'islenemedi')] };
    const bul = (hedefId: number, gun: number, ilkGun: string) => bekleyenleriBul(l, [{ tur: 'matris', hedefId, gun, deger: [] }], ilkGun);
    expect(bul(10, 1, '2026-10-19')).toEqual({ yerine: 1, sonraki: ['2026-10-26'] });
    expect(bul(10, 1, '2026-10-10')).toEqual({ yerine: 0, sonraki: ['2026-10-12', '2026-10-19', '2026-10-26'] });
    expect([bul(10, 2, '2026-10-10'), bul(11, 1, '2026-10-10'), bekleyenleriBul(undefined, [], '2026-10-10')]).toEqual(Array(3).fill({ yerine: 0, sonraki: [] }));
  });
  it('bugünkü komutun değiştirdiği kayıtlar bulunur; yeni vardiya ve kapalı gün düzen satırı değildir', () => {
    expect(komutunSatirlari(T, { yol: '/kisi-vardiyalari/7/belirle', govde: { vardiyaId: 2 } })).toEqual([{ tur: 'kisi', hedefId: 7, deger: 2 }]);
    for (const yol of ['/vardiyalar', '/takvim-gunleri', '/takvim-gunleri/temizle', '/takvim-gunleri/2026-10-29/kaldir']) expect(komutunSatirlari(T, { yol })).toEqual([]);
  });
});
