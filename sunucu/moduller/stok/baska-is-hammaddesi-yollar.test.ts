import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KaliteDurumu, SepetTeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { baskaIsOrtami, onayi, type Istek } from './baska-is-hammaddesi-ortak.test.ts';
import { lotuBagla, type Emir } from './karar-eksisi-ortak.test.ts';
import { teslimGonder } from './servis.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5279: başka iş için getirilen hammaddenin sorulduğu ve sorulmadığı yollar: çok lot, sepet, kart ve istek bağı, içeriden yazılan teslim, kalite,
// kesirli birim, onaydan sonraki pay.
describe('stok: başka iş için getirilen hammadde, yollar (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { basla, denge, elleGonder, getir, gitti, ham, hepsiAlindi, isler, istasyon, istegiAc, istek, kabulEt, kapat, kisi, lotlarla, malzemesi, no, o, okutarakAl, olur, payi, say, sepete, sepettenGonder, sonNot, sorulan, statu, teslimSayisi, tx, yeniLot, yer } = baskaIsOrtami('stok_baska_is_yol');
  const notlar = async (n: number): Promise<(string | null)[]> => (await o().sahip.sorgu<{ a: string | null }>('SELECT aciklama AS a FROM stok_teslim WHERE malzeme_id = $1 ORDER BY id DESC LIMIT $2', [yer.hm, n])).map((x) => x.a).reverse();
  // Depodaki malzeme kendi lotunda; A'nın istasyonunda L1'den 3 ortak, L2'den A'nın 4'ü ve 2 ortak durur.
  const ikiLot = async (): Promise<{ a: Emir; b: Emir; l1: number; l2: number }> => {
    const [a, b] = await isler([4, 9]) as [Emir, Emir];
    const l2 = await yeniLot();
    await getir(a.ist, null, a.parti, 3);
    await getir(a.ist, a, l2, 4);
    await getir(a.ist, null, l2, 2);
    return { a, b, l1: a.parti, l2 };
  };

  test('lotlarla gönderimde parçaların toplamı sorulur, hiçbir parça yazılmaz; not yalnız A dan eksilen parçadadır', async () => {
    const { a, b, l1, l2 } = await ikiLot();
    const i = await istegiAc({ kaynak: a.ist, hedef: b.ist, parti: null, miktar: '6', is: b });
    const parcalar = [{ konumId: a.ist.konum, partiId: l1, miktar: '3', okutuldu: true }, { konumId: a.ist.konum, partiId: l2, miktar: '3', okutuldu: true }];
    const s = await lotlarla(i.id, parcalar);
    await sorulan(s, [a, 1]);
    const kimlik = randomUUID();
    gitti(await lotlarla(i.id, parcalar, { onay: onayi(s), kimlik }), 2);
    assert.deepEqual(await notlar(2), [null, `${await no(a)} için getirilmişti`]);
    gitti(await lotlarla(i.id, parcalar, { onay: onayi(s), kimlik }), 0);
  });
  test('A nın payı iki lotun ikisindeyse ikisinden eksilen toplanır; bir parçanınki kadar onay yetmez', async () => {
    const [a, b] = await isler([4, 4]) as [Emir, Emir];
    const l2 = await yeniLot();
    await getir(a.ist, a, a.parti, 2);
    await getir(a.ist, a, l2, 2);
    const i = await istegiAc({ kaynak: a.ist, hedef: b.ist, parti: null, miktar: '3', is: b });
    const parcalar = [{ konumId: a.ist.konum, partiId: a.parti, miktar: '1', okutuldu: true }, { konumId: a.ist.konum, partiId: l2, miktar: '2', okutuldu: true }];
    const s = await lotlarla(i.id, parcalar);
    await sorulan(s, [a, 3]);
    await sorulan(await lotlarla(i.id, parcalar, { onay: [{ uretimEmriId: a.id, miktar: '2' }] }), [a, 3]);
    gitti(await lotlarla(i.id, parcalar, { onay: onayi(s) }), 2);
  });
  test('lotu seçilmeden iki lota bölünen gönderimde de toplam sorulur; onayla iki lot birlikte gider', async () => {
    const { a, b } = await ikiLot();
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: null, miktar: '6', is: b };
    const lotsuz = { partiId: undefined };
    const s = await elleGonder(x, lotsuz);
    await sorulan(s, [a, 1]);
    gitti(await elleGonder({ ...x, onay: onayi(s) }, lotsuz), 2);
    await hepsiAlindi();
    assert.deepEqual(await ham(a.ist), [3]);
  });
  test('pay lottadır: A nın lotu istenirse sorulur, ortak lot istenirse sorulmaz', async () => {
    const [a, b] = await isler([4, 4]) as [Emir, Emir];
    const ortak = await yeniLot();
    await getir(a.ist, a, a.parti, 4);
    await getir(a.ist, null, ortak, 4);
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '4', is: b };
    await sorulan(await elleGonder(x), [a, 4]);
    gitti(await elleGonder({ ...x, parti: ortak }));
  });
  test('A nın ihtiyacını aynı istasyondaki öteki lotu karşılıyorsa sorulmaz; başka istasyondaki lotu karşılamaz', async () => {
    const [a, b] = await isler([4, 9]) as [Emir, Emir];
    const l2 = await yeniLot();
    await getir(a.ist, a, a.parti, 4);
    await getir(a.ist, a, l2, 4);
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '4', is: b };
    gitti(await elleGonder(x));
    await sorulan(await elleGonder({ ...x, parti: l2 }), [a, 4]);
    const [c, d] = await isler([4, 9]) as [Emir, Emir];
    await getir(c.ist, c, c.parti, 4);
    await getir(await istasyon('talasli'), c, c.parti, 4);
    await sorulan(await elleGonder({ kaynak: c.ist, hedef: d.ist, parti: c.parti, miktar: '4', is: d }), [c, 4]);
  });
  test('sepette yalnız A nın satırı kalır, nedeni ve işi yazar; operatör onaylayınca o satır gider', async () => {
    const [a, b] = await isler([4, 9]) as [Emir, Emir];
    const [l2, l3] = [await yeniLot(), await yeniLot()];
    await getir(a.ist, null, a.parti, 2);
    await getir(a.ist, a, l2, 4);
    await getir(a.ist, null, l3, 3);
    const satir = (parti: number, miktar: string) => sepete({ kaynak: a.ist, hedef: b.ist, parti, miktar, is: null });
    const [s1, s2, s3] = [await satir(a.parti, '2'), await satir(l2, '4'), await satir(l3, '3')];
    const ilk = await sepettenGonder([{ satirId: s1 }, { satirId: s2 }, { satirId: s3 }]);
    assert.deepEqual(ilk.teslimler.map((t) => t.satirId), [s1, s3]);
    assert.deepEqual(ilk.kalanlar.map((k) => [k.satirId, k.neden, k.baskaIs?.map((x) => [x.uretimEmriId, x.miktar])]), [[s2, `Bu malzemenin 4'ü ${await no(a)} için getirildi. Gönderirseniz o iş eksik kalır.`, [[a.id, '4']]]]);
    const son = await sepettenGonder([{ satirId: s2, onay: ilk.kalanlar[0]!.baskaIs!.map((x) => ({ uretimEmriId: x.uretimEmriId, miktar: x.miktar })) }]);
    assert.deepEqual([son.teslimler.map((t) => t.satirId), son.kalanlar], [[s2], []]);
    assert.equal(await sonNot(), `${await no(a)} için getirilmişti · Sepet`);
  });
  test('işi yazılmadan gönderilen, A nın isteğine, kartına ya da lotuna bağlıysa A nındır; B nin kartıyla bugünkü ret kalır', async () => {
    const [a, b] = await isler([12, 4]) as [Emir, Emir];
    await getir(a.ist, a, a.parti, 12);
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '4', is: null };
    const kart = async (e: Emir): Promise<number> => (await olur(istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e.id, partiId: a.parti }))).refakat.id;
    const aKarti = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1", [a.id]))?.id ?? await kart(a);
    gitti(await elleGonder(x, { refakatPartisiId: aKarti }));
    const i = await istegiAc({ ...x, is: a });
    gitti(await elleGonder(x, { istekId: i.id }));
    const bKartiyla = await elleGonder(x, { refakatPartisiId: await kart(b) });
    assert.deepEqual([bKartiyla.durum, bKartiyla.soru, /buradaki başka emrin/.test(bKartiyla.mesaj)], [400, null, true], bKartiyla.mesaj);
    await sorulan(await elleGonder(x), [a, 4]);
    await lotuBagla(o().sahip, a.parti, a.id);
    gitti(await okutarakAl({ ...x, miktar: '2' }));
    gitti(await elleGonder({ ...x, miktar: '2' }));
  });
  test('depoya iade ve depocunun taşıması sorulmaz; içeriden yazılan teslim sorulmaz', async () => {
    const [a, b] = await isler([9, 4]) as [Emir, Emir];
    await getir(a.ist, a, a.parti, 9);
    const ort = { kaynak: a.ist, parti: a.parti };
    gitti(await elleGonder({ ...ort, hedef: yer.depo, miktar: '1', is: null }));
    gitti(await okutarakAl({ ...ort, hedef: yer.depo, miktar: '1', is: null }));
    await olur(istek('depo', 'POST', '/stok/tasima', { malzemeId: yer.hm, kaynakKonumId: a.ist.konum, hedefKonumId: b.ist.konum, partiId: a.parti, miktar: '1' }));
    await sepete({ ...ort, hedef: b.ist, miktar: '2', is: null }, 'depo');
    const c = await olur(istek<SepetTeslimCevabi>('depo', 'POST', '/stok/sepet/teslim-et', { hedefKonumId: b.ist.konum }));
    assert.ok(JSON.stringify(c).length > 0);
    const yonetici = await kisi('yonetici');
    const icten = await tx((db) => teslimGonder(db, yonetici, { malzemeId: yer.hm, miktar: '4', statuId: null, partiId: a.parti, kaynak: { istasyonId: a.ist.id }, hedef: { istasyonId: b.ist.id }, uretimEmriId: b.id, not: null, kaynakKimligi: randomUUID() }));
    assert.equal(icten.teslim.aciklama ?? null, null);
    await hepsiAlindi();
    assert.deepEqual([await ham(a.ist), await ham(b.ist)], [[], [7]]);
    await denge();
  });
  test('işlenmiş parçada yeni soru çıkmaz, bugünkü ret aynıdır; A nın ürettiği parça A için getirilmiş sayılmaz', async () => {
    const [a, b] = await isler([4, 4]) as [Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    await basla(a.id);
    await say(a.id, 4);
    const islenmis = await elleGonder({ kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '4', is: b }, { statuId: statu.get(10)! });
    assert.deepEqual([islenmis.durum, islenmis.soru, islenmis.mesaj], [400, null, "Bu statüde başka emirlere ayrılmamış 0 var; fazlası rezerveli; rezerveyi Stok Merkezi'nde depo ya da müdür kaldırır."]);
    // Ürün: A'nın yaptığı, istasyonunda duran hâlsiz parça B'nin montajına gider.
    const [c, d] = await isler([4, 4]) as [Emir, Emir];
    const x: Istek = { kaynak: c.ist, hedef: d.ist, parti: c.parti, miktar: '4', is: d };
    await getir(c.ist, c, c.parti, 4);
    await sorulan(await elleGonder(x), [c, 4]);
    await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    try { await o().sahip.sorgu('UPDATE uretim_emri SET malzeme_no = $2 WHERE id = $1', [c.id, yer.hm]); } finally { await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER'); }
    gitti(await elleGonder(x));
  });
  test('kesirli birimde kg yazar; binde birlik artık sorulmaz', async () => {
    const [a, b] = await isler([1, 9], { birim: '1.667' }) as [Emir, Emir];
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit::jsonb, '{com,birim}', '"kg"') WHERE no = $1`, [yer.hm]);
    await getir(a.ist, a, a.parti, '1.667');
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '1.667', is: b };
    const s = await elleGonder(x);
    await sorulan(s, [a, 1.667]);
    assert.ok(s.mesaj.startsWith(`Bu malzemenin 1,667 kg kadarı ${await no(a)} için getirildi.`), s.mesaj);
    await getir(a.ist, null, a.parti, 1);
    await sorulan(await elleGonder({ ...x, miktar: '1.002' }), [a, 0.002]);
    gitti(await elleGonder({ ...x, miktar: '1.001' }));
  });
  test('şartlı kabul edilmiş hammadde de sorulur; karar bekleyen ve red satır sorulmaz', async () => {
    const [a, b] = await isler([4, 4]) as [Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    const kalite = async (kaynak: KaliteDurumu, hedef: KaliteDurumu, miktar: bigint): Promise<void> => {
      const k = await kisi('yonetici');
      await tx((db) => kaliteDegistir(db, k.id, { malzemeId: yer.hm, konumId: a.ist.konum, partiId: a.parti, statuId: null, kaynak, hedef, miktar, uretimEmriId: null, aciklama: 'ORN' }));
    };
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '4', is: null };
    await kalite('serbest', 'sartli', 4000n);
    await sorulan(await elleGonder(x, { kaliteDurumu: 'sartli' }), [a, 4]);
    await kalite('sartli', 'karar_bekliyor', 4000n);
    gitti(await elleGonder({ ...x, miktar: '1' }, { kaliteDurumu: 'karar_bekliyor' }));
    await kalite('karar_bekliyor', 'red', 3000n);
    gitti(await elleGonder({ ...x, miktar: '1' }, { kaliteDurumu: 'red' }));
  });
  for (const isli of [true, false]) test(`${isli ? 'B adına' : 'işi yazılmadan'} onayla gidenden sonra C kendi malzemesini harcar, eksi kalmaz; A nın işi eksik görünür`, async () => {
    const [a, b, c] = await isler([4, 4, 4], { ayni: true }) as [Emir, Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    const x: Istek = { kaynak: a.ist, hedef: await istasyon('talasli'), parti: a.parti, miktar: '4', is: isli ? b : null };
    gitti(await elleGonder({ ...x, onay: onayi(await elleGonder(x)) }));
    await hepsiAlindi();
    await getir(a.ist, c, a.parti, 4);
    await basla(c.id);
    await say(c.id, 4);
    assert.deepEqual(await ham(a.ist), []);
    assert.equal((await malzemesi(a)).eksik, true);
    await denge();
  });
  test('aynı onaylı gönderim iki kez gelirse tek teslim olur; uzun notta iş numarası kesilmez', async () => {
    const [a, b] = await isler([4, 4]) as [Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '4', is: b, kimlik: randomUUID() };
    const onayli: Istek = { ...x, onay: onayi(await elleGonder(x)) };
    const not = 'ş'.repeat(200);
    gitti(await elleGonder(onayli, { not }));
    gitti(await elleGonder(onayli, { not }), 0);
    const yazilan = (await sonNot())!;
    assert.deepEqual([yazilan.startsWith(`${await no(a)} için getirilmişti · ş`), yazilan.length], [true, 200]);
    // Kabul et de yinelenince ikinci teslimi açmaz.
    const [c, d] = await isler([4, 4]) as [Emir, Emir];
    await getir(c.ist, c, c.parti, 4);
    const y: Istek = { kaynak: c.ist, hedef: d.ist, parti: c.parti, miktar: '4', is: d, kimlik: randomUUID() };
    const i = await istegiAc(y);
    const o2: Istek = { ...y, onay: onayi(await kabulEt(i, y)) };
    gitti(await kabulEt(i, o2));
    gitti(await kabulEt(i, o2), 0);
  });
  test('önce B ye gönderilip sonra A ya getirilende pay yoktur; kapanan işin kalanı da sorulmaz', async () => {
    const [a, b] = await isler([4, 4]) as [Emir, Emir];
    await getir(a.ist, null, a.parti, 4);
    gitti(await elleGonder({ kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '4', is: b }));
    await getir(a.ist, a, a.parti, 4);
    await kapat(a);
    gitti(await elleGonder({ kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '4', is: null }));
    await hepsiAlindi();
    assert.equal(await payi(a.ist, a, a.parti), 0);
    assert.equal(await teslimSayisi(), 4);
  });
});
