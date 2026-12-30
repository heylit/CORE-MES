import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { yaristir } from './fason-adet-ortak.test.ts';
import { statuTasi } from './servis/uretim.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { devreyeStokHesabi } from './servis/devreye-alma.ts';

// 5057: dalların birleştiği adım fasonda. Her dalın parçası kendi istasyonundan firmaya gider, dönüşte birlikte tükenir ve ürün girer.
// Bir adette A dalı 5 kg, B dalı 2 kg; 9 adet. K numaraları kabul maddeleridir.
const ROTA: DalAdimi[] = [
  { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'B', oncul: [], ikinci: '2', ayriIstasyon: true }, { op: 30, oncul: [10, 20] },
];
const AYNI_KART: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '4' }, { op: 20, dal: 'B', oncul: [], ham: '1' }, { op: 30, oncul: [10, 20] }];

describe('5057 dalların birleştiği fason adımı (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_dalli_fason_birlesme');
  const { o, istek, say, gidis, gidisYaz, donus, donusYazildi, gidisDuzelt, firmada, istasyonda, tamamla, denkMi, dagit, adimi, verildi, toplam } = t;
  // B dalının istasyonu ayrıysa malzemesi de oradadır.
  const isKur = async (g: Parameters<typeof t.isKur>[0]): Promise<FasonIsi> => {
    const x = await t.isKur(g);
    const ist = (await o().sahip.tek<{ i: number }>('SELECT istasyon_id AS i FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.k.id]))!.i;
    const yer = await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT depo_id, 'EP-ISTB-' || $1::int, 'istasyon', $1::int FROM stok_konum k WHERE k.id = $2 AND k.istasyon_id <> $1::int RETURNING id", [ist, x.k.konum]);
    if (yer !== null) await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1', [x.k.ikinci, yer.id]);
    return x;
  };
  const bIle = (x: FasonIsi): FasonIsi => ({ ...x, k: { ...x.k, ham: x.k.ikinci } });
  const urunIle = async (x: FasonIsi): Promise<FasonIsi> => {
    const no = (await o().sahip.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1)', [x.isEmriId]))!.no;
    return { ...x, k: { ...x.k, ham: no } };
  };
  const firmadakiler = async (x: FasonIsi) => [await firmada(x), await firmada(bIle(x))];
  const kurSay = async (a = 9, b = 9, g: Parameters<typeof isKur>[0] = {}): Promise<FasonIsi> => {
    const x = await isKur({ adimlar: ROTA, fasonOp: 30, ...g });
    if (a > 0) await say(x.k.id, a, 0, 10);
    if (b > 0) await say(x.k.id, b, 0, 20);
    return x;
  };
  const urun = async (x: FasonIsi): Promise<number> => toplam((await urunIle(x)).k.ham);
  const kaliteler = async (malzemeId: number): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ q: string; m: number }>(
    'SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1 ORDER BY 1', [malzemeId])).map((s) => [s.q, s.m]));
  const bitti = async (x: FasonIsi, adet = 9): Promise<void> => {
    await denkMi(x.k); await denkMi(x.k, 0, x.k.ikinci);
    assert.deepEqual([await firmadakiler(x), await urun(x)], [[[], []], adet]);
  };
  const firmadaRed = (x: FasonIsi, malzemeId: number, miktar: string) => o().sahip.tx(async (db) => {
    const s = (await db.tek<{ id: number }>('SELECT b.id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.firma_id = $2 AND b.miktar > 0', [malzemeId, x.firma]))!.id;
    await db.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) SELECT malzeme_id, konum_id, parti_id, statu_id, 'red', $2, ilk_giris FROM stok_bakiye WHERE id = $1", [s, miktar]);
    await db.sorgu('UPDATE stok_bakiye SET miktar = miktar - $2 WHERE id = $1', [s, miktar]);
  });

  for (const kanal of ['ret', 'terminal'] as const) describe(kanal, () => {
    t.kanaliAyarla(kanal);
    for (const kontrol of ['rota', 'karantina', 'eski'] as const) test(`K1: 9 gider, iki dalın parçası da firmada; 9 döner, ürün girer (${kontrol})`, async () => {
      if (kontrol !== 'rota') await t.karantinaAc();
      const x = await kurSay(9, 9, { kontrol });
      assert.equal(await gidis(x, 9), 0);
      assert.deepEqual(await firmadakiler(x), [[[10, 45]], [[20, 18]]]);
      await donusYazildi(await urunIle(x), 9);
      await bitti(x);
      if (kontrol === 'rota') assert.equal(await tamamla(x), 200);
    });
    test('K2: parça parça gidiş (4, 5) ve dönüş (7, 2)', async () => {
      const x = await kurSay();
      await gidis(x, 4);
      assert.deepEqual(await firmadakiler(x), [[[10, 20]], [[20, 8]]]);
      await gidis(x, 5);
      const u = await urunIle(x);
      await donusYazildi(u, 7);
      assert.deepEqual([await firmadakiler(x), await urun(x)], [[[[10, 10]], [[20, 4]]], 7]);
      await donusYazildi(u, 2);
      await bitti(x);
    });
    test('K5: iki dal aynı karttan; hâller karışmaz', async () => {
      const x = await kurSay(9, 9, { adimlar: AYNI_KART });
      await gidis(x, 9);
      assert.deepEqual(await firmada(x), [[10, 36], [20, 9]]);
      const u = await urunIle(x);
      await donusYazildi(u, 5);
      assert.deepEqual(await firmada(x), [[10, 16], [20, 4]]);
      await donusYazildi(u, 4);
      await denkMi(x.k);
      assert.equal(await urun(x), 9);
    });
  });

  test('K3: bir dalın parçası eksikse gidiş yazılmaz, ileti eksik dalı ve gönderilebilecek adedi söyler; o kadarı gider', async () => {
    const x = await kurSay();
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 12 WHERE malzeme_id = $1 AND miktar > 0', [x.k.ikinci]);
    const c = await gidisYaz(x, 9);
    assert.equal(c.durum, 409);
    assert.match(c.govde.mesaj ?? '', /9 adet için her dalın parçası gerekir\. OP 20: stokta 6 adetlik parça var\. Gidiş yazılmadı; 6 adet gönderin/);
    assert.deepEqual(c.govde.ayrinti, { hazirAdet: 6 });
    assert.deepEqual([await firmadakiler(x), await istasyonda(x)], [[[], []], [[10, 45]]]);
    assert.equal(await gidis(x, 6), 0);
    assert.deepEqual([await firmadakiler(x), await istasyonda(x)], [[[[10, 30]], [[20, 12]]], [[10, 15]]]);
  });
  test('5444: bir dalın gitmemiş kırmızısı dönüş yerinde dururken ürün yalnız dönen parçalardan çıkar', async () => {
    await t.karantinaAc();
    const x = await kurSay(9, 9, { kontrol: 'karantina' });
    const satir = (await o().sahip.tek<{ p: number | null; h: number; k: number }>(
      "SELECT parti_id AS p, statu_id AS h, (SELECT id FROM stok_konum WHERE tur = 'karantina' AND aktif ORDER BY id LIMIT 1) AS k FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0", [x.k.ham]))!;
    await t.tx((db) => statuTasi(db, t.yonetici(), {
      malzemeId: x.k.ham, partiId: satir.p, kaynakKonumId: x.k.konum, hedefKonumId: satir.k, kaynakStatuId: satir.h, hedefStatuId: satir.h, kaynakKalite: 'serbest', hedefKalite: 'red', miktar: 15000n,
      aciklama: 'ORN', uretimEmriId: x.k.id }));
    assert.equal(await gidis(x, 6), 0);
    await donusYazildi(await urunIle(x), 6);
    assert.deepEqual([await kaliteler(x.k.ham), await kaliteler(x.k.ikinci), await kaliteler((await urunIle(x)).k.ham)], [{ red: 15 }, { serbest: 6 }, { karar_bekliyor: 6 }]);
  });
  test('5432: bir dalın eksiği kırmızı parçadansa da ret dalın iletisidir', async () => {
    const x = await kurSay();
    const satir = (await o().sahip.tek<{ p: number | null; h: number }>('SELECT parti_id AS p, statu_id AS h FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [x.k.ham]))!;
    await t.tx((db) => kaliteDegistir(db, t.yonetici(), {
      malzemeId: x.k.ham, konumId: x.k.konum, partiId: satir.p, statuId: satir.h, kaynak: 'serbest', hedef: 'red', miktar: 15000n, uretimEmriId: x.k.id, aciklama: 'ORN' }));
    const c = await gidisYaz(x, 9);
    assert.deepEqual([c.durum, c.govde.ayrinti], [409, { hazirAdet: 6 }]);
    assert.match(c.govde.mesaj ?? '', /9 adet için her dalın parçası gerekir\. OP 10: stokta 6 adetlik parça var/);
    assert.equal(await gidis(x, 6), 0);
  });
  test('4985: bitmiş işin artanı aynı istasyonda dururken birleştirmeye yalnız işin kendi parçası gider', async () => {
    const x = await isKur({ adimlar: ROTA, fasonOp: 30, stok: '75' });
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 30 WHERE malzeme_id = $1', [x.k.ikinci]);
    const e = (await o().sahip.tek<{ m: number; r: number; p: number }>('SELECT malzeme_no AS m, kaynak_rota_revizyonu_id AS r, proje_id AS p FROM uretim_emri WHERE id = $1', [x.k.id]))!;
    const adimlar = await o().sahip.sorgu<{ op: number; mk: number | null }>('SELECT op_no AS op, makine_id AS mk FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [x.k.id]);
    const biten = (await t.tx((db) => uretimEmriAc(db, t.kim('planlama'), {
      malzemeNo: e.m, adet: 9, teslim: null, kaynakRotaRevizyonId: e.r, projeId: e.p,
      isEmirleri: adimlar.map((a, i) => ({
        ...t.adim(i + 1, a.mk ?? adimlar[0]!.mk!), opNo: a.op, dal: ROTA[i]!.dal ?? null, adetCarpani: null, onculler: ROTA[i]!.oncul!.map((opNo) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null })),
      })),
    }))).uretimEmriId;
    for (const [op, m, miktar] of [[10, x.k.ham, '5'], [20, x.k.ikinci, '2']] as const) await o().sahip.sorgu(`INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar)
      SELECT id, $2, $3 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $4`, [biten, m, miktar, op]);
    for (const op of [10, 20]) { await say(biten, 9, 0, op); await say(x.k.id, 6, 0, op); }
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [biten]);
    assert.deepEqual(await istasyonda(x), [[10, 75]]);
    // İşin 6 adetlik parçasının 2 adetliği başka hâle geçer; o satırda kalanın 45 kg'ı bitmiş işin.
    const satir = (await o().sahip.tek<{ p: number | null; h: number }>('SELECT parti_id AS p, statu_id AS h FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [x.k.ham]))!;
    await t.tx((db) => statuTasi(db, t.yonetici(), {
      malzemeId: x.k.ham, partiId: satir.p, kaynakKonumId: x.k.konum, hedefKonumId: x.k.konum, kaynakStatuId: satir.h, hedefStatuId: x.k.statuler[1]!, miktar: 10000n, aciklama: 'ORN', uretimEmriId: x.k.id }));
    const c = await gidisYaz(x, 6);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.ayrinti, await firmadakiler(x)], [{ hazirAdet: 4 }, [[], []]]);
    assert.equal(await gidis(x, 4), 0);
    assert.deepEqual([await firmadakiler(x), await istasyonda(x)], [[[[10, 20]], [[20, 8]]], [[10, 45], [20, 10]]]);
  });
  test('K4: B dalı mamul başına 2 parça, 0,3333 kg/adet; artık kalmaz', async () => {
    const x = await isKur({ adimlar: [{ ...ROTA[0]!, ham: '0.3333' }, { ...ROTA[1]!, carpan: 2 }, ROTA[2]!], fasonOp: 30, stok: '3' });
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 18, 0, 20);
    await gidis(x, 4); await gidis(x, 5);
    assert.deepEqual(await firmadakiler(x), [[[10, 3]], [[20, 18]]]);
    const u = await urunIle(x);
    for (const n of [2, 4, 3]) await donusYazildi(u, n);
    await bitti(x);
  });
  test('K4: 3 parçaya 2 kg (kesirli birim), 30 mamul; 90 parça tek seferde ya da 40 + 50 gider, son parça da gider, artık kalmaz', async () => {
    const adimlar: DalAdimi[] = [{ ...ROTA[0]!, ham: '2', carpan: 3 }, { ...ROTA[1]!, ikinci: '1', carpan: 3, ayriIstasyon: false }, { op: 30, dal: 'C', carpan: 3, oncul: [10, 20] }, { op: 40, oncul: [30] }];
    for (const parcalar of [[90], [40, 50]]) {
      const x = await isKur({ adimlar, fasonOp: 30, adet: 30, stok: '60' });
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 30 WHERE malzeme_id = $1', [x.k.ikinci]);
      await say(x.k.id, 90, 0, 10); await say(x.k.id, 90, 0, 20);
      for (const n of parcalar) assert.equal(await gidis(x, n), 0);
      assert.deepEqual([await firmadakiler(x), await istasyonda(x)], [[[[10, 60]], [[20, 30]]], []]);
      const u = await urunIle(x);
      for (const n of [1, 7, 10, 10, 10, 10, 10, 10, 10, 10, 2]) await donusYazildi(u, n);
      assert.deepEqual([await firmadakiler(x), await toplam(x.k.ham), await toplam(x.k.ikinci), await urun(x)], [[[], []], 0, 0, 90]);
      assert.equal(await tamamla(x), 200);
    }
  });
  for (const elle of ['1', '6']) test(`K22: 3 parçaya 2 kg, hammaddenin ${elle} kg'ı elle verilmiş; 9 parçanın hepsi gider, döner`, async () => {
    const x = await isKur({ adimlar: [{ ...ROTA[0]!, ham: '2', carpan: 3 }, { ...ROTA[1]!, carpan: 3 }, ROTA[2]!], fasonOp: 30, adet: 3, stok: '6' });
    await verildi(x.k, elle);
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
    assert.deepEqual([await gidis(x, 1), await gidis(x, 2)], [0, 0]);
    assert.deepEqual(await firmada(x), [[10, 6]]);
    await donusYazildi(await urunIle(x), 3);
    assert.deepEqual([await firmadakiler(x), await toplam(x.k.ham), await urun(x)], [[[], []], 0, 3]);
  });
  test('Dalların hiçbirinde malzeme tanımlı değilse gidiş yazılmaz, ileti nedenini ve çareyi söyler; yalnız birinde varsa gider ve döner', async () => {
    const malzemesiz: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [] }, { op: 20, dal: 'B', oncul: [] }, { op: 30, oncul: [10, 20] }];
    const x = await kurSay(9, 9, { adimlar: malzemesiz });
    const c = await gidisYaz(x, 9);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /dalların hiçbirinde malzeme tanımlı değil.*Gidiş yazılmadı\. Reçetede malzemeyi dalın kendi adımına bağlayın/);
    assert.equal((await o().sahip.sorgu('SELECT 1 FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1', [x.isEmriId])).length, 0);
    const y = await kurSay(9, 9, { adimlar: [{ ...malzemesiz[0]!, ham: '5' }, malzemesiz[1]!, malzemesiz[2]!] });
    assert.equal(await gidis(y, 9), 0);
    assert.deepEqual(await firmada(y), [[10, 45]]);
    await donusYazildi(await urunIle(y), 9);
    assert.deepEqual([await firmada(y), await urun(y)], [[], 9]);
  });
  // Verilen adımlar emrin ürünü yerine aynı yeni yarı mamul kartını çıkarır.
  const ciktiKarti = async (x: FasonIsi, oplar: number[]): Promise<number> => {
    const kart = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT kimlik || '-ym', 'yarimamul', onek, sira_no + 5000, 'aktif', jsonb_set(kayit, '{id}', to_jsonb(kimlik || '-ym')), acan_kisi_id, guncelleyen_kisi_id
         FROM malzeme_katalog_karti WHERE no = $1 RETURNING no`, [x.k.ham]))!.no;
    await o().sahip.sorgu(`INSERT INTO recete_rota_adim_bagi (rota_revizyonu_id, malzeme_id, op_no, cikti_malzeme_id, guncelleyen_kisi_id)
      SELECT kaynak_rota_revizyonu_id, malzeme_no, op, $2, acan_id FROM uretim_emri, unnest($3::int[]) op WHERE id = $1`, [x.k.id, kart, oplar]);
    return kart;
  };
  test('K6: A dalı yarı mamul kartı çıkarır; firmaya o kart gider', async () => {
    const x = await isKur({ adimlar: ROTA, fasonOp: 30 });
    const kart = await ciktiKarti(x, [10]);
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
    await gidis(x, 9);
    assert.deepEqual(await firmada({ ...x, k: { ...x.k, ham: kart } }), [[null, 9]]);
    await donusYazildi(await urunIle(x), 9);
    await denkMi(x.k, 0, kart);
    await bitti(x);
  });
  test('K6: iki dal aynı yarı mamul kartını çıkarır; firmada adet başına ikisi durur, düzeltmede her istasyona kendi payı döner', async () => {
    const x = await isKur({ adimlar: ROTA, fasonOp: 30 });
    const kart = await ciktiKarti(x, [10, 20]);
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
    const yerler = async () => o().sahip.sorgu('SELECT konum_id AS k, sum(miktar)::float8 AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1 ORDER BY 1', [kart]);
    const once = await yerler();
    assert.equal(once.length, 2);
    await gidis(x, 9);
    assert.deepEqual(await firmada({ ...x, k: { ...x.k, ham: kart } }), [[null, 18]]);
    assert.equal((await gidisDuzelt(x, 0)).durum, 200);
    assert.deepEqual(await yerler(), once);
    await gidis(x, 9);
    const u = await urunIle(x);
    await donusYazildi(u, 5);
    assert.deepEqual(await firmada({ ...x, k: { ...x.k, ham: kart } }), [[null, 8]]);
    await donusYazildi(u, 4);
    await denkMi(x.k, 0, kart);
    await bitti(x);
  });
  test('5444: iki dal aynı yarı mamul kartını çıkarır, firmadaki parçanın 3 adedi şartlı; dönüşte her dal kendi parçasını harcar', async () => {
    const x = await isKur({ adimlar: ROTA, fasonOp: 30 });
    const kart = await ciktiKarti(x, [10, 20]);
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
    await gidis(x, 9);
    const satir = (await o().sahip.tek<{ p: number | null; k: number }>('SELECT b.parti_id AS p, b.konum_id AS k FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.firma_id = $2 AND b.miktar > 0', [kart, x.firma]))!;
    await t.tx((db) => kaliteDegistir(db, t.yonetici(), {
      malzemeId: kart, konumId: satir.k, partiId: satir.p, statuId: null, kaynak: 'serbest', hedef: 'sartli', miktar: 3000n, uretimEmriId: x.k.id, aciklama: 'ORN' }));
    await donusYazildi(await urunIle(x), 9);
    await denkMi(x.k, 0, kart);
    await bitti(x);
  });
  test('5444: iki dalın aynı kartından firmaya gitmemiş sağlam parça dönüş yerinde durursa kalır; ikinci dal dönenin şartlısını harcar', async () => {
    const x = await isKur({ adimlar: ROTA, fasonOp: 30 });
    const kart = await ciktiKarti(x, [10, 20]);
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
    await gidis(x, 4);
    // Gitmeyen 10 parçanın bir istasyondaki 5'i mal kabuldedir.
    await o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE kod LIKE '%KABUL' ORDER BY id LIMIT 1) WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0", [kart, x.k.konum]);
    const satir = (await o().sahip.tek<{ p: number | null; k: number }>('SELECT b.parti_id AS p, b.konum_id AS k FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.firma_id = $2 AND b.miktar > 0', [kart, x.firma]))!;
    await t.tx((db) => kaliteDegistir(db, t.yonetici(), {
      malzemeId: kart, konumId: satir.k, partiId: satir.p, statuId: null, kaynak: 'serbest', hedef: 'sartli', miktar: 3000n, uretimEmriId: x.k.id, aciklama: 'ORN' }));
    const once = await kaliteler(kart);
    assert.deepEqual(once, { sartli: 3, serbest: 15 });
    await donusYazildi(await urunIle(x), 4);
    assert.deepEqual(await kaliteler(kart), { serbest: 10 });
    assert.deepEqual(await firmada({ ...x, k: { ...x.k, ham: kart } }), []);
  });
  test('K7: üç dal', async () => {
    const x = await isKur({ adimlar: [...ROTA.slice(0, 2).map((a) => ({ ...a, ayriIstasyon: false })), { op: 25, dal: 'C', oncul: [], ikinci: '0.5' }, { op: 30, oncul: [10, 20, 25] }], fasonOp: 30 });
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 22.5 WHERE malzeme_id = $1', [x.k.ikinci]);
    for (const op of [10, 20, 25]) await say(x.k.id, 9, 0, op);
    await gidis(x, 9);
    assert.deepEqual(await firmadakiler(x), [[[10, 45]], [[20, 18], [25, 4.5]]]);
    await donusYazildi(await urunIle(x), 9);
    await bitti(x);
  });
  test('K8: gidiş 9\'dan 6\'ya düzeltilir, her dalın parçası çıktığı istasyona döner; sonra kalan yeniden gider', async () => {
    const x = await kurSay();
    const yerler = async () => o().sahip.sorgu('SELECT malzeme_id AS m, konum_id AS k, statu_id AS s, sum(miktar)::float8 AS n FROM stok_bakiye WHERE malzeme_id = ANY($1::int[]) AND miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3', [[x.k.ham, x.k.ikinci]]);
    const once = await yerler();
    await gidis(x, 9);
    assert.equal((await gidisDuzelt(x, 6)).durum, 200);
    assert.deepEqual(await firmadakiler(x), [[[10, 30]], [[20, 12]]]);
    assert.equal((await gidisDuzelt(x, 0)).durum, 200);
    assert.deepEqual(await yerler(), once);
    await gidis(x, 9);
    await donusYazildi(await urunIle(x), 9);
    await bitti(x);
  });
  test('K8: iki dal aynı karttan, kart üç lotta; gidiş iki kez düzeltilir, her hâl kendi miktarında kalır', async () => {
    const x = await isKur({ adimlar: AYNI_KART, fasonOp: 30 });
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [x.k.ham]);
    for (const m of ['10', '14', '21']) await t.lotKoy(x, m);
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
    assert.equal(await gidis(x, 9), 0);
    assert.deepEqual(await firmada(x), [[10, 36], [20, 9]]);
    assert.equal((await gidisDuzelt(x, 6)).durum, 200);
    assert.deepEqual([await firmada(x), await istasyonda(x)], [[[10, 24], [20, 6]], [[10, 12], [20, 3]]]);
    assert.equal((await gidisDuzelt(x, 2)).durum, 200);
    assert.deepEqual([await firmada(x), await istasyonda(x)], [[[10, 8], [20, 2]], [[10, 28], [20, 7]]]);
    assert.equal(await gidis(x, 7), 0);
    await donusYazildi(await urunIle(x), 9);
    await denkMi(x.k);
    assert.equal(await urun(x), 9);
  });
  test('K9: dönüşün GKK\'sında 2 red; ürün 7 serbest, 2 red', async () => {
    await t.karantinaAc();
    const x = await kurSay(9, 9, { kontrol: 'karantina' });
    await gidis(x, 9);
    await donusYazildi(await urunIle(x), 9);
    await t.fasonKarari(x, { serbest: 7, red: 2 });
    assert.deepEqual(await kaliteler((await urunIle(x)).k.ham), { red: 2, serbest: 7 });
    await bitti(x);
  });
  for (const elle of ['10', '45']) test(`K10: A dalının malzemesinden ${elle} kg elle verilmiş`, async () => {
    const x = await isKur({ adimlar: ROTA, fasonOp: 30 });
    await verildi(x.k, elle);
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
    assert.equal(await gidis(x, 9), 0);
    assert.deepEqual(await firmadakiler(x), [[[10, 45]], [[20, 18]]]);
    await donusYazildi(await urunIle(x), 9);
    await bitti(x);
  });
  for (const sayilan of [[], [10]]) test(`K11: ${sayilan.length === 0 ? 'sayılmadan' : 'OP 10 sayılıp'} dağıtılır; partiler ayrı gider, birbirinin parçasını almaz`, async () => {
    const x = await isKur({ adimlar: ROTA.map((a) => ({ ...a, ayriIstasyon: false })), fasonOp: 30 });
    for (const op of sayilan) await say(x.k.id, 9, 0, op);
    const partiler = await dagit(x.k.id, [5, 4]);
    for (const [i, id] of partiler.entries()) for (const op of [10, 20]) if (!(sayilan as number[]).includes(op)) await say(id, [5, 4][i]!, 0, op);
    for (const [i, id] of partiler.entries()) {
      const y = { ...x, isEmriId: await adimi(id, 30) };
      const n = [5, 4][i]!;
      assert.equal(await gidis(y, n), 0);
      assert.deepEqual(await firmadakiler(y), [[[10, 5 * n]], [[20, 2 * n]]]);
      await donusYazildi(await urunIle(y), n);
    }
    await bitti(x);
  });
  test('İlk parça onayı dalın kendi parçasını serbest bırakır; önce B dalı sayılmış iş de gider', async () => {
    const x = await kurSay(0, 9);
    assert.deepEqual(await kaliteler(x.k.ikinci), { serbest: 18 });
    await say(x.k.id, 9, 0, 10);
    assert.equal(await gidis(x, 9), 0);
  });
  test('K15: B dalında sayılmamış adet onaylı fazla olarak gider; dal sonradan sayılınca eksi kapanır', async () => {
    const x = await kurSay(9, 0);
    await t.basla(x.k.id, 20); await t.sayimYaz(x.k.id, 5);
    const c = await gidisYaz(x, 9, { engelOnayi: true });
    assert.deepEqual([c.durum, c.govde.tasinamayan], [200, 0], JSON.stringify(c.govde));
    assert.deepEqual(await firmadakiler(x), [[[10, 45]], [[20, 18]]]);
    await t.sayimYaz(x.k.id, 3); await t.bitir(x.k.id);
    await donusYazildi(await urunIle(x), 9);
    await bitti(x);
  });
  test('K18: sevkiyat teslim edilince iki parça da firmanın Fason konumuna geçer, geri alınınca Yolda konumuna döner', async () => {
    const x = await kurSay();
    await gidis(x, 5); await gidis(x, 4);
    const turler = async () => (await o().sahip.sorgu<{ t: string; m: number; n: number }>(
      'SELECT k.tur AS t, b.malzeme_id AS m, sum(b.miktar)::float8 AS n FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.firma_id = $1 AND b.miktar <> 0 GROUP BY 1, 2 ORDER BY 1, 2', [x.firma])).map((s) => [s.t, s.m, s.n]);
    const isler = await o().sahip.sorgu<{ id: number }>("SELECT DISTINCT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1 AND is_id IS NOT NULL ORDER BY 1", [x.k.id]);
    const bugun = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
    const durum = async (d: string) => { for (const i of isler) { const c = await istek('yonetici', 'POST', `/sevkiyat/isler/${i.id}/durum`, { durum: d, tarih: bugun, not: null }); assert.equal(c.durum, 200, JSON.stringify(c.govde)); } };
    const once = await turler();
    await durum('tamamlandi');
    assert.deepEqual(await turler(), [['fason', x.k.ham, 45], ['fason', x.k.ikinci, 18]]);
    await durum('havuzda');
    assert.deepEqual(await turler(), once);
    await donusYazildi(await urunIle(x), 9);
    await bitti(x);
  });
  test('K19: birleşme fasonunun ardında iç adım; ürün hâliyle döner, son adım sayılınca biter', async () => {
    const x = await isKur({ adimlar: [...ROTA, { op: 40, oncul: [30] }], fasonOp: 30 });
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
    await gidis(x, 9);
    const u = await urunIle(x);
    await donusYazildi(u, 9);
    await denkMi(x.k); await denkMi(x.k, 0, x.k.ikinci);
    assert.equal(await tamamla(x), 200);
    await t.istasyonaAl(u);
    await say(x.k.id, 9, 0, 40);
    await bitti(x);
  });
  test('K20: firmada A dalının 2 parçası red; 9 döner, 7 ürün girer, kalan iki adedin iki parçası da karantinada reddir', async () => {
    await t.karantinaAc();
    const x = await kurSay(9, 9, { kontrol: 'karantina' });
    await gidis(x, 9);
    await firmadaRed(x, x.k.ham, '10');
    const u = await urunIle(x);
    await donusYazildi(u, 5);
    assert.deepEqual([await urun(x), await firmadakiler(x)], [5, [[[10, 20]], [[20, 8]]]], 'sağlam olan önce döner');
    await donusYazildi(u, 4);
    assert.deepEqual([await urun(x), await firmadakiler(x)], [7, [[], []]]);
    assert.deepEqual([await kaliteler(x.k.ham), await kaliteler(x.k.ikinci)], [{ red: 10 }, { red: 4 }]);
    const oz = (await istek<{ bekleyenAdet: number; redDonen: number }>('yonetici', 'GET', `/kalite-merkezi/giris/fason/${x.isEmriId}/ozet`)).govde;
    assert.deepEqual([oz.bekleyenAdet, oz.redDonen], [7, 2]);
  });
  test('K20: red olan parça B dalındaysa da adet ürüne çevrilmez, A dalının parçası karantinada reddir', async () => {
    await t.karantinaAc();
    const x = await kurSay(9, 9, { kontrol: 'karantina' });
    await gidis(x, 9);
    await firmadaRed(x, x.k.ikinci, '4');
    await donusYazildi(await urunIle(x), 9);
    assert.deepEqual([await urun(x), await firmadakiler(x)], [7, [[], []]]);
    assert.deepEqual([await kaliteler(x.k.ham), await kaliteler(x.k.ikinci)], [{ red: 10 }, { red: 4 }]);
  });
  test('K22: parça taşımadan yazılmış eski gidişte iki dalın malzemesi de elle verilmişse dönüş ikisini de tamamlar', async () => {
    const x = await isKur({ adimlar: ROTA.map((a) => ({ ...a, ayriIstasyon: false })), fasonOp: 30 });
    await verildi(x.k, '45'); await verildi(bIle(x).k, '18');
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id, zaman) VALUES ($1, 'gidis', 9, $2, now())", [x.isEmriId, t.yonetici()]);
    await donusYazildi(await urunIle(x), 9);
    await bitti(x);
  });
  // 4827: birleştirmede girilen adet, işin açığı ve en az olan dalın firmadaki parçasıyla karşılaştırılır.
  type Fazlasi = { mesaj?: string; ayrinti?: { fasonFazlasi?: { firmada: number; islenecek: number; fazla: number; tasinmamis: number }[] } };
  const donusSor = async (x: FasonIsi, adet: number, onay: { fazlaBildirimi?: number; tasinmamisOnayi?: number }): Promise<void> => {
    const u = await urunIle(x);
    const once = [await firmadakiler(x), await urun(x)];
    const ilk = await donus(u, adet);
    const { ayrinti } = ilk.govde as Fazlasi;
    assert.equal(ilk.durum, 409, JSON.stringify(ilk.govde));
    assert.deepEqual(ayrinti?.fasonFazlasi?.map((f) => [f.firmada, f.islenecek, f.fazla, f.tasinmamis]),
      [[9, adet - (onay.fazlaBildirimi ?? 0) - (onay.tasinmamisOnayi ?? 0), onay.fazlaBildirimi ?? 0, onay.tasinmamisOnayi ?? 0]]);
    assert.deepEqual([await firmadakiler(x), await urun(x)], once, 'onaysız istek stok yazmaz');
    const son = await donus(u, adet, { fasonIsi: { isEmriId: x.isEmriId, ...onay } });
    assert.equal(son.durum, 200, JSON.stringify(son.govde));
  };
  test('4827: iki dalın 9 adedi firmada, 11 girilir; 2 fazla sorulur, onaylanınca 9 ürün girer, firmada artık kalmaz', async () => {
    const x = await kurSay();
    await gidis(x, 9);
    await donusSor(x, 11, { fazlaBildirimi: 2 });
    await bitti(x);
  });
  test('4827: iki dalın malzemesi elle verilmiş eski gidişte 11 girilir; elle verilenden yalnız 9 adetlik parça tamamlanır', async () => {
    const x = await isKur({ adimlar: ROTA.map((a) => ({ ...a, ayriIstasyon: false })), fasonOp: 30 });
    for (const [no, fazladan] of [[x.k.ham, 10], [x.k.ikinci, 4]]) await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + $2 WHERE malzeme_id = $1 AND miktar > 0', [no, fazladan]);
    await verildi(x.k, '55'); await verildi(bIle(x).k, '22');
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id, zaman) VALUES ($1, 'gidis', 9, $2, now())", [x.isEmriId, t.yonetici()]);
    await donusSor(x, 11, { fazlaBildirimi: 2 });
    assert.deepEqual([await firmadakiler(x), await urun(x)], [[[], []], 9]);
  });
  test('4827: bir dalın 2 adetlik parçası firmada görünmüyor; 9 girilir, o dalın yettiği 7 işlenir, 2 adet işin açığında kalır', async () => {
    const x = await kurSay();
    await gidis(x, 9);
    await o().sahip.sorgu('UPDATE stok_bakiye b SET miktar = b.miktar - 4 FROM stok_konum k WHERE k.id = b.konum_id AND k.firma_id = $2 AND b.malzeme_id = $1 AND b.miktar > 4', [x.k.ikinci, x.firma]);
    await donusSor(x, 9, { tasinmamisOnayi: 2 });
    assert.deepEqual([await firmadakiler(x), await urun(x)], [[[[10, 10]], []], 7]);
  });
  test('K27: tam giden gidiş "eksik gönderim" sayılmaz; bir dalın parçası taşınmamış eski gidiş sayılır', async () => {
    const eksik = async (): Promise<number> => (await istek<{ fasonEksikGonderimi: number }>('yonetici', 'GET', '/stok/is-kutusu')).govde.fasonEksikGonderimi;
    const x = await kurSay();
    const bas = await eksik();
    assert.equal(typeof bas, 'number');
    await gidis(x, 5); await gidis(x, 4);
    assert.equal(await eksik(), bas);
    const y = await kurSay();
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id, zaman) VALUES ($1, 'gidis', 9, $2, now())", [y.isEmriId, t.yonetici()]);
    assert.equal(await eksik(), bas + 2, 'iki dalın parçası ayrı ayrı eksik');
  });
  test('K27, K28: fasona gidecek adet en az dalınkidir; satır her dalın parçasının yerini ayrı yazar, çarpanlı dal birleşen adetle', async () => {
    const satir = async (x: FasonIsi) => (await istek<{ satirlar: { anahtar: string; miktar: string | null; nereden: string | null }[] }>('yonetici', 'GET', '/stok/isler')).govde.satirlar
      .find((s) => s.anahtar === `fasona:${String(x.isEmriId)}`);
    const x = await isKur({ adimlar: ROTA, fasonOp: 30 });
    await say(x.k.id, 9, 0, 10);
    await t.basla(x.k.id, 20); await t.sayimYaz(x.k.id, 5);
    const ilk = await satir(x);
    assert.equal(ilk?.miktar, '6');
    assert.match(ilk.nereden ?? '', /^OP 10: EP-IST-\d+ 9 · OP 20: EP-ISTB-\d+ 6$/);
    await t.sayimYaz(x.k.id, 3); await t.bitir(x.k.id);
    const son = await satir(x);
    assert.equal(son?.miktar, '9');
    assert.match(son.nereden ?? '', /^OP 10: EP-IST-\d+ 9 · OP 20: EP-ISTB-\d+ 9$/);
    const c = await isKur({ adimlar: [ROTA[0]!, { ...ROTA[1]!, carpan: 2 }, ROTA[2]!], fasonOp: 30, stok: '45' });
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 36 WHERE malzeme_id = $1', [c.k.ikinci]);
    await say(c.k.id, 9, 0, 10); await say(c.k.id, 18, 0, 20);
    assert.match((await satir(c))?.nereden ?? '', /^OP 10: EP-IST-\d+ 9 · OP 20: EP-ISTB-\d+ 9$/);
    const kesirli = await isKur({ adimlar: [{ ...ROTA[0]!, ham: '2', carpan: 3 }, { ...ROTA[1]!, carpan: 3 }, { op: 30, dal: 'C', carpan: 3, oncul: [10, 20] }, { op: 40, oncul: [30] }], fasonOp: 30, adet: 3, stok: '6' });
    await say(kesirli.k.id, 9, 0, 10); await say(kesirli.k.id, 9, 0, 20);
    assert.match((await satir(kesirli))?.nereden ?? '', /^OP 10: EP-IST-\d+ 9 · OP 20: EP-ISTB-\d+ 9$/);
  });
  test('K26: devreye almada fasonun önündeki parça dalının istasyonuna yazılır; stoktan düşmemiş gidiş dal başına uyarılır', async () => {
    const x = await kurSay();
    const hesap = (net: number) => o().vt.okumaTx((db) => devreyeStokHesabi(db, {
      uretimEmriId: x.k.id, acilma: '2026-12-01T00:00:00Z', oncekiEmirler: [], girdiler: [], bitmis: null,
      secim: { kapanan: new Map(), girdiler: new Map(), onler: new Map([[`${String(x.isEmriId)}:10`, 9], [`${String(x.isEmriId)}:20`, 9]]), kapananBitmis: 0, bitmis: null, oncekiDusulmeyen: new Map() },
      onler: [{ isEmriId: x.isEmriId, oncekiOpNo: 20, fason: true, istasyonId: null, fark: 9, sonrakiIsEmriId: null, gidisler: net === 0 ? [] : [{ id: 1_000_000, net }] }],
    }));
    const adlar = await o().sahip.sorgu<{ op: number; ist: number; ad: string }>('SELECT a.op_no AS op, a.istasyon_id AS ist, i.ad FROM uretim_emirleri_is_emri a JOIN istasyon i ON i.id = a.istasyon_id WHERE a.uretim_emri_id = $1 ORDER BY 1', [x.k.id]);
    assert.equal(new Set(adlar.map((a) => a.ist)).size, 2);
    assert.deepEqual((await hesap(0)).onler.map((s) => [s.oncekiOpNo, s.istasyonId, s.konum, s.miktar, s.engel, s.uyarilar.length]),
      [[10, adlar[0]!.ist, adlar[0]!.ad, '45', null, 1], [20, adlar[1]!.ist, adlar[1]!.ad, '18', null, 1]]);
    for (const s of (await hesap(9)).onler) assert.match(s.uyarilar.join(' '), /Fason gidişinin 9 parçası stoktan düşmemiş/);
  });
  test('Açılmış işin B dalına sonradan eklenen adım: iki dalın parçası yine gider, döner, artık kalmaz', async () => {
    const x = await kurSay(9, 9, { adimlar: ROTA.map((a) => ({ ...a, ayriIstasyon: false })) });
    const a = (await o().sahip.tek<{ makine: number; tip: number }>('SELECT makine_id AS makine, operasyon_tipi_id AS tip FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [x.k.id]))!;
    const c = await istek('planlama', 'POST', `/adimli-emirler/${x.k.id}/ek-adim`, {
      surum: await t.surum(x.k.id), oncekiOpNo: 20, opNo: 25, tur: 'ek', ad: 'Ek adım', operasyonTipiId: a.tip, kaynak: { tur: 'makine', id: a.makine }, ayarSuresiDk: '1', birimSureDk: '1', terminGun: null,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await say(x.k.id, 9, 0, 25);
    assert.equal(await gidis(x, 9), 0);
    assert.deepEqual(await firmadakiler(x), [[[10, 45]], [[20, 18]]]);
    await donusYazildi(await urunIle(x), 9);
    await bitti(x);
  });
  test('K22: parça taşımadan yazılmış eski gidişin dönüşü reddedilir, stok değişmez; düzeltilip yeniden gönderilince döner', async () => {
    const x = await kurSay();
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id, zaman) VALUES ($1, 'gidis', 9, $2, now())", [x.isEmriId, t.yonetici()]);
    const u = await urunIle(x);
    const c = await donus(u, 9);
    assert.equal(c.durum, 400);
    assert.match(c.govde.mesaj ?? '', /firmada bu işin parçası yok/);
    assert.deepEqual([await firmadakiler(x), await istasyonda(x), await urun(x)], [[[], []], [[10, 45]], 0]);
    assert.equal((await gidisDuzelt(x, 0)).durum, 200);
    await gidis(x, 9);
    await donusYazildi(u, 9);
    await bitti(x);
  });
  test('K3: B dalından 6 sayılmışken 6 gider; kalan 3 sayılınca 3 daha gider, iş artıksız biter', async () => {
    const x = await kurSay(9, 0);
    await t.basla(x.k.id, 20); await t.sayimYaz(x.k.id, 5);
    assert.equal((await gidisYaz(x, 7)).durum, 409);
    assert.equal(await gidis(x, 6), 0);
    await t.sayimYaz(x.k.id, 3); await t.bitir(x.k.id);
    assert.equal(await gidis(x, 3), 0);
    await donusYazildi(await urunIle(x), 9);
    await bitti(x);
  });
  test('K9: dönüşte 1 hasarlı; iki dalın birer parçası firmadan hurdaya düşer', async () => {
    await t.karantinaAc();
    const x = await kurSay(9, 9, { kontrol: 'eski', fasonEk: { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 } });
    await gidis(x, 9);
    await t.muayeneOnayla(x, 9, 0);
    const u = await urunIle(x);
    await donusYazildi(u, 8, { fasonIsi: { isEmriId: x.isEmriId, hasarAdet: 1 } });
    await bitti(x, 8);
    const hurda = await o().sahip.sorgu<{ m: number; n: number }>("SELECT malzeme_id AS m, sum(miktar)::float8 AS n FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'cikis' AND cikis_nedeni = 'fire' GROUP BY 1 ORDER BY 1", [x.k.id]);
    assert.deepEqual(hurda.map((h) => [h.m, h.n]), [[x.k.ham, 5], [x.k.ikinci, 2]]);
  });
  test('K12: aynı karttan iki iş; birinin gidişi ötekinin parçasını almaz', async () => {
    const x = await kurSay(), y = await kurSay();
    // İkinci işin parçaları birincinin kartlarına ve istasyonlarına taşınır: iki iş aynı yerde aynı kartla durur.
    const parca = (z: FasonIsi) => o().sahip.sorgu<{ m: number; k: number; s: number }>('SELECT malzeme_id AS m, konum_id AS k, statu_id AS s FROM stok_bakiye WHERE malzeme_id = ANY($1::int[]) AND miktar <> 0 ORDER BY malzeme_id', [[z.k.ham, z.k.ikinci]]);
    const [px, py] = [await parca(x), await parca(y)];
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez');
    for (const [i, b] of py.entries()) {
      const a = px[i]!;
      const n = i === 0 ? 45 : 18;
      await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [b.m]);
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + $4 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [a.m, a.k, a.s, n]);
      await o().sahip.sorgu('UPDATE stok_hareketi SET malzeme_id = $2, hedef_statu_id = $3, kaynak_konum_id = $4, hedef_konum_id = $4 WHERE malzeme_id = $1', [b.m, a.m, a.s, a.k]);
      await o().sahip.sorgu('UPDATE stok_rezerve SET malzeme_id = $2, statu_id = $3 WHERE malzeme_id = $1', [b.m, a.m, a.s]);
    }
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez');
    assert.equal(await gidis(x, 9), 0);
    assert.deepEqual([await firmadakiler(x), await toplam(x.k.ham), await toplam(x.k.ikinci)], [[[[10, 45]], [[20, 18]]], 90, 36]);
    // Birincinin eksiği ikincinin parçasından tamamlanmaz.
    const c = await gidisYaz(x, 1, { engelOnayi: true });
    assert.notDeepEqual([c.durum, await toplam(x.k.ham)], [200, 85]);
    assert.deepEqual(await o().sahip.sorgu<{ e: number }>('SELECT uretim_emri_id AS e FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND miktar = 45', [x.k.ham, y.k.id]).then((r) => r.length), 1);
  });
  test('K13: aynı anda iki gidiş ve iki dönüş; toplam 9, artık yok', async () => {
    const x = await kurSay();
    const g = await yaristir(() => [gidisYaz(x, 5), gidisYaz(x, 4)]);
    assert.deepEqual(g.map((c) => [c.durum, c.govde.tasinamayan]), [[200, 0], [200, 0]]);
    assert.deepEqual(await firmadakiler(x), [[[10, 45]], [[20, 18]]]);
    const u = await urunIle(x);
    const ilkSiparis = await t.hizmetSiparisi(x.firma);
    const ikinciSiparis = await t.isKur({}).then((y) => t.hizmetSiparisi(y.firma));
    assert.deepEqual((await Promise.all([donus(u, 4, { siparisSatirId: ilkSiparis }), donus(u, 5, { siparisSatirId: ikinciSiparis })])).map((c) => c.durum), [200, 200]);
    await bitti(x);
  });
  test('K21: parçaları firmadaki iş iptal edilemez (tek öncüllü fasondaki gibi); iki parça da firmada görünür', async () => {
    const x = await kurSay();
    await gidis(x, 9);
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/iptal`, { surum: await t.surum(x.k.id) });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.deepEqual(await firmadakiler(x), [[[10, 45]], [[20, 18]]]);
  });

  // A dalının sonu da fasondadır (OP 15), ardından birleştirme fasonu gelir.
  const IKI_FASON: DalAdimi[] = [{ op: 5, dal: 'B', oncul: [], ikinci: '2' }, { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 15, dal: 'A', oncul: [10] }, { op: 30, oncul: [5, 15] }];
  const ikiFasonlu = async (g: Parameters<typeof t.isKur>[0] = {}): Promise<{ once: FasonIsi; sonra: FasonIsi }> => {
    const once = await t.isKur({ adimlar: IKI_FASON, fasonOp: 15, ...g });
    const firma = await t.firmaAc();
    const isEmriId = await adimi(once.k.id, 30);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 5 WHERE id = $1', [isEmriId, firma]);
    await say(once.k.id, 9, 0, 5); await say(once.k.id, 9, 0, 10);
    assert.equal(await gidis(once, 9), 0);
    return { once, sonra: { ...once, firma, isEmriId } };
  };
  test('K16: önceki adımı fason olan dalın parçası mal kabulden gider', async () => {
    const { once, sonra } = await ikiFasonlu();
    await donusYazildi(once, 9);
    assert.equal(await tamamla(once), 200);
    assert.equal(await gidis(sonra, 9), 0);
    assert.deepEqual(await firmadakiler(sonra), [[[15, 45]], [[5, 18]]]);
    await donusYazildi(await urunIle(sonra), 9);
    await bitti(sonra);
  });
  test('V1: birleştirmeye giren fasondan firmadan firmaya aktarım reddedilir, stok değişmez', async () => {
    const { once } = await ikiFasonlu({ kontrol: 'eski', fasonEk: { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 } });
    const c = await istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: once.isEmriId, saglamAdet: 9, hurdaAdet: 0 });
    assert.deepEqual([c.durum, c.govde.mesaj], [409, 'Dalların birleştiği fason adımında parça firmadan firmaya aktarılmaz; öteki dalın parçası geride kalırdı. Parçayı mal kabulden alın, sonraki firmaya fason gidişiyle gönderin.']);
    assert.deepEqual(await firmada(once), [[10, 45]]);
  });
  test('V1: birleştirmeye giren fasonun dönüşünde doğrudan sevk istenirse reddedilir, ileti çareyi söyler; doğrudan sevksiz dönüp gidişle gönderilir', async () => {
    const { once, sonra } = await ikiFasonlu();
    const c = await donus(once, 9, { fasonIsi: { isEmriId: once.isEmriId, dogrudanSevk: true } });
    assert.deepEqual([c.durum, c.govde.mesaj], [409, 'Dalların birleştiği fason adımında doğrudan sevk yazılmaz; öteki dalın parçası geride kalırdı. Dönüşü doğrudan sevk seçmeden yazıp adımı tamamlayın; sonra bütün dalların parçasını sonraki firmaya fason gidişiyle gönderin.']);
    assert.deepEqual([await firmada(once), await firmada(sonra), await urun(once)], [[[10, 45]], [], 0]);
    await donusYazildi(once, 9);
    assert.equal(await tamamla(once), 200);
    assert.equal(await gidis(sonra, 9), 0);
    await donusYazildi(await urunIle(sonra), 9);
    await bitti(sonra);
  });
  test('4000 sürer: dal içindeki tek öncüllü fasonda eksik parçayla gidiş yazılır, taşınamayan adet uyarıya çıkar', async () => {
    const x = await t.isKur({ adimlar: IKI_FASON, fasonOp: 15 });
    await say(x.k.id, 9, 0, 10);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 30 WHERE malzeme_id = $1 AND miktar > 0', [x.k.ham]);
    assert.equal(await gidis(x, 9), 3);
    assert.deepEqual(await firmada(x), [[10, 30]]);
  });
});
