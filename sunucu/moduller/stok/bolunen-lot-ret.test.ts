import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';

describe('5500: karar bölmeden ya da katılmadan sonra gelir', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_ret');
  const adimi = async (e: number, op: number) => (await t.s().tek<{ id: number; ist: number }>('SELECT id, istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!;

  // Bölünürken yalnız serbest parça ayrılır; kırmızısı kalkan, partinin eksiğini tamamlar. Partide parça hep bütündür.
  for (const r of [DUZ, ONCULLU]) for (const nasil of ['dağıtılır', 'ikiye bölünür'] as const) for (const n of [2, 5, 9]) test(`${r.ad} rota: 9 parçanın ${String(n)}'i reddedilir, iş ${nasil}, sonra kabul edilir: partiler payını bütün parçayla alır`, async () => {
    const x = await t.isAc(r, 'ret');
    await t.say(x, x.id, 10, 9);
    const i = await adimi(x.id, 20), karar = { uretimEmriId: x.id, isEmriId: i.id, istasyonId: i.ist, kisiId: t.yonetici(), adet: String(n) };
    await t.olay(x, 'ret', () => t.tx((db) => istasyonLotKarari(db, { ...karar, karar: 'ret', lotNo: `ORN-R${String(x.id)}` })));
    const p = nasil === 'dağıtılır' ? await t.dagit(x, x.id, [5, 4]) : [await t.kolAyir(x, x.id, 2, 5, 40, 'p1'), t.adla(x.id, 'p2')];
    const ara = await t.satirlar(x);
    assert.ok(ara.every((y) => Number.isInteger(y.adet)), JSON.stringify(ara));
    // Her parti kendi payını kabul eder (5625); kabul öteki partinin kırmızısını bırakmaz.
    for (const [e, adet] of [[p[0]!, 5], [p[1]!, 4]] as const) {
      const k = await adimi(e, 20);
      await t.olay(x, 'kabul', () => t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...karar, uretimEmriId: e, isEmriId: k.id, istasyonId: k.ist, adet: String(adet), lotNo: `ORN-Y${String(e)}`, redler: [`ORN-R${String(x.id)}`] })));
      if (e !== p[0]) continue;
      const p1 = ara.filter((y) => y.is === 'p1' && y.kalite === 'serbest').reduce((a, y) => a + y.adet, 0);
      assert.equal((await t.satirlar(x)).filter((y) => y.kalite === 'red').reduce((a, y) => a + y.adet, 0), n - (5 - p1), 'ilk kabulden sonra öteki partinin kırmızısı durur');
    }
    assert.deepEqual(await t.tablo(x), { 'p1 OP10': 5, 'p2 OP10': 4 });
    for (const [e, adet] of [[p[0]!, 5], [p[1]!, 4]] as const) await t.sirayla(x, e, [20, 30], adet);
    assert.deepEqual(await t.tablo(x), { 'p1 OP30': 5, 'p2 OP30': 4 });
  });

  // Kolun OP 20'de sayılan ilk parçasının kararı, kol OP 40'ta katıldıktan sonra verilir ya da lotu o sırada taşınır.
  for (const r of [DUZ, ONCULLU]) for (const sonra of ['onay', 'ret', 'taşıma'] as const) test(`${r.ad} rota: kol katıldıktan sonra ${sonra}: kolun kartı geçerlidir, parçası kendi lotunda kalır`, async () => {
    await t.s().sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-ilk-parca-bitirme', '"gec"'::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
    const x = await t.isAc(r, 'ret');
    const yap = async (e: number, op: number, adet: number, bekleyen = 0): Promise<void> => {
      await t.makineVer(e);
      const { id: isEmriId } = await adimi(e, op), kim = t.kim('operator');
      await t.tx((db) => emirBaslat(db, kim, e, undefined, undefined, isEmriId));
      if (adet > bekleyen) await t.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, kim, e, { tur: 'saglam', adet: adet - bekleyen }, { ilkParca: 'gerekmez', isEmriId })));
      if (bekleyen > 0) await t.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, kim, e, { tur: 'saglam', adet: bekleyen }, { kararBekliyor: true, isEmriId })));
      await t.tx((db) => operatorTerminaliyle(db, () => emirBitir(db, kim, e, undefined, undefined, isEmriId)));
    };
    await yap(x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 5, 40);
    await yap(kol, 20, 5, sonra === 'taşıma' ? 0 : 2);
    await yap(kol, 30, 5);
    await yap(x.id, 20, 4);
    await yap(x.id, 30, 4);
    const kart = await t.lotIdsi(kol);
    if (sonra === 'taşıma') {
      const g = await t.gonder(x, 5, [x.id], { lotunIsi: kol });
      await t.olay(x, 'alma', () => g.al());
    } else {
      const { id } = await adimi(kol, 20);
      await t.olay(x, 'karar', () => t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), kol, sonra, id)));
    }
    assert.deepEqual(await t.tablo(x), { 'ana OP30': 4, 'kol OP30': sonra === 'ret' ? 3 : 5, ...(sonra === 'ret' ? { 'kol OP30 red': 2 } : {}) });
    assert.deepEqual(await t.s().tek('SELECT durum FROM stok_refakat_partisi WHERE id = $1', [kart]), { durum: 'acik' });
  });
});
