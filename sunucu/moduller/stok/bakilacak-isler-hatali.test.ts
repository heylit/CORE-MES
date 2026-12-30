// Hatalı ayrılan parça ve "Bakılacak işler": kararını beklerken takılı görünmez (5654), kararı verilince kalite adımı bir operasyon sayılmaz (5664).
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bakilacakIsleriHesapla } from './bakilacak-isler.ts';
import { basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import type { Emir, Kayit } from './karar-eksisi-ortak.test.ts';

describe('5654, 5664 hatalı ayrılan parça ve bakılacak işler (gerçek PostgreSQL)', () => {
  const t = basOperasyonOrtami('stok_bakilacak_hatali');
  const { o, olur } = t;
  const liste = async (e: Emir) => (await o().vt.okumaTx((db) => bakilacakIsleriHesapla(db))).filter((s) => s.emirId === e.id);
  // OP 20'nin ölçümü sınır dışı çıkar, sayılanın son `adet` parçası hatalı bulunur.
  const ayrilan = async (e: Emir, adet: number): Promise<Kayit> => {
    const { makine } = (await o().vt.tek<{ makine: number }>('SELECT makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id]))!;
    const { id } = await t.dogru(await t.olc(e, false, { op: 20, makine }));
    await olur(t.karar(id, { karar: 'hatali', adet, hurdaNedeniKodu: 'ORN-HN' }));
    await t.olc(e, true, { op: 20, makine });
    return (await o().vt.tek<Kayit>('SELECT id::int AS kayit, hedef_emir_id::int AS kol FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [e.id]))!;
  };

  for (const lotlu of [false, true]) test(`lot akışı ${lotlu ? 'açık' : 'kapalı'}: kararını bekleyen parça listede değildir, fazlası "karar verilmiş" demez`, async () => {
    const e = await t.ac({ es: true, baslat: 10, ...(lotlu ? { lotlu: true as const } : {}) });
    await t.yurut(e, '10+9');
    await t.adimaBasla(e, 20);
    await t.yurut(e, '20+3');
    await ayrilan(e, 3);
    const bekleyen = await t.halde(10);
    assert.ok(bekleyen[1]! >= 3, 'ayrılan parça stokta karar bekler');
    const satirlar = await liste(e);
    // Lot akışında kararı bekleyen hatalı lotunda (-H) durur.
    assert.equal(satirlar.reduce((n, s) => n + Number(s.miktar), 0), bekleyen[1]! - 3);
    for (const s of satirlar) {
      const metin = s.ayrinti.join('\n');
      assert.doesNotMatch(metin, /Karar verilmiş|lot \S+-H/);
      assert.match(metin, /hatalı ayrılan 3 adet kalite kararını bekliyor; önce o karar verilmeli/);
    }
  });

  // Parça başına 2 birim malzeme: kırmızıya geçen miktar adede çevrilir.
  for (const lotlu of [false, true]) test(`5664: elle ayrılıp reddedilen parça, lot akışı ${lotlu ? 'açık: kendi lotunda kırmızıdır, satır çıkmaz' : 'kapalı: serbest kalır, satır durur'}`, async () => {
    const e = await t.ac({ es: true, baslat: 10, birim: '2', ...(lotlu ? { lotlu: true as const } : {}) });
    await t.yurut(e, '10+8');
    await t.bitir(e.id, await t.isEmriNo(e.id, 10));
    await t.adimaBasla(e, 20);
    await t.yurut(e, '20+3');
    await t.hataliKarari(await t.ayir(e.id, 1), 'red');
    assert.equal((await t.halde(10))[2], lotlu ? 2 : 0, 'reddedilenin kırmızısı');
    const satirlar = async () => (await liste(e)).map((s) => [s.neden, s.opNo, Number(s.miktar)]);
    await t.yurut(e, '20+4');
    assert.deepEqual(await satirlar(), lotlu ? [] : [['gecmis', 15, 1]]);
    await t.adimaBasla(e, 30);
    await t.yurut(e, '30+7');
    assert.deepEqual(await satirlar(), lotlu ? [] : [['gecmis', 15, 1]], 'iş bitince de aynı');
  });

  test('5664: kabul edilen parça OP 20 sağlamıdır; ayrılanın sayımının geri alınması karışma, ilerlemesi erken geçiş sayılmaz', async () => {
    const e = await t.ac({ es: true, baslat: 10, lotlu: true });
    await t.yurut(e, '10+16');
    await t.adimaBasla(e, 20);
    await t.yurut(e, '20+3');
    await t.hataliKarari(await ayrilan(e, 3), 'kabul');
    await t.yurut(e, '20+6');
    await t.hataliKarari(await ayrilan(e, 2), 'red');
    assert.deepEqual((await liste(e)).filter((s) => s.neden !== 'takili'), []);
    await t.adimaBasla(e, 30);
    await t.yurut(e, '30+4');
    assert.deepEqual((await liste(e)).filter((s) => s.neden !== 'takili'), []);
  });
});
