import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { donenMetni, girdigiHal, kararliLotaDondu, netDonenler, type GeriDonen, type LotSatiri, type YazilanHareket } from './geri-donen-kurallar.ts';

// 5488: elle geri alınan çıkışla ne döndü (saf). Miktarlar binde tam sayıdır.
const LOT = { partiId: 1, lotNo: 'ORN-L-1', birim: 'kg', cikisZamani: '2026-12-29T08:00:00.000Z' };
const hareket = (yon: 'girdi' | 'cikti', miktar: number, ek: { konum?: number; kalite?: KaliteDurumu; statu?: number; parti?: number; hedefParti?: number } = {}): YazilanHareket => {
  const { konum = 10, kalite = 'serbest', statu = null, parti = 1, hedefParti = null } = ek, girdi = yon === 'girdi';
  return {
    partiId: parti, hedefPartiId: hedefParti, kaynakKonumId: girdi ? null : konum, hedefKonumId: girdi ? konum : null, kaynakStatuId: girdi ? null : statu, hedefStatuId: girdi ? statu : null,
    kaynakKaliteDurumu: girdi ? null : kalite, hedefKaliteDurumu: girdi ? kalite : null, miktar: BigInt(miktar * 1000), uretimEmriId: null,
  };
};
const satir = (miktar: number, ek: Partial<Omit<LotSatiri, 'miktar' | 'yolda'>> & { yolda?: number } = {}): LotSatiri =>
  ({ partiId: 1, konumId: 10, statuId: null, kalite: 'serbest', ...ek, miktar: BigInt(miktar * 1000), yolda: BigInt((ek.yolda ?? 0) * 1000) });
const oz = (l: readonly GeriDonen[]): [number, string, number][] => l.map((d) => [d.konumId, d.kalite, Number(d.miktar) / 1000]);
const donen = (yazilan: YazilanHareket[], satirlar: LotSatiri[]): [number, string, number][] => oz(netDonenler(yazilan, satirlar, [LOT]));

describe('netDonenler', () => {
  test('dönen, girdiği satırın hâliyle okunur', () => {
    assert.deepEqual(donen([hareket('girdi', 45)], [satir(60)]), [[10, 'serbest', 45]]);
    assert.deepEqual(donen([hareket('girdi', 45, { kalite: 'sartli' })], [satir(45, { kalite: 'sartli' })]), [[10, 'sartli', 45]]);
  });
  test('düzeltmede yeniden çıkan düşülür: yalnız fark dönmüştür', () => {
    assert.deepEqual(donen([hareket('girdi', 45), hareket('cikti', 40)], [satir(20)]), [[10, 'serbest', 5]]);
    assert.deepEqual(donen([hareket('girdi', 45), hareket('cikti', 45, { konum: 11 })], [satir(60)]), []);
  });
  test('eksiyi kapatan ve yoldaki teslime ayrılan miktar dönmüş sayılmaz', () => {
    assert.deepEqual(donen([hareket('girdi', 45)], [satir(35)]), [[10, 'serbest', 35]]);
    assert.deepEqual(donen([hareket('girdi', 45)], [satir(50, { yolda: 20 })]), [[10, 'serbest', 30]]);
    assert.deepEqual(donen([hareket('girdi', 45)], [satir(-5)]), []);
  });
  test('aynı satıra dönen iki hareket satırdaki miktarı birlikte aşmaz', () => {
    assert.deepEqual(donen([hareket('girdi', 20), hareket('girdi', 25)], [satir(30)]), [[10, 'serbest', 20], [10, 'serbest', 10]]);
  });
  test('kırmızı ya da bekleyen dönen, taşıma ve lotsuz hareket alınmaz', () => {
    assert.deepEqual(donen([hareket('girdi', 5, { kalite: 'red' })], [satir(5, { kalite: 'red' })]), []);
    assert.deepEqual(donen([hareket('girdi', 5, { kalite: 'karar_bekliyor' })], [satir(5, { kalite: 'karar_bekliyor' })]), []);
    assert.deepEqual(donen([{ ...hareket('girdi', 5), kaynakKonumId: 11 }], [satir(5)]), []);
    assert.deepEqual(donen([{ ...hareket('girdi', 5), partiId: null }], [satir(5)]), []);
  });
  test('lotu değiştiren hareket hangi lota girdiyse onunla okunur', () => {
    assert.deepEqual(donen([hareket('girdi', 5, { parti: 2, hedefParti: 1 })], [satir(5)]), [[10, 'serbest', 5]]);
    assert.deepEqual(donen([hareket('girdi', 5, { parti: 1, hedefParti: 2 })], [satir(5)]), []);
  });
  test('işlenmiş parça ile ham malzeme ayrı satırlardır', () => {
    assert.deepEqual(donen([hareket('girdi', 5, { statu: 7 })], [satir(50), satir(5, { statuId: 7 })]), [[10, 'serbest', 5]]);
    assert.deepEqual(donen([hareket('girdi', 5, { statu: 7 })], [satir(50)]), []);
  });
});

describe('söylenen metin', () => {
  const g = (miktar: number, kalite: GeriDonen['kalite'] = 'serbest'): GeriDonen => ({ ...LOT, konumId: 10, statuId: null, kalite, miktar: BigInt(Math.round(miktar * 1000)), uretimEmriId: null });
  test('miktarlar toplanır, ondalık virgülle yazılır; hal hepsi şartlıysa şartlıdır', () => {
    assert.deepEqual([donenMetni([g(1.25), g(2)]), donenMetni([g(45)])], ['3,25 kg', '45 kg']);
    assert.deepEqual([girdigiHal([g(1, 'sartli')]), girdigiHal([g(1, 'sartli'), g(1)])], ['şartlı', 'serbest']);
  });
  test('uygunsuzluğu olmayan lot: kırmızısı ya da bekleyeni varsa söylenir, yoksa susulur', () => {
    assert.equal(kararliLotaDondu([g(45)], [satir(60)]), null);
    assert.equal(kararliLotaDondu([], [satir(5, { kalite: 'red' })]), null);
    assert.equal(kararliLotaDondu([g(45)], [satir(5, { kalite: 'red', partiId: 2 })]), null);
    for (const kalite of ['red', 'karar_bekliyor'] as const) assert.equal(kararliLotaDondu([g(45)], [satir(5, { kalite })]),
      'Lot ORN-L-1: reddedilmiş ya da kararını bekleyen parçası var. Geri gelen 45 kg serbest girdi; kullanmadan önce kalite kontrol etsin.');
  });
});
