// 5226: üst iş, kol ayrıldıktan sonra kendi parçasını başka yere götürünce kaynakta kalan kolundur; bir daha kendi adıyla gönderemez.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import type { Emir, Teslim, Yer } from './karar-eksisi-ortak.test.ts';
import { geriGonderimOrtami } from './geri-gonderilen-ortak.test.ts';

describe('stok: üst işin bölünmeden sonra götürdüğü parça (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { yer, alindi, basla, depoya, emirAc, geri, hazirla, istek, kolAyir, liste, o, op10, gonder, satirlar, say, statu } = geriGonderimOrtami('stok_ustun_goturdugu');
  beforeEach(hazirla);
  type Cevap = { durum: number; govde: { mesaj?: string; teslim?: Teslim } };
  const yolla = (e: Emir, miktar: number, g: { emir?: number | null; kaynak?: Yer; hedef?: Yer } = {}): Promise<Cevap> => istek('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: yer.hm, miktar: String(miktar), statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: (g.kaynak ?? yer.freze).id }, hedef: { istasyonId: (g.hedef ?? yer.kalite).id },
    ...(g.emir === null ? {} : { uretimEmriId: g.emir ?? e.id }), kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
  const gitti = async (e: Emir, miktar: number, g: Parameters<typeof yolla>[2] = {}): Promise<void> => {
    const c = await yolla(e, miktar, g);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await alindi(c.govde.teslim!, miktar);
  };
  const gitmez = async (e: Emir, miktar: number, g: Parameters<typeof yolla>[2] = {}): Promise<void> => { const c = await yolla(e, miktar, g); assert.equal(c.durum, 400, JSON.stringify(c.govde)); };
  const lotsuz = async (): Promise<number[]> => (await o().vt.sorgu<{ m: number }>(
    'SELECT miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL AND miktar <> 0', [yer.hm])).map((x) => x.m);
  const listesi = async (y: Yer): Promise<[number | null, number][]> => (await istek<{ satirlar: { malzemeId: number; statuId: number | null; uretimEmriId: number | null; miktar: string }[] }>(
    'yonetici', 'GET', `/stok/teslim-kutusu/yerdeki-stok?istasyonId=${String(y.id)}`)).govde.satirlar
    .filter((x) => x.malzemeId === yer.hm && x.statuId === statu.get(10)).map((x): [number | null, number] => [x.uretimEmriId, Number(x.miktar)]);
  // 10 parçalık işin 5'i Freze'de sayılı, 5'i sayılmamış; `kollar` kadarı ayrılır.
  const kur = async (kollar: number[], birim = '1'): Promise<{ e: Emir; kollar: number[] }> => {
    const e = await emirAc(10, { birim });
    await op10(e, 10);
    const hepsi = Math.round(10_000 * Number(birim)) / 1000;
    await alindi(await gonder(e, hepsi), hepsi);
    await basla(e.id);
    await say(e.id, 5);
    const l: number[] = [];
    for (const k of kollar) l.push(await kolAyir(e.id, k));
    return { e, kollar: l };
  };
  const kolSayar = async (kol: number, adet: number): Promise<void> => { await basla(kol); await say(kol, adet); };

  test('kendi parçası gittikten sonra kolunki üst iş adıyla gidemez, işi yazılmayan gönderim kolun adıyla gider; kol lotuyla sayar', async () => {
    const { e, kollar: [kol] } = await kur([4]);
    await gitti(e, 1);
    assert.deepEqual(await listesi(yer.freze), [[kol, 4]]);
    await gitmez(e, 1);
    const c = await yolla(e, 1, { emir: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((c.govde.teslim as unknown as { uretimEmriId: number }).uretimEmriId, kol);
    assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(c.govde.teslim!.id)}/iptal-et`, { surum: c.govde.teslim!.surum })).durum, 200);
    await kolSayar(kol!, 4);
    assert.deepEqual([await satirlar(yer.freze.konum), await satirlar(yer.kalite.konum), await lotsuz()], [[], [1], []]);
  });
  test('iki parçası tek tek gider, üçüncüsü gitmez; ilki yoldayken de', async () => {
    const { e } = await kur([3]);
    const c = await yolla(e, 1);
    await gitti(e, 1);
    await gitmez(e, 1);
    await alindi(c.govde.teslim!, 1);
    await gitmez(e, 1);
  });
  test('götürdüğünü geri getirir, üçüncü yere götürür; Freze\'den fazlasını yine alamaz', async () => {
    const { e, kollar: [kol] } = await kur([4]);
    await gitti(e, 1);
    await gitti(e, 1, { kaynak: yer.kalite, hedef: yer.freze });
    await gitti(e, 1);
    await gitti(e, 1, { kaynak: yer.kalite, hedef: yer.depo });
    await gitmez(e, 1);
    await gitti(e, 1, { kaynak: yer.depo, hedef: yer.freze });
    await kolSayar(kol!, 4);
    await say(e.id, 1);
    assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
  });
  test('önce götürüp sonra bölünen işte de kaynakta kalan kolundur', async () => {
    const { e } = await kur([]);
    await gitti(e, 1);
    const kol = await kolAyir(e.id, 4);
    await gitmez(e, 1);
    await kolSayar(kol, 4);
    assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
  });
  test('bölünmeden önce iki parça giden işte üst yalnız kendi kalanını götürür', async () => {
    const { e } = await kur([]);
    await gitti(e, 2);
    const kol = await kolAyir(e.id, 2);
    await gitti(e, 1);
    await gitmez(e, 1);
    await kolSayar(kol, 2);
    assert.deepEqual([await satirlar(yer.freze.konum), await satirlar(yer.kalite.konum), await lotsuz()], [[], [3], []]);
  });
  test('bölünmeden önce giden parça geri gelip yine giderse ikincisi gitmez', async () => {
    const { e } = await kur([]);
    await gitti(e, 1);
    const kol = await kolAyir(e.id, 4);
    await gitti(e, 1, { kaynak: yer.kalite, hedef: yer.freze });
    await gitti(e, 1);
    await gitmez(e, 1);
    await kolSayar(kol, 4);
    assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
  });
  test('biri bölünmeden önce, biri sonra giden parça; satır tek, ayrım adettedir', async () => {
    const { e } = await kur([]);
    await gitti(e, 1);
    const kol = await kolAyir(e.id, 3);
    await gitti(e, 1);
    await gitmez(e, 1);
    await kolSayar(kol, 3);
    assert.deepEqual([await satirlar(yer.freze.konum), await satirlar(yer.kalite.konum), await lotsuz()], [[], [2], []]);
  });
  test('iş bölünürken yolda olan parça üstündür', async () => {
    const { e } = await kur([]);
    const c = await yolla(e, 1);
    const kol = await kolAyir(e.id, 4);
    await gitmez(e, 1);
    await alindi(c.govde.teslim!, 1);
    await gitmez(e, 1);
    await kolSayar(kol, 4);
    assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
  });
  test('götürüp getirme parçayı çoğaltmaz', async () => {
    const { e } = await kur([3]);
    for (let i = 0; i < 3; i += 1) { await gitti(e, 1); await gitti(e, 1, { kaynak: yer.kalite, hedef: yer.freze }); }
    await gitti(e, 1);
    await gitti(e, 1);
    await gitmez(e, 1);
  });
  test('iptal edilen gönderim götürme sayılmaz', async () => {
    const { e, kollar: [kol] } = await kur([4]);
    const c = await yolla(e, 1);
    assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(c.govde.teslim!.id)}/iptal-et`, { surum: c.govde.teslim!.surum })).durum, 200);
    await gitti(e, 1);
    await gitmez(e, 1);
    await kolSayar(kol!, 4);
    assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
  });
  test('depoda hem üstün hem kolun parçası varken liste üst işe kalanı kadarını yazar', async () => {
    const { e } = await kur([]);
    const t = await depoya(e, 1);
    const kol = await kolAyir(e.id, 4);
    await alindi(t, 1);
    await alindi(await depoya(e, 1), 1);
    assert.deepEqual(await liste(), [[e.id, 1], [kol, 1]]);
    await gitmez(e, 1);
    assert.equal((await geri(e, 2)).durum, 400);
    assert.equal((await geri(e, 1)).durum, 200);
  });
  test('hata canlıda oluşmuşsa kol lotuyla durduğu kadar sayar, eksiği yazılır', async () => {
    const { e, kollar: [kol] } = await kur([4]);
    await gitti(e, 1);
    await gitti(e, 1, { emir: kol! });
    for (const t of ['stok_hareketi', 'stok_teslim']) {
      await o().sahip.sorgu(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
      await o().sahip.sorgu(`UPDATE ${t} SET uretim_emri_id = $1 WHERE uretim_emri_id = $2`, [e.id, kol]);
      await o().sahip.sorgu(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
    }
    await kolSayar(kol!, 4);
    assert.deepEqual([await satirlar(yer.freze.konum), await satirlar(yer.kalite.konum), await lotsuz()], [[-1], [2], [-1, 1]]);
  });
  test('iki kol: üst kendininkini götürür, kollar kendi parçalarını sayar', async () => {
    const { e, kollar } = await kur([2, 2]);
    await gitti(e, 1);
    await gitmez(e, 1);
    for (const kol of kollar) await kolSayar(kol, 2);
    assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
  });
  test('ikinci kol taşımadan sonra ayrılırsa kendi payını kaynakta kalandan alır', async () => {
    const { e, kollar: [bir] } = await kur([2]);
    await gitti(e, 1);
    const iki = await kolAyir(e.id, 2);
    await gitmez(e, 1);
    await kolSayar(bir!, 2);
    await kolSayar(iki, 2);
    assert.deepEqual([await satirlar(yer.freze.konum), await lotsuz()], [[], []]);
  });
  test('kol kendi parçasını taşır, üst kendininkini; sonra ikisi de fazlasını alamaz', async () => {
    const { e, kollar: [kol] } = await kur([4]);
    await gitti(e, 4, { emir: kol! });
    await gitti(e, 1);
    await gitmez(e, 1);
    assert.deepEqual(await satirlar(yer.kalite.konum), [5]);
  });
  test('son parçayı aynı anda iki kez isteyenin biri geçer', async () => {
    const { e } = await kur([4]);
    assert.deepEqual((await Promise.all([yolla(e, 1), yolla(e, 1)])).map((c) => c.durum).sort(), [200, 400]);
  });
  test('aynı satırdaki sahipsiz parça gider, başka işinki gitmez', async () => {
    const { e } = await kur([4]);
    await gitti(e, 1);
    const diger = await emirAc(3, { ist: e.ist, parti: e.parti });
    await op10(diger, 3);
    await gitti(diger, 3, { kaynak: e.ist, hedef: yer.freze });
    await gitmez(e, 1);
    await gitti(diger, 3);
  });
  test('parça başına 1,6666 kg', async () => {
    const { e, kollar: [kol] } = await kur([4], '1.6666');
    await gitti(e, 1.666);
    await gitmez(e, 1.666);
    await kolSayar(kol!, 4);
    assert.deepEqual(await lotsuz(), []);
  });
});
