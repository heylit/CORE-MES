import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  TOPLAM_BIRLESME, TOPLAM_DAL, TOPLAM_FASON, TOPLAM_ISTASYONSUZ, TOPLAM_KOL, TOPLAM_KONTROL, TOPLAM_SMARTES, adimYolu, azalisiDagit, enAzToplam, toplamKilidi, tasinanPaylar, yeniEngeller,
} from './toplam-kurallar.ts';

// 4770 D2: doğru toplamı yazmanın saf kuralları.
describe('4770 D2 toplam kuralları', () => {
  const acik = { fason: false, smartes: false, kontrol: false, istasyonId: 1, bag: 'onceki' as const, kol: false, birlesme: false };

  test('K19c: kilitli hücre nedenini yazar; CORE operasyonu açıktır', () => {
    assert.equal(toplamKilidi(acik), null);
    for (const [ek, neden] of [
      [{ kol: true }, TOPLAM_KOL], [{ fason: true, istasyonId: null }, TOPLAM_FASON], [{ smartes: true }, TOPLAM_SMARTES], [{ kontrol: true, istasyonId: null }, TOPLAM_KONTROL],
      [{ bag: 'dal' as const }, TOPLAM_DAL], [{ birlesme: true }, TOPLAM_BIRLESME], [{ istasyonId: null }, TOPLAM_ISTASYONSUZ],
    ] as const) assert.equal(toplamKilidi({ ...acik, ...ek }), neden);
  });

  test('K20: azalma en yeni kayıttan geriye dağılır, düzeltilemeyen ve sıfırlanmış kayıt atlanır', () => {
    const kayit = (sayimId: number, etkin: number, engel: string | null = null) => ({ sayimId, etkin, engel });
    const l = [kayit(4, 10), kayit(3, 20, 'geçmiş giriş'), kayit(2, 0), kayit(1, 30)];
    assert.deepEqual(azalisiDagit(l, 10), { yazilacak: [{ sayimId: 4, eski: 10, yeni: 0 }], eksik: 0, engel: null });
    assert.deepEqual(azalisiDagit(l, 15), { yazilacak: [{ sayimId: 4, eski: 10, yeni: 0 }, { sayimId: 1, eski: 30, yeni: 25 }], eksik: 0, engel: null });
    const y = azalisiDagit(l, 45);
    assert.deepEqual([y.eksik, y.engel], [5, 'geçmiş giriş']);
    assert.equal(enAzToplam(10, 'saglam', 20, y.engel), 'OP 10: sağlam en az 20 yazılabilir. geçmiş giriş');
    assert.match(enAzToplam(10, 'hurda', 5, null), /hurda en az 5 yazılabilir\. Kalan adet/);
  });

  test('K19a, K20: yer değiştiren adet düştüğü lotlara aynı paylarla döner, fazlası yeni üretimdir', () => {
    const dusen = [{ refakatPartisiId: 2, adet: 10 }, { refakatPartisiId: null, adet: 3 }, { refakatPartisiId: 2, adet: 4 }];
    assert.deepEqual(tasinanPaylar(dusen, 12), { paylar: [{ refakatPartisiId: 2, adet: 10 }, { refakatPartisiId: null, adet: 2 }], kalan: 0 });
    assert.deepEqual(tasinanPaylar(dusen, 20), { paylar: [{ refakatPartisiId: 2, adet: 14 }, { refakatPartisiId: null, adet: 3 }], kalan: 3 });
    assert.deepEqual(tasinanPaylar([], 5), { paylar: [], kalan: 5 });
  });

  test('K21a: bitmiş operasyon yalnız toplamı artınca açılır; artış net sayılır', () => {
    assert.equal(adimYolu(false, { saglam: 5, hurda: 0 }), 'acik');
    assert.equal(adimYolu(false, { saglam: -5, hurda: 0 }), 'acik');
    assert.equal(adimYolu(true, { saglam: -5, hurda: 5 }), 'duzeltme');
    assert.equal(adimYolu(true, { saglam: -5, hurda: 2 }), 'duzeltme');
    assert.equal(adimYolu(true, { saglam: -5, hurda: 6 }), 'yeniden-ac');
  });

  test('T38: onaylanan engel büyürse ya da yeni engel doğarsa yeniden sorulur, küçülürse sorulmaz', () => {
    const e = (metin: string, isEmriId = 1) => ({ isEmriId, metin });
    const gorulen = [e('OP 20: istasyonda 5 kg eksik, 12 adet işlendi')];
    assert.deepEqual(yeniEngeller(gorulen, gorulen), []);
    assert.deepEqual(yeniEngeller(gorulen, [e('OP 20: istasyonda 3 kg eksik, 12 adet işlendi')]), []);
    assert.deepEqual(yeniEngeller(gorulen, []), []);
    const buyuyen = e('OP 20: istasyonda 3 kg eksik, 13 adet işlendi');
    assert.deepEqual(yeniEngeller(gorulen, [buyuyen]), [buyuyen], 'sayılardan biri büyüdü');
    const baska = e('OP 20 açık kalacak: ilk parça onayı bekliyor');
    assert.deepEqual(yeniEngeller(gorulen, [...gorulen, baska]), [baska]);
    assert.equal(yeniEngeller(gorulen, [{ ...gorulen[0]!, isEmriId: 2 }]).length, 1, 'başka operasyonun engeli onaylanmış sayılmaz');
  });
});
