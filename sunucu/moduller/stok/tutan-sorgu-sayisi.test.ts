import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';

// 5563 G4: tutma kaydı sıcak yola en çok birkaç satır ekler, tutulan parçası olmayan sayım ve geçişe hiçbir sorgu eklemez.
describe('5563 tutma kaydının eklediği sorgu (gerçek PostgreSQL)', { timeout: 120_000 }, () => {
  const { ac, adimaSay, gecir, kararVer, o, uygunsuzlukAc, kapat } = gecenKararOrtami('stok_tutan_sorgu');
  const sorguSay = async (is: () => Promise<unknown>): Promise<{ kayit: number; hepsi: number }> => {
    const vt = o().vt, tx = vt.tx, n = { kayit: 0, hepsi: 0 };
    Object.defineProperty(vt, 'tx', { configurable: true, writable: true, value: (f: (db: Db) => Promise<unknown>) => tx((db: Db) => {
      for (const ad of ['sorgu', 'tek'] as const) {
        const asil = db[ad].bind(db) as (sql: string, ...x: unknown[]) => Promise<unknown>;
        Object.defineProperty(db, ad, { configurable: true, value: (sql: string, ...x: unknown[]) => { n.hepsi += 1; if (sql.includes('stok_tutan_')) n.kayit += 1; return asil(sql, ...x); } });
      }
      return f(db);
    }) });
    try { await is(); } finally { vt.tx = tx; }
    return n;
  };
  test('sağlam sayım, geçiş ve azaltma sorgu eklemez; bekleyen sayım ve karar en çok üç', async (c) => {
    const e = await ac({ adimlar: 2 }), u = 'ORN-TS-1';
    const olc = async (ad: string, sinir: number, is: () => Promise<unknown>): Promise<void> => {
      const n = await sorguSay(is);
      c.diagnostic(`${ad}: ${String(n.hepsi)} sorgunun ${String(n.kayit)} tanesi tutma kaydı`);
      assert.ok(n.kayit <= sinir, `${ad}: ${String(n.kayit)} sorgu, sınır ${String(sinir)}`);
    };
    await olc('sağlam sayım', 0, () => adimaSay(e, 10, 8));
    await olc('sayımı azaltma', 0, () => adimaSay(e, 10, -1));
    await olc('geçiş', 0, () => gecir(e, 4));
    await olc('son adımda sağlam sayım', 0, () => adimaSay(e, 20, 2));
    await olc('bekleyen sayım', 1, () => adimaSay(e, 10, 3, true));
    await olc('ilk parça onayı', 3, () => kararVer(e, 10, 'onay'));
    await olc('uygunsuzluk açma', 3, () => uygunsuzlukAc(u, e.parti, 2, e));
    await olc('uygunsuzluk kapatma', 4, () => kapat(u, 'Hurda'));
    // Kırmızı girdiyle yapılan ürün iki satırla girer: sağlamdan ve kırmızıdan olan; ikisi de kendi kararını bekler, kırmızının girdisi ürüne bağlanır.
    const b = await ac({ adimlar: 2 }), k = 'ORN-TS-2';
    await adimaSay(b, 10, 3); await uygunsuzlukAc(k, b.parti, 2, b); await gecir(b, 1); await gecir(b, 2, 'red');
    await olc('kırmızı girdiyle bekleyen sayım', 3, () => adimaSay(b, 20, 3, true));
    await olc('kırmızı üründe ilk parça onayı', 4, () => kararVer(b, 20, 'onay'));
  });
});
