import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { artikPayi, gonderilecek, kapatabilen } from './durulma.ts';
import type { Bakiye, Durum, Emir } from './durum.ts';

const emir = (id: number, durum: string, ustId: number | null = null): Emir => ({ id, no: `E${String(id)}`, adet: 10, durum, surum: 1, ustId, birlestigiId: null, isler: [] });
const satir = (konumId: number, partiId: number | null, miktar: number, ek: Partial<Bakiye>): Bakiye =>
  ({ malzemeId: 1, tur: 'hammadde', konumId, konumTur: 'istasyon', istasyonId: konumId, partiId, statuId: 100, kalite: 'serbest', miktar, yolda: 0, sahipler: [], borclular: [], ...ek });
// Emir 1 bitti, 2 onun kolu, 3 başka iş.
const durum = (...bakiyeler: Bakiye[]): Durum => ({
  emirler: [emir(1, 'bitti'), emir(2, 'bitti', 1), emir(3, 'basladi')], bakiyeler, konumlar: [], yoldakiler: [], teslimAlinanlar: [], hatalilar: [], hareketler: [], sayimlar: [], sayimFarklari: [],
  rezerveler: [], statuler: [], kartlar: [], bekleyenler: [], sevkler: [], fasonGidisleri: [], fasonKontrolleri: [], satisSatirlari: [], alisSatirlari: [], alisOnerileri: [], gelenMallar: [], planIsleri: [], plansizIsler: [], tezgahlar: [], taslaklar: [], istekler: [], araba: [], finans: null, noktaId: null, fasoncular: [], hammaddeNo: 1, mamulNo: 2,
});

describe('Dizi kapatılırken', () => {
  test('sayılmadan biten adet kadar artık açıklanır, payı aşan açıklanmaz', () => {
    const artigi = artikPayi(new Map([['E1', 2]]));
    assert.equal(artigi('E1', 2.5), true);
    assert.equal(artigi('E1', 5), false);
    assert.equal(artigi('E1', 2.5), true);
    assert.equal(artigi('E1', 2.5), false);
    assert.equal(artigi('E2', 2.5), false);
  });

  test('biten emrin parçası ailesinin hedefteki eksisi kadar gönderilir, süren işinki bütün gider', () => {
    const kaynak = satir(5, 7, 12.5, { sahipler: [{ emirId: 1, miktar: 12.5 }] });
    const d = durum(kaynak, satir(6, null, -10, { borclular: [{ emirId: 2, miktar: 7.5 }, { emirId: 3, miktar: 2.5 }] }));
    assert.equal(gonderilecek(d, kaynak, { emirId: 1, miktar: 12.5 }, 6), 7.5);
    assert.equal(gonderilecek(d, kaynak, { emirId: 3, miktar: 12.5 }, 6), 12.5);
  });

  test('biten emrin hedefte eksisi yoksa miktar kısılmaz; kararı sunucu verir', () => {
    const kaynak = satir(5, 7, 5, { sahipler: [{ emirId: 1, miktar: 5 }] });
    assert.equal(gonderilecek(durum(kaynak), kaynak, { emirId: 1, miktar: 5 }, 6), 5);
  });

  test('yandaki parça yalnız borçlu ailenin ya da kimsenin değilse eksiyi kapatabilir', () => {
    const eksi = satir(6, null, -2.5, { borclular: [{ emirId: 1, miktar: 2.5 }] });
    const d = durum(eksi);
    assert.equal(kapatabilen(d, eksi, satir(6, 7, 12.5, { sahipler: [{ emirId: 3, miktar: 12.5 }] })), 0);
    assert.equal(kapatabilen(d, eksi, satir(6, 7, 5, { sahipler: [{ emirId: 2, miktar: 5 }] })), 5);
    assert.equal(kapatabilen(d, eksi, satir(6, 7, 5, { sahipler: [{ emirId: 3, miktar: 2.5 }] })), 2.5);
  });

  test('ailenin borçlu olmayan koluna ayrılmış parça eksiyi kapatamaz; ayrılan başka satırda duruyorsa kapatır', () => {
    const eksi = satir(6, null, -2.5, { borclular: [{ emirId: 1, miktar: 2.5 }] });
    const yan = satir(6, 7, 5, { sahipler: [{ emirId: 1, miktar: 5 }] });
    const ayrilan = (emirId: number): Durum['rezerveler'] => [{ malzemeId: 1, statuId: 100, emirId, miktar: 5 }];
    const d = (emirId: number, ...bakiyeler: Bakiye[]): Durum => ({ ...durum(eksi, yan, ...bakiyeler), rezerveler: ayrilan(emirId) });
    assert.equal(kapatabilen(d(2), eksi, yan), 0);
    assert.equal(kapatabilen(d(2, satir(5, 7, 5, { sahipler: [{ emirId: 2, miktar: 5 }] })), eksi, yan), 5);
    assert.equal(kapatabilen(d(1), eksi, yan), 5, 'borçlunun kendi ayırması eksiyi kapatır');
    assert.equal(kapatabilen(d(3), eksi, yan), 5, 'başka işin ayırması aileden düşmez');
  });
});
