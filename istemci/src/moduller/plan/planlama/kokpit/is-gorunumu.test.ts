import { describe, expect, it } from 'vitest';
import { derle, girdiKur, planOku, plandanBitenler } from '../motor/kurallar.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { ACILIS_ARALIGI, acikSaat, aralikCoz, cizgiler, isSatirlari, pencereBasi, penceredekiler, tezgahSatirlari, YAKIN_SAAT, YUK_SAATI, type IsSatiri } from './is-gorunumu.ts';
import { modelKur, type KokpitIsi, type KokpitModeli } from './kurallar.ts';
import { siraKartlari } from './yerlestirme.ts';

// Örnek çalışma uydurmadır: ORN-2 (geç; 2.20 süren iş, 2.30 fason, 2.40 sırada) ve ORN-3 (riskli; 3.10, 3.20 sırada). Şimdi 8. saat.
function kur(): KokpitModeli {
  const c = ornekCalisma(), p = planOku(c);
  return modelKur(c, p, derle(girdiKur(c, plandanBitenler(c, p))), (id) => `ORN-${id}`);
}
const isDegis = (m: KokpitModeli, id: string, d: Partial<KokpitIsi>): KokpitModeli => ({ ...m, isler: { ...m.isler, [id]: { ...m.isler[id]!, ...d } } });
const satirlar = (m: KokpitModeli) => isSatirlari(m, siraKartlari(m));
const bul = (m: KokpitModeli, id: string) => satirlar(m).find((s) => s.isId === id);

describe('isSatirlari aşama kuralı (4395)', () => {
  it('süren iş üretimde, fason adım fasonda, 24 saatten sonra başlayan sırada', () => {
    const m = kur();
    expect(bul(m, '2.20')?.asama).toBe('uretimde');
    expect(bul(m, '2.30')?.asama).toBe('fason');
    expect(bul(m, '2.30')?.fason).toBe(true);
    expect(bul(m, '3.10')?.asama).toBe('sirada');
  });
  it('şimdiden 24 saat içinde başlayan iş "yakin"; sınırın kendisi sırada', () => {
    const m = kur();
    expect(bul(isDegis(m, '3.10', { S: m.simdi + YAKIN_SAAT - 0.25 }), '3.10')?.asama).toBe('yakin');
    expect(bul(isDegis(m, '3.10', { S: m.simdi + YAKIN_SAAT }), '3.10')?.asama).toBe('sirada');
  });
  it('bugün biten iş "bitti"; bugünden önce biten satır olmaz', () => {
    const m = { ...kur(), bugun: 0 };
    expect(bul(isDegis(m, '3.10', { bitti: true, C: 4 }), '3.10')?.asama).toBe('bitti');
    expect(bul(isDegis({ ...m, bugun: 24 }, '3.10', { bitti: true, C: 4 }), '3.10')).toBeUndefined();
  });
  it('planda yeri olmayan adım tek plansız satırdır; adayları hep fasonsa fason işaretli', () => {
    const m = kur();
    const { ['2.40']: _c, ...kalan } = m.isler;
    const x = satirlar({ ...m, isler: kalan }).find((s) => s.adimId === '2.40');
    expect(x).toMatchObject({ asama: 'plansiz', tezgah: null, S: null, C: null, fason: false });
  });
  it('bölünmüş adımın her payı ayrı satır, "2/2" yazar; fason tezgâh adı "Fason"', () => {
    const m0 = kur();
    const ilk = m0.isler['3.10']!;
    const m = { ...m0, isler: { ...m0.isler, '3.10': { ...ilk, pay: { no: 1, n: 2, asil: '3.10', adet: 5 } }, '3.10~2': { ...ilk, id: '3.10~2', adim: '3.10', S: ilk.C, C: ilk.C + 2, pay: { no: 2, n: 2, asil: '3.10', adet: 5 } } } };
    const l = satirlar(m).filter((s) => s.adimId === '3.10');
    expect(l.map((s) => [s.isId, s.pay])).toEqual([['3.10', '1/2'], ['3.10~2', '2/2']]);
    expect(bul(m, '2.30')?.tezgahAdi?.startsWith('Fason')).toBe(true);
  });
  it('sayım ve hurda satıra yazı olarak girmez; yalnız sayılan adet taşınır', () => {
    const s = bul(isDegis(kur(), '2.20', { sayilan: 3 }), '2.20');
    expect(s?.sayilan).toBe(3);
    expect(JSON.stringify(s)).not.toMatch(/hurda/i);
  });
});

describe('tezgahSatirlari (4395)', () => {
  it('plansız iş varsa Plansız en üstte; fason tezgâhın satırı yok, fason işler sonda tek "Fason" satırında', () => {
    const m = kur();
    const { ['2.40']: _c, ...kalan } = m.isler;
    const m2 = { ...m, isler: kalan };
    const l = tezgahSatirlari(m2, satirlar(m2));
    expect(l[0]?.anahtar).toBe('_plansiz');
    expect(l.at(-1)?.anahtar).toBe('_fason');
    expect(l.some((s) => s.tezgah?.startsWith('@'))).toBe(false);
    expect(l.filter((s) => s.birakilir === false).map((s) => s.anahtar)).toEqual(['_plansiz', '_fason']);
  });
  it('plansız iş yoksa Plansız satırı yok; işsiz tezgâh da satırdır', () => {
    const m = kur();
    const l = tezgahSatirlari(m, satirlar(m));
    expect(l[0]?.anahtar).not.toBe('_plansiz');
    expect(l.find((s) => s.anahtar === '2')?.isler).toEqual([]);
  });
  it('yük: 7 günün açık saatine göre dolu pay; açık saat yoksa bilinmez (null, 0 değil)', () => {
    const m = kur();
    const t = { ...m, acik: { ...m.acik, '1': [[m.simdi, m.simdi + 10]] as const }, isler: { ...m.isler, '3.10': { ...m.isler['3.10']!, S: m.simdi, C: m.simdi + 5 } } };
    expect(tezgahSatirlari(t, satirlar(t)).find((s) => s.anahtar === '1')?.yuk).toBeCloseTo(0.5);
    const kapali = { ...m, acik: { ...m.acik, '1': [] } };
    expect(tezgahSatirlari(kapali, satirlar(kapali)).find((s) => s.anahtar === '1')?.yuk).toBeNull();
  });
  it('şu an: duruştaki tezgâh "durus", süren işi olan "calisiyor"', () => {
    const m = kur();
    const d = { ...m, durus: { ...m.durus, '5': [{ a: m.simdi - 1, b: m.simdi + 1 } as never] } };
    const l = tezgahSatirlari(d, satirlar(d));
    expect(l.find((s) => s.anahtar === '5')?.suan).toBe('durus');
    expect(l.find((s) => s.anahtar === '3')?.suan).toBe('calisiyor');
  });
  it('acikSaat: takvim yoksa bütün aralık, varsa kesişim', () => {
    expect(acikSaat(undefined, 0, YUK_SAATI)).toBe(YUK_SAATI);
    expect(acikSaat([[2, 4], [10, 20]], 3, 12)).toBe(3);
  });
});

describe('Tablo · Gantt penceresi (4395 D3)', () => {
  it('Gün penceresi şimdiden biraz önce (3 saatlik dilim), 3 gün ve Hafta gün başından; kayma aralık kadar', () => {
    expect(pencereBasi(50, 24, 0)).toBe(48);
    expect(pencereBasi(49, 24, 0)).toBe(45);
    expect(pencereBasi(50, 72, 0)).toBe(48);
    expect(pencereBasi(50, 168, 0)).toBe(48);
    expect(pencereBasi(50, 72, 1)).toBe(120);
    expect(pencereBasi(50, 72, -1)).toBe(-24);
  });
  it('aralık tercihi yalnız Gün/3 gün/Hafta; yoksa ya da bozuksa 3 gün', () => {
    expect(aralikCoz('24')).toBe(24);
    expect(aralikCoz('168')).toBe(168);
    expect(aralikCoz(null)).toBe(ACILIS_ARALIGI);
    expect(aralikCoz('48')).toBe(ACILIS_ARALIGI);
    expect(aralikCoz('x')).toBe(ACILIS_ARALIGI);
  });
  it('çizgiler: Gün 3, 3 gün 6 saatte bir, Hafta yalnız gün başı', () => {
    expect(cizgiler(45, 69)).toEqual([45, 48, 51, 54, 57, 60, 63, 66]);
    expect(cizgiler(48, 120).length).toBe(12);
    expect(cizgiler(48, 216)).toEqual([48, 72, 96, 120, 144, 168, 192]);
  });
  it('pencere dışında kalan bitmemiş işler önce/sonra sayılır; biten iş önce sayılmaz', () => {
    const is = (S: number | null, C: number | null, asama: IsSatiri['asama'] = 'sirada'): IsSatiri => ({ S, C, asama } as IsSatiri);
    const r = penceredekiler([is(0, 5), is(0, 5, 'bitti'), is(9, 12), is(12, 30), is(30, 32), is(null, null, 'plansiz')], 10, 30);
    expect(r.gorunen.map((x) => x.S)).toEqual([9, 12]);
    expect(r.once).toBe(1);
    expect(r.sonra).toBe(1);
  });
});
