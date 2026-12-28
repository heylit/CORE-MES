import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// 5398: uygunsuz malzemeden yapılmış parçanın gittiği yollar: üst iş, ikinci iş, fason, depo, sayım. U numaraları kabul satırlarıdır. Gösterim [serbest, bekleyen, kırmızı].
describe('5398: uygunsuz malzemeden yapılmış parçanın yolları (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = uygunsuzlukKarariOrtami('kirmizi_zincir');
  const { ac, alindi, basla, bekler, bitir, ekle, emirAc, fasonFirma, fasondanDondu, gonder, ilkParca, isEmriNo, istek, kapat, kapatmayiDene, kart, kisi, kismiFason, lotNo, makineEkle, malKabul, o, olur, op10, op30, say, sil, sorulan, tx, yeniFreze, yer } = t;
  const TAMIR = 'Tamir (müşteri onaylı)';
  let sira = 0;
  const kimlik = (): string => `orn-kz-${String(++sira)}`;
  const kalite = async (parti: number): Promise<number[]> => {
    const l = await o().vt.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1', [parti]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => l.find((x) => x.q === q)?.m ?? 0);
  };
  const hazir = async (adet = 20, g: Parameters<typeof emirAc>[1] = {}): Promise<Emir> => { const e = await emirAc(adet, { adimlar: 2, ...g }); await op10(e, adet); await alindi(await gonder(e, adet), adet); return e; };
  const is = async (adet = 20, g: Parameters<typeof emirAc>[1] = {}): Promise<Emir> => { await yeniFreze(); const e = await hazir(adet, g); await basla(e.id); return e; };
  const urunu = (e: { id: number; parti: number }): Promise<number> => ekle('SELECT max(id)::int AS id FROM stok_parti WHERE uretim_emri_id = $1 AND id <> $2', [e.id, e.parti]);
  const soru = async (k: string): Promise<unknown[]> => (await sorulan(k)).map((p) => [p.partiId, p.redMiktar, p.onerilen]);
  const adetle = async (k: string, mrb: string, adetler: Record<number, number>): Promise<string> =>
    kapat(k, mrb, (await sorulan(k)).map((p) => ({ partiId: p.partiId, miktar: String(adetler[p.partiId] ?? 0) })));
  // Önceki denemenin boşta duran serbest ürününü çıkarır: ayırma ve üst işin sayımı ürünün bütün stokuna bakar.
  const urunuBosalt = async (e: Emir): Promise<void> => {
    const l = await o().vt.sorgu<{ m: number; k: number; p: number; n: string }>(
      `SELECT b.malzeme_id::int AS m, b.konum_id::int AS k, b.parti_id::int AS p, b.miktar::text AS n FROM stok_bakiye b JOIN uretim_emri u ON u.malzeme_no = b.malzeme_id WHERE u.id = $1 AND b.kalite_durumu = 'serbest' AND b.miktar > 0`, [e.id]);
    for (const x of l) await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.m, konumId: x.k, partiId: x.p, miktar: x.n, cikisNedeni: 'fire', aciklama: 'ORN' }));
  };
  // Verilen işin ürününü frezede işleyen iş; `beslenen` ise ürünü bekler.
  const ustIs = async (alt: Emir, adet: number, beslenen = false): Promise<Emir> => {
    const urun = await ekle('SELECT malzeme_no AS id FROM uretim_emri WHERE id = $1', [alt.id]), mamul = await kart('mamul'), planlamaci = await kisi('planlama_proje');
    const rota = await ekle(`INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mamul, planlamaci.id]);
    const [makine, projeId, tip] = [await makineEkle(yer.freze.id), await ekle('SELECT min(id) AS id FROM projeler_proje'), await ekle("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KE-TIP'")];
    const { uretimEmriId: id } = await tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mamul, adet, teslim: null, kaynakRotaRevizyonId: rota,
      isEmirleri: [{ sira: 1, opNo: 10, ad: 'Adım 10', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, bilesenler: [{ malzemeNo: urun, miktar: '1' }], ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [] }],
    }));
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) SELECT id, $2, NULL FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ON CONFLICT DO NOTHING', [id, yer.freze.konum]);
    if (beslenen) await o().sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.1' WHERE id = $1", [alt.id, id]);
    return { id, ist: yer.freze, parti: 0 };
  };

  // OP 20 taşınan parçaya uygunsuz yan malzeme katar, OP 30 ondan ürünü yapar: malzeme, parça, ürün.
  const ucBasamak = async (a: string, op20: (e: Emir, adet: number) => Promise<unknown> = (e, n) => say(e.id, n), arada: (e: Emir) => Promise<unknown> = async () => undefined) => {
    await yeniFreze();
    const e = await emirAc(20, { op20Ham: true });
    await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id);
    const yan = await malKabul({ ...e, ist: yer.freze }, '40');
    await ac(a, yan);
    await op20(e, 5);
    await arada(e);
    await op30(e.id, 3);
    return { e, yan, urun: await urunu(e) };
  };
  test('U14: iki basamak sonraki ürün de sorulur; bırakılmayanı ürünün kendi uygunsuzluğu bulur', async () => {
    const a = kimlik(), b = kimlik(), { e, yan, urun } = await ucBasamak(a);
    assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[35, 0, 2], [0, 0, 3]]);
    assert.deepEqual(new Set(await soru(a)), new Set([[yan, '35', undefined], [e.parti, '2', ''], [urun, '3', '']]));
    await adetle(a, TAMIR, { [yan]: 35, [e.parti]: 2, [urun]: 1 });
    assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[37, 0, 0], [1, 0, 2]]);
    await ac(b, urun);
    assert.deepEqual(await soru(b), [[urun, '3', '']], 'kalan 2 ile yeni alınan 1');
  });

  test('U41: ara parçası reddedilmiş ürün bırakılmaz; ret ürün sayıldıktan sonra da gelse', async () => {
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-ilk-parca-bitirme', '"gec"', $1)`, [(await kisi('yonetici')).id]);
    for (const once of [true, false]) {
      const a = kimlik(), { e, yan, urun } = await ucBasamak(a, bekler, once ? (x) => ilkParca(x, 'ret') : undefined);
      if (!once) await ilkParca(e, 'ret', await isEmriNo(e.id, 20));
      assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[35, 0, 2], [0, 0, 3]]);
      assert.deepEqual(await soru(a), [[yan, '35', undefined]]);
      await adetle(a, TAMIR, { [yan]: 35 });
      assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[35, 0, 2], [0, 0, 3]]);
    }
  });

  test('U22: bırakılan ürün onu bekleyen üst işe ayrılır, eksiğinden fazlası serbest kalır; bırakılmayan ayrılmaz', async () => {
    for (const [adet, ayrilan] of [[0, null], [3, '3.000'], [7, '5.000']] as const) {
      const e = await is(), a = kimlik(), ust = await ustIs(e, 5, true);
      if (adet === 0) await urunuBosalt(e);
      const rezerve = async (): Promise<string | null> => (await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_rezerve WHERE uretim_emri_id = $1', [ust.id]))!.m;
      await ac(a, e.parti);
      await say(e.id, 7);
      assert.equal(await rezerve(), null);
      await adetle(a, TAMIR, { [e.parti]: 33, [await urunu(e)]: adet });
      assert.equal(await rezerve(), ayrilan);
    }
  });

  test('U12c: iki uygunsuzluğun parçasına ilk parça onayı verilse de ikincisi kapanmadan bırakılmaz', async () => {
    await yeniFreze();
    const e = await emirAc(20, { op20Ham: true }), a = kimlik(), c = kimlik();
    await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id);
    const yan = await malKabul({ ...e, ist: yer.freze }, '40');
    await ac(a, e.parti); await ac(c, yan);
    await bekler(e, 5);
    await ilkParca(e, 'onay');
    assert.deepEqual(await kalite(e.parti), [0, 0, 40]);
    await adetle(a, TAMIR, { [e.parti]: 35 });
    assert.deepEqual(await kalite(e.parti), [35, 0, 5]);
    await adetle(c, TAMIR, { [yan]: 35, [e.parti]: 5 });
    assert.deepEqual(await kalite(e.parti), [40, 0, 0]);
  });

  test('U18: hurdaya çıkan kırmızı ürün sorulmaz', async () => {
    const e = await is(), a = kimlik();
    await ac(a, e.parti);
    await say(e.id, 5);
    const urun = await urunu(e);
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: await ekle('SELECT malzeme_id AS id FROM stok_parti WHERE id = $1', [urun]), miktar: '2', konumId: yer.freze.konum, partiId: urun, cikisNedeni: 'fire', kaliteDurumu: 'red', aciklama: 'ORN hurda' }));
    assert.deepEqual(await soru(a), [[e.parti, '35', undefined], [urun, '3', '']]);
  });

  test('U19, U26: aynı malzemeden iki iş iki ayrı satırdır; pencere açıkken yapılan ürün yeniden sorulur', async () => {
    const e = await is(), a = kimlik(), f = await hazir(20, { ist: e.ist, parti: e.parti });
    await ac(a, e.parti);
    await say(e.id, 5);
    const urun = await urunu(e), eski = (await sorulan(a)).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar }));
    assert.deepEqual(eski.map((p) => p.partiId), [e.parti, urun]);
    await bitir(e.id); await basla(f.id); await say(f.id, 4);
    const ikinci = await urunu(f);
    const c = await kapatmayiDene(a, TAMIR, eski);
    assert.equal(c.durum, 409);
    assert.deepEqual(c.govde.ayrinti?.karantinaPartileri?.map((p) => [p.partiId, p.redMiktar]), [[e.parti, '31'], [urun, '5'], [ikinci, '4']]);
    assert.deepEqual([await kalite(e.parti), await kalite(urun), await kalite(ikinci)], [[0, 0, 31], [0, 0, 5], [0, 0, 4]]);
  });

  test('U20: malzemenin hepsi ürüne gittiyse yalnız ürün sorulur', async () => {
    const e = await is(40), a = kimlik();
    await ac(a, e.parti);
    await say(e.id, 40);
    const urun = await urunu(e);
    assert.deepEqual(await soru(a), [[urun, '40', '']]);
    await adetle(a, TAMIR, { [urun]: 40 });
    assert.deepEqual(await kalite(urun), [40, 0, 0]);
  });

  test('U24: fasondan dönen kırmızı parça malzemenin satırında sorulur', async () => {
    await yeniFreze();
    const e = await emirAc(20), a = kimlik(), firma = await fasonFirma();
    await op10(e, 20); await alindi(await gonder(e, 20), 20);
    const kol = await kismiFason(e.id, 5, firma);
    await ac(a, e.parti);
    await olur(fasondanDondu(kol, 5));
    assert.deepEqual(await soru(a), [[e.parti, '40', undefined]], 'fasondan kendi lotuna döner, ayrı satır açmaz');
    await adetle(a, TAMIR, { [e.parti]: 40 });
    assert.deepEqual(await kalite(e.parti), [40, 0, 0]);
  });

  test('U25: malzemenin kaydı silindiyse ürünün kendi uygunsuzluğu bırakabilir', async () => {
    const e = await is(), a = kimlik(), b = kimlik();
    await ac(a, e.parti);
    await say(e.id, 5);
    const urun = await urunu(e);
    await sil(a);
    assert.deepEqual(await kalite(urun), [0, 0, 5]);
    await ac(b, urun);
    assert.deepEqual((await sorulan(b)).map((p) => [p.redMiktar, p.onerilen, p.notlar]), [['5', '', ['5 adet silinmiş bir uygunsuzluğun malzemesinden yapıldı.']]]);
    await adetle(b, TAMIR, { [urun]: 5 });
    assert.deepEqual(await kalite(urun), [5, 0, 0]);
  });

  test('U31: kırmızı ürünün yoldaki teslime ayrılmış bölümü bırakılmaz, söylenir', async () => {
    const e = await is(), a = kimlik();
    await ac(a, e.parti);
    await say(e.id, 5);
    const urun = await urunu(e);
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, durum, kalite_durumu)
       SELECT $1, $1, b.malzeme_id, 2, b.parti_id, b.konum_id, (SELECT id FROM stok_konum WHERE id <> b.konum_id AND aktif ORDER BY id LIMIT 1), $2, 'yolda', 'red' FROM stok_bakiye b WHERE b.parti_id = $3 AND b.miktar > 0`,
      ['TS-ORN-1', (await kisi('yonetici')).id, urun]);
    assert.deepEqual(await soru(a), [[e.parti, '35', undefined], [urun, '3', '']]);
    assert.match(await adetle(a, TAMIR, { [e.parti]: 35, [urun]: 3 }), new RegExp(`Lot ${await lotNo(urun)}: yoldaki teslime ayrılmış 2 red parça bırakılamadı`));
    assert.deepEqual(await kalite(urun), [3, 0, 2]);
  });

  test('U36: parça başına iki birim malzeme alan ürün ve azaltılması', async () => {
    await yeniFreze();
    const e = await emirAc(10, { birim: '2' }), a = kimlik();
    await ac(a, e.parti);
    await basla(e.id); await say(e.id, 5);
    assert.deepEqual(await soru(a), [[e.parti, '40', undefined]]);
  });

  // Kırmızı lotta sayım 2 fazla bulur.
  const ikiFazla = async (e: Emir): Promise<void> => {
    const satir = (await o().vt.tek<{ m: number; k: number; s: number }>("SELECT malzeme_id::int AS m, konum_id::int AS k, statu_id::int AS s FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0", [e.parti]))!;
    await olur(istek('yonetici', 'POST', '/stok/sayim', { konumId: satir.k, satirlar: [{ malzemeId: satir.m, partiId: e.parti, statuId: satir.s, kaliteDurumu: 'red', beklenenMiktar: '40', sayilanMiktar: '42' }] }));
    const fark = await ekle("SELECT id FROM stok_sayim_farki WHERE durum = 'bekliyor'");
    await olur(istek('yonetici', 'POST', `/stok/sayim-farklari/${String(fark)}/onayla`, { surum: 1 }));
  };
  test('U33: malzemede sayımda bulunan fazlanın ürünü uygunsuzluğunkiyle çıkar', async () => {
    const e = await is(40), a = kimlik();
    await ac(a, e.parti);
    await ikiFazla(e);
    await say(e.id, 40);
    const urun = await urunu(e);
    assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[0, 0, 2], [0, 0, 40]]);
    const s = await soru(a);
    assert.deepEqual(s.map((x) => (x as unknown[])[0]), [e.parti, urun]);
    await adetle(a, TAMIR, { [e.parti]: 2, [urun]: 40 });
    assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[2, 0, 0], [40, 0, 0]]);
  });

  test('sayılmış kırmızı "Hurda" yüzünden kalıyorsa sayımda bulunan fazla da tek başına çıkmaz (5385)', async () => {
    const e = await is(40), a = kimlik(), b = kimlik();
    await ac(a, e.parti); await ac(b, e.parti);
    await ikiFazla(e);
    await kapat(b, 'Hurda');
    assert.deepEqual(await sorulan(a), []);
    await kapat(a, TAMIR);
    assert.deepEqual(await kalite(e.parti), [0, 0, 42]);
  });

  test('U21: ürünün işlenmemiş reddi eski kapanıştan sonra da bırakılmaz; hurdaya çıkmış reddi hesaba girmez', async () => {
    for (const [cikan, kalan] of [[0, 3], [2, 3], [5, 3], [6, 2]] as const) {
      const e = await is(), a = kimlik(), b = kimlik();
      await ac(a, e.parti);
      await say(e.id, 3);
      await bekler(e, 5);
      const urun = await urunu(e);
      await ilkParca(e, 'ret');
      await adetle(a, TAMIR, { [e.parti]: 32 });
      assert.deepEqual(await kalite(urun), [0, 0, 8]);
      if (cikan > 0) await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: await ekle('SELECT malzeme_id AS id FROM stok_parti WHERE id = $1', [urun]), miktar: String(cikan), konumId: yer.freze.konum, partiId: urun, cikisNedeni: 'fire', kaliteDurumu: 'red', aciklama: 'ORN hurda' }));
      await ac(b, urun);
      assert.deepEqual(await soru(b), [[urun, String(kalan), '']]);
      await adetle(b, TAMIR, { [urun]: kalan });
      assert.deepEqual(await kalite(urun), [kalan, 0, 8 - cikan - kalan]);
    }
  });

  test('U21: malzemesi ayrılmadan önce reddedilip hurdaya çıkan parça, sonraki reddi düşürmez', async () => {
    const e = await is(), a = kimlik(), b = kimlik();
    await bekler(e, 4);
    const urun = await urunu(e), malzemeId = await ekle('SELECT malzeme_id AS id FROM stok_parti WHERE id = $1', [urun]);
    await ilkParca(e, 'ret');
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId, miktar: '3', konumId: yer.freze.konum, partiId: urun, cikisNedeni: 'fire', kaliteDurumu: 'red', aciklama: 'ORN' }));
    await ac(a, e.parti);
    await say(e.id, 2);
    await bekler(e, 6);
    await ilkParca(e, 'ret');
    assert.deepEqual(await kalite(urun), [0, 0, 9]);
    await adetle(a, TAMIR, { [e.parti]: 28, [urun]: 2 });
    assert.deepEqual(await kalite(urun), [2, 0, 7]);
    await ac(b, urun);
    await kapat(b, TAMIR, (await sorulan(b)).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })));
    assert.deepEqual(await kalite(urun), [2, 0, 7], 'reddedilen 7 kırmızı kalır');
  });

  test('U45: sağlam sayım azaltılınca kararını bekleyen ürün serbestken alınmış olanın yerine serbest kalmaz; ret de onu bulur', async () => {
    for (const karar of [null, 'onay', 'ret'] as const) {
      const e = await is(), a = kimlik(), b = kimlik();
      await say(e.id, 5);
      const urun = await urunu(e);
      await ac(b, urun);
      await ac(a, e.parti);
      await bekler(e, 2);
      await say(e.id, -1);
      if (karar !== null) await ilkParca(e, karar);
      const birak = async (k: string): Promise<unknown> => kapat(k, TAMIR, (await sorulan(k)).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })));
      await birak(b);
      assert.deepEqual(await kalite(urun), karar === null ? [4, 1, 1] : karar === 'onay' ? [5, 0, 1] : [4, 0, 2], 'malzemesinin kaydı açıkken onun ürünü kırmızıdır, bekleyen önce ondan sayılır');
      await birak(a);
      assert.deepEqual(await kalite(urun), karar === null ? [4, 2, 0] : karar === 'onay' ? [6, 0, 0] : [4, 0, 2]);
    }
  });

  test('U46: uygunsuzluktayken sağlam sayım azaltılınca ilk parça kararı bekleyenlerin hepsine işler; uygunsuzluk açık, kapanmış ya da başka işin lotunda olsun', async () => {
    const baska = await is();
    await bekler(baska, 2);
    await ac(kimlik(), await urunu(baska));
    for (const once of ['karar', 'kapanış'] as const) for (const karar of ['onay', 'ret'] as const) {
      const e = await is(), k = kimlik();
      await bekler(e, 4);
      await say(e.id, 2);
      const urun = await urunu(e);
      await ac(k, urun);
      await say(e.id, -2);
      assert.deepEqual(await kalite(urun), [0, 0, 4]);
      const birak = async (): Promise<unknown> => kapat(k, TAMIR, (await sorulan(k)).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })));
      if (once === 'kapanış') await birak();
      const { uyari } = await ilkParca(e, karar);
      if (once === 'karar') await birak();
      assert.doesNotMatch(uyari ?? '', /bulunamadı/);
      assert.deepEqual(await kalite(urun), karar === 'onay' ? [4, 0, 0] : [0, 0, 4], `önce ${once}, ${karar}`);
    }
  });
});
