// 5576: malzemesi gelmeden sayılan işe gönderilen hammadde eksik alınınca kalanı depoda durur; işin eksisi onunla kapanmaz.
// Ölçü: yer yer stok, lot akışı açıkken de kapalıyken de aynıdır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kararEksisiOrtami, type Emir, type Yer } from './karar-eksisi-ortak.test.ts';

describe('eksik alınan hammadde teslimi (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = kararEksisiOrtami('eksik_alinan_teslim');
  const akis = (acik: boolean) => t.o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', $1, (SELECT min(id) FROM kisi)) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", [String(acik)]);
  // [kaynakta, istasyonda işlenmemiş, istasyonda işlenmiş]
  const stok = async (hm: number, kaynak: number, ist: number): Promise<number[]> => {
    await t.denge();
    const m = await t.o().vt.tek<{ k: number; h: number; i: number }>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE konum_id = $2), 0)::float8 AS k, COALESCE(sum(miktar) FILTER (WHERE konum_id = $3 AND statu_id IS NULL), 0)::float8 AS h,
              COALESCE(sum(miktar) FILTER (WHERE konum_id = $3 AND statu_id IS NOT NULL), 0)::float8 AS i FROM stok_bakiye WHERE malzeme_id = $1`, [hm, kaynak, ist]);
    return [m!.k, m!.h, m!.i];
  };
  const kur = async (acik: boolean, kaynak: Yer): Promise<{ e: Emir; hm: number; ver: (m: number, parti?: number) => ReturnType<typeof t.gonder>; al: typeof t.alindi; duran: () => Promise<number[]>; lot: () => Promise<number> }> => {
    await akis(acik);
    await t.yeniFreze();
    const e = await t.emirAc(6, { hamYeri: kaynak }), hm = t.yer.hm;
    await t.basla(e.id);
    await t.say(e.id, 3);
    return {
      e, hm, al: t.alindi, duran: () => stok(hm, kaynak.konum, e.ist.konum),
      ver: (m, parti = e.parti) => t.gonder(e, m, { statuId: null, partiId: parti, kaynak: { konumId: kaynak.konum }, hedef: { konumId: e.ist.konum } }),
      // Kaynakta duran, işin numarasını taşıyan lot; akış kapalıyken alış lotu.
      lot: async () => (await t.o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND konum_id = $2 AND miktar > 0 ORDER BY p.refakat_partisi_id IS NULL, p.id DESC LIMIT 1', [hm, kaynak.konum]))!.p,
    };
  };
  for (const acik of [true, false]) for (const yer of ['depo', 'istasyon'] as const) {
    test(`3 sayılır, 3 gönderilir, 2 alınır (${yer}, akış ${acik ? 'açık' : 'kapalı'}): 1 parça yerinde durur, eksik görünür, kalan gelince kapanır`, async () => {
      const x = await kur(acik, yer === 'depo' ? t.yer.depo : await t.istasyon('talasli'));
      assert.deepEqual(await x.duran(), [40, -3, 3]);
      await x.al(await x.ver(3), 2);
      assert.deepEqual(await x.duran(), [38, -1, 3]);
      await x.al(await x.ver(1, await x.lot()), 1);
      assert.deepEqual(await x.duran(), [37, 0, 3]);
    });
  }
  test('eksik alınan teslimin kalanı yeni numarayla gider', async () => {
    const x = await kur(true, t.yer.depo);
    await x.al(await x.ver(6), 4);
    assert.deepEqual(await x.duran(), [36, 1, 3]);
    await x.al(await x.ver(2, await x.lot()), 2);
    const kartlar = await t.o().vt.sorgu<{ no: string }>('SELECT lot_no AS no FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id', [x.e.id]);
    assert.deepEqual([await x.duran(), kartlar.map((k) => k.no)], [[34, 3, 3], [kartlar[0]!.no, `${kartlar[0]!.no}-A`]]);
  });
  for (const acik of [true, false]) {
    test(`iptal edilen teslimin parçası bölünerek yeniden gönderilir ve eksik alınır (akış ${acik ? 'açık' : 'kapalı'}): kalanı depoda durur`, async () => {
      const x = await kur(acik, t.yer.depo);
      const ilk = await x.ver(4);
      await t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(ilk.id)}/iptal-et`, { surum: ilk.surum }));
      assert.deepEqual(await x.duran(), [40, -3, 3]);
      await x.al(await x.ver(3, await x.lot()), 1);
      assert.deepEqual(await x.duran(), [39, -2, 3]);
    });
  }
});
