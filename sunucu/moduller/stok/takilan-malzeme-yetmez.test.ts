import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { kaliteDegistir } from './servis/hareket.ts';
import { BIRLESME, takilanOrtami, YERLER, type Yer } from './takilan-malzeme-ortak.test.ts';
import type { Is } from './malzemesiz-ilk-adim-ortak.test.ts';

// Takılan malzeme istasyonda yetmiyorsa parça yine ayrılır, o malzemeye dokunulmaz ve neden söylenir.
describe('stok: takılan malzeme yetmiyor (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = takilanOrtami('stok_takilan_yetmez');
  const { kur, sayilan } = t;
  const satiri = async (x: Is) => (await t.o().sahip.tek<{ parti: number; konum: number; statu: number | null; m: number }>(
    "SELECT parti_id::int AS parti, konum_id AS konum, statu_id AS statu, miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0 AND kalite_durumu = 'serbest'", [x.ikinci]))!;
  const cikar = async (x: Is, miktar: number): Promise<void> => {
    const s = await satiri(x);
    const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ikinci, konumId: s.konum, partiId: s.parti, statuId: s.statu, miktar: String(miktar), cikisNedeni: 'diger', aciklama: 'ORN çıkış', uretimEmriId: x.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const kirmiziya = async (x: Is, miktar: number): Promise<void> => {
    const s = await satiri(x);
    await t.tx((db) => kaliteDegistir(db, t.yonetici(), { malzemeId: x.ikinci, konumId: s.konum, partiId: s.parti, statuId: s.statu, kaynak: 'serbest', hedef: 'red', miktar: BigInt(miktar) * 1000n, uretimEmriId: x.id, aciklama: 'ORN ret' }));
  };
  const yolla = async (x: Is, miktar: number): Promise<void> => {
    const s = await satiri(x);
    const c = await t.istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: x.ikinci, miktar: String(miktar), statuId: s.statu, partiId: s.parti, kaynak: { konumId: s.konum }, hedef: { konumId: await t.depoGozu() }, uretimEmriId: x.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const baskasina = async (x: Is): Promise<void> => {
    const oteki = await t.miktarlaAc(BIRLESME, '0');
    await t.o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2', [x.id, x.ikinci]);
    await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 4)', [x.ikinci, (await satiri(x)).statu, oteki.id]);
  };
  const HALLER = ['bir parçalık kalmış', 'hiç kalmamış', 'bir parçalığı yolda', 'başka işe ayrılmış'] as const;
  const hazirla = async (y: Yer, hal: (typeof HALLER)[number]): Promise<{ x: Is; once: unknown; c: Awaited<ReturnType<typeof t.istekle>> }> => {
    const yok = hal === 'bir parçalık kalmış' ? 1 : hal === 'hiç kalmamış' ? 2 : 0;
    const x = await kur(y);
    // Öteki dalın işlenmiş parçası elle düşülmez; dallı işte kırmızıya alınır.
    if (yok > 0) await (y.rota === BIRLESME ? kirmiziya(x, yok * 2) : cikar(x, yok * 2));
    if (hal === 'bir parçalığı yolda') await yolla(x, 2);
    if (hal === 'başka işe ayrılmış') await baskasina(x);
    const once = await t.satirlar(x.ikinci);
    return { x, once, c: await t.istekle(x.id, 2) };
  };
  for (const y of YERLER) for (const hal of HALLER) test(`${y.rota.ad} iş, ${hal}: parça ayrılır, takılana dokunulmaz, uyarı malzemeyi söyler`, async () => {
    const { x, once, c } = await hazirla(y, hal);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.match(c.govde.uyari ?? '', /EP-DNM-\S+ istasyonda yetmiyor; \S+-H\d* ile birlikte tutulmadı\./);
    assert.equal((await t.hal(x))['A karar_bekliyor'], 2);
    assert.deepEqual(await t.satirlar(x.ikinci), once);
    assert.equal((await t.o().sahip.sorgu("SELECT 1 FROM denetim_kaydi WHERE yol = '/stok/uretim-lotlari/hatali-payi' AND govde->>'lot' = $1", [c.govde.karantinaLotu!.lotNo])).length, 1);
    await t.bitir(x.id);
    await t.kararVer({ kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi }, 'red');
    assert.equal((await t.hal(x))['A red'], 2);
    assert.deepEqual(await t.satirlar(x.ikinci), once);
  });
  for (const y of YERLER) test(`${y.rota.ad} iş, takılan alınamamışken hurda: yalnız parça düşer`, async () => {
    const { x, once, c } = await hazirla(y, 'bir parçalık kalmış');
    await t.bitir(x.id);
    await t.kararVer({ kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi }, 'hurda');
    if (y.rota !== BIRLESME) assert.deepEqual(await t.satirlar(x.ikinci), once);
    assert.equal((await t.hal(x))['A karar_bekliyor'], undefined);
    await t.defterTutar(x);
    assert.equal((await t.hal(x))[Object.keys(sayilan(y, 7))[0]!], 7);
  });
  test('düz iş, operasyonda iki malzeme takılıyor, biri yetmiyor: yeten tutulur, uyarı yalnız ötekini söyler', async () => {
    const ucuncu = (await t.miktarlaAc(BIRLESME, '0')).ikinci, x = await kur(YERLER[1], 0);
    await t.o().sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, '3' FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 200", [x.id, ucuncu]);
    await t.lotluVer(x.id, ucuncu, '27');
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    await cikar(x, 2);
    const c = await t.istekle(x.id, 2);
    assert.match(c.govde.uyari ?? '', /(^|\s)EP-DNM-\d+ istasyonda yetmiyor/);
    assert.deepEqual((await t.satirlar(ucuncu)).map((r) => [r.kalite, r.m]), [['serbest', 18], ['karar_bekliyor', 6]], '18 öteki işin');
    assert.deepEqual((await t.satirlar(x.ikinci)).map((r) => [r.kalite, r.m]), [['serbest', 2]]);
    await t.bitir(x.id);
    await t.kararVer({ kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi }, 'red');
    assert.deepEqual((await t.satirlar(ucuncu)).map((r) => [r.kalite, r.m]), [['serbest', 18], ['red', 6]]);
    await t.defterTutar(x);
  });
  // Hatalıdan çıkan hurda kalite adımındadır, elle girilen hurda operasyonda: elle girilenin azaltılması ötekine dokunmaz.
  for (const y of YERLER) test(`${y.rota.ad} iş, 1 doğrudan ve 2 hatalıdan hurda: doğrudan girilen azaltılınca hatalının malzemesi dönmez`, async () => {
    const x = await kur(y, 6), h = await t.ayir(x, 2);
    await t.sayimYaz(x.id, 1, 'hurda');
    await t.kararVer(h, 'hurda');
    const once = await t.hal(x);
    assert.deepEqual([once['A karar_bekliyor'], once['B karar_bekliyor'], once['B serbest']], [undefined, undefined, y.rota === BIRLESME ? undefined : 1], JSON.stringify(once));
    await t.defterTutar(x);
    await t.sayimYaz(x.id, -1, 'hurda');
    await t.sayimYaz(x.id, 1);
    await t.bitir(x.id);
    await t.kalaniSay(x.id, 7);
    await t.halMi(x, { 'ürün serbest': 7 });
    // Kararın hurdası kişinin sayımı değildir, düzeltilemez.
    const s = (await t.o().sahip.tek<{ id: number }>("SELECT k.id FROM uretim_sayimi k JOIN uretim_emirleri_hatali_kaydi r ON r.kalite_is_emri_id = k.is_emri_id WHERE r.id = $1 AND k.tur = 'hurda'", [h.kayit]))!.id;
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${h.kol}/elle-duzeltme`, { sayimId: s, adet: 1, hurdaNedeniId: null, neden: 'ORN düzeltme' });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    await t.halMi(x, { 'ürün serbest': 7 });
  });
});
