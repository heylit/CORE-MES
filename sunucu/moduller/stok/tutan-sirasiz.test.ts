// 5563: sayımı sırasız girilen işte tutma kaydı. Önceki operasyonun reddi ya da bekleyen kararı, düşülen stok satırından değil sayım geçmişinden bilinir; her olaydan
// sonra gerçek gece işi koşar, stok ile kayıt arasında fark kalmaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tutanGeceIsi } from './tutan-gece.ts';
import { dilimOzeti } from './tutan-olcum-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5563 sırasız sayımda tutan kaydı', { timeout: 480_000 }, () => {
  const t = urunHesabiOrtami('tutan_sirasiz');
  const gorulen = new Set<string>();
  // Günü geri alınan gece yeniden koşar. Döner: bu gecenin daha önce görülmemiş farkları.
  const gece = async (): Promise<string[]> => {
    for (const tablo of ['stok_tutan_gece', 'stok_tutan_gece_malzeme']) for (const n of [1001, -1000]) await t.o().sahip.sorgu(`UPDATE ${tablo} SET gun = gun - $1::int`, [n]);
    await tutanGeceIsi(t.o().vt, undefined, { surecBasi: 0 });
    const { satirlar } = (await t.o().sahip.tek<{ satirlar: { satirlar: object[] } | object[] }>('SELECT farklar AS satirlar FROM stok_tutan_gece ORDER BY gun DESC LIMIT 1'))!;
    const yeni = (Array.isArray(satirlar) ? satirlar : satirlar.satirlar).map((f) => JSON.stringify(f)).filter((f) => !gorulen.has(f));
    for (const f of yeni) gorulen.add(f);
    return yeni;
  };
  // [olaylar, sonda ürün [serbest, bekleyen, red], ürünün tutanları]
  const DIZILER: Record<string, readonly (readonly [string, readonly number[], readonly string[]])[]> = {
    'sonradan bekletilen ve reddedilen parça üründe tutanıyla durur': [
      ['30+3 20+3 10?3 10ret', [0, 0, 3], ['red 3 [ilk_parca 10:ret]']],
      ['30+4 10?2 10ret 10+2 20+4', [2, 0, 2], ['red 2 [ilk_parca 10:ret]']],
      ['20+4 10?4 30+4', [0, 4, 0], ['karar_bekliyor 4 [ilk_parca 10:acik]']],
    ],
    'ret önce verilmişse son operasyonun kırmızı ürünü reddeden kararı yazar': [
      ['10?4 10ret 30+4 20+4', [0, 0, 4], ['red 4 [ilk_parca 10:ret]']],
    ],
    'iki operasyonun kararı: her parça kendi kararında kalır': [
      ['30+3 20+2 20?1 10?3 20ret 10onay', [2, 0, 1], ['red 1 [ilk_parca 20:ret]']],
      ['20?4 10+2 30+1 20+1 20-1 10?3', [0, 1, 0], ['karar_bekliyor 1 [ilk_parca 20:acik]']],
    ],
    'ret kararının kendisi üründe parça bulursa onu tutan da yazılır': [
      ['20?1 30+4 20+3 30+4 30-1 20ret 30-1 10?3 20+4 10ret', [3, 0, 3], ['red 1 [ilk_parca 20:ret]', 'red 2 [ilk_parca 10:ret]']],
    ],
    'bekleyen parçanın tutanı aynı sayımın sağlam ürününe yazılmaz': [
      ['10?2 20+1 30+3 30+1 20+1 20+1 30+3', [5, 2, 0], ['karar_bekliyor 1 [ilk_parca 10:acik]']],
    ],
    'dört operasyon: arada eksiden kırmızı yazılan parçanın nedeni ürüne geçer': [
      ['20+5 30+5 10+4 30+1 10?3 10ret 10+2 30+3 40+9', [6, 0, 3], ['red 2 [ilk_parca 10:ret]']],
      ['40+4 30+4 10?3 20+4 10ret 10+1', [1, 0, 3], ['red 3 [ilk_parca 10:ret]']],
    ],
    'dört operasyon: geri alınıp yeniden yazılan geçişte parça tutanıyla döner': [
      ['30+1 10+4 30+3 30+3 10?4 30+2 40+2 20+1 10ret 10+1 20+8', [0, 0, 2], ['red 2 [ilk_parca 10:ret]']],
    ],
  };
  const kos = async (olaylar: string, lotlu: boolean, dort: boolean): Promise<{ urun: number[]; tutanlar: string[] }> => {
    const e = await t.ac({ ...(lotlu ? { lotlu: true as const } : {}), ...(dort ? { adimlar: 4 as const } : {}) });
    const iz: string[] = [];
    for (const olay of olaylar.split(' ')) {
      iz.push(olay);
      await t.yurut(e, olay);
      assert.deepEqual(await gece(), [], `${lotlu ? 'lot akışı açık' : 'lot akışı kapalı'}: ${iz.join(' ')}`);
    }
    return { urun: await t.urunu(e), tutanlar: await dilimOzeti(t.o(), (await t.urunYeri(e)).malzemeId, { emir: e.id, ret: true }) };
  };
  for (const [ad, diziler] of Object.entries(DIZILER)) {
    test(ad, async () => {
      await t.ayarla('stok.gece-is-karsilastirmasi', true);
      await gece();
      for (const [olaylar, urun, tutanlar] of diziler) for (const lotlu of [false, true]) {
        assert.deepEqual(await kos(olaylar, lotlu, olaylar.includes('40+')), { urun: [...urun], tutanlar: [...tutanlar] }, `${String(lotlu)}: ${olaylar}`);
      }
    });
  }
  // Arada sayılmayan operasyonun kırmızısı onaylı eksiden yazılır: tutması yoktur, nedeni bilinir. Onaylı eksiden gelmemiş ya da kendi kararını bekliyor olsaydı
  // tutması yazılmış olmalıydı; o zaman olaysız yol sayılıp örtülmez.
  for (const [ad, sql] of [
    ['onaylı eksiden gelirse nedeni bilinir', null],
    ['onaylı eksiden gelmemişse farktır', 'UPDATE stok_hareketi SET onayli_eksi = false, eksi_onay_kaynagi = NULL WHERE id = $1'],
    ['kendi kararını bekliyorsa farktır', "UPDATE stok_hareketi SET aciklama = aciklama || ' · kararını bekler' WHERE id = $1"],
  ] as const) test(`reddedilen parça, arada bir operasyon sayılmadan ilerletildi: kırmızısı ${ad}`, async () => {
    await t.ayarla('stok.gece-is-karsilastirmasi', true);
    const e = await t.ac({ adimlar: 4 });
    await t.yurut(e, '10?3 10ret');
    await gece();
    await t.yurut(e, '30+1');
    const l = await t.o().sahip.sorgu<{ id: number; miktar: number }>(
      `SELECT id::int AS id, miktar::float AS miktar FROM stok_hareketi WHERE uretim_emri_id = $1 AND onayli_eksi AND hedef_kalite_durumu = 'red' AND hedef_statu_id IS NOT NULL`, [e.id]);
    assert.deepEqual(l.map((h) => h.miktar), [1]);
    if (sql !== null) await t.o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
      await db.sorgu(sql, [l[0]!.id]);
      await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    });
    assert.deepEqual((await gece()).map((f) => { const { tur, miktar } = JSON.parse(f) as { tur: string; miktar: string }; return [tur, Number(miktar)]; }), sql === null ? [] : [['kayitsiz', 1]]);
  });
});
