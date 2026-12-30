import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, kararliSayimiSonuclandir, smartesSayimi } from '../uretim-emirleri/disari.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';

// Partide sayılan adet partinin adedini tutmayabilir, ana işin bitişi geri alınıp yeniden verilebilir, sayım kartsız kanaldan gelebilir.
// Ölçü iş bitince bakılır: ürün 9, artı ve eksi satır yok.
describe('5500: bölünen işin lotunda sayım farkı, geri alma ve kartsız sayım', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_sayim');
  type X = Awaited<ReturnType<typeof t.isAc>>;
  const isEmri = async (e: number, op: number): Promise<number> => (await t.s().tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!.id;
  const geriAl = async (e: number, op: number): Promise<void> => {
    const c = await t.istek<object>('yonetici', 'POST', `/adimli-emirler/${String(e)}/is-emirleri/${String(await isEmri(e, op))}/bitisi-geri-al`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const sonu = async (x: X, beklenen: Record<string, number>): Promise<void> => { await t.denetle(x, { olay: 'sonda' }); assert.deepEqual(await t.tablo(x), beklenen); };

  for (const r of [DUZ, ONCULLU]) {
    // Bir parti fazla, kardeşi eksik saymıştır: kardeş kapanınca fark kapanır.
    for (const [a, b] of [[6, 3], [4, 5]] as const) for (const ham of [false, true]) test(`${r.ad} rota, ${ham ? 'ham' : 'işlenmiş parça'}, 5 ve 4 bölünür, ${String(a)} ve ${String(b)} sayılır: artı ve eksi kalmaz`, async () => {
      const x = await t.isAc(r, 'terminal');
      if (!ham) await t.say(x, x.id, 10, 9);
      const [p1, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
      const oplar = ham ? [10, 20, 30, 40] : [20, 30, 40];
      const [fazla, eksik] = a > 5 ? [p1, p2] : [p2, p1];
      for (const op of oplar) {
        for (const [e, n] of [[p1, a], [p2, b]] as const) await t.olcusuzSay(e, op, n);
        // Ürün izinde parçanın kardeşten geldiği görünür; ayrılan pay da onunla geçer, kimse borçlu kalmaz.
        assert.deepEqual(await t.s().sorgu(
          `SELECT u.uretim_emri_id AS veren, l.uretim_emri_id AS alan, count(*)::int AS n FROM stok_uretim_lotu_soyu y JOIN stok_refakat_partisi u ON u.id = y.ust_refakat_partisi_id
             JOIN stok_refakat_partisi l ON l.id = y.alt_refakat_partisi_id WHERE u.uretim_emri_id = ANY($1) AND l.uretim_emri_id = ANY($1) GROUP BY 1, 2`, [[p1, p2]]), [{ veren: eksik, alan: fazla, n: 1 }], `OP${String(op)}`);
        assert.deepEqual(await t.s().sorgu('SELECT uretim_emri_id, statu_id, miktar FROM stok_pay WHERE malzeme_id = $1 AND miktar < 0', [x.ham]), [], `OP${String(op)}`);
      }
      await sonu(x, { 'p1 ürün': a, 'p2 ürün': b });
    });
    test(`${r.ad} rota, üç parti: biri 4, biri 2 sayıp bitirir; fark üçüncüsü bitince kapanır, önce değil`, async () => {
      const x = await t.isAc(r, 'terminal');
      await t.say(x, x.id, 10, 9);
      const [p1, p2, p3] = await t.dagit(x, x.id, [3, 3, 3]) as [number, number, number];
      const eksiler = async (): Promise<number> => (await t.s().tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE miktar < 0'))!.n;
      const once = await eksiler();
      await t.olcusuzSay(p1, 20, 4);
      await t.olcusuzSay(p2, 20, 2);
      assert.equal(await eksiler(), once + 1, 'üçüncü parti parçasını henüz sayacak');
      await t.olcusuzSay(p3, 20, 3);
      assert.equal(await eksiler(), once);
      for (const [e, n] of [[p1, 4], [p2, 2], [p3, 3]] as const) for (const op of [30, 40]) await t.olcusuzSay(e, op, n);
      await sonu(x, { 'p1 ürün': 4, 'p2 ürün': 2, 'p3 ürün': 3 });
    });
    test(`${r.ad} rota: ana iş 7 parçada bitirir, bitiş geri alınıp kalan 2 sayılır: kolun payı tamamlanır`, async () => {
      const x = await t.isAc(r, 'terminal');
      const kol = await t.kolAyir(x, x.id, 2, 4, 40);
      await t.basla(x.id, 10);
      await t.olay(x, 'altı', () => t.sayimYaz(x.id, 6));
      await t.olay(x, 'bitiş', () => t.bitir(x.id));
      await t.olay(x, 'geri alma', () => geriAl(x.id, 10));
      await t.olay(x, 'kalan iki', () => t.sayimYaz(x.id, 2));
      await t.olay(x, 'yeniden bitiş', () => t.bitir(x.id));
      assert.deepEqual(await t.tablo(x), { 'ana OP10': 5, 'kol OP10': 4 });
      await t.sirayla(x, kol, [20, 30], 4);
      await t.sirayla(x, x.id, [20, 30], 5);
      await t.denetle(x);
    });
    test(`${r.ad} rota: 5 ve 4 dağıtılır, sayılmadan geri katılır, 6 ve 3 yeniden dağıtılır`, async () => {
      const x = await t.isAc(r, 'terminal');
      await t.say(x, x.id, 10, 9);
      for (const p of await t.dagit(x, x.id, [5, 4])) await t.olay(x, 'geri katma', () => t.geriKat(x.id, p));
      assert.deepEqual(await t.tablo(x), { 'ana OP10': 9 });
      const q = await t.dagit(x, x.id, [6, 3], 'q');
      await t.sirayla(x, q[0]!, [20, 30, 40], 6);
      await t.sirayla(x, q[1]!, [20, 30, 40], 3);
      await sonu(x, { 'q1 ürün': 6, 'q2 ürün': 3 });
    });
  }
  for (const op of [null, 40]) test(`kol iptal edilir (${op === null ? 'ayrı ilerleyen' : 'ana işe katılacak'}): parçası ana lota döner, ana iş dokuzu sayar`, async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, op);
    await t.olay(x, 'iptal', () => t.iptal(kol));
    assert.deepEqual(await t.tablo(x), { 'ana OP10': 9 });
    await t.sirayla(x, x.id, [20, 30, 40], 9);
    await sonu(x, { 'ana ürün': 9 });
  });

  // Katılma operasyonunda iki lot vardır; kartsız kanal dokuzu tek kayıtta yazar.
  const onunde = async (): Promise<{ x: X; isEmriId: number }> => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, 40);
    await t.sirayla(x, kol, [20, 30], 4);
    await t.sirayla(x, x.id, [20, 30], 5);
    await t.makineVer(x.id);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), x.id));
    return { x, isEmriId: await isEmri(x.id, 40) };
  };
  test('SmartES dokuzu kartsız sayar: ürün 5 ve 4, iki lotun kendi ürünü; aynı hareket yeniden gelince değişmez', async () => {
    const { x, isEmriId } = await onunde();
    const gelen = (adet: number, onayKimligi: number) => t.tx((db) => smartesSayimi(db, t.yonetici(), x.id, { tur: 'saglam', adet }, { onayKimligi, isEmriId }));
    await gelen(1, 550001);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.id, 'onay'));
    await t.olay(x, 'sekiz', () => gelen(8, 550002));
    assert.deepEqual(await t.tablo(x), { 'ana ürün': 5, 'kol ürün': 4 });
    // Hareketin satırı bütün adedi taşır; ötekinin payı ilk karttan nakledilir, sayım 9'da kalır.
    assert.deepEqual((await t.s().sorgu<{ n: number }>("SELECT sum(adet)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam' GROUP BY refakat_partisi_id ORDER BY refakat_partisi_id", [isEmriId])).map((y) => y.n), [5, 4]);
    await t.olay(x, 'aynı hareket', () => assert.rejects(gelen(8, 550002), /uretim_sayimi_kaynak_tekil/));
    assert.deepEqual(await t.tablo(x), { 'ana ürün': 5, 'kol ürün': 4 });
  });
});
