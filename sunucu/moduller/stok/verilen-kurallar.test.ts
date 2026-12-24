import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { acikAdimIhtiyaci, agactaVerilen, kapananIhtiyac, type AgacUyesi } from './verilen-kurallar.ts';

// 5023: verilenin bölünme ağacında dağılımı (saf). Miktarlar binde yerine tam sayı yazılır.
const uye = (id: number, ustId: number | null, cekilen: number, elde: number, ihtiyac = 0, birakilan = 0): AgacUyesi => ({ id, ustId, cekilen: BigInt(cekilen), elde: BigInt(elde), ihtiyac: BigInt(ihtiyac), birakilan: BigInt(birakilan) });
const dagilim = (...l: AgacUyesi[]): Record<number, number> => Object.fromEntries([...agactaVerilen(l)].map(([id, x]) => [id, Number(x)]));

describe('5023 emre verilen: ağaçtaki dağılım', () => {
  test('ham malzemeyi çeken emrindir; malzemenin durduğu parça değiştirmez', () => {
    assert.deepEqual(dagilim(uye(1, null, 45, 30, 45), uye(2, 1, 0, 15)), { 1: 45, 2: 0 });
    assert.deepEqual(dagilim(uye(1, null, 45, 0, 45), uye(2, 1, 0, 30), uye(3, 1, 0, 15)), { 1: 45, 2: 0, 3: 0 });
  });
  test('kola ham verilen üstün ihtiyacına geçmez', () => {
    assert.deepEqual(dagilim(uye(1, null, 0, 0, 45), uye(2, 1, 20, 20)), { 1: 0, 2: 20 });
  });
  test('ayrılanı kaldırılan miktar, malzemeyi elinde tutmayandan düşer; toplam elde olandır', () => {
    assert.deepEqual(dagilim(uye(1, null, 45, 0, 45)), { 1: 0 });
    assert.deepEqual(dagilim(uye(1, null, 45, 20, 45), uye(2, 1, 0, 15)), { 1: 35, 2: 0 });
    assert.deepEqual(dagilim(uye(1, null, 10, 0, 10), uye(2, 1, 15, 5, 15)), { 1: 0, 2: 5 });
  });
  test('emir bitince kendiliğinden bırakılan düşmez; elle kaldırılan düşer; bırakılan artan yaratmaz', () => {
    assert.deepEqual(dagilim(uye(1, null, 45, 0, 45), uye(2, 1, 0, 25, 0, 5), uye(3, 1, 0, 15)), { 1: 45, 2: 0, 3: 0 });
    assert.deepEqual(dagilim(uye(1, null, 45, 0, 45), uye(2, 1, 0, 25, 0, 5)), { 1: 30, 2: 0 });
    assert.deepEqual(dagilim(uye(1, null, 45, 40, 45, 10)), { 1: 45 });
    assert.deepEqual(dagilim(uye(1, null, 40, 40, 45, 10)), { 1: 40 });
  });
  test('bırakılan önce kendi emrinin açığını kapatır: kardeşin elle kaldırılanı kardeşte eksik görünür', () => {
    assert.deepEqual(dagilim(uye(1, null, 0, 0, 0), uye(2, 1, 30, 10, 30, 20), uye(3, 1, 15, 0, 15)), { 1: 0, 2: 30, 3: 0 });
  });
  test('kapanan ihtiyaç: çeken adım bitince karşılanmayan kısım; hiç çekilmemişse ihtiyaç durur', () => {
    assert.equal(kapananIhtiyac(50n, 45n, 0n), 5n);
    assert.equal(kapananIhtiyac(50n, 35n, 10n), 5n);
    assert.equal(kapananIhtiyac(45n, 45n, 10n), 0n);
    assert.equal(kapananIhtiyac(0n, 0n, 0n), 0n);
    assert.equal(kapananIhtiyac(45n, 0n, 0n), 0n);
  });
  test('işlenmiş hazır stoktan ayrılan önce tutanın, sonra üstlerinin açık ihtiyacına sayılır; kalanı tutanda durur', () => {
    assert.deepEqual(dagilim(uye(1, null, 30, 45, 45)), { 1: 45 });
    assert.deepEqual(dagilim(uye(1, null, 30, 30, 45), uye(2, 1, 0, 0), uye(3, 2, 0, 10)), { 1: 40, 2: 0, 3: 0 });
    assert.deepEqual(dagilim(uye(1, null, 45, 45, 45), uye(2, 1, 0, 7)), { 1: 45, 2: 7 });
    assert.deepEqual(dagilim(uye(1, null, 0, 0, 45), uye(2, 1, 0, 25, 10)), { 1: 15, 2: 10 });
  });
  test('5028 açık adımların çekmediği: biten adımın eksiği girmez; elle verilen önce biten adımın açığını kapatır', () => {
    const acik = (ihtiyac: bigint, biten: bigint, cekilen: bigint, bitende: bigint, elle: bigint): bigint => acikAdimIhtiyaci({ ihtiyac, biten, cekilen, bitende, elle });
    assert.equal(acik(45n, 0n, 20n, 0n, 0n), 25n, 'süren adım');
    assert.equal(acik(45n, 45n, 35n, 35n, 0n), 0n, 'kısa biten adım');
    assert.equal(acik(63n, 45n, 45n, 45n, 0n), 18n, 'sonraki adım başlamadı');
    assert.equal(acik(63n, 45n, 45n, 35n, 10n), 18n, 'elle verilen biten adımda harcandı');
    assert.equal(acik(63n, 45n, 55n, 45n, 10n), 8n, 'elle verilen sonraki adıma kaldı');
    assert.equal(acik(45n, 0n, 60n, 0n, 0n), 0n, 'fazla çekilen eksiye düşmez');
  });
});
