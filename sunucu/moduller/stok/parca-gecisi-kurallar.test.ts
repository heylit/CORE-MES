import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gecisTablosuHatalari } from '#paylasilan/durum-gecis.ts';
import type { GecisTablosu } from '#paylasilan/durum-gecis.ts';
import { PARCA_GECISLERI, parcaGecisleri, type GecisBilgisi, type GecisHareketi, type GecisIslemi, type GecisLotu, type GecisUcu, type IslemGecisleri, type KaliteHali, type YerHali } from './parca-gecisi-kurallar.ts';

// Sıra elle yazılıdır, tablodan türetilmez: sağdaki soldakinden kötüdür (229 a).
const KOTULESME: KaliteHali[] = ['serbest', 'sartli', 'karar_bekliyor', 'red'];
const ISLEMLER = Object.keys(PARCA_GECISLERI) as GecisIslemi[];
type Eksik<D extends string> = Readonly<Omit<Record<D, readonly D[]>, 'red' | 'hurda'>>;

const RAF = 1, TORNA = 2, FREZE = 3, YOLDA = 4, FIRMA = 5, HURDA = 6, MUSTERI = 7;
const KONUM: Record<number, Pick<GecisUcu, 'konumTuru' | 'firmaYeri' | 'istasyonId'>> = {
  [RAF]: { konumTuru: 'raf_gozu', firmaYeri: false, istasyonId: null }, [TORNA]: { konumTuru: 'istasyon', firmaYeri: false, istasyonId: 21 }, [FREZE]: { konumTuru: 'istasyon', firmaYeri: false, istasyonId: 31 },
  [YOLDA]: { konumTuru: 'yolda', firmaYeri: true, istasyonId: null }, [FIRMA]: { konumTuru: 'fason', firmaYeri: true, istasyonId: null }, [HURDA]: { konumTuru: 'hurda', firmaYeri: false, istasyonId: null },
  [MUSTERI]: { konumTuru: 'raf_gozu', firmaYeri: true, istasyonId: null },
};
// Statü 1'i torna (istasyon 21), statü 2'yi freze (istasyon 31) üretir. Lot 5'in partisi 50'dir.
const URETEN = new Map([[1, new Set([21])], [2, new Set([31])]]);
const MALZEME = 100, TAKIM = 200, EMIR = 9;

const u = (konumId: number, kalite: GecisUcu['kalite'] = 'serbest', g: Partial<GecisUcu> = {}): GecisUcu => ({ konumId, ...KONUM[konumId]!, partiId: 50, lotId: 5, statuId: 1, kalite, ...g });
const lotsuz = { partiId: null, lotId: null };
const hatali = { partiId: 60, lotId: 6 };
type Yazilan = Partial<Omit<GecisHareketi, 'miktar' | 'id'>> & { m?: number };
const hareket = (id: number, kaynak: GecisUcu | null, hedef: GecisUcu | null, g: Yazilan = {}): GecisHareketi => {
  const { m = 1, ...o } = g;
  return { id, tur: kaynak === null ? 'giris' : hedef === null ? 'cikis' : 'transfer', malzemeId: MALZEME, uretimEmriId: EMIR, miktar: BigInt(m) * 1000n, geriAlinanId: null, akis: null, islemKimligi: String(id), kaynak, hedef, ...o };
};
const LOTLAR: [number, GecisLotu][] = [[5, { hatali: false, ustler: [], bolunen: null }], [6, { hatali: true, ustler: [], bolunen: null }]];
const bilgi = (lotlar: [number, GecisLotu][] = []): GecisBilgisi => ({ lotlar: new Map([...LOTLAR, ...lotlar]), ureten: URETEN, takimKartlari: new Set([TAKIM]) });
// Listelenen hareketler: kimlik, işlem ve izinsiz geçen miktar.
const listelenen = (l: GecisHareketi[], b = bilgi()): [number, GecisIslemi, number][] => parcaGecisleri(l, b).filter((g) => g.fazla > 0n).map((g) => [g.hareket.id, g.islem, Number(g.fazla) / 1000]);
const terminal = { akis: 'terminal' } as const;

describe('parça geçişleri tablosu', () => {
  test('yeni kalite, yer ya da işlem tabloya yazılmadan derlenmez', () => {
    // @ts-expect-error tabloda red satırı yok
    const kalite: GecisTablosu<KaliteHali> = { serbest: [], sartli: [], karar_bekliyor: [], yok: [] } satisfies Eksik<KaliteHali>;
    // @ts-expect-error tabloda hurda satırı yok
    const yer: GecisTablosu<YerHali> = { sirada: [], islenmis: [], yolda: [], fasonda: [], yok: [] } satisfies Eksik<YerHali>;
    const { cnc: _cnc, ...cncsiz } = PARCA_GECISLERI;
    // @ts-expect-error cnc işleminin tablosu yok
    const hepsi: Record<GecisIslemi, IslemGecisleri> = cncsiz;
    assert.deepEqual([Object.keys(kalite).length, Object.keys(yer).length, Object.keys(hepsi).length], [4, 5, ISLEMLER.length - 1]);
  });

  test('tabloda kendine geçiş ve tekrar yok', () => {
    assert.deepEqual(ISLEMLER.flatMap((i) => [...gecisTablosuHatalari(PARCA_GECISLERI[i].kalite), ...gecisTablosuHatalari(PARCA_GECISLERI[i].yer)]), []);
  });

  test('kaliteyi yalnız kalite kararı iyileştirir; red parça hatalıya ayrılırken kararı yeniden sorulur', () => {
    const iyilesen = ISLEMLER.filter((i) => i !== 'kalite').flatMap((i) => KOTULESME.flatMap((eski, n) => PARCA_GECISLERI[i].kalite[eski].filter((yeni) => KOTULESME.slice(0, n).includes(yeni)).map((yeni) => `${i}: ${eski} iken ${yeni}`)));
    assert.deepEqual(iyilesen, ['hatali: red iken karar_bekliyor']);
  });

  test('hurda yerinden yalnız stoktan çıkılır; rafa dönen yalnız takımdır', () => {
    assert.deepEqual(ISLEMLER.filter((i) => PARCA_GECISLERI[i].yer.hurda.some((y) => y !== 'yok')), ['takim']);
  });
});

describe('hareketin işlemi ve hâli', () => {
  const oku = (h: GecisHareketi) => { const g = parcaGecisleri([h], bilgi())[0]!; return [g.islem, ...g.kalite, ...g.yer]; };
  test('işlem fişteki akıştan, akış boşsa hareketin işinden okunur', () => {
    assert.deepEqual([
      oku(hareket(1, u(RAF), u(TORNA), { akis: 'fason' })), oku(hareket(1, null, u(RAF), { tur: 'sayim_fazla' })), oku(hareket(1, u(YOLDA), u(RAF))), oku(hareket(1, u(YOLDA), u(YOLDA))), oku(hareket(1, u(YOLDA), null)),
      oku(hareket(1, u(HURDA), u(RAF), { malzemeId: TAKIM })), oku(hareket(1, null, u(RAF, 'karar_bekliyor'), { malzemeId: TAKIM })), oku(hareket(1, u(FIRMA), u(RAF), { malzemeId: TAKIM })), oku(hareket(1, u(RAF), u(RAF, 'karar_bekliyor', hatali), terminal)), oku(hareket(1, u(RAF, 'karar_bekliyor', hatali), null, terminal)),
    ].map((x) => x[0]), ['fason', 'sayim', 'donus', 'elle', 'elle', 'takim', 'elle', 'donus', 'hatali', 'terminal']);
  });
  test('parça, hâlini veren operasyonun istasyonunda işlenmiştir; başka yerde sıradadır', () => {
    assert.deepEqual([[TORNA, 1], [FREZE, 1], [FREZE, 2], [TORNA, null], [RAF, 1], [FIRMA, 1], [MUSTERI, 1], [YOLDA, 1], [HURDA, 1]].map(([k, s]) => oku(hareket(1, null, u(k!, 'serbest', { statuId: s! }), terminal))[4]),
      ['islenmis', 'sirada', 'islenmis', 'sirada', 'sirada', 'fasonda', 'fasonda', 'yolda', 'hurda']);
  });
});

describe('tablo dışı geçiş listelenir', () => {
  test('kalite kararı olmadan iyileşen parça', () => {
    assert.deepEqual(listelenen([
      hareket(1, u(RAF, 'red'), u(RAF)), hareket(2, u(RAF, 'sartli'), u(YOLDA), { akis: 'sevk' }), hareket(3, u(TORNA, 'karar_bekliyor'), u(TORNA), terminal), hareket(4, u(RAF, 'red'), u(RAF, 'sartli'), { akis: 'emir', m: 3 }),
      hareket(5, u(RAF, 'red'), u(RAF), { akis: 'kalite' }),
    ]), [[1, 'elle', 1], [2, 'sevk', 1], [3, 'terminal', 1], [4, 'emir', 3]]);
  });
  test('hurdadan rafa dönen parça; fireyle çıkan parça ve rafa dönen takım listelenmez', () => {
    assert.deepEqual(listelenen([hareket(1, u(HURDA), u(RAF)), hareket(2, u(HURDA), null), hareket(3, u(HURDA), u(RAF), { malzemeId: TAKIM })]), [[1, 'elle', 1]]);
  });
  test('açılış fişindeki hareket ve onun geri alması okunmaz', () => {
    assert.deepEqual(parcaGecisleri([hareket(1, u(RAF), u(RAF, 'red'), { islemKimligi: null }), hareket(2, u(RAF, 'red'), u(RAF), { tur: 'geri_alma', geriAlinanId: 1 })], bilgi()), []);
  });
});

describe('geri alma asıl hareketin işleminden ters okunur', () => {
  const geri = (id: number, asil: number, kaynak: GecisUcu | null, hedef: GecisUcu | null) => hareket(id, kaynak, hedef, { tur: 'geri_alma', geriAlinanId: asil });
  test('terminalin, kalitenin ve sevkin hareketi geri alınır', () => {
    assert.deepEqual(listelenen([
      hareket(1, u(TORNA), u(TORNA, 'red'), terminal), geri(2, 1, u(TORNA, 'red'), u(TORNA)),
      hareket(3, u(RAF), u(RAF, 'red'), { akis: 'kalite' }), geri(4, 3, u(RAF, 'red'), u(RAF)),
      hareket(5, u(RAF), u(YOLDA), { akis: 'sevk' }), geri(6, 5, u(YOLDA), u(RAF)),
      hareket(7, u(YOLDA), null, { akis: 'sevk' }), geri(8, 7, null, u(YOLDA)),
    ]), []);
  });
  test('girişten sonra red olmuş parçanın üretim girişi geri alınır', () => {
    assert.deepEqual(listelenen([hareket(1, null, u(TORNA), terminal), geri(2, 1, u(TORNA, 'red'), null)]), []);
    // Kalite girişinin geri alınması da çıkıştır: red parça stoktan çıkabilir, red olarak girmez.
    assert.deepEqual(listelenen([hareket(1, null, u(RAF, 'karar_bekliyor'), { akis: 'kalite' }), geri(2, 1, u(RAF, 'red'), null)]), []);
  });
  test('asıl hareketi tabloda olmayan geri alma da listelenir', () => {
    assert.deepEqual(listelenen([hareket(1, u(RAF), u(RAF, 'sartli')), geri(2, 1, u(RAF, 'sartli'), u(RAF))]), [[1, 'elle', 1], [2, 'elle', 1]]);
  });
  test('geri alınan ileri çevirme, geri çevirmeye pay bırakmaz', () => {
    assert.deepEqual(listelenen([
      hareket(1, u(FREZE), u(FREZE, 'karar_bekliyor', { statuId: 2 }), terminal), geri(2, 1, u(FREZE, 'karar_bekliyor', { statuId: 2 }), u(FREZE)),
      hareket(3, u(FREZE, 'karar_bekliyor', { statuId: 2 }), u(FREZE), terminal),
    ]), [[3, 'terminal', 1]]);
  });
});

describe('sayım azalınca parça geldiği hâle döner', () => {
  const ileri = (id: number, m: number, g: Partial<GecisUcu> = {}, eski: GecisUcu['kalite'] = 'serbest') => hareket(id, u(FREZE, eski, g), u(FREZE, 'karar_bekliyor', { statuId: 2, ...g }), { ...terminal, m });
  const donus = (id: number, m: number, g: Partial<GecisUcu> = {}, yeni: GecisUcu['kalite'] = 'serbest') => hareket(id, u(FREZE, 'karar_bekliyor', { statuId: 2, ...g }), u(FREZE, yeni, g), { ...terminal, m });
  test('ileri çevrilen kadar döner, aşan listelenir', () => {
    assert.deepEqual(listelenen([ileri(1, 3), donus(2, 1), donus(3, 2)]), []);
    assert.deepEqual(listelenen([ileri(1, 3), donus(2, 5)]), [[2, 'terminal', 2]]);
    assert.deepEqual(listelenen([ileri(1, 3), donus(2, 2), donus(3, 2)]), [[3, 'terminal', 1]]);
    assert.deepEqual(listelenen([donus(1, 1), ileri(2, 1)]), [[1, 'terminal', 1]]);
  });
  test('statüsü değişmeyen dönüş (yerinde sayılan fason parçası) da döner', () => {
    assert.deepEqual(listelenen([ileri(1, 2, { statuId: 1 }), donus(2, 2, { statuId: 1 })]), []);
  });
  test('ileri giderken olduğundan iyi dönen parça listelenir', () => {
    assert.deepEqual(listelenen([ileri(1, 1, {}, 'sartli'), donus(2, 1)]), [[2, 'terminal', 1]]);
    assert.deepEqual(listelenen([hareket(1, u(FREZE, 'red'), u(FREZE, 'red', { statuId: 2 }), terminal), hareket(2, u(FREZE, 'red', { statuId: 2 }), u(FREZE), terminal)]), [[2, 'terminal', 1]]);
  });
  test('başka emrin, malzemenin, yerin ya da lotun ileri çevirmesi karşılık sayılmaz; bölünmüş lotun eskisi sayılır', () => {
    const yeniLot = { partiId: 70, lotId: 7 };
    assert.deepEqual(listelenen([ileri(1, 1), { ...donus(2, 1), uretimEmriId: 8 }, { ...donus(3, 1), malzemeId: 101 }, donus(4, 1, { konumId: TORNA, istasyonId: 21 }), donus(5, 1, yeniLot)]).map((x) => x[0]), [2, 3, 4, 5]);
    assert.deepEqual(listelenen([ileri(1, 1), hareket(2, u(FREZE, 'karar_bekliyor', { statuId: 2 }), u(RAF), terminal)]), [[2, 'terminal', 1]]);
    assert.deepEqual(listelenen([ileri(1, 1), donus(2, 1, yeniLot)], bilgi([[8, { hatali: false, ustler: [5], bolunen: null }], [7, { hatali: false, ustler: [8], bolunen: null }]])), []);
  });
});

describe('lotuna kavuşan parça hâl değiştirmez', () => {
  const ayni = { islemKimligi: 'k' };
  const giden = (g: Yazilan = {}) => hareket(1, u(RAF, 'red', lotsuz), u(FREZE, 'serbest', lotsuz), { ...ayni, m: 2, ...g });
  const donen = (id: number, g: Yazilan = {}) => hareket(id, u(FREZE), u(RAF, 'red'), { ...ayni, m: 2, ...g });
  test('tam çift listelenmez: taşınarak, yerinde ve kalitesi kötüleşen bacak önce yazılınca', () => {
    assert.deepEqual(listelenen([giden(), donen(2)]), []);
    assert.deepEqual(listelenen([hareket(1, u(RAF, 'sartli', lotsuz), u(RAF, 'serbest', { ...lotsuz, statuId: 2 }), ayni), hareket(2, u(RAF, 'serbest', { statuId: 2 }), u(RAF, 'sartli'), ayni)]), []);
    assert.deepEqual(listelenen([donen(1), { ...giden(), id: 2 }]), []);
  });
  test('tek bacak, eşit olmayan miktar, başka işlem, başka emir ve lotu olan iki bacak listelenir', () => {
    assert.deepEqual(listelenen([giden()]).map((x) => x[0]), [1]);
    assert.deepEqual(listelenen([giden(), donen(2, { m: 1 })]).map((x) => x[0]), [1, 2]);
    assert.deepEqual(listelenen([giden(), donen(2, { islemKimligi: 'b' })]).map((x) => x[0]), [1, 2]);
    assert.deepEqual(listelenen([giden(), donen(2, { uretimEmriId: 8 })]).map((x) => x[0]), [1, 2]);
    assert.deepEqual(listelenen([hareket(1, u(RAF, 'red'), u(FREZE), { ...ayni, m: 2 }), donen(2)]).map((x) => x[0]), [1, 2]);
  });
  test('iki giden bir dönenle kavuşamaz', () => {
    assert.deepEqual(listelenen([giden(), { ...giden(), id: 2 }, donen(3)]).map((x) => x[0]), [2]);
  });
});

// 5401: teslim alınmadan ya da önceki adımda sayılmadan ilerlemiş parça, geldiği yerin lotsuz satırını eksiye düşürür.
describe('eksiyi kapatan parça serbest kalmaz', () => {
  const eksiye = (id: number, m: number) => hareket(id, u(FREZE, 'serbest', lotsuz), u(FREZE, 'karar_bekliyor', { ...lotsuz, statuId: 2 }), { ...terminal, m });
  const reddedilen = (id: number, m: number) => hareket(id, u(FREZE, 'karar_bekliyor', { ...lotsuz, statuId: 2 }), u(FREZE, 'red', { ...lotsuz, statuId: 2 }), { akis: 'kalite', m });
  const donen = (id: number, m: number, g: Yazilan = {}) => hareket(id, u(FREZE, 'red', { ...lotsuz, statuId: 2 }), u(FREZE, 'serbest', lotsuz), { ...terminal, m, ...g });
  test('kırmızı parça açık eksi kadar döner; aşan, eksisi olmayan ve başka malzemenin eksisine dönen listelenir', () => {
    assert.deepEqual(listelenen([eksiye(1, 3), reddedilen(2, 3), donen(3, 2)]), []);
    assert.deepEqual(listelenen([eksiye(1, 3), reddedilen(2, 3), donen(3, 2), donen(4, 2)]), [[4, 'terminal', 1]]);
    assert.deepEqual(listelenen([hareket(1, null, u(FREZE, 'serbest', lotsuz), { m: 3, islemKimligi: null }), eksiye(2, 3), reddedilen(3, 3), donen(4, 2)]), [[4, 'terminal', 2]], 'açılış stoğu eksiyi örter');
    assert.deepEqual(listelenen([eksiye(1, 3), reddedilen(2, 3), donen(3, 2, { malzemeId: 101 })]), [[3, 'terminal', 2]]);
    const yerden = (konumId: number, hedef: number) => hareket(3, u(konumId, 'red', { ...lotsuz, statuId: 2 }), u(hedef, 'serbest', lotsuz), { ...terminal, m: 2 });
    assert.deepEqual(listelenen([eksiye(1, 3), reddedilen(2, 3), yerden(FREZE, RAF)]), [[3, 'terminal', 2]], 'eksinin olmadığı yere');
    assert.deepEqual(listelenen([eksiye(1, 3), yerden(YOLDA, FREZE)]), [[3, 'terminal', 2]], 'yeri de izinsiz değişen');
  });
  test('gelen bekleyen parça aynı işlemde eksinin yerine geçerse listelenmez; geçmeyen kadarı listelenir', () => {
    const ayni = { islemKimligi: 'k' };
    const gelen = (g: Yazilan = {}) => hareket(2, u(FREZE, 'karar_bekliyor'), u(FREZE), { ...ayni, m: 2, ...g });
    const kavusan = (m: number, g: Yazilan = {}) => [
      hareket(3, u(FREZE, 'karar_bekliyor', { ...lotsuz, statuId: 2 }), u(FREZE, 'serbest', lotsuz), { ...ayni, m, ...g }), hareket(4, u(FREZE), u(FREZE, 'karar_bekliyor', { statuId: 2 }), { ...ayni, m, ...g }),
    ];
    assert.deepEqual(listelenen([eksiye(1, 2), gelen(), ...kavusan(2)]), []);
    assert.deepEqual(listelenen([eksiye(1, 2), gelen(), ...kavusan(1)]), [[2, 'elle', 1]]);
    assert.deepEqual(listelenen([eksiye(1, 2), gelen({ islemKimligi: 'b' }), ...kavusan(2)]), [[2, 'elle', 2]]);
    assert.deepEqual(listelenen([gelen()]), [[2, 'elle', 2]]);
    assert.deepEqual(listelenen([eksiye(1, 2), gelen(), ...kavusan(2), { ...gelen(), id: 5 }]), [[5, 'elle', 2]], 'kapanan eksi bir kez sayılır');
    assert.deepEqual(listelenen([eksiye(1, 2), { ...gelen(), kaynak: u(FREZE, 'red'), hedef: u(FREZE, 'karar_bekliyor') }, ...kavusan(2)]), [[2, 'elle', 2]], 'eksi serbesttir, bekler olan onu kapatmaz');
  });
});

// 5745: işlendiği istasyondan sonrakine taşımayı terminal ve elle dışında yalnız bu iki işlem, dar koşulla yazabilir.
describe('işlenmiş parça sonraki istasyona geçer', () => {
  const ayni = { islemKimligi: 'k', akis: 'emir' } as const;
  const eksi = (id: number, m: number) => hareket(id, u(FREZE, 'serbest', lotsuz), null, { ...terminal, m });
  const kapat = (id: number, asil: number, m: number) => hareket(id, null, u(FREZE, 'serbest', lotsuz), { ...ayni, m, geriAlinanId: asil });
  const ilerleyen = (id: number, m: number, g: Yazilan = {}) => hareket(id, u(TORNA), u(FREZE), { ...ayni, m, ...g });
  test('iş, sonraki istasyonda eksiye saydığı kadarını kapatır; aşan, eksisi olmayan ve başka işlemin eksisine giden listelenir', () => {
    assert.deepEqual(listelenen([eksi(1, 2), kapat(2, 1, 2), ilerleyen(3, 2)]), []);
    assert.deepEqual(listelenen([eksi(1, 2), kapat(2, 1, 2), ilerleyen(3, 3)]), [[3, 'emir', 1]]);
    assert.deepEqual(listelenen([ilerleyen(1, 2)]), [[1, 'emir', 2]]);
    assert.deepEqual(listelenen([eksi(1, 2), kapat(2, 1, 2), ilerleyen(3, 2, { islemKimligi: 'b' })]), [[3, 'emir', 2]]);
    assert.deepEqual(listelenen([eksi(1, 2), kapat(2, 1, 2), hareket(3, u(TORNA, 'red'), u(FREZE), { ...ayni, m: 2 })]), [[3, 'emir', 2]], 'kalitesi de değişen');
  });
  test('kalite kararı parçayı kalitesine dokunmadan götürür ve geri getirir; tek harekette yerle birlikte kalite değişmez', () => {
    const karar = (id: number, kaynak: GecisUcu, hedef: GecisUcu) => hareket(id, kaynak, hedef, { akis: 'kalite' });
    for (const k of KOTULESME as GecisUcu['kalite'][]) assert.deepEqual(listelenen([karar(1, u(TORNA, k), u(FREZE, k)), karar(2, u(FREZE, k), u(TORNA, k))]), []);
    assert.deepEqual(listelenen([karar(1, u(TORNA, 'karar_bekliyor'), u(FREZE, 'red')), karar(2, u(FREZE, 'karar_bekliyor'), u(TORNA))]), [[1, 'kalite', 1], [2, 'kalite', 1]]);
    assert.deepEqual(listelenen([karar(1, u(TORNA), u(YOLDA))]), [[1, 'kalite', 1]]);
  });
});

// 5745: üretim girişi, lotsuz yazılmış çıkışı geri alıp gelen lotuyla yeniden yazar.
describe('lotuyla yeniden yazılan çıkış', () => {
  const cikis = (id: number, kaynak: GecisUcu, g: Yazilan = {}) => hareket(id, kaynak, null, { ...terminal, ...g });
  const geri = (id: number, asil: number) => hareket(id, null, u(FREZE, 'karar_bekliyor', lotsuz), { islemKimligi: 'k', akis: 'emir', geriAlinanId: asil });
  const yeni = (id: number, g: Yazilan = {}, kaynak = u(FREZE, 'karar_bekliyor')) => hareket(id, kaynak, null, { islemKimligi: 'k', akis: 'fason', ...g });
  test('aynı işlem, iş, malzeme, hâl ve miktarda listelenmez; biri ayrılınca listelenir', () => {
    const dizi = (g: Yazilan = {}, kaynak?: GecisUcu) => [cikis(1, u(FREZE, 'karar_bekliyor', lotsuz)), geri(2, 1), yeni(3, g, kaynak)];
    assert.deepEqual(listelenen(dizi()), []);
    for (const [ad, g] of Object.entries({ islem: { islemKimligi: 'b' }, is: { uretimEmriId: 8 }, malzeme: { malzemeId: 101 }, miktar: { m: 2 } })) assert.deepEqual(listelenen(dizi(g)), [[3, 'fason', g.m ?? 1]], ad);
    assert.deepEqual(listelenen(dizi({}, u(RAF, 'karar_bekliyor'))), [[3, 'fason', 1]], 'başka yerden çıkan');
  });
  test('bir geri alma bir çıkışı karşılar', () => {
    assert.deepEqual(listelenen([cikis(1, u(FREZE, 'karar_bekliyor', lotsuz)), geri(2, 1), yeni(3), yeni(4)]), [[4, 'fason', 1]]);
  });
});

describe('hatalıya ayrılan parça ayrıldığı kaliteye döner', () => {
  const ayir = (id: number, kalite: GecisUcu['kalite'], m = 1) => hareket(id, u(FREZE, kalite), u(FREZE, 'karar_bekliyor', hatali), { ...terminal, m });
  const don = (id: number, kalite: GecisUcu['kalite'], m = 1, g: Partial<GecisUcu> = {}, konum = FREZE) => hareket(id, u(konum, 'karar_bekliyor', { ...hatali, ...g }), u(FREZE, kalite), { ...terminal, m });
  test('serbest, şartlı ve red ayrılan geri alınır; taşınmış, reddedilmiş ve lotu değişmiş olsa da', () => {
    for (const k of ['serbest', 'sartli', 'karar_bekliyor', 'red'] as const) assert.deepEqual(listelenen([ayir(1, k, 2), don(2, k, 1), don(3, k, 1)]), [], k);
    assert.deepEqual(listelenen([ayir(1, 'serbest'), hareket(2, u(FREZE, 'karar_bekliyor', hatali), u(RAF, 'karar_bekliyor', hatali)), don(3, 'serbest', 1, {}, RAF)]), []);
    assert.deepEqual(listelenen([ayir(1, 'serbest'), hareket(2, u(FREZE, 'karar_bekliyor', hatali), u(FREZE, 'red', hatali), { akis: 'kalite' }), don(3, 'serbest', 1, { kalite: 'red' })]), []);
  });
  test('-H ikiye bölünse de pay ilk ayrılandandır', () => {
    const bolunmus = bilgi([[7, { hatali: true, ustler: [], bolunen: 6 }]]);
    const yeni = { partiId: 70, lotId: 7 };
    const l = [ayir(1, 'sartli', 3), hareket(2, u(FREZE, 'karar_bekliyor', hatali), u(FREZE, 'karar_bekliyor', yeni), { akis: 'kalite', m: 1 })];
    assert.deepEqual(listelenen([...l, don(3, 'sartli', 1, yeni), don(4, 'sartli', 2)], bolunmus), []);
    assert.deepEqual(listelenen([...l, don(3, 'sartli', 2, yeni), don(4, 'sartli', 2)], bolunmus), [[4, 'hatali', 1]]);
  });
  test('ayrıldığından iyi ya da ayrılandan çok dönen listelenir', () => {
    assert.deepEqual(listelenen([ayir(1, 'sartli'), don(2, 'serbest')]), [[2, 'hatali', 1]]);
    assert.deepEqual(listelenen([ayir(1, 'serbest', 2), don(2, 'serbest', 3)]), [[2, 'hatali', 1]]);
    const baskaStatu = hareket(2, null, u(FREZE, 'karar_bekliyor', { ...hatali, statuId: 2 }), { tur: 'sayim_fazla' });
    assert.deepEqual(listelenen([ayir(1, 'serbest'), baskaStatu, don(3, 'serbest', 2)]), [[3, 'hatali', 1]]);
    assert.deepEqual(listelenen([ayir(1, 'serbest'), hareket(2, u(FREZE, 'karar_bekliyor', hatali), u(FREZE), { tur: 'geri_alma', geriAlinanId: 1 }), don(3, 'serbest')]), [[3, 'hatali', 1]]);
  });
  test('sayımın -H\'de fazla bulduğu parça da döner, ama yalnız ayrılmış bir kaliteye; sayım geri alınınca pay da gider', () => {
    const say = hareket(2, null, u(FREZE, 'karar_bekliyor', hatali), { tur: 'sayim_fazla' });
    assert.deepEqual(listelenen([ayir(1, 'sartli'), say, don(3, 'sartli'), don(4, 'sartli')]), []);
    assert.deepEqual(listelenen([ayir(1, 'sartli'), say, don(3, 'sartli', 3)]), [[3, 'hatali', 1]]);
    assert.deepEqual(listelenen([ayir(1, 'sartli'), say, don(3, 'serbest')]), [[3, 'hatali', 1]]);
    assert.deepEqual(listelenen([ayir(1, 'sartli'), say, hareket(3, u(FREZE, 'karar_bekliyor', hatali), null, { tur: 'geri_alma', geriAlinanId: 2 }), don(4, 'sartli', 2)]), [[4, 'hatali', 1]]);
  });
  test('sayımın -H\'de fazla, sağlam lotta eksik bulduğu parça sayıldığı kaliteye döner; eksik bulunmayan kaliteye dönen listelenir', () => {
    const say = hareket(2, null, u(FREZE, 'karar_bekliyor', hatali), { tur: 'sayim_fazla' });
    const eksik = (kalite: GecisUcu['kalite']) => hareket(3, u(FREZE, kalite), null, { tur: 'sayim_eksik' });
    assert.deepEqual(listelenen([ayir(1, 'sartli'), say, eksik('serbest'), don(4, 'serbest'), don(5, 'sartli')]), []);
    assert.deepEqual(listelenen([ayir(1, 'sartli'), say, eksik('serbest'), don(4, 'serbest', 2)]), [[4, 'hatali', 1]]);
    assert.deepEqual(listelenen([ayir(1, 'sartli'), say, eksik('red'), don(4, 'serbest')]), [[4, 'hatali', 1]]);
    assert.deepEqual(listelenen([ayir(1, 'sartli'), eksik('serbest'), don(4, 'serbest')]), [[4, 'hatali', 1]]);
  });
  test('hatalıya ayrılırken karar bekletilmeyen parça listelenir', () => {
    assert.deepEqual(listelenen([hareket(1, u(FREZE), u(FREZE, 'serbest', hatali), terminal), hareket(2, u(FREZE, 'red'), u(FREZE, 'sartli', hatali), terminal)]), [[2, 'hatali', 1]]);
  });
});
