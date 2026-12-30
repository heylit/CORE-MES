// 5586 ek: iki ayar aynı sonucu verir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isizCikar, kararEksisiOrtami, type Emir, type Yer } from './karar-eksisi-ortak.test.ts';
describe('geri dönen lot: öteki işin payı ve bölünmüş iş (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = kararEksisiOrtami('geri_donen_pay');
  const akis = (acik: boolean) => t.o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', $1, (SELECT min(id) FROM kisi)) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", [String(acik)]);
  const ham = async (konum: number) => (await t.o().vt.tek<{ m: number }>('SELECT COALESCE(sum(miktar),0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL', [t.yer.hm, konum]))!.m;
  const lotu = async (konum: number, emir: readonly number[]): Promise<{ p: number; m: number }[]> => t.o().vt.sorgu('SELECT b.parti_id::int AS p, b.miktar::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.statu_id IS NULL AND b.miktar > 0 AND r.uretim_emri_id = ANY($3::int[]) ORDER BY 1', [t.yer.hm, konum, [...emir]]);
  const git = async (e: Emir, m: number, partiId: number, a: Yer, b: Yer, al = m) => t.alindi(await t.gonder(e, m, { statuId: null, partiId, kaynak: { konumId: a.konum }, hedef: { konumId: b.konum } }), al);
  const cik = (konumId: number, partiId: number, m: number) => isizCikar(t.o().vt, { malzemeId: t.yer.hm, konumId, partiId, statuId: null as unknown as number }, m, t.kisiler.get('yonetici')!);
  for (const kimden of ['A', 'B'] as const) test(`depodan işin adı yazılmadan eksilen parçadan kalan öteki açık işindir, bu işin eksisini kapatmaz (${kimden})`, async () => {
    const kos = async (acik: boolean) => {
      await akis(acik); await t.yeniFreze();
      const d = t.yer.depo, A = await t.emirAc(9, { hamYeri: d }), B = await t.emirAc(9, { parti: A.parti });
      await t.basla(A.id); await t.basla(B.id);
      for (const [e, m] of [[A, 5], [B, 4]] as const) { await git(e, m, e.parti, d, e.ist); await git(e, m, acik ? (await lotu(e.ist.konum, [e.id]))[0]!.p : e.parti, e.ist, d); }
      await t.say(A.id, 5);
      await cik(d.konum, A.parti, acik ? 30 : 33); if (acik) await cik(d.konum, (await lotu(d.konum, [(kimden === 'A' ? A : B).id]))[0]!.p, 3);
      await git(A, 1, A.parti, d, A.ist);
      return [await ham(d.konum), await ham(A.ist.konum), await ham(B.ist.konum)];
    };
    assert.deepEqual([await kos(false), await kos(true)], [[4, -2, 0], [4, -2, 0]]);
  });
  test('iş bölündükten sonra dönen malzeme, döndüren kolun eksisini iki ayarda aynı kapatır', async () => {
    for (const kim of ['ana', 'kol', 'anaDonKolSay'] as const) for (const al of [3, 1]) {
      const kos = async (acik: boolean) => {
        await akis(acik); await t.yeniFreze();
        const d = t.yer.depo, A = await t.emirAc(9, { hamYeri: d }); await t.basla(A.id);
        await git(A, 5, A.parti, d, A.ist); await git(A, 5, acik ? (await lotu(A.ist.konum, [A.id]))[0]!.p : A.parti, A.ist, d);
        const K = { ...A, id: await t.kolAyir(A.id, 4, 20, 1, A.ist) }; await t.basla(K.id);
        const izler: number[][] = []; const iz = async () => { await t.denge(); izler.push([await ham(d.konum), await ham(A.ist.konum)]); };
        if (kim === 'kol') { await git(K, 3, A.parti, d, A.ist); await git(K, 3, acik ? (await lotu(A.ist.konum, [K.id]))[0]!.p : A.parti, A.ist, d); }
        const s = kim === 'ana' ? A : K; await iz();
        await t.say(s.id, 4); await iz();
        await git(s, 3, A.parti, d, A.ist, al); await iz();
        await t.say((s === A ? K : A).id, 2); await iz();
        await git(s === A ? K : A, 2, A.parti, d, A.ist, 1); await iz();
        return izler;
      };
      const kapali = await kos(false);
      if (kim === 'ana') assert.deepEqual(kapali[2], [35, 1]);
      // Bölünürken depodaki lotun 4'ü kola geçer (5500): ana yalnız kendi 1'ini alır, kolun kalan eksisi kendi gelecek malzemesiyle kapanır.
      const beklenen = kim === 'ana' ? [...kapali.slice(0, 2), [36, 0], [36, -2], [35, -1]] : kapali;
      assert.deepEqual(await kos(true), beklenen, `${kim}, ${String(al)} alındı`);
    }
  });
});
