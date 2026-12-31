import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { bakilacakIsleriHesapla } from './bakilacak-isler.ts';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5771: uygunsuzlukta yalnız lot yazılıdır, emir boştur; OP 10'un parçası önceki istasyonda durur ve OP 20 onu teslim almadan sayar. Sayılan, lotun kırmızı
// parçasıdır: OP 20 de ürün de kırmızı olur. N3 lota 3 parçalık, N lotun hepsine kayıt açar; K kaydı hepsini bırakarak kapatır.
// G2 iki sağlam parçayı OP 20'ye yola çıkarır, A teslim alır, E3 kayda emri de yazar, B3 üç parçayı karar beklemeye alır. Veriler uydurmadır (ORN-).
const DENEMELER: readonly (readonly [string, string, string, BasIsi?])[] = [
  ['lotun hepsi', '10+3 N 20+3 30+3', 'ürün red 3'],
  ['adedi yazılı kayıt', '10+3 N3 20+3 30+3', 'ürün red 3'],
  ['parça aynı istasyonda', '10+3 N3 20+3 30+3', 'ürün red 3', { ayri: undefined } as unknown as BasIsi],
  ['5 parçanın 3 kırmızısı, hepsi sayılır', '10+5 N3 20+5 30+5', 'ürün red 3, ürün serbest 2'],
  ['5 parçanın 3 kırmızısı, 2 sayılır: önce serbest', '10+5 N3 20+2', 'OP10 red 3, OP20 serbest 2'],
  ['azaltılır ve yeniden sayılır', '10+3 N3 20+3 30+3 30-3 20-3 20+3', 'OP20 red 3'],
  ['azaltılınca kırmızı yerine döner', '10+3 N3 20+3 20-3', 'OP10 red 3'],
  ['kayıt sayımdan önce kapanır', '10+3 N3 K 20+3 30+3', 'ürün serbest 3'],
  ['kayıt sayımdan sonra kapanır', '10+3 N3 20+3 30+3 K', 'ürün serbest 3'],
  ['hurda', '10+3 N3 20h1', 'OP10 red 2'],
  ['sağlam yoldayken sayılır', '10+5 N3 G2 20+2 A 30+2', 'OP10 red 3, ürün serbest 2'],
  ['sağlamın biri sayılır', '10+5 N3 G2 20+1 A', 'OP10 red 3, OP10 serbest 1, OP20 serbest 1'],
  ['sağlam yolda, kırmızı da sayılır', '10+5 N3 G2 20+4 A', 'OP10 red 1, OP20 red 2, OP20 serbest 2'],
  ['sağlam yolda, iki seferde sayılır', '10+5 N3 G2 20+2 20+3 A', 'OP20 red 3, OP20 serbest 2'],
  ['teslimden önce hepsi sayılır', '10+5 N3 G2 20+5', 'OP10 lotsuz serbest -2, OP10 serbest 2, OP20 lotsuz serbest 2, OP20 red 3'],
  ['önce alınır, sonra sayılır', '10+5 N3 G2 A 20+2', 'OP10 red 3, OP20 serbest 2'],
  ['yola çıktıktan sonra kayıt', '10+5 G2 N3 20+2 A', 'OP10 red 3, OP20 serbest 2'],
  ['emir de yazılı', '10+5 E3 G2 20+2 A 30+2', 'OP10 red 3, ürün serbest 2'],
  ['karar bekleyen', '10+5 B3 G2 20+2 A 30+2', 'OP10 karar_bekliyor 3, ürün serbest 2'],
  ['sağlam yolda, hurda', '10+5 N3 G2 20h1 A', 'OP10 red 3, OP10 serbest 1'],
  ['1,3333 kg', '10+3 N3 20+3 30+3', 'ürün red 3', { birim: '1.3333' }],
];
describe('uygunsuz parça önceki istasyondan sayılır', { timeout: 420_000 }, () => {
  const t = urunHesabiOrtami('stok_uygunsuz_onceki');
  const parcalar = async (e: Emir): Promise<string> => {
    const s = await t.o().vt.sorgu<{ statu: number | null; urun: boolean; lotsuz: boolean; q: string; m: number }>(
      `SELECT b.statu_id::int AS statu, b.malzeme_id <> $1 AS urun, b.parti_id IS NULL AS lotsuz, b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.miktar <> 0 AND (p.uretim_emri_id = $2 OR p.id IS NULL AND b.malzeme_id = $1) AND (b.malzeme_id <> $1 OR b.statu_id IS NOT NULL) GROUP BY 1, 2, 3, 4`, [t.yer.hm, e.id]);
    return s.map((x) => `${x.urun ? 'ürün' : `OP${String([...t.statu].find(([, id]) => id === x.statu)?.[0])}`} ${x.lotsuz ? 'lotsuz ' : ''}${x.q} ${String(x.m)}`).sort().join(', ');
  };
  const belge = async (kimlik: string) => (await t.o().vt.tek<{ govde: Record<string, unknown>; surum: number }>("SELECT govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!;
  const ac = async (e: Emir, adet: number | null, emirli = false): Promise<void> => {
    const kimlik = `orn-uo-${String(e.id)}`, lot = (await t.o().vt.tek<{ no: string }>('SELECT lot_no AS no FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id LIMIT 1', [e.id]))!.no;
    const g = { govde: { no: kimlik.toUpperCase(), durum: 'Açık', lot, emir: emirli ? (await t.o().vt.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e.id]))!.no : '', ...(adet === null ? {} : { miktar: String(adet) }) }, surum: null }, yol = `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`;
    if (adet === null) { await t.olur(t.istek('yonetici', 'POST', yol, g)); return; }
    const soru = await t.istek<{ ayrinti: { etkilenenParcalar: { satirlar: { anahtar: string; parca: string }[] } } }>('yonetici', 'POST', yol, g);
    const satir = soru.govde.ayrinti.etkilenenParcalar.satirlar.find((x) => x.parca.endsWith('bitmiş'))!;
    await t.olur(t.istek('yonetici', 'POST', yol, { ...g, etkilenenParcalar: [{ anahtar: satir.anahtar, miktar: String(adet) }] }));
  };
  const kapat = async (e: Emir): Promise<void> => {
    const kimlik = `orn-uo-${String(e.id)}`, b = await belge(kimlik), yol = `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`;
    const g = { govde: { ...b.govde, durum: 'Kapalı', mrb: 'Olduğu gibi kullan (müşteri onaylı)', mrbGerekce: 'ORN' }, surum: b.surum };
    const soru = await t.istek<{ ayrinti: { karantinaPartileri: { partiId: number; redMiktar: string }[] } }>('yonetici', 'POST', yol, g);
    await t.olur(t.istek('yonetici', 'POST', yol, { ...g, serbestMiktarlar: soru.govde.ayrinti.karantinaPartileri.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })) }));
  };
  const gonder = async (e: Emir, adet: number): Promise<() => Promise<unknown>> => {
    const y = (await t.o().vt.tek<{ p: number; k: number }>("SELECT b.parti_id::int AS p, b.konum_id::int AS k FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.kalite_durumu = 'serbest' AND p.uretim_emri_id = $3", [t.yer.hm, t.statu.get(10), e.id]))!;
    const { teslim } = await t.olur(t.istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: t.yer.hm, miktar: String(adet), statuId: t.statu.get(10), partiId: y.p, kaynak: { konumId: y.k }, hedef: { istasyonId: t.yer.freze.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), kaliteDurumu: 'serbest',
    }));
    return () => t.olur(t.istek('alan', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: String(adet) }));
  };
  const beklet = async (e: Emir, adet: number): Promise<void> => {
    const { id } = await t.kisi('yonetici'), konumId = e.ist.konum, statuId = t.statu.get(10)!;
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: e.parti, hedef: 'karar_bekliyor', aciklama: 'ORN karar', uretimEmriId: e.id, satirlar: [{ konumId, statuId, kaliteDurumu: 'serbest', miktar: String(adet) }] }));
  };
  const kos = async (olaylar: string, g: BasIsi = {}): Promise<Emir> => {
    const e = await t.ac({ lotlu: true, ayri: true, ...g });
    let al: () => Promise<unknown> = () => Promise.reject(new Error('yolda teslim yok'));
    for (const olay of olaylar.split(' ')) {
      const adet = Number(olay.slice(1));
      if (olay === 'K') await kapat(e);
      else if (olay === 'A') await al();
      else if (olay.startsWith('G')) al = await gonder(e, adet);
      else if (olay.startsWith('B')) await beklet(e, adet);
      else if (olay.startsWith('N') || olay.startsWith('E')) await ac(e, olay === 'N' ? null : adet, olay.startsWith('E'));
      else await t.yurut(e, olay);
    }
    return e;
  };
  for (const [ad, olaylar, beklenen, g] of DENEMELER) test(ad, async () => {
    assert.equal(await parcalar(await kos(olaylar, g)), beklenen);
    await t.defter();
  });

  // 5777: ürün kırmızıyken liste boş yere uyarmaz; uygunsuzluk kapanınca da.
  for (const [ad, g] of [['önceki istasyonda', {}], ['aynı istasyonda', { ayri: undefined } as unknown as BasIsi]] as const) test(`kırmızı ilerleyen iş "Bakılacak işler"de çıkmaz: ${ad}`, async () => {
    const liste = async (e: Emir): Promise<string[]> => (await t.o().vt.okumaTx((db) => bakilacakIsleriHesapla(db))).filter((s) => s.emirId === e.id).map((s) => s.neden);
    const e = await kos('10+3 N3 20+3 30+3', g);
    assert.deepEqual(await liste(e), []);
    await kapat(e);
    assert.deepEqual(await liste(e), []);
  });

  test('aynı istasyonda öteki işin sağlam parçası etkilenmez', async () => {
    const a = await kos('10+3 N3'), b = await t.ac({ lotlu: true, ayri: true, ortak: a });
    await t.yurut(b, '10+2 20+2');
    assert.deepEqual([await parcalar(a), await parcalar(b)], ['OP10 red 3', 'OP20 serbest 2']);
  });

  // Uygunsuz parça parti 1'indir; parti 2 kendi sağlam parçasını sayar.
  test('bölünmüş iş', async () => {
    const e = await t.ac({ lotlu: true, ayri: true, baslat: 10 });
    const c = await t.olur(t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await t.surumu(e.id), partiler: [{ adet: 17 }, { adet: 18 }] }));
    const [a, b] = c.altEmirIdleri.map((id) => ({ ...e, id })) as [Emir, Emir];
    for (const x of [a, b]) {
      for (const op of [10, 20]) {
        await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $3 WHERE uretim_emri_id = $1 AND op_no = $2', [x.id, op, await t.makineEkle(op === 10 ? e.ist.id : t.yer.freze.id)]);
        await t.adimaBasla(x, op);
      }
      await t.yurut(x, '10+3');
    }
    await ac(a, 3);
    await t.yurut(b, '20+3');
    await t.yurut(a, '20+3');
    assert.deepEqual([await parcalar(a), await parcalar(b)], ['OP20 red 3', 'OP20 serbest 3']);
    await t.defter();
  });
});
