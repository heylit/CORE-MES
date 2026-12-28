import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sartliFasonOrtami, type Emir, type EmirGirdisi } from './sartli-fason-ortak.test.ts';
import { FASON_TERS_LOT_YOK } from './servis/dis-akis.ts';

// 4844: gidiş kaydı istasyonda parça yetmeyince taşınandan fazla yazılır. Düzeltme önce o taşınmamış adedi düşürür.
// Girdili rotada gitmeyen parça istasyonda karar bekler (eski kayıt, 5432); girdisiz rotada parça stoğa hiç girmemiştir.
describe('stok: eksik taşınmış fason gidişinin düzeltilmesi (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { o, ekle, istek, kisiler, uretilen, urunGir, cevir, firma, firmaKonumu, gonder, eskiEksikGidis, duzelt, olur, donus, muayene, yerde, istasyonda, denge } = sartliFasonOrtami('stok_sartli_fason_eksik');

  const eksikGiden = async (g: Partial<EmirGirdisi> & { firma: number }, serbest = 3, sartli = 0): Promise<[Emir, number]> => {
    const e = g.rota === 'girdisiz' ? await uretilen({ ...g, stoksuz: 1 }, serbest, sartli) : await uretilen(g, serbest, sartli, { karar_bekliyor: 1 });
    const [eksik, h] = await (g.rota === 'girdisiz' ? gonder : eskiEksikGidis)(e, serbest + sartli + 1);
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
    await denge();
  });

  test('4844 T7: etiketsiz eski gidişin taşınmamış adedi de önce düşer; taşımanın gidişi bilinemiyorsa durur', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ rota: 'girdisiz', firma: f });
    await etiketsiz(g);
    await olur(duzelt(e, g, 3));
    assert.deepEqual([await yerde(e, { firma: f }), await kayit(g)], [{ serbest: 3 }, 3]);
    await olur(duzelt(e, g, 2));
    assert.deepEqual(await yerde(e, { firma: f }), { serbest: 2 });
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
    const [eksik, g] = await eskiEksikGidis(b, 4);
    const once = await hareketSayisi();
    await olur(duzelt(b, g, 0));
    assert.deepEqual([eksik, await kayit(g), await hareketSayisi() - once, await yerde(a, { firma: f })], [4, 0, 0, { serbest: 5 }]);
    await denge();
  });

  test('4844 T12: aynı emrin iki gidişinden yalnız düzeltilenin taşınanına bakılır', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 0, { karar_bekliyor: 3 });
    const [eksik, ilk] = await eskiEksikGidis(e, 4);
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
