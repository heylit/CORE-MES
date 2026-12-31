// 5749: istasyonda işin işlenmemiş ham maddesi de dururken lotun reddi, önceki operasyonda sayılmış parçaya yazılır; ham maddeye ancak
// sayılmış parça yetmeyince geçer. Rota OP 10, 20, 30. Adetler [serbest, bekleyen, red, şartlı]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isEmriKaynagiYaz } from '../uretim-emirleri/disari.ts';
import { basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

describe('5749 ham madde dururken lot reddi (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = basOperasyonOrtami('stok_red_ham');
  const { ac, halde, istek, o, olur, yurut } = t;
  const tek = async (sql: string, p: unknown[]): Promise<number> => (await o().vt.tek<{ s: number }>(sql, p))!.s;
  const op20 = (id: number): Promise<number> => tek('SELECT id::int AS s FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20 ORDER BY sira DESC LIMIT 1', [id]);
  const redler = new Map<number, string[]>();
  const lot = async (e: Emir, karar: 'ret' | 'kabul', adet: number): Promise<void> => {
    const l = redler.get(e.id) ?? [], { id: kisiId } = await t.kisi('yonetici');
    const g = { uretimEmriId: e.id, isEmriId: await op20(e.id), istasyonId: e.ist.id, kisiId, adet: String(adet) };
    if (karar === 'kabul') return void await t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...g, lotNo: `ORN-YENI-${String(e.id)}`, redler: l }));
    redler.set(e.id, [...l, `ORN-R${String(l.length)}-${String(e.id)}`]);
    await t.tx((db) => istasyonLotKarari(db, { ...g, karar, lotNo: redler.get(e.id)!.at(-1)!, redler: l }));
  };
  const hepsi = async (): Promise<number[][]> => [await halde(null), await halde(10), await halde(20)];
  // İstasyona 40 ham madde verilir, OP 10'da `sayilan` parça sayılır.
  const kur = async (lotlu: boolean, sayilan: number): Promise<Emir> => {
    const e = await ac({ es: true, baslat: 10, ...(lotlu ? { lotlu: true as const } : {}) });
    await yurut(e, `10+${String(sayilan)}`);
    return e;
  };

  for (const lotlu of [true, false]) {
    const akis = `lot akışı ${lotlu ? 'açık' : 'kapalı'}`;
    test(`${akis}: reddedilen parça kırmızı olur, ham madde serbest kalır`, async () => {
      const e = await kur(lotlu, 9);
      await t.adimaBasla(e, 20);
      await lot(e, 'ret', 4);
      assert.deepEqual(await hepsi(), [[31, 0, 0, 0], [5, 0, 4, 0], [0, 0, 0, 0]]);
      await yurut(e, '20+5');
      assert.deepEqual(await hepsi(), [[31, 0, 0, 0], [0, 0, 4, 0], [5, 0, 0, 0]], 'reddedilen parça sayıma girmez');
    });
    test(`${akis}: OP 20'de sayılmışın ardından kalan parça reddedilir, kabul hepsini geri verir`, async () => {
      const e = await kur(lotlu, 9);
      await t.adimaBasla(e, 20);
      await yurut(e, '20+3');
      await lot(e, 'ret', 4);
      assert.deepEqual(await hepsi(), [[31, 0, 0, 0], [5, 0, 1, 0], [0, 0, 3, 0]]);
      await lot(e, 'kabul', 4);
      assert.deepEqual(await hepsi(), [[31, 0, 0, 0], [6, 0, 0, 0], [3, 0, 0, 0]]);
    });
  }
  test('sayılmış parça lota yetmeyince kalanı ham maddeden reddedilir; kısmi kabul önce parçayı geri verir', async () => {
    const e = await kur(true, 2);
    await t.adimaBasla(e, 20);
    await lot(e, 'ret', 4);
    assert.deepEqual(await hepsi(), [[36, 0, 2, 0], [0, 0, 2, 0], [0, 0, 0, 0]]);
    await lot(e, 'kabul', 2);
    assert.deepEqual(await hepsi(), [[36, 0, 2, 0], [2, 0, 0, 0], [0, 0, 0, 0]]);
  });
  test('bölünen işin kolunda da ret parçaya yazılır', async () => {
    const e = await kur(true, 9), yonetici = await t.kisi('yonetici');
    const c = await olur(istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, {
      adimSira: await tek('SELECT sira AS s FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id]), adet: 4,
      surum: await tek('SELECT surum AS s FROM uretim_emri WHERE id = $1', [e.id]), birlesmeOpNo: 30,
    }));
    const kol = { ...e, id: c.altEmirId }, makine = await t.makineEkle(e.ist.id), is = await op20(kol.id);
    await t.tx((db) => isEmriKaynagiYaz(db, yonetici, is, { tur: 'makine', id: makine }));
    await lot(kol, 'ret', 2);
    assert.deepEqual(await hepsi(), [[31, 0, 0, 0], [7, 0, 2, 0], [0, 0, 0, 0]]);
    await lot(kol, 'kabul', 2);
    assert.deepEqual(await hepsi(), [[31, 0, 0, 0], [9, 0, 0, 0], [0, 0, 0, 0]]);
  });
});
