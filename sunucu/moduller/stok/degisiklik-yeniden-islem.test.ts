// 5411 ikinci dilim: değişiklikteki "Yeniden işlem" kararı lotu ayırır, Kalite kontrolü geçen adedi yazarak bırakır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { degisiklikKarariOrtami, type Eco } from './degisiklik-karari-ortak.test.ts';

const YENIDEN = 'Yeniden işle', KULLAN = 'Olduğu gibi kullan (müşteri onaylı)', TAMIR = 'Tamir (müşteri onaylı)';

describe('Değişiklik emrinin yeniden işlem kararı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = degisiklikKarariOrtami('stok_degisiklik_yeniden');
  const { ac, adetleKapatir, alindi, basla, bekler, emri, etki, gonder, hareketSayisi, ilkParca, kaliteKapatir, karar, kayitlari, lotEco, lotluEmir, lotta, malKabul, o, olur, istek, ekle, satir, say, yer } = t;
  const son = async (d: Eco): Promise<string> => (await kayitlari(d)).at(-1)!.kimlik;
  // Kararın uygunsuzlukları: [açık mı, ayrılan, bırakılan].
  const adetler = async (d: Eco) => (await etki(d)).uygunsuzluklar.map((u) => [u.acik, u.ayrilan, u.birakilan]);
  // OP 10'u bitip geri gelmiş, son adımı başlamış emir: sayım ürün lotu açar.
  const sayilanEmir = async () => {
    const e = await lotluEmir(20);
    await alindi(await gonder(e, 20), 20);
    await basla(e.id);
    return e;
  };
  const urunLotu = (emirId: number, parti: number): Promise<number> => ekle('SELECT max(id)::int AS id FROM stok_parti WHERE uretim_emri_id = $1 AND id <> $2', [emirId, parti]);

  test('lot bütünüyle ayrılır, uygunsuzluk ne yapılacağını yazar; adet bildirilmeden kapanmaz, yazılan serbest kalır', async () => {
    const e = await lotluEmir(20), d = await lotEco(e.parti), s = await karar(d, 'rework', { aciklama: 'ORN çapak' });
    assert.deepEqual([await lotta(e.parti), s.uygunsuzluklar.map((u) => [u.acik, u.tutuyor, u.ayrilan]), (await satir(d)).verilenKod], [[0, 0, 40], [[true, true, '40']], 'rework']);
    const [k] = await kayitlari(d);
    assert.deepEqual([k!.govde!.tanim, k!.govde!.mrb],
      [`${d.no} kararı: Yeniden işlem emri aç. Karar anında lotta 40 adet. Parça işlenip kontrolü geçince 'Yeniden işle' ile kapatın; geçen adet o zaman yazılır. Not: ORN çapak`, 'Karar bekliyor']);
    assert.ok((await emri(d)).gecmis.some((y) => y.ozet.endsWith(`${String(k!.govde!.no)} açıldı`)));
    const once = await hareketSayisi();
    const bos = await istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${k!.kimlik}/onayla`, { govde: { ...k!.govde, durum: 'Kapalı', mrb: YENIDEN, mrbGerekce: 'ORN-VIR-1' }, surum: k!.surum });
    assert.deepEqual([bos.durum, await hareketSayisi(), await lotta(e.parti), await adetler(d)], [409, once, [0, 0, 40], [[true, '40', '0']]]);
    const c = await adetleKapatir(k!.kimlik, YENIDEN, { [e.parti]: 30 });
    assert.deepEqual([c.soru, await lotta(e.parti), await adetler(d)], [[{ partiId: e.parti, miktar: '40', notlar: [] }], [30, 0, 10], [[false, '40', '30']]]);
    assert.ok(c.uyari.includes('10 adet bırakılmadı, kırmızı kaldı.'), c.uyari);
  });

  test('Kalite başka kararla kapatabilir: "Hurda" kırmızı bırakır, "Olduğu gibi kullan" serbest', async () => {
    for (const [mrb, beklenen, tutuyor] of [['Hurda', [0, 0, 40], true], [KULLAN, [40, 0, 0], false]] as const) {
      const e = await lotluEmir(), d = await lotEco(e.parti);
      await karar(d, 'rework');
      await kaliteKapatir(await son(d), mrb);
      assert.deepEqual([await lotta(e.parti), (await etki(d)).uygunsuzluklar.map((u) => [u.sonuc, u.tutuyor])], [beklenen, [[mrb, tutuyor]]]);
    }
  });

  test('bekletilip "Yeniden işle" ile kapanan lota sonraki karar yeni kayıt açar; önceki kayıttan kalan da kapanışta sorulur', async () => {
    for (const kod of ['rework', 'beklet', 'hurda'] as const) {
      // ilk kapanışta bırakılan adet kadarını ikinci kayıt yeniden ayırır.
      for (const birakilan of [0, 30, 40]) {
        const e = await lotluEmir(), d = await lotEco(e.parti), ad = `${kod} ${String(birakilan)}`;
        await karar(d, 'beklet');
        await adetleKapatir(await son(d), YENIDEN, { [e.parti]: birakilan });
        await karar(d, kod);
        assert.deepEqual([await lotta(e.parti), await adetler(d)], [[0, 0, 40], [[false, '40', String(birakilan)], [true, String(birakilan), '0']]], ad);
        const c = await adetleKapatir(await son(d), YENIDEN, { [e.parti]: 25 });
        assert.deepEqual([c.soru.map((p) => p.miktar), await lotta(e.parti)], [['40'], [25, 0, 15]], ad);
      }
    }
  });

  // Hurda kararı önceki kayıttan kırmızı duran parçayı üstlenmez; 5385 ayırdığı kırmızıyı da sayınca bu sonuç "sorulmaz" olur.
  test('önceki kayıttan kalan, sonraki "Hurda" ile kapansa da lota açılan uygunsuzlukla bırakılabiliyor', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti), k = `orn-elle-${String(d.id)}`;
    await karar(d, 'beklet');
    await adetleKapatir(await son(d), YENIDEN, {});
    await karar(d, 'hurda');
    assert.deepEqual([(await adetleKapatir(await son(d), 'Hurda', {})).soru, await lotta(e.parti)], [[], [0, 0, 40]]);
    await ac(k, e.parti);
    assert.deepEqual([(await adetleKapatir(k, YENIDEN, { [e.parti]: 40 })).soru.map((p) => p.miktar), await lotta(e.parti)], [['40'], [40, 0, 0]]);
  });

  test('bekletilip "Hurda" ile kapanan lotta yeniden işlem yeni kayıt açmaz; "Tamir" ile kapananda yeniden ayırır', async () => {
    for (const [mrb, kayit] of [['Hurda', 1], [TAMIR, 2]] as const) {
      const e = await lotluEmir(), d = await lotEco(e.parti);
      await karar(d, 'beklet');
      await kaliteKapatir(await son(d), mrb);
      await karar(d, 'rework');
      assert.deepEqual([(await kayitlari(d)).length, await lotta(e.parti)], [kayit, [0, 0, 40]], mrb);
    }
  });

  test('yoldaki parça ayrılmaz: kayıt açıkken hücre söyler, kapanışta yalnız ayrılan sorulur', async () => {
    const e = await lotluEmir(20), g = await gonder(e, 8), d = await lotEco(e.parti), s = await karar(d, 'rework');
    assert.deepEqual([s.yolda, s.uygunsuzluklar[0]?.ayrilan], ['8', '32']);
    await alindi(g, 8);
    assert.deepEqual([await lotta(e.parti), (await etki(d)).ayrilmayan], [[8, 0, 32], [{ parca: 'OP 10', miktar: '8' }]]);
    const c = await adetleKapatir(await son(d), YENIDEN, { [e.parti]: 32 });
    assert.deepEqual([c.soru.map((p) => p.miktar), await lotta(e.parti), await adetler(d)], [['32'], [40, 0, 0], [[false, '32', '32']]]);
  });

  test('aynı lot iki değişiklikte yeniden işlem: ilk kapanış bırakmaz, sonuncusu hepsini sorar', async () => {
    const e = await lotluEmir(), a = await lotEco(e.parti), b = await lotEco(e.parti);
    await karar(a, 'rework');
    await karar(b, 'rework');
    const ilk = await adetleKapatir(await son(a), YENIDEN, {});
    assert.deepEqual([ilk.soru, await lotta(e.parti)], [[], [0, 0, 40]]);
    assert.match(ilk.uyari, /başka açık NCR tutuyor/);
    const sonuncu = await adetleKapatir(await son(b), YENIDEN, { [e.parti]: 40 });
    assert.deepEqual([sonuncu.soru.map((p) => p.miktar), await lotta(e.parti), await adetler(a), await adetler(b)], [['40'], [40, 0, 0], [[false, '40', '40']], [[false, '0', '0']]]);
  });

  // Aynı kök: sonradan verilen karar zaten kırmızı duran parçayı üstlenmez (5385).
  test('biri hurda biri yeniden işlem: lotu ilk ayıran hurda ise sorulmaz, yeniden işlem ise yazılan adet serbest kalır', async () => {
    for (const [ilk, ikinci, soru, beklenen] of [['hurda', 'rework', [], [0, 0, 40]], ['rework', 'hurda', ['40'], [40, 0, 0]]] as const) {
      const e = await lotluEmir(), x = await lotEco(e.parti), y = await lotEco(e.parti);
      await karar(x, ilk);
      await karar(y, ikinci);
      const [hurda, yeniden] = ilk === 'hurda' ? [x, y] : [y, x];
      await adetleKapatir(await son(hurda), 'Hurda', {});
      const c = await adetleKapatir(await son(yeniden), YENIDEN, { [e.parti]: 40 });
      assert.deepEqual([c.soru.map((p) => p.miktar), await lotta(e.parti)], [soru, beklenen], `${ilk} ayırdı`);
    }
  });

  test('ilk parça kararını bekleyen parça kapanıştan sonra yeniden o kararı bekler', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti);
    await basla(e.id);
    await bekler(e, 2);
    await karar(d, 'rework');
    assert.deepEqual(await lotta(e.parti), [0, 0, 40]);
    await adetleKapatir(await son(d), YENIDEN, { [e.parti]: 40 });
    assert.deepEqual(await lotta(e.parti), [38, 2, 0]);
    await ilkParca(e, 'onay');
    assert.deepEqual(await lotta(e.parti), [40, 0, 0]);
  });

  test('karar açıkken lottan sayılan ürün kapanışta kendi lotuyla sorulur', async () => {
    const e = await sayilanEmir(), d = await lotEco(e.parti);
    await karar(d, 'rework');
    await say(e.id, 5);
    const urun = await urunLotu(e.id, e.parti), c = await adetleKapatir(await son(d), YENIDEN, { [e.parti]: 35, [urun]: 4 });
    assert.deepEqual([c.soru.map((p) => [p.partiId, p.miktar]), await lotta(e.parti), await lotta(urun), await adetler(d)], [[[e.parti, '35'], [urun, '5']], [35, 0, 0], [4, 0, 1], [[false, '40', '35']]]);
  });

  // İkinci değişikliğin "Hurda"sı lotu ayırmadığı için ürünü tutmaz; malzemeyi tutar (5385).
  test('iki değişiklik açıkken sayılan ürün, yeniden işlem kaydı kapanınca bırakılabiliyor; malzeme öteki kayıtla kırmızı kalır', async () => {
    const e = await sayilanEmir(), a = await lotEco(e.parti), b = await lotEco(e.parti);
    await karar(a, 'rework');
    await karar(b, 'hurda');
    await say(e.id, 5);
    const urun = await urunLotu(e.id, e.parti), c = await adetleKapatir(await son(a), YENIDEN, { [urun]: 5 });
    assert.deepEqual([c.soru.map((p) => [p.partiId, p.miktar]), await lotta(e.parti), await lotta(urun)], [[[urun, '5']], [0, 0, 35], [5, 0, 0]]);
  });

  test('tükenmiş lotta kayıt açılmaz; önceden verilmiş yeniden işlem kararı işlenmez', async () => {
    const e = await lotluEmir(), lot = await malKabul(e, '3'), d = await lotEco(lot);
    const konum = await ekle('SELECT konum_id AS id FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0', [lot]);
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: konum, partiId: lot, miktar: '3', cikisNedeni: 'fire', kaliteDurumu: 'serbest' }));
    assert.deepEqual([(await karar(d, 'rework')).toplam, await kayitlari(d)], ['0', []]);
    const eski = await lotEco(e.parti);
    await o().sahip.sorgu("UPDATE degisiklik_yonetimi_karar SET verilen_kod = 'rework', veren_kisi_id = (SELECT min(id) FROM kisi), verilme = now() WHERE id = $1", [eski.kararlar[0]]);
    assert.deepEqual([(await etki(eski)).uygunsuzluklar, await lotta(e.parti)], [[], [40, 0, 0]]);
  });
});
