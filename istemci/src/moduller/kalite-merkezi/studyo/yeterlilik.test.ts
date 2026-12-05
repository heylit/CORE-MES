import { describe, expect, it } from 'vitest';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { yeterlilikDurumu, yeterlilikKur } from './yeterlilik.ts';

// Uydurma deneme verisi: 10,0 / 10,1 dönüşümlü dört ölçüm. Elle: ortalama 10,05; s = 0,057735; MR ort 0,1 -> sigma 0,1/1,128 = 0,088652.
// Sınır 9,9-10,1: Cp 0,37600, Cpk 0,18800, Pp 0,57735, Ppk 0,28868.
const balon = (no: number, o: Partial<KmResim['balonlar'][number]> = {}) => ({
  id: no, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, surum: 1, ...o,
});
const resim = (balonlar: KmResim['balonlar']): KmResim => ({
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 4,
  eklendi: '2026-10-20T08:00:00.000Z', balonlar, gruplar: [],
});
const DORT = [10.0, 10.1, 10.0, 10.1];
const olcum = (no: number, degerler: number[] = DORT) => ({ no, degerler, emirSayisi: 2, ilk: null, son: null, kirpildi: false });

describe('Proses yeterliliği (3848-5)', () => {
  it('Cp, Cpk, Pp, Ppk elle hesaplanan örnekle tutar; tek taraflı sınırda Cp ve Pp yok; özel karakteristik önce', () => {
    const s = yeterlilikKur(resim([balon(1), balon(2, { sinif: 'CC', alt: null }), balon(3, { alt: null, ust: null, tolerans: 'Genel' })]),
      [olcum(1), olcum(2), olcum(3)], { ppkEnAz: 0.25, enAzOlcum: 3 });
    expect(s.map((x) => x.no)).toEqual([2, 1, 3]);
    const b1 = s[1]!;
    expect([b1.n, b1.ort, b1.durum]).toEqual([4, 10.05, 'yeterli']);
    expect(b1.cp).toBeCloseTo(0.376, 3); expect(b1.cpk).toBeCloseTo(0.188, 3);
    expect(b1.pp).toBeCloseTo(0.57735, 4); expect(b1.ppk).toBeCloseTo(0.28868, 4);
    const b2 = s[0]!;
    expect([b2.sinif, b2.cp, b2.pp, b2.tolerans]).toEqual(['CC', null, null, '≤ 10.1']);
    expect(b2.cpk).toBeCloseTo(0.188, 3); expect(b2.ppk).toBeCloseTo(0.28868, 4);
    expect([s[2]!.durum, s[2]!.ppk]).toEqual(['sinir-yok', null]);
  });

  it('sınıf sırası CC, KK, SC, IC, kritik; sınıfsız en sonda (4207)', () => {
    const s = yeterlilikKur(resim([balon(1), balon(2, { kritik: true }), balon(3, { sinif: 'IC' }), balon(4, { sinif: 'SC' }), balon(5, { sinif: 'KK' }),
      balon(6, { sinif: 'CC' })]), [], { ppkEnAz: null, enAzOlcum: 3 });
    expect(s.map((x) => [x.no, x.sinif])).toEqual([[6, 'CC'], [5, 'KK'], [4, 'SC'], [3, 'IC'], [2, 'Kritik'], [1, null]]);
  });

  it('durum sırası: veri yok, veri az, kontrol dışı, eşik yok, yeterli/yetersiz; ölçümü gelmeyen balon veri yok', () => {
    const r = resim([balon(1), balon(2)]);
    expect(yeterlilikKur(r, [olcum(1)], { ppkEnAz: 0.3, enAzOlcum: 3 }).map((x) => x.durum)).toEqual(['yetersiz', 'veri-yok']);
    expect(yeterlilikKur(r, [olcum(1)], { ppkEnAz: 0.3, enAzOlcum: 25 })[0]!.durum).toBe('veri-az');
    expect(yeterlilikKur(r, [olcum(1)], { ppkEnAz: null, enAzOlcum: null })[0]!.durum).toBe('esik-yok');
    // 12 ölçüm, sonuncusu 3 sigma dışında: kontrol dışı.
    const kayan = [...Array.from({ length: 11 }, (_, i) => 10 + (i % 2) * 0.01), 10.2];
    expect(yeterlilikKur(r, [olcum(1, kayan)], { ppkEnAz: 0.1, enAzOlcum: 3 })[0]!.durum).toBe('kontrol-disi');
    expect(yeterlilikDurumu({ alt: 1, ust: 2, n: 5, kontrolde: true, ppk: null }, { ppkEnAz: 1, enAzOlcum: null })).toBe('hesaplanamadi');
  });
});
