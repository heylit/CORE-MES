// 5369: malzeme ayrıntısındaki bakiye satırı serbest sayısına girip girmediğini söyler; işaretli satırların toplamı kartın serbest
// sayısıdır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu, KonumTuru, MalzemeAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kararEksisiOrtami } from './karar-eksisi-ortak.test.ts';

describe('serbest sayılan bakiye satırları (5369; gerçek PostgreSQL)', () => {
  const { ekle, istek, istasyon, kart, o, olur, statu } = kararEksisiOrtami('stok_serbest_satirlari');
  let sira = 0;
  const konum = async (tur: KonumTuru): Promise<number> => (tur === 'istasyon' ? (await istasyon('talasli')).konum : ekle(
    `INSERT INTO stok_konum (depo_id, kod, tur, bolme_no, kat_no)
     SELECT id, $1, $2, CASE WHEN $2 = 'raf_gozu' THEN 1 END, CASE WHEN $2 = 'raf_gozu' THEN 1 END FROM stok_depo WHERE kod = 'ANA' RETURNING id`, [`ORN-SS${sira += 1}`, tur]));
  const bakiye = async (malzemeId: number, tur: KonumTuru, miktar: number, g: { kalite?: KaliteDurumu; statu?: number } = {}) => {
    const konumId = await konum(tur);
    await o().sahip.sorgu(
      'INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', [malzemeId, konumId, g.statu ?? null, g.kalite ?? 'serbest', miktar]);
    return konumId;
  };

  test('yer, kalite ve ara durum birlikte bakılır; işaretli satırların toplamı serbest sayısıdır', async () => {
    const hm = await kart('hammadde');
    const sayilan = [await bakiye(hm, 'raf_gozu', 50), await bakiye(hm, 'istasyon', 7.5), await bakiye(hm, 'raf_gozu', 4, { kalite: 'sartli' })];
    const sayilmayan = [
      await bakiye(hm, 'hurda', 20), await bakiye(hm, 'raf_gozu', 11, { kalite: 'red' }), await bakiye(hm, 'raf_gozu', 13, { statu: statu.get(10)! }),
    ];
    const v = await olur(istek<MalzemeAyrintiCevabi>('yonetici', 'GET', `/stok/malzemeler/${String(hm)}`));
    const yerler = (serbestte: boolean) => v.bakiyeler.filter((b) => b.serbestte === serbestte).map((b) => b.konumId).sort((a, b) => a - b);
    assert.deepEqual([yerler(true), yerler(false)], [sayilan, sayilmayan]);
    assert.equal(v.bakiyeler.filter((b) => b.serbestte).reduce((t, b) => t + Number(b.miktar), 0), 61.5);
    assert.deepEqual([Number(v.satir.serbest), Number(v.satir.toplam)], [61.5, 105.5]);
  });
});
