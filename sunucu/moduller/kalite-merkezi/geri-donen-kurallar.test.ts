import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { GeriDonen } from '../stok/disari.ts';
import { geriDonenMetni, katilanlar, type LotunGeriDoneni } from './geri-donen-kurallar.ts';

// 5488: geri dönen malzemenin uygunsuzluğa katılması (saf). Miktarlar binde tam sayıdır.
const g = (miktar: number, konumId = 10): GeriDonen =>
  ({ partiId: 1, lotNo: 'ORN-L-1', birim: 'kg', cikisZamani: '2026-12-29T08:00:00.000Z', konumId, statuId: null, kalite: 'serbest', miktar: BigInt(miktar * 1000), uretimEmriId: null });
const oz = (l: readonly GeriDonen[]): [number, number][] => l.map((d) => [d.konumId, Number(d.miktar) / 1000]);
const katil = (donenler: GeriDonen[], istenen: number | null): { katilan: [number, number][]; kalan: [number, number][] } => {
  const s = katilanlar(donenler, istenen === null ? null : BigInt(istenen * 1000));
  return { katilan: oz(s.katilan), kalan: oz(s.kalan) };
};

test('miktarı boş kayıt dönenin hepsini alır; yazılı kayıt yalnız eksiğini, sırayla', () => {
  assert.deepEqual(katil([g(20), g(25, 11)], null), { katilan: [[10, 20], [11, 25]], kalan: [] });
  assert.deepEqual(katil([g(20), g(25, 11)], 30), { katilan: [[10, 20], [11, 10]], kalan: [[11, 15]] });
  for (const istenen of [0, -5]) assert.deepEqual(katil([g(20)], istenen), { katilan: [], kalan: [[10, 20]] });
});

describe('geriDonenMetni', () => {
  const not = (o: Partial<LotunGeriDoneni>) => geriDonenMetni({ lotNo: 'ORN-L-1', katilan: [], kalan: [], dolu: [], kapanan: null, ...o });
  const metin = (o: Partial<LotunGeriDoneni>): string | null => not(o)?.metin ?? null;
  const katilan = [{ no: 'ORN-1', donenler: [g(30)] }];
  test('hepsi katıldı; katılan yok ve söyleyecek kayıt yok', () => {
    assert.equal(metin({ katilan }), 'Lot ORN-L-1: geri gelen 30 kg ORN-1 uygunsuzluğuna katıldı, kırmızı girdi.');
    assert.equal(metin({ kalan: [g(5)] }), null);
  });
  test('ayrılmış hatalı parça "geri gelen" değil "kararı verilen"dir (5504)', () => {
    const h = (n: number): GeriDonen => ({ ...g(n), kararli: true });
    assert.equal(metin({ katilan: [{ no: 'ORN-1', donenler: [h(2)] }] }), 'Lot ORN-L-1: kararı verilen 2 kg ORN-1 uygunsuzluğuna katıldı, kırmızı girdi.');
    assert.match(metin({ kalan: [h(2)], dolu: ['ORN-1'] })!, /^Lot ORN-L-1: kararı verilen 2 kg serbest girdi;/);
  });
  test('miktarı dolan kayıt ve kapanmış kayıt: serbest giren miktar ve yapılacak iş söylenir', () => {
    assert.equal(metin({ katilan, kalan: [g(15)], dolu: ['ORN-1'], kapanan: { no: 'ORN-0', karar: 'Hurda' } }),
      'Lot ORN-L-1: geri gelen 30 kg ORN-1 uygunsuzluğuna katıldı, kırmızı girdi. Kalan 15 kg serbest girdi; kaydın miktarı doldu. Kaliteye haber verin: o da uygunsuzsa kayıttaki miktar artırılsın.');
    assert.equal(metin({ kalan: [g(15)], dolu: ['ORN-1'] }),
      'Lot ORN-L-1: geri gelen 15 kg serbest girdi; açık uygunsuzluğun (ORN-1) miktarı doldu. Kaliteye haber verin: o da uygunsuzsa kayıttaki miktar artırılsın.');
    assert.equal(metin({ kalan: [g(45)], kapanan: { no: 'ORN-0', karar: 'Hurda' } }),
      'Lot ORN-L-1: geri gelen 45 kg serbest girdi; lot ORN-0 uygunsuzluğunda "Hurda" kararı aldı. Kaliteye haber verin: o da uygunsuzsa yeni uygunsuzluk açılsın.');
    assert.deepEqual([{ katilan }, { katilan, kalan: [g(15)], dolu: ['ORN-1'] }].map((o) => not(o)?.serbest), [false, true]);
  });
});
