// 5763: malzemesi elle verilmiş, partilere bölünmüş işte üst iş bir parçasını hatalı ayırıp karara bağlayınca partinin sayımı durmaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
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
      const m = (await sql<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'ORN', $2) RETURNING id", [`ORN-BA${String(makine += 1)}`, y.istasyon ?? t.istasyon()]))[0]!.id;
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
  return { ...t, sql, say, ayir, karar, bitir, duran };
}

for (const lotlu of [true, false]) describe(`elle verilmiş bölünen iş, üst iş parça ayırır, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 280_000 }, () => {
  const t = ortam(`stok_elle_ayrilan_${lotlu ? 'l' : 'x'}`, lotlu);
  // 65 kg'nin kg kadarı elle verilir; OP 10 biter, parti ayrı ilerler.
  const bolunmus = async (kg: number, stok = 65, parti = 4): Promise<{ x: Dizi; b: number }> => {
    const x = await t.kur({ stok: String(stok) });
    await t.verildi(x, String(kg));
    await t.say(x.id, 10, 9);
    await t.bitir(x.id, 10);
    const b = await t.kolAyir(x.id, 2, parti);
    const surum = (await t.sql<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [b]))[0]!.surum;
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(b)}/birlesme-plani`, { birlesmeOpNo: null, surum });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { x, b };
  };
  const kalan = [lotlu ? 'ham 20' : 'ham lotsuz 20'];

  for (const kg of [10, 30, 45]) for (const [k, adet] of [['kabul', 1], ['hurda', 2], ['sartli_kabul', 1]] as const) test(`${String(kg)} kg elle, ${k}, ${String(adet)} parça: parti sayılır, sonda satır kalmaz`, async () => {
    const { x, b } = await bolunmus(kg);
    await t.say(x.id, 20, 5);
    await t.karar((await t.ayir(x.id, 30, adet)).kayit, k);
    await t.say(b, 20, 4);
    await t.say(x.id, 30, 5 - adet);
    await t.say(b, 30, 4);
    assert.deepEqual(await t.duran(x), kalan);
  });
  test('kısım kısım sayım ve azaltma', async () => {
    const { x, b } = await bolunmus(45);
    await t.say(x.id, 20, 3);
    await t.karar((await t.ayir(x.id, 30)).kayit, 'kabul');
    await t.say(b, 20, 4);
    await t.say(b, 20, -2);
    await t.say(x.id, 20, 2);
    await t.say(b, 20, 2);
    await t.say(x.id, 30, 4);
    await t.say(b, 30, 4);
    assert.deepEqual(await t.duran(x), kalan);
  });
  test('önceki hâlden verilen, sonraki hâlin verileni sayılmaz', async () => {
    const { x, b } = await bolunmus(40, 65, 5);
    await t.say(x.id, 20, 1);
    await t.say(x.id, 30, 1);
    await t.say(x.id, 20, 2);
    await t.say(b, 20, 2);
    await t.say(b, 20, 3);
    await t.say(b, 30, 5);
    const h = await t.ayir(x.id, 30, 2);
    await t.say(x.id, 20, 1);
    await t.karar(h.kayit, 'hurda');
    await t.say(x.id, 30, 1);
    assert.deepEqual(await t.duran(x), kalan);
  });
});
