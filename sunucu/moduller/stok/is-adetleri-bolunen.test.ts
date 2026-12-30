import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { IslerCevabi, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { HAZIR_KALMADI, ONCE_GONDERILIR, OTEKI_SATIRDAN_GIDER } from './kurallar.ts';

// 5695: bölünen, birleşen, onayla fazla giden ve sayımı sonradan azalan işte Depo işlerinin adetleri ve düğmeleri. İş 9 adettir, siparişi üst
// işin adımındadır. Veriler uydurmadır.
const UC: DalAdimi[] = [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }];

describe('5695: bölünen ve fazla giden işte depo işlerinin adetleri (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = fasonOrtami('stok_is_adetleri_bolunen');
  const { o, istek, say, gidis, isKur, adimi, dagit } = t;
  before(() => t.karantinaAc());
  const siparisli = async () => {
    const x = await isKur({ adimlar: UC });
    await say(x.k.id, 9, 0, 10);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [await t.hizmetSiparisi(x.firma), x.isEmriId]);
    return x;
  };
  const satirlar = async (...emirler: number[]): Promise<IsSatiri[]> => {
    const c = await istek<IslerCevabi>('yonetici', 'GET', '/stok/isler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.satirlar.filter((s) => s.tur !== 'transfer' && s.emir != null && emirler.includes(s.emir.id));
  };
  const ozet = (s: IsSatiri) => [s.anahtar.split(':')[0], [s.adetler?.hazir, s.adetler?.giden, s.adetler?.donen, s.adetler?.firmada], s.eylemler.map((e) => e.anahtar).filter((e) => e !== 'alana-al'), (s.pasifEylemler ?? []).map((p) => p.neden)];
  const sirali = async (...emirler: number[]) => (await satirlar(...emirler)).map(ozet).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

  test('parça gittikten sonra bölünen işte giden ana işte kalır, kalanı partilerdedir: sipariş satırında hazır ile gidenin toplamı işin adedidir', async () => {
    const x = await siparisli();
    await gidis(x, 4);
    const [a, b] = await dagit(x.k.id, [3, 2]) as [number, number];
    const partide = (adet: number) => ['fasona', [adet, 0, 0, 0], ['fasona-gonder'], [ONCE_GONDERILIR]];
    assert.deepEqual(await sirali(x.k.id, a, b), [partide(2), partide(3), ['siparis', [5, 4, 0, 4], ['kabul-et'], [OTEKI_SATIRDAN_GIDER]]]);
    await gidis({ ...x, isEmriId: await adimi(a, 20) }, 3);
    assert.deepEqual(await sirali(x.k.id, a, b), [partide(2), ['fasonda', [0, 3, 0, 3], ['kabul-et'], [HAZIR_KALMADI]], ['siparis', [2, 7, 0, 7], ['kabul-et'], [OTEKI_SATIRDAN_GIDER]]]);
  });

  test('önceki operasyonun sayımı gidene kadar düzeltilince Hazır 0 olur; gidenin altına zaten düşürülemez', async () => {
    const x = await siparisli();
    await gidis(x, 4);
    assert.deepEqual(await sirali(x.k.id), [['fason', [5, 4, 0, 4], ['fasona-gonder', 'kabul-et'], []]]);
    const sayim = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'saglam' AND NOT duzeltme ORDER BY adet DESC, id LIMIT 1", [x.k.id]))!.id;
    const duzelt = async (adet: number) => (await istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/elle-duzeltme`, { sayimId: sayim, adet, hurdaNedeniId: null, neden: 'ORN yanlış sayılmış' })).durum;
    assert.deepEqual([await duzelt(2), await duzelt(3)], [400, 200], 'ilk parça ayrı sayılmıştır');
    assert.deepEqual(await sirali(x.k.id), [['siparis', [0, 4, 0, 4], ['kabul-et'], [HAZIR_KALMADI]]]);
  });

  test('onayla fazla gönderilen işte Hazır 0, Firmada gidenin hepsi', async () => {
    const x = await siparisli();
    assert.equal(await gidis(x, 11, { engelOnayi: true }), 0);
    assert.deepEqual(await sirali(x.k.id), [['siparis', [0, 11, 0, 11], ['kabul-et'], [HAZIR_KALMADI]]]);
  });
});
