// 5703: lotu bilinmeyen parçanın etiketine emrin açık kartının lotu yazılmaz; lot akışı kapalı ve açıkken. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { FasonTasimaCevabi, FasonTasiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { teslimEtiketleri, uretimEtiketleri } from './disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';

for (const lotlu of [false, true]) describe(`5703 lotsuz parçanın etiketi, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, () => {
  const t = fasonOrtami(`stok_lotsuz_etiket_${lotlu ? 'acik' : 'kapali'}`, { lotlu });
  t.kanaliAyarla('terminal');
  const { o, istek, kur, isKur, say, depoGozu } = t;
  const tamam = <T>(c: { durum: number; govde: T }): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const sayi = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ n: number }>(sql, p))!.n;
  const lotAc = async (malzemeId: number, miktar: string): Promise<number> => {
    tamam(await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar, konumId: await depoGozu() }] }));
    return sayi('SELECT max(id)::int AS n FROM stok_parti WHERE malzeme_id = $1', [malzemeId]);
  };
  const lotsuzKoy = async (malzemeId: number, miktar: string): Promise<void> => {
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', $3, now())", [malzemeId, await depoGozu(), miktar]);
  };
  type Teslim = { id: number; surum: number };
  const gonder = async (k: Dizi, g: { malzemeId?: number; partiId?: number | null; miktar: string }): Promise<Teslim> => tamam(await istek<{ teslim: Teslim }>('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: g.malzemeId ?? k.ham, miktar: g.miktar, statuId: null, partiId: g.partiId ?? null, kaynak: { konumId: await depoGozu() },
    hedef: { istasyonId: await sayi('SELECT istasyon_id AS n FROM stok_konum WHERE id = $1', [k.konum]) }, uretimEmriId: k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
  })).teslim;
  const al = async (x: Teslim, miktar: string): Promise<void> => { tamam(await istek('operator', 'POST', `/stok/teslimler/${String(x.id)}/teslim-al`, { surum: x.surum, alinan: miktar })); };
  const etiketLotu = async (x: Teslim): Promise<string | null> => (await o().vt.tx((db) => teslimEtiketleri(db, [x.id])))[0]!.lotNo;
  const acikKart = (k: Dizi): Promise<number> => sayi("SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND durum = 'acik'", [k.id]);

  test('K3, K6: işin tek kartı açıkken lotsuz taşınan malzemenin etiketinde lot boş; etiket teslim alınır', async () => {
    const k = await kur({ stok: '0' });
    const lotluTeslim = await gonder(k, { partiId: await lotAc(k.ham, '25'), miktar: '25' });
    assert.notEqual(await etiketLotu(lotluTeslim), null);
    await al(lotluTeslim, '25');
    assert.equal(await acikKart(k), 1);
    await lotsuzKoy(k.ham, '20');
    const x = await gonder(k, { miktar: '20' });
    assert.equal(await etiketLotu(x), null);
    await al(x, '20');
    assert.equal(await sayi('SELECT sum(miktar)::float8 AS n FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [k.ham, k.konum]), 45);
  });

  test('K9: ham maddenin tek kartı açıkken lotsuz ikinci malzemenin etiketine ham maddenin lotu yazılmaz', async () => {
    const k = await kur({ stok: '0' });
    await al(await gonder(k, { partiId: await lotAc(k.ham, '45'), miktar: '45' }), '45');
    assert.equal(await acikKart(k), 1);
    await lotsuzKoy(k.ikinci, '18');
    assert.equal(await etiketLotu(await gonder(k, { malzemeId: k.ikinci, miktar: '18' })), null);
  });

  // OP 10'dan çıkan, fasona gidecek parça: lot, miktar.
  const parcalar = async (k: Dizi): Promise<{ statu: number; lot: number | null; m: number }[]> => o().sahip.sorgu(
    'SELECT statu_id::int AS statu, parti_id::int AS lot, miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT NULL AND miktar <> 0 ORDER BY parti_id NULLS LAST', [k.ham, k.konum]);
  const birak = async (k: Dizi, isEmriId: number, adet: number, kalan: number): Promise<FasonTasiCevabi> => tamam(await istek<FasonTasiCevabi>('yonetici', 'POST', `/stok/fason-adimlari/${String(isEmriId)}/birak`, {
    kaynakKonumId: k.konum, malzemeId: k.ham, statuId: (await parcalar(k))[0]!.statu, adet, gorulenKalan: kalan, kaynakKimligi: randomUUID() }));
  const uretimLotlari = async (idler: number[]): Promise<(string | null)[]> => (await o().vt.tx((db) => uretimEtiketleri(db, idler))).map((e) => e.lotNo);

  // İşin tek kartı A: 25'lik lot biter, kalan 4 parça malzemesiz sayılır. 9 parça bırakılır, iki etiket açılır.
  const karisik = async () => {
    const { k, isEmriId } = await isKur({ stok: '0' });
    const a = await gonder(k, { partiId: await lotAc(k.ham, '25'), miktar: '25' });
    await al(a, '25');
    await say(k.id, 9);
    assert.deepEqual((await parcalar(k)).map((x) => [x.lot === null, x.m]), [[false, 25], [true, 20]]);
    assert.equal(await acikKart(k), 1);
    return { k, isEmriId, lotA: await etiketLotu(a), c: await birak(k, isEmriId, 9, 9) };
  };

  test("K7, K14: A lotu bitince malzemesiz sayılan parçanın etiketine A yazılmaz; sonra gelen B'nin etiketinde B yazar, eski etiket yeniden basılınca da boş kalır", async () => {
    const { k, lotA, c } = await karisik();
    const idler = c.etiketler.map((x) => x.id);
    assert.deepEqual(await uretimLotlari(idler), [lotA, null]);
    const b = await gonder(k, { partiId: await lotAc(k.ham, '20'), miktar: '20' });
    const lotB = await etiketLotu(b);
    assert.equal(lotB !== null && lotB !== lotA, true);
    await al(b, '20');
    assert.deepEqual(await uretimLotlari(idler), [lotA, null]);
  });

  test('K8, K11: bir kısmı lotsuz bırakma bunu söyler; eksik alınınca okutulan lotun, numarası yazılan etiketin parçası düşer', async () => {
    const salon = await sayi("INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ('ORN-LE', 'ORN Salon', 20, 20, 2, $1) RETURNING id AS n", [t.yonetici()]);
    const cizim = await sayi("INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'sevkiyat', 'Sevkiyat alanı', 3, 3, 0, 4, 2) RETURNING id AS n", [salon]);
    const alan = await sayi("INSERT INTO stok_konum (depo_id, kod, tur, atolye_alan_id) SELECT min(id), 'ORN-LE-1', 'sevkiyat', $1 FROM stok_depo RETURNING id AS n", [cizim]);
    const alinanLot = async (okutulan: 'lot' | 'numara'): Promise<(number | null)[]> => {
      const { isEmriId, lotA, c } = await karisik();
      const [b] = tamam(await istek<FasonTasimaCevabi>('yonetici', 'GET', `/stok/fason-adimlari/${String(isEmriId)}/tasima`)).birakmalar;
      assert.deepEqual([b!.lotlar, b!.lotsuz], [[lotA], true]);
      const { teslimler } = tamam(await istek<FasonTasiCevabi>('yonetici', 'POST', `/stok/fason-devirleri/${String(b!.id)}/teslim-al`, {
        alinan: 2, gorulenKalan: 9, neden: 'Yerinde eksik', okutuldu: true, hedefKonumId: alan, kaynakKimligi: randomUUID(), okutulanlar: [okutulan === 'lot' ? lotA : c.etiketler[1]!.no] }));
      return (await o().sahip.sorgu<{ p: number | null }>('SELECT parti_id::int AS p FROM stok_teslim WHERE id = ANY($1::int[])', [teslimler.map((x) => x.id)])).map((x) => x.p);
    };
    assert.deepEqual((await alinanLot('lot')).map((x) => x === null), [false]);
    assert.deepEqual(await alinanLot('numara'), [null]);
  });
});
