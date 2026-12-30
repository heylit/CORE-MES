import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  adimdanSonraki,
  eklenenAdiminKoku,
  eklenenAdimlarsiz,
  emirsizStatuPaylari,
  enKotuKalite,
  etiketPayiDagit,
  etiketsizKalan,
  girdiSec,
  hammaddeninSonrakiYeri,
  islenmemisinSiradakisi,
  type IstasyonYolu,
  istasyonaGelenleriSay,
  islenmemisGirdi,
  kolunSonrakiYeri,
  sartliHareketPaylari,
  sartliSatirPaylari,
  sayimArtisPlani,
  sayimAzalisPlani,
  sonrakiIstasyon,
  uretimEtiketiAdedi,
  yerindeCikanlariDus,
  kararBekleyenEtiketler,
  uretimEtiketiHali,
} from './kurallar.ts';

describe('stok kuralları: üretim sayımı (kart #1289)', () => {
  test('STK-U1 sağlam artışı önce gelen parçanın statüsünü çevirir, kalanı yeni giriştir; yoldakine dokunmaz', () => {
    const bakiyeler = [
      { partiId: 1, statuId: 10, miktar: '5.000', ayrilan: '2.000' },
      { partiId: 2, statuId: 20, miktar: '4.000', ayrilan: '0' },
    ];
    const p = sayimArtisPlani(5000n, 20, bakiyeler);
    assert.deepEqual(p.donusumler, [{ partiId: 1, kaynakStatuId: 10, hedefStatuId: 20, kaynakKalite: 'serbest', hedefKalite: 'serbest', miktar: 3000n }]);
    assert.equal(p.giris, 2000n);
    assert.equal(sayimArtisPlani(4000n, null, []).giris, 4000n, 'ilk adım: yalnız giriş');
  });
  test('STK-U2 sağlam azalışı teslim edilenin altına inemez; önce dönüşüm geri çevrilir, kalanı girişten düşer', () => {
    const bakiyeler = [{ partiId: 1, statuId: 20, miktar: '5.000', ayrilan: '3.000' }];
    assert.equal(sayimAzalisPlani(3000n, 20, bakiyeler, []), null, 'yoldaki 3 adet kilitli');
    const donusum = [{ partiId: 1, oncekiStatuId: 10, miktar: '1.000' }];
    const p = sayimAzalisPlani(2000n, 20, bakiyeler, donusum);
    assert.ok(p);
    assert.deepEqual(p.donusumler, [{ partiId: 1, kaynakStatuId: 20, hedefStatuId: 10, kaynakKalite: 'serbest', hedefKalite: 'serbest', miktar: 1000n }]);
    assert.deepEqual(p.geriAlinacaklar, [{ partiId: 1, statuId: 20, kaliteDurumu: 'serbest', miktar: 1000n }]);
    assert.equal(sayimAzalisPlani(1000n, 20, [{ partiId: 1, statuId: 10, miktar: '9.000', ayrilan: '0' }], []), null, 'başka statüdeki parça düşülmez');
  });
});

describe('stok kuralları: kalite durumu üretimde (131 b, 135, 138 a)', () => {
  test('138 a: en kötü kalite geçer; karar bekleyen sayım çevrilen parçayı da karar bekliyor yapar', () => {
    assert.equal(enKotuKalite('serbest', 'sartli', 'karar_bekliyor'), 'karar_bekliyor');
    assert.equal(enKotuKalite('karar_bekliyor', 'red', 'serbest'), 'red');
    assert.equal(enKotuKalite(), 'serbest');
    const bakiyeler = [{ partiId: 1, statuId: 10, kaliteDurumu: 'red' as const, miktar: '2.000', ayrilan: '0' }, { partiId: 2, statuId: 10, miktar: '5.000', ayrilan: '0' }];
    assert.deepEqual(sayimArtisPlani(4000n, 20, bakiyeler, 'karar_bekliyor').donusumler.map((d) => [d.partiId, d.kaynakKalite, d.hedefKalite, d.miktar]),
      [[1, 'red', 'red', 2000n], [2, 'serbest', 'karar_bekliyor', 2000n]]);
  });
  test('karar bekleyen düzeltme önce karar bekleyenden düşer; kalite geri çevrilmez', () => {
    const bakiyeler = [{ partiId: 1, statuId: 20, kaliteDurumu: 'serbest' as const, miktar: '3.000', ayrilan: '0' }, { partiId: 1, statuId: 20, kaliteDurumu: 'karar_bekliyor' as const, miktar: '2.000', ayrilan: '0' }];
    assert.deepEqual(sayimAzalisPlani(3000n, 20, bakiyeler, [], 'karar_bekliyor')?.geriAlinacaklar.map((g) => [g.kaliteDurumu, g.miktar]),
      [['karar_bekliyor', 2000n], ['serbest', 1000n]]);
  });
  test('5401: sağlam düzeltmede bekleyen ve kırmızı en son düşer; bekler bulunmayan bekleyen önce kırmızıda aranır', () => {
    const bakiyeler = (['red', 'karar_bekliyor', 'sartli', 'serbest'] as const).map((kaliteDurumu) => ({ partiId: 1, statuId: 20, kaliteDurumu, miktar: '1.000', ayrilan: '0' }));
    const dusen = (adet: bigint, kalite: 'serbest' | 'karar_bekliyor') => sayimAzalisPlani(adet, 20, bakiyeler, [], kalite)?.geriAlinacaklar.map((g) => g.kaliteDurumu);
    assert.deepEqual(dusen(4000n, 'serbest'), ['serbest', 'sartli', 'karar_bekliyor', 'red']);
    assert.deepEqual(dusen(2000n, 'karar_bekliyor'), ['karar_bekliyor', 'red'], 'uygunsuzluğa alınmış bekleyen');
  });
  test('135: istasyondaki red ve karar bekleyen girdi rezerve dışı alınır; serbestten yalnız emrin hakkı kadar', () => {
    const kaynaklar = [{ k: 'a', kaliteDurumu: 'serbest' as const, serbest: '5.000' }, { k: 'b', kaliteDurumu: 'red' as const, serbest: '2.000' }, { k: 'c', kaliteDurumu: 'serbest' as const, serbest: '4.000' }];
    assert.deepEqual(girdiSec(kaynaklar, 6000n, 3000n).map((x) => [x.k, x.miktar]), [['a', 3000n], ['b', 2000n]], 'serbest hakkı 3; kalan red');
    assert.deepEqual(girdiSec(kaynaklar, 4000n, 9000n).map((x) => [x.k, x.miktar]), [['a', 4000n]]);
    assert.deepEqual(girdiSec(kaynaklar, 1000n, 0n).map((x) => [x.k, x.miktar]), [['b', 1000n]]);
  });
});

describe('kart #1353 sonraki istasyon', () => {
  const adimlar = [
    { sira: 1, opNo: 10, istasyonId: 1, statuId: 110 }, { sira: 2, opNo: 20, istasyonId: 1, statuId: 120 },
    { sira: 3, opNo: 30, istasyonId: 2, statuId: 130 }, { sira: 4, opNo: 40, istasyonId: null, statuId: 140 }, { sira: 5, opNo: 50, istasyonId: 3, statuId: null },
  ];
  test('4909 kolun sonraki yeri: yalnız son adımın ardı birleşme adımıdır; aynı istasyonda teslim istenmez, fason ya da istasyonsuzda son adım kalır', () => {
    const kol = [{ sira: 1, opNo: 20, istasyonId: 2, statuId: 120 }, { sira: 2, opNo: 25, istasyonId: 5, statuId: 125 }];
    const op30 = (istasyonId: number | null) => ({ sira: 3, opNo: 30, ad: 'Kontrol', istasyonId, statuId: null });
    const yer = (ist: number, statu: number | null, b: ReturnType<typeof op30> | null) => kolunSonrakiYeri(sonrakiIstasyon(kol, ist, statu), kol, b, ist);
    assert.deepEqual(yer(5, 125, op30(3)), { istasyonId: 3, opNo: 30 });
    assert.deepEqual(yer(2, 120, op30(3)), { istasyonId: 5, opNo: 25 }, 'kolun kendi sonraki adımı');
    assert.deepEqual(yer(5, 125, op30(5)), { yok: 'ayni-istasyon', adim: { opNo: 30, ad: 'Kontrol' }, cikisOpNo: 25 });
    assert.deepEqual(yer(3, 125, op30(3)), { yok: 'ayni-istasyon', adim: { opNo: 30, ad: 'Kontrol' }, cikisOpNo: 25 }, 'birleşme istasyonuna varan parça');
    assert.deepEqual(yer(2, 110, op30(2)), { yok: 'rota-disi' }, 'kolun kendi istasyonuna işlenmek için gelen parça');
    assert.deepEqual(yer(9, 125, op30(3)), { yok: 'rota-disi' });
    assert.deepEqual([yer(5, 125, op30(null)), yer(5, 125, null)], [{ yok: 'son-adim' }, { yok: 'son-adim' }]);
  });

  test('4755: kalite kararı, rework ve yerine tekrar adımı geçen adım sonraki yer değildir', () => {
    const tekrarli = [
      { sira: 1, opNo: 10, istasyonId: 1, statuId: 110, ugramaz: true }, { sira: 2, opNo: 15, istasyonId: 8, statuId: 110, ugramaz: true }, { sira: 3, opNo: 16, istasyonId: 9, statuId: 110, ugramaz: true },
      { sira: 4, opNo: 17, istasyonId: 1, statuId: 110 }, { sira: 5, opNo: 20, istasyonId: 2, statuId: 120 },
    ];
    assert.deepEqual(sonrakiIstasyon(tekrarli, 1, 110), { istasyonId: 2, opNo: 20 }, 'tekrar adımından sonra OP20');
    assert.deepEqual(sonrakiIstasyon(tekrarli.filter((x) => x.opNo !== 16 && x.opNo !== 17).map((x) => (x.opNo === 10 ? { ...x, ugramaz: false } : x)), 1, 110), { istasyonId: 2, opNo: 20 }, 'kabul: tekrar yok');
    assert.deepEqual(sonrakiIstasyon(tekrarli, 9, 110), { istasyonId: 1, opNo: 17 }, 'rework istasyonuna elle taşınan parça tekrar adımına döner');
    assert.deepEqual(sonrakiIstasyon(tekrarli, 7, 110), { yok: 'rota-disi' });
  });
  test('5349: kabul edilen parçanın sonraki adımı hatalı için eklenen adımlar çıkarılarak bulunur; tekrarda yeniden hatalı çıkan ilk adımın ardına gider', () => {
    // 10 hatalı: 11 kalite, 12 rework, 13 tekrar; 13'te yine hatalı: 14, 15, 16.
    const adim = (id: number, opNo: number, onculler: number[] | null) => ({ id, sira: id, opNo, istasyonId: id, statuId: null, onculler });
    const rota = (oncullu: boolean) => ([[1, 10, []], [2, 11, []], [3, 12, [11]], [4, 13, [12]], [5, 14, []], [6, 15, [14]], [7, 16, [15]], [8, 20, [16]], [9, 30, [20]]] as const)
      .map(([id, op, o]) => adim(id, op, oncullu ? [...o] : null));
    const kokler = new Map([[2, 1], [3, 1], [4, 1], [5, 4], [6, 4], [7, 4]]);
    for (const oncullu of [false, true]) {
      const kalan = eklenenAdimlarsiz(rota(oncullu), kokler);
      assert.deepEqual(kalan.map((a) => a.opNo), [10, 20, 30]);
      assert.deepEqual(kalan.map((a) => a.onculler), oncullu ? [[], [10], [20]] : [null, null, null]);
      assert.equal(adimdanSonraki(kalan, 10)?.opNo, 20);
    }
    assert.deepEqual([1, 4, 7, 8].map((id) => eklenenAdiminKoku(id, kokler)), [1, 1, 1, 8]);
    assert.equal(adimdanSonraki(eklenenAdimlarsiz(rota(true), new Map()), 16)?.opNo, 20, 'eklenen adım yoksa rota değişmez');
  });
  test('4565: rotada hemen sonraki adım aynı istasyondaysa teslim istemez; sonuç o adımı söyler', () => {
    assert.deepEqual(sonrakiIstasyon(adimlar, 1, 110), { yok: 'ayni-istasyon', adim: { opNo: 20, ad: null }, cikisOpNo: 10 });
    assert.deepEqual(sonrakiIstasyon([...adimlar].reverse(), 1, 110), { yok: 'ayni-istasyon', adim: { opNo: 20, ad: null }, cikisOpNo: 10 }, 'sıra numarasıyla sıralanır');
    assert.deepEqual(sonrakiIstasyon(adimlar, 1, 120), { istasyonId: 2, opNo: 30 });
    const a = (sira: number, istasyonId: number | null, ad: string) => ({ sira, opNo: sira * 10, istasyonId, statuId: 100 + sira, ad });
    assert.deepEqual(sonrakiIstasyon([a(1, 1, 'Torna'), a(2, 1, 'Torna'), a(3, null, 'Isıl işlem')], 1, 101), { yok: 'ayni-istasyon', adim: { opNo: 20, ad: 'Torna' }, cikisOpNo: 10 }, 'canlı hata: OP20 aynı istasyonda, fason değil');
    assert.deepEqual(sonrakiIstasyon([a(1, 1, 'Torna'), a(2, 1, 'Torna'), a(3, null, 'Isıl işlem')], 1, 102), { yok: 'fason', adim: { opNo: 30, ad: 'Isıl işlem' }, cikisOpNo: 20 });
    assert.deepEqual(sonrakiIstasyon([a(1, 1, 'Torna'), a(2, null, 'Kaplama')], 1, 101), { yok: 'fason', adim: { opNo: 20, ad: 'Kaplama' }, cikisOpNo: 10 });
    assert.deepEqual(sonrakiIstasyon([a(1, 1, 'Torna'), a(2, 2, 'Freze')], 1, 101), { istasyonId: 2, opNo: 20 });
    assert.deepEqual(sonrakiIstasyon([a(1, 1, 'Torna'), a(2, 2, 'Freze'), a(3, 1, 'Torna')], 1, null), { yok: 'son-adim' }, 'statüsüz parça istasyondaki son adımdadır');
  });
  test('fason, son adım ve rota dışı ayrı nedenle döner', () => {
    assert.deepEqual(sonrakiIstasyon(adimlar, 2, 130), { yok: 'fason', adim: { opNo: 40, ad: null }, cikisOpNo: 30 });
    assert.deepEqual(sonrakiIstasyon(adimlar, 3, null), { yok: 'son-adim' });
    assert.deepEqual(sonrakiIstasyon(adimlar, 9, null), { yok: 'rota-disi' });
    assert.deepEqual(sonrakiIstasyon(adimlar, 1, 999), { yok: 'rota-disi' }, 'bu istasyonun adımına ait olmayan statü');
    assert.deepEqual(sonrakiIstasyon(adimlar, 1, null), { istasyonId: 2, opNo: 30 }, 'statüsüz parça istasyondaki son adımdan çıkar');
  });
});

describe('4570 teslimsiz üretim etiketi', () => {
  test('T1 etiketsiz kalan sepetteki eksi açık etiketli pay; pay sepeti aşarsa sıfır', () => {
    assert.equal(etiketsizKalan('399.000', '150'), 249000n);
    assert.equal(etiketsizKalan('399', '399'), 0n);
    assert.equal(etiketsizKalan('100', '150'), 0n, 'etiketi fazla: kalan eksiye inmez');
  });
  test('5348: yerinde çıkan parça o anda basılmış en eski etiketten düşer, sığmayan sonrakine geçer; başka işin çıkışı düşmez', () => {
    const e = (an: number, acik: bigint, emirId = 1) => ({ an, acik, emirId });
    const c = (an: number, miktar: bigint, emirId: number | null = 1) => ({ an, miktar, emirId, karsi: 'OP20', donus: false, kararaCikti: false });
    const d = (an: number, miktar: bigint, karsi = 'OP20') => ({ ...c(an, miktar), karsi, donus: true });
    const kalan = (l: Parameters<typeof yerindeCikanlariDus>[0], x: Parameters<typeof yerindeCikanlariDus>[1]) => yerindeCikanlariDus(l, x).map((y) => y.acik);
    assert.deepEqual(kalan([e(10, 7n)], [c(20, 4n)]), [3n]);
    assert.deepEqual(kalan([e(10, 5n), e(11, 2n)], [c(20, 6n)]), [0n, 1n], 'P4, E5');
    assert.deepEqual(kalan([e(10, 5n), e(30, 2n)], [c(20, 6n)]), [0n, 2n], 'E9: sonradan basılan etiket eski çıkışı taşımaz');
    assert.deepEqual(kalan([e(10, 5n)], [c(9, 4n), c(10, 4n)]), [5n], 'P5: önceki ve aynı andaki çıkış');
    assert.deepEqual(kalan([e(10, 5n), e(11, 5n, 2)], [c(20, 4n, 2)]), [5n, 1n], 'P11');
    assert.deepEqual(kalan([e(10, 5n), e(11, 5n, 2)], [c(20, 6n, null)]), [0n, 4n], 'E4: emirsiz çıkış bir kez düşer');
    assert.deepEqual(kalan([e(10, 5n), e(30, 5n)], [c(40, 2n), c(20, 5n)]), [0n, 3n], 'çıkışlar zaman sırasıyla');
    assert.deepEqual(kalan([e(10, 7n)], [c(20, 4n), d(30, 3n)]), [6n], 'P3');
    assert.deepEqual(kalan([e(10, 7n)], [d(15, 3n), c(20, 4n), d(30, 3n, 'hammadde')]), [3n], 'E1: yeni sayılan ve çıkıştan önce gelen payı açmaz');
    assert.deepEqual(kalan([e(10, 7n)], [c(20, 4n), d(30, 6n)]), [7n], 'çıkandan fazla dönen, payı etiketin üstüne çıkarmaz');
    assert.deepEqual(kalan([e(10, 7n)], [c(20, 4n), d(30, 6n), c(40, 7n)]), [0n], 'fazla dönen sonraki çıkışı eksiltmez');
    assert.deepEqual(kalan([e(10, -2n), e(11, 3n)], [c(20, 3n)]), [-2n, 0n], 'payı biten etiket atlanır, sonrakinden fazlası düşmez');
  });

  test('5429: karar bekleyen parça, karara çıkmış payı olan etiketin en yenisindendir', () => {
    const e = (emirId: number, an: number, acik: bigint) => ({ etiketId: an, emirId, an, acik });
    const c = (an: number, miktar: bigint, kararaCikti: boolean, donus = false) => ({ an, miktar, emirId: 1, karsi: kararaCikti ? 'KARAR' : 'OP20', donus, kararaCikti: kararaCikti && !donus });
    const bekleyen = (h: Parameters<typeof yerindeCikanlariDus>[1]) => yerindeCikanlariDus([e(1, 1, 6n), e(1, 2, 4n)], h).map((x) => [x.acik, x.bekleyen]);
    assert.deepEqual(bekleyen([c(3, 6n, false), c(4, 4n, true)]), [[0n, 0n], [0n, 4n]], 'eskisi işlendi, yenisi bekliyor');
    assert.deepEqual(bekleyen([c(3, 8n, true)]), [[0n, 6n], [2n, 2n]]);
    assert.deepEqual(bekleyen([c(3, 8n, true), c(4, 8n, true, true)]), [[6n, 0n], [4n, 0n]], 'serbest kaldı');
    const l = [{ etiketId: 1, bekleyen: 6n }, { etiketId: 2, bekleyen: 0n }, { etiketId: 3, bekleyen: 4n }];
    assert.deepEqual([kararBekleyenEtiketler(l, 10n), kararBekleyenEtiketler(l, 5n), kararBekleyenEtiketler(l, 4n), kararBekleyenEtiketler(l, 0n)], [[3, 1], [3, 1], [3], []]);
  });

  test('5429: üretim etiketinin hali parçanın yerine göredir', () => {
    const hal = (miktar: bigint, ham: bigint, acik: bigint, yolda = false, kararBekleyen = false) => { const x = uretimEtiketiHali({ miktar, ham, acik, yolda, kararBekleyen }); return [x.durum, x.hal ?? null]; };
    assert.deepEqual(hal(10n, 10n, 6n), ['sepette', null], 'bir kısmı işlendi');
    assert.deepEqual(hal(10n, 4n, 4n, true), ['sepette', null], 'bir kısmı yolda');
    assert.deepEqual(hal(10n, 10n, 0n), ['teslim', 'kapandi']);
    assert.deepEqual(hal(10n, 10n, 0n, false, true), ['sepette', 'karar-bekliyor']);
    assert.deepEqual(hal(10n, 4n, 0n, true, true), ['sepette', 'karar-bekliyor'], 'kalanı burada bekliyor');
    assert.deepEqual(hal(10n, 4n, 0n, true), ['yolda', null]);
    assert.deepEqual(hal(10n, 4n, 0n), ['teslim', null], 'çoğu teslim edilmiş etiket teslim edilmiştir');
    assert.deepEqual(hal(10n, 0n, 0n, false, true), ['teslim', null], 'hepsi gitti; satırdaki bekleyen başka parçadır');
  });

  test('adet: verilmezse kalanın tamamı; kalanı aşan, sıfır ya da kalan yoksa ileti', () => {
    assert.deepEqual(uretimEtiketiAdedi('399', '150', undefined), { miktar: 249000n });
    assert.deepEqual(uretimEtiketiAdedi('399', '150', '100'), { miktar: 100000n });
    assert.deepEqual(uretimEtiketiAdedi('399', '150', '249'), { miktar: 249000n });
    assert.deepEqual(uretimEtiketiAdedi('399', '150', '250'), { hata: 'Bu satırın etiketsiz kalanı 249.' });
    assert.deepEqual(uretimEtiketiAdedi('399', '399', undefined), { hata: 'Bu satırın etiketsiz kalanı 0.' });
  });
  test('T2 teslim açık etiketli paydan önce düşer; eski etiket önce, kalan etiketsiz', () => {
    assert.deepEqual(etiketPayiDagit(100000n, [{ etiketId: 1, acik: 150000n }]), { baglar: [{ etiketId: 1, miktar: 100000n }], etiketsiz: 0n });
    assert.deepEqual(etiketPayiDagit(200000n, [{ etiketId: 1, acik: 150000n }]), { baglar: [{ etiketId: 1, miktar: 150000n }], etiketsiz: 50000n });
    assert.deepEqual(etiketPayiDagit(120000n, [{ etiketId: 7, acik: 100000n }, { etiketId: 3, acik: 50000n }, { etiketId: 5, acik: 0n }]),
      { baglar: [{ etiketId: 3, miktar: 50000n }, { etiketId: 7, miktar: 70000n }], etiketsiz: 0n }, 'kimlik sırası: eski önce; payı biten atlanır');
    assert.deepEqual(etiketPayiDagit(30000n, []), { baglar: [], etiketsiz: 30000n });
  });
});

// 4481 D2: emirsiz partinin statülü satırları emirlerin rezervine bölünür; rezerv konumsuzdur, bir kez dağıtılır.
describe('sartliSatirPaylari (4762)', () => {
  const p = (serbest: number, l: [number, number][]) => sartliSatirPaylari(BigInt(serbest), l.map(([uretimEmriId, m]) => ({ uretimEmriId, miktar: BigInt(m) }))).map((x) => [x.uretimEmriId, Number(x.miktar)]);
  test('paylar satırın serbestini aşmaz; boş pay yazılmaz', () => {
    assert.deepEqual(p(5, [[7, 2], [3, 2], [9, 0]]), [[3, 2], [7, 2]]);
    assert.deepEqual(p(2, [[3, 3], [7, 2]]), [[3, 2]]);
    assert.deepEqual(p(0, [[3, 3]]), []);
  });
});

describe('sartliHareketPaylari (4835)', () => {
  type H = [emir: number | null, miktar: number];
  const g = (l: readonly H[], kapali: readonly number[] = []) => sartliHareketPaylari(l.map(([emirId, m]) => ({ emirId, miktar: BigInt(m) })), new Set(kapali));
  const s = (...l: H[]) => k([], ...l);
  const k = (kapali: readonly number[], ...l: H[]) => { const r = g(l, kapali); return [Object.fromEntries([...r.kesin].map(([k, v]) => [k, Number(v)])), Number(r.emirsiz)]; };
  test('T1: emirsiz çıkış tek seferde ya da parça parça aynı sonucu verir', () => {
    for (const cikis of [[-3], [-2, -1], [-1, -1, -1]]) assert.deepEqual(s([1, 3], [2, 2], ...cikis.map((m): H => [null, m])), [{ 1: 0, 2: 0 }, 2], String(cikis));
  });
  test('K3, K4, K7, K12: kesin kalan pay, sahipsizin önce gitmesi, sonradan gelen parça', () => {
    assert.deepEqual(s([1, 3], [2, 2], [null, -2]), [{ 1: 1, 2: 0 }, 2]);
    assert.deepEqual(s([1, 3], [null, -2]), [{ 1: 1 }, 0], 'tek emirde belirsiz yok');
    assert.deepEqual(s([1, 3], [2, 2], [null, -5], [2, 2]), [{ 1: 0, 2: 2 }, 0]);
    assert.deepEqual(s([1, 1], [null, 2], [null, -2]), [{ 1: 1 }, 0]);
    assert.deepEqual(s([null, 2], [3, -2], [3, 2]), [{ 3: 2 }, 0]);
  });
  test('T2, T3: emirli çıkış önce kendi payından, sonra sahipsizden, sonra belirsizden, en son ötekilerden', () => {
    assert.deepEqual(s([1, 3], [2, 2], [null, -2], [2, -2]), [{ 1: 1, 2: 0 }, 0]);
    assert.deepEqual(s([1, 3], [3, -1]), [{ 1: 2, 3: 0 }, 0]);
    assert.deepEqual(s([1, 2], [2, 2], [2, -3]), [{ 1: 1, 2: 0 }, 0]);
  });
  test('T10: kapanmış emrin artığı açık emirlerin payından önce gider; iki kapalıdan hangisinin gittiği bilinmeyen pay sahipsizdir', () => {
    assert.deepEqual(k([9], [1, 3], [9, 2], [null, -2]), [{ 1: 3, 9: 0 }, 0]);
    assert.deepEqual(k([9], [1, 3], [9, 2], [null, -3]), [{ 1: 2, 9: 0 }, 0]);
    assert.deepEqual(k([9], [1, 1], [9, 2], [3, -2]), [{ 1: 1, 9: 0, 3: 0 }, 0]);
    assert.deepEqual(k([8, 9], [1, 3], [8, 2], [9, 2], [null, -1], [null, -1]), [{ 1: 3, 8: 1, 9: 1 }, 0]);
  });
  test('satır eksideyken giriş önce açığı kapatır', () => {
    assert.deepEqual(s([1, -2], [2, 3]), [{ 1: 0, 2: 1 }, 0]);
    assert.deepEqual(s([1, -2]), [{ 1: 0 }, -2]);
  });
  test('T4: rastgele dizilerde paylar ile emirsiz satırın toplamıdır, eksi olmaz, kesin pay gerçek paydan büyük değildir', () => {
    let t = 7;
    const r = (n: number): number => { t = (t * 48_271) % 2_147_483_647; return t % n; };
    let kesinGorulen = 0;
    for (let d = 0; d < 1500; d += 1) {
      const gercek = [0, 0, 0, 0]; // 0: sahipsiz
      const l: H[] = [];
      for (let i = 0; i < 12; i += 1) {
        const e = r(4);
        const emir = e === 0 ? null : e;
        const toplam = gercek.reduce((a, b) => a + b, 0);
        if (r(2) === 0 || toplam === 0) {
          const m = 1 + r(4);
          gercek[e]! += m;
          l.push([emir, m]);
        } else {
          const m = 1 + r(toplam);
          let k = m;
          const al = (x: number, enCok: number) => { const a = Math.min(Math.max(0, enCok), k); gercek[x]! -= a; k -= a; };
          if (e !== 0) al(e, gercek[e]!);
          al(0, gercek[0]!);
          // Çekme sınırı: emir öteki emrin kesin payını ancak başka parça kalmayınca alır.
          const { kesin } = g(l);
          if (e !== 0) for (const x of [1, 2, 3]) al(x, gercek[x]! - Number(kesin.get(x) ?? 0n));
          while (k > 0) { const x = 1 + r(3); al(x, Math.min(1, gercek[x]!)); }
          l.push([emir, -m]);
        }
        const p = g(l);
        assert.ok(p.emirsiz >= 0n);
        for (const [x, v] of p.kesin) {
          assert.ok(v >= 0n && Number(v) <= gercek[x]!, JSON.stringify([l, gercek]));
          if (v > 0n) kesinGorulen += 1;
        }
        assert.equal([...p.kesin.values()].reduce((a, b) => a + b, p.emirsiz), BigInt(gercek.reduce((a, b) => a + b, 0)));
      }
    }
    assert.ok(kesinGorulen > 5000, String(kesinGorulen));
  });
});

describe('emirsizStatuPaylari (4481 D2)', () => {
  const p = (satirlar: [number, number][], rezervler: [number, number][]) => [...emirsizStatuPaylari(
    satirlar.map(([id, m]) => ({ id, miktar: BigInt(m) * 1000n })), rezervler.map(([e, m]) => ({ uretimEmriId: e, miktar: BigInt(m) * 1000n })),
  )].map(([id, x]) => [id, x.map((y) => [y.uretimEmriId, Number(y.miktar / 1000n)])]);
  test('tek satır, tek emir: rezerv kadar', () => assert.deepEqual(p([[1, 5]], [[7, 5]]), [[1, [[7, 5]]]]));
  test('iki emir 3 + 2: her biri kendi payını alır; satır 4 iken küçük kimlikli emir önce, toplam satırı aşmaz', () => {
    assert.deepEqual(p([[1, 5]], [[9, 2], [8, 3]]), [[1, [[8, 3], [9, 2]]]]);
    assert.deepEqual(p([[1, 4]], [[8, 3], [9, 2]]), [[1, [[8, 3], [9, 1]]]]);
  });
  test('iki konum: pay bir kez dağıtılır, ilk satırda karşılanan ikinci satırda görünmez', () => {
    assert.deepEqual(p([[1, 4], [2, 5]], [[8, 3], [9, 2]]), [[1, [[8, 3], [9, 1]]], [2, [[9, 1]]]]);
  });
  test('rezerv yoksa ya da satır boşsa pay yok', () => {
    assert.deepEqual(p([[1, 5]], []), []);
    assert.deepEqual(p([[1, 0]], [[8, 3]]), []);
  });
  test('4985: yeri bilinmeyen ayrılan önce bitmiş işten artan olmayan parçadan karşılanır; yetmezse ondan', () => {
    const q = (rezerv: number) => [...emirsizStatuPaylari([{ id: 1, miktar: 3000n, artan: 3000n }, { id: 2, miktar: 4000n, artan: 1000n }], [{ uretimEmriId: 8, miktar: BigInt(rezerv) * 1000n }])]
      .map(([id, x]) => [id, x.map((y) => Number(y.miktar / 1000n))]);
    assert.deepEqual([q(3), q(5), q(9)], [[[2, [3]]], [[1, [2]], [2, [3]]], [[1, [3]], [2, [4]]]]);
  });
  // 4700: emir önce kendi ürettiği satırdan alır; her durumda satırın toplamı miktarını, emrin toplamı rezervini aşmaz.
  const k = (satirlar: [number, number][], rezervler: [number, number][], kendi: [satir: number, emir: number, miktar: number][]) => {
    const m = new Map<number, { uretimEmriId: number; miktar: bigint }[]>();
    for (const [s, e, x] of kendi) m.set(s, [...(m.get(s) ?? []), { uretimEmriId: e, miktar: BigInt(x) }]);
    const c = [...emirsizStatuPaylari(satirlar.map(([id, x]) => ({ id, miktar: BigInt(x) })), rezervler.map(([e, x]) => ({ uretimEmriId: e, miktar: BigInt(x) })), m)]
      .map(([id, x]): [number, [number, number][]] => [id, x.map((y) => [y.uretimEmriId, Number(y.miktar)])]);
    const topla = (x: [number, number][]) => x.reduce((t, y) => t + y[1], 0);
    for (const [id, x] of c) assert.ok(topla(x) <= satirlar.find((s) => s[0] === id)![1], 'satır aşılmaz');
    for (const [e, r] of rezervler) assert.ok(topla(c.flatMap(([, x]) => x.filter((y) => y[0] === e))) <= r, 'rezerv aşılmaz');
    assert.equal(topla(c.flatMap(([, x]) => x)), Math.min(topla(satirlar), topla(rezervler)), 'dağıtılan toplam, kendi parçası olsa da olmasa da aynı');
    return c;
  };
  test('eski giriş başka emrin artığıysa pay emrin kendi satırından; yetmezse kalanı artıktan', () => {
    assert.deepEqual(k([[1, 5], [2, 8]], [[9, 8]], [[2, 9, 8]]), [[2, [[9, 8]]]]);
    assert.deepEqual(k([[1, 5], [2, 8]], [[9, 10]], [[2, 9, 8]]), [[1, [[9, 2]]], [2, [[9, 8]]]]);
    assert.deepEqual(k([[1, 5], [2, 8]], [[9, 6]], [[2, 9, 8]]), [[2, [[9, 6]]]], 'pay rezervle sınırlı');
  });
  test('küçük kimlikli emir öteki emrin satırını almaz; aynı satırda her emir kendi netini alır', () => {
    assert.deepEqual(k([[1, 8], [2, 5]], [[7, 5], [9, 8]], [[1, 9, 8], [2, 7, 5]]), [[1, [[9, 8]]], [2, [[7, 5]]]]);
    assert.deepEqual(k([[1, 8]], [[7, 8], [9, 3]], [[1, 7, 5], [1, 9, 3]]), [[1, [[7, 5], [9, 3]]]]);
    assert.deepEqual(k([[1, 9]], [[7, 8], [9, 3]], [[1, 7, 5], [1, 9, 3]]), [[1, [[7, 6], [9, 3]]]], 'iki geçişin payı tek satırda birleşir');
  });
  test('netler satırdan çoksa küçük kimlik önce; eksi net pay vermez', () => {
    assert.deepEqual(k([[1, 6]], [[7, 5], [9, 3]], [[1, 7, 5], [1, 9, 3]]), [[1, [[7, 5], [9, 1]]]]);
    assert.deepEqual(k([[1, 4], [2, 4]], [[9, 4]], [[1, 9, -2], [2, 9, 4]]), [[2, [[9, 4]]]]);
  });
  // 4822: eksi, ayrılana yalnız emrin kendi satırlarında duran ve ayrılanın karşılamadığı parçası kadar eklenir.
  const ek = (satirlar: [number, number][], rezervler: [emir: number, ayrilan: number, eksi: number][], kendi: [satir: number, emir: number, miktar: number][]) =>
    [...emirsizStatuPaylari(satirlar.map(([id, x]) => ({ id, miktar: BigInt(x) })), rezervler.map(([e, x, y]) => ({ uretimEmriId: e, miktar: BigInt(x), eksi: BigInt(y) })),
      new Map(satirlar.map(([id]) => [id, kendi.filter((k) => k[0] === id).map(([, e, x]) => ({ uretimEmriId: e, miktar: BigInt(x) }))])))]
      .map(([id, x]): [number, [number, number][]] => [id, x.map((y) => [y.uretimEmriId, Number(y.miktar)])]);
  test('4822: eksi kadar pay kendi satırından gelir; üretilmeyen parça ve öteki emrin ayrılanı alınmaz', () => {
    assert.deepEqual(ek([[1, 15]], [[7, 3, 3], [9, 4, 0]], [[1, 7, 6], [1, 9, 4]]), [[1, [[7, 6], [9, 4]]]]);
    assert.deepEqual(ek([[1, 15]], [[7, 0, 5]], [[1, 7, 3]]), [[1, [[7, 3]]]], 'üretilenden fazlası sayıldı');
    assert.deepEqual(ek([[1, 9]], [[7, 0, 3]], []), [], 'hiç üretilmedi');
    assert.deepEqual(ek([[1, 6], [2, 4]], [[7, 0, 6], [9, 4, 0]], [[1, 7, 6]]), [[1, [[7, 6]]], [2, [[9, 4]]]]);
    assert.deepEqual(ek([[1, 3], [2, 4]], [[7, 0, 6], [9, 4, 0]], [[1, 7, 6]]), [[1, [[7, 3]]], [2, [[9, 4]]]], 'satırından eksilen kısım öteki satırdan tamamlanmaz');
    assert.deepEqual(ek([[1, 5], [2, 3]], [[7, 5, 4]], [[2, 7, 3]]), [[1, [[7, 2]]], [2, [[7, 3]]]], 'kendi parçası ayrılandan azsa eksi pay eklemez');
  });
  test('4822: rastgele dağılımda satır aşılmaz, pay eksi olmaz, en çok ayrılan + eksi; eksi arttıkça emrin toplam payı azalmaz', () => {
    let t = 4822;
    const r = (n: number): number => { t = (t * 1103515245 + 12345) % 2147483648; return Math.floor((t / 2147483648) * n); };
    for (let i = 0; i < 2000; i += 1) {
      const satirlar = Array.from({ length: 1 + r(4) }, (_, n): [number, number] => [n + 1, r(12) - 2]);
      const rezervler = Array.from({ length: 1 + r(4) }, (_, n): [number, number, number] => [n + 10, r(9) - 1, r(3) === 0 ? r(8) : 0]);
      const kendi = satirlar.flatMap(([s]) => rezervler.map(([e]): [number, number, number] => [s, e, r(9) - 2]));
      const c = ek(satirlar, rezervler, kendi);
      for (const [id, x] of c) {
        assert.ok(x.every((y) => y[1] > 0));
        assert.ok(x.reduce((n, y) => n + y[1], 0) <= satirlar.find((s) => s[0] === id)![1]);
      }
      const toplam = (l: typeof c, e: number) => l.flatMap(([, x]) => x).filter((y) => y[0] === e).reduce((n, y) => n + y[1], 0);
      for (const [e, a, y] of rezervler) assert.ok(toplam(c, e) <= Math.max(a, 0) + y);
      const eksisiz = ek(satirlar, rezervler.map(([e, a]) => [e, a, 0]), kendi);
      const [e] = rezervler[0]!;
      const yalniz = ek(satirlar, rezervler.map(([k, a, y], n) => [k, a, n === 0 ? y : 0]), kendi);
      assert.ok(toplam(yalniz, e) >= toplam(eksisiz, e));
    }
  });
});

test('4750 işlenmemiş girdi: teslim alınmış, statüsüz ve ürün olmayan satır, istasyondaki son adım parçaya statü veriyorsa', () => {
  const adimlar = [{ sira: 2, opNo: 20, istasyonId: 1, statuId: 120 }, { sira: 1, opNo: 10, istasyonId: 1, statuId: null }, { sira: 3, opNo: 30, istasyonId: 2, statuId: null }];
  const x = { koken: 'teslim' as const, malzemeId: 5, statuId: null };
  assert.equal(islenmemisGirdi(x, 9, adimlar, 1), true);
  assert.deepEqual([islenmemisGirdi({ ...x, koken: 'uretim' }, 9, adimlar, 1), islenmemisGirdi({ ...x, koken: null }, 9, adimlar, 1), islenmemisGirdi({ ...x, statuId: 110 }, 9, adimlar, 1),
    islenmemisGirdi(x, 5, adimlar, 1), islenmemisGirdi(x, 9, adimlar, 2), islenmemisGirdi(x, 9, adimlar, 3)], [false, false, false, false, false, false]);
  const reworklu = [...adimlar, { sira: 4, opNo: 21, istasyonId: 1, statuId: null, ugramaz: true }];
  assert.equal(islenmemisGirdi(x, 9, reworklu, 1), true, 'uğranmayan rework adımı istasyonun son adımı değildir');
});

test('5417: okutulan kartta işlenmemiş malzemenin gideceği adım', () => {
  const a = (opNo: number, istasyonId: number | null, ek: object = {}) => ({ sira: opNo / 10, opNo, istasyonId, statuId: null, ad: `Adım ${String(opNo)}`, ...ek });
  const ops = (...n: number[]) => new Set(n);
  const rota = [a(10, 1), a(20, 2), a(30, null), a(40, 1)];
  const coz = (g: Partial<Parameters<typeof islenmemisinSiradakisi>[1]>, r = rota) => islenmemisinSiradakisi(r, { istasyonId: null, istek: null, urunMu: false, alanlar: ops(10), acik: ops(10, 20, 30, 40), ...g });
  assert.deepEqual(coz({}), { opNo: 10, istasyonId: 1 }, 'depodan onu alan adıma');
  assert.deepEqual(coz({ istek: 2 }), { opNo: 20, istasyonId: 2 }, 'açık istek önce gelir');
  assert.deepEqual(coz({ istek: 9 }), { opNo: null, istasyonId: 9 }, 'rotada adımı olmayan istasyonun isteği');
  assert.deepEqual(coz({ istasyonId: 1, alanlar: ops(40) }), { opNo: 40, istasyonId: 1 }, 'aynı istasyonda malzemeyi alan adım, ilk adım değil');
  assert.deepEqual(coz({ istasyonId: 1, alanlar: ops(10, 40), acik: ops(40) }), { opNo: 40, istasyonId: 1 }, 'biten adım atlanır');
  assert.equal(coz({ istasyonId: 1, acik: ops(20, 30, 40) }), 'artan', 'istasyonda artan sonraki istasyona gitmez');
  assert.equal(coz({ acik: ops(20, 30, 40) }), 'artan', 'depoda artan biten adıma gitmez');
  assert.equal(coz({ istek: 1, acik: ops(20, 30, 40) }), 'artan', 'biten adımın kapanmamış isteği');
  assert.deepEqual(coz({ istek: 2, acik: ops(20, 30, 40) }), { opNo: 20, istasyonId: 2 }, 'artanı isteyen başka istasyon');
  assert.notEqual(coz({ istasyonId: 1, alanlar: ops(), acik: ops(20, 30, 40) }), 'artan', 'girdisi yazılmamış rotada artan denmez');
  assert.equal(coz({ urunMu: true, alanlar: ops() }), null, 'depodaki statüsüz ürün');
});

test('4842 işlenmemiş hammaddenin sonraki yeri işleneceği adımdandır; ondan sonra fason varsa daha sonraki istasyon yazılmaz', () => {
  const a = (opNo: number, istasyonId: number | null, ek: object = {}) => ({ sira: opNo / 10, opNo, istasyonId, statuId: null, ad: `Adım ${String(opNo)}`, ...ek });
  const ops = (...n: number[]) => new Set(n);
  const donen = [a(10, 1), a(20, null), a(30, 1), a(40, 2)];
  const fason = { yok: 'fason', adim: { opNo: 20, ad: 'Adım 20' }, cikisOpNo: 10 };
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 1, ops(10)), fason);
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 1, ops()), fason, 'girdi alan adım bilinmiyorsa ilk adım');
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 1, ops(30)), { istasyonId: 2, opNo: 40 }, 'yalnız OP30 alıyorsa OP30dan sonrası');
  assert.deepEqual(hammaddeninSonrakiYeri([a(10, 1), a(20, 1), a(30, 2)], 1, ops(10)), { istasyonId: 2, opNo: 30 }, 'aynı istasyondaki ardışık adım atlanır');
  assert.deepEqual(hammaddeninSonrakiYeri([a(10, 1), a(15, 9, { ugramaz: true }), a(20, 1)], 1, ops(10)), { yok: 'son-adim' });
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 7, ops(10)), { yok: 'rota-disi' });
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 1, ops(40)), { istasyonId: 2, opNo: 40 }, 'buradaki adımlar almıyorsa alan adımın istasyonu');
  assert.deepEqual(hammaddeninSonrakiYeri([a(10, 1), a(20, 3), a(30, 1), a(40, 2)], 1, ops(40)), { istasyonId: 2, opNo: 40 }, 'geriye, OP20ye önerilmez');
  assert.deepEqual(hammaddeninSonrakiYeri(donen, 1, ops(20)), fason, 'alan adım fason');
  // Depodan: malzemenin gideceği yer onu alan adımdır.
  const once = [a(10, null), a(20, 2), a(30, 3)];
  assert.deepEqual(hammaddeninSonrakiYeri(once, null, ops(10)), { yok: 'fason', adim: { opNo: 10, ad: 'Adım 10' }, cikisOpNo: 10 });
  assert.deepEqual(hammaddeninSonrakiYeri(once, null, ops(30)), { istasyonId: 3, opNo: 30 });
  assert.deepEqual(hammaddeninSonrakiYeri([a(10, 5), a(20, null)], null, ops()), { istasyonId: 5, opNo: 10 });
  assert.deepEqual(hammaddeninSonrakiYeri([], null, ops()), { yok: 'rota-disi' });
});

describe('5578: istasyona gelen ve oradan giden parça', () => {
  // 1 istasyon, 2 kabul, 3 raf, 9 firma.
  const h = (yon: IstasyonYolu['yon'], kaynakId: number, hedefId: number, miktar: number, op: number | null = null): IstasyonYolu => ({ yon, kaynakId, hedefId, miktar: BigInt(miktar), op });
  const tasi = (kaynakId: number, hedefId: number, miktar: number) => h('tasima', kaynakId, hedefId, miktar);
  const git = (kaynakId: number, miktar: number, op: number | null) => h('gidis', kaynakId, 9, miktar, op);
  const don = (miktar: number, op: number) => h('donus', 9, 2, miktar, op);
  const say = (...yol: IstasyonYolu[]) => Object.fromEntries(istasyonaGelenleriSay(1, yol).map((y) => [y.konumId, [Number(y.gelen), Number(y.giden)]]));
  const ilkTur = [git(3, 10, 20), don(10, 20), tasi(2, 1, 10)];

  test('sonraki fasona gidiş önceki turun gelişini kapatır; dönünce gelen yeniden sayılır', () => {
    assert.deepEqual(say(...ilkTur), { 2: [10, 0] });
    assert.deepEqual(say(...ilkTur, git(1, 10, 40)), { 2: [0, 0] });
    assert.deepEqual(say(...ilkTur, git(1, 10, 40), don(10, 40), tasi(2, 1, 4)), { 2: [4, 0] });
    assert.deepEqual(say(...ilkTur, git(1, 6, 40)), { 2: [4, 0] }, 'yalnız giden kadarı');
  });

  test('aynı fasona kalanın gidişi dönmüş ve gelmiş olanı kapatmaz', () => {
    assert.deepEqual(say(git(1, 5, 20), don(5, 20), tasi(2, 1, 5), git(1, 5, 20)), { 2: [5, 0] });
    assert.deepEqual(say(...ilkTur, git(1, 6, 40), don(6, 40), tasi(2, 1, 6), git(1, 4, 40)), { 2: [6, 0] }, 'ikinci fasonda da');
    assert.deepEqual(say(...ilkTur, git(1, 10, 40), don(10, 40), tasi(2, 1, 10), git(1, 3, 30)), { 2: [10, 0] }, 'sonraki operasyondan dönen önceki operasyona gitmez');
  });

  test('raftan gönderilende yalnız istasyondan geçmiş olan kapanır', () => {
    assert.deepEqual(say(...ilkTur, tasi(1, 3, 10), git(3, 10, 40)), { 2: [0, 0], 3: [0, 0] });
    assert.deepEqual(say(...ilkTur, tasi(1, 3, 4), git(3, 6, 40)), { 2: [6, 0], 3: [0, 0] });
    assert.deepEqual(say(don(10, 20), tasi(2, 1, 6), git(2, 4, 40)), { 2: [6, 0] }, 'kabulden giden hiç gelmemişti');
  });

  test('iki rafa kalkmış parçadan biri gönderilince yalnız onun yeri kapanır', () => {
    assert.deepEqual(say(...ilkTur, tasi(1, 3, 4), tasi(1, 4, 4), git(4, 4, 40)), { 2: [6, 0], 3: [0, 4], 4: [0, 0] });
  });

  test('operasyonu bilinmeyen gidiş hiçbir şeyi kapatmaz', () => {
    assert.deepEqual(say(...ilkTur, git(1, 10, null)), { 2: [10, 0] });
  });

  test('fason yokken gelen, yürüyen toplamın en büyüğüdür; giden kalanıdır (5231)', () => {
    let z = 7;
    const zar = (n: number) => { z = (z * 48271) % 2147483647; return z % n; };
    for (let i = 0; i < 200; i += 1) {
      const yol = Array.from({ length: 12 }, () => { const yer = 2 + zar(2), m = 1 + zar(5); return zar(2) ? tasi(yer, 1, m) : tasi(1, yer, m); });
      const beklenen = new Map<number, { t: number; enBuyuk: number }>();
      for (const y of yol) {
        const gelen = y.hedefId === 1, karsi = gelen ? y.kaynakId : y.hedefId, k = beklenen.get(karsi) ?? { t: 0, enBuyuk: 0 }, t = k.t + (gelen ? 1 : -1) * Number(y.miktar);
        beklenen.set(karsi, { t, enBuyuk: Math.max(k.enBuyuk, t) });
      }
      assert.deepEqual(say(...yol), Object.fromEntries([...beklenen].map(([k, v]) => [k, [v.enBuyuk, v.enBuyuk - v.t]])));
    }
  });
});
