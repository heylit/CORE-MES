import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KmOnaylaCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { kmEtkilenenSorusu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { ilkSatirlar } from './etkilenen-cevap-ortak.test.ts';

// Bölünen işin lotları terminal dışındaki yollarda: masa kaydı, üretim girişi tablosu, ek operasyon ve uygunsuzluk (ADR 0036).
describe('5500: bölünen işin lotları terminal dışındaki yollarda', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_lot_yollar');
  type X = Awaited<ReturnType<typeof t.isAc>>;
  const onunde = async (r: typeof DUZ, op: number): Promise<{ x: X; kol: number }> => {
    const x = await t.isAc(r, 'terminal');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, op);
    const ara = [20, 30].filter((o) => o < op);
    await t.sirayla(x, kol, ara, 4);
    await t.sirayla(x, x.id, ara, 5);
    return { x, kol };
  };
  const isEmri = async (e: number, op: number): Promise<{ id: number; makine: number | null }> =>
    (await t.s().tek<{ id: number; makine: number | null }>('SELECT id::int, makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!;
  const tablo = async (e: number, op: number, eski: number | null, yeni: number): Promise<string[]> => {
    const c = await t.istek<{ uyarilar: string[] }>('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', {
      operasyonlar: [{ isEmriId: (await isEmri(e, op)).id, saglam: { eski, yeni }, bitir: false }], operatorId: t.kim('operator').id, tarih: null, neden: eski === null ? null : 'ORN', hurdaNedeniId: null, onaylanan: [] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.uyarilar;
  };
  const elle = async (e: number, op: number, saglam: number): Promise<void> => {
    await t.makineVer(e);
    const i = await isEmri(e, op);
    const c = await t.istek<object>('yonetici', 'POST', `/adimli-emirler/${String(e)}/elle-hareket`, {
      isEmriId: i.id, baslangic: null, bitis: null, saglam, hurda: 0, hurdaNedeniId: null, operatorId: t.kim('operator').id, makineId: i.makine, not: null, engelOnayi: true });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  for (const [r, op] of [[DUZ, 40], [ONCULLU, 30]] as const) {
    const hal = op === 40 ? 'ürün' : 'OP30';
    test(`${r.ad} rota, OP ${String(op)}'ta katılır, masadan 9 tek kayıtta: paylar iki lota`, async () => {
      const { x } = await onunde(r, op);
      await t.olay(x, 'elle', () => elle(x.id, op, 9));
      assert.deepEqual(await t.tablo(x), { [`ana ${hal}`]: 5, [`kol ${hal}`]: 4 });
    });
    test(`${r.ad} rota, OP ${String(op)}'ta katılır, tablodan 9, sonra 7, sonra 9: yine 5 ve 4`, async () => {
      const { x } = await onunde(r, op);
      await t.olay(x, 'tablo 9', () => tablo(x.id, op, null, 9));
      await t.olay(x, 'tablo 7', () => tablo(x.id, op, 9, 7));
      await t.olay(x, 'tablo 9', () => tablo(x.id, op, 7, 9));
      assert.deepEqual(await t.tablo(x), { [`ana ${hal}`]: 5, [`kol ${hal}`]: 4 });
    });
  }
  test('partiye bölmeden sonra ek operasyon eklenir: parçası kendi lotuyla geçer', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    await t.say(x, x.id, 10, 9);
    const [p1, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
    const m = (await t.s().tek<{ m: number; t: number }>('SELECT makine_id::int AS m, operasyon_tipi_id::int AS t FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND makine_id IS NOT NULL LIMIT 1', [x.id]))!;
    const c = await t.istek<object>('yonetici', 'POST', `/adimli-emirler/${String(p2)}/ek-adim`, {
      oncekiOpNo: 20, opNo: 25, tur: 'ek', ad: 'ORN ek', operasyonTipiId: m.t, kaynak: { tur: 'makine', id: m.m }, ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, aciklama: null, surum: await t.surum(p2) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.sirayla(x, p2, [20, 25, 30, 40], 4);
    await t.sirayla(x, p1, [20, 30, 40], 5);
    assert.deepEqual(await t.tablo(x), { 'p1 ürün': 5, 'p2 ürün': 4 });
  });

  const partisi = async (e: number, malzeme: number): Promise<string> => (await t.s().tek<{ l: string }>(
    'SELECT p.lot_no AS l FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id JOIN stok_bakiye b ON b.parti_id = p.id WHERE r.uretim_emri_id = $1 AND p.malzeme_id = $2 AND b.miktar > 0 LIMIT 1', [e, malzeme]))!.l;
  const uygunsuz = async (lot: string): Promise<void> => {
    const kimlik = `ORN-${randomUUID().slice(0, 8)}`, govde = { no: kimlik, durum: 'Açık', lot, emir: '' };
    const yaz = (etkilenenParcalar?: object) => t.istek<KmOnaylaCevabi>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: null, ...(etkilenenParcalar === undefined ? {} : { etkilenenParcalar }) });
    let c = await yaz();
    const soru = kmEtkilenenSorusu.safeParse((c.govde as { ayrinti?: unknown }).ayrinti);
    if (soru.success) c = await yaz(ilkSatirlar(soru.data.etkilenenParcalar));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  test('partinin lotuna uygunsuzluk: yalnız onun 4 parçası kırmızıdır', async () => {
    const { x, kol } = await onunde(DUZ, 40);
    await uygunsuz(await partisi(kol, x.ham));
    assert.deepEqual(await t.tablo(x), { 'ana OP30': 5, 'kol OP30 red': 4 });
  });
  test('ürün çıktıktan sonra partinin ürün lotuna uygunsuzluk: yalnız 4 ürün kırmızıdır', async () => {
    const { x, kol } = await onunde(DUZ, 40);
    await elle(x.id, 40, 9);
    const urun = (await t.s().tek<{ m: number }>('SELECT malzeme_no::int AS m FROM uretim_emri WHERE id = $1', [x.id]))!.m;
    await uygunsuz(await partisi(kol, urun));
    assert.deepEqual(await t.tablo(x), { 'ana ürün': 5, 'kol ürün red': 4 });
  });
});
