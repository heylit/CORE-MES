import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { UretimHazirligiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kararEksisiOrtami, type Emir } from './karar-eksisi-ortak.test.ts';
import { hamPaylariniOku } from './servis/ham-payi.ts';

// 5283: istasyondan giden hammaddenin payı da gider; sonradan başka iş için gelen, giden malzemenin işine sayılmaz.
describe('stok: istasyondan giden hammaddenin payı (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { yer, alindi, basla, denge, emirAc, gonder, istasyon, istek, kisiler, o, olur, say, tx, yeniFreze } = kararEksisiOrtami('stok_ham_giden');
  type Lot = { partiId?: null };
  const lotsuz: Lot = { partiId: null };
  // Emirler aynı torna istasyonunda, aynı hammaddeyle; hammadde depodadır.
  const emirler = async (...adetler: number[]): Promise<Emir[]> => {
    await yeniFreze();
    const ist = await istasyon('talasli');
    const l: Emir[] = [];
    for (const adet of adetler) l.push(await emirAc(adet, { ist, hamYeri: yer.depo, ...(l[0] ? { parti: l[0].parti } : {}) }));
    return l;
  };
  const lotsuzGiris = async (): Promise<void> => {
    await o().sahip.sorgu(`WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $3) RETURNING id),
        h AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, miktar, giris_kaynagi, kisi_id) VALUES ('giris', $1, $2, 20, 'mal_kabul', $3) RETURNING id),
        x AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
      INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, 20, now())`, [yer.hm, yer.depo.konum, kisiler.get('yonetici')]);
  };
  const ham = async (e: Emir): Promise<number[]> => (await o().sahip.sorgu<{ m: number }>(
    'SELECT miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar <> 0 ORDER BY 1', [yer.hm, e.ist.konum])).map((x) => x.m);
  const yola = (e: Emir, miktar: number, g: { kimin?: Emir | null; lot?: Lot } = {}) => gonder(e, miktar, {
    ...g.lot, statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id }, ...(g.kimin === undefined ? {} : { uretimEmriId: g.kimin?.id ?? null }) });
  const getir = async (e: Emir, miktar: number, g: { kimin?: Emir | null; lot?: Lot } = {}): Promise<void> => alindi(await yola(e, miktar, g), miktar);
  // İstasyondan çıkan: kimin adıyla (null: işsiz) ve nereye.
  const cikar = (e: Emir, miktar: number, kimin: Emir | null, hedef: number, lot: Lot = {}) => gonder(e, miktar, {
    ...lot, statuId: null, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: hedef }, uretimEmriId: kimin?.id ?? null });
  // İşlerin istasyondaki payı ve ortak: [paylar, ortak]. null: satırda başka işin payı yok.
  const paylar = (l: Emir[], lot: Lot = {}): Promise<[number, number | null][]> => tx(async (db) => {
    const p = await hamPaylariniOku(db, l.map((e) => ({ malzemeId: yer.hm, emirler: [e.id] })));
    return l.map((e): [number, number | null] => {
      const x = p({ malzemeId: yer.hm, konumId: e.ist.konum, partiId: lot.partiId === null ? null : e.parti, kaliteDurumu: 'serbest' }, [e.id]);
      return x === null ? [-1, null] : [Number(x.kendi) / 1000, Number(x.ortak) / 1000];
    });
  });

  for (const [ad, lot] of [['lotlu', {}], ['lotsuz', lotsuz]] as [string, Lot][]) {
    for (const yol of ['depoya iade', 'B adına başka istasyona', 'işi yazılmadan başka istasyona'] as const) {
      test(`${ad}, ${yol}: A nın malzemesi gidince payı da gider; C kendi için geleni harcar, eksi kalmaz`, async () => {
        const [a, b, c] = await emirler(4, 4, 3) as [Emir, Emir, Emir];
        if (lot.partiId === null) await lotsuzGiris();
        await getir(a, 4, { lot });
        await alindi(await cikar(a, 4, yol === 'B adına başka istasyona' ? b : null, yol === 'depoya iade' ? yer.depo.id : (await istasyon('talasli')).id, lot), 4);
        await getir(c, 3, { lot });
        assert.deepEqual(await paylar([c, a], lot), [[3, 0], [0, 0]]);
        await basla(c.id);
        await say(c.id, 3);
        assert.deepEqual(await ham(a), []);
        const h = await olur(istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { istasyonId: a.ist.id, uretimEmriId: a.id }));
        assert.ok(h.eksikler.some((x) => x.malzemeId === yer.hm), JSON.stringify(h.eksikler));
        await denge();
      });
    }
  }
  test('giden, alınmadan önce de gitmiştir; reddedilince A nın payı geri gelir', async () => {
    const [a, b, c] = await emirler(4, 4, 3) as [Emir, Emir, Emir];
    await getir(a, 4);
    const t = await cikar(a, 4, b, (await istasyon('talasli')).id);
    await getir(c, 3);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [0, 0]]);
    assert.equal((await istek('alan', 'POST', `/stok/teslimler/${String(t.id)}/reddet`, { surum: t.surum, neden: 'ORN red' })).durum, 200);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [4, 0]]);
  });
  test('yoldayken ortak malzeme gelirse o ortaktır; giden sonra alınınca da öyle kalır', async () => {
    const [a, b, c] = await emirler(4, 4, 5) as [Emir, Emir, Emir];
    await getir(a, 4);
    const t = await cikar(a, 4, b, (await istasyon('talasli')).id);
    await getir(a, 5, { kimin: null });
    // Satırda payı olan iş kalmamıştır: ortağı isteyen harcar.
    const yolda = await paylar([a, c]);
    await alindi(t, 4);
    assert.deepEqual(await paylar([a, c]), yolda);
    await basla(c.id);
    await say(c.id, 5);
    assert.deepEqual(await ham(a), []);
  });
  test('geri alınan iadede pay A nındır', async () => {
    const [a, c] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    const t = await cikar(a, 4, null, yer.depo.id);
    await alindi(t, 4);
    const { id } = (await o().sahip.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_teslim WHERE id = $1', [t.id]))!;
    assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${String(id)}/geri-al`, { neden: 'ORN' })).durum, 200);
    await getir(c, 3);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [4, 0]]);
  });
  test('B adına giden A malzemesi B adına geri gelir: B nindir, A nın payı geri gelmez', async () => {
    const [a, b] = await emirler(4, 4) as [Emir, Emir];
    const oteki = await istasyon('talasli');
    await getir(a, 4);
    await alindi(await cikar(a, 4, b, oteki.id), 4);
    await alindi(await gonder(a, 4, { statuId: null, kaynak: { istasyonId: oteki.id }, hedef: { istasyonId: a.ist.id }, uretimEmriId: b.id }), 4);
    assert.deepEqual(await paylar([b, a]), [[4, 0], [0, 0]]);
  });
  test('ortak önce gider: 5 ortağın 5 i gidince A nın 4 ü durur; sonra gelen ortak ortaktır', async () => {
    const [a, b] = await emirler(4, 9) as [Emir, Emir];
    await getir(a, 4);
    await getir(a, 5, { kimin: null });
    await alindi(await cikar(a, 5, b, yer.depo.id), 5);
    assert.deepEqual(await paylar([a, b]), [[4, 0], [0, 0]]);
    await alindi(await cikar(a, 4, null, yer.depo.id), 4);
    await getir(a, 5, { kimin: null });
    // A nın malzemesi gitmiştir: gelen 5 in hiçbiri onun değildir.
    assert.deepEqual((await paylar([a, b])).map(([k]) => Math.max(k, 0)), [0, 0]);
    await basla(b.id);
    await say(b.id, 5);
    assert.deepEqual(await ham(a), []);
  });
  test('B ortaktan götürür, sonra kendi malzemesi gelir: o B nindir, C harcayamaz', async () => {
    const [b, c] = await emirler(4, 4) as [Emir, Emir];
    await getir(b, 4, { kimin: null });
    await alindi(await cikar(b, 4, b, yer.depo.id), 4);
    await getir(b, 4);
    assert.deepEqual(await paylar([b, c]), [[4, 0], [0, 0]]);
  });
  test('ihtiyacını aşan önce gider: A nın 10 undan 6 sı giderse C nin 3 ü ve A nın 4 ü durur', async () => {
    const [c, a] = await emirler(3, 4) as [Emir, Emir];
    await getir(c, 3);
    await getir(a, 10);
    await alindi(await cikar(a, 6, null, yer.depo.id), 6);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [4, 0]]);
  });
  test('iki işin malzemesi yan yanayken işi yazılmadan giden, önce gelenden sayılır; kendi adıyla giden kendi payındandır', async () => {
    const [a, c] = await emirler(4, 3) as [Emir, Emir];
    await getir(c, 3);
    await getir(a, 4);
    await alindi(await cikar(a, 4, a, yer.depo.id), 4);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [0, 0]]);
    await getir(a, 4);
    await alindi(await cikar(a, 3, null, yer.depo.id), 3);
    assert.deepEqual(await paylar([c, a]), [[0, 0], [4, 0]]);
  });
  test('bir kısmı giden malzemenin payı o kadar düşer', async () => {
    const [a, c] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await olur(istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: yer.hm, miktar: '1', partiId: a.parti, statuId: null, kaynak: { istasyonId: a.ist.id }, hedef: { istasyonId: yer.depo.id }, not: null, kaynakKimligi: randomUUID() }));
    await getir(c, 3);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [3, 0]]);
  });
});
