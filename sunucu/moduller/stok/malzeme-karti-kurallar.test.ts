import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  etiketKarsiliyor, geridenAra, girdiKalemleri, hataliParcaLotuMu, hataliPayiLottaMi, hataliPayiniDus, istasyonHatalilari, KART_HATALI_LOT, KART_KABUL_EDILDI, kartLotEngeli, kartSatiri, type HataliPayi,
} from './malzeme-karti-kurallar.ts';

const satir = (miktar: number, statuId: number | null = null, konumId = 1, malzemeId = 7) => ({ malzemeId, statuId, konumId, miktar: BigInt(miktar) });
const pay = (miktar: number, x: Partial<HataliPayi> = {}): HataliPayi => ({ malzemeId: 7, statuId: null, konumId: 1, adet: 1, miktar: BigInt(miktar), ...x });
const sade = (l: readonly { statuId: number | null; konumId: number; miktar: bigint }[]) => l.map((s) => [s.statuId, s.konumId, Number(s.miktar)]);

describe('stok: malzeme kartı kuralları (5346)', () => {
  test('hatalı parçanın lotu numarasından tanınır; rework, bölünen ve ana lot kart ister', () => {
    for (const ek of ['H', 'H02', 'H10', 'H1', 'K1', 'W1-H']) assert.equal(hataliParcaLotuMu(`UL-2600001-${ek}`), true, ek);
    for (const no of ['UL-2600001', 'UL-2600001-A', 'UL-2600001-W1', 'UL-2600001-A-B', null]) assert.equal(hataliParcaLotuMu(no), false, String(no));
    assert.equal(kartLotEngeli({ uretimLotNo: 'UL-1-H', kaliteKarari: null }), KART_HATALI_LOT);
    assert.equal(kartLotEngeli({ uretimLotNo: 'UL-1-H', kaliteKarari: 'red' }), KART_HATALI_LOT);
    assert.equal(kartLotEngeli({ uretimLotNo: 'UL-1-H', kaliteKarari: 'sartli_kabul' }), KART_KABUL_EDILDI);
    assert.equal(kartLotEngeli({ uretimLotNo: 'UL-1-W1', kaliteKarari: null }), null);
  });

  test('pay yalnız kararsız ve red kayıtta lottadır', () => {
    assert.deepEqual([null, 'red', 'hurda', 'rework', 'kabul', 'sartli_kabul'].map(hataliPayiLottaMi), [true, true, false, false, false, false]);
  });

  test('aynı malzeme ve statü iki kez gelirse büyüğü alınır; ayrı statü ayrı kalemdir', () => {
    assert.deepEqual(girdiKalemleri([pay(2), pay(5), pay(3, { statuId: 4 })]).map((k) => [k.statuId, Number(k.miktar)]), [[null, 5], [4, 3]]);
  });

  test('pay önce hatalının istasyonundan, yetmezse öteki satırdan düşer; satır eksiye inmez, karşılığı olmayan pay düşülmez', () => {
    assert.deepEqual(sade(hataliPayiniDus([satir(4000, null, 2), satir(1000, null, 1)], [pay(3000, { adet: 3 })])), [[null, 2, 2000]]);
    assert.deepEqual(sade(hataliPayiniDus([satir(4000, null, 2), satir(5000, null, 1)], [pay(3000, { adet: 3 })])), [[null, 2, 4000], [null, 1, 2000]]);
    assert.deepEqual(sade(hataliPayiniDus([satir(4000, null, 2)], [pay(1000, { konumId: null })])), [[null, 2, 3000]], 'istasyonsuz (fason) adım');
    assert.deepEqual(sade(hataliPayiniDus([satir(2000)], [pay(3000, { adet: 3 })])), []);
    assert.deepEqual(sade(hataliPayiniDus([satir(-1000, null, 1), satir(5000, null, 2)], [pay(3000, { adet: 3 })])), [[null, 2, 2000]], 'eksi satır payı büyütmez');
    assert.deepEqual(sade(hataliPayiniDus([satir(2000)], [pay(1000, { statuId: 9 }), pay(1000, { malzemeId: 8 })])), [[null, 1, 2000]]);
    assert.deepEqual(sade(hataliPayiniDus([satir(4000), satir(6000, 4)], [pay(1000), pay(1000, { statuId: 4 })])), [[null, 1, 3000], [4, 1, 5000]]);
    const ham = [satir(4000)];
    hataliPayiniDus(ham, [pay(1000)]);
    assert.equal(ham[0]!.miktar, 4000n, 'okunan satır değişmez');
  });

  test('K25: düşümden bir parçaya yetmeyen artık kalırsa malzeme sayılmaz; hatalısı olmayan lotta küçük miktar olduğu gibi kalır', () => {
    assert.deepEqual(sade(hataliPayiniDus([satir(334), satir(10000, 4)], [pay(333)])), [[4, 1, 10000]]);
    assert.deepEqual(sade(hataliPayiniDus([satir(666)], [pay(333)])), [[null, 1, 333]], 'bir parçalık malzeme kalır');
    assert.deepEqual(sade(hataliPayiniDus([satir(1)], [])), [[null, 1, 1]]);
  });

  test('5348: beklenen hâlinde olmayan parça önce işlenmemiş malzemede, sonra en yakın önceki hâlde aranır', () => {
    const yol = (haller: (number | null)[], malzemeId = 7) => ({ malzemeId, miktar: 1000n, haller });
    const geri = (kalemler: HataliPayi[], ...yollar: ReturnType<typeof yol>[]) => geridenAra(kalemler, yollar).map((k) => [k.malzemeId, k.statuId, k.geri]);
    assert.deepEqual(geri([pay(1000, { statuId: 30 })], yol([30, 20, 10, null])), [[7, 30, [null, 20, 10]]]);
    assert.deepEqual(geri([pay(1000)], yol([20, 10, null])), [[7, null, [20, 10]]], 'beklenen hâlin statüsü okunamadıysa plan hammaddeyi yazar');
    assert.deepEqual(geri([pay(1000), pay(500, { malzemeId: 8 })]), [[7, null, []], [8, null, []]], 'ilk adımda yol yok');
    assert.deepEqual(geri([pay(1000, { malzemeId: 8 })], yol([20, null])), [[8, null, []], [7, 20, [null]]], 'planda olmayan parça yolundan kurulur');
    assert.deepEqual(geri([], yol([])), []);
    assert.deepEqual(geri([pay(1000, { statuId: 20 }), pay(1000, { malzemeId: 8, statuId: 50 })], yol([20, null]), yol([50, 40, null], 8)), [[7, 20, [null]], [8, 50, [null, 40]]], 'her dal kendi yolunda');
  });

  test('5348: geriye aranan pay başka hatalının tek karşılığını almaz, sıra sonucu değiştirmez; karşılığı yoksa düşmez', () => {
    const [op30, op40] = [pay(1000, { statuId: 20, geri: [null, 10] }), pay(1000, { statuId: 30, geri: [null, 20, 10] })];
    for (const sira of [[op30, op40], [op40, op30]]) {
      assert.deepEqual(sade(hataliPayiniDus([satir(1000), satir(1000, 20)], sira)), []);
      assert.deepEqual(sade(hataliPayiniDus([satir(1000), satir(1000, 10), satir(1000, 20)], sira)), [[10, 1, 1000]]);
      assert.deepEqual(sade(hataliPayiniDus([satir(1000, 30), satir(3000, 20)], sira)), [[20, 1, 2000]]);
      assert.deepEqual(sade(hataliPayiniDus([satir(2000, 40)], sira)), [[40, 1, 2000]], 'ileri adımın parçası');
      assert.deepEqual(sade(hataliPayiniDus([satir(1000, 10)], sira)), []);
    }
    const op20 = pay(1000, { statuId: 10, geri: [null] });
    for (const sira of [[op20, op40], [op40, op20]]) assert.deepEqual(sade(hataliPayiniDus([satir(1000), satir(1000, 20)], sira)), [], 'tek hammadde yalnız onda aranabilenindir');
    assert.deepEqual(sade(hataliPayiniDus([satir(1000), satir(3000, 20)], [pay(2000, { adet: 2, statuId: 30, geri: [null, 20] })])), [[20, 1, 2000]], 'pay iki satıra bölünür');
    assert.deepEqual(sade(hataliPayiniDus([satir(1000, 10, 2), satir(1000, 10, 3)], [pay(1000, { statuId: 20, konumId: 3, geri: [null, 10] })])), [[10, 2, 1000]], 'önceki hâlde de önce hatalının istasyonu');
    assert.deepEqual(sade(hataliPayiniDus([satir(1000, 10, 2)], [pay(1000, { statuId: 20, geri: [null, 10] })])), [], 'önceki adım başka istasyonda');
  });

  test('kart işlenmemiş hammaddeyi, bitince lotun malzemesini, o da yoksa ilk satırı yazar', () => {
    assert.equal(kartSatiri([satir(3, 4), satir(7)], 7)!.miktar, 7n);
    assert.equal(kartSatiri([satir(9, null, 1, 8), satir(3, 4)], 7)!.miktar, 3n);
    assert.equal(kartSatiri([satir(9, null, 1, 8)], 7)!.miktar, 9n);
    assert.equal(kartSatiri([], 7), undefined);
  });

  test('etiket kartın yerini: tamamını karşılıyorsa, hammadde ve malzemesi değişen parça yoksa tutar', () => {
    const e = { opNo: 10, malzemeId: 7, miktar: 10n, yeniIslenen: 0n, islenmisFarki: 0n };
    const p = (miktar: number, opNo: number | null, malzemeId = 7) => ({ malzemeId, opNo, miktar: BigInt(miktar) });
    assert.equal(etiketKarsiliyor([p(10, 10)], e), true);
    assert.equal(etiketKarsiliyor([p(6, 10), p(4, 20)], e), true);
    assert.equal(etiketKarsiliyor([p(11, 10)], e), false);
    assert.equal(etiketKarsiliyor([p(3, 10), p(7, null)], e), false, 'işlenmemiş ya da adımı bilinmeyen');
    assert.equal(etiketKarsiliyor([p(10, 10)], { ...e, opNo: 20 }), false, 'sonraki adımın etiketi önceki adımın parçasını karşılamaz');
    assert.equal(etiketKarsiliyor([p(10, 20, 8)], e), false, 'malzeme değişti');
    assert.equal(etiketKarsiliyor([], e), false);
  });

  test('E1: etiketten sonra yeni parça girdiyse lottan çıkan işlenmiş parça da karşılanır', () => {
    const e = { opNo: 10, malzemeId: 7, miktar: 7n };
    const yedi = [{ malzemeId: 7, opNo: 20, miktar: 4n }, { malzemeId: 7, opNo: 10, miktar: 3n }];
    assert.equal(etiketKarsiliyor(yedi, { ...e, yeniIslenen: 3n, islenmisFarki: 0n }), false, '3 hurda, 3 yeni');
    assert.equal(etiketKarsiliyor([yedi[0]!], { ...e, yeniIslenen: 0n, islenmisFarki: -3n }), true, 'yalnız 3 hurda');
    assert.equal(etiketKarsiliyor(yedi, { ...e, yeniIslenen: 4n, islenmisFarki: 4n }), true, 'önce 3, sonra 4 etiketlenen; çıkan yok');
    assert.equal(etiketKarsiliyor([yedi[0]!], { ...e, yeniIslenen: -3n, islenmisFarki: -3n }), true, 'sayım geri alındı');
  });

  test('D5: terminalde bu istasyonun hatalıları; bekleyen önce, sonra yeni; kabul edilen yalnız etiketi bekliyorsa', () => {
    const kayit = (id: number, isEmriId: number, karar: HataliKaydiOzeti['karar'] = null, lot: string | null = `ORN-${String(id)}-H`): HataliKaydiOzeti => ({
      id, uretimEmri: { id: 1, emirNo: 'ORN-1', parcaNo: 'ORN', parcaAd: 'ORN' }, isEmri: { id: isEmriId, opNo: isEmriId * 10, ad: 'ORN' }, hedefEmir: { id: 1, emirNo: 'ORN-1' },
      kaliteIsEmriId: 9, reworkIsEmriId: null, hurdaNedeni: { id: 1, kod: 'H', ad: 'Çapak' }, adet: 1, aciklama: null, kisi: { id: 1, ad: null }, makine: null,
      zaman: `2026-11-07T08:0${String(id)}:00.000Z`, karar, kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, arsivde: false, lot: { karantina: lot, dogan: null },
    });
    const kayitlar = [kayit(1, 1), kayit(2, 1), kayit(3, 1, null, null), kayit(4, 2), kayit(5, 1, 'kabul'), kayit(6, 1, 'sartli_kabul'), kayit(7, 1, 'sartli_kabul')];
    const liste = istasyonHatalilari(kayitlar, new Set([1]), new Map([[1, 'bekliyor'], [2, 'basildi'], [4, 'bekliyor'], [5, 'basildi'], [6, 'bekliyor'], [7, 'basildi']]));
    assert.deepEqual(liste.map((x) => [x.id, x.lotNo, x.etiket]), [[6, 'ORN-6-H', 'bekliyor'], [1, 'ORN-1-H', 'bekliyor'], [3, null, null], [2, 'ORN-2-H', 'basildi']]);
    assert.deepEqual([liste[1]!.opNo, liste[1]!.neden, liste[1]!.karar], [10, 'Çapak', null]);
  });
});
