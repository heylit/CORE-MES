import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { adimNeredenYerleri } from './disari.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';

// 5019: dallı rotada hatalı parçanın kolu, dal sonunda kart çıkaran rota ve bölünmüş işi okuyan yerler. Dallı bölmenin ana dizileri
// dalli-bolme.test.ts dosyasındadır; K numaraları kabul maddeleridir. Bir adette 5 kg hammadde (dal A) ve 2 kg ikinci malzeme (dal B).
const IKI_DAL: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [10, 20] }];

describe('5019 dallı rotada hatalı parça, çıktılı dal ve okuyan yerler (gerçek PostgreSQL)', () => {
  const t = ellePayiOrtami('stok_dalli_bolme_kol');
  const { kanalSec, o, tx, kim, istek, kur, dagit, say, basla, sayimYaz, bitir, denkMi, toplam } = t;
  const hatali = async (e: number): Promise<{ kayitId: number; hedefEmir: { id: number } }> => {
    const c = await istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    for (const op of [10, 30]) for (const karar of ['rework', 'hurda', 'kabul'] as const) for (const bolunmus of [false, true]) {
      test(`K10: OP ${op} adımında hatalı parça, karar ${karar}, ${bolunmus ? 'partide' : 'bölünmemiş işte'}; parça bir kez düşer`, async () => {
        const k = await kur({ adimlar: IKI_DAL });
        let [e, adet] = [k.id, 9];
        if (op === 30) { await say(k.id, 9, 0, 10); await say(k.id, 9, 0, 20); }
        if (bolunmus) {
          const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
          for (const x of op === 30 ? [30] : [10, 20, 30]) await say(b, 4, 0, x);
          [e, adet] = [a, 5];
        }
        await basla(e, op);
        await sayimYaz(e, adet - 2);
        const h = await hatali(e);
        await tx((db) => hataliKarariVer(db, kim('yonetici'), h.kayitId, { karar, not: null, ncrKimlik: null }));
        const kolun = await o().sahip.sorgu<{ op: number }>("SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ORDER BY sira", [h.hedefEmir.id]);
        assert.equal(kolun.length, karar === 'rework' ? 2 : 0);
        for (const x of kolun) await say(h.hedefEmir.id, 1, 0, x.op);
        await bitir(e);
        if (op === 10) for (const x of [20, 30]) await say(e, karar === 'hurda' ? adet - 1 : adet, 0, x);
        // OP 10'da hurdaya ayrılan parçanın ikinci malzemesi hiç kullanılmamıştır.
        await denkMi(k);
        await denkMi(k, op === 10 && karar === 'hurda' ? 2 : 0, k.ikinci);
      });
    }

    for (const once of [[], [10], [10, 20]]) test(`K11: dal A yarı mamul kartı çıkarır; ${once.length === 0 ? 'hiç sayılmadan' : `OP ${once.join(' ve ')} sayılıp`} dağıtılır, birleşme kartı düşer`, async () => {
      const k = await kur({ adimlar: IKI_DAL });
      const kart = (await o().sahip.tek<{ no: number }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         SELECT kimlik || '-ym', 'yarimamul', onek, sira_no + 5000, 'aktif', jsonb_set(kayit, '{id}', to_jsonb(kimlik || '-ym')), acan_kisi_id, guncelleyen_kisi_id
           FROM malzeme_katalog_karti WHERE no = $1 RETURNING no`, [k.ham]))!.no;
      await o().sahip.sorgu(`INSERT INTO recete_rota_adim_bagi (rota_revizyonu_id, malzeme_id, op_no, cikti_malzeme_id, guncelleyen_kisi_id)
        SELECT kaynak_rota_revizyonu_id, malzeme_no, 10, $2, acan_id FROM uretim_emri WHERE id = $1`, [k.id, kart]);
      for (const x of once) await say(k.id, 9, 0, x);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      for (const x of [10, 20, 30].filter((y) => !once.includes(y))) {
        await say(b, 4, 0, x);
        if (x === 30) assert.equal(await toplam(kart), 5, 'parti yalnız kendi kartlarını düşer');
        await say(a, 5, 0, x);
        if (x === 10) assert.equal(await toplam(kart), 9);
      }
      for (const m of [k.ham, k.ikinci, kart]) await denkMi(k, 0, m);
    });
  });

  for (const kanal of ['ret', 'terminal'] as const) test(`K10: OP 10'da hatalı parçanın kolu ayrı ilerler ve parça kabul edilir; kolun birleşme adımı OP 10 parçasını da düşer (${kanal})`, async () => {
    kanalSec(kanal);
    const k = await kur({ adimlar: IKI_DAL });
    await basla(k.id, 10); await sayimYaz(k.id, 7);
    const h = await hatali(k.id), kol = h.hedefEmir.id;
    const c = await istek('planlama', 'POST', `/adimli-emirler/${kol}/birlesme-plani`, { birlesmeOpNo: null, surum: await t.surum(kol) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await tx((db) => hataliKarariVer(db, kim('yonetici'), h.kayitId, { karar: 'kabul', not: null, ncrKimlik: null }));
    await bitir(k.id);
    // OP 20 ana işin dalıdır, dokuz parçaya da yapılır.
    await say(k.id, 9, 0, 20);
    await say(kol, 1, 0, 30); await say(k.id, 8, 0, 30);
    await denkMi(k); await denkMi(k, 0, k.ikinci);
  });

  test('K18: partinin birleşme adımı iki dalın parçasını da görür: yerini bölünmemiş işle aynı söyler, başlatmayı durdurmaz', async () => {
    kanalSec('ret');
    const oku = async (bolunmus: boolean) => {
      const k: Dizi = await kur({ adimlar: IKI_DAL.map((a) => (a.op === 30 ? { ...a, ayriIstasyon: true } : a)) });
      await say(k.id, 9, 0, 10); await say(k.id, 9, 0, 20);
      const e = bolunmus ? (await dagit(k.id, [5, 4]))[0]! : k.id;
      const makine = (await o().sahip.tek<{ id: number }>('SELECT makine_id AS id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [k.id]))!.id;
      const istasyonId = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [makine]))!.id;
      const op30 = (await o().sahip.tek<{ id: number }>('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = 30 RETURNING id', [e, makine, istasyonId]))!.id;
      const yerler: number[] = [];
      for (const m of [k.ham, k.ikinci]) {
        const statuId = (await o().sahip.tek<{ s: number }>('SELECT statu_id AS s FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [m]))!.s;
        const bulunan = await tx((db) => adimNeredenYerleri(db, { isEmriId: op30, uretimEmriId: e, istasyonId }, { malzemeId: m, statuId }));
        yerler.push(bulunan.filter((y) => Number(y.serbest ?? 0) > 0).length);
      }
      return { k, e, yerler, istasyonId };
    };
    assert.deepEqual((await oku(false)).yerler, [1, 1]);
    const { k, e, yerler, istasyonId } = await oku(true);
    assert.deepEqual(yerler, [1, 1]);
    for (const parca of ['istasyonda', 'depoda', 'yok'] as const) {
      if (parca === 'depoda') await o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1) WHERE malzeme_id = $1", [k.ham]);
      if (parca === 'yok') for (const tablo of ['stok_rezerve', 'stok_bakiye']) await o().sahip.sorgu(`DELETE FROM ${tablo} WHERE malzeme_id = $1`, [k.ham]);
      const c = await istek<{ hazir: boolean }>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e, istasyonId });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(c.govde.hazir, true, 'üst işten gelen parça eksik sayılıp başlatmayı durdurmaz (A2)');
    }
  });
});
