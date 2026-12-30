import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// 5398: uygunsuz malzemeden yapılmış parçanın kararı, uçtan uca. U numaraları kabul satırlarıdır. Gösterim [serbest, bekleyen, kırmızı].
describe('5398: uygunsuz malzemeden yapılmış parça (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = uygunsuzlukKarariOrtami('kirmizi_urun');
  const { ac, alindi, basla, bekler, emirAc, gonder, ilkParca, kapanisSorusu, kapat, lotNo, malKabul, o, op10, say, sorulan, tamir, yaz, yeniFreze, yer } = t;
  let sira = 0;
  const kimlik = (): string => `orn-ku-${String(++sira)}`;
  const kalite = async (parti: number): Promise<number[]> => {
    const l = await o().vt.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1', [parti]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => l.find((x) => x.q === q)?.m ?? 0);
  };
  // İki adımlı iş: 40 malzemenin 20'si istasyonda; son adımda sayılan ürün kendi lotuna girer.
  const is = async (): Promise<Emir> => { await yeniFreze(); const e = await emirAc(20, { adimlar: 2 }); await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id); return e; };
  const urunu = async (e: Emir): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE uretim_emri_id = $1 AND id <> $2', [e.id, e.parti]))!.id;
  // Uygunsuz malzemeden sayılmış ürün.
  const kirmiziUrun = async (adet = 5, say_: (e: Emir, n: number) => Promise<unknown> = (e, n) => say(e.id, n)): Promise<{ e: Emir; a: string; urun: number }> => {
    const e = await is(), a = kimlik();
    await ac(a, e.parti);
    await say_(e, adet);
    return { e, a, urun: await urunu(e) };
  };
  const adetle = async (k: string, mrb: string, adetler: Record<number, number>): Promise<string> =>
    kapat(k, mrb, (await sorulan(k)).map((p) => ({ partiId: p.partiId, miktar: String(adetler[p.partiId] ?? 0) })));
  const TAMIR = 'Tamir (müşteri onaylı)';
  const urunSorusu = async (k: string, urun: number) => { const p = (await sorulan(k)).find((x) => x.partiId === urun); return p === undefined ? null : [p.redMiktar, p.onerilen, p.notlar]; };

  test('U1, U2: malzemenin kapanışı ürünü ayrı satırda sorar, adedi boş gelir; yazılan kadar serbest kalır', async () => {
    for (const [n, beklenen] of [[5, [5, 0, 0]], [3, [3, 0, 2]], [0, [0, 0, 5]]] as const) {
      const { e, a, urun } = await kirmiziUrun();
      assert.deepEqual(await kalite(urun), [0, 0, 5]);
      const sorulanlar = await sorulan(a);
      assert.deepEqual(sorulanlar.map((p) => [p.partiId, p.redMiktar, p.onerilen]), [[e.parti, '35', undefined], [urun, '5', '']]);
      assert.deepEqual(sorulanlar[1]!.notlar, [`5 adet ${await lotNo(e.parti)} malzemesinden yapıldı.`]);
      if (n === 5) {
        await assert.rejects(kapat(a, TAMIR, [{ partiId: e.parti, miktar: '35' }]), /arada değişti/);
        assert.deepEqual([await kalite(urun), await kalite(e.parti)], [[0, 0, 5], [0, 0, 35]], 'adedi yazılmadan hiçbir şey yazılmaz');
      }
      const uyari = await adetle(a, TAMIR, { [e.parti]: 35, [urun]: n });
      assert.deepEqual([await kalite(urun), await kalite(e.parti)], [beklenen, [35, 0, 0]]);
      assert.equal(uyari, n === 5 ? '' : `Lot ${await lotNo(urun)}: ${String(5 - n)} adet bırakılmadı, kırmızı kaldı. Sonradan bırakmak için bu lota yeni uygunsuzluk açın.`);
    }
  });

  test('U3, U21: kapanışta bırakılmayan ürünü lotuna açılan uygunsuzluk sorar', async () => {
    const { e, a, urun } = await kirmiziUrun(), b = kimlik();
    await adetle(a, TAMIR, { [e.parti]: 35 });
    await ac(b, urun);
    assert.deepEqual(await urunSorusu(b, urun), ['5', '', [`5 adet ${a} (${TAMIR}) ile ayrılan malzemeden yapıldı.`]]);
    await adetle(b, TAMIR, { [urun]: 4 });
    assert.deepEqual(await kalite(urun), [4, 0, 1]);
  });

  test('U4: Hurda ile kapanış ürünü sormaz, kırmızı kaldığını söyler; ürünün kendi uygunsuzluğu bırakabilir', async () => {
    for (const mrb of ['Hurda', 'Tedarikçiye iade']) {
      const { a, urun } = await kirmiziUrun(), b = kimlik();
      assert.equal(await kapat(a, mrb), `Lot ${await lotNo(urun)}: 5 adet bu malzemeden yapılmış, kırmızı kaldı. Kararı için bu lota uygunsuzluk açın.`);
      assert.deepEqual(await kalite(urun), [0, 0, 5]);
      await ac(b, urun);
      assert.deepEqual(await urunSorusu(b, urun), ['5', '', [`5 adet ${a} (${mrb}) ile ayrılan malzemeden yapıldı.`]]);
      await adetle(b, TAMIR, { [urun]: 5 });
      assert.deepEqual(await kalite(urun), [5, 0, 0]);
    }
  });

  test('U5: malzemenin uygunsuzluğu açıkken ürünün kendi uygunsuzluğu bırakmaz, nedenini söyler', async () => {
    const { e, a, urun } = await kirmiziUrun(), b = kimlik();
    await ac(b, urun);
    assert.deepEqual(await sorulan(b), []);
    assert.equal(await kapat(b, TAMIR), `Lot ${await lotNo(urun)}: 5 adet ${a} açık olduğu için kırmızı kaldı; o kapanırken sorulur.`);
    assert.deepEqual(await kalite(urun), [0, 0, 5]);
    assert.equal((await urunSorusu(a, urun))?.[0], '5');
    await adetle(a, TAMIR, { [e.parti]: 35, [urun]: 5 });
    assert.deepEqual(await kalite(urun), [5, 0, 0]);
  });

  test('U6: ürün lotunun sağlam parçasını alan uygunsuzluk yalnız onu bırakır', async () => {
    const e = await is(), a = kimlik(), b = kimlik();
    await say(e.id, 3);
    await ac(a, e.parti);
    await say(e.id, 5);
    const urun = await urunu(e);
    assert.deepEqual(await kalite(urun), [3, 0, 5]);
    await ac(b, urun);
    assert.deepEqual((await sorulan(b)).map((p) => [p.partiId, p.redMiktar, p.onerilen]), [[urun, '3', undefined]]);
    await tamir(b);
    assert.deepEqual(await kalite(urun), [3, 0, 5]);
  });

  test('U6: malzemesinin açık kaydı başka lota çevrilmiş olsa da ürün lotunun uygunsuzluğu kendi ayırdığını bırakır', async () => {
    const e = await is(), a = kimlik(), b = kimlik();
    await say(e.id, 3);
    await ac(a, e.parti);
    await say(e.id, 5);
    const urun = await urunu(e);
    await yaz(a, { lot: await lotNo(await malKabul(e, '10')) });
    await ac(b, urun);
    assert.equal(await tamir(b), `Lot ${await lotNo(urun)}: 5 adet ${a} açık olduğu için kırmızı kaldı; o kapanırken sorulur.`);
    assert.deepEqual(await kalite(urun), [3, 0, 5]);
  });

  test('U7: ürün lotuna açık uygunsuzluk varken malzemenin kapanışı ürünü sormaz', async () => {
    const { e, a, urun } = await kirmiziUrun(), b = kimlik();
    await ac(b, urun);
    assert.deepEqual((await sorulan(a)).map((p) => p.partiId), [e.parti]);
    assert.match(await adetle(a, TAMIR, { [e.parti]: 35 }), /başka açık NCR tutuyor, adedi o kapanırken sorulur/);
    assert.deepEqual(await kalite(urun), [0, 0, 5]);
    await adetle(b, TAMIR, { [urun]: 5 });
    assert.deepEqual(await kalite(urun), [5, 0, 0]);
  });

  test('U8, U9, U10: ürünün kendi ilk parça kararı uygunsuzluktan ayrı işler', async () => {
    const onayli = await kirmiziUrun(5, bekler);
    await ilkParca(onayli.e, 'onay');
    await adetle(onayli.a, TAMIR, { [onayli.e.parti]: 35, [onayli.urun]: 5 });
    assert.deepEqual(await kalite(onayli.urun), [5, 0, 0]);
    const retli = await kirmiziUrun(5, bekler);
    await ilkParca(retli.e, 'ret');
    assert.equal(await urunSorusu(retli.a, retli.urun), null, 'reddedilen ürün sorulmaz');
    await adetle(retli.a, TAMIR, { [retli.e.parti]: 35 });
    assert.deepEqual(await kalite(retli.urun), [0, 0, 5]);
    for (const [karar, beklenen] of [['onay', [5, 0, 0]], ['ret', [0, 0, 5]]] as const) {
      const bekleyen = await kirmiziUrun(5, bekler);
      await adetle(bekleyen.a, TAMIR, { [bekleyen.e.parti]: 35, [bekleyen.urun]: 5 });
      assert.deepEqual(await kalite(bekleyen.urun), [0, 5, 0], 'kararı verilmemiş ürün yeniden bekler');
      await ilkParca(bekleyen.e, karar);
      assert.deepEqual(await kalite(bekleyen.urun), beklenen);
    }
  });

  test('U16, U17, U35: sayımın azaltılması uygunsuzluk açıkken de bırakıldıktan sonra da ürünü ve malzemeyi tutar', async () => {
    const { e, a, urun } = await kirmiziUrun();
    await say(e.id, -2);
    assert.deepEqual([await kalite(urun), await kalite(e.parti)], [[0, 0, 3], [0, 0, 37]]);
    assert.deepEqual((await sorulan(a)).map((p) => p.redMiktar), ['37', '3']);
    await say(e.id, -3);
    assert.deepEqual((await sorulan(a)).map((p) => p.redMiktar), ['40']);
    await say(e.id, 5);
    assert.deepEqual((await sorulan(a)).map((p) => p.redMiktar), ['35', '5']);
    await adetle(a, TAMIR, { [e.parti]: 35, [urun]: 3 });
    for (const kalan of [[1, 0, 2], [0, 0, 2]]) {
      await say(e.id, kalan[0] === 1 ? -2 : -1);
      assert.deepEqual(await kalite(urun), kalan);
    }
    const b = kimlik();
    await ac(b, urun);
    assert.equal((await urunSorusu(b, urun))?.[0], '2');
  });

  test('U34: ürüne kendi uygunsuzluğunda Hurda denmişse malzemenin kapanışı onu sormaz, nedenini söyler (5385)', async () => {
    const { e, a, urun } = await kirmiziUrun(), b = kimlik();
    await ac(b, urun);
    await kapat(b, 'Hurda');
    assert.equal(await urunSorusu(a, urun), null);
    assert.ok((await adetle(a, TAMIR, { [e.parti]: 35 })).includes(`Lot ${await lotNo(urun)}: 5 adet ${b} (Hurda) kaydında da sayılı, kırmızı kaldı.`));
    assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[35, 0, 0], [0, 0, 5]]);
  });

  // 5385: b, a'nın ayırdığı malzemeyi saydı; ürün o malzemeden yapıldı.
  test('malzemesini sayan kayıt açıkken ürünü ne ayıranın ne ürün lotuna açılanın kapanışı bırakır; sayan kapanırken sorulur', async () => {
    const e = await is(), a = kimlik(), b = kimlik(), c = kimlik();
    await ac(a, e.parti); await ac(b, e.parti);
    await say(e.id, 5);
    const urun = await urunu(e), kaldi = `Lot ${await lotNo(urun)}: 5 adet ${b} açık olduğu için kırmızı kaldı; o kapanırken sorulur.`;
    assert.equal(await urunSorusu(a, urun), null);
    assert.ok((await tamir(a)).includes(kaldi));
    await ac(c, urun);
    assert.deepEqual(await sorulan(c), []);
    assert.equal(await tamir(c), kaldi);
    assert.deepEqual(await kalite(urun), [0, 0, 5]);
    assert.equal((await urunSorusu(b, urun))?.[0], '5');
    await adetle(b, TAMIR, { [e.parti]: 35, [urun]: 5 });
    assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[35, 0, 0], [5, 0, 0]]);
  });

  test('malzemesini sayan kayıt "Hurda" ile kapandıysa ürünü ayıranın kapanışı bırakmaz; ürünün kendi uygunsuzluğu sayanı söyleyerek sorar', async () => {
    const e = await is(), a = kimlik(), b = kimlik(), c = kimlik();
    await say(e.id, 3);
    await ac(a, e.parti); await ac(b, e.parti);
    await say(e.id, 5);
    const urun = await urunu(e);
    await kapat(b, 'Hurda');
    assert.deepEqual(await sorulan(a), []);
    assert.ok((await tamir(a)).includes(`Lot ${await lotNo(urun)}: 5 adet ${b} (Hurda) kaydının saydığı lottan yapıldı, kırmızı kaldı. Kararı için bu lota uygunsuzluk açın.`));
    await ac(c, urun);
    assert.deepEqual(await urunSorusu(c, urun), ['8', '', [`5 adet ${a} (${TAMIR}) ile ayrılan malzemeden yapıldı.`, '3 sağlam + kontrolü geçeni yazın; hepsi geçtiyse 8.', `5 adet ${b} (Hurda) kaydının saydığı lottan yapıldı; kontrolü geçtiyse yazın.`]]);
    await adetle(c, TAMIR, { [urun]: 8 });
    assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[0, 0, 32], [8, 0, 0]]);
  });

  test('U39: Hurda kararından önce sayılan ürün bırakılabilir, sonra sayılan kırmızı kalır', async () => {
    const { e, a, urun } = await kirmiziUrun(), b = kimlik();
    await kapat(a, 'Hurda');
    await say(e.id, 2);
    assert.deepEqual(await kalite(urun), [0, 0, 7]);
    await ac(b, urun);
    assert.deepEqual(await urunSorusu(b, urun), ['5', '', [`5 adet ${a} (Hurda) ile ayrılan malzemeden yapıldı.`, `2 adet ${a} (Hurda) kararından sonra bu malzemeden yapıldı, kırmızı kalır.`]]);
    await adetle(b, TAMIR, { [urun]: 5 });
    assert.deepEqual(await kalite(urun), [5, 0, 2]);
  });

  test('U40: parça numarası malzemeninki de olsa ürünün lotu bulunur', async () => {
    const e = await is(), a = kimlik();
    const parcaNo = (await o().vt.tek<{ k: string }>('SELECT m.stok_kodu AS k FROM stok_parti p JOIN malzeme_katalog_karti m ON m.no = p.malzeme_id WHERE p.id = $1', [e.parti]))!.k;
    await yaz(a, { lot: await lotNo(e.parti), emir: '', parcaNo });
    await say(e.id, 5);
    assert.equal((await urunSorusu(a, await urunu(e)))?.[0], '5');
  });

  describe('yan malzemesi uygunsuz parça', () => {
    // OP 20 taşınan parçaya yan malzeme katar: parça kendi lotunda kırmızı olur.
    const yanli = async (): Promise<{ e: Emir; yan: number }> => {
      await yeniFreze();
      const e = await emirAc(20, { op20Ham: true });
      await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id);
      return { e, yan: await malKabul({ ...e, ist: yer.freze }, '40') };
    };
    test('U11: yan malzemenin kapanışı parçayı da sorar', async () => {
      const { e, yan } = await yanli(), c = kimlik();
      await ac(c, yan);
      await say(e.id, 5);
      assert.deepEqual((await sorulan(c)).map((p) => [p.partiId, p.redMiktar, p.onerilen]), [[yan, '35', undefined], [e.parti, '5', '']], 'yapılan lot malzemeden sonra');
      await adetle(c, TAMIR, { [yan]: 35, [e.parti]: 5 });
      assert.deepEqual(await kalite(e.parti), [40, 0, 0]);
    });
    test('yan malzemesinin uygunsuzluğu açıkken de parçanın kendi lot reddi hatalı parça kararıyla kalkar (5385)', async () => {
      const { e, yan } = await yanli(), c = kimlik();
      await ac(c, yan);
      await say(e.id, 5);
      const y = await t.kisi('yonetici'), isEmriId = await t.isEmriNo(e.id, 20);
      const reddedilen = await o().vt.tx((db) => istasyonLotKarari(db, { uretimEmriId: e.id, isEmriId, istasyonId: yer.freze.id, kisiId: y.id, karar: 'ret', adet: '10', lotNo: 'ORN-LOT' }));
      assert.deepEqual([reddedilen, await kalite(e.parti)], ['10', [30, 0, 10]], 'yan malzemesi uygunsuz sayılmış 5 de reddedilir');
      const { kayitId } = await t.olur(t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 10 }));
      const sonuc = await o().vt.tx((db) => hataliKarariVer(db, y, kayitId, { karar: 'kabul', not: 'ORN not', ncrKimlik: null }));
      assert.equal(sonuc.uyari ?? null, null);
      await tamir(c);
      // Sayılmış 5 parçanın reddini, uygunsuzluk hiç olmadığında da, hatalı parça kararı değil lotun yeniden kabulü kaldırır.
      assert.deepEqual(await kalite(e.parti), [35, 0, 5]);
      await o().vt.tx((db) => yenidenSunulanLotuKabulEt(db, { uretimEmriId: e.id, isEmriId, istasyonId: yer.freze.id, kisiId: y.id, adet: '10', lotNo: 'ORN-LOT-2', redler: ['ORN-LOT'] }));
      assert.deepEqual(await kalite(e.parti), [40, 0, 0]);
    });
    test('U12: iki uygunsuzluğun parçasını ilk kapanan bırakmaz, ikincisi sorar', async () => {
      for (const once of ['a', 'c'] as const) {
        const { e, yan } = await yanli(), a = kimlik(), c = kimlik();
        await ac(a, e.parti); await ac(c, yan);
        await say(e.id, 5);
        const [ilk, son] = once === 'a' ? [a, c] : [c, a];
        const kendi = { [e.parti]: once === 'a' ? 35 : 0, [yan]: 35 };
        const uyari = await adetle(ilk, TAMIR, kendi);
        assert.match(uyari, once === 'a' ? new RegExp(`5 adet ${c} açık olduğu için kırmızı kaldı; o kapanırken sorulur`) : /başka açık NCR tutuyor/);
        assert.deepEqual(await kalite(e.parti), once === 'a' ? [35, 0, 5] : [0, 0, 40]);
        assert.equal((await urunSorusu(son, e.parti))?.[0], once === 'a' ? '5' : '40', 'lot ikincinin olmasa da sorulur');
      }
    });
    test('U47: aynı lotun iki uygunsuzluğundan biri hangi kararla kapanırsa kapansın öteki açıkken onun parçasından yapılan bırakılmaz', async () => {
      for (const mrb of [TAMIR, 'Yeniden işle']) {
        const { e, yan } = await yanli(), a = kimlik(), c = kimlik();
        await ac(a, yan, 6); await ac(c, yan);
        await say(e.id, 5);
        assert.deepEqual(await kapanisSorusu(c, mrb), [], mrb);
        assert.deepEqual(await kalite(e.parti), [35, 0, 5], mrb);
        assert.equal((await urunSorusu(a, e.parti))?.[0], '5', mrb);
      }
    });
    test('U12b: birine Hurda denmişse öteki bırakmaz; lotun kendi uygunsuzluğu bırakabilir', async () => {
      const { e, yan } = await yanli(), a = kimlik(), c = kimlik(), b = kimlik();
      await ac(a, yan); await ac(c, e.parti, 35);
      await say(e.id, 5);
      const [serbest, , kirmizi] = await kalite(e.parti);
      assert.deepEqual([serbest, kirmizi], [0, 40]);
      await kapat(a, 'Hurda');
      await adetle(c, TAMIR, { [e.parti]: 35 });
      await ac(b, e.parti);
      const s = await urunSorusu(b, e.parti);
      assert.equal(s?.[1], '', JSON.stringify(s));
    });
  });
});
