import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import { statuTasi } from './servis/uretim.ts';
import { kararEksisiOrtami, type Emir, type Yer } from './karar-eksisi-ortak.test.ts';

// 5051 D2: elle açılan teslim başka işe ayrılmış parçayı gönderemez. Rota: OP 10 torna, OP 20 ve OP 30 freze; işler aynı satın alma lotunu paylaşır.
// Veriler uydurmadır (ORN-).
describe('stok: teslim başka işe ayrılmış parçayı göndermez (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, basla, bitir, denge, ekle, emirAc, fasonFirma, fasonaGonder, gonder, istasyon, istek, kismiFason, kisiler, makineEkle, o, olur, say, statu, tx, yeniFreze } = kararEksisiOrtami('stokbaskaparca');
  beforeEach(yeniFreze);

  const lotAc = async (konum: number, miktar: number): Promise<number> => {
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: String(miktar), konumId: konum }] }));
    return ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
  };
  // İşler tornada aynı lottan üretir; sırayla açılır.
  const isler = async (...adetler: number[]): Promise<{ e: Emir[]; lot: number; ist: Yer }> => {
    const ist = await istasyon('talasli');
    const lot = await lotAc(ist.konum, adetler.reduce((t, n) => t + n, 0));
    const e: Emir[] = [];
    for (const n of adetler) {
      const x = await emirAc(n, { ist, parti: lot });
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [x.id, await makineEkle(ist.id)]);
      await basla(x.id);
      await say(x.id, n);
      await bitir(x.id);
      e.push(x);
    }
    return { e, lot, ist };
  };
  const govde = (e: Emir, miktar: number, ek: object = {}) => ({
    malzemeId: yer.hm, miktar: String(miktar), statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: yer.freze.id }, uretimEmriId: e.id,
    kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...ek,
  });
  const dene = (e: Emir, miktar: number, ek: object = {}) => istek<{ mesaj?: string; teslim?: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', govde(e, miktar, ek));
  const okut = async (e: Emir, miktar: number) => {
    const kod = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [e.ist.konum]))!.kod;
    const lotNo = (await o().vt.tek<{ l: string }>('SELECT lot_no AS l FROM stok_parti WHERE id = $1', [e.parti]))!.l;
    return istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', {
      kod: `LOT:${lotNo}`, yerKodu: kod, istasyonId: yer.freze.id, partiId: e.parti, statuId: statu.get(10), miktar: String(miktar), uretimEmriId: e.id, kaynakKimligi: randomUUID() });
  };
  const emirNo = async (id: number): Promise<string> => (await o().vt.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [id]))!.n;
  const tornada = async (ist: Yer): Promise<number> => Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [yer.hm, ist.konum, statu.get(10)]))!.m);
  const ayrilaniSil = (id: number) => o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2', [id, yer.hm]);
  // Parça iş yazılmadan frezeye geçer: kalanın kimin olduğu kayıttan bilinmez.
  const isizTasi = (ist: Yer, lot: number, miktar: bigint) => tx((db) => statuTasi(db, kisiler.get('yonetici')!, {
    malzemeId: yer.hm, partiId: lot, kaynakKonumId: ist.konum, hedefKonumId: yer.freze.konum, kaynakStatuId: statu.get(10)!, hedefStatuId: statu.get(10)!,
    kaynakKalite: 'serbest', hedefKalite: 'serbest', miktar, aciklama: 'ORN taşıma' }));

  test('K20, K28: kolun parçası fasondayken istasyondaki ana işinki kol adına gitmez; ana işin adıyla gider', async () => {
    const { e: [a], ist } = await isler(9);
    const kol = await kismiFason(a!.id, 4, await fasonFirma());
    const kolunki = { ...a!, id: kol };
    for (const c of [await dene(kolunki, 2), await okut(kolunki, 2)]) {
      assert.deepEqual([c.durum, c.govde.mesaj], [400, `Burada bu iş için 0 var; kalanı ${await emirNo(a!.id)} (5) işinin. O parçayı kendi işinin adıyla gönderin.`]);
    }
    assert.equal(await tornada(ist), 5);
    await alindi(await gonder(a!, 5), 5);
    assert.deepEqual([await tornada(ist), (await dene(a!, 1)).durum], [0, 400]);
    await denge();
  });
  test('K21, K31: bir iş aynı lottaki öteki işin parçasını gönderemez; okutarak alma da aynı sınırı görür', async () => {
    const { e: [a, b], ist } = await isler(3, 3);
    await alindi(await gonder(a!, 3), 3);
    for (const c of [await dene(a!, 1), await okut(a!, 1)]) {
      assert.deepEqual([c.durum, c.govde.mesaj], [400, `Burada bu iş için 0 var; kalanı ${await emirNo(b!.id)} (3) işinin. O parçayı kendi işinin adıyla gönderin.`]);
    }
    assert.equal((await okut(b!, 3)).durum, 200);
    assert.equal(await tornada(ist), 0);
    await denge();
  });
  test('K22, K30: sahipsiz parça bugünkü gibi gider', async () => {
    const { e: [a, b], ist } = await isler(3, 2);
    await ayrilaniSil(a!.id);
    await olur(istek('yonetici', 'POST', '/stok/teslimler/gonder', govde(a!, 1, { uretimEmriId: null, emirsiz: true })));
    assert.equal((await okut(b!, 5)).durum, 400);
    assert.equal((await okut(b!, 4)).durum, 200);
    assert.equal(await tornada(ist), 1);
  });
  for (const [ad, eksik] of [['K27: ikisinin de ayrılanı tam, B gönderir', false], ['K28, K31: ayrılanı eksik eski iş kendi ürettiğini gönderir', true]] as const) {
    test(`${ad}; iş yazılmadan taşınan parça yanlış ret üretmez`, async () => {
      const { e: [a, b], lot, ist } = await isler(3, 3);
      await isizTasi(ist, lot, 3000n);
      if (eksik) await ayrilaniSil(a!.id);
      const gonderen = eksik ? a! : b!;
      const oteki = eksik ? b! : a!;
      assert.equal((await okut(gonderen, 3)).durum, 200);
      assert.equal((await okut(oteki, 3)).durum, 400);
      assert.equal(await tornada(ist), 0);
    });
  }
  test('K25, K29: yoldaki teslim payı düşürür; iptal edilince pay geri gelir', async () => {
    const { e: [a, b], ist } = await isler(3, 3);
    const t = await gonder(a!, 3);
    assert.equal((await dene(a!, 1)).durum, 400);
    await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }));
    await gonder(a!, 3);
    await gonder(b!, 3);
    assert.equal(await tornada(ist), 6);
  });
  test('K27 (yarış): iki teslim aynı anda aynı payı ister; toplam payı aşmaz', async () => {
    for (let tur = 0; tur < 3; tur += 1) {
      const { e: [a, b], ist } = await isler(3, 3);
      const c = await Promise.all([dene(a!, 2), dene(a!, 2)]);
      assert.deepEqual(c.map((x) => x.durum).sort(), [200, 400], JSON.stringify(c.map((x) => x.govde)));
      await gonder(b!, 3);
      assert.equal(await tornada(ist), 6);
      await yeniFreze();
    }
  });
  test('aile: ana iş kendi parçasını frezeye geçirdikten sonra kolunkini kendi adıyla gönderemez; kol gönderir', async () => {
    const { e: [ana] } = await isler(9);
    const kol = await kismiFason(ana!.id, 4, await fasonFirma(), false);
    await alindi(await gonder(ana!, 5), 5);
    const c = await dene(ana!, 1);
    assert.deepEqual([c.durum, c.govde.mesaj], [400, `Burada bu iş için 0 var; kalanı ${await emirNo(kol)} (4) işinin. O parçayı kendi işinin adıyla gönderin.`]);
    assert.equal((await dene({ ...ana!, id: kol }, 4)).durum, 200);
  });
  test('aile: ana iş kolun lotundan gönderirse kolun payı öteki lota geçer, ret olmaz; parçası bitince olur', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 2), await lotAc(ist.konum, 2)];
    const e = await emirAc(4, { ist, parti: l1 });
    await basla(e.id);
    for (const n of [2, 2]) await say(e.id, n);
    await bitir(e.id);
    const kol = await kismiFason(e.id, 2, await fasonFirma(), false);
    await gonder(e, 2, { partiId: l2 });
    await fasonaGonder(kol, 2);
    assert.equal((await dene(e, 1)).durum, 400);
    await denge();
  });
});
