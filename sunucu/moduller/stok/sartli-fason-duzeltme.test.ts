import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

// 4800: hatalı ayrılıp şartlı kabul edilen parça sıradaki fason adımına serbest parça bitince gider, firmada ve dönüşte kalitesini korur.
// Girdili rotada parça emirsiz satın alma lotundaki hammaddedir (adet başına 2,5), girdisiz rotada emrin ürünüdür. Veriler uydurmadır (ORN-).
describe('stok: şartlı parçanın fason aktarımı ve gidiş düzeltmesi (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { d, o, ekle, istek, kisiler, uretilen, cevir, firma, firmaKonumu, gonder, eskiEksikGidis, duzelt, olur, donus, yerde, istasyonda, denge, gorevMetni, oda } = sartliFasonOrtami('stok_sartli_fason_duz');

  const DORT = { serbest: 7.5, sartli: 2.5 };
  const DORT_URUN = { serbest: 3, sartli: 1 };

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
    assert.deepEqual([(await gonder(a, 3))[0], (await eskiEksikGidis(b, 2))[0]], [0, 1]);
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
    const [eksik, g] = await eskiEksikGidis(e, 4);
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
});
