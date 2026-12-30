import { describe, expect, it } from 'vitest';
import type { KmVerisi } from '../veri.ts';
import { olaylariKur } from '../uygunsuzluk/asama.ts';
import { donemOku, ozetHesapla, ozetSatirlari } from './ozet.ts';

const GUN = '2026-12-15';
const veri = (v: Partial<KmVerisi>): KmVerisi => ({ ncr: [], capa: [], vir: [], insp: [], lot: [], sup: [], dev: [], emir: [], frm: [], belge: [], tpl: [], ...v }) as unknown as KmVerisi;
const hesapla = (v: Partial<KmVerisi>, donem = '90') => { const x = veri(v); return ozetHesapla(x, olaylariKur(x), donemOku(donem), GUN); };

describe('Kalite özeti', () => {
  it('kayıt yokken oran null, sayılar sıfırdır', () => {
    expect(hesapla({})).toMatchObject({ acik: 0, karar: 0, geciken: 0, kabul: null, muayene: 0, hataTipleri: [], parcalar: [] });
  });

  it('kabul oranı yalnız sonuçlanan muayenedir: süren ölçüm, ilk parça ve dönem dışı sayılmaz', () => {
    const insp = [
      { _id: '1', tur: 'Final', tarih: '2026-12-01', sonuc: 'Kabul' }, { _id: '2', tur: 'Proses', tarih: '2026-12-02', sonuc: 'Ret' }, { _id: '3', tur: 'Giriş', tarih: '2026-12-02', sonuc: 'Kabul' },
      { _id: '4', tur: 'Final', tarih: '2026-12-03', sonuc: 'Devam ediyor' }, { _id: '5', tur: 'FAI', tarih: '2026-12-03', sonuc: 'Ret' }, { _id: '6', tur: 'Final', tarih: '2026-10-20', sonuc: 'Ret' },
    ];
    expect(hesapla({ insp }, '30')).toMatchObject({ kabul: 67, muayene: 3 });
    expect(hesapla({ insp }, '90')).toMatchObject({ kabul: 50, muayene: 4 });
  });

  it('dönem hata tipi ve parça dağılımını süzer, açık kayıt sayısını süzmez', () => {
    const ncr = [
      { _id: 'a', tarih: '2026-12-01', durum: 'Açık', hataTipi: 'Boyutsal', parcaNo: 'ORN-1', ciddiyet: 'Kritik' }, { _id: 'b', tarih: '2026-12-02', durum: 'Kapalı', hataTipi: 'Boyutsal', parcaNo: 'ORN-2', mrb: 'Hurda', kapanis: '2026-12-10' },
      { _id: 'c', tarih: '2026-05-02', durum: 'Açık', hataTipi: 'Yüzey', parcaNo: 'ORN-1' },
    ];
    const o = hesapla({ ncr }, '30');
    expect([o.acik, o.kritik, o.karar]).toEqual([2, 1, 2]);
    expect(o.hataTipleri).toEqual([{ etiket: 'Boyutsal', deger: 2 }]);
    expect(o.parcalar).toEqual([{ etiket: 'ORN-1', deger: 1 }, { etiket: 'ORN-2', deger: 1 }]);
    expect(o.acilanKapanan).toHaveLength(6);
    expect(o.acilanKapanan.at(-1)).toEqual({ etiket: 'Ara 26', birinci: 2, ikinci: 1 });
    const yil = hesapla({ ncr }, '365');
    expect(yil.acilanKapanan).toHaveLength(12);
    expect(yil.hataTipleri).toContainEqual({ etiket: 'Yüzey', deger: 1 });
  });

  it('arşivdeki muayene kabul oranına girmez', () => {
    const insp = [{ _id: '1', tur: 'Final', tarih: '2026-12-01', sonuc: 'Kabul' }, { _id: '2', tur: 'Final', tarih: '2026-12-02', sonuc: 'Ret', arsiv: true }];
    expect(hesapla({ insp } as unknown as Partial<KmVerisi>)).toMatchObject({ kabul: 100, muayene: 1 });
  });

  it('kapanış günü yazılı olmayan kapalı kayıt son yazılışının ayında kapanmıştır', () => {
    const ncr = [{ _id: 'a', tarih: '2026-09-02', durum: 'Kapalı', mrb: 'Hurda', _degisti: '2026-11-05T09:00:00+03:00' }];
    const o = hesapla({ ncr } as unknown as Partial<KmVerisi>);
    expect(o.acilanKapanan.map((x) => [x.etiket, x.birinci, x.ikinci]).filter((x) => x[1] !== 0 || x[2] !== 0)).toEqual([['Eyl 26', 1, 0], ['Kas 26', 0, 1]]);
  });

  it('yalnız DÖF olan olay hata tipi ve parça dağılımına girmez', () => {
    const o = hesapla({ capa: [{ _id: 'c', no: 'DOF-1', baslik: 'ORN sapma', acilis: '2026-12-01', durum: 'Açık' }] } as unknown as Partial<KmVerisi>);
    expect([o.acik, o.hataTipleri, o.parcalar]).toEqual([1, [], []]);
    expect(o.acilanKapanan.at(-1)?.birinci).toBe(1);
  });

  it('bilinmeyen dönem 90 gündür; CSV aynı sayıları taşır', () => {
    expect(donemOku('x').gun).toBe(90);
    const s = ozetSatirlari(hesapla({ ncr: [{ _id: 'a', tarih: '2026-12-01', durum: 'Açık', hataTipi: 'Boyutsal' }] }), donemOku(null));
    expect(s).toContainEqual(['Açık uygunsuzluk', 'Şu an', 1]);
    expect(s).toContainEqual(['Muayene kabul oranı (%)', 'Son 90 gün', null]);
    expect(s).toContainEqual(['Hata tipi, Son 90 gün', 'Boyutsal', 1]);
  });
});
