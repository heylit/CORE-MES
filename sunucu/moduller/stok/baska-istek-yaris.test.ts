import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { kararEksisiOrtami, type Emir } from './karar-eksisi-ortak.test.ts';

// 5250: depo ile operatör aynı işin malzemesini aynı anda ister; biri ötekini bekler, tek istek açılır. Veriler uydurmadır.
describe('stok: aynı işin malzemesi aynı anda istenir (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, basla, emirAc, istek, o, yeniFreze } = kararEksisiOrtami('stok_baska_istek_yaris');
  beforeEach(yeniFreze);
  const yaz = async (yol: string, govde: object): Promise<number> => (await istek('yonetici', 'POST', yol, govde)).durum;
  const yollar = {
    hazirla: (e: Emir) => yaz(`/stok/uretim-emirleri/${String(e.id)}/malzeme-hazirla`, { kaynakKimligi: randomUUID() }),
    terminal: (e: Emir) => yaz('/stok/uretim-hazirligi', { uretimEmriId: e.id, istasyonId: e.ist.id }),
    'malzeme iste': (e: Emir) => yaz('/stok/teslim-kutusu/is-malzemeleri/iste', { istasyonId: e.ist.id, uretimEmriId: e.id, opNo: 10, malzemeId: yer.hm, kaynakKonumId: null, buEmrin: null, kaynakKimligi: randomUUID() }),
    'başlat': async (e: Emir) => { await basla(e.id); return 200; },
  } as const;
  type Yol = keyof typeof yollar;
  const ciftler: readonly (readonly [Yol, Yol])[] = [['hazirla', 'terminal'], ['hazirla', 'malzeme iste'], ['hazirla', 'başlat'], ['terminal', 'başlat']];
  // İlk basan isteği yazarken bekletilir, ikincisi arkasına girer. Geç kalan depo ya da "malzeme iste" 409 alır: malzeme zaten istenmiştir.
  for (const [a, b] of ciftler) for (const [ilk, son] of [[a, b], [b, a]] as const) test(`önce ${ilk}, sonra ${son}: tek istek`, async () => {
    const e = await emirAc(4, { hamYeri: yer.depo });
    const c: Promise<number>[] = [];
    await o().sahip.tx(async (db) => {
      await db.sorgu('LOCK TABLE stok_malzeme_istegi IN SHARE ROW EXCLUSIVE MODE');
      const { p } = (await db.tek<{ p: number }>('SELECT pg_backend_pid() AS p'))!;
      for (const [i, yol] of [ilk, son].entries()) { c.push(yollar[yol](e)); await kilitteBekleyenler(o().sahip, p, i + 1); }
    });
    const durumlar = await Promise.all(c);
    const istekler = (await o().sahip.sorgu<{ m: number }>('SELECT miktar::float8 AS m FROM stok_malzeme_istegi WHERE uretim_emri_id = $1', [e.id])).map((x) => x.m);
    assert.deepEqual([durumlar, istekler], [[200, son === 'hazirla' || son === 'malzeme iste' ? 409 : 200], [4]]);
  });
});
