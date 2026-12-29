import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Emir, kararEksisiOrtami } from './karar-eksisi-ortak.test.ts';
import { adimCiktisiCozucusuKaydet } from './servis.ts';
import { hareketYaz } from './sorgular.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';

// 5481: işin bir kısmı fasondayken içeride kalan kısım payından fazla sayılmışsa, dönen parça yine kendisiyle çevrilir; fazla sayımın örttüğü
// lotsuz parça dönenin yerine geçmez. OP 20'nin 2 parçası fasona ayrılır, 4'ü frezede kalır. Veriler uydurmadır (ORN-).
type Satir = [yer: string, hal: number | null, kalite: string, lot: 'lotlu' | 'lotsuz', miktar: number];

describe('fason dönüşü, işin içerideki kısmı fazla sayılmışken (gerçek PostgreSQL)', { timeout: 400_000 }, () => {
  const t = kararEksisiOrtami('stok_fason_donus_fazla_sayim');
  const { yer, statu, o, istek, olur, emirAc, op10, gonder, alindi, basla, say, kismiFason, fasonaGonder, fasonFirma, fasondanDondu, dondu, girisKarari, denge, isEmriNo, kart } = t;
  // Dönüşün girdiği yerler; frezedeki fazla sayımın eksisi ayrı ölçülür.
  const donusYeri = async (): Promise<Satir[]> => (await o().vt.sorgu<{ y: string; s: number | null; q: string; l: boolean; m: number }>(
    `SELECT k.tur AS y, b.statu_id::int AS s, b.kalite_durumu AS q, b.parti_id IS NOT NULL AS l, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = $1 AND k.tur IN ('karantina', 'kabul') AND b.miktar <> 0 GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`, [yer.hm]))
    .map((x) => [x.y, [...statu].find(([, id]) => id === x.s)?.[0] ?? null, x.q, x.l ? 'lotlu' : 'lotsuz', x.m]);
  const frezeEksisi = async (): Promise<number> => (await o().vt.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND parti_id IS NULL', [yer.hm, yer.freze.konum, statu.get(10)]))!.m;
  // lotsuz: hammaddesi yolda sayıldığı için parçanın lotu yoktur.
  const kur = async (g: { adet?: number; lotsuz?: true; gitsin?: false; op20Ham?: true } = {}): Promise<{ e: Emir; kol: number }> => {
    await t.yeniFreze();
    const adet = g.adet ?? 6;
    const e = await emirAc(adet, { ...(g.lotsuz === true ? { hamYeri: yer.depo } : {}), ...(g.op20Ham === true ? { op20Ham: true } : {}) });
    await op10(e, adet);
    if (g.lotsuz !== true) await alindi(await gonder(e, adet), adet);
    const kol = await kismiFason(e.id, 2, await fasonFirma(), g.gitsin);
    await basla(e.id);
    return { e, kol };
  };
  const iceridekiniSay = async (e: Emir, fazla: number): Promise<void> => { await say(e.id, 4); if (fazla > 0) await say(e.id, fazla); };
  const kabuleDonsun = async (kol: number): Promise<void> => { await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET donus_kontrolu = 'adet_hasar' WHERE id = $1", [await isEmriNo(kol, 20)]); };

  for (const once of [true, false]) test(`fazla sayım ${once ? 'gidişten önce' : 'parça firmadayken'}: dönen iki parça lotuyla OP 20 hâline geçer, karar ikisini serbest bırakır`, async () => {
    const { e, kol } = await kur({ gitsin: false });
    if (once) await iceridekiniSay(e, 1);
    await fasonaGonder(kol, 2);
    if (!once) await iceridekiniSay(e, 1);
    await dondu(kol, 2);
    assert.deepEqual([await donusYeri(), await frezeEksisi()], [[['karantina', 20, 'karar_bekliyor', 'lotlu', 2]], -1]);
    await girisKarari(kol, { serbest: 2 });
    assert.deepEqual(await donusYeri(), [['kabul', 20, 'serbest', 'lotlu', 2]]);
    await denge();
  });
  test('fazla sayım dönenden çok (3), dönüş iki kez birer: her biri kendi lotuyla çevrilir; biri reddedilir', async () => {
    const { e, kol } = await kur();
    await iceridekiniSay(e, 3);
    for (const n of [1, 2]) {
      await dondu(kol, 1);
      assert.deepEqual(await donusYeri(), [['karantina', 20, 'karar_bekliyor', 'lotlu', n]]);
    }
    await girisKarari(kol, { serbest: 1, red: 1 });
    assert.deepEqual([await donusYeri(), await frezeEksisi()], [[['kabul', 20, 'serbest', 'lotlu', 1], ['karantina', 20, 'red', 'lotlu', 1]], -3]);
    await denge();
  });
  test('biri şartlı kabul edilir: şartlı parça da lotuyla OP 20 hâlindedir', async () => {
    const { e, kol } = await kur();
    await iceridekiniSay(e, 1);
    await dondu(kol, 2);
    await girisKarari(kol, { serbest: 1, sartli: 1 });
    assert.deepEqual(await donusYeri(), [['kabul', 20, 'sartli', 'lotlu', 1], ['kabul', 20, 'serbest', 'lotlu', 1]]);
    await denge();
  });
  test('ikisi de reddedilir: kırmızı parçaların hepsi OP 20 hâlindedir, karar bekleyen kalmaz', async () => {
    const { e, kol } = await kur();
    await iceridekiniSay(e, 1);
    await dondu(kol, 2);
    await girisKarari(kol, { red: 2 });
    assert.deepEqual(await donusYeri(), [['karantina', 20, 'red', 'lotlu', 2]]);
    await denge();
  });
  test('iki kısmi fason: biri dönüp karar alır, öteki parça parça döner; hiçbiri OP 10 hâlinde kalmaz', async () => {
    const { e, kol } = await kur({ adet: 8 });
    const ikinci = await kismiFason(e.id, 2, await fasonFirma());
    await iceridekiniSay(e, 3);
    await dondu(ikinci, 2);
    await girisKarari(ikinci, { serbest: 2 });
    for (const n of [1, 2]) {
      await dondu(kol, 1);
      assert.deepEqual(await donusYeri(), [['kabul', 20, 'serbest', 'lotlu', 2], ['karantina', 20, 'karar_bekliyor', 'lotlu', n]]);
    }
    await denge();
  });
  test('fazla sayım dönüşten ve karardan sonra azaltılır: hiçbir yerde eksi ve lotsuz parça kalmaz', async () => {
    const { e, kol } = await kur();
    await iceridekiniSay(e, 1);
    await dondu(kol, 2);
    await girisKarari(kol, { serbest: 2 });
    await say(e.id, -1);
    assert.deepEqual([await donusYeri(), await frezeEksisi()], [[['kabul', 20, 'serbest', 'lotlu', 2]], 0]);
    assert.deepEqual(await o().vt.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL AND miktar <> 0', [yer.hm]), []);
    await denge();
  });
  test('lotsuz parça: karantinada yalnız dönenler durur', async () => {
    const { e, kol } = await kur({ lotsuz: true });
    await iceridekiniSay(e, 1);
    await dondu(kol, 2);
    assert.deepEqual(await donusYeri(), [['karantina', 20, 'karar_bekliyor', 'lotsuz', 2]]);
    await denge();
  });
  test('fasonun çıktı kartı varken sarf dönen parçadan düşer, eksi doğmaz', async () => {
    const ym = await kart('hammadde');
    const { e, kol } = await kur();
    await iceridekiniSay(e, 1);
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.uretimEmriId === kol && g.opNo === 20 ? ym : null));
    try {
      await olur(fasondanDondu(kol, 2, ym));
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
    assert.deepEqual(await donusYeri(), []);
    assert.deepEqual(await o().vt.sorgu("SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1", [ym]), [{ q: 'karar_bekliyor', m: 2 }]);
    await denge();
  });
  const kabulKonumu = () => t.ekle("SELECT id FROM stok_konum WHERE tur = 'kabul' AND aktif ORDER BY id LIMIT 1");
  // Lotsuz satırdan başka işin onaylı eksisi: yerdeki parça o kadar az görünür.
  const eksiYaz = async (konumId: number, statuId: number | null, uretimEmriId: number, miktar: number): Promise<void> => t.tx(async (db) => {
    const ortak = { malzemeId: yer.hm, partiId: null };
    await hareketYaz(db, hareket({ ...ortak, tur: 'cikis', cikisNedeni: 'uretime_sarf', aciklama: 'ORN', partiSecimi: null, miktar: String(miktar), kisiId: t.kisiler.get('yonetici')!, uretimEmriId,
      kaynakKonumId: konumId, kaynakStatuId: statuId, kaynakKaliteDurumu: 'serbest', onayliEksi: true }));
    await bakiyeDegistir(db, { ...ortak, konumId, statuId, kaliteDurumu: 'serbest', fark: BigInt(miktar) * -1000n });
  });
  // Dönen lotsuz parça kabulde başka işin eksisinin altında kalır, bakiyede görünmez; dönenin kendisi olduğu için çevrilir.
  for (const eksi of [1, 3]) for (const parcalar of [[2], [1, 1]]) test(`kontrolsüz dönüş (${parcalar.join(' + ')}), kabulde başka işin ${String(eksi)} eksisi: dönen lotsuz parçalar çevrilir, eksi yerinde kalır`, async () => {
    const { e, kol } = await kur({ lotsuz: true });
    const y = await emirAc(4, { hamYeri: yer.depo });
    await iceridekiniSay(e, 1);
    await kabuleDonsun(kol);
    await eksiYaz(await kabulKonumu(), statu.get(10)!, y.id, eksi);
    for (const n of parcalar) await dondu(kol, n);
    assert.deepEqual(await donusYeri(), [['kabul', 10, 'serbest', 'lotsuz', -eksi], ['kabul', 20, 'serbest', 'lotsuz', 2]]);
    await denge();
  });
  test('fason adımının yan malzemesi dönen parça değildir: kabulde bir kısmını başka işin eksisi örterken sorulan yerlerden bir kez düşer', async () => {
    const { kol } = await kur({ op20Ham: true });
    const y = await emirAc(4);
    await kabuleDonsun(kol);
    const konumId = await kabulKonumu();
    const ham = { malzemeId: yer.hm, partiId: null, statuId: null, kaliteDurumu: 'serbest' as const };
    await t.tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'transfer', malzemeId: yer.hm, partiId: null, partiSecimi: null, miktar: '2', kisiId: t.kisiler.get('yonetici')!, uretimEmriId: kol, aciklama: 'ORN',
        kaynakKonumId: yer.depo.konum, kaynakKaliteDurumu: 'serbest', hedefKonumId: konumId, hedefKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { ...ham, konumId: yer.depo.konum, fark: -2000n });
      await bakiyeDegistir(db, { ...ham, konumId, fark: 2000n });
    });
    await eksiYaz(konumId, null, y.id, 1);
    const hamToplami = async (): Promise<number> => (await o().vt.tek<{ m: number }>('SELECT sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL', [yer.hm]))!.m;
    const once = await hamToplami();
    const c = await fasondanDondu(kol, 2);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    type Yer = { konumId: number; partiId: number | null; kaliteDurumu: string; miktar: string };
    const [m] = (c.govde as unknown as { ayrinti: { fasonMalzemesi: { malzemeler: { malzemeId: number; gereken: string; eksik: string; satirlar: Yer[] }[] }[] } }).ayrinti.fasonMalzemesi[0]!.malzemeler;
    assert.deepEqual([m!.gereken, m!.eksik], ['2', '0']);
    const satirlar = m!.satirlar.map((x) => ({ konumId: x.konumId, partiId: x.partiId, kaliteDurumu: x.kaliteDurumu, miktar: x.miktar }));
    await olur(fasondanDondu(kol, 2, yer.hm, [{ malzemeId: m!.malzemeId, karar: 'dussun', satirlar }]));
    assert.deepEqual((await donusYeri()).filter((x) => x[1] !== null), [['kabul', 20, 'serbest', 'lotlu', 2]]);
    assert.equal(await hamToplami(), once - 2);
    await denge();
  });
  for (const fazla of [0, 1]) test(`kontrolsüz dönüş, dönenin birinin ayırması kaldırılmış, fazla sayım ${String(fazla)}: dönüş yazılmaz, olmayan parçayla tamamlanmaz`, async () => {
    const { e, kol } = await kur();
    await iceridekiniSay(e, fazla);
    await kabuleDonsun(kol);
    const y = fazla === 0 ? await emirAc(4, { ist: e.ist, parti: e.parti }) : null;
    await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: kol, miktar: '1', neden: 'ORN' }));
    if (y !== null) await olur(istek('yonetici', 'POST', '/stok/rezerve-et', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: y.id, miktar: '1' }));
    const c = await fasondanDondu(kol, 2);
    assert.equal(c.durum, 400);
    assert.match(c.govde.mesaj ?? '', /; 1 eksik\. /);
    assert.deepEqual(await donusYeri(), []);
    await denge();
  });
  test('dönenin biri lotlu biri lotsuz, birinin ayırması kaldırılmış: dönüş yazılmaz, görünen lotsuz parça iki kez sayılmaz', async () => {
    const { e, kol } = await kur({ lotsuz: true });
    await kabuleDonsun(kol);
    const konumId = await t.ekle('SELECT b.konum_id AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.firma_id IS NOT NULL AND b.miktar > 0', [yer.hm]);
    // Firmadaki iki lotsuz parçanın biri lotuyla yeniden yazılır.
    const [satir, h] = [{ malzemeId: yer.hm, konumId, statuId: statu.get(10)!, kaliteDurumu: 'serbest' as const }, { malzemeId: yer.hm, miktar: '1', kisiId: t.kisiler.get('yonetici')!, aciklama: 'ORN' }];
    await t.tx(async (db) => {
      await hareketYaz(db, hareket({ ...h, tur: 'cikis', cikisNedeni: 'diger', uretimEmriId: kol, partiId: null, partiSecimi: null, kaynakKonumId: konumId, kaynakStatuId: satir.statuId, kaynakKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { ...satir, partiId: null, fark: -1000n });
      await hareketYaz(db, hareket({ ...h, tur: 'giris', girisKaynagi: 'mal_kabul', partiId: e.parti, partiSecimi: 'giris', hedefKonumId: konumId, hedefStatuId: satir.statuId, hedefKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { ...satir, partiId: e.parti, fark: 1000n });
    });
    await iceridekiniSay(e, 1);
    await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: kol, miktar: '1', neden: 'ORN' }));
    const c = await fasondanDondu(kol, 2);
    assert.equal(c.durum, 400);
    assert.match(c.govde.mesaj ?? '', /; 1 eksik\. /);
    assert.deepEqual(await donusYeri(), []);
    await denge();
  });
});
