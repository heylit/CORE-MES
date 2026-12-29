// 5511: işin parçası partiye, kola ya da hatalı kayda ayrılmışken de girdi önce sağlam parçadır. OP 10 ve OP 20 parçası [serbest, bekleyen, red].
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { alisSirasiOrtami, DUZENLER, type Duzen } from './alis-sirasi-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';

describe('5511 bölünen ve hatalı ayrılan işte girdinin sırası (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = alisSirasiOrtami('stok_alis_sirasi_kol');
  const { adimaBasla, adimaSay, basla, bitir, hataliKarari, isEmriNo, yurut } = t;
  const ac = async (d: Duzen, olaylar: string): Promise<Emir> => { const e = await t.isAc(d, { baslat: 10 }); await yurut(e, olaylar); return e; };
  const gorunen = async (): Promise<number[][]> => [await t.op10(), await t.op20()];
  // Ana iş OP 20'yi sayar.
  const say = async (e: Emir, adet: number): Promise<number[][]> => { await adimaBasla(e, 20); await adimaSay(e, 20, adet); return gorunen(); };

  for (const duzen of DUZENLER) {
    test(`S18: ayrılan parti de kalan iş de önce sağlam parçayı alır (${duzen.ad})`, async () => {
      const e = await ac(duzen, '10?4 10ret 10+31');
      await bitir(e.id, await isEmriNo(e.id, 10));
      const kol = { ...e, id: await t.kolAyir(e.id, 10) };
      assert.deepEqual(await say(kol, 8), [[23, 0, 4], [8, 0, 0]]);
      assert.deepEqual(await say(e, 10), [[13, 0, 4], [18, 0, 0]]);
    });
    test(`S19: yeniden işlenip işe katılan parça da işin sağlamıdır, kırmızıdan önce gider (${duzen.ad})`, async () => {
      const e = await ac(duzen, '10?4 10ret 10+14'), k = await t.ayir(e.id, 2);
      await t.reworkYap(k, 2);
      await basla(k.kol);
      await t.say(k.kol, 2);
      await bitir(k.kol);
      assert.deepEqual(await say(e, 16), [[0, 0, 4], [16, 0, 0]]);
    });
    for (const [ne, once, sonra] of [['kabul', [16, 0, 4], [6, 0, 4]], ['hurda', [14, 0, 4], [4, 0, 4]]] as const) test(`S20: hatalı parçanın kararı (${ne}) kendi parçasını taşır; kalan sayım sağlamdan alır (${duzen.ad})`, async () => {
      const e = await ac(duzen, '10?4 10ret 10+14'), k = await t.ayir(e.id, 2);
      await hataliKarari(k, ne);
      assert.deepEqual(await gorunen(), [once, [0, 0, 0]]);
      assert.deepEqual(await say(e, 10), [sonra, [10, 0, 0]]);
    });
    test(`S21: sağlam sayılmışlardan ayrılan hatalı parça hurda olunca da aynıdır (${duzen.ad})`, async () => {
      const e = await ac(duzen, '10?4 10ret 10+16');
      const c = await t.olur(t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, {
        hurdaNedeniKodu: 'ORN-HN', adet: 2, isEmriId: await isEmriNo(e.id, 10), sayilmayanNedeni: 'ORN sağlam sayılmıştı', saglamdan: true }));
      await hataliKarari({ kayit: c.kayitId, kol: c.hedefEmir.id }, 'hurda');
      assert.deepEqual(await say(e, 10), [[4, 0, 4], [10, 0, 0]]);
    });
    test(`S22: lotun bir kısmı uygunsuzlukla kırmızıya alınınca kalan sağlam önce gider (${duzen.ad})`, async () => {
      const e = await ac(duzen, '10+16'), { id } = await t.kisi('yonetici');
      await t.tx((db) => partiKaliteDurumuYap(db, id, {
        partiId: e.parti, hedef: 'red', aciklama: 'ORN uygunsuzluk', uretimEmriId: e.id, satirlar: [{ konumId: e.ist.konum, statuId: t.statu.get(10)!, kaliteDurumu: 'serbest', miktar: '5' }] }));
      assert.deepEqual(await say(e, 10), [[1, 0, 5], [10, 0, 0]]);
      await yurut(e, '20+3');
      assert.deepEqual(await gorunen(), [[0, 0, 3], [11, 0, 2]]);
    });
  }
  test('S27: defter ve parça geçişi tutar', () => t.tutarli(false));
});
