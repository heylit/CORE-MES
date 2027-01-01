// 5834: alt parçaya sonradan verilen karar; üst işin ham maddesi, uygunsuzluğu ya da öteki operasyonu da karar beklerken, iş kapanmış ya da iptalken,
// kararla sayım aynı anda gelirken ve alt işin elindeki parça çıkmışken. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import type { Cift } from './alt-parca-ortak.test.ts';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';

describe('alt parçaya sonradan verilen karar, öteki kararlar ve yarış', { timeout: 280_000 }, () => {
  const t = kararliAltParcaOrtami('alt_parca_sonradan_dur');
  before(() => t.yeniFreze());
  const hali = async (c: Cift): Promise<string> => (await t.hal(c)).split(' ')[0]!;
  const elle = async (g: { malzemeId: number; kaynak: 'serbest' | 'karar_bekliyor'; hedef: 'serbest' | 'red' | 'karar_bekliyor'; adet: number }): Promise<{ partiId: number; konumId: number }> => {
    const kisi = (await t.kisi('yonetici')).id;
    const [y] = await t.sql<{ partiId: number; konumId: number }>('SELECT parti_id::int AS "partiId", konum_id::int AS "konumId" FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = $2 AND statu_id IS NULL AND miktar >= $3 ORDER BY id LIMIT 1', [g.malzemeId, g.kaynak, g.adet]);
    await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: y!.partiId, hedef: g.hedef, aciklama: 'ORN elle', satirlar: [{ konumId: y!.konumId, statuId: null, kaliteDurumu: g.kaynak, miktar: String(g.adet) }] }));
    return y!;
  };
  const adimlar = async (c: Cift, dizi: string): Promise<void> => { for (const o of dizi.split(' ')) await t.adim(c, o); };
  // Üst iş tutulurken iki komut sırayla başlar, bırakılınca birlikte sürer. Hiçbiri hata almaz.
  const birlikte = async (c: Cift, ...isler: (() => Promise<unknown>)[]): Promise<void> => {
    const suren: Promise<unknown>[] = [];
    await t.o().sahip.tx(async (db: Db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [c.ust.is.id]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      for (const [i, is] of isler.entries()) { suren.push(is()); await kilitteBekleyenler(t.o().sahip, pid, i + 1); }
    });
    await Promise.all(suren);
  };

  for (const lotlu of [true, false]) {
    const ad = `lot akışı ${lotlu ? 'açık' : 'kapalı'}`;
    for (const karar of ['onay', 'ret'] as const) for (const once of ['karar', 'sayım'] as const) for (const g of ['G ', '']) test(`K12 karar ile üst işin sayımı aynı anda, önce ${once} (${ad}, ${karar}, ${g === '' ? 'taşınmamış' : 'taşınmış'})`, async () => {
      const c = await t.kur(lotlu, 0), isler = [() => t.adim(c, `A${karar}`), () => t.adim(c, 'u30+3')];
      await adimlar(c, `${g}u10+6 u20+6 u30+3`);
      await birlikte(c, ...(once === 'karar' ? isler : isler.toReversed()));
      assert.equal(await hali(c), karar === 'ret' ? '0/0/0/6' : '6/0/0/0');
      await t.defter();
    });
    test(`K18 alt parça onaylanır, ham madde hâlâ kararsız: ürün bekler (${ad})`, async () => {
      const c = await t.kur(lotlu, 0), ham = await t.kart('hammadde');
      await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [c.ust.is.id, ham]);
      await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '6', konumId: c.ust.yer.konum }] }));
      await elle({ malzemeId: ham, kaynak: 'serbest', hedef: 'karar_bekliyor', adet: 6 });
      await adimlar(c, 'G u10+6 u20+6 u30+6 Aonay');
      assert.equal(await hali(c), '0/0/6/0');
      await t.defter();
    });
    test(`K20 alt işin ikinci operasyonu da kararını bekliyorsa ürün bekler (${ad})`, async () => {
      const c = await t.temelKur(lotlu);
      for (const op of [20, 10]) await t.adimaSay(c.alt.is, op, -6);
      for (const op of [10, 20]) await t.adimaSay(c.alt.is, op, 6, true);
      await t.basla(c.ust);
      await adimlar(c, 'G u10+6 u20+6 u30+6 Aonay');
      assert.equal(await hali(c), '0/0/6/0');
      await t.kararVer(c.alt.is, 20, 'onay');
      assert.equal(await hali(c), '6/0/0/0');
      await t.defter();
    });
    for (const karar of ['onay', 'ret'] as const) {
      test(`K26 üst iş kapanmış ya da iptalken karar hata vermez, kapanmışın ürünü uyar (${ad}, ${karar})`, async () => {
        for (const durum of ['bitti', 'iptal'] as const) {
          const c = await t.kur(lotlu, 0);
          await adimlar(c, 'G u10+6 u20+6 u30+6');
          if (durum === 'bitti') for (const op of [10, 20, 30]) await t.bitir(c.ust.is.id, await t.isEmriNo(c.ust.is.id, op));
          else await t.o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL, saglam_adet = NULL WHERE id = $1", [c.ust.is.id]);
          await t.adim(c, `A${karar}`);
          const son = await hali(c);
          if (durum === 'bitti') assert.equal(son, karar === 'ret' ? '0/0/0/6' : '6/0/0/0');
          else assert.ok([karar === 'ret' ? '0/0/0/6' : '6/0/0/0', '0/0/6/0'].includes(son), son);
        }
        await t.defter();
      });
      test(`K29 alt işte kalan 3 parça hurdaya çıkmışken karar üst işin 3 parçasınadır (${ad}, ${karar})`, async () => {
        const c = await t.kur(lotlu, 0);
        const [d] = await t.duran(c);
        await t.teslimAl(await t.gonder(c, d!.kalite, 3, null, { istasyonId: c.ust.yer.id }), 3);
        await adimlar(c, 'u10+3 u20+3 u30+3');
        const kisi = (await t.kisi('yonetici')).id;
        await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: c.alt.parti, hedef: karar === 'onay' ? 'red' : 'serbest', aciklama: 'ORN elle', satirlar: [{ konumId: c.alt.konum, statuId: null, kaliteDurumu: 'karar_bekliyor', miktar: '3' }] }));
        await t.o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2', [c.ust.is.id, c.alt.urun]);
        await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: c.alt.urun, konumId: c.alt.konum, partiId: c.alt.parti, miktar: '3', cikisNedeni: karar === 'onay' ? 'fire' : 'diger', aciklama: 'ORN çıkış', kaliteDurumu: karar === 'onay' ? 'red' : 'serbest' }));
        const uyari = await t.kararVer(c.alt.is, 10, karar);
        if (karar === 'onay') assert.equal(uyari, '');
        else assert.match(uyari, /^3 adet stokta bulunamadı: /);
        assert.equal((await t.sql<{ k: string; m: number }>('SELECT kalite_durumu AS k, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1', [c.ust.mamul])).map((x) => `${x.k} ${String(x.m)}`).join(), karar === 'onay' ? 'serbest 3' : 'red 3');
        await t.defter();
      });
    }
  }
});
