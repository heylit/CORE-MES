import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type AlanIs, altParcaSona, kullanilabilirMi, kullanilabilirOnce, uygunsuzMalzemeIletisi } from './alis-sirasi-kurallar.ts';

// 5511: aynı adı taşıyan satırlar yer değiştirir; adlar ve yerler durduğu gibi kalır.
const IS = 7, KOL = 8, UST = 9, BASKA = 10, K: Record<string, KaliteDurumu> = { s: 'serbest', p: 'sartli', b: 'karar_bekliyor', r: 'red' };
const is = (g: Partial<AlanIs> = {}): AlanIs => ({ uretimEmriId: IS, katilanlar: [KOL], hamMadde: false, okutulan: [], baslatilan: [], isinNeti: () => false, ...g });
// 's1' serbest, lot 1. Lot işindir; ek: lotun emri (null: emre bağlı değil), yeri, işin payı.
const satir = (ad: string, ek: { emri?: number | null; yer?: number; kendi?: true } = {}) =>
  ({ ad, konumId: ek.yer ?? 1, partiId: Number(ad.slice(1)), partiEmriId: ek.emri === undefined ? IS : ek.emri, kaliteDurumu: K[ad[0]!]!, ...(ek.kendi === undefined ? {} : { kendi: ek.kendi }) });
type Deneme = ReturnType<typeof satir>;
const sira = (l: readonly Deneme[], g?: Partial<AlanIs>): string => kullanilabilirOnce(l, is(g)).map((x) => x.ad).join(' ');
const satirlar = (adlar: string, ek?: Parameters<typeof satir>[1]): Deneme[] => adlar.split(' ').map((ad) => satir(ad, ek));

describe('5511 girdinin sırası (saf)', () => {
  test('işin lotunda önce serbest ve şartlı, sonra bekleyen, en son kırmızı; aynı hâldekiler ve bir bütün sağlam liste sırasını korur', () => {
    assert.equal(sira(satirlar('r1 b1 p1 s1 r2 s2 b2 p2')), 'p1 s1 s2 p2 b1 b2 r1 r2');
    assert.equal(sira(satirlar('p3 s1 p2')), 'p3 s1 p2');
    assert.deepEqual([K['s'], K['p'], K['b'], K['r']].map((k) => kullanilabilirMi(k!)), [true, true, false, false]);
  });
  test('birleşmiş kolun lotu işinkiyle birdir; üst işin ve başka işin lotu ayrıdır', () => {
    assert.equal(sira([satir('r1'), satir('s2', { emri: KOL })]), 's2 r1');
    for (const emri of [UST, BASKA]) assert.equal(sira([satir('r1'), satir('s2', { emri })]), 'r1 s2');
    assert.equal(sira([satir('r1', { emri: UST }), satir('s2', { emri: UST })]), 's2 r1');
  });
  test('emre bağlı olmayan lotta: ayrılmamış sağlam yarı mamul başka işin olabilir, kırmızının yerine geçmez; işin payı ve işin netinden alınan yer geçer', () => {
    const [kirmizi, saglam] = [satir('r1', { emri: null }), satir('s1', { emri: null })];
    assert.equal(sira([kirmizi, saglam]), 'r1 s1');
    assert.equal(sira([kirmizi, { ...saglam, kendi: true as const }]), 's1 r1');
    assert.equal(sira([kirmizi, saglam], { isinNeti: (k) => k === 1 }), 's1 r1');
    assert.equal(sira([kirmizi, saglam], { isinNeti: (k) => k === 2 }), 'r1 s1');
  });
  test('ham maddede hiçbir işe ayrılmamış sağlam lot, işin reddedilmiş lotunun yerine geçer; başka işe verilmiş lot geçmez', () => {
    assert.equal(sira([satir('r1'), satir('s2', { emri: null })], { hamMadde: true }), 's2 r1');
    assert.equal(sira([satir('r1'), satir('s2', { emri: BASKA })], { hamMadde: true }), 'r1 s2');
  });
  test('kişinin sayımda ya da başlatırken okuttuğu lot öteki lotlarla yer değiştirmez; kendi içinde yine önce sağlam', () => {
    assert.equal(sira(satirlar('r1 s2'), { okutulan: [1] }), 'r1 s2');
    assert.equal(sira(satirlar('r1 s2'), { baslatilan: [1] }), 'r1 s2');
    assert.equal(sira(satirlar('r1 s1 b2 s2'), { okutulan: [1] }), 's1 r1 s2 b2');
    assert.equal(sira(satirlar('r1 r2 s1 s2 s3'), { okutulan: [1], baslatilan: [2] }), 's1 s2 r1 r2 s3');
  });
  test('istasyondaki ile önceki istasyondaki yer değiştirmez', () => {
    assert.equal(sira([satir('r1'), satir('s2', { yer: 2 }), satir('r3', { yer: 2 }), satir('s4', { yer: 2 })]), 'r1 s2 s4 r3');
  });

  test('alt işin kararsız ya da reddedilmiş parçası sona ayrılır, önce bekleyen; kişinin söylediği lot yerinde kalır (5830)', () => {
    const l = [satir('r1', { emri: KOL }), satir('b2', { emri: KOL }), satir('s3', { emri: KOL }), satir('r4'), satir('s5')];
    const ayir = (soylenen: readonly number[]): string[] => Object.values(altParcaSona(l, { altIsler: [KOL], soylenen })).map((x) => x.map((y) => y.ad).join(' '));
    assert.deepEqual(ayir([]), ['s3 r4 s5', 'b2 r1']);
    assert.deepEqual(ayir([1]), ['r1 s3 r4 s5', 'b2']);
  });

  test('ekran iletisi lotları, hâlini ve ne yapılacağını söyler', () => {
    const lot = (ad: string, red: boolean, bekleyen: boolean) => ({ ad, red, bekleyen });
    assert.equal(uygunsuzMalzemeIletisi([lot('UL-1', true, false)], true),
      'İstasyonda bu işin reddedilmiş malzemesi var (UL-1). Parçayı ondan işlediyseniz sayımı geri alın, malzeme kartını okutup yeniden sayın.');
    assert.equal(uygunsuzMalzemeIletisi([lot('UL-1', false, true)], false),
      'İstasyonda bu işin kararı beklenen malzemesi var (UL-1). Parçayı ondan işlediyseniz kaliteye bildirin.');
    assert.equal(uygunsuzMalzemeIletisi([lot('UL-1', true, false), lot('UL-2', false, true)], true),
      'İstasyonda bu işin reddedilmiş ya da kararı beklenen malzemesi var (UL-1, UL-2). Parçayı ondan işlediyseniz sayımı geri alın, malzeme kartını okutup yeniden sayın.');
  });
});
