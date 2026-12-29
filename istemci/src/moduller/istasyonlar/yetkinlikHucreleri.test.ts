import { describe, expect, it, vi } from 'vitest';
import type { Istasyon, Makine } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { Yetkinlik } from './kisiSatirlari.ts';
import { gunCoz, istasyonHucresiKomutu, istasyonHucresiOku, listeHucresiKomutu, makineHucresiKomutu, type YetkinlikSatiri } from './yetkinlikHucreleri.ts';

const istasyon = { id: 10, kod: 'T-01', ad: 'Deneme' } as Istasyon;
const makine = { id: 21, kod: 'M-02', ad: 'Deneme', istasyonId: 10, aktif: true } as Makine;
const y: Yetkinlik = {
  kisiId: 5, istasyonIdleri: [10], makineIdleri: [], enCok: null, ayar: [],
  ayrintilar: [{ istasyonId: 10, verenKisiId: 1, verilme: null, gecerlilikBitis: '2027-12-31', dayanak: 'ORN', gecerli: true, duzey: null, gozetimle: false, surum: 6 }],
};
const usta = { id: 5, ad: 'Deneme Usta', y };
const yeni = { id: 7, ad: 'Deneme Yeni', y: undefined };

describe('yetkinlik hücreleri', () => {
  it('gunCoz yalnız takvimde olan gg.aa.yyyy gününü alır; boş süresizdir', () => {
    expect(['', ' 31.12.2027 ', '1/3/2028', '29.02.2028'].map(gunCoz)).toEqual([null, '2027-12-31', '2028-03-01', '2028-02-29']);
    expect(['29.02.2027', '31.02.2027', '00.01.2027', '12.13.2027', '2027-12-31', '31.12.27', 'yarın'].map(gunCoz)).toEqual(Array.from({ length: 7 }, () => undefined));
  });

  it('istasyon hücresi: olmayan boş, düzeyi girilmemiş "var" okunur; değişmeyen ve olmayanı kaldıran istek üretmez', () => {
    const komut = (kisi: typeof usta | typeof yeni, deger: string) => istasyonHucresiKomutu({ kisi, istasyon, makineler: [makine], deger, islendi: vi.fn() });
    expect([istasyonHucresiOku(undefined, 10), istasyonHucresiOku(y, 10)]).toEqual(['', 'var']);
    expect([komut(yeni, ''), komut(yeni, 'yok'), komut(usta, 'var')]).toEqual([null, null, null]);
    expect(komut(usta, '9')).toMatchObject({ tur: 'hata' });
    expect(komut(yeni, 'var')).toMatchObject({ govde: { degisiklikler: [{ kisiId: 7, istasyonId: 10, yetkin: true, duzey: null }] } });
    // Boşaltmak da "Yok" gibi kaldırır.
    expect(komut(usta, '')).toMatchObject({ govde: { degisiklikler: [{ kisiId: 5, istasyonId: 10, yetkin: false }] } });
  });

  it('makine hücresi: istasyonunda yetkin olmayana verilmez', () => {
    const komut = (kisi: typeof usta | typeof yeni, deger: string) => makineHucresiKomutu({ kisi, makine, deger, islendi: vi.fn() });
    expect(komut(yeni, 'var')).toMatchObject({ tur: 'hata', ileti: 'Önce makinenin istasyonunda yetkinlik verin.' });
    expect(komut(usta, 'yok')).toBeNull();
    expect(komut(usta, 'var')).toMatchObject({ yol: '/kisi-yetkinlikleri/toplu', govde: { makineler: [{ kisiId: 5, makineId: 21, yetkin: true }] } });
  });

  it('liste hücresi: değişmeyen gitmez, dayanak 300 karakteri aşamaz, düzey boşaltılabilir', () => {
    const r: YetkinlikSatiri = { k: 'calisma:5-10', kisiId: 5, ad: 'Deneme Usta', tur: 'Çalışma', hedefId: 10, kod: 'T-01', hedef: 'Deneme', duzey: 4, gozetimle: false, bitis: null, dayanak: 'ORN', gecerli: true, surum: 6 };
    const komut = (sutun: string, deger: string) => listeHucresiKomutu(r, sutun, deger, vi.fn());
    expect([komut('bitis', ''), komut('dayanak', ' ORN '), komut('duzey', '4')]).toEqual([null, null, null]);
    expect(komut('dayanak', 'x'.repeat(301))).toMatchObject({ tur: 'hata', ileti: 'Dayanak en çok 300 karakter olabilir.' });
    expect(komut('duzey', '')).toMatchObject({ govde: { gecerlilikBitis: null, dayanak: 'ORN', duzey: null, surum: 6 } });
    expect(komut('dayanak', '')).toMatchObject({ govde: { dayanak: null, duzey: 4 } });
  });
});
