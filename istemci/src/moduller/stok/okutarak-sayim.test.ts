import { describe, expect, it } from 'vitest';
import type { BakiyeSatiri, KodCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { adetMi, aktarimKodlari, eksikMiktar, gozuBirak, miktarDegistir, okutmaUygula, okutulmayanlar, SAYIM_BASI, sayimGovdesi, type SayimDurumu } from './okutarak-sayim.ts';

// Okutarak sayım kuralları (1905): sentetik kayıtlar.
const bakiye = (malzemeId: number, partiId: number | null): BakiyeSatiri => ({
  id: malzemeId * 100 + (partiId ?? 0), malzemeId, malzemeAd: `Deneme ${malzemeId}`, konumId: 41, konumKod: 'A-01-1', partiId, partiEtiketi: partiId ? `LT-${partiId}` : null,
  miktar: '10.000', ilkGiris: '2026-10-28T09:00:00+03:00', ambalaj: null, statuId: null, kaliteDurumu: 'serbest',
});
const konum = (id: number, kod: string, bakiyeler: BakiyeSatiri[]): KodCozCevabi => ({
  tur: 'konum', bakiyeler, sonHareketId: 90,
  konum: { id, kod, tur: 'raf_gozu', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: bakiyeler.length, haritaGozId: null, haritaAlanId: null, surum: 1 },
});
const ozet = (id: number, birim: string | null) => ({ id, tur: 'hammadde' as const, kod: `HM-${id}`, ad: `Deneme ${id}`, onayDurumu: 'onayli', kullanilabilir: true, birim });
const lot = (malzemeId: number, partiId: number, birim: string | null = 'Adet'): KodCozCevabi => ({ tur: 'lot', parti: { id: partiId, lotNo: `LT-${partiId}`, etiket: `LT-${partiId}` }, ozet: ozet(malzemeId, birim), toplam: '0', bakiyeler: [] });
const malzeme = (id: number, birim: string | null = 'adet'): KodCozCevabi => ({ tur: 'malzeme', ozet: ozet(id, birim), toplam: '0', bakiyeler: [], kesit: null });
const uygula = (d: SayimDurumu, ...c: KodCozCevabi[]) => c.reduce((s, x) => okutmaUygula(s, 'KOD', x).durum, d);

describe('okutarak sayım', () => {
  it('göz okutulmadan gelen etiket eklenmez (reddedilen)', () => {
    const r = okutmaUygula(SAYIM_BASI, 'LOT:LT-7', lot(1, 7));
    expect(r.sonuc.ton).toBe('hata');
    expect(r.durum).toBe(SAYIM_BASI);
  });

  it('göz açılır, aynı lotun her okutması bir sayar; başka göz okutulunca açık göz değişir', () => {
    const d = uygula(SAYIM_BASI, konum(41, 'A-01-1', []), lot(1, 7), lot(1, 7), konum(42, 'A-01-2', []), lot(2, 8));
    expect(d.acik).toBe(42);
    expect(d.gozler.map((g) => [g.kod, g.satirlar.map((s) => [s.malzemeId, s.partiId, s.miktar])])).toEqual([
      ['A-01-1', [[1, 7, '2']]],
      ['A-01-2', [[2, 8, '1']]],
    ]);
  });

  it('daha önce sayılan göz yeniden okutulunca satırları korunur', () => {
    const d = uygula(SAYIM_BASI, konum(41, 'A-01-1', []), lot(1, 7), konum(42, 'A-01-2', []), konum(41, 'A-01-1', []), lot(1, 7));
    expect(d.gozler).toHaveLength(2);
    expect(d.gozler[0]!.satirlar[0]!.miktar).toBe('2');
  });

  it('adet dışı birimde okutma satırı açar, miktar elle yazılır', () => {
    const r = okutmaUygula(uygula(SAYIM_BASI, konum(41, 'A-01-1', [])), 'LOT:LT-9', lot(3, 9, 'kg'));
    expect(r.sonuc.ton).toBe('uyari');
    const s = r.durum.gozler[0]!.satirlar[0]!;
    expect([s.elle, s.miktar]).toEqual([true, '']);
    expect(okutmaUygula(r.durum, 'LOT:LT-9', lot(3, 9, 'kg')).durum.gozler[0]!.satirlar[0]!.miktar).toBe('');
    expect(eksikMiktar(r.durum.gozler[0]!)).toHaveLength(1);
    expect(eksikMiktar(miktarDegistir(r.durum, 41, 0, '12,5').gozler[0]!)).toHaveLength(0);
    expect([adetMi('ADET'), adetMi(' Ad '), adetMi(null), adetMi('m')]).toEqual([true, true, false, false]);
  });

  it('5430: gözde bütün olmayan çubuk varsa adet birimde de okutma saymaz, payı elle yazılır; bütün çubukta her okutma birdir', () => {
    const gozle = (miktar: string) => uygula(SAYIM_BASI, konum(41, 'A-01-1', [{ ...bakiye(1, 7), miktar }]));
    const r = okutmaUygula(gozle('0.250'), 'LOT:LT-7', lot(1, 7));
    expect([r.sonuc.ton, r.durum.gozler[0]!.satirlar[0]!.elle, r.durum.gozler[0]!.satirlar[0]!.miktar]).toEqual(['uyari', true, '']);
    expect(r.sonuc.alt).toContain('çubuğun payını yaz');
    const yazilan = miktarDegistir(r.durum, 41, 0, '0,25').gozler[0]!;
    expect(eksikMiktar(yazilan)).toHaveLength(0);
    expect(sayimGovdesi(yazilan).satirlar).toMatchObject([{ malzemeId: 1, partiId: 7, sayilanMiktar: '0.25' }]);
    expect(uygula(gozle('10.000'), lot(1, 7), lot(1, 7)).gozler[0]!.satirlar[0]).toMatchObject({ elle: false, miktar: '2' });
  });

  it('malzeme etiketi gözdeki tek partiye sayılır; birden çok partide lot istenir (reddedilen); partisiz gözde parti boş kalır', () => {
    const tek = okutmaUygula(uygula(SAYIM_BASI, konum(41, 'A-01-1', [bakiye(1, 7)])), 'MLZ:1', malzeme(1));
    expect(tek.durum.gozler[0]!.satirlar[0]!.partiId).toBe(7);
    const cok = uygula(SAYIM_BASI, konum(41, 'A-01-1', [bakiye(1, 7), bakiye(1, 8)]));
    const r = okutmaUygula(cok, 'MLZ:1', malzeme(1));
    expect(r.sonuc.ton).toBe('hata');
    expect(r.durum).toBe(cok);
    expect(okutmaUygula(uygula(SAYIM_BASI, konum(41, 'A-01-1', [])), 'MLZ:1', malzeme(1)).durum.gozler[0]!.satirlar[0]!.partiId).toBeNull();
  });

  it('raf etiketi gözün etiketini ister, durumu değiştirmez (reddedilen)', () => {
    const d = uygula(SAYIM_BASI, konum(41, 'A-01-1', []));
    const r = okutmaUygula(d, 'RAF:A12', { tur: 'bilinmiyor', kod: 'RAF:A12' });
    expect(r.sonuc).toMatchObject({ ton: 'uyari', baslik: 'Raf A12' });
    expect(r.durum).toBe(d);
  });

  it('tanınmayan kod durumu değiştirmez (reddedilen)', () => {
    const d = uygula(SAYIM_BASI, konum(41, 'A-01-1', []));
    const r = okutmaUygula(d, 'XYZ:1', { tur: 'bilinmiyor', kod: 'XYZ:1' });
    expect(r.sonuc.ton).toBe('hata');
    expect(r.durum).toBe(d);
  });

  it('gövde: okutulan satırlar ve sistemde olup okutulmayanlar 0; aynı malzeme ve parti tek satır', () => {
    const d = uygula(SAYIM_BASI, konum(41, 'A-01-1', [bakiye(1, 7), bakiye(2, 8)]), lot(1, 7), lot(1, 7));
    const g = d.gozler[0]!;
    expect(okutulmayanlar(g).map((s) => [s.malzemeId, s.partiId])).toEqual([[2, 8]]);
    expect(sayimGovdesi(miktarDegistir(d, 41, 0, '3,5').gozler[0]!)).toEqual({
      konumId: 41, okunanHareketId: 90,
      satirlar: [{ malzemeId: 1, partiId: 7, sayilanMiktar: '3.5' }, { malzemeId: 2, partiId: 8, sayilanMiktar: '0' }],
    });
  });

  it('4997: lot gözde tek durumdaysa okutma o duruma yazılır; gövde durumu ve okunan miktarı taşır', () => {
    const islenmis = { ...bakiye(1, 7), statuId: 3 }, karantina = { ...bakiye(2, 8), kaliteDurumu: 'karar_bekliyor' as const };
    const d = uygula(SAYIM_BASI, konum(41, 'A-01-1', [islenmis, karantina]), lot(1, 7), malzeme(1), lot(2, 8));
    expect(sayimGovdesi(d.gozler[0]!).satirlar).toEqual([
      { malzemeId: 1, partiId: 7, statuId: 3, kaliteDurumu: 'serbest', sayilanMiktar: '2', beklenenMiktar: '10.000' },
      { malzemeId: 2, partiId: 8, statuId: null, kaliteDurumu: 'karar_bekliyor', sayilanMiktar: '1', beklenenMiktar: '10.000' },
    ]);
  });

  it('4997: lotun iki durumu varsa okutma hepsini açar, adet elle yazılır; yazılmadan kayıt olmaz', () => {
    const d = uygula(SAYIM_BASI, konum(41, 'A-01-1', [{ ...bakiye(1, 7), statuId: 3 }, bakiye(1, 7)]));
    const r = okutmaUygula(d, 'LOT:LT-7', lot(1, 7));
    expect(r.sonuc).toMatchObject({ ton: 'uyari', baslik: 'Deneme 1: 2 durumu ayrı yaz' });
    expect(r.durum.gozler[0]!.satirlar.map((s) => [s.statuId, s.elle, s.miktar])).toEqual([[null, true, ''], [3, true, '']]);
    expect(eksikMiktar(r.durum.gozler[0]!)).toHaveLength(2);
    // İkinci okutma yazılanı değiştirmez, satır çoğaltmaz.
    const yazili = miktarDegistir(r.durum, 41, 1, '4');
    expect(okutmaUygula(yazili, 'LOT:LT-7', lot(1, 7)).durum.gozler[0]!.satirlar).toEqual(yazili.gozler[0]!.satirlar);
  });

  it('4997: lotu bilinmeyen işlenmiş yığın aynı malzemenin okutulan lotuyla birlikte açılır; başka malzeme tek satır kalır', () => {
    const d = uygula(SAYIM_BASI, konum(41, 'A-01-1', [{ ...bakiye(1, null), statuId: 3 }, bakiye(4, 9)]));
    expect(okutmaUygula(d, 'LOT:LT-7', lot(1, 7)).durum.gozler[0]!.satirlar.map((s) => [s.partiId, s.statuId])).toEqual([[7, null], [null, 3]]);
    expect(okutmaUygula(d, 'LOT:LT-9', lot(4, 9)).durum.gozler[0]!.satirlar.map((s) => [s.partiId, s.elle])).toEqual([[9, false]]);
  });

  it('4997: firmada yalnız serbest satır sayılır; öteki durumdaki lot okutulunca eklenmez, 0 da yazılmaz (reddedilen)', () => {
    const firma = konum(41, 'FSN-01', [{ ...bakiye(1, 7), statuId: 3 }, bakiye(4, 9)]);
    const d = uygula(SAYIM_BASI, { ...firma, konum: { ...(firma as Extract<KodCozCevabi, { tur: 'konum' }>).konum, tur: 'fason' } } as KodCozCevabi);
    for (const c of [lot(1, 7), malzeme(1)]) {
      const r = okutmaUygula(d, 'KOD', c);
      expect(r.sonuc.ton).toBe('hata');
      expect(r.durum).toBe(d);
    }
    expect(sayimGovdesi(d.gozler[0]!).satirlar).toEqual([{ malzemeId: 4, partiId: 9, sayilanMiktar: '0' }]);
  });

  it('4997: hafızadan aktarılan sayım okunan son hareketi göndermez; bırakılan göz yeniden okutulunca güncel açılır', () => {
    const elle = uygula(SAYIM_BASI, konum(41, 'A-01-1', [bakiye(1, 7)]));
    const aktarilan = okutmaUygula(elle, 'LOT:LT-7', lot(1, 7), true).durum;
    expect(sayimGovdesi(elle.gozler[0]!).okunanHareketId).toBe(90);
    expect(sayimGovdesi(aktarilan.gozler[0]!).okunanHareketId).toBeUndefined();
    const birakilan = gozuBirak(aktarilan, 41);
    expect(birakilan).toEqual({ gozler: [], acik: null });
    expect(uygula(birakilan, konum(41, 'A-01-1', [])).gozler[0]!.sistem.satirlar).toEqual([]);
  });

  it('hafıza aktarımı: her satır bir okutma, boş satır ve CR atılır', () => {
    expect(aktarimKodlari('LOC:A-01-1\r\nLOT:LT-7\r\n\r\n  LOT:LT-7 \rMLZ:1\n')).toEqual(['LOC:A-01-1', 'LOT:LT-7', 'LOT:LT-7', 'MLZ:1']);
  });
});
