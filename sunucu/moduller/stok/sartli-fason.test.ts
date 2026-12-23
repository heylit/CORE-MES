import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirSayim, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { sartliFasonOrtami, type Emir, type EmirGirdisi } from './sartli-fason-ortak.test.ts';
import { FASON_TERS_LOT_YOK } from './servis/dis-akis.ts';

// 4800: hatalı ayrılıp şartlı kabul edilen parça sıradaki fason adımına serbest parça bitince gider, firmada ve dönüşte kalitesini korur.
// Girdili rotada parça emirsiz satın alma lotundaki hammaddedir (adet başına 2,5), girdisiz rotada emrin ürünüdür. Veriler uydurmadır (ORN-).
describe('stok: şartlı kabul edilen parçanın fason gidiş ve dönüşü (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { d, o, ekle, istek, kisi, kisiler, emir, uretilen, urunGir, cevir, firma, firmaKonumu, gidis, gonder, duzelt, olur, donus, hizmetSiparisi, muayene, yerde, istasyonda, denge, gorevMetni, oda, rafaKoy, statu } = sartliFasonOrtami('stok_sartli_fason');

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
    assert.equal((await gonder(a, 4))[0], 2, 'karar bekleyen ve red gitmez, B\'nin şartlısı alınmaz');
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
      const c = await Promise.all([gidis(e, 2), gidis(e, 2)]);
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

  test('T5d: çıktı kartı olan adımda bir şartlı parça ürünün hepsini şartlı yapar (138 a)', async () => {
    d.cevrim = 'cikti';
    const f = await firma();
    const e = await uretilen({ firma: f, gkksiz: true }, 3, 1);
    await gonder(e, 4);
    await muayene(e, 4);
    await olur(donus(e, 4, d.ym));
    assert.deepEqual([await yerde(e, { firma: f }), await yerde(e, { tur: 'kabul' }), await yerde({ malzeme: d.ym }, { tur: 'kabul' })], [{}, {}, { sartli: 4 }]);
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

  test('T10: girdisiz rotada karar bekleyen ve red parça bugünkü gibi kalitesiyle gider', async () => {
    const f = await firma();
    const e = await uretilen({ rota: 'girdisiz', firma: f }, 1, 1, { karar_bekliyor: 1, red: 1 });
    assert.equal((await gonder(e, 4))[0], 0);
    assert.deepEqual(await yerde(e, { firma: f }, e.parti), { serbest: 1, sartli: 1, karar_bekliyor: 1, red: 1 });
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

  for (const rota of ['girdili', 'girdisiz'] as const) {
    const birim = rota === 'girdili' ? 2.5 : 1;
    const x = (serbest: number, sartli: number) => ({ ...(serbest > 0 ? { serbest: serbest * birim } : {}), ...(sartli > 0 ? { sartli: sartli * birim } : {}) });

    test(`T6, T12 (${rota}): gidiş düzeltmesinde önce şartlı döner; art arda düzeltmede toplam ve kalite tutar`, async () => {
      const f = await firma();
      const e = await uretilen({ rota, firma: f }, 3, 1);
      const [, g] = await gonder(e, 4);
      await olur(duzelt(e, g, 3));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [x(0, 1), x(3, 0)]);
      await olur(duzelt(e, g, 2));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [x(1, 1), x(2, 0)]);
      await olur(duzelt(e, g, 0));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [x(3, 1), {}]);
      await denge();
    });

    test(`T8, T15 (${rota}): firmadan firmaya aktarımda kalite korunur, hurda önce serbest parçadan düşer`, async () => {
      const [f, f2] = [await firma(), await firma()];
      const e = await uretilen({ rota, firma: f, ikinciFirma: f2, gkksiz: true }, 3, 1);
      await gonder(e, 4);
      const aktar = (saglamAdet: number, hurdaAdet: number) => olur(istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: e.op20, saglamAdet, hurdaAdet }));
      await aktar(1, 0);
      assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { firma: f2 }, e.parti)], [x(2, 1), x(1, 0)]);
      await aktar(1, 1);
      assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { firma: f2 }, e.parti)], [x(0, 1), x(2, 0)], 'hurda serbestten düştü');
      await aktar(1, 0);
      assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { firma: f2 }, e.parti)], [{}, x(2, 1)]);
      const y = await uretilen({ rota, firma: f, ikinciFirma: f2, gkksiz: true }, 1, 1);
      await gonder(y, 2);
      await olur(istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: y.op20, saglamAdet: 1, hurdaAdet: 1 }));
      assert.deepEqual([await yerde(y, { firma: f }, y.parti), await yerde(y, { firma: f2 }, y.parti)], [{}, x(1, 0)], 'serbest bitince hurda şartlıdan düşer');
      await denge();
    });

    test(`T16 (${rota}): sevkiyat teslimi ve geri alınması kaliteyi değiştirmez`, async () => {
      const f = await firma();
      await ekle("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2) RETURNING id", [`ORN Nokta ${String(f)}`, f]);
      const e = await uretilen({ rota, firma: f }, 3, 1);
      const bugun = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
      const isler = async () => (await o().sahip.sorgu<{ id: number }>("SELECT DISTINCT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1 AND is_id IS NOT NULL ORDER BY 1", [e.id])).map((r) => r.id);
      const durum = (id: number, d: string) => olur(istek('yonetici', 'POST', `/sevkiyat/isler/${String(id)}/durum`, { durum: d, tarih: bugun, not: null }));
      await gonder(e, 3);
      await gonder(e, 1);
      const l = await isler();
      for (const id of [...l].reverse()) await durum(id, 'tamamlandi');
      assert.deepEqual([await yerde(e, { firma: f, tur: 'yolda' }, e.parti), await yerde(e, { firma: f, tur: 'fason' }, e.parti)], [{}, x(3, 1)]);
      for (const id of l) await durum(id, 'havuzda');
      assert.deepEqual([await yerde(e, { firma: f, tur: 'yolda' }, e.parti), await yerde(e, { firma: f, tur: 'fason' }, e.parti)], [x(3, 1), {}]);
      await denge();
    });

    test(`T23 (${rota}): serbest gidip firmadayken şartlı olan parça da döner`, async () => {
      const f = await firma();
      const e = await uretilen({ rota, firma: f }, 3, 0);
      await gonder(e, 3);
      await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'sartli', 1, true);
      await olur(donus(e, 1));
      assert.deepEqual(await yerde(e, { firma: f }, e.parti), x(1, 1));
      await olur(donus(e, 2));
      assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { tur: 'karantina' }, e.parti)], [{}, { karar_bekliyor: 3 * birim }]);
      await denge();
    });

    test(`T24 (${rota}): firmadayken şartlı olan parçanın gidişi düzeltilince bugünkü kalitesiyle döner, sonraki düzeltme onu yeniden aramaz`, async () => {
      const f = await firma();
      const e = await uretilen({ rota, firma: f }, 3, 0);
      const [, g] = await gonder(e, 3);
      const yolda = await firmaKonumu(f, 'yolda');
      await cevir(e, yolda, 'serbest', 'sartli', 2, true);
      await olur(duzelt(e, g, 1));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [x(1, 1), x(0, 1)]);
      await olur(duzelt(e, g, 0));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [x(1, 2), {}]);
      await denge();
    });
  }

  test('T24: iki lotla giden parçada kalitesi değişip dönen miktar kendi lotundan düşülür; sonraki düzeltme öteki lotu döndürür', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, ikiLot: true }, 3, 0);
    const [, g] = await gonder(e, 3);
    assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { firma: f })], [{ serbest: 5 }, { serbest: 7.5 }]);
    await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'sartli', 1, true);
    await olur(duzelt(e, g, 1));
    assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { firma: f })], [{}, { serbest: 2.5 }]);
    await olur(duzelt(e, g, 0));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ serbest: 5, sartli: 2.5 }, {}]);
    await denge();
  });

  test('T23: eksik gitmiş emir, aynı lotta kalitesi değişen başka emrin parçasını döndüremez', async () => {
    const f = await firma();
    const a = await uretilen({ firma: f }, 3, 0);
    const b = await uretilen({ firma: f, ist: a.ist, parti: a.parti }, 1, 0, { karar_bekliyor: 1 });
    assert.deepEqual([(await gonder(a, 3))[0], (await gonder(b, 2))[0]], [0, 1]);
    await cevir(a, await firmaKonumu(f, 'yolda'), 'serbest', 'sartli', 1, true);
    // 4827: stokta firmada görünmeyen adet sessizce kesilmez, sorulur.
    assert.equal((await donus(b, 2)).durum, 409);
    await olur(donus(b, 2, b.malzeme, b.op20, { tasinmamisOnayi: 1 }));
    assert.deepEqual(await yerde(a, { firma: f }), { serbest: 5, sartli: 2.5 }, 'B yalnız kendi gönderdiği 1 adedi alır');
    await olur(donus(a, 3));
    assert.deepEqual([await yerde(a, { firma: f }), await yerde(a, { tur: 'karantina' })], [{}, { karar_bekliyor: 10 }]);
    await denge();
  });

  test('T24: düzeltme aynı lotta başka emrin firmadaki şartlı parçasını almaz; emrin kalitesi değişen kendi parçasını döndürür', async () => {
    const f = await firma();
    const a = await uretilen({ firma: f }, 1, 0);
    const b = await uretilen({ firma: f, ist: a.ist, parti: a.parti }, 0, 2);
    const [, g] = await gonder(a, 1);
    await gonder(b, 2);
    await cevir(a, await firmaKonumu(f, 'yolda'), 'serbest', 'red', 1);
    await olur(duzelt(a, g, 0));
    assert.deepEqual([await istasyonda(a), await yerde(a, { firma: f })], [{ red: 2.5 }, { sartli: 5 }]);
    await olur(donus(b, 2));
    assert.deepEqual(await yerde(b, { firma: f }), {});
    await denge();
  });

  test('T12 ek: şartlı parçası taşınmadan yazılmış eski gidiş sıfıra düzeltilip yeniden yazılınca parça da gider', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 0, { karar_bekliyor: 1 });
    const [eksik, g] = await gonder(e, 4);
    assert.deepEqual([eksik, await yerde(e, { firma: f })], [1, { serbest: 7.5 }]);
    await cevir(e, e.ist.konum, 'karar_bekliyor', 'sartli', 1);
    await olur(duzelt(e, g, 0));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [DORT, {}]);
    assert.equal((await gonder(e, 4))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{}, DORT]);
    await denge();
  });

  test('T19: bir kalite tam adet tutmazsa firmaya gidişin miktarı kadar geçer, eksik adet toplamdan sayılır', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 1);
    // Serbest satır 7,5'ten 6'ya (2,4 adet) iner; kalanı karar bekler.
    await cevir(e, e.ist.konum, 'serbest', 'karar_bekliyor', 0.6);
    assert.equal((await gonder(e, 3))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 1, karar_bekliyor: 1.5 }, { serbest: 6, sartli: 1.5 }]);
    assert.equal((await gonder(e, 1))[0], 1, 'kalan 1 bir adet etmez');
    await denge();
  });

  test('T20: onaylı aşımda şartlı parça da gider, yalnız sayılmamış adet eksiye düşer', async () => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.elle-engel-fason-gidis-asimi', '\"uyar\"', $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [kisiler.get('yonetici')]);
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 1);
    assert.equal((await gonder(e, 5, { engelOnayi: true }))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ serbest: -2.5 }, { serbest: 10, sartli: 2.5 }]);
    await denge(1);
  });

  test('T21: yoldaki teslime ayrılmış şartlı parça gitmez', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 1);
    const g = await istek('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: d.hm, miktar: '2.5', statuId: e.statu, partiId: e.parti, kaliteDurumu: 'sartli', kaynak: { konumId: e.ist.konum }, hedef: { konumId: await oda() }, uretimEmriId: e.id,
      kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await gonder(e, 4))[0], 1);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 2.5 }, { serbest: 7.5 }]);
    await denge();
  });

  test('T7 ek: dış kontrollü rotada fasondan dönüp rafa kaldırılan şartlı parça sıradaki fasona gider', async () => {
    const [f, f2] = [await firma(), await firma()];
    const e = await uretilen({ rota: 'girdisiz', firma: f, ikinciFirma: f2, model: 'rota' }, 3, 1);
    await gonder(e, 4);
    await olur(donus(e, 4));
    assert.deepEqual(await yerde(e, { tur: 'kabul' }, e.parti), DORT_URUN);
    const raf = await oda();
    for (const kalite of ['serbest', 'sartli'] as const) {
      const b = (await o().vt.tek<{ id: number; m: string }>(
        "SELECT b.id, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.tur = 'kabul' AND b.parti_id = $1 AND b.kalite_durumu = $2 AND b.miktar > 0", [e.parti, kalite]))!;
      await olur(istek('yonetici', 'POST', '/stok/rafa-yerlestir', { bakiyeId: b.id, hedefKonumId: raf, miktar: b.m }));
    }
    assert.deepEqual([await yerde(e, { tur: 'kabul' }, e.parti), await yerde(e, { konum: raf })], [{}, DORT_URUN]);
    assert.equal((await gonder(e, 4, {}, e.op30))[0], 0);
    assert.deepEqual([await yerde(e, { konum: raf }), await yerde(e, { firma: f2 }, e.parti)], [{}, DORT_URUN]);
    await denge();
  });

  test('T4 ek: satın alma lotunda hiçbir emre yazılmamış şartlı parça da gider', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 0);
    await cevir(e, e.ist.konum, 'serbest', 'sartli', 1, true);
    assert.equal((await gonder(e, 3))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{}, { serbest: 5, sartli: 2.5 }]);
    await denge();
  });

  test('T24 ek: firmaya varmış parçanın kalitesi değişince de gidiş düzeltmesi onu bugünkü kalitesiyle döndürür', async () => {
    const f = await firma();
    await ekle("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2) RETURNING id", [`ORN Nokta ${String(f)}`, f]);
    const e = await uretilen({ firma: f }, 3, 0);
    const [, g] = await gonder(e, 3);
    const is = await ekle("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1 AND is_id IS NOT NULL", [e.id]);
    const bugun = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
    await olur(istek('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/durum`, { durum: 'tamamlandi', tarih: bugun, not: null }));
    await cevir(e, await firmaKonumu(f, 'fason'), 'serbest', 'sartli', 3, true);
    assert.deepEqual(await yerde(e, { firma: f, tur: 'fason' }), { sartli: 7.5 });
    await olur(duzelt(e, g, 2));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 2.5 }, { sartli: 5 }]);
    await denge();
  });

  test('T5a ek: ikinci fasonun görevi yalnız kendi dönüşündeki şartlı adedi yazar', async () => {
    const [f, f2] = [await firma(), await firma()];
    const e = await uretilen({ rota: 'girdisiz', firma: f, ikinciFirma: f2, model: 'karantina' }, 3, 1);
    const metin = '4 adet karantinada, kalite kararı bekliyor. 1 adedi şartlı kabulle gitmişti.';
    await gonder(e, 4);
    await olur(donus(e, 4));
    assert.equal(await gorevMetni(e), metin);
    await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { serbest: 3, sartli: 1 }));
    assert.equal((await gonder(e, 4, {}, e.op30))[0], 0);
    assert.deepEqual(await yerde(e, { firma: f2 }, e.parti), DORT_URUN);
    await olur(donus(e, 4, e.malzeme, e.op30));
    assert.equal(await gorevMetni(e), metin);
    await denge();
  });

  test('T22: şartlı parça yokken gidiş, düzeltme, dönüş ve hurdanın hareketleri serbest satırdan tek tek yazılır', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 4, 0);
    const taban = await ekle('SELECT max(id)::int AS id FROM stok_hareketi');
    const [, g] = await gonder(e, 4);
    await olur(duzelt(e, g, 3));
    await olur(donus(e, 2));
    const l = await o().vt.sorgu<{ tur: string; m: string; kk: string | null; hk: string | null }>(
      'SELECT tur, miktar::text AS m, kaynak_kalite_durumu AS kk, hedef_kalite_durumu AS hk FROM stok_hareketi WHERE id > $1 AND malzeme_id = $2 ORDER BY id', [taban, d.hm]);
    assert.deepEqual(l.map((x) => [x.tur, Number(x.m), x.kk, x.hk]), [
      ['transfer', 10, 'serbest', 'serbest'], ['transfer', 2.5, 'serbest', 'serbest'], ['transfer', 5, 'serbest', 'karar_bekliyor'], ['transfer', 5, 'karar_bekliyor', 'karar_bekliyor'],
    ]);
    await denge();
  });

  // 4844: gidiş kaydı istasyonda parça yetmeyince taşınandan fazla yazılır. Düzeltme önce o taşınmamış adedi düşürür.
  // Girdili rotada gitmeyen parça istasyonda karar bekler; girdisiz rotada her kalite gittiği için parça stoğa hiç girmemiştir.
  const eksikGiden = async (g: Partial<EmirGirdisi> & { firma: number }, serbest = 3, sartli = 0): Promise<[Emir, number]> => {
    const e = g.rota === 'girdisiz' ? await uretilen({ ...g, stoksuz: 1 }, serbest, sartli) : await uretilen(g, serbest, sartli, { karar_bekliyor: 1 });
    const [eksik, h] = await gonder(e, serbest + sartli + 1);
    assert.equal(eksik, 1);
    return [e, h];
  };
  // Eski kayıtlar değişmez tabloda ancak tetikleyici kapatılarak kurulur.
  const degistir = async (tablo: string, sql: string, p: readonly unknown[]): Promise<void> => {
    await o().sahip.sorgu(`ALTER TABLE ${tablo} DISABLE TRIGGER ${tablo}_degismez`);
    try { await o().sahip.sorgu(sql, [...p]); } finally { await o().sahip.sorgu(`ALTER TABLE ${tablo} ENABLE TRIGGER ${tablo}_degismez`); }
  };
  const etiketsiz = (hareketId: number): Promise<void> => degistir('stok_hareketi', "UPDATE stok_hareketi SET aciklama = regexp_replace(aciklama, ' · gidis [0-9]+$', '') WHERE aciklama LIKE '%· gidis ' || $1::text", [String(hareketId)]);
  const hareketSayisi = (): Promise<number> => ekle('SELECT count(*)::int AS id FROM stok_hareketi');
  const kayit = (hareketId: number): Promise<number> => ekle('SELECT sum(adet)::int AS id FROM uretim_emirleri_fason_hareketi WHERE id = $1 OR ters_hareket_id = $1', [hareketId]);
  for (const rota of ['girdili', 'girdisiz'] as const) {
    const birim = rota === 'girdili' ? 2.5 : 1;
    const firmada = (serbest: number) => (serbest > 0 ? { serbest: serbest * birim } : {});

    test(`4844 T1, T13 (${rota}): yalnız taşınmamış adet düzeltilince parça yerinden oynamaz; eksik adet yeni gidişle tamamlanır ve hepsi döner`, async () => {
      const f = await firma();
      const [e, g] = await eksikGiden({ rota, firma: f });
      const once = await hareketSayisi();
      await olur(duzelt(e, g, 3));
      assert.deepEqual([await kayit(g), await hareketSayisi() - once, await yerde(e, { firma: f }, e.parti)], [3, 0, firmada(3)]);
      if (rota === 'girdisiz') await urunGir(e, 1); else await cevir(e, e.ist.konum, 'karar_bekliyor', 'sartli', 1);
      assert.equal((await gonder(e, 1))[0], 0);
      await olur(donus(e, 4));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti), await yerde(e, { tur: 'karantina' }, e.parti)], [{}, {}, { karar_bekliyor: 4 * birim }]);
      await denge();
    });

    test(`4844 T2, T5 (${rota}): taşınmamış adet bitince parça döner; art arda düzeltmede taşınan bir kez geri gelir`, async () => {
      const f = await firma();
      const [e, g] = await eksikGiden({ rota, firma: f });
      const [e2, g2] = await eksikGiden({ rota, firma: f });
      const bekleyen = rota === 'girdisiz' ? {} : { karar_bekliyor: birim };
      await olur(duzelt(e2, g2, 2));
      assert.deepEqual([await istasyonda(e2), await yerde(e2, { firma: f }, e2.parti)], [{ serbest: birim, ...bekleyen }, firmada(2)], 'tek adımda 4 -> 2');
      for (const [net, donen] of [[3, 0], [2, 1], [0, 3]] as const) {
        await olur(duzelt(e, g, net));
        assert.deepEqual([await kayit(g), await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [net, { ...firmada(donen), ...bekleyen }, firmada(3 - donen)], `net ${String(net)}`);
      }
      await denge();
    });
  }

  test('4844 T2: şartlı da gitmişse taşınmamış adetten sonra önce şartlı döner', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f }, 2, 1);
    await olur(duzelt(e, g, 2));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 2.5, karar_bekliyor: 2.5 }, { serbest: 5 }]);
    await denge();
  });

  test('4844 T3, T16: firmadan dönen parçadan sonra da düzeltilir; firmada kalan kadar geri gelir, satır eksiye inmez', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f });
    await olur(donus(e, 3));
    const once = await hareketSayisi();
    await olur(duzelt(e, g, 3));
    assert.deepEqual([await kayit(g), await hareketSayisi() - once, await yerde(e, { firma: f })], [3, 0, {}]);
    await cevir(e, e.ist.konum, 'karar_bekliyor', 'serbest', 1);
    assert.equal((await gonder(e, 1))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{}, { serbest: 2.5 }]);
    const [k, gk] = await eksikGiden({ firma: f, gkksiz: true });
    await muayene(k, 2);
    await olur(donus(k, 2));
    await olur(duzelt(k, gk, 2));
    assert.deepEqual([await istasyonda(k), await yerde(k, { firma: f }, k.parti)], [{ serbest: 2.5, karar_bekliyor: 2.5 }, {}]);
    await denge();
  });

  test('4844 T4, T6, T9: taşınan kayda eşitse, onaylı eksiyle gitmişse ya da firmada hurda varsa düzeltilen adet bugünkü gibi döner', async () => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.elle-engel-fason-gidis-asimi', '\"uyar\"', $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [kisiler.get('yonetici')]);
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 0);
    const [eksik, g] = await gonder(e, 4, { engelOnayi: true });
    assert.deepEqual([eksik, await istasyonda(e), await yerde(e, { firma: f })], [0, { serbest: -2.5 }, { serbest: 10 }]);
    await olur(duzelt(e, g, 3));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{}, { serbest: 7.5 }], 'istasyonun toplamı kapanır');
    const f2 = await firma();
    const h = await uretilen({ firma: f, ikinciFirma: f2, gkksiz: true }, 4, 0);
    const [, gh] = await gonder(h, 4);
    await olur(istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: h.op20, saglamAdet: 0, hurdaAdet: 1 }));
    await olur(duzelt(h, gh, 3));
    assert.deepEqual([await istasyonda(h), await yerde(h, { firma: f }, h.parti)], [{ serbest: 2.5 }, { serbest: 5 }], 'hurda geri gelecek adedi değiştirmez');
    // Eksi lotsuz satırdadır, parça lotuyla döner; ikisi istasyonda ayrı satır kalır.
    await denge(1);
  });

  test('4844 T7: etiketsiz eski gidişin taşınmamış adedi de önce düşer; taşımanın gidişi bilinemiyorsa durur', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f });
    await etiketsiz(g);
    await olur(duzelt(e, g, 3));
    assert.deepEqual([await yerde(e, { firma: f }), await kayit(g)], [{ serbest: 7.5 }, 3]);
    await olur(duzelt(e, g, 2));
    assert.deepEqual(await yerde(e, { firma: f }), { serbest: 5 });
    await degistir('stok_hareket_fisi', `UPDATE stok_hareket_fisi f SET islem_kimligi = (f.islem_kimligi::text::bigint + 1000000)::text::xid8 FROM stok_hareket_fisi_satiri hs JOIN stok_hareketi h ON h.id = hs.hareket_id
      WHERE hs.fis_id = f.id AND h.uretim_emri_id = $1 AND h.tur = 'transfer'`, [e.id]);
    const r = await duzelt(e, g, 1);
    assert.deepEqual([r.durum, r.govde.mesaj, await kayit(g)], [409, FASON_TERS_LOT_YOK, 2]);
    await denge();
  });

  test('4844: eski düzeltmede taşınmamış adet yerine parça geri gelmişse sonraki düzeltme yeniden parça getirmez', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 0);
    const [, g] = await gonder(e, 3);
    await olur(duzelt(e, g, 2));
    // Eski hâl: kayıt 4, taşınan 3; 3'e düzeltilince bir parça geri gelmiş: kayıt 3, firmada 2.
    await degistir('uretim_emirleri_fason_hareketi', 'UPDATE uretim_emirleri_fason_hareketi SET adet = 4 WHERE id = $1', [g]);
    await olur(duzelt(e, g, 2));
    assert.deepEqual([await kayit(g), await istasyonda(e), await yerde(e, { firma: f })], [2, { serbest: 2.5 }, { serbest: 5 }]);
    await denge();
  });

  test('4844 T10: eksik gitmiş parçanın kalitesi firmadayken değiştiyse bugünkü kalitesiyle ve yalnız fazlası döner', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f });
    await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'sartli', 3, true);
    await olur(duzelt(e, g, 3));
    assert.deepEqual(await yerde(e, { firma: f }), { sartli: 7.5 });
    await olur(duzelt(e, g, 2));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 2.5, karar_bekliyor: 2.5 }, { sartli: 5 }]);
    await denge();
  });

  test('4844 T11: hiç taşınmamış gidiş sıfıra düzeltilir; firmadaki başka emrin aynı kartına dokunulmaz', async () => {
    const f = await firma();
    const a = await uretilen({ firma: f }, 2, 0);
    await etiketsiz((await gonder(a, 2))[1]);
    const b = await uretilen({ firma: f, ist: a.ist, parti: a.parti }, 0, 0, { karar_bekliyor: 4 });
    const [eksik, g] = await gonder(b, 4);
    const once = await hareketSayisi();
    await olur(duzelt(b, g, 0));
    assert.deepEqual([eksik, await kayit(g), await hareketSayisi() - once, await yerde(a, { firma: f })], [4, 0, 0, { serbest: 5 }]);
    await denge();
  });

  test('4844 T12: aynı emrin iki gidişinden yalnız düzeltilenin taşınanına bakılır', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 0, { karar_bekliyor: 3 });
    const [eksik, ilk] = await gonder(e, 4);
    await cevir(e, e.ist.konum, 'karar_bekliyor', 'serbest', 2);
    const [tam, ikinci] = await gonder(e, 2);
    assert.deepEqual([eksik, tam, await yerde(e, { firma: f })], [1, 0, { serbest: 12.5 }]);
    await olur(duzelt(e, ilk, 3));
    assert.deepEqual(await yerde(e, { firma: f }), { serbest: 12.5 });
    await olur(duzelt(e, ikinci, 0));
    assert.deepEqual([await yerde(e, { firma: f }), await kayit(ilk)], [{ serbest: 7.5 }, 3]);
    await denge();
  });

  test('4844 T17: aynı gidişe eşzamanlı iki düzeltme ve eşzamanlı dönüş taşınandan fazlasını geri getirmez', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f });
    const l = await Promise.all([duzelt(e, g, 2), duzelt(e, g, 1)]);
    assert.ok(l.some((r) => r.durum === 200), JSON.stringify(l));
    const net = await kayit(g);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ serbest: (3 - net) * 2.5, karar_bekliyor: 2.5 }, { serbest: net * 2.5 }]);
    const [y, gy] = await eksikGiden({ firma: f, parti: e.parti, ist: e.ist });
    const [d, k] = await Promise.all([donus(y, 3), duzelt(y, gy, 3)]);
    assert.deepEqual([d.durum, k.durum, await yerde(e, { firma: f })], [200, 200, { serbest: net * 2.5 }], JSON.stringify([d.govde, k.govde]));
    await denge();
  });

  test('4844 T18: dönecek parça yoksa döneceği yer sorulmaz; varsa bugünkü gibi sorulur', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f });
    await o().sahip.sorgu("UPDATE stok_konum SET istasyon_id = NULL, tur = 'uretim_cikisi' WHERE id = $1", [e.ist.konum]);
    await olur(duzelt(e, g, 3));
    const r = await duzelt(e, g, 2);
    assert.deepEqual([r.durum, await kayit(g), await yerde(e, { firma: f })], [400, 3, { serbest: 7.5 }]);
  });
});
