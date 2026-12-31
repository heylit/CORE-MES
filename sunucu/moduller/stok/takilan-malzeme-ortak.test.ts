import assert from 'node:assert/strict';
import { dalliHataliLotuOrtami } from './dalli-hatali-lotu-ortak.test.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5713: hatalı parçaya aynı operasyonda takılan malzeme (B) parçayla (A) birlikte tutulur: karar beklerken bekler, rette kırmızı olur, kabulde
// kendi lotuna döner. Dallı işte öteki dalın parçası, düz işte operasyonun girdisidir. Veriler uydurmadır; her dosya kendi veritabanıyla koşar.
export const BIRLESME: Rota = {
  ad: 'dallı', malzemesiz: [], adimlar: [{ op: 100, dal: 'A', ham: '5', oncul: [] }, { op: 200, dal: 'A', oncul: [100] }, { op: 250, dal: 'B', ikinci: '2', oncul: [] }, { op: 300, oncul: [200, 250] }],
};
export const TAKMA: Rota = { ad: 'düz', malzemesiz: [], adimlar: [{ op: 100, ham: '5' }, { op: 200, ikinci: '2' }, { op: 300 }, { op: 400 }] };
export const YERLER = [{ rota: BIRLESME, once: [100, 200, 250] }, { rota: TAKMA, once: [100] }] as const;
export type Yer = (typeof YERLER)[number];
type Hal = Record<string, number>;

export function takilanOrtami(sema: string) {
  const t = dalliHataliLotuOrtami(sema);
  const { o } = t;
  // Defter ile bakiye satır satır aynıdır, eksi satır yoktur.
  const defterTutar = async (x: Is): Promise<void> => {
    const kartlar = [x.ham, x.ikinci, (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.id]))!.m];
    assert.deepEqual(await o().sahip.sorgu(
      `WITH h AS (
         SELECT malzeme_id, kaynak_konum_id AS konum, parti_id AS parti, kaynak_statu_id AS statu, COALESCE(kaynak_kalite_durumu, 'serbest') AS kalite, -miktar AS m FROM stok_hareketi WHERE kaynak_konum_id IS NOT NULL
         UNION ALL SELECT malzeme_id, hedef_konum_id, COALESCE(hedef_parti_id, parti_id), hedef_statu_id, COALESCE(hedef_kalite_durumu, 'serbest'), miktar FROM stok_hareketi WHERE hedef_konum_id IS NOT NULL
         UNION ALL SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, -miktar FROM stok_bakiye)
       SELECT malzeme_id, konum, parti, statu, kalite, sum(m)::text AS m FROM h WHERE malzeme_id = ANY($1::int[]) GROUP BY 1, 2, 3, 4, 5 HAVING sum(m) <> 0`, [kartlar]), [], 'defter ile bakiye aynı');
    assert.deepEqual(await o().sahip.sorgu('SELECT malzeme_id, konum_id, kalite_durumu, miktar FROM stok_bakiye WHERE malzeme_id = ANY($1::int[]) AND miktar < 0', [kartlar]), [], 'eksi satır yok');
  };
  const halMi = async (x: Is, beklenen: Hal, not = ''): Promise<void> => { assert.deepEqual(await t.hal(x), beklenen, not); await defterTutar(x); };
  // Kartın satırları: lot numarası (lotsuzda null), kalite ve miktar.
  const satirlar = (malzemeId: number): Promise<{ parti: number; lot: string | null; kalite: string; m: number }[]> => o().sahip.sorgu(
    `SELECT b.parti_id::int AS parti, r.lot_no AS lot, b.kalite_durumu AS kalite, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id = $1 GROUP BY 1, 2, 3 HAVING sum(b.miktar) <> 0 ORDER BY 1, 3`, [malzemeId]);
  // Takma operasyonuna gelinir; 9 parçanın sağlamı sayılır, gerisi hatalı ayrılacaktır.
  const kur = async (y: Yer, saglam = 7): Promise<Is> => {
    const x = await t.isAc(y.rota, 'ret');
    for (const op of y.once) await t.say(x.id, op, 9);
    if (saglam === 0) return x;
    await t.basla(x.id);
    if (saglam > 1) await t.sayimYaz(x.id, saglam - 1);
    return x;
  };
  // Düz işte B'nin stoğu istasyonda lotsuz partide durur.
  const lotsuzKur = async (miktarlar: number[]): Promise<Is> => {
    const x = await kur(YERLER[1], 0);
    const s = (await o().sahip.tek<{ konum: number; parti: number }>("SELECT konum_id AS konum, parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0", [x.ikinci]))!;
    const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ikinci, konumId: s.konum, partiId: s.parti, miktar: '18', cikisNedeni: 'diger', aciklama: 'ORN çıkış', uretimEmriId: x.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    for (const m of miktarlar) {
      const g = await t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: x.ikinci, miktar: String(m), konumId: s.konum }] });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
    }
    return x;
  };
  const ayir = (x: Is, adet = 2, emir = x.id): Promise<Ayrilan> => t.ayir(x, emir, adet, 'lotsuz', 'A');
  const ayirSmartes = (x: Is, adet = 2): Promise<Ayrilan> => t.ayir(x, x.id, adet, 'SmartES', 'A');
  // Takma operasyonu bitmeden sayılan parça: dallıda ürün, düzde takılmış A.
  const sayilan = (y: Yer, n: number): Hal => (n === 0 ? {} : { [y.rota === BIRLESME ? 'ürün serbest' : 'A serbest']: n });
  const temiz = (): void => assert.deepEqual(t.uyarilar.splice(0), []);
  return { ...t, defterTutar, halMi, satirlar, kur, lotsuzKur, ayir, ayirSmartes, sayilan, temiz };
}
export type TakilanOrtami = ReturnType<typeof takilanOrtami>;
