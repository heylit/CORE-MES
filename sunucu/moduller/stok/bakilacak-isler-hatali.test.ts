// 5654: ölçümle ayrılıp hatalı bulunan parça kalite kararını beklerken "Bakılacak işler"de takılı görünmez. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bakilacakIsleriHesapla } from './bakilacak-isler.ts';
import { basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';

describe('5654 kararı bekleyen hatalı parça ve bakılacak işler (gerçek PostgreSQL)', () => {
  const t = basOperasyonOrtami('stok_bakilacak_hatali');
  for (const lotlu of [false, true]) test(`lot akışı ${lotlu ? 'açık' : 'kapalı'}: kararını bekleyen parça listede değildir, fazlası "karar verilmiş" demez`, async () => {
    const e = await t.ac({ es: true, baslat: 10, ...(lotlu ? { lotlu: true as const } : {}) }), { olur, o } = t;
    await t.yurut(e, '10+9');
    await t.adimaBasla(e, 20);
    await t.yurut(e, '20+3');
    const { makine } = (await o().vt.tek<{ makine: number }>('SELECT makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id]))!;
    const { id } = await t.dogru(await t.olc(e, false, { op: 20, makine }));
    await olur(t.karar(id, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN' }));
    await t.olc(e, true, { op: 20, makine });
    const bekleyen = await t.halde(10);
    assert.ok(bekleyen[1]! >= 3, 'ayrılan parça stokta karar bekler');
    const satirlar = (await o().vt.okumaTx((db) => bakilacakIsleriHesapla(db))).filter((s) => s.emirId === e.id);
    // Lot akışında kararı bekleyen hatalı lotunda (-H) durur.
    assert.equal(satirlar.reduce((n, s) => n + Number(s.miktar), 0), bekleyen[1]! - 3);
    for (const s of satirlar) {
      const metin = s.ayrinti.join('\n');
      assert.doesNotMatch(metin, /Karar verilmiş|lot \S+-H/);
      assert.match(metin, /hatalı ayrılan 3 adet kalite kararını bekliyor; önce o karar verilmeli/);
    }
  });
});
