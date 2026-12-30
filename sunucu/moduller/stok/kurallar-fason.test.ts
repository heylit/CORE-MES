import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  GKK_GIRIS_KARANTINA,
  ayrilanEngeli,
  ayrilanSiniri,
  ayrilanUyarisi,
  eksiOnceGeriAlimi,
  eksiOnceGeriCevir,
  eksiYeri,
  eksikGirdiEngeli,
  gerekenPaylari,
  fasonDonusPayi,
  fasonRedBolumleri,
  geriCevirmeSinirlari,
  girisKontroluDuzeltmeEngeli,
  gkkGirisKonumuEngeli,
  islenenPayi,
  kartLotuSec,
  lotsuzSatirAcigi,
  rezervePaylari,
  teslimEtiketAdimlari,
} from './kurallar.ts';

test('3340 eksik girdi engeli: ilk adımda hammadde, sonra önceki adımın parçası; başka emre ayrılı girdi söylenir; sayım yazılmaz', () => {
  assert.equal(eksikGirdiEngeli({ ilkAdim: true, kod: 'ORN-HM-01', eksik: 3000n, baskaEmreAyrili: 0n }),
    'Hammadde (ORN-HM-01) bu istasyonda yetmiyor; 3 eksik. Hammaddeyi bu istasyona teslim ettirin.');
  assert.equal(eksikGirdiEngeli({ ilkAdim: false, kod: 'ORN-P-01', eksik: 5400n, baskaEmreAyrili: 0n }),
    'Önceki adımın parçası (ORN-P-01) bu istasyonda yetmiyor; 5.4 eksik. Parçayı bu istasyona teslim ettirin.');
  assert.equal(eksikGirdiEngeli({ ilkAdim: true, kod: 'ORN-HM-01', eksik: 6000n, baskaEmreAyrili: 6000n }),
    'Hammadde (ORN-HM-01) bu istasyonda başka emre ayrılı (6); 6 eksik. Ayırmayı yetkili kaldırır ya da bu emre hammadde teslim edilmeli.');
  test('1246 gkkGirisKonumuEngeli ve girisKontroluDuzeltmeEngeli: GKK lotu yalnız karantinaya girer; kararı verilmiş satırın belgesi düzeltilmez', () => {
    assert.equal(gkkGirisKonumuEngeli('karantina'), null);
    assert.equal(gkkGirisKonumuEngeli('kabul'), GKK_GIRIS_KARANTINA);
    assert.equal(girisKontroluDuzeltmeEngeli([]), null);
    assert.equal(girisKontroluDuzeltmeEngeli([{ miktar: '5', bekleyen: '5.000' }]), null);
    assert.match(girisKontroluDuzeltmeEngeli([{ miktar: '5', bekleyen: '5' }, { miktar: '2', bekleyen: '0' }]) ?? '', /giriş kontrolü kararı/);
  });
});

describe('stok kuralları: 4282 ayrılanın partilere paylaştırılması (Risk p6)', () => {
  test('adet oranında; adet biriminde tam sayı, diğerinde binde bir; artan son paya, toplam korunur', () => {
    assert.deepEqual(rezervePaylari(100_000n, [0, 33, 33, 34], true), [0n, 33_000n, 33_000n, 34_000n]);
    assert.deepEqual(rezervePaylari(10_000n, [0, 3, 3, 3], true), [0n, 3_000n, 3_000n, 4_000n], 'adette kesir yok, artan son partiye');
    assert.deepEqual(rezervePaylari(10_000n, [0, 3, 3, 3], false), [0n, 3_333n, 3_333n, 3_334n]);
    assert.deepEqual(rezervePaylari(10_500n, [0, 33, 33, 34], false), [0n, 3_465n, 3_465n, 3_570n]);
    assert.deepEqual(rezervePaylari(100_000n, [30, 35, 35], true), [30_000n, 35_000n, 35_000n], 'başlamış emirde ana emrin kalan payı');
    assert.deepEqual(rezervePaylari(1_000n, [0, 50, 50], true), [0n, 0n, 1_000n], '1 adet bölünmez; son partiye');
    assert.deepEqual(rezervePaylari(5_000n, [2, 0], true), [5_000n, 0n], 'artan ağırlığı olan son paya, 0 ağırlığa değil');
    assert.deepEqual(rezervePaylari(0n, [0, 1, 1], true), [0n, 0n, 0n]);
    for (const [m, a, t] of [[7_777n, [1, 2, 3, 4], false], [99_000n, [0, 7, 11, 13], true]] as const) {
      const p = rezervePaylari(m, a, t);
      assert.equal(p.reduce((x, y) => x + y, 0n), m, 'toplam ayrılana eşit');
      assert.ok(p.every((x) => x >= 0n));
    }
  });
});

test('5720: partilerin kendi adetleri için gereken ayrılır, fazlası kimseye ayrılmaz; yetmiyorsa ya da biri bilinmiyorsa oran geçerlidir', () => {
  assert.deepEqual(gerekenPaylari(20_000n, [5_000n, 11_000n]), [5_000n, 11_000n]);
  assert.equal(gerekenPaylari(16_000n, [5_000n, 11_000n]), null, 'tam yetiyor: oran aynı sonucu verir');
  assert.equal(gerekenPaylari(15_000n, [5_000n, 11_000n]), null);
  assert.equal(gerekenPaylari(20_000n, [5_000n, 0n]), null);
});

describe('4404 malzeme etiketi adım numaraları', () => {
  const a = (id: number, opNo: number, istasyonId: number | null, statuId: number | null, durum = 'bekliyor', onculOpNolari: number[] | null = null) =>
    ({ id, sira: opNo / 10, opNo, ad: `Adım ${String(opNo)}`, istasyonId, durum, statuId, onculOpNolari });
  // OP 10 torna (1), OP 20 dış işlem (istasyonsuz), OP 90 paketleme depo istasyonunda (9).
  const rota = [a(1, 10, 1, 101), a(2, 20, null, 102), a(9, 90, 9, null)];
  test('4666 adım çıktısı parçada yapıldığı çıktığı adım; adımsız teslimde sonraki rotadaki sıradaki adım', () => {
    const op = teslimEtiketAdimlari(rota, 1, null, 101);
    assert.deepEqual([op.kaynak?.opNo, op.hedef?.opNo, op.bagli], [10, 20, false], 'OP 90 değil OP 20');
    const bagli = teslimEtiketAdimlari(rota, 1, 9, 102);
    assert.deepEqual([bagli.kaynak?.opNo, bagli.hedef?.opNo, bagli.bagli], [20, 90, true]);
  });
  test('statüsüz parçada sonraki yalnız kayıttaki adım, yapıldığı kaynak istasyonda ondan önceki son adım', () => {
    const iki = [a(1, 10, 1, null, 'tamam'), a(2, 20, 2, null), a(3, 30, 1, null), a(4, 40, 3, null), a(5, 50, 1, null)];
    const op = (k: number | null, h: number | null) => { const r = teslimEtiketAdimlari(iki, k, h, null); return [r.kaynak?.opNo ?? null, r.hedef?.opNo ?? null]; };
    assert.deepEqual(op(1, 2), [10, 20]);
    assert.deepEqual(op(1, 4), [30, 40]);
    assert.deepEqual(op(null, 5), [null, 50]);
    assert.deepEqual(op(2, null), [20, null], 'kayıtta adım yok: tahmin edilmez');
    assert.deepEqual(op(9, 999), [null, null], 'rotada olmayan kayıt');
    assert.deepEqual(teslimEtiketAdimlari([], 1, 2, null).hedef, null);
  });
});

test('4940 lotsuzSatirAcigi: satırın eksisi ya da ötekiler düşülünce kalan eksi, hangisi büyükse; en çok ailenin kendi eksisi', () => {
  const acik = (bakiye: bigint, kendi: bigint, oteki: bigint) => lotsuzSatirAcigi({ bakiye, kendi, oteki });
  assert.deepEqual([acik(-2n, -2n, 0n), acik(1n, -2n, 3n), acik(0n, -2n, 2n), acik(-1n, -3n, 2n)], [2n, 2n, 2n, 3n]);
  // Sayım farkı: fazlası eksiyi kapatır, eksiği ailenin eksisini büyütmez.
  assert.deepEqual([acik(0n, -2n, 0n), acik(3n, -2n, 3n), acik(2n, -2n, 3n), acik(0n, -2n, 3n), acik(-4n, -2n, 0n)], [0n, 0n, 1n, 2n, 2n]);
  // Ötekilerin eksisi: satırda duran eksi kadarı açıktır; kendi eksisi olmayan ailenin açığı yoktur.
  assert.deepEqual([acik(-5n, -5n, -5n), acik(0n, -5n, 0n), acik(-3n, 0n, -3n), acik(-3n, 2n, -5n)], [5n, 0n, 0n, 0n]);
});

describe('4492: sayım düzeltmesinde açık eksi önce kapanır', () => {
  test('eksiOnceGeriCevir: pay partisiz satırlardan önce, gerçek bakiyeyle sınırlı; kalan bugünkü sırayla; pay 0 iken sıra değişmez', () => {
    const satir = (ad: string, partiId: number | null, serbest: string) => ({ ad, partiId, serbest });
    const kaynaklar = [satir('parti', 7, '3'), satir('partisiz', null, '0.6')];
    const al = (istenen: bigint, pay: bigint) => eksiOnceGeriCevir(kaynaklar, istenen, pay).map((x) => [x.ad, x.miktar]);
    assert.deepEqual(al(600n, 600n), [['partisiz', 600n]], 'eksi payı önce');
    assert.deepEqual(al(600n, 0n), [['parti', 600n]], 'eksi yoksa bugünkü sıra');
    assert.deepEqual(al(1200n, 600n), [['partisiz', 600n], ['parti', 600n]], 'pay yetmezse kalan bugünkü sırayla');
    assert.deepEqual(al(600n, 1200n), [['partisiz', 600n]], 'istenenden çok geri çevrilmez');
    assert.deepEqual(eksiOnceGeriCevir([satir('parti', 7, '3'), satir('partisiz', null, '0.3')], 1200n, 1200n).map((x) => [x.ad, x.miktar]),
      [['partisiz', 300n], ['parti', 900n]], 'pay partisiz satırın bakiyesini aşmaz (Risk U1)');
    assert.deepEqual(eksiOnceGeriCevir([satir('partisiz', null, '1'), satir('parti', 7, '3')], 1500n, 600n).map((x) => [x.ad, x.miktar]),
      [['partisiz', 1000n], ['parti', 500n]], 'aynı satır payla ve sırayla alınınca birleşir');
  });
  test('4989: geri çevrilen parça önce emrin, sonra geldiği emrin, sonra kimsenin; öteki emrinkine en son geçilir', () => {
    // Emir 1, geldiği emir 9, öteki emir 2.
    const kesin: Record<string, ReadonlyMap<number, bigint>> = {
      otekinin: new Map([[2, 5000n]]), ustun: new Map([[9, 1000n], [2, 1000n]]), kendi: new Map([[1, 2000n], [2, 1000n]]), sahipsiz: new Map([[2, 1000n]]),
    };
    const satir = (ad: string, serbest: string, partiId: number | null = 7) => ({ ad, partiId, serbest });
    const satirlar = [satir('otekinin', '5'), satir('sahipsiz', '3'), satir('ustun', '2'), satir('kendi', '3')];
    const sinirlar = geriCevirmeSinirlari<(typeof satirlar)[number]>(1, [9], (k) => ({ serbest: BigInt(k.serbest) * 1000n, kesin: kesin[k.ad]! }));
    const al = (istenen: bigint, sira = satirlar) => Object.fromEntries(eksiOnceGeriCevir(satirlar, istenen, 0n, { sira, sinirlar }).map((x) => [x.ad, x.miktar]));
    assert.deepEqual(al(2000n), { kendi: 2000n });
    assert.deepEqual(al(3000n), { kendi: 2000n, ustun: 1000n });
    assert.deepEqual(al(5000n), { kendi: 2000n, ustun: 1000n, sahipsiz: 2000n });
    assert.deepEqual(al(6000n), { kendi: 2000n, ustun: 1000n, sahipsiz: 2000n, otekinin: 1000n });
    assert.deepEqual(al(13000n), { otekinin: 5000n, sahipsiz: 3000n, ustun: 2000n, kendi: 3000n }, 'toplam bakiyeyi aşmaz');
    const ikisi = [satir('a', '2'), satir('b', '2')];
    const benim = geriCevirmeSinirlari<(typeof ikisi)[number]>(1, [], () => ({ serbest: 2000n, kesin: new Map([[1, 2000n]]) }));
    assert.deepEqual(eksiOnceGeriCevir(ikisi, 2000n, 0n, { sira: [...ikisi].reverse(), sinirlar: benim }).map((x) => x.ad), ['b'], 'kendi payında verilen sıra');
    const eksili = [satir('partisiz', '1', null), satir('kendi', '3')];
    const s2 = geriCevirmeSinirlari<(typeof eksili)[number]>(1, [], (k) => ({ serbest: BigInt(k.serbest) * 1000n, kesin: new Map([[1, BigInt(k.serbest) * 1000n]]) }));
    assert.deepEqual(eksiOnceGeriCevir(eksili, 2500n, 1000n, { sira: eksili, sinirlar: s2 }).map((x) => [x.ad, x.miktar]), [['partisiz', 1000n], ['kendi', 1500n]], 'eksi payı bir kez sayılır');
  });
  test('eksiOnceGeriAlimi: açık eksili yerin onaylı eksi partisiz çıkışı önce, açık eksi kadar; eksi kapalıysa sıra değişmez', () => {
    const cikis = (id: number, miktar: string, partiId: number | null, onayliEksi: boolean, statuId: number | null = 5) =>
      ({ id, miktar, konumId: 1, partiId, statuId, kaliteDurumu: 'serbest' as const, onayliEksi });
    const liste = [cikis(3, '0.6', 9, false), cikis(2, '0.6', null, true), cikis(1, '0.6', 8, false)];
    const ozet = (a: ReturnType<typeof eksiOnceGeriAlimi<ReturnType<typeof cikis>>>) => a.map((x) => [x.cikislar.map((h) => h.id), x.miktar]);
    assert.deepEqual(ozet(eksiOnceGeriAlimi(liste, new Map([[eksiYeri(1, 5), 600n]]), 600n)), [[[2], 600n], [[3, 1], 0n]], 'açık eksi önce');
    assert.deepEqual(ozet(eksiOnceGeriAlimi(liste, new Map([[eksiYeri(1, 5), 0n]]), 600n)), [[[3, 2, 1], 600n]], 'eksi kapalı: en yeniden');
    assert.deepEqual(ozet(eksiOnceGeriAlimi(liste, new Map(), 600n)), [[[3, 2, 1], 600n]]);
    assert.deepEqual(ozet(eksiOnceGeriAlimi(liste, new Map([[eksiYeri(1, 5), 600n]]), 1200n)), [[[2], 600n], [[3, 1], 600n]], 'kalan bugünkü sırayla');
    const iki = [cikis(5, '0.6', null, true), cikis(4, '0.6', null, true), cikis(3, '0.6', 9, false)];
    assert.deepEqual(ozet(eksiOnceGeriAlimi(iki, new Map([[eksiYeri(1, 5), 600n]]), 1200n)), [[[5], 600n], [[4, 3], 600n]],
      'öne alınan açık eksiyi aşmaz (Risk U2); fazlası bugünkü sırada');
    assert.deepEqual(ozet(eksiOnceGeriAlimi([cikis(2, '0.6', null, true, null)], new Map([[eksiYeri(1, 5), 600n]]), 600n)), [[[2], 600n]], 'başka yerin eksisi öne alınmaz');
    assert.deepEqual(ozet(eksiOnceGeriAlimi(liste, new Map([[eksiYeri(1, 5), 600n]]), 1200n, 200n)), [[[2], 200n], [[3, 1], 1000n]], '5401: eksiden en çok serbest dönen kadar');
  });
});

describe('4494 D2: kartın lotu emrin tek mal kabul lotu', () => {
  test('tek lot ve engel yok -> lot; aynı lot iki kez -> lot; iki lot, üretim çıktısı lot ya da lot yok -> null (lot uydurulmaz)', () => {
    assert.equal(kartLotuSec([{ id: 7, uretimEmriId: null }]), 7);
    assert.equal(kartLotuSec([{ id: 7, uretimEmriId: null }, { id: 7, uretimEmriId: null }]), 7);
    assert.equal(kartLotuSec([{ id: 7, uretimEmriId: null }, { id: 8, uretimEmriId: null }]), null);
    assert.equal(kartLotuSec([{ id: 7, uretimEmriId: 3 }]), null);
    assert.equal(kartLotuSec([]), null);
  });
});

test('4825 fasonRedBolumleri: karar bekleyen düşülür, önce red dönen adım alır, artan hiçbir adıma yazılmaz', () => {
  const a = (miktar: bigint, redDuran: bigint) => ({ miktar, redDuran });
  // Tek adım: 5 döndü, 3'ü bekliyor.
  assert.deepEqual(fasonRedBolumleri(2n, 3n, [a(5n, 2n)]), [2n]);
  assert.deepEqual(fasonRedBolumleri(1n, 3n, [a(5n, 0n)]), [1n], 'karantinada sonradan red olan');
  // Hepsi bekliyor: red başka işindir.
  assert.deepEqual(fasonRedBolumleri(1n, 4n, [a(4n, 0n)]), [0n]);
  assert.deepEqual(fasonRedBolumleri(3n, 3n, [a(5n, 2n)]), [2n]);
  // Ortak lot.
  assert.deepEqual(fasonRedBolumleri(2n, 4n, [a(3n, 0n), a(3n, 2n)]), [0n, 2n]);
  assert.deepEqual(fasonRedBolumleri(3n, 3n, [a(3n, 0n), a(3n, 2n)]), [1n, 2n]);
  assert.deepEqual(fasonRedBolumleri(1n, 9n, [a(3n, 1n)]), [0n], 'bekleyende başka işin parçası da varsa eksiye inmez');
  assert.deepEqual(fasonRedBolumleri(1n, 0n, []), []);
  });

describe('istasyondan ayrılmış parçanın sınırı (4883)', () => {
  const b = (n: number): bigint => BigInt(Math.round(n * 1000));
  // sayilan: isteğin öncesindeki adet; birim: parça başı malzeme. paylar: [emir, miktar]; cevrilen: [burada, miktar].
  const sinir = (g: { sayilan: number; dus: number; duran: number; paylar: [number, number][]; cevrilen: [boolean, number][]; birim?: number; emirler?: number[] }) => ayrilanSiniri({
    emirler: g.emirler ?? [1], paylar: g.paylar.map(([uretimEmriId, m]) => ({ uretimEmriId, miktar: b(m) })), duran: b(g.duran), cevrilen: g.cevrilen.map(([burada, m]) => ({ burada, miktar: b(m) })),
    istenen: b(g.dus * (g.birim ?? 1)), azalis: { adet: b(g.dus), kalan: b(g.sayilan - g.dus) },
  });
  test('istasyonda emrin payı yetiyorsa geçer, yetmiyorsa ayrılmış adet söylenir', () => {
    const g = { sayilan: 10, duran: 3, paylar: [[1, 3]] as [number, number][], cevrilen: [[true, 10]] as [boolean, number][] };
    assert.equal(sinir({ ...g, dus: 3 }), null);
    assert.deepEqual(sinir({ ...g, dus: 4 }), { ayrilan: 7n });
    assert.deepEqual(sinir({ ...g, dus: 10 }), { ayrilan: 7n });
  });
  test('başka emrin payı düşülür; emirsiz taşınan parça bakiyeden görülür', () => {
    const g = { sayilan: 10, dus: 10, cevrilen: [[true, 10]] as [boolean, number][] };
    assert.deepEqual(sinir({ ...g, duran: 10, paylar: [[1, 3], [2, 7]] }), { ayrilan: 7n });
    assert.deepEqual(sinir({ ...g, duran: 4, paylar: [[1, 10]] }), { ayrilan: 6n }, 'emirsiz çıkan 6');
    assert.equal(sinir({ ...g, duran: 10, paylar: [[1, 3]] }), null, 'emirli çıkan 7 emirsiz döndü');
    assert.equal(sinir({ ...g, duran: 10, paylar: [[1, 8], [3, 2]], emirler: [1, 3] }), null, 'katılmış kol');
  });
  test('stoğa yansımamış sayım engel değildir', () => {
    const g = { sayilan: 10, duran: 2, paylar: [[1, 2]] as [number, number][], cevrilen: [[true, 5]] as [boolean, number][] };
    assert.equal(sinir({ ...g, dus: 7 }), null);
    assert.deepEqual(sinir({ ...g, dus: 8 }), { ayrilan: 3n });
    assert.equal(sinir({ sayilan: 10, dus: 10, duran: 0, paylar: [], cevrilen: [] }), null);
  });
  test('başka istasyonda sayılan kısım buradan geri alınmaz; ayrılan yalnız buradakidir', () => {
    const g = { sayilan: 10, cevrilen: [[true, 4], [false, 6]] as [boolean, number][] };
    assert.deepEqual(sinir({ ...g, dus: 6, duran: 4, paylar: [[1, 4]] }), { buradan: 4n });
    assert.deepEqual(sinir({ ...g, dus: 4, duran: 3, paylar: [[1, 3]] }), { ayrilan: 1n });
    assert.equal(sinir({ ...g, dus: 4, duran: 4, paylar: [[1, 4]] }), null);
  });
  test('kesirli birimde ayrılan yukarı, geri alınabilen aşağı yuvarlanır', () => {
    assert.deepEqual(sinir({ sayilan: 10, dus: 8, birim: 2.5, duran: 19, paylar: [[1, 19]], cevrilen: [[true, 25]] }), { ayrilan: 3n });
    assert.deepEqual(sinir({ sayilan: 10, dus: 6, birim: 2.5, duran: 9, paylar: [[1, 9]], cevrilen: [[true, 10], [false, 15]] }), { buradan: 3n });
  });
  test('iletiler OP numarasını ve adedi söyler', () => {
    assert.match(ayrilanEngeli(10, { ayrilan: 7n }), /^OP 10: 7 adet bu istasyondan ayrıldı/u);
    assert.match(ayrilanEngeli(null, { buradan: 4n }), /^bu istasyondan en çok 4 adet/u);
    assert.match(ayrilanUyarisi(20, { ayrilan: 7n }), /^OP 20: 7 adet istasyondan ayrıldığı/u);
  });
});

describe('4827: fason dönüşünde girilen adedin ayrılışı', () => {
  const pay = (girilen: number, acik: number, stok: number, hasar = 0) => { const p = fasonDonusPayi({ girilen, hasar, acik, stok }); return [p.islenen, p.fazla, p.tasinmamis]; };
  test('açığa sığmayan fazla, sığıp stokta görünmeyen taşınmamıştır; hasarlı ikisinden de düşer; üçünün toplamı girilendir', () => {
    assert.deepEqual([pay(10, 10, 10), pay(8, 10, 10), pay(12, 10, 10)], [[10, 0, 0], [8, 0, 0], [10, 2, 0]]);
    assert.deepEqual([pay(10, 10, 8), pay(12, 10, 8), pay(8, 10, 8)], [[8, 0, 2], [8, 2, 2], [8, 0, 0]]);
    assert.deepEqual(pay(12, 10, 13), [10, 2, 0], 'stokta çok görünen başka parça sayacı aşırmaz');
    assert.deepEqual([pay(12, 10, 10, 1), pay(9, 10, 10, 1), pay(9, 10, 10, 2)], [[9, 3, 0], [9, 0, 0], [8, 1, 0]]);
    assert.deepEqual([pay(3, 0, 0), pay(3, 2, 0)], [[0, 3, 0], [0, 1, 2]], 'belgede önceki satır firmadakini bitirdi');
  });
  test('yazılan sipariş miktarı işlenen adede oranlanır; hepsi işlendiyse ya da yazılmadıysa aynen kalır', () => {
    assert.deepEqual([islenenPayi('24', 10n, 12n), islenenPayi('24', 12n, 12n), islenenPayi(undefined, 10n, 12n)].map((x) => (x === undefined ? null : Number(x))), [20, 24, null]);
  });
});
