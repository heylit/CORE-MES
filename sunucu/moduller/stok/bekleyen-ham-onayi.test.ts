import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5787: ilk parça onayı ham maddenin kararı değildir. Ham maddesi karar bekleyen parça onaydan sonra da bekler; ham maddesi önceden kabul edilmişse açılır,
// şartlı kabul edilmişse şartlı olur. B ham maddeyi beklemeye alır; K kabul, S şartlı kabul, X ret (yalnız elde kalan ham maddeye yazılır);
// Y kalanın 5 birimini kabul eder, gerisini reddeder.
// Beklenen: üründe [serbest, şartlı, karar bekleyen, kırmızı]. Veriler uydurmadır.
describe('ham maddesi karar beklerken ilk parça onayı (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = urunHesabiOrtami('stok_ham_onayi');
  const HALLER = ['serbest', 'sartli', 'karar_bekliyor', 'red'] as const, KARARLAR = { K: 'serbest', S: 'sartli', X: 'red' } as const;
  const kararVer = async (partiId: number, hedef: KaliteDurumu, miktar?: string): Promise<void> => {
    const { id } = await t.kisi('yonetici');
    for (const b of await t.o().vt.sorgu<{ konumId: number; miktar: string }>(
      `SELECT konum_id::int AS "konumId", miktar::text AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id = $2 AND statu_id IS NULL AND kalite_durumu = 'karar_bekliyor' AND miktar > 0`, [t.yer.hm, partiId],
    )) await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId, hedef, aciklama: 'ORN karar', satirlar: [{ konumId: b.konumId, statuId: null, kaliteDurumu: 'karar_bekliyor', miktar: miktar ?? b.miktar }] }));
  };
  const dizi = async (lotlu: boolean, olaylar: string): Promise<number[]> => {
    const e = await t.ac(lotlu ? { lotlu: true } : {});
    for (const olay of olaylar.split(' ')) {
      if (olay === 'B') await t.hamHali(e, 'karar_bekliyor');
      else if (olay === 'Y') { await kararVer(e.parti, 'serbest', '5'); await kararVer(e.parti, 'red'); }
      else if (olay in KARARLAR) await kararVer(e.parti, KARARLAR[olay as keyof typeof KARARLAR]);
      else await t.yurut(e, olay);
    }
    const urun = await t.o().vt.sorgu<{ k: KaliteDurumu; m: number }>(
      `SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.miktar <> 0 GROUP BY 1`, [e.id, t.yer.hm]);
    return HALLER.map((k) => urun.find((x) => x.k === k)?.m ?? 0);
  };
  for (const [ad, olaylar, urun] of [
    ['onaylanan parça ürün olur', 'B 10?2 10onay 20+2 30+2', [0, 0, 2, 0]],
    ['onay parça ilerledikten sonra', 'B 10?2 20+2 10onay 30+2 10+5 20+5 30+5', [0, 0, 7, 0]],
    ['onay parça ürün olduktan sonra', 'B 10?2 20+2 30+2 10onay 10+5 20+5 30+5', [0, 0, 7, 0]],
    ['onay ikinci operasyonda', 'B 10+7 20?2 20onay 20+5 30+7', [0, 0, 7, 0]],
    ['onay son operasyonda', 'B 10+7 20+7 30?2 30onay 30+5', [0, 0, 7, 0]],
    ['sonraki operasyonlar önce sayılmış', 'B 30+2 20+3 10?2 10onay 10+5 20+4 30+5', [0, 0, 7, 0]],
    ['son operasyon önce onaylanır', 'B 30?2 30onay 10+7 20+7 30+5', [0, 0, 7, 0]],
    ['son operasyon önce sayılır, onay en son gelir', 'B 30?2 10+7 20+7 30onay 30+5', [0, 0, 7, 0]],
    ['son operasyon, ikinci operasyondan sonra onaylanır', 'B 20+2 30?2 30onay 10+7 20+5 30+5', [0, 0, 7, 0]],
    ['ikinci operasyon önce onaylanır', 'B 20?2 30+2 20onay 10+7 20+5 30+5', [0, 0, 7, 0]],
    ['araya ikinci ilk parça ve ret girer', 'B 10?3 10ret 10?2 30+3 10onay 10+2 20+7 30+4', [0, 0, 3, 4]],
    ['ham madde onaydan önce kabul edilir', 'B 10?2 K 10onay 10+5 20+7 30+7', [7, 0, 0, 0]],
    ['ürün olur, ham madde kabul edilir, onay gelir', 'B 10?2 20+2 30+2 K 10onay 10+5 20+5 30+5', [7, 0, 0, 0]],
    ['ret, kabul, yeni ilk parça', 'B 10?2 10ret K 10?2 10onay 10+3 20+7 30+7', [5, 0, 0, 2]],
    ['ham madde onaydan önce şartlı kabul edilir', 'B 10?2 S 10onay 10+5 20+7 30+7', [0, 7, 0, 0]],
    ['ürün olur, ham madde şartlı kabul edilir, onay gelir', 'B 10?2 20+2 30+2 S 10onay 10+5 20+5 30+5', [0, 7, 0, 0]],
    ['ilk parça şartlı kabulden sonra sayılır', 'B 10+3 S 10?2 10onay 10+2 20+7 30+7', [0, 7, 0, 0]],
    ['kalan ham maddenin bir bölümü kabul edilir, gerisi reddedilir', 'B 10?2 Y 10onay 20+2 30+2', [0, 0, 2, 0]],
    ['kalan ham madde reddedilir', 'B 10?2 X 10onay 20+2 30+2', [0, 0, 2, 0]],
  ] as const) for (const lotlu of [false, true]) test(`${ad} (${lotlu ? 'lot akışı' : 'eski akış'})`, async () => { assert.deepEqual(await dizi(lotlu, olaylar), urun, olaylar); });
});
