import { describe, expect, it } from 'vitest';
import type { Pkg, Result } from '../../../../../../arkon/shared/model.ts';
import type { IstasyonSatiri } from '../cekirdek/tesis.ts';
import { ornekIs, ornekMalzeme } from './test-ortak.ts';
import {
  birakmaYeri, durumIsleri, durumSozu, enBasaYeri, gorunenIstasyonlar, isSayisi, istasyonSutunlari, kisaNumaralar, kisiSutunlari, komsular, makineSutunlari, sahipsizSutunu, suzgeceUyar, tahtaIsleri,
} from './tahta.ts';

// 5559: iki verinin tek tahtada birleşmesi. Numaralar uydurmadır.
const paket = (id: string, x: Record<string, unknown> = {}): Pkg => ({ id, no: `ORN-${id}`, part: 'Örnek', machine: 'S1', status: 'published', target: 10, ...x }) as unknown as Pkg;
const is = (n: number, x: Record<string, unknown> = {}, tmi: Record<string, unknown> = {}): Pkg => paket(`tmi-ie-${String(n)}`, { ...x, tmi: { isEmriId: n, opNo: 10, ...tmi } });
const pay = (n: number, no: number, mc: string): Pkg => paket(`tmi-ie-${String(n)}-p${String(no)}`, { mc, target: 5, tmi: { isEmriId: n, opNo: 10, parca: { no, adet: 5, toplam: 2 } } });
const butun = (n: number): Pkg => is(n, {}, { bolunmus: true });
const istasyon = (id: string, x: Partial<IstasyonSatiri> = {}): IstasyonSatiri => ({ id, name: id, wc: 'W1', wcName: '', t: 'cnc', active: true, mcs: [], ...x }) as unknown as IstasyonSatiri;
const sonuc = (state: string, good = 0): Result => ({ state, good }) as unknown as Result;
const HEPSI = { kapsam: 'hepsi', yapilacak: null, ara: '' } as const;

describe('iki veri tek tahtada', () => {
  const paketler = [is(1), butun(7), pay(7, 1, 'M1'), pay(7, 2, 'M2'), paket('p1')];
  const takip = [ornekIs({ isEmriId: 1 }), ornekIs({ isEmriId: 7 }), ornekIs({ isEmriId: 9 })];

  it('sırada paket başına bir kart, paketi olmayan iş de durur; Durum\'da iş başına bir kart; sayı ayrı iştir', () => {
    const l = tahtaIsleri(paketler, {}, takip);
    expect(l.map((i) => [i.anahtar, i.tur])).toEqual([['tmi-ie-1', 'is'], ['tmi-ie-7', 'butun'], ['tmi-ie-7-p1', 'pay'], ['tmi-ie-7-p2', 'pay'], ['p1', 'disi'], ['is:9', 'is']]);
    expect(isSayisi(l)).toBe(4);
    expect(durumIsleri(takip, paketler, {}).map((i) => i.anahtar)).toEqual(['tmi-ie-1', 'is:7', 'is:9']);
  });

  it('biten iş yalnız istenince görünür, sayılmaz; takipte kalan işi ikinci kart açmaz', () => {
    const r = { 'tmi-ie-1': sonuc('done', 10) };
    expect(tahtaIsleri([is(1)], r, [ornekIs({ isEmriId: 1 })])).toEqual([]);
    const l = tahtaIsleri([is(1)], r, [ornekIs({ isEmriId: 1 })], true);
    expect([l.length, isSayisi(l), durumSozu(l[0]!, null).soz]).toEqual([1, 0, 'Bitti']);
  });

  it('durumu bilinmeyen iş yalnız Tümü\'nde görünür; arama paketin no, parça ve makinesinde de bulur', () => {
    const [i] = tahtaIsleri([paket('p1', { part: 'İnce mil', mc: 'M4' })], {}, []);
    expect(suzgeceUyar(i!, HEPSI)).toBe(true);
    expect(suzgeceUyar(i!, { ...HEPSI, kapsam: 'istasyon' })).toBe(false);
    expect(suzgeceUyar(i!, { ...HEPSI, yapilacak: 'iste' })).toBe(false);
    expect(['İNCE', 'm4', 'orn-p1', 'yok'].map((ara) => suzgeceUyar(i!, { ...HEPSI, ara }))).toEqual([true, true, true, false]);
  });
});

describe('sütunlar hiçbir işi kaybetmez', () => {
  const istasyonlar = [istasyon('S1', { mcs: [{ id: 'M1', name: '' }] } as Partial<IstasyonSatiri>), istasyon('S2', { active: false }), istasyon('S3', { active: false })];
  const isler = tahtaIsleri([is(1, { mc: 'M1' }), is(2), is(3, { machine: 'S2' }), is(4, { machine: 'YOK' }), is(5, {}, { yer: { tur: 'kisi', id: 8 } })], {}, []);
  const gorunen = gorunenIstasyonlar(istasyonlar, isler, '', null);
  const kimlikler = (l: { ad: string; isler: { anahtar: string }[] }[]) => l.map((x) => [x.ad, x.isler.map((i) => i.anahtar.slice(7)).join()]);

  it('kapatılmış istasyon işi varsa görünür; tanımsız istasyondaki iş Atanmamış sütunundadır', () => {
    expect(kimlikler(istasyonSutunlari(gorunen, isler))).toEqual([['S1', '1,2,5'], ['S2', '3']]);
    expect(kimlikler(sahipsizSutunu(isler, new Set(['S1', 'S2', 'S3'])))).toEqual([['Atanmamış', '4']]);
  });
  it('makinesi belli olmayan iş makinesiz sütununda; kişiye bağlı iş kişinin sütununda, listede olmayan kişi kimlikle', () => {
    expect(kimlikler(makineSutunlari(gorunen, isler))).toEqual([['M1', '1'], ['S1 · makinesiz', '2,5'], ['S2 · makinesiz', '3']]);
    expect(kimlikler(kisiSutunlari([], ['S1', 'S2'], isler))).toEqual([['Kişi 8', '5']]);
  });
  it('telefonda kişinin istasyonu en başa gelir', () => {
    expect(gorunenIstasyonlar([istasyon('S1'), istasyon('S2')], [], '', 'S2').map((x) => x.id)).toEqual(['S2', 'S1']);
  });
});

describe('taşıma yeri', () => {
  const [a, b, c, d, e] = [is(1), is(2), is(3), is(4), is(5)] as [Pkg, Pkg, Pkg, Pkg, Pkg];
  const serit = [a, b, c, d, e], gorunen = [a, c, d];
  it('kartın üstüne bırakılan iş onun önüne, boşluğa bırakılan görünen son işin arkasına girer', () => {
    expect(birakmaYeri(serit, gorunen, a, d.id)).toBe(d.id);
    expect(birakmaYeri(serit, gorunen, a, null)).toBe(e.id);
    expect(birakmaYeri(serit, serit, a, null)).toBeUndefined();
    expect(birakmaYeri(serit, [a], a, null)).toBeNull();
  });
  it('Yukarı ve Aşağı sırası başka yere yazılan komşuyu atlar', () => {
    expect(komsular([a, paket('p1'), butun(7), c], a).map((x) => x.id)).toEqual([a.id, c.id]);
  });
  it('En başa: kilitli işin üstünden geçmez; kilitli iş oynamaz; zaten başta olanın yeri yoktur', () => {
    const k = is(9, {}, { plan: { canli: true, sira: 1, sabit: 'kilitli' } });
    expect(enBasaYeri(serit, gorunen, d)).toBe(a.id);
    expect(enBasaYeri([a, k, c, d], [a, k, c, d], d)).toBe(c.id);
    expect(enBasaYeri([a, k, c], [a, k, c], c)).toBeNull();
    expect(enBasaYeri([a, k], [a, k], k)).toBeNull();
  });
});

describe('kartın sözü', () => {
  const soz = (x: Parameters<typeof ornekIs>[0], op: number | null = null) => { const s = durumSozu({ anahtar: 'x', tur: 'is', p: null, r: null, s: ornekIs(x) }, op); return [s.ton, s.soz]; };
  it('durum rengin yanında sözle de yazar; bilinmeyen malzeme sıfır sayılmaz', () => {
    expect(soz({ isEmriId: 1, sutun: 'simdi', durum: 'calisiyor', biten: 4 })).toEqual(['calisiyor', '4/10']);
    expect(soz({ isEmriId: 1, sutun: 'simdi', durum: 'durdu', biten: 4 })).toEqual(['durdu', '4/10']);
    expect(soz({ isEmriId: 1, sutun: 'onceki' }, 10)).toEqual(['onceki', 'Önce OP10']);
    expect(soz({ isEmriId: 1, sutun: 'malzeme', malzeme: null })).toEqual(['malzeme', 'Malzeme bekliyor']);
    expect(soz({ isEmriId: 1, sutun: 'malzeme', malzeme: ornekMalzeme({ durum: 'okunamadi', eksik: null }) })).toEqual(['malzeme', 'Malzeme okunamadı']);
    expect(soz({ isEmriId: 1, sutun: 'malzeme', malzeme: ornekMalzeme({ eksik: 4 }) })).toEqual(['malzeme', '4 eksik']);
  });
  it('pay kendi sayımını yazar, işin bütününün malzeme adedini yazmaz', () => {
    const s = ornekIs({ isEmriId: 7, sutun: 'malzeme', malzeme: ornekMalzeme({ eksik: 4 }) });
    const p = pay(7, 1, 'M1');
    expect(durumSozu({ anahtar: 'x', tur: 'pay', p, r: null, s }, null).soz).toBe('Malzeme bekliyor');
    expect(durumSozu({ anahtar: 'x', tur: 'pay', p, r: sonuc('running', 2), s }, null).soz).toBe('2/5');
  });
  it('kısa numara çakışınca iki emir de uzun yazılır', () => {
    const l = tahtaIsleri([paket('a', { no: 'UE-2610-032' }), paket('b', { no: 'UE-2611-032' }), paket('c', { no: 'UE-2611-040' })], {}, []);
    expect(['UE-2610-032', 'UE-2611-032', 'UE-2611-040'].map(kisaNumaralar(l))).toEqual(['UE-2610-032', 'UE-2611-032', '…040']);
  });
});
