import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { acikEmirCiktilari, emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { satirlarinAcikAdetleri, satirlarinGelirAdetleri } from '../uretim-emirleri/sorgular.ts';
import { carpanliHataliOrtami, FAZLA, HURDA, rota } from './carpanli-hatali-ortak.test.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5069: kolun kolu, iki dalda birden kol, kısmi karar, kesirli birim, dağıtım, güncellemeden önce açılmış kol, telafi ve terminal kanalı.
describe('5069 çarpanlı dalda kolun durumları (gerçek PostgreSQL)', () => {
  const t = carpanliHataliOrtami('stok_carpanli_kollar');
  const { kanalSec, kur, hatali, karar, kararVer, hataliylaBitir, say, basla, bitir, sayimYaz, istek, tx, kim, o, surum, stok, toplam, bitti, adet, hedef, hedefler } = t;
  before(() => { kanalSec('ret'); });

  // Tekrar işlenen parça kolun son adımında yine hatalı: ikinci kol ilkinin kardeşidir, o da işe parça getirir.
  const seyrek = rota(3).map((a) => ({ ...a, op: a.op * 10, oncul: a.oncul?.map((n) => n * 10) ?? [] }));
  for (const k of ['kabul', 'rework', 'hurda'] as const) test(`tekrar işlenen 9 parçanın 3 tanesi yine hatalı, ${k}`, async () => {
    const x = await kur({ adimlar: seyrek });
    const [h] = await hataliylaBitir(x.id, 18, 9) as [Ayrilan];
    await karar(h, 'rework');
    await say(h.kol, 9);
    const [z] = await hataliylaBitir(h.kol, 6, 3) as [Ayrilan];
    assert.deepEqual([await adet(x.id), await adet(h.kol), await adet(z.kol)], [9, 6, 3]);
    await kararVer(z, k, 3);
    const gelen = HURDA[k] ? 24 : 27, mamul = gelen / 3;
    assert.equal(await adet(x.id), 9);
    assert.deepEqual(await hedefler(x.id, 200, 600), [gelen, mamul]);
    await say(x.id, gelen, 0, 200); await say(x.id, 9, 0, 400); await say(x.id, mamul, 0, 600);
    if (!HURDA[k]) await bitti(x);
  });
  test('müşteri siparişinin adedi açık parça kolunu saymaz: mamulü üst işin adedindedir', async () => {
    const x = await kur({ adimlar: rota(3) });
    const { id: siparis } = (await o().sahip.tek<{ id: number }>(
      `WITH f AS (INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id)
       INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       SELECT 'ORN-SP-1', 'taslak', f.id, DATE '2026-01-02', DATE '2026-02-02', 20, $1 FROM f RETURNING id`, [t.yonetici()]))!;
    const { id: satirId } = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) SELECT $1, 1, malzeme_no, 9, 5 FROM uretim_emri WHERE id = $2 RETURNING id', [siparis, x.id]))!;
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [x.id, satirId]);
    const oku = async (): Promise<(string | undefined)[]> => tx(async (db) => [(await satirlarinAcikAdetleri(db, [satirId]))[0]?.adet, (await satirlarinGelirAdetleri(db, [satirId]))[0]?.adet]);
    const [h] = await hataliylaBitir(x.id, 24, 3) as [Ayrilan];
    assert.equal((await o().sahip.tek<{ s: number }>('SELECT siparis_satiri_id AS s FROM uretim_emri WHERE id = $1', [h.kol]))!.s, satirId, 'kol siparişe bağlıdır');
    assert.deepEqual(await oku(), ['9', '9']);
    await karar(h, 'kabul');
    assert.deepEqual(await oku(), ['9', '9']);
  });
  test('tekrar işlenen 9 parçanın tamamı yine hatalı, kabul', async () => {
    const x = await kur({ adimlar: rota(3) });
    const [h] = await hataliylaBitir(x.id, 18, 9) as [Ayrilan];
    await karar(h, 'rework');
    await karar(await t.hataliylaKolsuz(h.kol, 9), 'kabul');
    await t.kalaniSay(h.kol, 9);
    assert.deepEqual(await hedefler(x.id, 20, 60), [27, 9]);
    await say(x.id, 27, 0, 20); await say(x.id, 9, 0, 40); await say(x.id, 9, 0, 60);
    await bitti(x);
  });

  for (const k of ['kabul', 'rework', 'hurda'] as const) test(`iki dalda birden açık kol (çarpan 3 ve 2), ${k}: eksilen mamul iki kez düşülmez`, async () => {
    const x = await kur({ adimlar: rota(3, 3, 2) });
    const [a] = await hataliylaBitir(x.id, 21, 6) as [Ayrilan];
    await basla(x.id, 40); await sayimYaz(x.id, 13);
    const b = await hatali(x.id, 4);
    await bitir(x.id);
    assert.deepEqual(await hedefler(x.id, 20, 60), [21, 7], 'dalların her birinde 7 mamullük parça kaldı');
    assert.equal(await adet(x.id), 9);
    const mamul = HURDA[k] ? 7 : 9;
    await kararVer(a, k, 6);
    await say(x.id, mamul * 3, 0, 20);
    await kararVer(b, k, 4);
    assert.equal(await hedef(x.id, 60), mamul);
    await say(x.id, mamul, 0, 60);
    if (!HURDA[k]) await bitti(x);
  });

  for (const n of [1, 2, 3]) test(`3 parçaya 2 kg: ${String(n)} parça ayrılır, artık ya da eksi kalmaz`, async () => {
    const x = await kur({ adimlar: rota(3).map((a) => (a.op === 10 ? { ...a, ham: '2' } : a)), stok: n === 3 ? '18' : '18.01' });
    const [h] = await hataliylaBitir(x.id, 27 - n, n) as [Ayrilan];
    await kararVer(h, 'rework', n);
    await say(x.id, 27, 0, 20); await say(x.id, 9, 0, 40); await say(x.id, 9, 0, 60);
    await bitti(x, n === 3 ? 0 : FAZLA);
  });

  test('önceki adım 20 parça saymışken sonraki adımda 21 parça ayrılır (4988): sorulan ve yazılan sayı parçadır', async () => {
    const x = await kur({ adimlar: rota(3) });
    await basla(x.id, 10); await sayimYaz(x.id, 19);
    const op20 = (await o().sahip.tek<{ id: number }>("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 20 RETURNING id", [x.id]))!.id;
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri_onculu SET tur = 'akisli', devir_adedi = 1 WHERE is_emri_id = $1", [op20]);
    await tx((db) => emirBaslat(db, kim('operator'), x.id, undefined, undefined, op20));
    const ayir = (ek: object) => istek<{ mesaj?: string; kayitId?: number }>('operator', 'POST', `/uretim-emirleri/${x.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 21, isEmriId: op20, ...ek });
    assert.match((await ayir({})).govde.mesaj ?? '', /^OP 10 sayımında yok: 1 adet\./);
    const c = await ayir({ sayilmayanNedeni: 'ORN sayım vardiya sonunda girilecek' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await o().sahip.tek<{ a: number }>('SELECT sayilmayan_adet AS a FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [c.govde.kayitId]))!.a, 1);
    assert.deepEqual([await adet(x.id), await hedef(x.id, 60)], [9, 2]);
  });

  test('karar iki parça hâlinde verilir: 9 parçanın 4ü kabul, kalanı hurda', async () => {
    const x = await kur({ adimlar: rota(3), stok: '45.01' });
    const [h] = await hataliylaBitir(x.id, 18, 9) as [Ayrilan];
    const c = await tx((db) => hataliKarariVer(db, kim('yonetici'), h.kayit, { karar: 'kabul', not: null, ncrKimlik: null, adet: 4, beklenenAdet: 9 }));
    assert.equal(c.kalan?.adet, 5);
    assert.deepEqual(await hedefler(x.id, 20, 60), [22, 7]);
    await tx((db) => hataliKarariVer(db, kim('yonetici'), h.kayit, { karar: 'hurda', not: 'ORN not', ncrKimlik: null, beklenenAdet: 5 }));
    assert.equal(await adet(x.id), 9);
    assert.deepEqual(await hedefler(x.id, 20, 60), [22, 7]);
    await say(x.id, 22, 0, 20); await say(x.id, 9, 0, 40); await say(x.id, 7, 0, 60);
    assert.ok(Math.abs(await toplam(x.ham) - 5 / 3 - FAZLA) < 0.004, JSON.stringify(await stok(x.ham)));
  });

  test('açık hatalı kolu olan iş partilere dağıtılmaz; kol katılınca parti adetleri mamuldür', async () => {
    const x = await kur({ adimlar: rota(3) });
    const [h] = await hataliylaBitir(x.id, 18, 9) as [Ayrilan];
    const c = await istek<{ mesaj: string }>('planlama', 'POST', `/adimli-emirler/${x.id}/partilere-dagit`, { surum: await surum(x.id), partiler: [{ adet: 5 }, { adet: 4 }] });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj, /açık kolu var/);
    await karar(h, 'kabul');
    const [a, b] = await t.dagit(x.id, [5, 4]) as [number, number];
    for (const [e, n] of [[a, 5], [b, 4]] as const) { await say(e, n * 3, 0, 20); await say(e, n, 0, 40); await say(e, n, 0, 60); }
    await bitti(x);
  });

  // Güncellemeden önce açılmış kolun iki sütunu boştur, adedi üst emirden düşülmüştür.
  for (const k of ['kabul', 'rework'] as const) test(`güncellemeden önce açılmış kol, ${k}: üst emre bugünkü gibi katılır`, async () => {
    const x = await kur({ adimlar: rota(3) });
    const [h] = await hataliylaBitir(x.id, 24, 3) as [Ayrilan];
    await o().sahip.sorgu('UPDATE uretim_emri SET parca_emir_id = NULL, parca_carpani = NULL WHERE id = $1', [h.kol]);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = adet - 3 WHERE id = $1', [x.id]);
    await karar(h, k);
    if (k === 'rework') { const n = (await hedef(h.kol, 10))!; await say(h.kol, n); await say(h.kol, n); }
    assert.equal(await adet(x.id), 9);
  });

  test('açık kolun parçası telafi önermez, planda ayrı mamul arzı sayılmaz', async () => {
    const x = await kur({ adimlar: rota(3) });
    const [h] = await hataliylaBitir(x.id, 18, 9) as [Ayrilan];
    const onerilen = async (): Promise<number> => (await istek<{ onerilen: number }>('planlama', 'GET', `/adimli-emirler/${x.id}/telafi`)).govde.onerilen;
    assert.equal(await onerilen(), 0);
    const urun = (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.id]))!.m;
    const arz = async (): Promise<[number, number][]> => (await tx((db) => acikEmirCiktilari(db, [urun]))).map((e) => [e.emirId, e.adet]);
    assert.deepEqual(await arz(), [[x.id, 9]]);
    await karar(h, 'kabul');
    assert.deepEqual(await arz(), [[x.id, 9]]);
    assert.equal(await onerilen(), 0);
  });

  test('terminalden sayılan işte numaralı lotla: kabul ve tekrar işleme', async () => {
    kanalSec('terminal');
    try {
      for (const k of ['kabul', 'rework'] as const) {
        const x = await kur({ adimlar: rota(3) });
        const [h] = await hataliylaBitir(x.id, 18, 9) as [Ayrilan];
        await kararVer(h, k, 9);
        await say(x.id, 27, 0, 20); await say(x.id, 9, 0, 40); await say(x.id, 9, 0, 60);
        await bitti(x);
      }
    } finally { kanalSec('ret'); }
  });
});
