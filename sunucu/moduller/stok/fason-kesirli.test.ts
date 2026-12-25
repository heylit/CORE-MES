import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { kapanisFasonDurumlari } from './disari.ts';
import { fasonGkkOzeti } from './servis/fason-gkk.ts';

// 5027: birimi dört haneli parça (0,3333 kg) fasona parça parça gidip döner. Dokuz parça 3,000 kg'dır; miktar toplamların farkıyla yazılır,
// küsurat sağlam parçada kalır: hiçbir adet firmada kalmaz, sonraki adım gelenin hepsini sayar. K numaraları kabul maddeleridir.
describe('stok: kesirli birimde parça parça fason (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_fason_kesirli');
  const { o, istek, isKur, say, gidis, donus, donusYazildi, donen, tamamla, firmada, stokOzeti } = t;
  const KESIR = { birAdet: '0.3333', stok: '3' };
  const MUAYENELI = { kontrol: 'eski' as const, fasonEk: { kontrolTuru: 'kaynakta' as const, muayeneSuresiSaat: 1 } };
  const hazir = async (g: Parameters<typeof isKur>[0] = {}): Promise<FasonIsi> => {
    const x = await isKur({ ...KESIR, ...g });
    await say(x.k.id, 9);
    return x;
  };
  const kg = (m: number): number => Math.round(m * 1000) / 1000;
  const toplam = async (malzemeId: number): Promise<number> => kg(await t.toplam(malzemeId));
  // Firmada parça yok, fason kapanır; sonraki adım dönen adedi sayar. Red ve hurdadan artan küsurat en çok `kusurat` kadardır, eksi hiç yoktur.
  const kapat = async (x: FasonIsi, adet: number, kusurat = 0): Promise<void> => {
    assert.deepEqual(await firmada(x), []);
    assert.equal(await tamamla(x), 200);
    await sonAdim(x, adet, kusurat);
  };
  const sonAdim = async (x: FasonIsi, adet: number, kusurat = 0): Promise<void> => {
    await t.istasyonaAl(x);
    await say(x.k.id, adet);
    const kalan = await o().sahip.sorgu<{ m: number }>("SELECT miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 AND kalite_durumu <> 'red'", [x.k.ham]);
    assert.ok(kalan.every((s) => s.m > 0) && kg(kalan.reduce((n, s) => n + s.m, 0)) <= kusurat, JSON.stringify(await stokOzeti(x)));
    assert.deepEqual(t.uyarilar.splice(0), []);
  };
  const duzelt = async (x: FasonIsi, sira: number, dogruAdet: number): Promise<void> => {
    const h = (await o().sahip.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' AND ters_hareket_id IS NULL ORDER BY id", [x.isEmriId]))[sira]!.id;
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/is-emirleri/${x.isEmriId}/fason-gidis/${h}/duzelt`, { dogruAdet, gerekce: 'Deneme düzeltme' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };

  for (const kanal of ['ret', 'terminal'] as const) describe(`sayım kanalı: ${kanal}`, () => {
    t.kanaliAyarla(kanal);
    for (const donusler of [[9], [4, 5], [3, 1, 5], Array<number>(9).fill(1)]) test(`K1: dönüş ${donusler.join('+')}`, async () => {
      const x = await hazir();
      assert.equal(await gidis(x, 9), 0);
      // Firmada kalan her dönüşten sonra dönmeyen adedindir; ayrı ayrı yuvarlanan dönüş firmadakini eksiltir.
      let kalan = 9;
      for (const n of donusler) { await donusYazildi(x, n); kalan -= n; assert.deepEqual(await firmada(x), kalan === 0 ? [] : [[10, kg(3 - Math.ceil((9 - kalan) * 333.3) / 1000)]]); }
      await kapat(x, 9);
    });
    for (const gidisler of [[3, 3, 3], [4, 5], Array<number>(9).fill(1)]) test(`K2: gidiş ${gidisler.join('+')}; taşınmayan parça yok, firmada 3 kg`, async () => {
      const x = await hazir();
      for (const n of gidisler) assert.equal(await gidis(x, n), 0);
      assert.deepEqual(await firmada(x), [[10, 3]]);
      await donusYazildi(x, 4);
      await donusYazildi(x, 5);
      await kapat(x, 9);
    });
    test('K3: gidiş ve dönüş iç içe', async () => {
      const x = await hazir();
      assert.equal(await gidis(x, 5), 0);
      await donusYazildi(x, 2);
      assert.equal(await gidis(x, 4), 0);
      await donusYazildi(x, 7);
      await kapat(x, 9);
    });
  });

  for (const [hasarlar, donusler] of [[[1], [8]], [[0, 1, 0], [4, 4]], [[0, 1], [4, 4]], [[1, 1], [3, 4]]] as const) test(`K4: hasar ${hasarlar.join('+')}, sağlam ${donusler.join('+')}`, async () => {
    const x = await hazir(MUAYENELI);
    await gidis(x, 9);
    const hasar = hasarlar.reduce<number>((n, h) => n + h, 0);
    await t.muayeneOnayla(x, 9 - hasar, hasar);
    for (const [i, n] of donusler.entries()) await donusYazildi(x, n, { fasonIsi: { isEmriId: x.isEmriId, hasarAdet: hasarlar[i] ?? 0 } });
    await kapat(x, 9 - hasar, 0.001);
  });

  test('K6: dokuz parça GKK\'da dokuz bekler; karar sırası ne olursa olsun kabul edilenin hepsi sonraki adımda sayılır', async () => {
    await t.karantinaAc();
    for (const kararlar of [[{ serbest: 9 }], [{ serbest: 4 }, { red: 5 }], [{ red: 5 }, { serbest: 4 }], [{ red: 2 }, { serbest: 1 }, { red: 1 }, { serbest: 1 }, { serbest: 4 }], Array.from({ length: 9 }, () => ({ serbest: 1 }))] as { serbest?: number; red?: number }[][]) {
      const x = await hazir({ kontrol: 'karantina' });
      await gidis(x, 9);
      await donusYazildi(x, 9);
      let bekleyen = 9;
      const kabul = kararlar.reduce((n, k) => n + (k.serbest ?? 0), 0);
      for (const k of kararlar) {
        assert.equal(await gkkBekleyen(x), bekleyen);
        await t.fasonKarari(x, k);
        bekleyen -= (k.serbest ?? 0) + (k.red ?? 0);
      }
      assert.equal(await gkkBekleyen(x), 0);
      await sonAdim(x, kabul, 0.002);
    }
  });
  test('K6: dört döner dördü red, beş döner beşi kabul; yuvarlama küsuratı tek başına karar beklemez', async () => {
    await t.karantinaAc();
    const x = await hazir({ kontrol: 'karantina' });
    await gidis(x, 9);
    await donusYazildi(x, 4);
    await t.fasonKarari(x, { red: 4 });
    assert.equal(await gkkBekleyen(x), 0);
    await donusYazildi(x, 5);
    assert.equal(await gkkBekleyen(x), 5);
    await t.fasonKarari(x, { serbest: 5 });
    await sonAdim(x, 5, 0.001);
  });
  test('K6: dört döner ikisi red ikisi kabul, beş döner beşi kabul; yedisi sayılır', async () => {
    await t.karantinaAc();
    const x = await hazir({ kontrol: 'karantina' });
    await gidis(x, 9);
    await donusYazildi(x, 4);
    await t.fasonKarari(x, { serbest: 2 });
    await t.fasonKarari(x, { red: 2 });
    await donusYazildi(x, 5);
    await t.fasonKarari(x, { serbest: 5 });
    await sonAdim(x, 7, 0.001);
  });
  for (const [ilk, adet] of [[[{ red: 4 }], 5], [[{ serbest: 2 }, { red: 2 }], 7], [[{ red: 2 }, { serbest: 2 }], 7]] as [{ serbest?: number; red?: number }[], number][]) {
    test(`K6: kalan beş parça firmaya karardan sonra gider (${JSON.stringify(ilk)}); kabul edilen ${String(adet)} parça sayılır`, async () => {
      await t.karantinaAc();
      const x = await hazir({ kontrol: 'karantina' });
      await gidis(x, 4);
      await donusYazildi(x, 4);
      for (const k of ilk) await t.fasonKarari(x, k);
      assert.equal(await gkkBekleyen(x), 0);
      assert.equal(await gidis(x, 5), 0);
      await donusYazildi(x, 5);
      await t.fasonKarari(x, { serbest: 5 });
      await sonAdim(x, adet, 0.001);
    });
  }
  test('K6: 0,0127 kg parçada tek tek red; red ve bekleyen her karardan sonra doğru, kalanı sayılır', async () => {
    await t.karantinaAc();
    const x = await hazir({ kontrol: 'karantina', birAdet: '0.0127', stok: '0.115' });
    await gidis(x, 9);
    await donusYazildi(x, 9);
    for (let i = 1; i <= 5; i += 1) {
      await t.fasonKarari(x, { red: 1 });
      const oz = await t.tx((db) => fasonGkkOzeti(db, x.isEmriId));
      assert.deepEqual([oz.red, oz.bekleyenAdet], [i, 9 - i]);
    }
    await t.fasonKarari(x, { serbest: 4 });
    await sonAdim(x, 4, 0.001);
  });
  test('K6: yirmi parçanın on dokuzu tek tek red; biri bekler', async () => {
    await t.karantinaAc();
    const x = await isKur({ kontrol: 'karantina', birAdet: '0.0127', stok: '0.254', adet: 20 });
    await say(x.k.id, 20);
    await gidis(x, 20);
    for (const n of [10, 10]) await donusYazildi(x, n);
    for (let i = 1; i <= 19; i += 1) await t.fasonKarari(x, { red: 1 });
    assert.equal(await gkkBekleyen(x), 1);
  });
  for (const [birAdet, stok] of [['0.6667', '6.001'], ['0.0127', '0.115']] as const) for (const hurda of [0, 1]) test(
    `K6: ${birAdet} kg parçada son karar red${hurda === 0 ? '' : ', önceki adımda bir hurda'}; karantinada küsurat kalmaz, kapanış engellenmez`, async () => {
      await t.karantinaAc();
      const x = await isKur({ kontrol: 'karantina', birAdet, stok });
      await say(x.k.id, 9 - hurda, hurda);
      await gidis(x, 9 - hurda);
      await donusYazildi(x, 9 - hurda);
      for (const k of [{ red: 1 }, { serbest: 4 }, { red: 4 - hurda }]) await t.fasonKarari(x, k);
      assert.deepEqual((await stokOzeti(x)).filter((s) => s[2] === 'karar_bekliyor'), []);
      assert.equal((await t.tx((db) => kapanisFasonDurumlari(db, [x.k.id]))).get(x.k.id)?.durum, 'tamam');
      await sonAdim(x, 4, 0.001);
    });
  test('K6: red yazılırken önceki adım sürüyordu, sonra hurdayla bitti; dönecek parça kalmayınca artan küsurat kapanışı durdurmaz', async () => {
    await t.karantinaAc();
    const x = await isKur({ kontrol: 'karantina', birAdet: '0.6667', stok: '6.001' });
    await t.basla(x.k.id); await t.sayimYaz(x.k.id, 3);
    await gidis(x, 4);
    await donusYazildi(x, 4);
    await t.fasonKarari(x, { red: 4 });
    const durum = async () => (await t.tx((db) => kapanisFasonDurumlari(db, [x.k.id]))).get(x.k.id)?.durum;
    assert.deepEqual((await stokOzeti(x)).filter((s) => s[2] === 'karar_bekliyor').map((s) => s[3]), [0.001], 'küsurat sonraki dönüşü bekler');
    await t.sayimYaz(x.k.id, 5, 'hurda'); await t.bitir(x.k.id);
    assert.equal(await durum(), 'tamam');
  });
  const gkkBekleyen = async (x: FasonIsi): Promise<number> => {
    const c = await istek<{ fason: { fasonIsEmriId: number; bekleyenAdet: number | null }[] }>('yonetici', 'GET', '/kalite-merkezi/giris/bekleyenler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.fason.find((s) => s.fasonIsEmriId === x.isEmriId)?.bekleyenAdet ?? 0;
  };

  test('K7: firmadan firmaya aktarım 4+5; ikinci firmaya dokuz parça geçer', async () => {
    const sonFason = await t.firmaAc();
    const x = await hazir({ ...MUAYENELI, sonFason });
    await gidis(x, 9);
    for (const n of [4, 5]) {
      const c = await istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: x.isEmriId, saglamAdet: n, hurdaAdet: 0 });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    assert.deepEqual([await firmada(x), await firmada({ ...x, firma: sonFason })], [[], [[10, 3]]]);
  });
  test('K7: aktarımda bir hurda; sekiz parça ikinci firmaya eksiksiz geçer', async () => {
    const sonFason = await t.firmaAc();
    const x = await hazir({ ...MUAYENELI, sonFason });
    await gidis(x, 9);
    for (const [saglamAdet, hurdaAdet] of [[4, 1], [4, 0]]) {
      const c = await istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: x.isEmriId, saglamAdet, hurdaAdet });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    assert.deepEqual([await firmada(x), await firmada({ ...x, firma: sonFason })], [[], [[10, 2.667]]]);
  });
  test('K7: doğrudan sevk 4+5; ikinci firmaya dokuz parça geçer', async () => {
    const sonFason = await t.firmaAc();
    const x = await hazir({ sonFason });
    await gidis(x, 9);
    for (const n of [4, 5]) await donusYazildi(x, n, { fasonIsi: { isEmriId: x.isEmriId, dogrudanSevk: true } });
    assert.deepEqual([await firmada(x), await firmada({ ...x, firma: sonFason })], [[], [[20, 3]]]);
  });

  test('K8: parçalı gidişlerin sevkiyat teslimi ve geri alınması', async () => {
    const x = await hazir();
    for (const n of [4, 5]) await gidis(x, n);
    const isler = (await o().sahip.sorgu<{ id: number }>("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1 ORDER BY 1", [x.k.id])).map((s) => s.id);
    const durum = async (id: number, d: string) => {
      const c = await istek<{ mesaj?: string }>('yonetici', 'POST', `/sevkiyat/isler/${id}/durum`, { durum: d, tarih: (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g, not: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    const yerler = async () => (await stokOzeti(x)).map((s) => [s[0].slice(0, 3), s[3]]);
    for (const id of [...new Set(isler)].reverse()) await durum(id, 'tamamlandi');
    assert.deepEqual(await yerler(), [['FSN', 3]]);
    for (const id of new Set(isler)) await durum(id, 'havuzda');
    assert.deepEqual(await yerler(), [['YLD', 3]]);
    for (const id of new Set(isler)) await durum(id, 'tamamlandi');
    await donusYazildi(x, 4);
    await donusYazildi(x, 5);
    await kapat(x, 9);
  });

  test('K9: gidiş dokuzdan yediye, sonra sıfıra düzeltilir; firmada küsurat kalmaz', async () => {
    const x = await hazir();
    await gidis(x, 9);
    await duzelt(x, 0, 7);
    assert.deepEqual([await firmada(x), await t.istasyonda(x)], [[[10, 2.334]], [[10, 0.666]]]);
    await duzelt(x, 0, 0);
    assert.deepEqual([await firmada(x), await t.istasyonda(x)], [[], [[10, 3]]]);
    assert.equal(await gidis(x, 9), 0);
    await donusYazildi(x, 9);
    await kapat(x, 9);
  });
  test('K9: gidiş 5+4, ilki üçe düzeltilir, yedisi döner; sonra dört gider', async () => {
    const x = await hazir();
    for (const n of [5, 4]) await gidis(x, n);
    await duzelt(x, 0, 3);
    assert.deepEqual(await firmada(x), [[10, 2.334]]);
    await donusYazildi(x, 7);
    assert.deepEqual(await firmada(x), []);
    assert.equal(await gidis(x, 2), 0);
    await donusYazildi(x, 2);
    await kapat(x, 9);
  });
  test('K9: gidiş 5+4, ilki üçe ikincisi sıfıra', async () => {
    const x = await hazir();
    for (const n of [5, 4]) await gidis(x, n);
    await duzelt(x, 0, 3);
    await duzelt(x, 1, 0);
    assert.equal(await toplam(x.k.ham), 3);
    assert.ok(kg((await firmada(x))[0]![1]! - 1) <= 0.001, JSON.stringify(await firmada(x)));
    await donusYazildi(x, 3);
    assert.equal(await gidis(x, 6), 0);
    await donusYazildi(x, 6);
    await kapat(x, 9);
  });

  for (const elle of ['3', '1']) test(`K10: ${elle} kg elle verilmiş, gidiş 4+5, dönüş 4+5; elle verilenden fazlası çekilmez`, async () => {
    const x = await isKur(KESIR);
    await t.verildi(x.k, elle);
    await say(x.k.id, 9);
    assert.equal(await gidis(x, 4), 0);
    assert.equal(await gidis(x, 5), 0);
    assert.deepEqual([await firmada(x), await t.elleKalan(x)], [[[10, 3]], 0]);
    const hareket = (await t.gidisHareketleri(x)).map((h) => h.miktar);
    await donusYazildi(x, 4);
    await donusYazildi(x, 5);
    assert.deepEqual((await t.gidisHareketleri(x)).map((h) => h.miktar), hareket, 'dönüşte elle verilenden küsurat çevrilmez');
    await kapat(x, 9);
  });
  test('K10: düzeltmeden önce yazılmış iki gidiş, hepsi elle verilmiş; dönüş 4+5', async () => {
    const x = await isKur(KESIR);
    await t.verildi(x.k, '3');
    await say(x.k.id, 9);
    await t.eskiGidis(x, 4);
    await t.eskiGidis(x, 5);
    await donusYazildi(x, 4);
    await donusYazildi(x, 5);
    assert.equal(await t.elleKalan(x), 0);
    await kapat(x, 9);
  });

  // Eski kod her dönüşü ayrı yukarı yuvarlıyordu: tek tek sekiz dönüş 2,672 kg götürmüş, firmada 0,328 kg kalmıştır.
  test('K11: eski kodla takılmış iş; son parça döner, iş kapanır', async () => {
    const x = await hazir();
    await gidis(x, 9);
    for (let i = 0; i < 8; i += 1) await donusYazildi(x, 1);
    await o().sahip.sorgu(`UPDATE stok_bakiye b SET miktar = CASE WHEN k.firma_id IS NULL THEN 2.672 ELSE 0.328 END FROM stok_konum k WHERE k.id = b.konum_id AND b.malzeme_id = $1 AND b.miktar <> 0`, [x.k.ham]);
    await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = CASE WHEN miktar < 1 THEN 0.328 ELSE 2.672 END WHERE malzeme_id = $1', [x.k.ham]);
    await donusYazildi(x, 1);
    await kapat(x, 9);
  });
  test('K12: firmada gerçekten sekiz parçalık stok varken dokuz yazılırsa sorulur (4827); onaylanınca sekiz döner, dokuzuncu reddedilir', async () => {
    const x = await hazir();
    await gidis(x, 9);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 2.667 WHERE malzeme_id = $1 AND miktar = 3', [x.k.ham]);
    const soru = await donus(x, 9);
    assert.equal(soru.durum, 409);
    assert.match(JSON.stringify(soru.govde), /"islenecek":8,"fazla":0,"tasinmamis":1/);
    assert.equal(await donen(x), 0, 'onaysız hiçbir şey yazılmaz');
    assert.equal((await donus(x, 9, { fasonIsi: { isEmriId: x.isEmriId, tasinmamisOnayi: 1 } })).durum, 200);
    assert.equal(await donen(x), 8);
    assert.equal((await donus(x, 1)).durum, 400);
  });

  for (const [birAdet, stok] of [['0.0333', '0.3'], ['2.3456', '21.111'], ['0.0127', '0.115']] as const) test(`K14: ${birAdet} kg/parça; gidiş 5+4, dönüş tek tek`, async () => {
    const x = await hazir({ birAdet, stok });
    for (const n of [5, 4]) assert.equal(await gidis(x, n), 0);
    for (let i = 0; i < 9; i += 1) await donusYazildi(x, 1);
    await kapat(x, 9);
  });

  test('Fason adımında kesirli ikinci malzeme: dönüş 4+5, sarf 3 kg', async () => {
    const x = await isKur({ ...KESIR, ikinciOp: 20 });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET miktar = 0.3333 WHERE malzeme_no = $1', [x.k.ikinci]);
    await say(x.k.id, 9);
    await gidis(x, 9);
    await o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE kod LIKE '%KABUL' LIMIT 1) WHERE malzeme_id = $1", [x.k.ikinci]);
    const once = await toplam(x.k.ikinci);
    await donusYazildi(x, 4);
    await donusYazildi(x, 5);
    assert.equal(kg(once - await toplam(x.k.ikinci)), 3);
  });

  test('Sipariş 3 kg: dönüş 4+5 siparişi tam kapatır, fazla teslim sayılmaz', async () => {
    const x = await hazir();
    await gidis(x, 9);
    const siparisSatirId = await t.hizmetSiparisi(x.firma);
    await o().sahip.sorgu("UPDATE satin_alma_siparis_satiri SET miktar = 3, birim = 'kg' WHERE id = $1", [siparisSatirId]);
    for (const n of [4, 5]) await donusYazildi(x, n, { siparisSatirId });
    const gelen = await o().sahip.sorgu<{ m: number }>('SELECT sayilan_miktar::float8 AS m FROM stok_mal_kabul_satiri WHERE siparis_satir_id = $1 ORDER BY id', [siparisSatirId]);
    assert.deepEqual(gelen.map((s) => s.m), [1.334, 1.666]);
    await kapat(x, 9);
  });

  test('Üretim girişi tablosu: siparişi 3 kg olan işte dönüş 4+5 sipariş aşımına takılmaz', async () => {
    const x = await hazir();
    await gidis(x, 9);
    const satirId = await t.hizmetSiparisi(x.firma);
    await o().sahip.sorgu("UPDATE satin_alma_siparis_satiri SET miktar = 3, birim = 'kg', is_emri_id = $2 WHERE id = $1", [satirId, x.isEmriId]);
    for (const [eski, yeni] of [[0, 4], [4, 9]]) {
      const c = await istek<{ uyarilar: string[] }>('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', {
        onaylanan: [], operasyonlar: [{ isEmriId: x.isEmriId, saglam: { eski, yeni } }], operatorId: null, tarih: null, neden: null, hurdaNedeniId: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    const gelen = await o().sahip.sorgu<{ m: number }>('SELECT sayilan_miktar::float8 AS m FROM stok_mal_kabul_satiri WHERE siparis_satir_id = $1 ORDER BY id', [satirId]);
    assert.deepEqual(gelen.map((s) => s.m), [1.334, 1.666]);
    // Tablo hepsi dönünce adımı kendisi kapatır.
    assert.equal((await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [x.isEmriId]))!.d, 'tamam');
    assert.deepEqual(await firmada(x), []);
    await sonAdim(x, 9);
  });

  test('K5: firmada üç parça red olmuş; dönüş 4+5, altısı sağlam üçü red girer, altısı sayılır', async () => {
    await t.karantinaAc();
    for (const donusler of [[4, 5], [7, 2], [1, 8]]) {
      const x = await hazir();
      await gidis(x, 9);
      await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = 2 WHERE malzeme_id = $1 AND miktar = 3", [x.k.ham]);
      await o().sahip.sorgu(`INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris)
        SELECT malzeme_id, konum_id, statu_id, 'red', 1, now() FROM stok_bakiye WHERE malzeme_id = $1 AND miktar = 2`, [x.k.ham]);
      for (const n of donusler) await donusYazildi(x, n);
      assert.deepEqual((await stokOzeti(x)).filter((s) => s[2] === 'red').map((s) => s[3]).reduce((n, m) => kg(n + m), 0) <= 1, true);
      await kapat(x, 6, 0.001);
    }
  });

  test('Aynı firmada ana iş ve kolu: her işin son dönüşü yalnız kendi parçasını alır', async () => {
    const x = await hazir({ kontrol: 'rota' });
    const kol = await t.kolAyir(x.k.id, 2, 4);
    const y: FasonIsi = { ...x, isEmriId: await t.adimi(kol, 20) };
    assert.equal(await gidis(x, 5), 0);
    assert.equal(await gidis(y, 4), 0);
    const once = (await firmada(x))[0]![1]!;
    await donusYazildi(x, 2);
    await donusYazildi(x, 3);
    assert.ok(kg((await firmada(x))[0]![1]!) >= 1.333, JSON.stringify([once, await firmada(x)]));
    await donusYazildi(y, 1);
    await donusYazildi(y, 3);
    assert.deepEqual(await firmada(x), []);
  });

  test('Aynı anda iki dönüş (4 ve 5): ikisi de yazılır, toplam 3 kg', async () => {
    const x = await hazir();
    await gidis(x, 9);
    const siparisler = [await t.hizmetSiparisi(x.firma), await t.hizmetSiparisi(x.firma)];
    const c = await Promise.all([4, 5].map((n, i) => donus(x, n, { siparisSatirId: siparisler[i]! })));
    assert.deepEqual(c.map((y) => y.durum), [200, 200], JSON.stringify(c));
    assert.equal(await donen(x), 9);
    await kapat(x, 9);
  });
});
