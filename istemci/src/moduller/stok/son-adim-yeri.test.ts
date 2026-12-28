import { describe, expect, it } from 'vitest';
import type { IstasyonSepetiSatiri, SonAdimYeri, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { teslimEdilir } from './IstasyonSepetleri.tsx';
import { birakmaGeriAlinir, satirinYerleri, sonAdimMi, yerSecenegi } from './son-adim-yeri.ts';

// 5440: son adım listesi yalnız burada biten üründe açılır; bırakmayı yalnız süre içinde bırakan geri alır. Veriler uydurmadır.
const satir = (o: Partial<IstasyonSepetiSatiri> = {}) => ({ koken: 'uretim', sonraki: null, sonrakiYok: 'son-adim', miktar: '3.000', ...o }) as IstasyonSepetiSatiri;
const YERLER: SonAdimYeri[] = [{ konumId: 71, kod: 'SVK', ad: 'ORN Sevkiyat', tur: 'sevkiyat', yer: null }, { konumId: 72, kod: 'KABUL', ad: 'Mal kabul alanı', tur: 'raf', yer: null }];
const idler = (x: IstasyonSepetiSatiri) => satirinYerleri({ sonAdimYerleri: YERLER }, x).map((y) => y.konumId);

describe('5440 son adım yerleri', () => {
  it('geri verilen hammadde, işi atanmamış, fasona gidecek ve kararı bekleyen parça listeyi görmez; şartlı görür', () => {
    expect(idler(satir())).toEqual([71, 72]);
    expect(idler(satir({ kaliteDurumu: 'sartli' }))).toEqual([71, 72]);
    for (const o of [{ koken: 'teslim' }, { sonrakiYok: 'fason' }, { sonrakiYok: null }, { kaliteDurumu: 'karar_bekliyor' }, { kaliteDurumu: 'red' }] as Partial<IstasyonSepetiSatiri>[]) expect(sonAdimMi(satir(o)), JSON.stringify(o)).toBe(false);
  });
  it('depodaki parça yalnız sevkiyat alanına taşınır ve teslim bekleyen sayılmaz', () => {
    const depoda = satir({ depoda: { sevkiyatAlani: true } });
    expect(idler(depoda)).toEqual([71]);
    expect([teslimEdilir(satir()), teslimEdilir(depoda)]).toEqual([true, false]);
  });
  it('açılır listede de depo girişi "Mal kabul alanı" adıyla yazmaz', () => { expect(YERLER.map(yerSecenegi).join('|')).toMatch(/^ORN Sevkiyat.*\|Depo rafa koysun$/); });
  it('geri alma: süre içinde, istasyondan alana, itirazsız', () => {
    const simdi = Date.parse('2026-01-05T09:00:00Z');
    const t = { durum: 'teslim', okutarak: true, itiraz: null, itirazSonu: '2026-01-05T09:10:00Z', kaynak: { istasyonId: 4 }, hedef: { istasyonId: null } } as unknown as Teslim;
    expect(birakmaGeriAlinir(t, simdi)).toBe(true);
    for (const o of [{ itirazSonu: '2026-01-05T08:59:00Z' }, { itiraz: { neden: 'ORN' } }, { hedef: { istasyonId: 5 } }, { kaynak: { istasyonId: null } }, { okutarak: false }, { durum: 'yolda' }]) expect(birakmaGeriAlinir({ ...t, ...o } as unknown as Teslim, simdi), JSON.stringify(o)).toBe(false);
  });
});
