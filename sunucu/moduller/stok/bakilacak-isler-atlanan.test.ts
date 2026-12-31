import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { bakilacakIsleriHesapla } from './bakilacak-isler.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { isizCikar, type Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5771: kırmızı parça yola çıkar, teslim alınmadan sonraki operasyonda sayılır; devamı serbest görünür. Veriler uydurmadır (ORN-).
describe('Bakılacak işler: teslim alınmadan sayılan kırmızı parça', { timeout: 240_000 }, () => {
  const t = urunHesabiOrtami('stok_bakilacak_atlanan');
  const kur = async (kirmizi: number, sayilan: number, adet = 5): Promise<Emir> => {
    const e = await t.ac({ lotlu: true, ayri: true }), statuId = t.statu.get(10)!, { id } = await t.kisi('yonetici'), partiId = e.parti;
    await t.yurut(e, `10+${String(adet)}`);
    if (kirmizi > 0) await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId, hedef: 'red', aciklama: 'ORN karar', uretimEmriId: e.id, satirlar: [{ konumId: e.ist.konum, statuId, kaliteDurumu: 'serbest', miktar: String(kirmizi) }] }));
    for (const [kaliteDurumu, miktar] of [['red', kirmizi], ['serbest', adet - kirmizi]] as const) if (miktar > 0) await t.olur(t.istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: t.yer.hm, miktar: String(miktar), statuId, partiId, kaynak: { konumId: e.ist.konum }, hedef: { istasyonId: t.yer.freze.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), kaliteDurumu,
    }));
    if (sayilan > 0) await t.yurut(e, `20+${String(sayilan)}`);
    return e;
  };
  const liste = async (e: Emir): Promise<unknown[]> => (await t.o().vt.okumaTx((db) => bakilacakIsleriHesapla(db))).filter((s) => s.emirId === e.id && s.neden === 'atlanan-kirmizi').map((s) => [s.opNo, Number(s.miktar), s.once]);
  for (const [ad, kirmizi, sayilan, beklenen, adet] of [
    ['hepsi kırmızı, hepsi sayılmış', 5, 5, [[20, 5, true]]],
    ['3 kırmızı ve 2 sağlam yolda, 5 sayılmış: en çok 3', 3, 5, [[20, 3, true]]],
    ['2 kırmızı ve 8 sağlam yolda, 8 sayılmış: sayılan sağlamdır', 2, 8, [], 10],
    ['2 kırmızı ve 8 sağlam yolda, 10 sayılmış', 2, 10, [[20, 2, true]], 10],
    ['5 kırmızı, 2 sayılmış: en çok 2', 5, 2, [[20, 2, true]]],
    ['kırmızı var, sayılmamış', 5, 0, []],
    ['kırmızı yok, teslim alınmadan sayılmış', 0, 5, []],
  ] as const) test(ad, async () => { assert.deepEqual(await liste(await kur(kirmizi, sayilan, adet)), beklenen); });

  test('ürünün lotuna açılan uygunsuzluk ürünü kırmızıya alır', async () => {
    const e = await kur(5, 5);
    await t.yurut(e, '30+5');
    assert.deepEqual([await t.urunu(e), await liste(e)], [[5, 0, 0], [[20, 5, true]]]);
    const { no } = (await t.o().vt.tek<{ no: string }>(`SELECT coalesce(r.lot_no, p.lot_no) AS no FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.miktar > 0`, [e.id, t.yer.hm]))!;
    const cevap = await t.istek('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-ba-1/yaz', { govde: { no: 'ORN-BA-1', durum: 'Açık', lot: no, emir: '' }, surum: null });
    assert.equal(cevap.durum, 200);
    assert.deepEqual([await t.urunu(e), await liste(e)], [[0, 0, 5], []]);
  });

  for (const [ad, cikan] of [['hepsi', 5], ['ikisi', 2]] as const) test(`ürünün ${ad} elden çıkınca satır durur`, async () => {
    const e = await kur(5, 5);
    await t.yurut(e, '30+5');
    const u = (await t.o().vt.tek<{ m: number; p: number; k: number }>(
      'SELECT b.malzeme_id AS m, b.parti_id AS p, b.konum_id AS k FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.miktar > 0', [e.id, t.yer.hm]))!;
    const { id } = await t.kisi('yonetici');
    await isizCikar(t.o().vt, { malzemeId: u.m, partiId: u.p, konumId: u.k, statuId: null }, cikan, id);
    assert.deepEqual(await liste(e), [[20, 5, true]]);
    if (cikan === 5) return;
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: u.p, hedef: 'red', aciklama: 'ORN karar' }));
    assert.deepEqual([await t.urunu(e), await liste(e)], [[0, 0, 3], [[20, 5, true]]]);
  });
});
