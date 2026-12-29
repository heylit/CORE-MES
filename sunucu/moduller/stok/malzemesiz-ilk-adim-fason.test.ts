import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { ekKoyucu } from './malzemesiz-ilk-adim-ortak.test.ts';
import { fasonEksikGonderimSayisi } from './servis/pano.ts';

describe('stok: önünde malzemesiz operasyon olan işte fason ve lot (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = fasonOrtami('stok_malzemesiz_ilk_adim_fason');
  const ekKoy = ekKoyucu(t);
  type Kur = { ad: string; adimlar: DalAdimi[]; on: number[]; ek?: true };
  const ISLER: Kur[] = [
    { ad: 'başa ek operasyon', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }], on: [5, 10], ek: true },
    { ad: 'malzeme fasondan önceki ikinci operasyonda', adimlar: [{ op: 5 }, { op: 10, ham: '5' }, { op: 20 }, { op: 30 }], on: [5, 10] },
    { ad: 'öncüllü, malzeme fasondan önceki ikinci operasyonda', adimlar: [{ op: 5, oncul: [] }, { op: 10, ham: '5', oncul: [5] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }], on: [5, 10] },
  ];
  const DUZ: Kur = { ad: 'düz', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }], on: [10] };
  const kur = async (g: Kur, stok: string): Promise<FasonIsi> => {
    const x = await t.isKur({ adimlar: g.adimlar, stok });
    if (g.ek) await ekKoy(x.k.id);
    return x;
  };
  // Konum adı her işte ayrıdır; istasyondaki, firmadaki ve kabuldeki parça hâliyle karşılaştırılır.
  const goruntu = async (x: FasonIsi): Promise<unknown> => ({ istasyon: await t.istasyonda(x), firma: await t.firmada(x), toplam: await t.toplam(x.k.ham) });
  for (const elle of [undefined, '45'] as const) for (const g of ISLER) test(`${g.ad}: fason gidiş ve dönüş düz işteki gibi${elle === undefined ? '' : ', malzeme elle verilmiş'}`, async () => {
    const akis = async (is: Kur): Promise<unknown[]> => {
      const l: unknown[] = [], x = await kur(is, '45');
      if (elle !== undefined) await t.verildi(x.k, elle);
      for (const op of is.on) await t.say(x.k.id, 9, 0, op);
      l.push(await goruntu(x), await t.gidis(x, 9), await goruntu(x));
      await t.donusYazildi(x, 4); l.push(await goruntu(x));
      await t.donusYazildi(x, 5); l.push(await goruntu(x));
      assert.equal(await t.tamamla(x), 200);
      await t.sonaErdir(x, 9);
      return l;
    };
    assert.deepEqual(await akis(g), await akis(DUZ));
  });
  for (const g of ISLER) test(`${g.ad}: lotlu ham malzeme bir kez, lotuyla geçer`, async () => {
    const x = await kur(g, '0');
    const lot = await t.lotKoy(x, '45');
    for (const op of g.on) await t.say(x.k.id, 9, 0, op);
    assert.deepEqual(await t.istasyonda(x), [[10, 45]]);
    assert.deepEqual(await t.o().sahip.sorgu('SELECT DISTINCT parti_id::int AS p FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2', [x.k.id, x.k.ham]), [{ p: lot }]);
    assert.deepEqual(await t.o().sahip.sorgu("SELECT id FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND tur = 'cikis'", [x.k.id, x.k.ham]), []);
  });
  // Malzemenin girdiği operasyon fasondaysa önünde parça yoktur: ilk operasyonu fason olan işteki gibi eksik gönderim sayılmaz.
  test('malzeme fason operasyonda: panoda eksik gönderim sayılmaz, ilk operasyonu fason olan işteki gibi', async () => {
    const eksik = (): Promise<number> => t.o().vt.tx((db) => fasonEksikGonderimSayisi(db));
    const akis = async (adimlar: DalAdimi[], fasonOp: number): Promise<unknown[]> => {
      const x = await t.isKur({ adimlar, fasonOp, stok: '45' }), once = await eksik();
      for (const a of adimlar) if (a.op < fasonOp) await t.say(x.k.id, 9, 0, a.op);
      const c = await t.gidisYaz(x, 9);
      return [c.durum, await goruntu(x), await eksik() - once];
    };
    assert.deepEqual(await akis([{ op: 10 }, { op: 20, ham: '5' }, { op: 30 }], 20), await akis([{ op: 20, ham: '5' }, { op: 30 }], 20));
  });
});
