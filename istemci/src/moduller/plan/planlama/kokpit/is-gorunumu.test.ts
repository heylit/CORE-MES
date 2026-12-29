import { describe, expect, it } from 'vitest';
import { derle, girdiKur, planOku, plandanBitenler } from '../motor/kurallar.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { acikSaat, isSatirlari, YAKIN_SAAT, YUK_SAATI } from './is-gorunumu.ts';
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
    const fasonu = (adaylar: string[]) => satirlar({ ...m, isler: kalan, emirler: m.emirler.map((e) => ({ ...e, adimlar: e.adimlar.map((a) => (a.id === '2.40' ? { ...a, adaylar } : a)) })) })
      .find((s) => s.adimId === '2.40')?.fason;
    expect([fasonu(['@F1']), fasonu(['@~dis-kontrol']), fasonu([])]).toEqual([true, true, false]);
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

describe('acikSaat', () => {
  it('acikSaat: takvim yoksa bütün aralık, varsa kesişim', () => {
    expect(acikSaat(undefined, 0, YUK_SAATI)).toBe(YUK_SAATI);
    expect(acikSaat([[2, 4], [10, 20]], 3, 12)).toBe(3);
  });});
