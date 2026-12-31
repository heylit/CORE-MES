// 5732: ara operasyon sayılmadan sonraki operasyonda hatalı ayrılan parçanın eksisi, operasyon sonradan sayılınca kapanır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

type Karar = 'red' | 'kabul' | 'sartli_kabul' | 'rework' | 'hurda';
// 9 parça, parça başına 5 kg; ham maddenin hepsi istasyondadır.
function ortam(ad: string, lotlu: boolean) {
  const t = fasonOrtami(ad, { lotlu });
  const sql = <T>(s: string, p: unknown[]): Promise<T[]> => t.o().sahip.sorgu<T>(s, p);
  let makine = 0;
  const ilkler = new Set<number>();
  // Sıradan sapan işte operasyonlar aynı anda açıktır: her birine ayrı makine verilir.
  const ac = async (e: number, op: number): Promise<number> => {
    for (const y of await sql<{ id: number; istasyon: number }>("SELECT id, istasyon_id AS istasyon FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [e])) {
      const m = (await sql<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'ORN', $2) RETURNING id", [`ORN-KE${String(makine += 1)}`, y.istasyon ?? t.istasyon()]))[0]!.id;
      await sql('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = COALESCE(istasyon_id, $3) WHERE id = $1', [y.id, m, t.istasyon()]);
    }
    const id = await t.adimi(e, op);
    if ((await sql<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [id]))[0]!.durum === 'bekliyor') {
      await t.yolla((db) => emirBaslat(db, t.kim('operator'), e, undefined, undefined, id));
    }
    return id;
  };
  const yaz = (e: number, id: number, adet: number) => t.yolla((db) => emirSayim(db, t.kim('operator'), e, { tur: 'saglam', adet }, { isEmriId: id }));
  const ilkParca = async (e: number, op: number, karar: 'onay' | 'ret'): Promise<void> => {
    const id = await t.adimi(e, op);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, karar, id));
  };
  const say = async (e: number, op: number, adet: number): Promise<void> => {
    const id = await ac(e, op);
    if (ilkler.has(id)) { await yaz(e, id, adet); return; }
    ilkler.add(id);
    await yaz(e, id, 1);
    await ilkParca(e, op, 'onay');
    if (adet > 1) await yaz(e, id, adet - 1);
  };
  const ilkiSay = async (e: number, op: number): Promise<void> => { const id = await ac(e, op); ilkler.add(id); await yaz(e, id, 1); };
  const ayir = async (e: number, op: number, adet = 1): Promise<{ kayit: number; kol: number }> => {
    const isEmriId = await ac(e, op);
    const h = await t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(e)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet, isEmriId, sayilmayanNedeni: 'ORN sayım sonra yazılacak' });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    return { kayit: h.govde.kayitId, kol: h.govde.hedefEmir.id };
  };
  const karar = (kayit: number, k: Karar) => t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kayit, { karar: k, not: 'ORN not', ncrKimlik: null }));
  const bitir = async (e: number, ...oplar: number[]): Promise<void> => {
    for (const op of oplar) { const id = await t.adimi(e, op); await t.yolla((db) => emirBitir(db, t.kim('operator'), e, undefined, undefined, id)); }
  };
  // Duran satırlar: hangi operasyonun çıktısı, serbest değilse hâli, lotsuzsa işareti, miktarı.
  const duran = async (k: Dizi): Promise<string[]> => (await sql<{ op: string | null; q: string; lotsuz: boolean; m: number }>(
    `SELECT right(s.kaynak_adim, 2) AS op, b.kalite_durumu AS q, b.parti_id IS NULL AS lotsuz, sum(b.miktar)::float8 AS m FROM stok_bakiye b LEFT JOIN recete_rota_statu s ON s.id = b.statu_id
      WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3, sign(b.miktar) ORDER BY 1 NULLS FIRST, 4`, [k.ham]))
    .map((x) => `${x.op === null ? 'ham' : `OP${x.op}`}${x.q === 'serbest' ? '' : ` ${x.q}`}${x.lotsuz ? ' lotsuz' : ''} ${String(x.m)}`);
  return { ...t, sql, kitBitir: t.bitir, say, ilkiSay, ilkParca, ayir, karar, bitir, duran };
}

describe('sayılmadan ayrılan parçanın eksisi (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = ortam('stok_kol_eksi', true);
  const kur = (): Promise<Dizi> => t.kur({ stok: '45' });

  for (const [k, adet] of [['kabul', 1], ['kabul', 2], ['sartli_kabul', 1], ['hurda', 1], ['hurda', 2]] as const) test(`${k}, ${String(adet)} parça: OP 20 sayılınca kapanır, iş sonunda satır kalmaz`, async () => {
    const x = await kur();
    await t.say(x.id, 10, 9);
    await t.karar((await t.ayir(x.id, 30, adet)).kayit, k);
    assert.deepEqual(await t.duran(x), ['OP10 45', `OP20 lotsuz -${String(5 * adet)}`]);
    await t.say(x.id, 20, 9);
    assert.deepEqual(await t.duran(x), [`OP20 ${String(45 - 5 * adet)}`]);
    await t.say(x.id, 30, 9 - adet);
    assert.deepEqual(await t.duran(x), []);
  });
  test('OP 20 kısım kısım sayılınca eksi sayılan kadar kapanır; azaltma karara bağlanan adedin altına inmez', async () => {
    const x = await kur();
    await t.say(x.id, 10, 9);
    await t.karar((await t.ayir(x.id, 30, 2)).kayit, 'kabul');
    await t.say(x.id, 20, 1);
    assert.deepEqual(await t.duran(x), ['OP10 40', 'OP20 lotsuz -5']);
    await t.say(x.id, 20, 3);
    assert.deepEqual(await t.duran(x), ['OP10 25', 'OP20 10']);
    await assert.rejects(t.say(x.id, 20, -3), /2 adet bu istasyondan ayrıldı.*altına düşürülemez/u);
    await t.say(x.id, 20, -2);
    assert.deepEqual(await t.duran(x), ['OP10 35']);
    await t.say(x.id, 20, 7);
    await t.say(x.id, 30, 7);
    assert.deepEqual(await t.duran(x), []);
  });
  test('biri kabul biri hurda iki kol: ikisi de kapanır, parça iki kez düşmez', async () => {
    const x = await kur();
    await t.say(x.id, 10, 9);
    await t.karar((await t.ayir(x.id, 30)).kayit, 'kabul');
    await t.karar((await t.ayir(x.id, 30)).kayit, 'hurda');
    await t.say(x.id, 20, 9);
    assert.deepEqual(await t.duran(x), ['OP20 35']);
    await t.say(x.id, 30, 7);
    assert.deepEqual(await t.duran(x), []);
  });
  test('OP 10 ile OP 20 birlikte sayılmamışsa eksi OP 20 sayılınca kapanır', async () => {
    const x = await kur();
    await t.karar((await t.ayir(x.id, 30)).kayit, 'kabul');
    await t.say(x.id, 10, 9);
    assert.deepEqual(await t.duran(x), ['OP10 45', 'OP20 lotsuz -5']);
    await t.say(x.id, 20, 9);
    await t.say(x.id, 30, 8);
    assert.deepEqual(await t.duran(x), []);
  });
  test('karar OP 20 sayıldıktan sonra verilirse eksi doğmaz', async () => {
    const x = await kur();
    await t.say(x.id, 10, 9);
    const h = await t.ayir(x.id, 30);
    await t.say(x.id, 20, 9);
    await t.karar(h.kayit, 'kabul');
    assert.deepEqual(await t.duran(x), ['OP20 40']);
  });
  test('yeniden işlenen kol sayılıp bitince artan kalmaz', async () => {
    const x = await kur();
    await t.say(x.id, 10, 9);
    const h = await t.ayir(x.id, 30);
    await t.karar(h.kayit, 'rework');
    await t.say(x.id, 20, 9);
    await t.bitir(x.id, 10, 20);
    for (let i = 0; i < 3 && (await t.sql<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_is_emri i JOIN uretim_emri u ON u.id = i.uretim_emri_id WHERE u.id = $1 AND i.durum = 'bekliyor' AND u.durum <> 'iptal'", [h.kol]))[0]!.n > 0; i += 1) await t.basla(h.kol).then(() => t.kitBitir(h.kol));
    await t.say(x.id, 30, 8);
    assert.deepEqual(await t.duran(x), []);
  });
  test('OP 20 sayımı ilk parça kararını beklerken eksi kapanmaz; onaylanınca kapanır, reddedilince açık kalır', async () => {
    for (const karar of ['onay', 'ret'] as const) {
      const x = await kur();
      await t.karar((await t.ayir(x.id, 30)).kayit, 'kabul');
      await t.ilkiSay(x.id, 10);
      await t.ilkiSay(x.id, 20);
      const eksi = async (): Promise<string[]> => (await t.duran(x)).filter((y) => y.includes('lotsuz'));
      assert.deepEqual(await eksi(), ['OP20 lotsuz -5']);
      await t.ilkParca(x.id, 10, karar);
      assert.deepEqual(await eksi(), ['OP20 lotsuz -5']);
      if (karar === 'onay') await t.ilkParca(x.id, 20, karar);
      assert.deepEqual(await eksi(), karar === 'onay' ? [] : ['OP20 lotsuz -5']);
    }
  });
  test('dağıtılmış işte öteki parti OP 20 sayınca eksi durur, parçayı ayıran parti sayınca kapanır', async () => {
    const x = await kur(), [ayiran, oteki] = await t.dagit(x.id, [5, 4]) as [number, number];
    await t.say(ayiran, 10, 5);
    await t.say(oteki, 10, 4);
    await t.karar((await t.ayir(ayiran, 30)).kayit, 'kabul');
    await t.say(oteki, 20, 4);
    assert.deepEqual(await t.duran(x), ['OP10 25', 'OP20 lotsuz -5', 'OP20 20']);
    await t.say(ayiran, 20, 5);
    assert.deepEqual(await t.duran(x), ['OP20 40']);
    await t.say(oteki, 30, 4);
    await t.say(ayiran, 30, 4);
    assert.deepEqual(await t.duran(x), []);
  });
  for (const sira of ['OP 20 sayılmadan', 'OP 20 sayıldıktan sonra'] as const) for (const [elle, adet, k] of [['5', 1, 'kabul'], ['20', 2, 'kabul'], ['20', 2, 'hurda']] as const) test(`${elle} kg elle verilmiş işte ${String(adet)} parça ${sira} ${k}: kalanın sayımı durmaz, satır kalmaz`, async () => {
    const x = await kur();
    await t.verildi(x, elle);
    await t.say(x.id, 10, 9);
    const h = await t.ayir(x.id, 30, adet), once = sira === 'OP 20 sayılmadan';
    if (once) await t.karar(h.kayit, k);
    await t.say(x.id, 20, 9);
    if (!once) await t.karar(h.kayit, k);
    assert.deepEqual(await t.duran(x), [`OP20 ${String(45 - Number(elle) - 5 * adet)}`]);
    await t.say(x.id, 30, 9 - adet);
    assert.deepEqual(await t.duran(x), []);
  });
  for (const ayiran of ['bölüm', 'üst iş'] as const) for (const k of ['kabul', 'hurda'] as const) test(`bölünmüş işte ${ayiran} ayırır, ${k}: öteki OP 20 sayınca eksi durur, ayıran sayınca kendi parçasıyla kapanır`, async () => {
    const x = await kur();
    await t.say(x.id, 10, 9);
    await t.bitir(x.id, 10);
    const bolum = await t.kolAyir(x.id, 2, 4), { surum } = (await t.sql<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [bolum]))[0]!;
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(bolum)}/birlesme-plani`, { birlesmeOpNo: null, surum });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const ustMu = ayiran === 'üst iş', [veren, oteki] = ustMu ? [x.id, bolum] : [bolum, x.id], [verenin, otekinin] = ustMu ? [5, 4] : [4, 5];
    await t.karar((await t.ayir(veren, 30)).kayit, k);
    await t.say(oteki, 20, otekinin);
    assert.deepEqual(await t.duran(x), [`OP10 ${String(5 * verenin)}`, 'OP20 lotsuz -5', `OP20 ${String(5 * otekinin)}`]);
    await t.say(veren, 20, verenin);
    assert.deepEqual(await t.duran(x), ['OP20 40']);
    await t.say(oteki, 30, otekinin);
    await t.say(veren, 30, verenin - 1);
    assert.deepEqual(await t.duran(x), []);
  });
  test('OP 20 başka istasyondaysa eksi, parça OP 30 istasyonunda teslim alınınca kapanır', async () => {
    const x = await kur(), ilk = t.istasyon();
    await t.baskaIstasyona(x.id);
    await t.sql('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = NULL WHERE uretim_emri_id = $1 AND op_no <> 20', [x.id, ilk]);
    const istasyonu = async (op: number): Promise<{ istasyon: number; konum: number }> => (await t.sql<{ istasyon: number; konum: number }>(
      'SELECT i.istasyon_id AS istasyon, k.id AS konum FROM uretim_emirleri_is_emri i JOIN stok_konum k ON k.istasyon_id = i.istasyon_id WHERE i.uretim_emri_id = $1 AND i.op_no = $2 ORDER BY k.id LIMIT 1', [x.id, op]))[0]!;
    const [on, yirmi] = [await istasyonu(10), await istasyonu(20)];
    const tasi = async (cikti: string, kaynak: number, hedef: number, miktar: string): Promise<void> => {
      const { partiId, statuId } = (await t.sql<{ partiId: number; statuId: number }>(
        'SELECT b.parti_id AS "partiId", b.statu_id AS "statuId" FROM stok_bakiye b JOIN recete_rota_statu s ON s.id = b.statu_id WHERE b.malzeme_id = $1 AND right(s.kaynak_adim, 2) = $2 AND b.parti_id IS NOT NULL AND b.miktar > 0', [x.ham, cikti]))[0]!;
      const g = await t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: x.ham, miktar, statuId, partiId, kaynak: { konumId: kaynak }, hedef: { istasyonId: hedef }, uretimEmriId: x.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      const a = await t.istek('yonetici', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: miktar });
      assert.equal(a.durum, 200, JSON.stringify(a.govde));
    };
    await t.say(x.id, 10, 9);
    await t.karar((await t.ayir(x.id, 30)).kayit, 'kabul');
    assert.deepEqual(await t.duran(x), ['OP10 45', 'OP20 lotsuz -5']);
    await tasi('10', on.konum, yirmi.istasyon, '45');
    await t.say(x.id, 20, 9);
    await tasi('20', yirmi.konum, on.istasyon, '45');
    assert.deepEqual(await t.duran(x), ['OP20 40']);
    await t.say(x.id, 30, 8);
    assert.deepEqual(await t.duran(x), []);
  });
});

describe('sayılmadan ayrılan parçanın eksisi, üretim lotu akışı kapalı (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = ortam('stok_kol_eksi_kapali', false);
  test('OP 20 sayılınca eksi kapanır, iş sonunda satır kalmaz', async () => {
    const x = await t.kur({ stok: '45' });
    await t.say(x.id, 10, 9);
    await t.karar((await t.ayir(x.id, 30)).kayit, 'kabul');
    await t.say(x.id, 20, 9);
    await t.say(x.id, 30, 8);
    assert.deepEqual(await t.duran(x), []);
  });
});
