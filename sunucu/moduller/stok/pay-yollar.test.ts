import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';
import { payTemizliginiDurdur } from '#cekirdek/test-pay.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { ortakLotsuzOrtami } from './ortak-lotsuz-satir-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { malzemeyiAc } from './servis/pay-acilis.ts';
import { hareketYaz } from './sorgular.ts';

// 5247 T7: işlemin yazdığı pay yalnız ilgili işlerde değişir (K21, K23, K24, K25, K30). K11 bütün stok testlerinde denetlenir (cekirdek/test-pay.ts).
describe('5247 parçanın sahibi: elle ayırma, bitişi geri alma, düzeltme, hatalı ayırma (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { yer, alindi, ayir, basla, bitir, ekle, emirAc, fasonFirma, gonder, isEmriNo, istek, karar, kismiFason, kisiler, kolAyir, lotsuzParcali, o, olur, op10, say, statu, surumu, tx, yeniFreze } = ortakLotsuzOrtami('stok_pay_yollar');
  before(() => payTemizliginiDurdur(o().sahip));
  beforeEach(yeniFreze);

  // [kimin, hangi adımdan çıkmış, nerede, kaç]; ad verilmeyen iş sayısıyla görünür.
  const paylar = async (ad: Record<number, string>): Promise<string[]> => (await o().sahip.sorgu<{ e: number | null; op: number; y: string; m: number }>(
    `SELECT p.uretim_emri_id AS e, CASE p.statu_id WHEN $3::int THEN 10 WHEN $4::int THEN 20 ELSE 30 END AS op, CASE WHEN p.konum_id = $2 THEN 'freze' WHEN k.firma_id IS NOT NULL THEN 'firma' ELSE k.tur END AS y, sum(p.miktar)::float8 AS m
       FROM stok_pay p JOIN stok_konum k ON k.id = p.konum_id WHERE p.malzeme_id = $1 GROUP BY 1, 2, 3 HAVING sum(p.miktar) <> 0 ORDER BY 1 NULLS LAST, 2, 3`, [yer.hm, yer.freze.konum, statu.get(10), statu.get(20)]))
    .map((x) => `${x.e === null ? 'sahipsiz' : ad[x.e] ?? String(x.e)} OP${String(x.op)} ${x.y} ${String(x.m)}`);
  const post = <T = unknown>(yol: string, govde: object): Promise<T> => olur(istek<T>('yonetici', 'POST', yol, govde));
  const elleAyir = (emir: number, adet: number) => post('/stok/rezerve-et', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: emir, miktar: String(adet) });
  const kaldir = (emir: number, adet: number) => post('/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: emir, miktar: String(adet), neden: 'Deneme' });
  const adedi = async (id: number, adet: number) => post(`/adimli-emirler/${String(id)}/adet`, { adet, neden: 'Deneme', surum: await surumu(id) });
  const gidis = async (kol: number, adet: number) => post(`/adimli-emirler/${String(kol)}/is-emirleri/${String(await isEmriNo(kol, 20))}/fason-gidis`, { adet, engelOnayi: true });
  const gidisDuzelt = async (kol: number, dogruAdet: number) => {
    const ie = await isEmriNo(kol, 20);
    const h = await ekle("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' AND ters_hareket_id IS NULL ORDER BY id DESC LIMIT 1", [ie]);
    return post(`/adimli-emirler/${String(kol)}/is-emirleri/${String(ie)}/fason-gidis/${String(h)}/duzelt`, { dogruAdet, gerekce: 'Deneme düzeltme' });
  };
  const adimiYap = async (id: number, adet: number): Promise<void> => { await basla(id); await say(id, adet); await bitir(id); };
  // Kalan adımlar sayılmadan biter: iş de biter.
  const kapat = async (id: number): Promise<void> => {
    while ((await o().vt.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [id]))!.d !== 'bitti') { await basla(id).catch(() => null); await bitir(id); }
  };
  const bitisiGeriAl = async (id: number) => post(`/adimli-emirler/${String(id)}/is-emirleri/${String(await isEmriNo(id, 30))}/bitisi-geri-al`, {});
  // Sayım dışında, işin adıyla stoktan çıkan OP 10 parçası.
  const cik = (emir: number, adet: number, partiId: number | null, konumId = yer.freze.konum, onayliEksi = false): Promise<void> => tx(async (db) => {
    const y = { malzemeId: yer.hm, partiId };
    const statuId = statu.get(10)!;
    await hareketYaz(db, hareket({ ...y, tur: 'cikis', cikisNedeni: 'fire', miktar: String(adet), kisiId: kisiler.get('yonetici')!, uretimEmriId: emir, partiSecimi: partiId === null ? null : 'kisi', kaynakKonumId: konumId, kaynakStatuId: statuId, onayliEksi }));
    await bakiyeDegistir(db, { ...y, konumId, statuId, fark: BigInt(-adet) * 1000n });
  });

  for (const kullanir of [false, true]) test(`K21: biten kardeşin artanı eksiyi kapatır; bitiş geri alınınca ${kullanir ? 'arada alınan parça dışında kalanı' : 'aynısı'} döner, başka iş değişmez`, async () => {
    const e = await emirAc(8);
    await op10(e, 8);
    const [a, b] = (await post<{ altEmirIdleri: number[] }>(`/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surumu(e.id), partiler: [{ adet: 3 }, { adet: 5 }] })).altEmirIdleri as [number, number];
    const { e: oteki } = await lotsuzParcali(2);
    const bak = () => paylar({ [a]: 'A', [b]: 'B', [oteki.id]: 'öteki' });
    await alindi(await gonder(e, 5, { uretimEmriId: b }), 5);
    // A'nın kendi parçası kalmaz: aldığı 2'nin karşılığında verecek parçası yoktur.
    await cik(a, 3, e.parti, e.ist.konum);
    await cik(a, 2, e.parti);
    assert.deepEqual(await bak(), ['A OP10 freze -2', 'B OP10 freze 5', 'öteki OP10 freze 2']);
    await kapat(b);
    assert.deepEqual(await bak(), ['B OP10 freze 3', 'öteki OP10 freze 2']);
    if (kullanir) {
      await cik(a, 1, e.parti);
      assert.deepEqual(await bak(), ['B OP10 freze 2', 'öteki OP10 freze 2']);
    }
    await bitisiGeriAl(b);
    assert.deepEqual(await bak(), ['A OP10 freze -2', `B OP10 freze ${kullanir ? '4' : '5'}`, 'öteki OP10 freze 2']);
  });

  test('K3: biten işin artanını başka iş onayla götürmüşken kayıt yeniden açılır: eksi de artan da yazılır', async () => {
    const [x, y] = [await emirAc(5), await emirAc(3)];
    await op10(x, 5);
    await alindi(await gonder(x, 5), 5);
    await kapat(x.id);
    await cik(y.id, 3, x.parti, yer.freze.konum, true);
    await tx(async (db) => { await db.sorgu("SELECT stok_pay_kapat($1, 'kilit')", [yer.hm]); await malzemeyiAc(db, yer.hm); });
    assert.deepEqual(await paylar({ [x.id]: 'X', [y.id]: 'Y' }), ['X OP10 freze 5', 'Y OP10 freze -3']);
  });

  // Düzeltilen gidiş, baştan doğru yazılmış gibidir: işlerin toplamı aynıdır. Parçanın yerini stok seçer: düzeltmede önceki istasyona döner.
  for (const once of ['kol', 'üst'] as const) test(`K23: fazla yazılan fason gidişi düzeltilir, önce ${once} çalışır; her iş kendi parçasıyla kalır`, async () => {
    for (const [adetler, kolun] of [[[6, 4], ['kol OP10 firma 4', 'kol OP10 istasyon 1']], [[4], ['kol OP10 firma 4', 'kol OP10 freze 1']]] as const) {
      const e: Emir = await emirAc(10);
      await op10(e, 10);
      await alindi(await gonder(e, 10), 10);
      const kol = await kismiFason(e.id, 5, await fasonFirma(), false);
      const kolYapar = async (): Promise<void> => { await gidis(kol, adetler[0]); };
      if (once === 'kol') { await kolYapar(); await adimiYap(e.id, 5); } else { await adimiYap(e.id, 5); await kolYapar(); }
      if (adetler.length > 1) await gidisDuzelt(kol, adetler[1]!);
      assert.deepEqual(await paylar({ [e.id]: 'üst', [kol]: 'kol' }), ['üst OP20 freze 5', ...kolun], adetler.join(' sonra '));
      await yeniFreze();
    }
  });

  test('K24: elle ayırma önce sahipsiz parçayı alır, açık işin parçasına dokunmaz; kaldırma eksi yazmaz; artanı verilen parça bitiş geri alınınca dönmez', async () => {
    const [{ e: x }, { e: oteki }] = [await lotsuzParcali(6), await lotsuzParcali(2)];
    const y = await emirAc(8);
    const bak = () => paylar({ [x.id]: 'X', [oteki.id]: 'öteki', [y.id]: 'Y' });
    await cik(x.id, 2, null);
    assert.deepEqual(await bak(), ['X OP10 freze 4', 'öteki OP10 freze 2']);
    await kaldir(x.id, 6);
    assert.deepEqual(await bak(), ['öteki OP10 freze 2', 'sahipsiz OP10 freze 4'], 'ayrılan 6, işte duran 4: yalnız 4 bırakılır');
    await elleAyir(x.id, 3);
    assert.deepEqual(await bak(), ['X OP10 freze 3', 'öteki OP10 freze 2', 'sahipsiz OP10 freze 1']);
    await kapat(x.id);
    await post('/stok/artan-parcalar/ver', { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: null, statuId: statu.get(10), kaliteDurumu: 'serbest', eskiEmirId: x.id, uretimEmriId: y.id, miktar: '2' });
    const verildi = ['X OP10 freze 1', 'öteki OP10 freze 2', 'Y OP10 freze 2', 'sahipsiz OP10 freze 1'];
    assert.deepEqual(await bak(), verildi);
    await bitisiGeriAl(x.id);
    assert.deepEqual(await bak(), verildi);
  });

  test('K22: sahipsiz parçadan da sayan iş sayımını yarım yarım geri alınca parça alındığı gibi sahipsiz kalır', async () => {
    const { e: x } = await lotsuzParcali(6);
    const bak = () => paylar({ [x.id]: 'X' });
    await kaldir(x.id, 2);
    assert.deepEqual(await bak(), ['X OP10 freze 4', 'sahipsiz OP10 freze 2']);
    await basla(x.id);
    await say(x.id, 6);
    assert.deepEqual(await bak(), ['X OP20 freze 6']);
    for (const beklenen of [['X OP20 freze 5', 'sahipsiz OP10 freze 1'], ['X OP20 freze 4', 'sahipsiz OP10 freze 2'], ['X OP10 freze 1', 'X OP20 freze 3', 'sahipsiz OP10 freze 2']]) {
      await say(x.id, -1);
      assert.deepEqual(await bak(), beklenen);
    }
    await say(x.id, 3);
    assert.deepEqual(await bak(), ['X OP20 freze 6']);
  });

  test('K20: açılıştan önceki hareket geri alınınca iş durmaz, kaydı kapanır; sonrakinin geri alınması kapatmaz', async () => {
    const { e: x } = await lotsuzParcali(6);
    const acilislar = async (): Promise<(string | null)[]> => (await o().sahip.sorgu<{ n: string | null }>('SELECT kapanis_nedeni AS n FROM stok_pay_acilis WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 2', [yer.hm])).map((h) => h.n);
    const fire = async (adet: number): Promise<number> => { await cik(x.id, adet, null); return ekle('SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1', [yer.hm]); };
    const geriAl = (id: number) => post(`/stok/hareketler/${String(id)}/geri-al`, {});
    const once = await fire(2);
    await tx(async (db) => { await db.sorgu("SELECT stok_pay_kapat($1, 'kilit')", [yer.hm]); await malzemeyiAc(db, yer.hm); });
    await geriAl(await fire(1));
    assert.deepEqual([await acilislar(), await paylar({ [x.id]: 'X' })], [[null, 'kilit'], ['X OP10 freze 4']]);
    await geriAl(once);
    assert.equal((await acilislar())[0], 'eski-geri-alma');
    await tx((db) => malzemeyiAc(db, yer.hm));
    assert.deepEqual([await acilislar(), await paylar({ [x.id]: 'X' })], [[null, 'eski-geri-alma'], ['X OP10 freze 6']]);
  });

  test('K25: başlamamış işin adedi azalınca bırakılan ayırmanın parçası sahipsiz kalır', async () => {
    const { e: oteki } = await lotsuzParcali(6);
    const y = await emirAc(3);
    const bak = () => paylar({ [oteki.id]: 'öteki', [y.id]: 'Y' });
    await kaldir(oteki.id, 3);
    await elleAyir(y.id, 3);
    assert.deepEqual(await bak(), ['öteki OP10 freze 3', 'Y OP10 freze 3']);
    await adedi(y.id, 1);
    assert.deepEqual(await bak(), ['öteki OP10 freze 3', 'Y OP10 freze 1', 'sahipsiz OP10 freze 2']);
  });

  for (const ne of ['hurda', 'kabul'] as const) test(`K30: hatalı ayrılan parça, ayrıldığı işin payından düşer, kardeş kolunkinden değil; ${ne}`, async () => {
    const e = await emirAc(10);
    await op10(e, 10);
    await alindi(await gonder(e, 10), 10);
    const kardes = await kolAyir(e.id, 4);
    await basla(e.id);
    const h = await ayir(e.id, 2);
    const bak = () => paylar({ [e.id]: 'üst', [kardes]: 'kardeş', [h.kol]: 'hatalı' });
    assert.deepEqual(await bak(), ['üst OP10 freze 4', 'kardeş OP10 freze 4', 'hatalı OP10 freze 2']);
    await karar(h, ne);
    assert.deepEqual(await bak(), ['üst OP10 freze 4', ...(ne === 'kabul' ? ['üst OP20 freze 2'] : []), 'kardeş OP10 freze 4']);
  });
});
