import { describe, expect, it } from 'vitest';
import type { HazirlikCevabi, HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { KokpitIsi } from './kurallar.ts';
import { emirHazirligi, hazirlikRozeti, hazirliksizOzeti, isHazirligi, rozetYazisi, uretimEmriKimligi } from './hazirlik.ts';

// Saatler planın ekseninde. Uydurma emirler (ORN- veri); hazırlık cevabı yalnız madde hâlleriyle kurulur.
type Hal = HazirlikCevabi['maddeler'][number]['durum'];
const cevap = (h: Partial<Record<HazirlikMaddesi, Hal>>): HazirlikCevabi => ({
  maddeler: Object.entries(h).map(([madde, durum]) => ({ madde: madde as HazirlikMaddesi, durum: durum!, muafTutulur: false, isEmriDuzeyi: false })),
  muafiyetler: [], isEmirleri: [],
});
const is = (o: Partial<KokpitIsi> = {}): KokpitIsi => ({ id: '11.10', job: '11', ad: 'Torna', m: 'ORN-T1', S: 10, C: 12, basladi: false, fason: false, kilitli: false, sira: 0, ...o });
// Tezgâh her gün 8-16 açık (gün 24 saat): ertesi gün 32-40.
const W = [[8, 16], [32, 40], [56, 64]] as const;

describe('4236 K2 hazırlık rozeti', () => {
  it('yalnız eksik madde sayılır; durduran önce, tür durdurana göre', () => {
    const r = hazirlikRozeti(cevap({ malzeme: 'eksik', cnc: 'eksik', cizim: 'tamam', aparat: 'muaf', rota: 'gerekmez', yayin: 'bilinmiyor' }))!;
    expect(r.tur).toBe('durduran');
    expect(r.eksikler.map((x) => x.madde)).toEqual(['cnc', 'malzeme']);
    expect([r.durduran, r.uyari]).toEqual([1, 1]);
    expect(rozetYazisi(r)).toBe('1 durduran eksik, 1 uyarı');
    const u = hazirlikRozeti(cevap({ malzeme: 'eksik', cnc: 'tamam' }))!;
    expect(u.tur).toBe('uyaran');
    expect(rozetYazisi(u)).toBe('1 uyarı (iş uyarıyla başlar)');
    expect(hazirlikRozeti(cevap({ cnc: 'tamam', malzeme: 'muaf' }))).toBeNull();
    expect(hazirlikRozeti(undefined)).toBeNull();
    // 4960: durdurup durdurmadığını Ayarlar'daki etki söyler.
    const c = cevap({ cnc: 'eksik', malzeme: 'eksik' });
    expect(hazirlikRozeti({ ...c, maddeler: c.maddeler.map((m) => ({ ...m, etki: m.madde === 'malzeme' ? 'durdur' as const : 'gec' as const })) }))
      .toMatchObject({ tur: 'durduran', durduran: 1, uyari: 1, eksikler: [{ madde: 'malzeme', durdurur: true }, { madde: 'cnc', durdurur: false }] });
  });
  it('plan siparişinin kimliği üretim emri kimliğidir; ek atılır', () => {
    expect(uretimEmriKimligi('11')).toBe(11);
    expect(uretimEmriKimligi('11-Y1')).toBe(11);
    expect(uretimEmriKimligi('11/2')).toBe(11);
    expect(uretimEmriKimligi('ORN-11')).toBeNull();
    expect(uretimEmriKimligi('0')).toBeNull();
  });
  it('başlamış ve bitmiş işte rozet yok; harita yoksa (okunamadı) rozet yok', () => {
    const h = new Map([[11, cevap({ cnc: 'eksik' })]]);
    expect(isHazirligi(h, is())?.tur).toBe('durduran');
    expect(isHazirligi(h, is({ basladi: true }))).toBeNull();
    expect(isHazirligi(h, is({ bitti: true }))).toBeNull();
    expect(isHazirligi(null, is())).toBeNull();
    expect(isHazirligi(h, is({ job: '12' }))).toBeNull();
  });
  it('emir kartı emrin başlamamış adımına bakar', () => {
    const h = new Map([[11, cevap({ cnc: 'eksik' })]]);
    expect(emirHazirligi(h, { isler: { a: is({ id: 'a', basladi: true }), b: is({ id: 'b' }) } }, '11')?.tur).toBe('durduran');
    expect(emirHazirligi(h, { isler: { a: is({ id: 'a', basladi: true }) } }, '11')).toBeNull();
  });
  it('üst rozet: yalnız durduran eksik ve 24 açık saat içinde başlayacak iş; kapalı saat sayılmaz', () => {
    const h = new Map([[11, cevap({ cnc: 'eksik' })], [12, cevap({ malzeme: 'eksik' })], [13, cevap({ yayin: 'eksik' })], [14, cevap({ cizim: 'eksik' })]]);
    const isler = {
      // Ertesi gün 34'te: duvar saati 26 sa, açık saat 6 (bugün 10-16) + 2 = 8 → sayılır.
      a: is({ id: 'a', job: '11', S: 34, C: 36, adim: '11.10' }),
      // Yalnız uyarı: sayılmaz.
      b: is({ id: 'b', job: '12', S: 11, C: 12 }),
      // Üçüncü gün 63'te: açık saat 6 + 8 + 7 = 21 → sayılır; 84'te 21 + 4 = 25 → sayılmaz.
      c: is({ id: 'c', job: '13', S: 63, C: 64 }),
      d: is({ id: 'd', job: '14', S: 84, C: 85 }),
      // Aynı adımın ikinci payı tek iş sayılır.
      e: is({ id: 'e', job: '11', S: 35, C: 36, adim: '11.10' }),
    };
    const o = hazirliksizOzeti({ simdi: 10, acik: { 'ORN-T1': [...W, [80, 88]] }, isler }, h);
    expect(o.isler.sort()).toEqual(['11.10', 'c']);
    expect([...o.emirler].sort()).toEqual(['11', '13']);
    expect(hazirliksizOzeti({ simdi: 10, acik: {}, isler }, null).isler).toEqual([]);
  });
});
