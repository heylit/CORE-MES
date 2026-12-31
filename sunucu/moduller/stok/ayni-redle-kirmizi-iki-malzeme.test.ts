// 5771: son operasyonun ikinci malzemesi kırmızıyken yapılan ürün, asıl parçanın reddinin yerine geçmez; sonradan gelen kırmızı parçanın ürünü de kırmızı olur.
// K n: istasyona n sağlam ikinci malzeme gelir ve kırmızıya alınır; Y n: sağlam kalır; W n, Z n: üçüncü malzemenin aynısı; R n: önceki operasyonda n parça kırmızıya alınır;
// G n, Gr n: n sağlam, n kırmızı parça yola çıkar; A: ilk teslim alınır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { partiKaliteDurumuYap } from './disari.ts';
import { sartliYoldaOrtami } from './sartli-yolda-ortak.test.ts';

describe('5771 iki malzemeli son operasyonda kırmızı ürün (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = sartliYoldaOrtami('stok_ayni_red_iki_malzeme');
  const ikinciMalzeme = async (emirId: number): Promise<number> => {
    const { id } = (await t.o().sahip.tek<{ id: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT gen_random_uuid()::text, tur, onek, (SELECT max(sira_no) + 1 FROM malzeme_katalog_karti k WHERE k.onek = m.onek), onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id
         FROM malzeme_katalog_karti m WHERE no = $1 RETURNING no::int AS id`, [t.yer.hm]))!;
    await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [emirId, id]);
    return id;
  };
  const getir = async (emirId: number, malzemeId: number, miktar: string, kirmizi: boolean): Promise<void> => {
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar, konumId: t.yer.depo.konum }] }));
    const partiId = (await t.o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!.id;
    const { teslim } = await t.olur(t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId, miktar, statuId: null, partiId, kaynak: { konumId: t.yer.depo.konum }, hedef: { istasyonId: t.yer.freze.id }, uretimEmriId: emirId, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    await t.al({ ...teslim, miktar });
    if (!kirmizi) return;
    const { id } = await t.kisi('yonetici');
    for (const b of await t.o().vt.sorgu<{ partiId: number; miktar: string }>(
      `SELECT parti_id::int AS "partiId", miktar::text AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = 'serbest' AND miktar > 0 AND parti_id IS NOT NULL`, [malzemeId, t.yer.freze.konum],
    )) await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: b.partiId, hedef: 'red', aciklama: 'ORN karar', satirlar: [{ konumId: t.yer.freze.konum, statuId: null, kaliteDurumu: 'serbest', miktar: b.miktar }] }));
  };
  // Ürün [serbest, bekleyen, red].
  for (const [olaylar, urun] of [
    ['10+5 G2 A K2 20+2 R3 Gr3 Y3 20+3 A', [0, 0, 5]],
    ['10+5 G2 A K2 20+2 G3 Y3 20+3 A', [3, 0, 2]],
    ['10+6 G2 A K2 20+2 R3 Gr3 G1 Y4 20+4 A A', [1, 0, 5]],
    ['10+6 G2 A K2 20+2 R2 Gr2 G2 Y4 20+4 A A', [2, 0, 4]],
    ['10+6 G4 A K2 Z2 20+2 Y2 W2 20+2 R2 Gr2 Y2 Z2 20+2 A', [0, 0, 6]],
    ['10+6 G3 A K1 Z1 20+1 Y1 W1 20+1 Y1 Z1 20+1 R3 Gr3 Y3 Z3 20+3 A', [1, 0, 5]],
  ] as const) test(olaylar, async () => {
    const [ilk, ...sonra] = olaylar.split(' '), { e } = await t.kos(ilk!, { adimlar: 2 }), hm2 = await ikinciMalzeme(e.id), hm3 = /[WZ]/.test(olaylar) ? await ikinciMalzeme(e.id) : hm2, yolda: Awaited<ReturnType<typeof t.gonder>>[] = [];
    for (const olay of sonra) {
      const [, ne, adet] = /^(Gr|[GRAKYWZ])(\d*)$/.exec(olay) ?? [], n = Number(adet);
      if (ne === undefined) await t.yurut(e, olay);
      else if (ne === 'A') await t.al(yolda.shift()!);
      else if (ne === 'R') await t.cevir(e, 10, 'serbest', 'red', n, 'ilk');
      else if (ne === 'G' || ne === 'Gr') yolda.push(await t.gonder(e, ne === 'G' ? 'serbest' : 'red', n));
      else await getir(e.id, ne === 'W' || ne === 'Z' ? hm3 : hm2, String(n), ne === 'K' || ne === 'W');
    }
    assert.deepEqual(await t.urunu(e), urun);
  });
});
