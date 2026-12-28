import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KararOncesiIslem } from './kurallar.ts';
import { kararBekleyenAdimlar, kararBeklerkenMetni, kararOncesiIslemIhlali } from './kurallar.ts';

type Adim = Parameters<typeof kararBekleyenAdimlar>[1][number];
type Kayit = Parameters<typeof kararBekleyenAdimlar>[2][number];
const adim = (id: number, opNo: number, sira: number, ek: Partial<Adim> = {}): Adim => ({ id, opNo, sira, tur: 'rota', bagimlilik: 'bagli', onculler: null, ...ek });
const kayit = (ek: Partial<Kayit> = {}): Kayit => ({ uretimEmriId: 1, hedefEmirId: 1, isEmriId: 20, opNo: 20, kaliteIsEmriId: 21, reworkIsEmriId: 22, tekrarIsEmriId: 23, adet: 9, karar: null, ...ek });
const liste = (emir: number, a: Adim[], k: Kayit[]) => [...kararBekleyenAdimlar(emir, a, k)].map(([id, b]) => `${String(id)} ${b.tur} ${String(b.adet)}`);

// Emrin kendisi: 10, 20 (hatalı), 21 kalite, 22 rework, 23 tekrar, 30.
const KOK = [
  adim(10, 10, 1), adim(20, 20, 2), adim(21, 21, 3, { tur: 'ek', bagimlilik: 'bagimsiz' }),
  adim(22, 22, 4, { tur: 'rework' }), adim(23, 23, 5, { tur: 'rework' }), adim(30, 30, 6),
];
// Bölünen iş: 15 kalite, 16 rework, 20 tekrar, 30 kopyalanan sonraki.
const KOL = [adim(115, 15, 1, { tur: 'ek' }), adim(116, 16, 2, { tur: 'rework' }), adim(120, 20, 3), adim(130, 30, 4)];
const kol = (ek: Partial<Kayit> = {}) => kayit({ hedefEmirId: 2, kaliteIsEmriId: 115, reworkIsEmriId: 116, tekrarIsEmriId: 120, adet: 2, ...ek });

describe('5458 karar bekleyen adımlar', () => {
  test('bütün parça hatalı: rework ve tekrar parçayı, bağlı sonraki adım kararı bekler; öncekiler beklemez', () => {
    assert.deepEqual(liste(1, KOK, [kayit()]), ['22 parca 9', '23 parca 9', '30 sonraki 9']);
  });
  test('bağımsız adım beklemez', () => {
    assert.deepEqual(liste(1, [...KOK, adim(40, 40, 7, { bagimlilik: 'bagimsiz' })], [kayit()]), ['22 parca 9', '23 parca 9', '30 sonraki 9']);
  });
  test('bölünen iş: kaliteden sonraki bütün adımlar bekler, ana iş beklemez', () => {
    assert.deepEqual(liste(2, KOL, [kol()]), ['116 parca 2', '120 parca 2', '130 parca 2']);
    assert.deepEqual(liste(1, KOK, [kol()]), []);
  });
  test('iki kaydın adedi toplanır', () => {
    assert.deepEqual(liste(2, KOL, [kol(), kol({ adet: 3 })]), ['116 parca 5', '120 parca 5', '130 parca 5']);
  });
  test('karar: rework beklemez; hurda bütün adımları, kabul tekrar adımına kadar olanı parçasız bırakır', () => {
    assert.deepEqual(liste(2, KOL, [kol({ karar: 'rework' })]), []);
    assert.deepEqual(liste(2, KOL, [kol({ karar: 'hurda', reworkIsEmriId: null, tekrarIsEmriId: null })]), ['116 cikti 2', '120 cikti 2', '130 cikti 2']);
    assert.deepEqual(liste(2, KOL, [kol({ karar: 'kabul', reworkIsEmriId: null, tekrarIsEmriId: null })]), ['116 cikti 2', '120 cikti 2']);
    assert.deepEqual(liste(1, KOK, [kayit({ karar: 'kabul', reworkIsEmriId: null, tekrarIsEmriId: null })]), ['22 cikti 9', '23 cikti 9']);
  });
  test('ileti bekleyeni ve eylemi söyler', () => {
    assert.equal(kararBeklerkenMetni({ tur: 'parca', adet: 2 }, 20, 'baslat'), '2 parça kalite kararı bekliyor; karar gelmeden OP 20 başlamaz.');
    assert.equal(kararBeklerkenMetni({ tur: 'sonraki', adet: 9 }, 30, 'say'), 'Bütün parça kalite kararı bekliyor; karar gelmeden OP 30 sayılmaz.');
    assert.equal(kararBeklerkenMetni({ tur: 'sonraki', adet: 7 }, 30, 'say', 2), '7 parça kalite kararı bekliyor; karar gelmeden OP 30 için yalnız gelen 2 parça sayılır.');
    assert.equal(kararBeklerkenMetni({ tur: 'cikti', adet: 2 }, 20, 'say'), 'OP 20 için parça kalmadı: 2 parçanın kalite kararı verildi. Adımı 0 adetle bitirin.');
  });
});

describe('5458 karar gelmeden işlenmiş parça', () => {
  const islem = (ek: Partial<KararOncesiIslem> = {}): KararOncesiIslem => ({ opNo: 20, tur: 'parca', sayilan: 0, red: 0, hatali: 0, fasonda: 0, giren: 0, ...ek });
  const HEPSI = ['hurda', 'red', 'kabul', 'sartli_kabul'] as const;
  test('işlenmemiş adım kararı durdurmaz; rework hiçbir hâlde durmaz', () => {
    for (const k of HEPSI) assert.equal(kararOncesiIslemIhlali(k, [islem()]), null);
    assert.equal(kararOncesiIslemIhlali('rework', [islem({ sayilan: 2, red: 1, hatali: 1, fasonda: 1 })]), null);
  });
  test('sayılmış, reddedilmiş, yeniden ayrılmış ve fasona gitmiş parça kararı durdurur, yolu söyler', () => {
    for (const k of HEPSI) {
      assert.match(kararOncesiIslemIhlali(k, [islem({ sayilan: 2 })])!, /2 parça kalite kararı gelmeden sayılmış.*0'a indirsin ya da kararı Rework verin/);
      assert.match(kararOncesiIslemIhlali(k, [islem({ sayilan: 1, red: 1 })])!, /ilk parçada reddedilmiş\. Bu kararı Rework verin/);
      assert.match(kararOncesiIslemIhlali(k, [islem({ hatali: 1 })])!, /yeniden hatalı ayrılmış\. Bu kararı Rework verin/);
      assert.match(kararOncesiIslemIhlali(k, [islem({ fasonda: 1 })])!, /fasona gönderilmiş\. Bu kararı Rework verin/);
    }
  });
  test('sonraki adımın sayımı yalnız parça ayrılınca durdurur; kararı beklenmeyen parçadan gelen kadarı durdurmaz', () => {
    const s = islem({ opNo: 30, tur: 'sonraki', sayilan: 3 });
    for (const k of ['kabul', 'sartli_kabul'] as const) assert.equal(kararOncesiIslemIhlali(k, [s]), null);
    for (const k of ['hurda', 'red'] as const) {
      assert.match(kararOncesiIslemIhlali(k, [s])!, /OP 30 üzerinde 3 parça/);
      assert.equal(kararOncesiIslemIhlali(k, [{ ...s, giren: 3 }]), null);
      assert.notEqual(kararOncesiIslemIhlali(k, [{ ...s, giren: 2 }]), null);
    }
  });
});
