import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BAKILACAK_IS_NEDENLERI } from '#paylasilan/sozlesme/stok.ts';
import { gecenSatiri, girmeyenSatiri, islemeyenLotSatiri, karisanSatiri, onceMi, satirSirasi, yerMetni } from './bakilacak-isler-kurallar.ts';
import type { GecenIs, GecenIsYeri } from './sorgular/bakilacak-isler/sorgular.ts';

// 5515. Numaralar uydurmadır.
const yer = (ek: Partial<GecenIsYeri>): GecenIsYeri => ({ opNo: null, lot: 'ORN-LT-1', yer: 'ORN-RAF', isler: null, cikis: null, kalite: 'serbest', adet: '2.50', ...ek });
const gecen = (ek: Partial<GecenIs>): GecenIs => ({ neden: 'gecmis', kok: 7, opNo: 10, adet: '3', red: 3, saglam: 5, bekleyen: 0, bekleyenOp: null, yeniden: 0, kol: null, oncekiAcik: false, yerler: [], ...ek });
const NOLAR = new Map([[8, 'ORN-IS-8'], [9, 'ORN-IS-9']]);

describe('bakılacak işlerin satırı (5515)', () => {
  test('parçanın yeri: rafta, üretimde, yolda, sevk edilmiş, başka işte', () => {
    assert.equal(yerMetni(yer({}), NOLAR), 'Ürün: 2,5 adet serbest, lot ORN-LT-1, ORN-RAF');
    assert.equal(yerMetni(yer({ opNo: 20, lot: null, kalite: 'karar_bekliyor' }), NOLAR), 'Üretimde, OP 20 sonrası: 2,5 adet karar bekliyor, ORN-RAF');
    assert.equal(yerMetni(yer({ cikis: 'yolda' }), NOLAR), 'Sevk için yolda: 2,5 adet, lot ORN-LT-1');
    assert.equal(yerMetni(yer({ cikis: 'sevk', yer: '22.12.2026' }), NOLAR), 'Sevk edildi: 2,5 adet, lot ORN-LT-1, son sevk 22.12.2026');
    assert.equal(yerMetni(yer({ cikis: 'uretime_sarf', yer: null, isler: [8, 9] }), NOLAR), 'Başka işte kullanıldı: 2,5 adet, lot ORN-LT-1, ORN-IS-8 ve 1 iş daha');
    assert.equal(yerMetni(yer({ cikis: 'uretime_sarf', yer: null, isler: null }), NOLAR), 'Başka işte kullanıldı: 2,5 adet, lot ORN-LT-1');
  });

  test('sevk edilen ve elde olan ayrı işaretlenir; yeri bilinmeyen elde sayılır', () => {
    const isaret = (yerler: GecenIsYeri[]) => { const s = gecenSatiri(gecen({ yerler }), NOLAR); return [s.sevkEdildi, s.elde]; };
    assert.deepEqual([isaret([]), isaret([yer({})]), isaret([yer({ cikis: 'sevk' })]), isaret([yer({ cikis: 'sevk' }), yer({ cikis: 'yolda' })])], [[false, true], [false, true], [true, false], [true, true]]);
    assert.deepEqual(gecenSatiri(gecen({ yeniden: 1 }), NOLAR).ayrinti, ['3 ret, 5 sağlam sayılmış', 'Bu işte 1 adet yeniden işlenmiş, geçenler onlar olabilir', 'Üretimde; yeri stokta izlenmiyor']);
  });

  test('takılı parçanın nedeni: önceki karar açık, işlenmemiş karar, katılmış kol', () => {
    const neden = (ek: Partial<GecenIs>) => gecenSatiri(gecen({ neden: 'takili', ...ek }), NOLAR).ayrinti[0];
    assert.equal(neden({ oncekiAcik: true }), 'Önceki operasyonun kararı verilmedi; vermeden önce bu operasyonun sayısını geri alın');
    assert.equal(neden({}), 'Karar verilmiş, parçaya işlenmemiş');
    assert.equal(neden({ kol: 'ORN-IS-7/1' }), 'ORN-IS-7/1 ana işe katıldı, kararı yazılamıyor');
  });

  test('eksik ürün adedi sayılandan girenin farkıdır; bilinmiyorsa ya da fark yoksa sayı uydurulmaz', () => {
    const miktar = (sayilan: number | null, giren: string) => girmeyenSatiri({ emirId: 1, malzemeId: 2, konumKod: 'ORN-IST', kalan: '30.000', sayilan, giren }).miktar;
    assert.deepEqual([miktar(6, '2.000'), miktar(null, '0'), miktar(6, '6.000')], ['4', null, null]);
  });

  test('önce bakılacaklar üsttedir, sonra iş ve operasyon sırası', () => {
    assert.deepEqual(BAKILACAK_IS_NEDENLERI.filter((n) => !onceMi(n)), ['kararda', 'takili', 'girmeyen']);
    const tam = <T extends { neden: (typeof BAKILACAK_IS_NEDENLERI)[number] }>(s: T, emirNo: string) => ({ ...s, once: onceMi(s.neden), emirNo, birim: null });
    const karisan = (opNo: number) => karisanSatiri({ neden: 'karismis', kok: 1, opNo, adet: '1', serbest: '1', kirmizi: '0', urunde: '0' });
    const l = [
      tam(gecenSatiri(gecen({ neden: 'takili' }), NOLAR), 'ORN-1'), tam(karisan(20), 'ORN-2'), tam(karisan(10), 'ORN-2'),
      tam(islemeyenLotSatiri({ uygunsuzluk: 'u', alisLotu: 'a', uretimLotu: 'l', emirId: 1, malzemeId: 2, miktar: '5' }), 'ORN-1'),
    ].sort(satirSirasi);
    assert.deepEqual(l.map((s) => [s.neden, s.opNo]), [['alis-lotu', null], ['karismis', 10], ['karismis', 20], ['takili', 10]]);
  });
});
