import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5622: ürünün şartı son operasyonda giren yan malzemesinden de gelir. Sayım azaltılınca o şart parçaya geçmez; şartlı olan parça ise şartını korur.
// Veriler uydurmadır.
describe('yan malzemesi şartlı ürünün sayımı azaltılınca parça kendi kalitesiyle döner (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { adimaBasla, adimaSay, emirAc, gecir, istasyon, kararVer, kisi, malKabul, o, statu, tx, yeniFreze, yer } = gecenKararOrtami('stok_sartli_geri_yan');
  // OP 10'da `saglam` onaylı, `bekleyen` ilk parça kararını bekleyen; hepsi OP 20'de yan malzemeyle ürün olur. Sonra devam: 'onay' OP 10'un kararı, 'iyi'
  // yan malzemenin kabulü, sayı OP 20'nin sayımı. Döner: OP 10'dan duran parça ve ürün, kaliteyle.
  const kos = async (saglam: number, bekleyen: number, devam: string, parcaSartli = false): Promise<Record<string, number>[]> => {
    await yeniFreze();
    const e = await emirAc(35, { op30: await istasyon('talasli'), op20Ham: true, adimlar: 2 }), yan = await malKabul({ ...e, ist: yer.freze }, '60'), { id } = await kisi('yonetici');
    const cevir = (g: { malzemeId: number; partiId: number; statuId: number | null; kaynak: 'serbest' | 'sartli'; hedef: 'serbest' | 'sartli'; miktar: bigint }): Promise<unknown> =>
      tx((db) => kaliteDegistir(db, id, { ...g, konumId: yer.freze.konum, uretimEmriId: null, aciklama: 'ORN giriş kontrolü' }));
    for (const op of [10, 20]) await adimaBasla(e, op);
    await cevir({ malzemeId: yer.hm, partiId: yan, statuId: null, kaynak: 'serbest', hedef: 'sartli', miktar: 60_000n });
    if (saglam > 0) {
      await adimaSay(e, 10, saglam);
      await gecir(e, saglam);
      if (parcaSartli) await cevir({ malzemeId: yer.hm, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: BigInt(saglam) * 1000n });
    }
    await adimaSay(e, 10, bekleyen, true);
    await gecir(e, bekleyen, 'karar_bekliyor');
    await adimaSay(e, 20, saglam + bekleyen);
    for (const x of devam.split(' ')) {
      if (x === 'onay') await kararVer(e, 10, 'onay');
      else if (x === 'iyi') {
        const kalan = (await o().vt.tek<{ m: number }>("SELECT sum(miktar)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 AND kalite_durumu = 'sartli'", [yan]))!.m;
        await cevir({ malzemeId: yer.hm, partiId: yan, statuId: null, kaynak: 'sartli', hedef: 'serbest', miktar: BigInt(kalan * 1000) });
      } else await adimaSay(e, 20, Number(x));
    }
    const oku = async (kosul: string, p: number): Promise<Record<string, number>> => Object.fromEntries((await o().vt.sorgu<{ q: string; m: number }>(
      `SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE miktar <> 0 AND ${kosul} GROUP BY 1`, [p])).map((x) => [x.q, x.m]));
    return [await oku('parti_id = $1 AND statu_id IS NOT NULL', e.parti), await oku('parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1)', e.id)];
  };
  for (const [saglam, bekleyen, devam, beklenen] of [
    [3, 2, 'onay -5', [{ serbest: 5 }, {}]],
    [3, 2, 'onay -4', [{ serbest: 4 }, { sartli: 1 }]],
    [0, 4, 'onay -1 -3', [{ serbest: 4 }, {}]],
    [3, 2, 'onay -5 iyi 5', [{}, { serbest: 5 }]],
    [3, 2, 'onay iyi -5 5 -5', [{ serbest: 5 }, {}]],
  ] as const) test(`parça sağlam, ${String(saglam)}+?${String(bekleyen)} ${devam}`, async () => { assert.deepEqual(await kos(saglam, bekleyen, devam), beklenen); });
  test('parçanın üçü de yan malzeme de şartlı: üç parça şartlı döner, onaylanan ikisi serbest', async () => {
    assert.deepEqual(await kos(3, 2, 'onay -5', true), [{ serbest: 2, sartli: 3 }, {}]);
    assert.deepEqual(await kos(3, 2, 'onay -5 iyi 5', true), [{}, { serbest: 2, sartli: 3 }]);
  });
});
