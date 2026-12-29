import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { acilabilir, hareketiIsle, kapanisiIsle, yerToplamlari, type Dilim, type DilimYeri, type Tutan, type TutanHareketi, type TutmaOlayi, donusumEslestir } from './tutan-kurallar.ts';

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

  test('dönüşüm: tutulan pay giriş miktarına oranlanır ve yukarı yuvarlanır', () => {
    const tutulan = sirayla([h({ kaynak: yer('serbest'), hedef: yer('red'), miktar: 5000n, olaylar: [tut('a')] })]);
    // 10 kg çıkıyor, 5 kg'ı tutulan; 3 adet ürün giriyor.
    const cikis = hareketiIsle(tutulan, h({ kaynak: yer('red'), miktar: 5000n, donusuyor: true }), 50);
    assert.deepEqual(cikis.dilimler, []);
    assert.equal(cikis.tasinan.length, 1);
    const urun: DilimYeri = { malzemeId: 9, konumId: 4, partiId: 8, statuId: null, kaliteDurumu: 'serbest' };
    const giris = hareketiIsle([], h({ hedef: urun, miktar: 3000n, gelen: { cikisMiktari: 10000n, tasinan: cikis.tasinan } }), 60);
    assert.deepEqual(giris.dilimler.map((d) => [d.yer.malzemeId, d.miktar, d.tutanlar.map((t) => t.kayit)]), [[9, 1500n, ['a']]]);
    const kesirli = hareketiIsle([], h({ hedef: urun, miktar: 1000n, gelen: { cikisMiktari: 3000n, tasinan: [{ ...cikis.tasinan[0]!, miktar: 1000n }] } }), 60);
    assert.equal(kesirli.dilimler[0]!.miktar, 334n, 'eksik tutmaktansa fazla tutulur');
  });

  test('bırakma hareketi kaydın tutmadığı parçayı götürürse sayılır', () => {
    const b: Dilim[] = [{ no: 1, yer: yer('red'), miktar: 2000n, isEmriId: null, bilinmiyor: false, tutanlar: [{ tur: 'uygunsuzluk', kayit: 'b', hukum: null, kaldirildi: false }] }];
    const s = hareketiIsle(b, h({ kaynak: yer('red'), hedef: yer('serbest'), miktar: 2000n, olaylar: [birak('a')] }), 50);
    assert.equal(s.tutmayaniBirakti, 2000n);
    assert.deepEqual(ozet(s.dilimler), ['serbest@1 2000 [b:acik]'], 'açık tutanı olan parça serbest yerde görünür: gece farkı');
  });

  test('sayımda tutulan girdi kendi kalitesindeki ürün girişine, yoksa tutulan, o da yoksa bütün girişlere bağlanır', () => {
    const girisler = [{ hareketId: 10, miktar: 6000n, kalite: 'serbest' }, { hareketId: 11, miktar: 3000n, kalite: 'red' }, { hareketId: 12, miktar: 1000n, kalite: 'karar_bekliyor' }];
    assert.deepEqual(donusumEslestir([{ hareketId: 1, miktar: 4000n, kalite: 'red' }], girisler), [{ cikisHareketId: 1, girisHareketId: 11, miktar: 4000n }]);
    assert.deepEqual(donusumEslestir([{ hareketId: 2, miktar: 4000n, kalite: 'sartli' }], girisler),
      [{ cikisHareketId: 2, girisHareketId: 11, miktar: 3000n }, { cikisHareketId: 2, girisHareketId: 12, miktar: 1000n }]);
    assert.deepEqual(donusumEslestir([{ hareketId: 3, miktar: 1000n, kalite: 'red' }], [{ hareketId: 10, miktar: 3000n, kalite: 'serbest' }, { hareketId: 13, miktar: 3000n, kalite: 'serbest' }]),
      [{ cikisHareketId: 3, girisHareketId: 10, miktar: 500n }, { cikisHareketId: 3, girisHareketId: 13, miktar: 500n }]);
    assert.deepEqual(donusumEslestir([{ hareketId: 4, miktar: 1000n, kalite: 'red' }], []), []);
  });
});
