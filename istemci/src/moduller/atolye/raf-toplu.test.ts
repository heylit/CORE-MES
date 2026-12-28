import { describe, expect, it } from 'vitest';
import type { Raf } from '#paylasilan/sozlesme/atolye.ts';
import type { GozMalzemeleri } from './kurallar.ts';
import { HUCRE_BOYLARI, RAF_KENARI, dizilim, doluMetni, gozAdi, gozIcerigi, gozKutulari, rafIcerigi, sigacakHucre, toplamBoy } from './raf-toplu.ts';

// 5454: bütün rafların tek bakışta görünümünün saf hesabı.
const raf = (bolmeSayisi: number, katSayisi: number, gozSayisi: number) => ({ bolmeSayisi, katSayisi, gozSayisi });
const HUCRE = { en: 26, boy: 18 };
const malzeme = (malzemeId: number, ad: string | null, miktar: string, stokKodu: string | null = `S-${String(malzemeId)}`): GozMalzemeleri[number] => ({ malzemeId, ad, stokKodu, birim: 'Adet', miktar, ambalaj: null });

describe('raf dizilimi', () => {
  it('sığan raf tek satırdır; sığmayan bölme alt satıra iner, göz küçülmez ve hiçbir göz yerin dışına taşmaz', () => {
    expect(dizilim(raf(3, 4, 2), HUCRE, 600)).toEqual({ satirda: 3, satir: 1, en: 3 * 52 + 2 * 4, boy: 72 });
    const genis = raf(12, 5, 3), yer = 257 - RAF_KENARI, d = dizilim(genis, HUCRE, yer);
    expect(d.satirda).toBe(2);
    expect(d.satir).toBe(6);
    expect(d.en).toBeLessThanOrEqual(yer);
    const kutular = gozKutulari(genis, HUCRE, d);
    expect(kutular).toHaveLength(180);
    expect(Math.max(...kutular.map((k) => k.x + HUCRE.en))).toBe(d.en);
    expect(Math.max(...kutular.map((k) => k.y + HUCRE.boy))).toBe(d.boy);
    expect(new Set(kutular.map((k) => `${String(k.x)}:${String(k.y)}`)).size).toBe(180);
  });

  it('1. kat en altta, bölme ve göz soldan sağa', () => {
    const r = raf(2, 3, 2), k = gozKutulari(r, HUCRE, dizilim(r, HUCRE, 600));
    const yer = (bolme: number, kat: number, goz: number) => { const b = k.find((x) => x.bolme === bolme && x.kat === kat && x.goz === goz); return b && [b.x, b.y]; };
    expect(yer(1, 1, 1)).toEqual([0, 36]);
    expect(yer(1, 3, 1)).toEqual([0, 0]);
    expect(yer(1, 1, 2)).toEqual([26, 36]);
    expect(yer(2, 1, 1)).toEqual([56, 36]);
  });
});

describe('göz boyunun seçilmesi', () => {
  const raflar = (n: number) => [Array.from({ length: n }, () => raf(4, 4, 2))];
  it('kalan yere sığan en büyük göz; hiçbiri sığmıyorsa en küçüğü', () => {
    expect(sigacakHucre(raflar(2), { en: 1200, kalan: 600, ekran: 700, parmak: false })).toEqual(HUCRE_BOYLARI[0]);
    const h = sigacakHucre(raflar(15), { en: 1000, kalan: 560, ekran: 690, parmak: false });
    expect(toplamBoy(raflar(15), h, 1000)).toBeLessThanOrEqual(690);
    expect(sigacakHucre(raflar(200), { en: 1000, kalan: 560, ekran: 690, parmak: false })).toEqual({ en: 16, boy: 12 });
  });
  it('dokunmatikte ekran geniş olsa da, dar ekranda fareyle de göz 24 pikselden dar olmaz', () => {
    expect(sigacakHucre(raflar(200), { en: 985, kalan: 560, ekran: 690, parmak: true }).en).toBeGreaterThanOrEqual(24);
    expect(sigacakHucre(raflar(200), { en: 340, kalan: 560, ekran: 690, parmak: false }).en).toBeGreaterThanOrEqual(24);
  });
});

describe('göz ve raf içeriği', () => {
  it('raf içinde aynı malzeme tek satırdır: miktar toplanır, kaç gözde durduğu yazılır, çok gözde duran önce', () => {
    const icerik = new Map<string, GozMalzemeleri>([
      ['1-1-1', [malzeme(1, 'ORN Kapak', '10.500'), malzeme(2, 'ORN Mil', '4.000')]],
      ['1-1-2', [malzeme(2, 'ORN Mil', '1200.000')]],
    ]);
    expect(rafIcerigi(icerik).map((s) => [s.ad, s.miktar, s.goz])).toEqual([['ORN Mil', '1.204 adet', 2], ['ORN Kapak', '10,5 adet', 1]]);
  });
  it('eksiye düşen bakiye artıdan düşülmez, kendi satırında eksi yazar', () => {
    const icerik = new Map<string, GozMalzemeleri>([['1-1-1', [malzeme(1, 'ORN Kapak', '3.000')]], ['1-1-2', [malzeme(1, 'ORN Kapak', '3.000'), malzeme(1, 'ORN Kapak', '-5.000')]]]);
    const satirlar = rafIcerigi(icerik);
    expect(satirlar.map((s) => [s.miktar, s.goz])).toEqual([['6 adet', 2], ['-5 adet', 1]]);
    expect(new Set(satirlar.map((s) => s.anahtar)).size).toBe(2);
  });
  it('adı olmayan malzemede stok kodu ad yerine geçer ve ikinci kez yazılmaz; ikisi de yoksa numarası', () => {
    expect(gozIcerigi([malzeme(3, null, '1.000'), malzeme(4, null, '1.000', null)]).map((s) => [s.ad, s.kod])).toEqual([['S-3', null], ['Malzeme 4', null]]);
  });
  it('göz adı raf kodlamasından gelir; doluluk bilinmiyorsa dolu sayısı yazılmaz', () => {
    expect(gozAdi({ kod: 'R1', ...raf(3, 4, 2) } as Raf, { bolme: 2, kat: 3, goz: 1 })).toBe('R1-02-3-1');
    expect(doluMetni(null, 1200)).toBe('1.200 göz');
    expect(doluMetni(0, 24)).toBe('0/24 göz dolu');
  });
});
