import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { payTemizliginiDurdur } from '#cekirdek/test-pay.ts';
import { istasyonLotKarari } from './disari.ts';
import { binde } from './kurallar.ts';
import { payKiyasla } from './pay-acilis-kurallar.ts';
import { payAilesi } from './servis/pay.ts';
import { ekrandakiPaylar } from './servis/pay-acilis.ts';
import { malzemeninButunPaylari } from './sorgular/pay/sorgular.ts';
import { hataliLotOrtami, kaliteOrtami, type Karar } from './hatali-lot-ortak.test.ts';

// 5247 ile 5349: kararı bekleyen hatalı parça kendi lotunda durur ve hatalının işinindir (kol); kaliteye giderken, kararın bir kısmı verilirken ve
// yerine konurken sahibi değişmez. Satır: kimin, istasyon harfi, lot eki, çıktığı adım, kalite, kaç.
describe('5247 kararı bekleyen hatalı parça kimin (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const ortam = hataliLotOrtami('stok_pay_hatali');
  const { basla, bitir, bugunku, ekle, eskiKayitYap, hatali, istek, karar, kayitIptal, kaynakYaz, kisi, kur, o, say, tamam, tasi } = ortam;
  const { al, karantinaAlani, kaliteIstasyonu, kaliteye } = kaliteOrtami(ortam);
  before(() => payTemizliginiDurdur(o().sahip));

  // On parça OP 10'dan geçti, OP 20'de sayilan kadarı sağlam, lotReddi kadarı reddedildi, hataliAdet kadarı hatalı.
  async function hataliIs(g: { sayilan?: number; lotReddi?: number; hataliAdet?: number } = {}) {
    await kaliteIstasyonu();
    await karantinaAlani(1);
    const x = await kur({ statulu: true, adim: 3 });
    await basla(x.e, x.lot.id);
    await say(x.e, 10, x.lot.id);
    await bitir(x.e);
    await tasi(x, x.lot, 10, x.ist[0]!, x.ist[1]!, x.statu(10));
    await basla(x.e, x.lot.id);
    if (g.sayilan !== 0) await say(x.e, g.sayilan ?? 3, x.lot.id);
    if (g.lotReddi !== undefined) {
      const adet = String(g.lotReddi), kisiId = (await kisi('yonetici')).id, isEmriId = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.e]))!.id;
      await o().vt.tx((db) => istasyonLotKarari(db, { uretimEmriId: x.e, isEmriId, istasyonId: x.ist[1]!.id, kisiId, adet, lotNo: 'ORN-L', karar: 'ret' }));
    }
    const h = await hatali(x.e, g.hataliAdet ?? 2, x.lot);
    // Gece karşılaştırmasının hesabı: ekrandaki sahiplik ile kayıt.
    const farklar = () => o().vt.tx(async (db) => {
      const ekran = await ekrandakiPaylar(db, x.hm), kayit = (await malzemeninButunPaylari(db, x.hm)).map((p) => ({ ...p, miktar: binde(p.miktar) }));
      return payKiyasla(ekran, kayit, await payAilesi(db, [...ekran, ...kayit].map((p) => p.emirId))).farklar.map((f) => JSON.stringify(f, (_a, v: unknown) => (typeof v === 'bigint' ? Number(v) / 1000 : v)));
    });
    const paylar = async (ekranla = true): Promise<string[]> => {
      if (ekranla) assert.deepEqual(await farklar(), [], 'kayıt ekranla aynı');
      return (await o().sahip.sorgu<{ e: number | null; konum: number; tur: string; lot: string; op: string; kalite: string; m: number }>(
        `SELECT p.uretim_emri_id AS e, p.konum_id AS konum, k.tur, COALESCE(substring(r.lot_no FROM '-([A-Z]+)[0-9]*$'), 'kök') AS lot, substring(s.ad FROM '[0-9]+') AS op, p.kalite_durumu AS kalite, sum(p.miktar)::float8 AS m
           FROM stok_pay p JOIN stok_konum k ON k.id = p.konum_id JOIN stok_parti t ON t.id = p.parti_id JOIN stok_refakat_partisi r ON r.id = t.refakat_partisi_id JOIN recete_rota_statu s ON s.id = p.statu_id
          WHERE p.malzeme_id = $1 GROUP BY 1, 2, 3, 4, 5, 6 HAVING sum(p.miktar) <> 0`, [x.hm])).map((r) => {
        const i = x.ist.findIndex((s) => s.konum === r.konum);
        return `${r.e === x.e ? 'iş' : r.e === h.kol ? 'kol' : r.e === null ? 'sahipsiz' : 'yeni kol'} ${i < 0 ? r.tur : 'ABC'[i]!} ${r.lot} OP${r.op} ${r.kalite} ${String(r.m)}`;
      }).sort();
    };
    return { x, h, paylar };
  }
  const SAGLAM = ['iş B A OP10 serbest 5', 'iş B A OP20 serbest 3'];

  const SONUC: Record<Karar, string[]> = {
    hurda: [], kabul: ['iş B B OP20 serbest 2'], sartli_kabul: ['iş B B OP20 sartli 2'], rework: ['kol B W OP10 serbest 2'], red: ['iş B H OP10 red 2'],
  };
  for (const k of ['hurda', 'kabul', 'sartli_kabul', 'rework', 'red'] as const) test(`beklerken kolun; ${k} kararından sonra`, async () => {
    const { h, paylar } = await hataliIs();
    assert.deepEqual(await paylar(), [...SAGLAM, 'kol B H OP10 karar_bekliyor 2']);
    await karar(h.kayit, k);
    assert.deepEqual(await paylar(), [...SAGLAM, ...SONUC[k]].sort());
  });

  const YARIM: Record<Karar, string[]> = {
    hurda: [], kabul: ['iş B B OP20 serbest 1'], sartli_kabul: ['iş B B OP20 sartli 1'], rework: ['yeni kol B W OP10 serbest 1'], red: ['iş B H OP10 red 1'],
  };
  for (const k of ['hurda', 'kabul', 'sartli_kabul', 'rework', 'red'] as const) test(`ikisinden birine ${k}: kararı bekleyen öteki kolun kalır, sonra o da hurda`, async () => {
    const { h, paylar } = await hataliIs();
    await karar(h.kayit, k, { adet: 1, beklenenAdet: 2 });
    assert.deepEqual(await paylar(), [...SAGLAM, ...YARIM[k], 'kol B H OP10 karar_bekliyor 1'].sort());
    await karar(h.kayit, 'hurda', { beklenenAdet: 1 });
    assert.deepEqual(await paylar(), [...SAGLAM, ...YARIM[k]].sort());
  });

  // İşin OP 10'da başka parçası yok: sahibi taşınmasaydı takas edilemez, -H satırında eksi kalırdı.
  const KALITEDE: Partial<Record<Karar, string>> = { kabul: 'iş karantina B OP20 serbest 9', rework: 'kol karantina W OP10 serbest 9' };
  for (const k of ['hurda', 'kabul', 'rework'] as const) test(`kalanın hepsi hatalı, kaliteye teslim edilir, sonra ${k}: eksi pay kalmaz`, async () => {
    const { h, paylar } = await hataliIs({ sayilan: 1, hataliAdet: 9 });
    assert.deepEqual(await paylar(), ['iş B A OP20 serbest 1', 'kol B H OP10 karar_bekliyor 9']);
    await al((await kaliteye(h.kayit)).teslimler[0]!);
    assert.deepEqual(await paylar(), ['iş B A OP20 serbest 1', 'kol karantina H OP10 karar_bekliyor 9']);
    await karar(h.kayit, k);
    assert.deepEqual(await paylar(), ['iş B A OP20 serbest 1', ...(KALITEDE[k] === undefined ? [] : [KALITEDE[k]])]);
  });
  test('emrin bütün parçası hatalıysa kol açılmaz, parça işin kalır', async () => {
    const { h, paylar } = await hataliIs({ sayilan: 0, hataliAdet: 10 });
    assert.deepEqual(await paylar(), ['iş B H OP10 karar_bekliyor 10']);
    await karar(h.kayit, 'kabul');
    assert.deepEqual(await paylar(), ['iş B kök OP20 serbest 10']);
  });

  test('hatalı kaydı iptal edilince parça işe döner', async () => {
    const { x, h, paylar } = await hataliIs();
    await tamam(kayitIptal(x.e, h.kayit));
    assert.deepEqual(await paylar(), ['iş B A OP10 serbest 7', 'iş B A OP20 serbest 3']);
  });

  test('payı ayrılmamış eski kayıt kaliteye teslim edilince kolun payı ayrılır', async () => {
    const { x, h, paylar } = await hataliIs();
    await eskiKayitYap(x, h);
    assert.deepEqual(await paylar(), [...SAGLAM, 'kol B A OP10 serbest 2'].sort());
    await al((await kaliteye(h.kayit)).teslimler[0]!);
    assert.deepEqual(await paylar(), [...SAGLAM, 'kol karantina H OP10 karar_bekliyor 2']);
    await say(x.e, 5, (await bugunku(h.lot.id)).id);
    assert.deepEqual(await paylar(), ['iş B A OP20 serbest 8', 'kol karantina H OP10 karar_bekliyor 2']);
  });

  // Rework ya da elle ayrılmış kol, ana iş sürerken aynı istasyonun boş makinesinde başlar.
  const bosMakineye = async (kol: number, istasyonId: number): Promise<void> => kaynakYaz(kol, await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('HLB' || $1::int, 'Tezgah', $2) RETURNING id", [kol, istasyonId]));
  const ayir = async (emir: number, ek: object): Promise<{ kayit: number; kol: number }> => {
    const c = await tamam(istek<{ kayitId: number; hedefEmir: { id: number } }>('yonetici', 'POST', `/uretim-emirleri/${String(emir)}/hatali`, { hurdaNedeniKodu: 'HL-HN', ...ek }));
    return { kayit: c.kayitId, kol: c.hedefEmir.id };
  };

  for (const k of ['hurda', 'kabul', 'sartli_kabul', 'rework', 'red'] as const) test(`sayılmıştan ayrılan parça önce sayımdan düşer, sonra kolun olur; ${k}`, async () => {
    const { x, h, paylar } = await hataliIs();
    await karar(h.kayit, 'hurda');
    const g = await ayir(x.e, { adet: 2, saglamdan: true, refakatPartisiId: (await bugunku(h.lot.id)).id });
    const kalan = ['iş B B OP10 serbest 5', 'iş B B OP20 serbest 1'];
    assert.deepEqual(await paylar(), [...kalan, 'yeni kol B H OP10 karar_bekliyor 2']);
    await karar(g.kayit, k);
    const sonra: Record<Karar, string[]> = {
      hurda: [], kabul: ['iş B C OP20 serbest 2'], sartli_kabul: ['iş B C OP20 sartli 2'], rework: ['yeni kol B W OP10 serbest 2'], red: ['iş B H OP10 red 2'],
    };
    assert.deepEqual(await paylar(), [...kalan, ...sonra[k]].sort());
  });

  for (const k of ['hurda', 'kabul', 'red'] as const) test(`elle ayrılmış kolda hatalı bulunan parça kolun kendi payından ayrılır, ana işinkine dokunulmaz; ${k}`, async () => {
    const { x, h, paylar } = await hataliIs();
    await karar(h.kayit, 'hurda');
    const { surum } = (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [x.e]))!;
    const { altEmirId } = await tamam(istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(x.e)}/bol`, { adimSira: 2, adet: 4, surum, birlesmeOpNo: 30 }));
    await bosMakineye(altEmirId, x.ist[1]!.id);
    await basla(altEmirId, null);
    const g = await ayir(altEmirId, { adet: 1 });
    // Kolun payı bölmede kendi lotuna geçmiştir (5500): hatalı onun lotunu böler, ana işin lotu değişmez.
    const isin = ['iş B A OP10 serbest 1', 'iş B A OP20 serbest 3'], kolun = 'yeni kol B C OP10 serbest 3';
    assert.deepEqual(await paylar(), [...isin, kolun, 'yeni kol B H OP10 karar_bekliyor 1']);
    await karar(g.kayit, k);
    const sonra = { hurda: [], kabul: ['iş B D OP20 serbest 1'], red: ['iş B H OP10 red 1'] }[k];
    // Reddedilen parçanın lotu, süren partinin numarasındadır; ekran onu parti bitene kadar partide gösterir.
    assert.deepEqual(await paylar(k !== 'red'), [...isin, kolun, ...sonra].sort());
    await say(altEmirId, 3);
    await bitir(altEmirId);
    assert.deepEqual(await paylar(), [...isin, 'iş B C OP20 serbest 3', ...sonra].sort());
  });

  // Akışlı birleşme operasyonu partiyi beklemez: kabul edilen parça, parti sürerken ana işte sayılır.
  for (const k of ['kabul', 'sartli_kabul'] as const) test(`süren partide bulunan hatalı parça ${k} edilince ana işin akışlı operasyonunda sayılır`, async () => {
    const { x, h } = await hataliIs();
    await karar(h.kayit, 'hurda');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 30", [x.e]);
    const { surum } = (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [x.e]))!;
    const { altEmirId } = await tamam(istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(x.e)}/bol`, { adimSira: 2, adet: 4, surum, birlesmeOpNo: 30 }));
    await bosMakineye(altEmirId, x.ist[1]!.id);
    await basla(altEmirId, null);
    const g = await ayir(altEmirId, { adet: 1 });
    await karar(g.kayit, k);
    const yoldaki = await o().sahip.sorgu<Parameters<typeof al>[0] & { e: number }>("SELECT id, surum, miktar::text, uretim_emri_id AS e FROM stok_teslim WHERE malzeme_id = $1 AND durum = 'yolda'", [x.hm]);
    assert.deepEqual(yoldaki.map((t) => [t.e, Number(t.miktar)]), [[x.e, 1]], 'sonraki operasyona ana işin adıyla gider');
    await al(yoldaki[0]!);
    await say(x.e, 1);
    await bitir(x.e);
    await basla(x.e, null);
    await say(x.e, 1);
    const kalan = await o().sahip.sorgu<{ op: string | null; m: number }>(
      `SELECT s.ad AS op, sum(b.miktar)::float8 AS m FROM stok_bakiye b LEFT JOIN recete_rota_statu s ON s.id = b.statu_id WHERE b.konum_id = $1 AND b.miktar <> 0 GROUP BY 1`, [x.ist[2]!.konum]);
    assert.deepEqual(kalan, [{ op: null, m: 1 }], 'gelen parça sayıldı, eksi yok');
  });

  for (const k of ['kabul', 'sartli_kabul'] as const) test(`süren partide bulunan hatalı parça ${k} edilince ana iş, operasyonunu bitirse de kendi sağlam parçalarını taşır ve hepsini sayar`, async () => {
    const { x, h } = await hataliIs();
    await karar(h.kayit, 'hurda');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 30", [x.e]);
    const { surum } = (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [x.e]))!;
    const { altEmirId } = await tamam(istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(x.e)}/bol`, { adimSira: 2, adet: 4, surum, birlesmeOpNo: 30 }));
    await bosMakineye(altEmirId, x.ist[1]!.id);
    await basla(altEmirId, null);
    const g = await ayir(altEmirId, { adet: 1 });
    await karar(g.kayit, k);
    const yoldaki = await o().sahip.sorgu<Parameters<typeof al>[0] & { e: number }>("SELECT id, surum, miktar::text, uretim_emri_id AS e FROM stok_teslim WHERE malzeme_id = $1 AND durum = 'yolda'", [x.hm]);
    assert.deepEqual(yoldaki.map((t) => [t.e, Number(t.miktar)]), [[x.e, 1]], 'sonraki operasyona ana işin adıyla gider');
    await al(yoldaki[0]!);
    await say(x.e, 1);
    const isinki = () => o().sahip.sorgu<{ id: number; lotNo: string; st: number; m: number }>(
      `SELECT r.id, r.lot_no AS "lotNo", b.statu_id AS st, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
         JOIN recete_rota_statu s ON s.id = b.statu_id WHERE r.uretim_emri_id = $1 AND b.konum_id = $2 AND b.miktar > 0 AND s.ad LIKE '%20%' GROUP BY 1, 2, 3`, [x.e, x.ist[1]!.konum]);
    assert.deepEqual((await isinki()).map((l) => l.m), [4], 'ana iş dört sağlamını saydı');
    await bitir(x.e);
    const kalani = await isinki();
    assert.deepEqual(kalani.map((l) => l.m), [4], 'operasyon bitince ana işin sağlamı süren partiye geçmez');
    await tasi(x, { id: kalani[0]!.id, lotNo: kalani[0]!.lotNo }, 4, x.ist[1]!, x.ist[2]!, kalani[0]!.st);
    await basla(x.e, null);
    await say(x.e, 5);
    const eksi = await o().sahip.sorgu("SELECT 1 FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0", [x.hm]);
    assert.equal(eksi.length, 0, 'dört kendi parçası ve kabul edilen parça sayıldı, eksi yok');
  });

  for (const k of ['hurda', 'red'] as const) test(`rework kolunun parçası rework adımında yeniden hatalı çıkar: karara kadar kolun kalır; ${k}`, async () => {
    const { x, h, paylar } = await hataliIs();
    await karar(h.kayit, 'rework');
    await bosMakineye(h.kol, x.ist[1]!.id);
    const w = await ekle('SELECT p.refakat_partisi_id AS id FROM stok_pay s JOIN stok_parti p ON p.id = s.parti_id WHERE s.uretim_emri_id = $1 AND s.miktar > 0', [h.kol]);
    await basla(h.kol, w);
    const g = await ayir(h.kol, { adet: 2, refakatPartisiId: w });
    assert.equal(g.kol, h.kol, 'kolun bütün parçası hatalı, yeni kol açılmaz');
    assert.deepEqual(await paylar(), [...SAGLAM, 'kol B H OP10 karar_bekliyor 2']);
    await karar(g.kayit, k);
    // 5602: parçası kalmayan kol kapanır; reddedilen, yeni kolunki gibi işindir.
    assert.deepEqual(await paylar(), k === 'red' ? [...SAGLAM, 'iş B H OP10 red 2'] : SAGLAM);
  });

  // Biri yarım kararlıyken ekran hesabı iki -H lotunun parçasını birbirine karıştırır (toplam aynı); kayıt ayırır, onun için burada kayda bakılır.
  test('iki hatalı kaydı yan yana, ikisine de yarım karar: her kolun bekleyeni kendisinin kalır', async () => {
    const { x, h, paylar } = await hataliIs({ sayilan: 2 });
    const g = await hatali(x.e, 3, h.lot);
    assert.deepEqual(await paylar(), ['iş B B OP10 serbest 3', 'iş B B OP20 serbest 2', 'kol B H OP10 karar_bekliyor 2', 'yeni kol B H OP10 karar_bekliyor 3']);
    await karar(h.kayit, 'red', { adet: 1, beklenenAdet: 2 });
    await karar(g.kayit, 'sartli_kabul', { adet: 2, beklenenAdet: 3 });
    const verilen = ['iş B B OP10 serbest 3', 'iş B B OP20 serbest 2', 'iş B C OP20 sartli 2', 'iş B H OP10 red 1'];
    assert.deepEqual(await paylar(false), [...verilen, 'kol B H OP10 karar_bekliyor 1', 'yeni kol B H OP10 karar_bekliyor 1']);
    await al((await kaliteye(g.kayit)).teslimler[0]!);
    assert.deepEqual(await paylar(false), [...verilen, 'kol B H OP10 karar_bekliyor 1', 'yeni kol karantina H OP10 karar_bekliyor 1']);
    await karar(g.kayit, 'hurda', { beklenenAdet: 1 });
    await karar(h.kayit, 'hurda', { beklenenAdet: 1 });
    assert.deepEqual(await paylar(), verilen);
  });

  // Kol açılırken pay önce red duran satırdan geçer, parça ise sağlamdan ayrılır: kol yalnız ayrılan parçayı alır. Ekran hesabı kolun payını ilkinde red duran satıra yazar
  // (toplam aynı), onun için orada kayda bakılır.
  test('red duran parça varken yeni hatalı ayrılır: kol yalnız kendi parçasını alır', async () => {
    const { x, h, paylar } = await hataliIs({ sayilan: 0 });
    await karar(h.kayit, 'red');
    await hatali(x.e, 1, h.lot);
    assert.deepEqual(await paylar(false), ['iş B B OP10 serbest 7', 'iş B H OP10 red 2', 'yeni kol B H OP10 karar_bekliyor 1']);
  });

  test('lotun bir kısmı reddedilmişken hatalı ayrılır: kol yalnız kendi parçasını alır', async () => {
    const { paylar } = await hataliIs({ sayilan: 0, lotReddi: 3, hataliAdet: 1 });
    assert.deepEqual(await paylar(), ['iş B A OP10 red 3', 'iş B A OP10 serbest 6', 'kol B H OP10 karar_bekliyor 1']);
  });
});
