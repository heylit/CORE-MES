import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type EksiOlayi, kararAlanEngeli, kirmizidanOncekiEksi, serbestOlmayanEksiEngeli, sonradanKararAlan, type KaliteHareketi } from './kurallar.ts';

test('serbest olmayan satır: yeterse ve serbestte engel yok; eksi satır sıfır yazılır', () => {
  const e = (kalite: 'serbest' | 'red' | 'sartli' | 'karar_bekliyor', mevcut: string, miktar: string, birim: string | null = null) => serbestOlmayanEksiEngeli({ kalite, mevcut, miktar, birim, eylem: 'çıkarılamaz' });
  assert.equal(e('serbest', '1', '5'), null);
  assert.equal(e('red', '2.000', '2'), null);
  assert.equal(e('red', '2.000', '5'), 'Bu gözde bu lottan 2 adet red stok var, 5 adet çıkarılamaz. Eksi onayı yalnız serbest stokta geçer.');
  assert.match(e('sartli', '-3', '1', 'kg')!, /lottan 0 kg şartlı kabul stok var, 1 kg/);
  assert.match(e('karar_bekliyor', '2.500', '3', 'kg')!, /2,5 kg kalite kararı bekleyen stok/);
});

test('sonradan karar alan: hareketten sonra serbestlikten çıkıp dönmeyen miktar', () => {
  const h = (id: number, kaynak: KaliteHareketi['kaynak'], hedef: KaliteHareketi['hedef'], miktar: number, geriAlinanId: number | null = null): KaliteHareketi => ({ id, geriAlinanId, miktar: String(miktar), kaynak, hedef });
  const n = (l: KaliteHareketi[]): number => Number(sonradanKararAlan(l, 10)) / 1000;
  assert.equal(n([]), 0);
  assert.equal(n([h(9, 'serbest', 'red', 5)]), 0, 'önceki karar sayılmaz');
  assert.equal(n([h(11, 'serbest', 'red', 5)]), 5);
  assert.equal(n([h(11, 'serbest', 'red', 5), h(12, 'red', 'serbest', 2)]), 3);
  assert.equal(n([h(12, 'red', 'serbest', 5), h(11, 'serbest', 'red', 5)]), 0, 'sıra numaradandır');
  assert.equal(n([h(11, 'serbest', 'karar_bekliyor', 5), h(12, 'karar_bekliyor', 'red', 5)]), 5, 'karar bekleyenden redde geçiş ikinci kez sayılmaz');
  assert.equal(n([h(11, 'serbest', 'red', 5), h(12, 'red', null, 5)]), 5, 'fireye çıkan serbest kalmış sayılmaz');
  assert.equal(n([h(11, 'serbest', 'red', 5), h(12, 'red', null, 5), h(13, null, 'red', 5, 12), h(14, 'red', 'serbest', 5)]), 0);
  assert.equal(n([h(8, 'serbest', 'red', 5), h(9, 'red', null, 5), h(13, null, 'red', 5, 9)]), 0, 'eski firenin geri alınması yeni karar değildir');
  assert.equal(n([h(8, 'serbest', 'red', 5), h(9, 'red', null, 5), h(11, 'serbest', 'red', 5), h(13, null, 'red', 5, 9), h(14, 'red', 'serbest', 5)]), 5, 'dönen eski parça bırakılınca yeni red durur');
  assert.equal(n([h(8, 'serbest', 'red', 3), h(11, 'serbest', 'red', 3), h(12, 'red', 'serbest', 3)]), 3, 'bırakılan eski parça yeni reddi örtmez');
  assert.equal(n([h(8, 'serbest', 'red', 3), h(11, 'serbest', 'red', 3), h(12, 'red', 'serbest', 5)]), 1);
  assert.equal(n([h(11, null, 'red', 4)]), 4, 'red olarak giren');
  assert.equal(n([h(11, null, 'red', 4), h(12, 'red', null, 4, 11)]), 0);
  assert.equal(n([h(11, 'red', 'red', 4)]), 0);
});

test('ileti miktarı ve birimi yazar; sıfırda engel yok', () => {
  assert.equal(kararAlanEngeli(0n, null), null);
  assert.match(kararAlanEngeli(2500n, 'kg')!, /^Bu hareketten sonra bu lottan 2,5 kg reddedildi, .* Eksi onayı kalite kararını aşmaz/);
});

test('kırmızıdan önce sayılıp açık kalan eksi: sağlam parça eskiyi, kırmızı parça ve geri alınan sayım yeniyi kapatır', () => {
  const n = (...l: [EksiOlayi, number, boolean][]): number => Number(kirmizidanOncekiEksi(l.map(([tur, miktar, sonra]) => ({ tur, miktar: BigInt(miktar), sonra }))));
  assert.equal(n(), 0);
  assert.equal(n(['eksi', 2, false], ['eksi', 3, true]), 2);
  assert.equal(n(['eksi', 2, false], ['kapanis', 2, false], ['eksi', 2, true]), 0, 'kırmızıdan önce kapanmış');
  assert.equal(n(['eksi', 1, false], ['geri', 1, false], ['eksi', 2, true]), 0, 'kırmızıdan önce geri alınmış');
  assert.equal(n(['eksi', 2, false], ['eksi', 3, true], ['kapanis', 1, true]), 1);
  assert.equal(n(['eksi', 2, false], ['eksi', 3, true], ['geri', 3, true]), 2);
  assert.equal(n(['eksi', 2, false], ['eksi', 3, true], ['geri', 4, true]), 1);
  assert.equal(n(['eksi', 2, false], ['eksi', 3, true], ['kirmizi', 3, true]), 2);
  assert.equal(n(['eksi', 2, false], ['kapanis', 5, true]), 0, 'fazlası eksiye çevrilmez');
});
