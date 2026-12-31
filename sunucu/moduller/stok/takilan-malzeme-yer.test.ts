import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';
import { istasyondakiRedler } from './servis/hatali-koruma.ts';
import { BIRLESME, takilanOrtami, TAKMA } from './takilan-malzeme-ortak.test.ts';

// B'nin durduğu yer ve stoktan çıkmış B: birlikte tutulan malzeme kararda kendi yerine döner, elle verilmişse tutulacak satırı yoktur.
describe('stok: hatalı parçaya takılan malzemenin yeri (5713; gerçek PostgreSQL)', { timeout: 230_000 }, () => {
  const t = takilanOrtami('stok_takilan_yer');
  for (const elle of ['18', '10'] as const) test(`düz iş, B'nin ${elle} kg'ı elle verilmiş: ayırma uyarı yazmaz, ret sonrası iş biter`, async () => {
    const x = await t.isAc(TAKMA, 'ret');
    await t.say(x.id, 100, 9);
    const s = (await t.o().sahip.tek<{ konum: number; parti: number }>('SELECT konum_id AS konum, parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [x.ikinci]))!;
    const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ikinci, konumId: s.konum, partiId: s.parti, miktar: elle, cikisNedeni: 'uretime_sarf', uretimEmriId: x.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    const once = await t.satirlar(x.ikinci), a = await t.istekle(x.id, 2);
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    assert.doesNotMatch(a.govde.uyari ?? '', /yetmiyor/);
    assert.deepEqual(await t.satirlar(x.ikinci), once, 'elle verilen B tutulmaz');
    await t.bitir(x.id);
    await t.kararVer({ kayit: a.govde.kayitId, kol: a.govde.hedefEmir.id, kolAcildi: a.govde.kolAcildi }, 'red');
    await t.kalaniSay(x.id, 7);
    assert.equal((await t.hal(x))['ürün serbest'], 7);
    await t.defterTutar(x);
  });

  // B kendi istasyonunda işlenir ve orada durur.
  // ayni: B, A ile aynı malzemedendir ve birleşmeden sonra bir operasyon daha vardır.
  const ayriKur = async (ayni = false): Promise<{ x: Is; b: number; a: number }> => {
    const rota: Rota = { ...BIRLESME, adimlar: BIRLESME.adimlar.map((s) => (s.op === 250 ? { op: 250, dal: 'B', oncul: [], ayriIstasyon: true, ...(ayni ? { ham: '2' } : { ikinci: '2' }) } : s)) };
    if (ayni) rota.adimlar.push({ op: 400, oncul: [300] });
    const x = ayni ? await t.miktarlaAc(rota, '18') : await t.isAc(rota, 'ret');
    t.kanalSec('ret');
    const yeri = async (op: number): Promise<number> => (await t.o().sahip.tek<{ i: number }>('SELECT m.istasyon_id AS i FROM uretim_emirleri_is_emri e JOIN makine m ON m.id = e.makine_id WHERE e.uretim_emri_id = $1 AND e.op_no = $2', [x.id, op]))!.i;
    const b = (await t.o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT min(id), 'EP-AYRI-' || $1::int, 'istasyon', $1 FROM stok_depo RETURNING id::int", [await yeri(250)]))!.id;
    const a = (await t.o().sahip.tek<{ id: number }>('SELECT id::int FROM stok_konum WHERE istasyon_id = $1', [await yeri(300)]))!.id;
    await t.o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1', [ayni ? x.ham : x.ikinci, b]);
    if (ayni) await t.lotluVer(x.id, x.ham, '45');
    for (const op of [100, 200, 250]) await t.say(x.id, op, 9);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    return { x, a, b };
  };
  const yer = (m: number) => t.o().sahip.sorgu<{ konum: number; k: string; m: number }>('SELECT konum_id::int AS konum, kalite_durumu AS k, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1, 2 HAVING sum(miktar) <> 0 ORDER BY 2, 1', [m]);
  test('dallı iş, B kendi istasyonunda: bekler, geri alınca oraya döner', async () => {
    const { x, b } = await ayriKur(), once = await yer(x.ikinci), h = await t.ayir(x);
    assert.deepEqual(await yer(x.ikinci), [{ konum: b, k: 'karar_bekliyor', m: 4 }]);
    assert.equal((await t.istek('operator', 'POST', `/uretim-emirleri/${String(x.id)}/hatali-kayitlari/${String(h.kayit)}/iptal`)).durum, 200);
    assert.deepEqual(await yer(x.ikinci), once);
  });
  test('dallı iş, B kendi istasyonunda: yeniden işlemeye giderken orada kalır', async () => {
    const { x, b } = await ayriKur(), h = await t.ayir(x);
    await t.bitir(x.id);
    await t.kararVer(h, 'rework');
    assert.deepEqual(await yer(x.ikinci), [{ konum: b, k: 'serbest', m: 4 }]);
  });
  test('dallı iş, ret: kırmızı parça yalnız A\'nın istasyonunda listelenir', async () => {
    const { x, a, b } = await ayriKur(), h = await t.ayir(x);
    await t.bitir(x.id);
    await t.kararVer(h, 'red');
    assert.deepEqual(await yer(x.ikinci), [{ konum: b, k: 'red', m: 4 }]);
    const [aRed, bRed] = await t.tx(async (db) => [await istasyondakiRedler(db, a), await istasyondakiRedler(db, b)]);
    assert.deepEqual([aRed, bRed], [[h.kayit], []]);
  });
  test('dallı iş, B parçayla aynı malzemeden ve daha eski: kabul edilen parça A\'nın istasyonunda kalır', async () => {
    const { x, a, b } = await ayriKur(true);
    const lot = (await t.o().sahip.tek<{ id: number }>('SELECT p.refakat_partisi_id AS id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.miktar > 0 ORDER BY b.miktar DESC LIMIT 1', [x.ham, a]))!.id;
    const c = await t.istekle(x.id, 2, { refakatPartisiId: lot });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await yer(x.ham), [{ konum: a, k: 'karar_bekliyor', m: 10 }, { konum: b, k: 'karar_bekliyor', m: 4 }]);
    // Lotun satırları stoğa giriş sırasıyla okunur: B önce gelir.
    await t.o().sahip.sorgu("UPDATE stok_bakiye SET ilk_giris = ilk_giris - interval '30 days' WHERE malzeme_id = $1 AND konum_id = $2", [x.ham, b]);
    await t.bitir(x.id);
    await t.kararVer({ kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi }, 'kabul');
    const urun = (await t.o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.id]))!.m;
    assert.deepEqual([await yer(x.ham), await yer(urun)], [[], [{ konum: a, k: 'serbest', m: 9 }]]);
  });
});
