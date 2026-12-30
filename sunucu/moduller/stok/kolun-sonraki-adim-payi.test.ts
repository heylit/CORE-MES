// 5725: dağıtılmış işte parti ilk operasyonu yaptıktan sonra hatalı parça ayırır, eksik ham madde sonra gelir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

describe('partinin sonraki operasyonda ayırdığı parça ve ham madde payı (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = fasonOrtami('stok_kol_sonraki_pay', { lotlu: true });
  let makine = 0;
  // Operasyonlar aynı anda açık kalır: her birine ayrı makine verilir.
  const ayriMakine = async (emirId: number): Promise<void> => {
    for (const { id } of await t.o().sahip.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND fason_firma_id IS NULL", [emirId])) {
      const m = (await t.o().sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'ORN', $2) RETURNING id", [`ORN-SP${String(makine += 1)}`, t.istasyon()]))!.id;
      await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE id = $1', [id, m]);
    }
  };
  const ayir = async (emirId: number, op: number, karar: 'red' | 'rework' | null): Promise<void> => {
    const isEmriId = await t.adimi(emirId, op);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), emirId, undefined, undefined, isEmriId));
    const h = await t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(emirId)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1, isEmriId, sayilmayanNedeni: 'ORN sayım sonra yazılacak' });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    if (karar !== null) await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar, not: 'ORN not', ncrKimlik: null }));
  };
  // 9 parça, parça başına 5 kg; önce 30, sonra 15 kg gelir. 4 parçalık öteki partinin payı 20 kg'dır.
  const otekininHami = async (malzemeId: number, oteki: number): Promise<string> => Number((await t.o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id = $1 AND r.uretim_emri_id = $2`, [malzemeId, oteki]))!.m).toFixed(1);

  for (const [op, karar] of [[20, null], [20, 'rework'], [30, null], [30, 'rework'], [30, 'red']] as const) test(`OP ${String(op)}'de ayrılan (${karar ?? 'karar bekler'}): öteki partinin payından almaz`, async () => {
    const k = await t.kur({ stok: '30' }), [parti, oteki] = await t.dagit(k.id, [5, 4]);
    await ayriMakine(parti!);
    await t.basla(parti!, 10);
    await t.sayimYaz(parti!, 2);
    await ayir(parti!, op, karar);
    await t.lotluVer(k.id, k.ham, '15');
    assert.equal(await otekininHami(k.ham, oteki!), '20.0');
  });
  for (const karar of [null, 'red'] as const) test(`OP 20 fasondan dönünce OP 30'da ayrılan (${karar ?? 'karar bekler'}): öteki partinin payından almaz`, async () => {
    const x = await t.isKur({ stok: '30' }), [parti, oteki] = await t.dagit(x.k.id, [5, 4]);
    await ayriMakine(parti!);
    await t.basla(parti!);
    await t.sayimYaz(parti!, 2);
    const fason = { ...x, isEmriId: await t.adimi(parti!, 20) };
    await t.gidis(fason, 3);
    await t.donusYazildi(fason, 3);
    await t.istasyonaAl(x);
    await ayir(parti!, 30, karar);
    await t.lotluVer(x.k.id, x.k.ham, '15');
    assert.equal(await otekininHami(x.k.ham, oteki!), '20.0');
  });
});
