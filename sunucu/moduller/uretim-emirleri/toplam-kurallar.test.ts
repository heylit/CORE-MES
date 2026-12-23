import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  TOPLAM_BIRLESME, TOPLAM_DAL, TOPLAM_FASON_BITTI, TOPLAM_FASON_DONMEZ, TOPLAM_FASON_FIRMASIZ, TOPLAM_FASON_HASARLI, TOPLAM_ISTASYONSUZ, TOPLAM_KOL, TOPLAM_KONTROL, TOPLAM_SMARTES, adimYolu, azalisiDagit,
  donusKilitleri, enAzToplam, gidisAzalisi, gundeFirmada, toplamKilidi, tasinanPaylar, yeniEngeller,
} from './toplam-kurallar.ts';

// 4770 D2: doğru toplamı yazmanın saf kuralları.
describe('4770 D2 toplam kuralları', () => {
  const acik = { fason: false, smartes: false, kontrol: false, istasyonId: 1, bag: 'onceki' as const, kol: false, birlesme: false, bitmis: false, firmasiz: false };

  test('K19c: kilitli hücre nedenini yazar; CORE operasyonu açıktır', () => {
    assert.equal(toplamKilidi(acik), null);
    for (const [ek, neden] of [
      [{ kol: true }, TOPLAM_KOL], [{ smartes: true }, TOPLAM_SMARTES], [{ kontrol: true, istasyonId: null }, TOPLAM_KONTROL],
      [{ bag: 'dal' as const }, TOPLAM_DAL], [{ birlesme: true }, TOPLAM_BIRLESME], [{ istasyonId: null }, TOPLAM_ISTASYONSUZ],
    ] as const) assert.equal(toplamKilidi({ ...acik, ...ek }), neden);
    assert.equal(toplamKilidi({ ...acik, bitmis: true }), null, 'bitmiş üretim operasyonu yazılır');
  });

  test('K25e, K26a, K28f: fason açıktır; firmasız, bitmiş, kol ve dalda kilitlidir, dönen ve hasarlının kendi kilidi vardır', () => {
    const fason = { ...acik, fason: true, istasyonId: null };
    assert.equal(toplamKilidi(fason), null);
    for (const [ek, neden] of [
      [{ firmasiz: true }, TOPLAM_FASON_FIRMASIZ], [{ bitmis: true }, TOPLAM_FASON_BITTI], [{ kol: true }, TOPLAM_KOL], [{ bag: 'dal' as const }, TOPLAM_DAL], [{ birlesme: true }, TOPLAM_BIRLESME],
    ] as const) assert.equal(toplamKilidi({ ...fason, ...ek }), neden);
    const yol = { konanAdim: null, dogrudanSonrakiFirmaya: false, donusPayi: true };
    assert.deepEqual(donusKilitleri({ ...yol, kapanis: 'donus', malKabul: 'adet-hasar' }), { saglam: null, hurda: null });
    assert.deepEqual(donusKilitleri({ ...yol, kapanis: 'donus', malKabul: 'gkk' }), { saglam: null, hurda: TOPLAM_FASON_HASARLI });
    assert.deepEqual(donusKilitleri({ ...yol, kapanis: 'aktarim', malKabul: 'adet-hasar' }), { saglam: TOPLAM_FASON_DONMEZ, hurda: TOPLAM_FASON_DONMEZ });
  });

  test('K25a: giden en yeni gidişten geriye azalır, sıfırlanmış gidiş atlanır', () => {
    const l = [{ hareketId: 3, net: 4 }, { hareketId: 2, net: 0 }, { hareketId: 1, net: 10 }];
    assert.deepEqual(gidisAzalisi(l, 3), [{ hareketId: 3, eski: 4, yeni: 1 }]);
    assert.deepEqual(gidisAzalisi(l, 6), [{ hareketId: 3, eski: 4, yeni: 0 }, { hareketId: 1, eski: 10, yeni: 8 }]);
  });

  test('K25: geçmiş güne yazılabilecek dönüş, o günden bugüne firmada hiç eksiye düşürmeyen adettir', () => {
    const l = [{ gun: '2026-12-01', giren: 5 }, { gun: '2026-12-03', giren: 20 }, { gun: '2026-12-04', giren: -8 }];
    assert.deepEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05'].map((g) => gundeFirmada(l, g)), [0, 5, 5, 17, 17]);
    assert.equal(gundeFirmada([{ gun: '2026-12-01', giren: 25 }, { gun: '2026-12-03', giren: -20 }], '2026-12-01'), 5, 'sonradan düzeltilen gidiş o güne pay açmaz');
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
