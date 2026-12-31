import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5771: uygunsuzlukta yalnız lot yazılıdır, emir boştur; OP 10'un parçası önceki istasyonda durur ve OP 20 onu teslim almadan sayar. Sayılan, lotun kırmızı
// parçasıdır: OP 20 de ürün de kırmızı olur. N3 lota 3 parçalık, N lotun hepsine kayıt açar; K kaydı hepsini bırakarak kapatır. Veriler uydurmadır (ORN-).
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
  const ac = async (e: Emir, adet: number | null): Promise<void> => {
    const kimlik = `orn-uo-${String(e.id)}`, lot = (await t.o().vt.tek<{ no: string }>('SELECT lot_no AS no FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id LIMIT 1', [e.id]))!.no;
    const g = { govde: { no: kimlik.toUpperCase(), durum: 'Açık', lot, emir: '', ...(adet === null ? {} : { miktar: String(adet) }) }, surum: null }, yol = `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`;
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
  const kos = async (olaylar: string, g: BasIsi = {}): Promise<Emir> => {
    const e = await t.ac({ lotlu: true, ayri: true, ...g });
    for (const olay of olaylar.split(' ')) await (olay === 'K' ? kapat(e) : olay.startsWith('N') ? ac(e, olay === 'N' ? null : Number(olay.slice(1))) : t.yurut(e, olay));
    return e;
  };
  for (const [ad, olaylar, beklenen, g] of DENEMELER) test(ad, async () => {
    assert.equal(await parcalar(await kos(olaylar, g)), beklenen);
    await t.defter();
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
