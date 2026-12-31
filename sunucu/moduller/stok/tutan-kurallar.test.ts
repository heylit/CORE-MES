import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KARARINI_BEKLER, kendiKararini } from './red-paylari-kurallar.ts';
import { acilabilir, hareketiIsle, kapanisiIsle, kapanistaAcilacak, yerToplamlari, type Dilim, type DilimYeri, type GeriAlinan, type SaklananDilim, type Tutan, type TutanHareketi, type TutmaOlayi, donusumEslestir } from './tutan-kurallar.ts';

// 5563: sayılar uydurmadır; binde bir birimle (bigint) çalışılır.
const yer = (kalite: string, konumId = 1, statuId: number | null = null): DilimYeri => ({ malzemeId: 7, konumId, partiId: 3, statuId, kaliteDurumu: kalite });
const tut = (kayit: string): TutmaOlayi => ({ olay: 'tut', tur: 'uygunsuzluk', kayit });
const birak = (kayit: string): TutmaOlayi => ({ olay: 'birak', tur: 'uygunsuzluk', kayit });
const h = (x: Partial<TutanHareketi> & { miktar: bigint }): TutanHareketi => ({ kaynak: null, hedef: null, isEmriId: null, olaylar: [], ...x });
const ozet = (l: readonly Dilim[]): string[] =>
  l.map((d) => `${d.yer.kaliteDurumu}@${String(d.yer.konumId)} ${String(d.miktar)} [${d.tutanlar.map((t: Tutan) => `${t.kayit}:${t.hukum ?? 'acik'}${t.kaldirildi ? '-kalkti' : ''}`).sort().join(',')}]`).sort();
const sirayla = (hareketler: readonly TutanHareketi[], ilk: readonly Dilim[] = []): Dilim[] =>
  hareketler.reduce<Dilim[]>((l, x, i) => hareketiIsle(l, x, 100 + i * 10).dilimler, [...ilk]);

describe('tutulan parçanın dilimleri (5563)', () => {
  test('tutma hareketi dilim açar; bırakma hareketi dilimi kapatır ve kayıttan düşürür', () => {
    const tutulan = sirayla([h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 5000n, olaylar: [tut('a')] })]);
    assert.deepEqual(ozet(tutulan), ['red@1 5000 [a:acik]']);
    assert.equal(acilabilir(tutulan[0]!), false);
    const birakilan = sirayla([h({ kaynak: yer('red'), hedef: yer('serbest'), miktar: 5000n, olaylar: [birak('a')] })], tutulan);
    assert.deepEqual(birakilan, []);
  });

  const karar = (olay: 'tut' | 'birak', kayit = '10'): TutmaOlayi => ({ olay, tur: 'ilk_parca', kayit });
  const kapansa = (l: readonly Dilim[], kayit: string): Record<string, bigint> => Object.fromEntries(['acilan', 'bekleyen', 'bilinmiyor'].flatMap((ad) => {
    const m = kapanistaAcilacak(l, kayit, new Set([3])).reduce((t, x) => t + x[ad as 'acilan'], 0n);
    return m === 0n ? [] : [[ad, m]];
  }));
  test('ilk parça kararı reddedilmiş parça ile kararını bekleyen ayrıdır: kapanışta yalnız bekleyen beklemeye döner', () => {
    for (const once of ['ret', 'bekler'] as const) {
      const reddedilen = [h({ hedef: yer('karar_bekliyor'), miktar: 2000n, olaylar: [karar('tut', '10')] }), h({ kaynak: yer('karar_bekliyor'), hedef: yer('red'), miktar: 2000n, olaylar: [karar('tut', '10')] })];
      const bekleyen = [h({ hedef: yer('karar_bekliyor'), miktar: 3000n, olaylar: [karar('tut', '20')] }), h({ kaynak: yer('karar_bekliyor'), hedef: yer('red'), miktar: 3000n, olaylar: [tut('a')] })];
      const l = sirayla([...(once === 'ret' ? [...reddedilen, ...bekleyen] : [...bekleyen, ...reddedilen]), h({ kaynak: yer('red'), hedef: yer('red'), miktar: 2000n, olaylar: [tut('a')] })]);
      assert.deepEqual(kapansa(l, 'a'), { bekleyen: 3000n }, once);
      const sonra = sirayla([h({ kaynak: yer('red'), hedef: yer('karar_bekliyor'), miktar: 3000n, olaylar: [birak('a')] })], l);
      assert.deepEqual(sonra.map((d) => [d.yer.kaliteDurumu, d.miktar, d.tutanlar.filter((t) => t.tur === 'ilk_parca').map((t) => t.kayit)]).sort(), [['karar_bekliyor', 3000n, ['20']], ['red', 2000n, ['10']]], once);
    }
  });
  test('sayımın kendi kararını bekleyen girişi: bekleyen, bir de notu bunu söyleyen kırmızı; malzemesi kırmızı olan değil', () => {
    const bak = (kalite: string, aciklama: string | null): boolean => kendiKararini({ kalite, aciklama });
    assert.deepEqual([bak('karar_bekliyor', null), bak('red', `Sayım${KARARINI_BEKLER}`), bak('red', 'Sayım'), bak('red', null), bak('red', `${KARARINI_BEKLER} · x`), bak('serbest', KARARINI_BEKLER)], [true, true, false, false, false, false]);
  });
  test('lotuna kavuşan parça: ara durakta dilim kalmaz, tutanları hangi çevirmede eklendiğiyle birlikte taşınır; sayım geri alınınca yalnız kendi eklediği kalkar', () => {
    const op10 = yer('karar_bekliyor', 1, 10), op20 = yer('karar_bekliyor', 1, 20);
    const sayilan = sirayla([h({ hedef: op10, miktar: 2000n, olaylar: [karar('tut', '10')] }), h({ kaynak: op10, hedef: op20, miktar: 2000n, olaylar: [karar('tut', '20')] })]);
    const giden = hareketiIsle(sayilan, h({ kaynak: op20, hedef: yer('serbest', 1, 10), miktar: 1000n, donusuyor: true }), 50);
    assert.deepEqual([ozet(giden.dilimler), giden.tasinan.map((x) => x.miktar)], [['karar_bekliyor@1 1000 [10:acik,20:acik]'], [1000n]]);
    const lotlu = { ...op20, partiId: 4 };
    const gelen = hareketiIsle(giden.dilimler, h({ kaynak: { ...yer('serbest', 1, 10), partiId: 4 }, hedef: lotlu, miktar: 1000n, gelen: { gruplar: [giden.tasinan.map((x) => ({ urun: x.miktar, tutanlar: x.tutanlar, bilinmiyor: x.bilinmiyor, aynen: true as const }))] } }), 60);
    const geri = hareketiIsle(gelen.dilimler, h({ kaynak: lotlu, hedef: { ...op10, partiId: 4 }, miktar: 1000n, olaylar: [{ olay: 'vazgec', tur: 'ilk_parca', kayit: '20' }] }), 70);
    assert.deepEqual(geri.dilimler.map((d) => [d.yer.partiId, d.yer.statuId, d.tutanlar.map((t) => t.kayit)]), [[3, 20, ['10', '20']], [4, 10, ['10']]]);
  });
  test('lotuna kavuşan kırmızı parça serbest kalmıyor: kimsenin tutmadığı dilim öne alınmaz', () => {
    const l = sirayla([h({ hedef: yer('red'), miktar: 1000n, olaylar: [tut('a')] }), h({ hedef: yer('red'), miktar: 1000n, olaylar: [tut('b')] })]).map((d, i) => (i === 0 ? d : { ...d, tutanlar: d.tutanlar.map((t) => ({ ...t, hukum: 'birakan' as const })) }));
    assert.deepEqual(hareketiIsle(l, h({ kaynak: yer('red'), hedef: yer('serbest'), miktar: 1000n, donusuyor: true }), 50).tasinan.map((x) => x.tutanlar[0]!.kayit), ['a']);
  });
  test('ilk parça kararının kapanışı: yalnız başka tutanı olan bekleyende işler, verilmiş kararı değiştirmez, geri almada da öyledir', () => {
    const o = { tur: 'ilk_parca', kayit: '20' } as const;
    const kirmizi = (kayit20: TutmaOlayi, oteki: TutmaOlayi | null, i: number): TutanHareketi => h({ hedef: yer('red', i), miktar: 1000n, olaylar: [kayit20, ...(oteki === null ? [] : [oteki])] });
    const bekler: TutmaOlayi = { ...karar('tut', '20'), bekler: true };
    const l = sirayla([kirmizi(bekler, tut('a'), 1), kirmizi(bekler, null, 2), kirmizi(karar('tut', '20'), tut('a'), 3), kirmizi(bekler, karar('tut', '10'), 4)]);
    assert.deepEqual(l.map((d) => d.tutanlar.find((t) => t.kayit === '20')!.ret === true), [false, false, true, false]);
    assert.deepEqual(ozet(kapanisiIsle(l, o, 'birakan')), ['red@1 1000 [20:birakan,a:acik]', 'red@2 1000 [20:acik]', 'red@3 1000 [20:acik,a:acik]', 'red@4 1000 [10:acik,20:birakan]']);
    const ret = kapanisiIsle(l, o, 'birakmayan');
    assert.deepEqual(ozet(ret), ['red@1 1000 [20:birakmayan,a:acik]', 'red@2 1000 [20:acik]', 'red@3 1000 [20:acik,a:acik]', 'red@4 1000 [10:acik,20:birakmayan]']);
    // Sonraki parçanın onayı reddedilmişi açmaz.
    assert.deepEqual(ozet(kapanisiIsle(ret, o, 'birakan')), ozet(ret));
    // Uygunsuzluk bırakınca reddedilmiş parça kırmızı kalır, onaylanmışı açılır.
    assert.deepEqual((['birakan', 'birakmayan'] as const).map((x) => acilabilir(kapanisiIsle(kapanisiIsle(l.slice(0, 1), o, x), { tur: 'uygunsuzluk', kayit: 'a' }, 'birakan')[0]!)), [true, false]);
    // Karardan önceki hareket geri alınırsa parça verilmiş kararıyla döner.
    const asil = h({ kaynak: yer('red'), hedef: yer('red', 5), miktar: 1000n, olaylar: [tut('b')] }), s = hareketiIsle(l.slice(0, 1), asil, 300);
    const geri = h({ kaynak: asil.hedef, hedef: asil.kaynak, miktar: 1000n, geriAlinan: { kaynak: asil.kaynak, hedef: asil.hedef, olaylar: asil.olaylar, saklanan: s.saklanan, kayittanOnce: false, dogumlar: [], acilan: [], kapanislar: [{ ...o, hukum: 'birakan' }] } });
    assert.deepEqual(ozet(hareketiIsle(kapanisiIsle(s.dilimler, o, 'birakan'), geri, 400).dilimler), ['red@1 1000 [20:birakan,a:acik]']);
  });
  test('ret geri alınıp yeniden beklenince ret kalkar, bekleyen reddedilince ret olur; işaret taşınan parçayla gider', () => {
    const bekler = h({ hedef: yer('karar_bekliyor'), miktar: 2000n, olaylar: [karar('tut')] }), ret = h({ kaynak: yer('karar_bekliyor'), hedef: yer('red'), miktar: 2000n, olaylar: [karar('tut')] });
    const geri = h({ kaynak: yer('red'), hedef: yer('karar_bekliyor'), miktar: 2000n, olaylar: [karar('tut')] }), ncr = h({ kaynak: yer('karar_bekliyor'), hedef: yer('red'), miktar: 2000n, olaylar: [tut('a')] });
    const kirmizida = h({ kaynak: yer('red'), hedef: yer('red'), miktar: 2000n, olaylar: [tut('a')] });
    assert.deepEqual(kapansa(sirayla([bekler, ncr]), 'a'), { bekleyen: 2000n });
    assert.deepEqual(kapansa(sirayla([bekler, ret, kirmizida]), 'a'), {});
    assert.deepEqual(kapansa(sirayla([bekler, ret, geri, ncr]), 'a'), { bekleyen: 2000n });
    assert.deepEqual(kapansa(sirayla([bekler, ret, geri, ret, kirmizida]), 'a'), {});
    // Bir bölümü başka rafa taşınınca ikisi de reddedilmiş kalır.
    assert.deepEqual(kapansa(sirayla([bekler, ret, kirmizida, h({ kaynak: yer('red'), hedef: yer('red', 2), miktar: 1000n })]), 'a'), {});
  });
  test('kapanmış uygunsuzluğun parçası karar için çekilip geri verilince kayıt yeniden açılmaz; yeniden açılıp yeniden tutan kayıt açılır', () => {
    const cek = h({ kaynak: yer('red'), hedef: yer('karar_bekliyor'), miktar: 2000n, olaylar: [{ olay: 'cek', tur: 'uygunsuzluk', kayit: 'a' }] });
    const [onay, geri] = [h({ kaynak: yer('karar_bekliyor'), hedef: yer('serbest'), miktar: 2000n, olaylar: [karar('birak')] }), h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 2000n, olaylar: [tut('a')] })];
    const bekleyen = [h({ hedef: yer('karar_bekliyor'), miktar: 2000n, olaylar: [karar('tut')] }), h({ kaynak: yer('karar_bekliyor'), hedef: yer('red'), miktar: 2000n, olaylar: [tut('a')] })];
    for (const [hukum, beklenen] of [['birakan', { acilan: 2000n }], ['birakmayan', {}], ['yeniden_isle', { acilan: 2000n }]] as const) {
      const kapali = kapanisiIsle(sirayla(bekleyen), { tur: 'uygunsuzluk', kayit: 'a' }, hukum), l = sirayla([cek, onay, geri], kapali);
      assert.deepEqual(l.flatMap((d) => d.tutanlar.filter((t) => t.tur === 'uygunsuzluk').map((t) => [t.hukum, t.kaldirildi, t.cekildi])), [[hukum, false, undefined]], hukum);
      assert.deepEqual(kapansa(l, 'b'), beklenen, hukum);
      const acildi = sirayla([h({ kaynak: yer('red'), hedef: yer('red'), miktar: 2000n, olaylar: [tut('a')] })], kapali);
      assert.deepEqual(kapansa(acildi, 'b'), {}, 'yeniden açılan kayıt tutar');
    }
  });
  test('uygunsuzluktan önce kimin tuttuğu yazılmamış parça kapanışta "açılır" sayılmaz; başka kararla serbest kalınca bilinmezliği biter', () => {
    const l = sirayla([h({ kaynak: yer('karar_bekliyor'), hedef: yer('red'), miktar: 2000n, olaylar: [tut('a')] }), h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 1000n, olaylar: [tut('a')] })]);
    assert.deepEqual(kapansa(l, 'a'), { acilan: 1000n, bilinmiyor: 2000n });
    // Kırmızı 5 parçanın yalnız 3'ü kayıttadır; 4'ü alınınca yalnız eksik 1 parça bilinmez.
    const kismen = sirayla([h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 3000n, olaylar: [tut('a')] }), h({ kaynak: yer('red'), hedef: yer('red'), miktar: 4000n, olaylar: [tut('b')] })]);
    assert.equal(kapansa(kismen, 'b')['bilinmiyor'], 1000n);
    // Taşınınca da bilinmez kalır.
    const tasinan = sirayla([h({ kaynak: yer('red'), hedef: yer('red', 2), miktar: 3000n, olaylar: [tut('a')] })], l);
    assert.deepEqual(kapansa(tasinan, 'a'), { acilan: 1000n, bilinmiyor: 2000n });
    const beklemeye = sirayla([h({ kaynak: yer('red'), hedef: yer('karar_bekliyor'), miktar: 2000n, olaylar: [birak('a')] })], l);
    assert.deepEqual(kapansa(beklemeye, 'a'), { acilan: 1000n }, 'beklemeye dönen, kararı bilinmeyendir');
    const yeniden = sirayla([h({ kaynak: yer('red'), hedef: yer('serbest'), miktar: 3000n, olaylar: [birak('a')] }), h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 3000n, olaylar: [tut('b')] })], l);
    assert.deepEqual(kapansa(yeniden, 'b'), { acilan: 3000n });
  });

  test('iki kayıt aynı parçanın bir kısmını tutar: yalnız a, a ve b, yalnız b (T2)', () => {
    const l = sirayla([
      h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 3000n, olaylar: [tut('a')] }),
      // b, kırmızının 2'sini ve serbestten 1'i tutar: kırmızıdan kırmızıya 2, serbestten kırmızıya 1.
      h({ kaynak: yer('red'), hedef: yer('red'), miktar: 2000n, olaylar: [tut('b')] }),
      h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 1000n, olaylar: [tut('b')] }),
    ]);
    assert.deepEqual(ozet(l), ['red@1 1000 [a:acik]', 'red@1 1000 [b:acik]', 'red@1 2000 [a:acik,b:acik]']);
    assert.deepEqual(yerToplamlari(l).map((x) => x.miktar), [4000n]);
  });

  test('biri hurda ile kapanmış parça öteki bırakınca açılmaz (T1, 5385)', () => {
    const ikisi = sirayla([
      h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 2000n, olaylar: [tut('a')] }),
      h({ kaynak: yer('red'), hedef: yer('red'), miktar: 2000n, olaylar: [tut('b')] }),
    ]);
    const hurda = kapanisiIsle(ikisi, { tur: 'uygunsuzluk', kayit: 'b' }, 'birakmayan');
    assert.deepEqual(ozet(hurda), ['red@1 2000 [a:acik,b:birakmayan]']);
    const tamir = kapanisiIsle(hurda, { tur: 'uygunsuzluk', kayit: 'a' }, 'birakan');
    assert.deepEqual(ozet(tamir), ['red@1 2000 [a:birakan,b:birakmayan]'], 'açık tutanı olmayan kırmızı dilim kayıtta durur');
    assert.equal(acilabilir(tamir[0]!), false);
    // Ters sıra: önce a bırakır, b açık kalır.
    const once = kapanisiIsle(ikisi, { tur: 'uygunsuzluk', kayit: 'a' }, 'birakan');
    assert.equal(acilabilir(once[0]!), false);
    // Parça kırmızı durdukça dilimi durur; iki bırakan kapanıştan sonra açılabilir olur.
    const ikisiBirakti = kapanisiIsle(once, { tur: 'uygunsuzluk', kayit: 'b' }, 'birakan');
    assert.equal(ikisiBirakti.length, 1);
    assert.equal(acilabilir(ikisiBirakti[0]!), true);
    // Hurda ile kapanan kayıt yeniden açılıp bırakan kararla kapanırsa son hüküm geçer.
    const hurdali = kapanisiIsle(kapanisiIsle(ikisi, { tur: 'uygunsuzluk', kayit: 'b' }, 'birakan'), { tur: 'uygunsuzluk', kayit: 'a' }, 'birakmayan');
    assert.equal(acilabilir(hurdali[0]!), false);
    assert.equal(acilabilir(kapanisiIsle(hurdali, { tur: 'uygunsuzluk', kayit: 'a' }, 'birakan')[0]!), true);
  });

  test('"yeniden işle" tutmayı sürdürür; lotun sonraki kaydının bırakması kaldırır (S14)', () => {
    const tutulan = sirayla([h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 4000n, olaylar: [tut('a')] })]);
    const yeniden = kapanisiIsle(tutulan, { tur: 'uygunsuzluk', kayit: 'a' }, 'yeniden_isle');
    assert.deepEqual(ozet(yeniden), ['red@1 4000 [a:yeniden_isle]']);
    assert.equal(acilabilir(yeniden[0]!), false);
    // Kontrol kaydı aynı parçayı tutar ve bırakma hareketiyle açar.
    const kontrol = sirayla([h({ kaynak: yer('red'), hedef: yer('red'), miktar: 4000n, olaylar: [tut('k')] })], yeniden);
    assert.deepEqual(sirayla([h({ kaynak: yer('red'), hedef: yer('serbest'), miktar: 4000n, olaylar: [birak('k')] })], kontrol), []);
  });

  test('taşıma dilimi götürür; kısmi taşımada önce hareketin iş emrinin dilimi, sonra en eski gider', () => {
    const iki: Dilim[] = [
      { no: 1, yer: yer('red'), miktar: 2000n, isEmriId: 10, bilinmiyor: false, tutanlar: [{ tur: 'uygunsuzluk', kayit: 'a', hukum: null, kaldirildi: false }] },
      { no: 2, yer: yer('red'), miktar: 3000n, isEmriId: 20, bilinmiyor: false, tutanlar: [{ tur: 'uygunsuzluk', kayit: 'b', hukum: null, kaldirildi: false }] },
    ];
    const emirli = hareketiIsle(iki, h({ kaynak: yer('red'), hedef: yer('red', 2), miktar: 1000n, isEmriId: 20 }), 50);
    assert.deepEqual(ozet(emirli.dilimler), ['red@1 2000 [a:acik]', 'red@1 2000 [b:acik]', 'red@2 1000 [b:acik]']);
    assert.equal(emirli.belirsiz, 0n);
    const emirsiz = hareketiIsle(iki, h({ kaynak: yer('red'), hedef: yer('red', 2), miktar: 1000n }), 50);
    assert.deepEqual(ozet(emirsiz.dilimler), ['red@1 1000 [a:acik]', 'red@1 3000 [b:acik]', 'red@2 1000 [a:acik]']);
    assert.equal(emirsiz.belirsiz, 1000n, 'yaşa göre seçilen miktar ayrı sayılır');
    const hepsi = hareketiIsle(iki, h({ kaynak: yer('red'), hedef: yer('red', 2), miktar: 5000n }), 50);
    assert.equal(hepsi.belirsiz, 0n, 'bütün dilimler gidiyorsa seçim yoktur');
  });

  test('stoktan çıkan parçanın dilimi gider; dilimi olmayan yerden çıkış bir şeyi değiştirmez', () => {
    const tutulan = sirayla([h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 5000n, olaylar: [tut('a')] })]);
    assert.deepEqual(ozet(sirayla([h({ kaynak: yer('red'), miktar: 2000n })], tutulan)), ['red@1 3000 [a:acik]']);
    assert.deepEqual(ozet(sirayla([h({ kaynak: yer('serbest'), miktar: 2000n })], tutulan)), ['red@1 5000 [a:acik]']);
  });

  test('dönüşüm: tutulan girdinin girişteki karşılığı kadar ürün tutulur', () => {
    const tutulan = sirayla([h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 5000n, olaylar: [tut('a')] })]);
    // 10 kg çıkıyor, 5 kg'ı tutulan; 3 adet ürün giriyor.
    const cikis = hareketiIsle(tutulan, h({ kaynak: yer('red'), miktar: 5000n, donusuyor: true }), 50);
    assert.deepEqual(cikis.dilimler, []);
    assert.equal(cikis.tasinan.length, 1);
    const urun: DilimYeri = { malzemeId: 9, konumId: 4, partiId: 8, statuId: null, kaliteDurumu: 'serbest' };
    // 5 kg tutulan girdinin karşılığı 2 adet; 3 adet ürün giriyor.
    const giris = hareketiIsle([], h({ hedef: urun, miktar: 3000n, gelen: { gruplar: [[{ urun: 2000n, tutanlar: cikis.tasinan[0]!.tutanlar, bilinmiyor: false }]] } }), 60);
    assert.deepEqual(giris.dilimler.map((d) => [d.yer.malzemeId, d.miktar, d.tutanlar.map((t) => t.kayit)]), [[9, 2000n, ['a']]]);
    // Karşılık girişten büyükse giriş kadar tutulur.
    const tasan = hareketiIsle([], h({ hedef: urun, miktar: 1000n, gelen: { gruplar: [[{ urun: 2000n, tutanlar: cikis.tasinan[0]!.tutanlar, bilinmiyor: false }]] } }), 60);
    assert.equal(tasan.dilimler[0]!.miktar, 1000n);
    // Aynı malzemenin iki payı yan yana durur; ayrı malzemelerin tutanları üst üste biner (Risk G4).
    const t = (kayit: string) => [{ tur: 'uygunsuzluk' as const, kayit, hukum: null, kaldirildi: false }];
    const yanYana = hareketiIsle([], h({ hedef: urun, miktar: 3000n, gelen: { gruplar: [[{ urun: 1000n, tutanlar: t('a'), bilinmiyor: false }, { urun: 1000n, tutanlar: t('b'), bilinmiyor: false }]] } }), 60);
    assert.deepEqual(yanYana.dilimler.map((d) => [d.miktar, d.tutanlar.map((x) => x.kayit)]), [[1000n, ['a']], [1000n, ['b']]]);
    const ustUste = hareketiIsle([], h({ hedef: urun, miktar: 3000n, gelen: { gruplar: [[{ urun: 2000n, tutanlar: t('a'), bilinmiyor: false }], [{ urun: 1000n, tutanlar: t('b'), bilinmiyor: false }]] } }), 60);
    assert.deepEqual(ustUste.dilimler.map((d) => [d.miktar, d.tutanlar.map((x) => x.kayit)]), [[1000n, ['a', 'b']], [1000n, ['a']]]);
  });

  test('bırakma hareketi kaydın tutmadığı parçayı götürürse sayılır', () => {
    const b: Dilim[] = [{ no: 1, yer: yer('red'), miktar: 2000n, isEmriId: null, bilinmiyor: false, tutanlar: [{ tur: 'uygunsuzluk', kayit: 'b', hukum: null, kaldirildi: false }] }];
    const s = hareketiIsle(b, h({ kaynak: yer('red'), hedef: yer('serbest'), miktar: 2000n, olaylar: [birak('a')] }), 50);
    assert.equal(s.tutmayaniBirakti, 2000n);
    assert.deepEqual(ozet(s.dilimler), ['serbest@1 2000 [b:acik]'], 'açık tutanı olan parça serbest yerde görünür: gece farkı');
  });

  test('sayımda tutulan girdi, karşılığı kadar ürünle önce kendi kalitesindeki girişe bağlanır (Risk G3)', () => {
    const girisler = [{ hareketId: 10, miktar: 6000n, kalite: 'serbest' }, { hareketId: 11, miktar: 5000n, kalite: 'red' }, { hareketId: 12, miktar: 1000n, kalite: 'karar_bekliyor' }];
    // 2 tutulan girdi, 5 kırmızı giriş (3'ü aynı sayımın yeni hurdası): yalnız 2 adet bağlanır.
    assert.deepEqual(donusumEslestir([{ hareketId: 1, miktar: 4000n, kalite: 'red', urun: 2000n }], girisler), [{ cikisHareketId: 1, girisHareketId: 11, miktar: 4000n, urunMiktari: 2000n }]);
    // Karşılık kendi kalitesindeki girişi aşarsa kalan öteki tutulan girişe, sonra serbest girişe yazılır.
    assert.deepEqual(donusumEslestir([{ hareketId: 2, miktar: 6000n, kalite: 'karar_bekliyor', urun: 3000n }], girisler),
      [{ cikisHareketId: 2, girisHareketId: 12, miktar: 2000n, urunMiktari: 1000n }, { cikisHareketId: 2, girisHareketId: 11, miktar: 4000n, urunMiktari: 2000n }]);
    // Tabanı düşüren girdi bütün girişleri tutar.
    assert.deepEqual(donusumEslestir([{ hareketId: 3, miktar: 1200n, kalite: 'sartli', urun: null }], girisler), [
      { cikisHareketId: 3, girisHareketId: 10, miktar: 600n, urunMiktari: 6000n }, { cikisHareketId: 3, girisHareketId: 11, miktar: 500n, urunMiktari: 5000n },
      { cikisHareketId: 3, girisHareketId: 12, miktar: 100n, urunMiktari: 1000n }]);
    assert.deepEqual(donusumEslestir([{ hareketId: 4, miktar: 1000n, kalite: 'red', urun: 1000n }], []), []);
    // Kusuru sayım geçmişinden bilinen girişte tutulan girdi serbest ürüne bağlanmaz: o ürün başka parçadır.
    const beklenen = { hareketId: 5, miktar: 3000n, kalite: 'karar_bekliyor' as const, urun: 3000n };
    const giris = [{ hareketId: 20, miktar: 2000n, kalite: 'serbest' }, { hareketId: 21, miktar: 1000n, kalite: 'red' }];
    assert.deepEqual(donusumEslestir([{ ...beklenen, hesaptan: true }], giris).map((d) => [d.girisHareketId, d.urunMiktari]), [[21, 1000n]]);
    assert.deepEqual(donusumEslestir([beklenen], giris).map((d) => [d.girisHareketId, d.urunMiktari]), [[21, 1000n], [20, 2000n]]);
  });

  const redli = (no: number, kayit: string, konumId = 1, ek: readonly Tutan[] = []): Dilim => ({ no, yer: yer('red', konumId), miktar: 2000n, isEmriId: null, bilinmiyor: false, tutanlar: [{ tur: 'lot_reddi', kayit, hukum: null, kaldirildi: false }, ...ek] });
  const retKalkti = (kayitlar: readonly string[], uretimEmriId: number): TutanHareketi =>
    h({ kaynak: yer('red'), hedef: yer('serbest'), miktar: 2000n, uretimEmriId, olaylar: kayitlar.map((kayit) => ({ olay: 'birak', tur: 'lot_reddi', kayit })) });
  test('kolun kendi reddi yoksa üst işlerden en yakınının parçası gider', () => {
    assert.deepEqual(ozet(hareketiIsle([redli(1, '5/L-1'), redli(2, '17/L-2')], retKalkti(['5/L-1', '17/L-2'], 18), 9).dilimler), ['red@1 2000 [5/L-1:acik]']);
  });
  test('işin iki reddinden sonrakinin parçası önce gider: önce bölünmüş kol yalnız eskisini kaldırabilir', () => {
    assert.deepEqual(ozet(hareketiIsle([redli(1, '5/L-1'), redli(2, '5/L-2')], retKalkti(['5/L-1', '5/L-2'], 5), 9).dilimler), ['red@1 2000 [5/L-1:acik]']);
  });
  test('kalkan reddin parçası başka lotta, alınanı akraba işin reddi tutuyor: tutanlar yer değiştirir ve ayrıca sayılır', () => {
    const s = hareketiIsle([redli(1, '7/L-2'), redli(2, '5/L-1', 2)], retKalkti(['5/L-1'], 8), 9);
    assert.deepEqual([ozet(s.dilimler), s.takaslanan, s.tutmayaniBirakti], [['red@2 2000 [7/L-2:acik]'], 2000n, 0n]);
  });
  test('değişim yalnız iki yanı da yalnız lot reddi tutuyorsa: yoksa kaydın tutmadığı bırakılmış sayılır', () => {
    const baska: Tutan = { tur: 'uygunsuzluk', kayit: 'a', hukum: null, kaldirildi: false };
    for (const l of [[redli(1, '7/L-2')], [redli(1, '7/L-2'), redli(2, '5/L-1', 2, [baska])], [redli(1, '7/L-2', 1, [baska]), redli(2, '5/L-1', 2)]]) {
      const s = hareketiIsle(l, retKalkti(['5/L-1'], 8), 9);
      assert.deepEqual([s.takaslanan, s.tutmayaniBirakti], [0n, 2000n]);
    }
  });
  test('ilgisiz işin parçasıyla yer değiştirmez: numarası aradaki işin aralığında olmayan reddin parçası fark kalır', () => {
    for (const [ret, takas] of [['900/L-9', 0n], ['4/L-9', 0n], ['8/L-9', 2000n]] as const) {
      const s = hareketiIsle([redli(1, ret), redli(2, '5/L-1', 2)], retKalkti(['5/L-1'], 8), 9);
      assert.deepEqual([s.takaslanan, s.tutmayaniBirakti], [takas, 2000n - takas], ret);
    }
  });
  test('başka statüde ya da malzemede duran, ya da başka reddin de tuttuğu parçayla yer değiştirmez', () => {
    const baskaYer = (x: Partial<DilimYeri>): Dilim => { const d = redli(2, '5/L-1', 2); return { ...d, yer: { ...d.yer, ...x } }; };
    const ikiRet: Tutan = { tur: 'lot_reddi', kayit: '6/L-9', hukum: null, kaldirildi: false };
    for (const [ad, oteki] of [['statü', baskaYer({ statuId: 20 })], ['malzeme', baskaYer({ malzemeId: 8 })], ['iki ret', redli(2, '5/L-1', 2, [ikiRet])]] as const) {
      const s = hareketiIsle([redli(1, '7/L-2'), oteki], retKalkti(['5/L-1'], 8), 9);
      assert.deepEqual([s.takaslanan, s.tutmayaniBirakti], [0n, 2000n], ad);
    }
  });
  test('hatalı kaydı kısmi kararla bölünürken önce reddin de tuttuğu ayrılır; yeni ayrılan parçada önce yalnız kaydın tuttuğu', () => {
    const hatali: Tutan = { tur: 'hatali', kayit: '1', hukum: null, kaldirildi: false }, ret: Tutan = { tur: 'lot_reddi', kayit: '5/L-1', hukum: null, kaldirildi: false };
    const d = (no: number, tutanlar: readonly Tutan[]): Dilim => ({ no, yer: yer('karar_bekliyor'), miktar: 1000n, isEmriId: null, bilinmiyor: false, tutanlar });
    const ayrilan = (bolunur: boolean): string[] => ozet(hareketiIsle([d(1, [hatali]), d(2, [ret, hatali])], h({
      kaynak: yer('karar_bekliyor'), hedef: { ...yer('karar_bekliyor', 2), partiId: 4 }, miktar: 1000n, olaylar: [...(bolunur ? [{ olay: 'birak', tur: 'hatali', kayit: '1' } as const] : []), { olay: 'tut', tur: 'hatali', kayit: bolunur ? '2' : '1' }],
    }), 9).dilimler);
    assert.deepEqual([ayrilan(true), ayrilan(false)], [
      ['karar_bekliyor@1 1000 [1:acik]', 'karar_bekliyor@2 1000 [2:acik,5/L-1:acik]'], ['karar_bekliyor@1 1000 [1:acik,5/L-1:acik]', 'karar_bekliyor@2 1000 [1:acik]'],
    ]);
  });
  test('bölünen işin kabulü iki reddi de anar: önce kendi reddinin parçası gider, sonra üst işinki', () => {
    const red = (no: number, kayit: string): Dilim => ({ no, yer: yer('red'), miktar: 2000n, isEmriId: null, bilinmiyor: false, tutanlar: [{ tur: 'lot_reddi', kayit, hukum: null, kaldirildi: false }] });
    const kabul = (miktar: bigint): TutanHareketi => h({ kaynak: yer('red'), hedef: yer('serbest'), miktar, uretimEmriId: 7, olaylar: (['5/L-1', '7/L-1-A'] as const).map((kayit) => ({ olay: 'birak', tur: 'lot_reddi', kayit })) });
    const kalan = (miktar: bigint): string[] => ozet(hareketiIsle([red(1, '5/L-1'), red(2, '7/L-1-A')], kabul(miktar), 50).dilimler).filter((x) => x.startsWith('red'));
    assert.deepEqual([kalan(2000n), kalan(3000n)], [['red@1 2000 [5/L-1:acik]'], ['red@1 1000 [5/L-1:acik]']]);
  });

  // ---- 3b-1b ----------------------------------------------------------------------------------------------------------------------------
  const olay = (ne: TutmaOlayi['olay'], tur: TutmaOlayi['tur'], kayit: string): TutmaOlayi => ({ olay: ne, tur, kayit });
  const tutan = (kayit: string, ek: Partial<Tutan> = {}): Tutan => ({ tur: 'uygunsuzluk', kayit, hukum: null, kaldirildi: false, ...ek });
  const dilim = (no: number, y: DilimYeri, miktar: bigint, tutanlar: Tutan[], ek: Partial<Dilim> = {}): Dilim => ({ no, yer: y, miktar, isEmriId: null, uretimEmriId: null, bilinmiyor: false, tutanlar, ...ek });
  // Hareketi geri alan hareket; önceki hâl, hareketin sakladığıdır.
  const geriAl = (asil: TutanHareketi, saklanan: readonly SaklananDilim[], ek: Partial<GeriAlinan> = {}): TutanHareketi => h({
    kaynak: asil.hedef, hedef: asil.kaynak, miktar: asil.miktar,
    geriAlinan: { kaynak: asil.kaynak, hedef: asil.hedef, olaylar: asil.olaylar, saklanan, kayittanOnce: false, kapanislar: [], dogumlar: [], acilan: [], ...ek },
  });

  test('çekme kaydı kapatmaz: geri verilmeden kapanan kayıt parçayı kendi hükmüyle bırakır (Risk G1)', () => {
    const tutulan = sirayla([h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 3000n, olaylar: [tut('a')] })]);
    const cekilen = sirayla([h({ kaynak: yer('red'), hedef: yer('serbest'), miktar: 2000n, olaylar: [olay('cek', 'uygunsuzluk', 'a')] })], tutulan);
    assert.deepEqual(ozet(cekilen), ['red@1 1000 [a:acik]', 'serbest@1 2000 [a:acik]']);
    const lot = sirayla([h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 2000n, olaylar: [olay('tut', 'lot_reddi', 'l')] })], cekilen);
    for (const [hukum, acilir] of [['birakmayan', false], ['birakan', true]] as const) {
      const son = sirayla([h({ kaynak: yer('red'), hedef: yer('red', 2), miktar: 2000n, olaylar: [olay('birak', 'lot_reddi', 'l')] })], kapanisiIsle(lot, { tur: 'uygunsuzluk', kayit: 'a' }, hukum));
      const d = son.filter((x) => x.yer.konumId === 2);
      assert.deepEqual([d.length, acilabilir(d[0]!)], [1, acilir], hukum);
    }
    // Geri verme, serbestte duran başka parçadan önce çekileni alır; işaret kalkar.
    const geri = sirayla([h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 2000n, olaylar: [tut('a')] })], [dilim(1, yer('serbest'), 1000n, [tutan('z')]), ...cekilen]);
    assert.deepEqual(ozet(geri), ['red@1 3000 [a:acik]', 'serbest@1 1000 [z:acik]']);
    assert.ok(geri.every((d) => d.tutanlar.every((t) => t.cekildi === undefined)));
  });

  test('"yeniden işle" hükmünü yalnız uygunsuzluk kaldırır; bölünen hatalı kaydı iki yarıda da hükmü korur (E3, E4, Test 31)', () => {
    const hukumlu = [dilim(1, yer('red'), 5000n, [tutan('a', { hukum: 'yeniden_isle' })])];
    const ayrilan = sirayla([h({ kaynak: yer('red'), hedef: yer('red', 2), miktar: 5000n, olaylar: [olay('tut', 'hatali', 'h')] })], hukumlu);
    const devir = (kayit: string, miktar: bigint, konum: number): TutanHareketi => h({ kaynak: yer('red', 2), hedef: yer('red', konum), miktar, olaylar: [olay('birak', 'hatali', 'h'), olay('tut', 'hatali', kayit)] });
    const bolunen = sirayla([devir('h2', 2000n, 3), devir('h3', 3000n, 4)], ayrilan);
    assert.deepEqual(ozet(bolunen), ['red@3 2000 [a:yeniden_isle,h2:acik]', 'red@4 3000 [a:yeniden_isle,h3:acik]'], 'eski kayıtta adet kalmaz');
    const donen = sirayla([h({ kaynak: yer('red', 3), hedef: yer('red'), miktar: 2000n, olaylar: [olay('birak', 'hatali', 'h2')] })], bolunen);
    assert.deepEqual(ozet(donen), ['red@1 2000 [a:yeniden_isle,h2:birakan]', 'red@4 3000 [a:yeniden_isle,h3:acik]']);
    assert.equal(acilabilir(donen.find((d) => d.yer.konumId === 1)!), false);
    assert.deepEqual(sirayla([h({ kaynak: yer('red'), hedef: yer('serbest'), miktar: 2000n, olaylar: [olay('birak', 'uygunsuzluk', 'b')] })], donen).length, 1, 'uygunsuzluğun bırakması kaldırır');
  });

  test('bekleyen parça serbest olunca beklediği bütün ilk parça kararları kapanır; ret ve öteki tutanlar sürer (7, 8)', () => {
    const bekleyen = [dilim(1, yer('karar_bekliyor'), 2000n, [tutan('10', { tur: 'ilk_parca' }), tutan('20', { tur: 'ilk_parca' }), tutan('a', { hukum: 'yeniden_isle' })])];
    const onay = sirayla([h({ kaynak: yer('karar_bekliyor'), hedef: yer('serbest'), miktar: 2000n, olaylar: [olay('birak', 'ilk_parca', '20')] })], bekleyen);
    assert.deepEqual(ozet(onay), ['serbest@1 2000 [10:birakan,20:birakan,a:yeniden_isle]']);
    const ret = sirayla([h({ kaynak: yer('karar_bekliyor'), hedef: yer('red'), miktar: 2000n, olaylar: [olay('tut', 'ilk_parca', '10')] })], bekleyen);
    assert.deepEqual(ozet(ret), ['red@1 2000 [10:acik,20:acik,a:yeniden_isle]']);
  });

  test('aynı kimlikte iki grup: ikinci grubun onayı reddedilen grubu bırakmaz (Test 35)', () => {
    const say = h({ kaynak: yer('serbest'), hedef: yer('karar_bekliyor'), miktar: 2000n, olaylar: [olay('tut', 'ilk_parca', '10')] });
    const son = sirayla([
      say, h({ kaynak: yer('karar_bekliyor'), hedef: yer('red'), miktar: 2000n, olaylar: [olay('tut', 'ilk_parca', '10')] }),
      say, h({ kaynak: yer('karar_bekliyor'), hedef: yer('serbest'), miktar: 2000n, olaylar: [olay('birak', 'ilk_parca', '10')] }),
    ]);
    assert.deepEqual(ozet(son), ['red@1 2000 [10:acik]']);
  });

  test('vazgeçilen sayım: bu adımda eklenen tutma hiç olmamış sayılır, en son giden önce döner', () => {
    const bir = yer('karar_bekliyor', 1, 10), iki = yer('karar_bekliyor', 1, 20), onceki = tutan('10', { tur: 'ilk_parca' });
    const bekleten = [olay('tut', 'ilk_parca', '20')], vazgec = [olay('vazgec', 'ilk_parca', '20')];
    const say = (kaynak: DilimYeri, miktar: bigint): TutanHareketi => h({ kaynak, hedef: iki, miktar, olaylar: bekleten });
    const sayilan = sirayla([say(bir, 2000n), say(yer('serbest', 1, 10), 1000n)], [dilim(1, bir, 2000n, [onceki])]);
    // Bekler dönen parça önceki adımın kararını bekleyendir, serbest dönen onu beklemeyendir.
    assert.deepEqual(ozet(sirayla([h({ kaynak: iki, hedef: bir, miktar: 1000n, olaylar: vazgec })], sayilan)), ['karar_bekliyor@1 1000 [10:acik,20:acik]', 'karar_bekliyor@1 1000 [10:acik]', 'karar_bekliyor@1 1000 [20:acik]']);
    assert.deepEqual(ozet(sirayla([h({ kaynak: iki, hedef: yer('serbest', 1, 10), miktar: 1000n, olaylar: vazgec })], sayilan)), ['karar_bekliyor@1 2000 [10:acik,20:acik]']);
    // Çevirmeye dönüşümle gelen tutan da o adımda eklenmiştir.
    const yandan = hareketiIsle([dilim(1, yer('red', 1, 10), 1000n, [tutan('a')])], h({
      kaynak: yer('red', 1, 10), hedef: yer('red', 1, 20), miktar: 1000n, gelen: { gruplar: [[{ urun: 1000n, tutanlar: [tutan('b')], bilinmiyor: false }]] },
    }), 500).dilimler;
    assert.deepEqual(ozet(yandan), ['red@1 1000 [a:acik,b:acik]'], 'iki tutan aynı parçada birleşir, adet iki kez sayılmaz (12)');
    assert.deepEqual(ozet(sirayla([h({ kaynak: yer('red', 1, 20), hedef: yer('red', 1, 10), miktar: 1000n, olaylar: vazgec })], yandan)), ['red@1 1000 [a:acik]']);
  });

  test('yan malzemesi tutulan ara operasyon: çevrilenin yalnız karşılığı kadarı tutulur (11, 32)', () => {
    const cevirme = h({ kaynak: yer('serbest', 1, 10), hedef: yer('red', 1, 20), miktar: 1000n, gelen: { gruplar: [[{ urun: 1000n, tutanlar: [tutan('a')], bilinmiyor: false }]] } });
    assert.deepEqual(ozet(sirayla([cevirme])), ['red@1 1000 [a:acik]']);
    // Tutulan girişin her parçasının tutanı vardır: iki malzemenin payı ancak sığmayınca üst üste biner.
    const gelen = (a: bigint, b: bigint): TutanHareketi['gelen'] => ({ gruplar: [[{ urun: a, tutanlar: [tutan('a')], bilinmiyor: false }], [{ urun: b, tutanlar: [tutan('b')], bilinmiyor: false }]] });
    assert.deepEqual(ozet(sirayla([h({ hedef: yer('red'), miktar: 5000n, gelen: gelen(3000n, 2000n) })])), ['red@1 2000 [b:acik]', 'red@1 3000 [a:acik]']);
    assert.deepEqual(ozet(sirayla([h({ hedef: yer('red'), miktar: 4000n, gelen: gelen(3000n, 2000n) })])), ['red@1 1000 [a:acik,b:acik]', 'red@1 1000 [b:acik]', 'red@1 2000 [a:acik]']);
  });

  test('tutmanın geri alınması yalnız o tutanı, bırakmanınki yalnız o bırakmayı kaldırır (15, Risk G2)', () => {
    const ilk = [dilim(1, yer('red'), 3000n, [tutan('a'), tutan('b', { hukum: 'yeniden_isle' })])];
    const tutma = h({ kaynak: yer('red'), hedef: yer('red', 2), miktar: 3000n, olaylar: [olay('tut', 'hatali', 'h')] }), tutulan = hareketiIsle(ilk, tutma, 200);
    assert.deepEqual(hareketiIsle(tutulan.dilimler, geriAl(tutma, tutulan.saklanan), 300).dilimler, ilk);
    const birakma = h({ kaynak: yer('red'), hedef: yer('red', 2), miktar: 3000n, olaylar: [birak('a')] }), birakilan = hareketiIsle(ilk, birakma, 200);
    assert.deepEqual(ozet(birakilan.dilimler), ['red@2 3000 [a:birakan,b:yeniden_isle-kalkti]']);
    assert.deepEqual(hareketiIsle(birakilan.dilimler, geriAl(birakma, birakilan.saklanan), 300).dilimler, ilk);
    // Arada başka kaydın tutması yerinde kalır.
    const arada = sirayla([h({ kaynak: yer('red', 2), hedef: yer('red', 2), miktar: 3000n, olaylar: [tut('c')] })], birakilan.dilimler);
    assert.deepEqual(ozet(hareketiIsle(arada, geriAl(birakma, birakilan.saklanan), 300).dilimler), ['red@1 3000 [a:acik,b:yeniden_isle,c:acik]']);
  });

  test('geri alınan çıkış parçayı kendi tutanıyla verir; arada kapanan kayıt son hükmüyle döner (13)', () => {
    const ilk = [dilim(1, yer('red'), 2000n, [tutan('a')]), dilim(2, yer('red'), 3000n, [tutan('b')])];
    const cikis = h({ kaynak: yer('red'), miktar: 4000n }), s = hareketiIsle(ilk, cikis, 200);
    assert.deepEqual(ozet(s.dilimler), ['red@1 1000 [b:acik]']);
    assert.deepEqual([...hareketiIsle(s.dilimler, geriAl(cikis, s.saklanan), 300).dilimler].sort((x, y) => x.no - y.no), ilk);
    assert.deepEqual(ozet(hareketiIsle(s.dilimler, geriAl(cikis, s.saklanan, { kapanislar: [{ tur: 'uygunsuzluk', kayit: 'a', hukum: 'birakmayan' }] }), 300).dilimler), ['red@1 2000 [a:birakmayan]', 'red@1 3000 [b:acik]']);
    // Kayıttan önce çıkmış parçanın kimin olduğu bilinmez.
    const once = hareketiIsle([], geriAl(cikis, [], { kayittanOnce: true }), 300).dilimler;
    assert.deepEqual([once.length, once[0]!.bilinmiyor, once[0]!.miktar], [1, true, 4000n]);
  });

  test('kısmi azaltma: girişin artanı tutanıyla yerinde kalır, en genç dilim gider (Risk G3)', () => {
    const ilk = [dilim(1, yer('red'), 2000n, [tutan('a')]), dilim(2, yer('red'), 3000n, [tutan('b')])];
    const geri = h({ kaynak: yer('red'), miktar: 5000n, artan: { miktar: 3000n, yer: yer('red') } });
    assert.deepEqual(ozet(hareketiIsle(ilk, geri, 200).dilimler), ['red@1 1000 [b:acik]', 'red@1 2000 [a:acik]']);
    // Girişin bir bölümü başka kaliteye geçmişse eksiği artandan düşmüştür: bekleyende bir şey kalmaz.
    assert.deepEqual(hareketiIsle([dilim(1, yer('red'), 2000n, [tutan('a')])], geri, 200).dilimler, []);
  });

  test('aynı yerde iki işin parçası: hareket kendi üretim emrininkini götürür', () => {
    const iki = [dilim(1, yer('red'), 2000n, [tutan('a')], { uretimEmriId: 5 }), dilim(2, yer('red'), 2000n, [tutan('b')], { uretimEmriId: 6 })];
    const s = hareketiIsle(iki, h({ kaynak: yer('red'), hedef: yer('red', 2), miktar: 1000n, uretimEmriId: 6 }), 200);
    assert.deepEqual([ozet(s.dilimler), s.belirsiz], [['red@1 1000 [b:acik]', 'red@1 2000 [a:acik]', 'red@2 1000 [b:acik]'], 0n]);
  });
});
