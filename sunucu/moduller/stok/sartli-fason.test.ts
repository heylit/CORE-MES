import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirSayim, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { yaristir } from './fason-adet-ortak.test.ts';
import { sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

// 4800: hatalı ayrılıp şartlı kabul edilen parça sıradaki fason adımına serbest parça bitince gider, firmada ve dönüşte kalitesini korur.
// Girdili rotada parça emirsiz satın alma lotundaki hammaddedir (adet başına 2,5), girdisiz rotada emrin ürünüdür. Veriler uydurmadır (ORN-).
describe('stok: şartlı kabul edilen parçanın fason gidiş ve dönüşü (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { d, o, istek, kisi, emir, uretilen, cevir, firma, firmaKonumu, gidis, gonder, olur, donus, hizmetSiparisi, muayene, yerde, istasyonda, denge, gorevMetni, oda, rafaKoy, statu } = sartliFasonOrtami('stok_sartli_fason');

  const DORT = { serbest: 7.5, sartli: 2.5 };
  const DORT_URUN = { serbest: 3, sartli: 1 };

  test('T1, T5a: hatalı ayrılıp şartlı kabul edilen parça fasona şartlı gider, GKK dönüşünde sayılır ve görevde yazılır', async () => {
    const f = await firma();
    const e = await emir({ firma: f });
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    await o().vt.tx((db) => emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 3 }), { ilkParca: 'gerekmez' }));
    const h = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 1 });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    const karar = async (k: 'sartli_kabul' | 'red') => {
      const yonetici = await kisi('yonetici');
      return o().vt.tx((db) => hataliKarariVer(db, yonetici, h.govde.kayitId, { karar: k, not: 'ORN not', ncrKimlik: null }));
    };
    await karar('sartli_kabul');
    assert.deepEqual(await istasyonda(e), DORT);
    const [eksik] = await gonder(e, 4);
    assert.deepEqual([eksik, await istasyonda(e), await yerde(e, { firma: f, tur: 'yolda' })], [0, {}, DORT]);
    // T18: verilmiş karar parça firmadayken değiştirilemez; stok yerinde kalır.
    await assert.rejects(karar('red'));
    assert.deepEqual(await yerde(e, { firma: f }), DORT);
    await olur(donus(e, 4));
    assert.deepEqual([await yerde(e, { firma: f }), await yerde(e, { tur: 'karantina' })], [{}, { karar_bekliyor: 10 }]);
    assert.equal(await gorevMetni(e), '4 adet karantinada, kalite kararı bekliyor. 1 adedi şartlı kabulle gitmişti.');
    await denge();
  });

  test('T2, T9: girdisiz rotada ürün kalitesiyle gider; GKK dönüşünde dördü de döner', async () => {
    const f = await firma();
    const e = await uretilen({ rota: 'girdisiz', firma: f }, 3, 1);
    assert.equal((await gonder(e, 4))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [{}, DORT_URUN]);
    await olur(donus(e, 4));
    assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { tur: 'karantina' }, e.parti)], [{}, { karar_bekliyor: 4 }]);
    assert.match(await gorevMetni(e), / 1 adedi şartlı kabulle gitmişti\.$/);
    await denge();
  });

  test('T3: serbest parça yeterken şartlı gitmez, sonraki gidişte gider; şartlısız dönüşün görev metni değişmez', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 1);
    await gonder(e, 3);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 2.5 }, { serbest: 7.5 }]);
    await olur(donus(e, 3));
    assert.equal(await gorevMetni(e), '3 adet karantinada, kalite kararı bekliyor.');
    assert.equal((await gonder(e, 1))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{}, { sartli: 2.5 }]);
    await denge();
  });

  test('T5a: şartlı parçadan sonra serbest parça dönünce görev önceki şartlı adedi de yazar', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 1);
    await gonder(e, 4);
    await olur(donus(e, 3));
    await olur(donus(e, 1));
    assert.equal(await gorevMetni(e), '1 adet karantinada, kalite kararı bekliyor. 1 adedi şartlı kabulle gitmişti.');
    const f2 = await firma();
    const y = await uretilen({ firma: f2 }, 3, 1);
    await gonder(y, 4);
    const yolda = await firmaKonumu(f2, 'yolda');
    await cevir(y, yolda, 'serbest', 'karar_bekliyor', 3);
    await olur(donus(y, 1));
    await cevir(y, yolda, 'karar_bekliyor', 'serbest', 3);
    await olur(donus(y, 3));
    assert.equal(await gorevMetni(y), '3 adet karantinada, kalite kararı bekliyor. Önceki dönüşlerle birlikte 1 adedi şartlı kabulle gitmişti.');
    await denge();
  });

  test('4827: firmada serbest ve şartlı birlikte durur; fazla dönüş ikisinin toplamına göre sorulur, onaylanınca ikisi de döner', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 1);
    await gonder(e, 4);
    const satir = { malzemeId: e.malzeme, miktar: '6', siparisSatirId: await hizmetSiparisi() };
    const kabul = (fasonIsi: object) => istek<{ ayrinti?: { fasonFazlasi?: { firmada: number; islenecek: number; fazla: number; tasinmamis: number }[] } }>(
      'yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ ...satir, fasonIsi: { isEmriId: e.op20, ...fasonIsi } }] });
    const soru = await kabul({});
    const [x] = soru.govde.ayrinti?.fasonFazlasi ?? [];
    assert.deepEqual([soru.durum, x?.firmada, x?.islenecek, x?.fazla, x?.tasinmamis], [409, 4, 4, 2, 0]);
    assert.deepEqual(await yerde(e, { firma: f }), DORT, 'sorulurken parça yerindedir');
    await olur(kabul({ fazlaBildirimi: 2 }));
    assert.deepEqual([await yerde(e, { firma: f }), await yerde(e, { tur: 'karantina' })], [{}, { karar_bekliyor: 10 }]);
    assert.equal(await gorevMetni(e), '4 adet karantinada, kalite kararı bekliyor. 1 adedi şartlı kabulle gitmişti.');
    await denge();
  });

  test('T4, T17: aynı lotta başka emrin şartlısı, karar bekleyen ve red gitmez; firmada iki emir kendi adedini döndürür', async () => {
    const f = await firma();
    const a = await uretilen({ firma: f }, 1, 1, { karar_bekliyor: 1, red: 1 });
    const b = await uretilen({ firma: f, ist: a.ist, parti: a.parti }, 1, 2);
    assert.deepEqual(await istasyonda(a), { serbest: 5, sartli: 7.5, karar_bekliyor: 2.5, red: 2.5 });
    assert.equal((await gidis(a, 4)).durum, 409, 'karar bekleyen ve red gitmez, B\'nin şartlısı alınmaz');
    assert.equal((await gonder(a, 2))[0], 0);
    assert.deepEqual([await istasyonda(a), await yerde(a, { firma: f })], [{ serbest: 2.5, sartli: 5, karar_bekliyor: 2.5, red: 2.5 }, { serbest: 2.5, sartli: 2.5 }]);
    assert.equal((await gonder(b, 3))[0], 0);
    await olur(donus(a, 2));
    assert.deepEqual([await yerde(a, { firma: f }), await gorevMetni(a)], [{ serbest: 2.5, sartli: 5 }, '2 adet karantinada, kalite kararı bekliyor. 1 adedi şartlı kabulle gitmişti.']);
    await olur(donus(b, 3));
    assert.deepEqual([await yerde(b, { firma: f }), await gorevMetni(b)], [{}, '3 adet karantinada, kalite kararı bekliyor. 2 adedi şartlı kabulle gitmişti.']);
    await denge();
  });

  test('T4: eşzamanlı iki gidişte parça iki kez gitmez, hiçbir satır eksiye inmez', async () => {
    const f = await firma();
    const [a, b] = [await uretilen({ firma: f }, 2, 2), await uretilen({ rota: 'girdisiz', firma: f }, 2, 2)];
    for (const [e, birim] of [[a, 2.5], [b, 1]] as const) {
      const c = await yaristir(() => [gidis(e, 2), gidis(e, 2)]);
      const gecen = c.filter((x) => x.durum === 200);
      assert.ok(gecen.length > 0, JSON.stringify(c.map((x) => x.govde)));
      if (gecen.length === 1) assert.equal((await gonder(e, 2))[0], 0);
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [{}, { serbest: 2 * birim, sartli: 2 * birim }]);
    }
    await denge();
  });

  test('T5b: GKK\'sız dönüşte yalnız taşınan parça gittiği kaliteyle kabule girer', async () => {
    d.cevrim = 'ayni';
    const f = await firma();
    const e = await uretilen({ firma: f, gkksiz: true }, 3, 1);
    await gonder(e, 4);
    await muayene(e, 4);
    await olur(donus(e, 4));
    assert.deepEqual([await yerde(e, { firma: f }), await yerde(e, { tur: 'kabul' })], [{}, DORT]);
    await denge();
  });

  test('T5c, T14: GKK\'sız kısmi dönüşte önce serbest, sonra şartlı parça adımın statüsüne çevrilir', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, gkksiz: true }, 3, 1);
    await gonder(e, 4);
    await muayene(e, 4);
    const statude = async () => (await o().vt.sorgu<{ s: number; k: string; m: string }>(
      `SELECT b.statu_id AS s, b.kalite_durumu AS k, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.tur = 'kabul' AND b.malzeme_id = $1 AND b.miktar <> 0 ORDER BY b.kalite_durumu`, [d.hm]))
      .map((x) => [x.s, x.k, Number(x.m)]);
    await olur(donus(e, 3));
    assert.deepEqual([await yerde(e, { firma: f }), await statude()], [{ sartli: 2.5 }, [[statu.get(20), 'serbest', 7.5]]]);
    await olur(donus(e, 1));
    assert.deepEqual([await yerde(e, { firma: f }), await statude()], [{}, [[statu.get(20), 'sartli', 2.5], [statu.get(20), 'serbest', 7.5]]]);
    // Tek dönüşte de serbest parça şartlıya dönmez.
    const f2 = await firma();
    const e2 = await uretilen({ firma: f2, gkksiz: true }, 3, 1);
    await gonder(e2, 4);
    await muayene(e2, 4);
    await olur(donus(e2, 4));
    assert.deepEqual(await statude(), [[statu.get(20), 'sartli', 2.5], [statu.get(20), 'sartli', 2.5], [statu.get(20), 'serbest', 7.5], [statu.get(20), 'serbest', 7.5]]);
    await denge();
  });

  test('T5d: çıktı kartı olan adımda şartlı parçanın ürünü şartlı, ötekilerinki serbest girer (5533 a)', async () => {
    d.cevrim = 'cikti';
    const f = await firma();
    const e = await uretilen({ firma: f, gkksiz: true }, 3, 1);
    await gonder(e, 4);
    await muayene(e, 4);
    await olur(donus(e, 4, d.ym));
    assert.deepEqual([await yerde(e, { firma: f }), await yerde(e, { tur: 'kabul' }), await yerde({ malzeme: d.ym }, { tur: 'kabul' })], [{}, {}, { serbest: 3, sartli: 1 }]);
    await denge();
  });

  test('T9: girdisiz rotada GKK\'sız dönüşte ürün gittiği kaliteyle kabule girer', async () => {
    const f = await firma();
    const e = await uretilen({ rota: 'girdisiz', firma: f, gkksiz: true }, 3, 1);
    await gonder(e, 4);
    await muayene(e, 4);
    await olur(donus(e, 4));
    assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { tur: 'kabul' }, e.parti)], [{}, DORT_URUN]);
    await denge();
  });

  test('T10: girdisiz rotada karar bekleyen ve red parça gitmez', async () => {
    const f = await firma();
    const e = await uretilen({ rota: 'girdisiz', firma: f }, 1, 1, { karar_bekliyor: 1, red: 1 });
    assert.equal((await gidis(e, 4)).durum, 409);
    assert.equal((await gonder(e, 2))[0], 0);
    assert.deepEqual([await yerde(e, { firma: f }, e.parti), await istasyonda(e)], [{ serbest: 1, sartli: 1 }, { karar_bekliyor: 1, red: 1 }]);
    await denge();
  });

  test('T7, T11: raftaki serbest istasyondaki şartlıdan önce, raftaki şartlı en son gider', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 4, 2);
    const raf = await oda();
    await rafaKoy(e, raf, 2, 'serbest');
    await rafaKoy(e, raf, 1, 'sartli');
    assert.deepEqual([await istasyonda(e), await yerde(e, { konum: raf })], [{ serbest: 5, sartli: 2.5 }, { serbest: 5, sartli: 2.5 }]);
    await gonder(e, 4);
    assert.deepEqual([await istasyonda(e), await yerde(e, { konum: raf }), await yerde(e, { firma: f })], [{ sartli: 2.5 }, { sartli: 2.5 }, { serbest: 10 }]);
    await gonder(e, 1);
    assert.deepEqual([await istasyonda(e), await yerde(e, { konum: raf })], [{}, { sartli: 2.5 }]);
    assert.equal((await gonder(e, 1))[0], 0);
    assert.deepEqual([await yerde(e, { konum: raf }), await yerde(e, { firma: f })], [{}, { serbest: 10, sartli: 5 }]);
    await denge();
  });

  test('T7: girdisiz rotada ürünün raftaki şartlısı da gider', async () => {
    const f = await firma();
    const e = await uretilen({ rota: 'girdisiz', firma: f }, 3, 1);
    const raf = await oda();
    await rafaKoy(e, raf, 1, 'sartli');
    assert.equal((await gonder(e, 4))[0], 0);
    assert.deepEqual([await yerde(e, { konum: raf }), await yerde(e, { firma: f }, e.parti)], [{}, DORT_URUN]);
    await denge();
  });
});
