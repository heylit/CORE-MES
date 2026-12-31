// 5642: öncüllü ve dallı rotada ölçümle ayrılan hatalı parçanın kararı; karar beklerken bölünen iş. Lot akışı açık, 9 parça, 3'ü hatalı.
// Sonuç, operatörün elle ayırdığı parçanınkiyle aynıdır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KmAyirmaOnizlemesi } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import { bolunenKararOrtami, KARARLAR } from './bolunen-karar-ortak.test.ts';
import { DALLI, DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

describe('5642 ölçümle ayrılan hatalı parçanın kararı, öncüllü ve bölünen iş (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = bolunenKararOrtami('stok_olcum_karari_dalli', true);
  const ekle = async (sql: string, p: readonly unknown[]): Promise<number> => (await t.o().sahip.tek<{ id: number }>(sql, [...p]))!.id;
  const balonAc = async (malzemeNo: number): Promise<number> => {
    const yon = t.kim('yonetici').id, ozet = createHash('sha256').update(randomUUID()).digest('hex');
    await t.o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, yon]);
    const belge = await ekle("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [yon]);
    const resim = await ekle(
      "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'ORN resim', $4, $4) RETURNING id", [malzemeNo, belge, ozet, yon]);
    return ekle("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 1, 'Ø10', '9.95', '10.05', $2) RETURNING id", [resim, yon]);
  };
  const kalite = async <T>(yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<T> => {
    const c = await t.istek<T>('yonetici', yontem, `/kalite-merkezi/${yol}`, govde);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  // OP 20'de sayılmış 3 parça sınır dışı ölçümle ayrılır, üçü de hatalı çıkar; sonraki ölçüm uygundur.
  const ayrilan = async (x: Is): Promise<Ayrilan> => {
    const { m } = (await t.o().sahip.tek<{ m: number }>('SELECT malzeme_no::int AS m FROM uretim_emri WHERE id = $1', [x.id]))!, balon = await balonAc(m);
    const is = (await t.o().sahip.tek<{ id: number; makine: number }>('SELECT id::int AS id, makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.id]))!;
    const olc = (uygun: boolean): Promise<number> => ekle(
      `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, is_emri_id, makine_id, zaman)
       VALUES ($1, $2, $3, $4, 'operator', $5, $6, $7, clock_timestamp()) RETURNING id::int AS id`, [balon, x.id, uygun ? '10' : '100', uygun, t.kim('operator').id, is.id, is.makine]);
    const olcum = await olc(false), g = await kalite<KmAyirmaOnizlemesi>('GET', `olcum-cevaplari/${String(olcum)}/ayirma`);
    await kalite('POST', `olcum-cevaplari/${String(olcum)}`, { cevap: 'dogru', gorulen: { ayrilacak: g.ayrilacak, kalan: g.kalan } });
    const ayirma = await ekle('SELECT id::int AS id FROM kalite_merkezi_ayirma WHERE olcum_id = $1', [olcum]);
    await kalite('POST', `ayirmalar/${String(ayirma)}/karar`, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'EP-H' });
    await olc(true);
    return (await t.o().sahip.tek<Ayrilan>('SELECT id::int AS kayit, hedef_emir_id::int AS kol, true AS "kolAcildi" FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [x.id]))!;
  };
  // OP 20: 3 sayılır ve ayrılır, karar beklerken 6 sağlam daha sayılıp biter.
  const kur = async (r: Rota): Promise<{ x: Is; h: Ayrilan }> => {
    const x = await t.isAc(r, 'ret');
    await t.say(x.id, 10, 9);
    await t.basla(x.id, 20);
    await t.sayimYaz(x.id, 2);
    const h = await ayrilan(x);
    await t.sayimYaz(x.id, 6);
    await t.bitir(x.id);
    assert.deepEqual(await t.parcalar(x), { 'OP10 karar_bekliyor': 3, 'OP20 serbest': 6 }, 'yalnız ayrılan bekler');
    return { x, h };
  };
  const SONUC = { kabul: { 'ürün serbest': 9 }, rework: { 'ürün serbest': 9 }, sartli_kabul: { 'ürün serbest': 6, 'ürün sartli': 3 }, hurda: { 'ürün serbest': 6 }, red: { 'OP10 red': 3, 'ürün serbest': 6 } } as const;
  for (const k of [...KARARLAR, 'red'] as const) {
    const eksik = k === 'hurda' || k === 'red' ? 3 : 0;
    const kararlastir = async (h: Ayrilan): Promise<void> => { await t.kararVer(h, k); if (k === 'rework') await t.kalaniSay(h.kol, 3); };
    for (const r of [ONCULLU, DALLI]) test(`${r.ad} rota: ${k}`, async () => {
      const { x, h } = await kur(r);
      await kararlastir(h);
      if (r === DALLI) await t.say(x.id, 25, 9);
      await t.kalaniSay(x.id, 9 - eksik);
      assert.deepEqual(await t.parcalar(x), SONUC[k]);
    });
    test(`iş, kararı beklerken ikiye bölünür: ${k}`, async () => {
      const { x, h } = await kur(DUZ), parti = await t.kolAyir(x.id, 3, 3, 40);
      await kararlastir(h);
      await t.kalaniSay(parti, 3);
      await t.say(x.id, 30, 6 - eksik);
      await t.kalaniSay(x.id, 9 - eksik);
      assert.deepEqual(await t.parcalar(x), SONUC[k]);
    });
    test(`bölünmüş işin partisinde ayrılır: ${k}`, async () => {
      const x = await t.isAc(DUZ, 'ret');
      await t.say(x.id, 10, 9);
      const [parti, oteki] = (await t.dagit(x.id, [5, 4])) as [number, number];
      await t.basla(parti, 20);
      await t.sayimYaz(parti, 2);
      const h = await ayrilan({ ...x, id: parti });
      assert.deepEqual(await t.parcalar(x), { 'OP10 karar_bekliyor': 3, 'OP10 serbest': 6 });
      await kararlastir(h);
      await t.sayimYaz(parti, 2);
      await t.bitir(parti);
      await t.kalaniSay(parti, 5 - eksik);
      await t.kalaniSay(oteki, 4);
      assert.deepEqual(await t.parcalar(x), SONUC[k]);
    });
  }
});
