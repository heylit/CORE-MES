import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, emirSayim, kararliSayimiSonuclandir, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { bolunenKararOrtami } from './bolunen-karar-ortak.test.ts';
import { DALLI, DUZ } from './gec-karar-ortak.test.ts';
import type { Is } from './malzemesiz-ilk-adim-ortak.test.ts';
import { MALZEMESIZ } from './sartli-urun-ortak.test.ts';

// 5533, 5536, 5538: şartlı kabul edilmiş parça bölünen işte, dallı rotada, hepsi hatalı ayrılmış işte ve "Stoğa girişi sınırlar" ayarında. Veriler uydurmadır.
for (const lotlu of [true, false]) describe(`stok: şartlı parça işin öteki yollarında, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
  const t = bolunenKararOrtami(`stok_sartli_onay_yollar_${lotlu ? 'lotlu' : 'lotsuz'}`, lotlu);
  const adimi = async (id: number, op: number): Promise<number> => (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, op]))!.id;
  // İlk `ilk` parça karar bekler ve onaylanır, kalanı sayılır, adım biter.
  const ilkParcayla = async (id: number, op: number, ilk: number, kalan: number): Promise<void> => {
    await t.makineVer(id);
    const isEmriId = await adimi(id, op), say = (adet: number, ilkParca: 'gerekli' | 'gerekmez') => t.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, t.kim('operator'), id, { tur: 'saglam', adet } as never, { isEmriId, ilkParca })));
    await t.tx((db) => emirBaslat(db, t.kim('operator'), id, undefined, undefined, isEmriId));
    await say(ilk, 'gerekli');
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), id, 'onay', isEmriId));
    if (kalan > 0) await say(kalan, 'gerekmez');
    await t.bitir(id);
  };
  const ikisiSartli = async (x: Is): Promise<void> => {
    const [h] = await t.hataliylaBitir(x.id, 7, 2);
    await t.karar(h!, 'sartli_kabul');
  };
  test('dallı rota: dalın içinde ve birleşmede ilk parça onayı', async () => {
    const x = await t.isAc(DALLI, 'ret');
    await ikisiSartli(x);
    await ilkParcayla(x.id, 20, 3, 6);
    await t.say(x.id, 25, 9);
    await ilkParcayla(x.id, 30, 8, 1);
    await t.bitti(x, { serbest: 7, sartli: 2 });
  });
  test('partilere bölünmüş işin bir partisinde şartlı kabul: iki partinin ilk parça onayı şartı yerinde bırakır', async () => {
    const x = await t.isAc(DUZ, 'terminal'), [bir, iki] = await t.dagit(x.id, [5, 4]);
    const [h] = await t.hataliylaBitir(bir!, 3, 2);
    await t.karar(h!, 'sartli_kabul');
    await t.say(iki!, 10, 4);
    for (const op of [20, 30, 40]) {
      await ilkParcayla(bir!, op, 1, 4);
      await ilkParcayla(iki!, op, 2, 2);
    }
    assert.deepEqual(await t.parcalar(x), { 'ürün serbest': 7, 'ürün sartli': 2 });
  });
  // Üretim lotuna bağlı parça bölünen partide görünmez, sayım yanlış satırdan düşer (5500).
  if (!lotlu) test('iş, şartlı karardan sonra partilere bölünür: her partinin ilk parça onayı şartı yerinde bırakır', async () => {
    const x = await t.isAc(DUZ, 'ret');
    await ikisiSartli(x);
    const [bir, iki] = await t.dagit(x.id, [5, 4]);
    for (const op of [20, 30, 40]) {
      await ilkParcayla(bir!, op, 1, 4);
      await ilkParcayla(iki!, op, 2, 2);
    }
    assert.deepEqual(await t.parcalar(x), { 'ürün serbest': 7, 'ürün sartli': 2 });
  });
  test('ilk operasyonda hepsi hatalı: şartlı kabul edilen kadarı şartlıdır, kalanı hurdadır', async () => {
    for (const n of [3, 1]) for (const ilkParca of [false, true]) {
      const x = await t.isAc(DUZ, 'ret');
      const hurda = await t.hataliylaKolsuz(x.id, 9 - n), sartli = await t.hatali(x.id, n);
      await t.karar(sartli, 'sartli_kabul');
      await t.karar(hurda, 'hurda');
      for (const op of [20, 30, 40]) await (ilkParca ? ilkParcayla(x.id, op, n, 0) : t.say(x.id, op, n));
      await t.bitti(x, { sartli: n });
    }
  });
  test('"Stoğa girişi sınırlar" ayarında da aynı, malzemesiz rotada da', async () => {
    const ANAHTAR = 'uretim-emirleri.fazla-sayim-stogu', vt = t.o().sahip;
    await vt.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $1, '"sinirla"'::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [ANAHTAR]);
    try {
      for (const r of [DUZ, MALZEMESIZ]) {
        t.kanalSec('ret');
        const x = await (r === DUZ ? t.isAc(r, 'ret') : t.malzemesizAc(r));
        await ikisiSartli(x);
        for (const op of [20, 30]) await t.say(x.id, op, 9);
        await t.basla(x.id, 40);
        await t.sayimYaz(x.id, 5);
        await t.sayimYaz(x.id, 3);
        await t.sayimYaz(x.id, -4);
        await t.sayimYaz(x.id, 4);
        await t.bitir(x.id);
        await t.bitti(x, { serbest: 7, sartli: 2 });
      }
    } finally { await vt.sorgu('DELETE FROM ayar WHERE anahtar = $1', [ANAHTAR]); }
  });
});
