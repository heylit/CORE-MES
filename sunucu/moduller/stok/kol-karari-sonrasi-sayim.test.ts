// 5751: bölünen işin kolunda ayrılan parça kabul edilince sonraki adımı bekleyen lotu üst işin adına açılır. O adımı geçmiş lot, üst işin
// sayımında aday değildir: sayım kart istemez. Rota OP 10, 20, 30. Adetler [serbest, bekleyen, red, şartlı]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hataliKarariVer, isEmriKaynagiYaz } from '../uretim-emirleri/disari.ts';
import { basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

describe('5751 kolun kararından sonra üst işin sayımı (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = basOperasyonOrtami('stok_kol_sayim');
  const { halde, o, olur } = t;
  const adim = async (id: number, op: number): Promise<{ id: number; sira: number; makine: number }> => (await o().vt.tek<{ id: number; sira: number; makine: number }>(
    'SELECT id::int AS id, sira::int AS sira, makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2 ORDER BY sira DESC LIMIT 1', [id, op]))!;
  // 9 parça OP 10'u geçer; 4'ü OP 20'de kola ayrılır, kol 2'sini sayar, ikisi ölçümle ayrılır ve karar alır.
  const kur = async (karar: HataliKarari): Promise<{ e: Emir; kol: Emir }> => {
    const e = await t.ac({ es: true, baslat: 10, lotlu: true }), yonetici = await t.kisi('yonetici');
    await t.yurut(e, '10+9');
    await t.hamKalsin(e, 0);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 9 WHERE uretim_emri_id = $1 AND op_no = 10", [e.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 9 WHERE id = $1', [e.id]);
    const surum = (await o().vt.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [e.id]))!.s;
    const c = await olur(t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: (await adim(e.id, 20)).sira, adet: 4, surum, birlesmeOpNo: 30 }));
    const kol = { ...e, id: c.altEmirId }, is = (await adim(kol.id, 20)).id, makineId = await t.makineEkle(e.ist.id);
    await t.tx((db) => isEmriKaynagiYaz(db, yonetici, is, { tur: 'makine', id: makineId }));
    await t.adimaBasla(kol, 20);
    await t.adimaSay(kol, 20, 2);
    const { makine } = await adim(kol.id, 20), { id } = await t.dogru(await t.olc(kol, false, { op: 20, makine }));
    await olur(t.karar(id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' }));
    await t.olc(kol, true, { op: 20, makine });
    const kayit = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [kol.id]))!.id;
    await t.tx((db) => hataliKarariVer(db, yonetici, kayit, { karar, not: 'ORN not', ncrKimlik: null }));
    return { e, kol };
  };

  for (const [karar, ilk, son] of [['kabul', [2, 0, 0, 0], [9, 0, 0, 0]], ['sartli_kabul', [0, 0, 0, 2], [7, 0, 0, 2]]] as const) {
    test(`${karar}: üst iş kart okutmadan sayar, sayım kendi lotuna yazılır`, async () => {
      const { e, kol } = await kur(karar);
      assert.deepEqual([await halde(10), await halde(20)], [[7, 0, 0, 0], ilk]);
      await t.adimaBasla(e, 20);
      await t.adimaSay(e, 20, 5);
      await t.adimaSay(kol, 20, 2);
      assert.deepEqual([await halde(10), await halde(20)], [[0, 0, 0, 0], son]);
      const lotlar = await o().vt.sorgu<{ m: number }>(
        `SELECT sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
          WHERE r.uretim_emri_id = $1 AND b.miktar <> 0 GROUP BY r.id ORDER BY 1`, [e.id]);
      assert.deepEqual(lotlar.map((x) => x.m), [2, 5], 'kararla ayrılan ikisi kendi lotunda kalır');
    });
  }
  test('sayılacak parça kalmayınca fazla sayımın lotu yine sorulur', async () => {
    const { e } = await kur('kabul');
    await t.adimaBasla(e, 20);
    await t.adimaSay(e, 20, 5);
    await assert.rejects(t.adimaSay(e, 20, 1), /birden çok üretim lotu/u);
  });
});
