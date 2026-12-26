import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirSayim, isEmriKaynagiYaz, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { hataliParcaOrtami } from './hatali-parca-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis.ts';
import * as sorgular from './sorgular.ts';
import type { Hata } from './hatali-parca-ortak.test.ts';

describe('stok: işlenen ve ileri giden parça istasyonun iş malzemesinde (gerçek PostgreSQL)', () => {
  const {
    kisiler, o, istek, istasyon, makineEkle, emirAc, terminal, yonetici, bitir, baslat, karar, hatali, bekleyenlereMakine, istasyonaVer, hazirla, adimlari, bol, dalliKur,
    isMalzemesi, isMalzemesiIste, hurda, konumOf, istekler, isMalzemesiSorgusu,
  } = hataliParcaOrtami();

  const istasyonSatirlari = async (istasyonId: number, e: number, opNo = 10) =>
    (await istek<IsMalzemeleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(istasyonId)}`)).govde.isler.find((i) => i.uretimEmriId === e && i.opNo === opNo)!.malzemeler;
  const sonOpNo = async (e: number) => (await o().vt.tek<{ n: number }>("SELECT op_no AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'calisiyor'", [e]))!.n;

  // 4852: hâl değiştirmeyen OP10; 7 gelmiş, 5 sağlam. OP20 başka istasyondadır (ayri: false ise aynı yerde).
  const yerinde = async (g: { statulu?: number[]; miktar?: string; teslim?: string; adim?: number; saglam?: number; ayri?: boolean } = {}) => {
    const x = await hazirla({ adim: g.adim ?? 3, statulu: g.statulu ?? [], stok: '60', teslim: g.teslim ?? '7', ...(g.miktar === undefined ? {} : { miktar: g.miktar }) });
    const b = await istasyon(), c = await istasyon();
    const ops = await adimlari(x.e);
    const y = await yonetici();
    const yerles = (n: number, makine: number) => o().vt.tx((db) => isEmriKaynagiYaz(db, y, ops[n]!, { tur: 'makine', id: makine }));
    if (ops.length > 1) await yerles(1, g.ayri === false ? await makineEkle(x.a.id) : b.makine);
    if (ops.length > 2) await yerles(2, c.makine);
    await baslat(x.e);
    const say = async (adet: number, e = x.e) => { const r = await terminal(e, { tur: 'saglam', adet }, adet > 0); assert.equal(r.durum, 200, String(r.mesaj)); };
    if ((g.saglam ?? 5) > 0) await say(g.saglam ?? 5);
    const satir = async (opNo = 10, istasyonId = x.a.id, e = x.e) => (await isMalzemesi(istasyonId, e, opNo)).slice(0, 2);
    const konumId = await konumOf(x.a.id);
    const partiId = (await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2 AND statu_id IS NULL ORDER BY id LIMIT 1', [konumId, x.hm]))!.p;
    const gonder = async (miktar: string, hedef: object, ek: object = {}, kaynakKonumId = konumId) => {
      const c2 = await istek<{ teslim: { id: number; surum: number } } & Hata>('operator', 'POST', '/stok/teslimler/gonder',
        { malzemeId: x.hm, miktar, statuId: null, kaynak: { konumId: kaynakKonumId }, hedef, uretimEmriId: x.e, kaynakKimligi: randomUUID(), kartOnayi: true, ...ek });
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
      return c2.govde.teslim;
    };
    const kapat = async (t: { id: number; surum: number }, yol: 'teslim-al' | 'reddet' | 'iptal-et', miktar?: string, kim = 'operator') => {
      const c2 = await istek<Hata>(kim, 'POST', `/stok/teslimler/${String(t.id)}/${yol}`, { surum: t.surum, ...(yol === 'teslim-al' ? { alinan: miktar } : yol === 'reddet' ? { neden: 'ORN red' } : {}) });
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
    };
    const elle = async (yol: 'cikis' | 'tasima', govde: object): Promise<number> => {
      const c2 = await istek<{ hareketIdler: number[] } & Hata>('depo', 'POST', `/stok/${yol}`, { malzemeId: x.hm, partiId, aciklama: null, ...govde });
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
      return c2.govde.hareketIdler[0]!;
    };
    const adimBaslat = (n: number) => o().vt.tx((db) => emirBaslat(db, y, x.e, undefined, undefined, ops[n], { refakatPartisiId: null, gerekce: 'ORN gerekce' }));
    // OP20 (ve OP30) önceki adım sürerken başlar.
    const paralel = async () => {
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND sira > 1", [x.e]);
      await adimBaslat(1);
    };
    const adimSay = (n: number, tur: 'saglam' | 'hurda', adet: number) => o().vt.tx(async (db) => emirSayim(db, y, x.e, sayimGovdesi.parse(
      tur === 'saglam' ? { tur, adet } : { tur, adet, hurdaNedeniId: (await db.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id }), { ilkParca: 'gerekmez', isEmriId: ops[n]! }));
    return { ...x, b, c, ops, adimBaslat, paralel, adimSay, yerles, say, satir, konumId, partiId, gonder, kapat, elle };
  };
  // Partisi emre açılmış malzeme (fasondan ya da akıştan dönen gibi).
  const emrinLotu = async (x: { hm: number; e: number; konumId: number }, miktar: string): Promise<number> => {
    const id = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id", [x.hm, x.e, kisiler.get('depo'), `ORN-4852-${String(x.e)}`]))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', $4, now())", [x.hm, x.konumId, id, miktar]);
    return id;
  };

  test('4852 hâl değiştirmeyen ilk adım: sayılan parça hammadde değildir; istenen, gelen ve ileri giden', async () => {
    const x = await yerinde();
    assert.deepEqual(await x.satir(), [2, 5]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 200);
    assert.deepEqual(await istekler(x.e, x.hm), [3]);
    await istasyonaVer(x, '3');
    assert.deepEqual(await x.satir(), [5, 5]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 400);
    const t = await x.gonder('4', { istasyonId: x.b.id });
    assert.deepEqual(await x.satir(), [5, 5], 'yolda');
    await x.kapat(t, 'teslim-al', '4');
    assert.deepEqual(await x.satir(), [5, 5], 'alındı');
    const geri = await x.gonder('1', { istasyonId: x.a.id }, {}, await konumOf(x.b.id));
    await x.kapat(geri, 'teslim-al', '1');
    assert.deepEqual(await x.satir(), [5, 5], 'biri geri geldi');
    await x.say(-1);
    assert.deepEqual(await x.satir(), [6, 6]);
    assert.equal((await hurda(x.e, 1)).durum, 200);
    assert.deepEqual(await x.satir(), [5, 5], 'hurda stoktan düşer');
  });

  for (const yol of ['iptal-et', 'reddet'] as const) test(`4852 ileri giden teslim ${yol}: parça yine burada`, async () => {
    const x = await yerinde();
    const t = await x.gonder('4', { istasyonId: x.b.id });
    assert.deepEqual(await x.satir(), [2, 5]);
    await x.kapat(t, yol);
    assert.deepEqual(await x.satir(), [2, 5]);
  });

  test('4852 sonraki adım parçayı bu istasyondan sayımla çeker; sayımı düşünce geri döner', async () => {
    const x = await yerinde();
    await x.paralel();
    for (const [tur, adet] of [['saglam', 3], ['saglam', -1], ['hurda', 1]] as const) {
      await x.adimSay(1, tur, adet);
      assert.deepEqual(await x.satir(), [2, 5], `${tur} ${String(adet)}`);
    }
  });

  test('4852 sonraki adımın hurda kararı parçayı bu istasyondan kolun hareketiyle düşer', async () => {
    const x = await yerinde({ statulu: [20] });
    await x.paralel();
    await x.adimSay(1, 'saglam', 1);
    const h = await hatali(x.e, 2, x.ops[1]);
    assert.deepEqual(await x.satir(), [2, 5], 'karar yok');
    await karar(h.kayit, 'hurda');
    assert.deepEqual(await x.satir(), [2, 5], 'karar verildi');
  });

  test('4852 arada hâl değiştirmeyen adım varken daha sonraki adım parçayı bu istasyondan çeker', async () => {
    const x = await yerinde();
    await x.paralel();
    await x.adimSay(1, 'saglam', 4);
    await x.adimBaslat(2);
    await x.adimSay(2, 'saglam', 3);
    assert.deepEqual([await x.satir(), await x.satir(20, x.b.id), await x.satir(30, x.c.id)], [[2, 5], [0, 6], [0, 7]]);
  });

  test('4852 depoya dönen malzeme ileri gitmiş sayılmaz, akıştan depoya bırakılan sayılır; fazlası gönderilince eksiye inmez', async () => {
    const depo = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, 'YRD-R1', 'depo_zemini', 'ORN zemin' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!.id;
    const x = await yerinde();
    await x.kapat(await x.gonder('2', { konumId: depo }), 'teslim-al', '2', 'depo');
    assert.deepEqual(await x.satir(), [0, 5]);
    const y = await yerinde();
    await y.gonder('5', { konumId: depo }, { birak: true, akis: { isEmriId: y.ops[0], gerekce: 'ORN tezgah dolu' } });
    assert.deepEqual(await y.satir(), [2, 5]);
    const w = await yerinde();
    const yolda = await w.gonder('5', { konumId: depo }, { akis: { isEmriId: w.ops[0], gerekce: 'ORN depoda bekleyecek' } });
    assert.deepEqual(await w.satir(), [2, 5], 'akıştan depoya, yolda');
    await w.kapat(yolda, 'teslim-al', '5', 'depo');
    assert.deepEqual(await w.satir(), [2, 5]);
    const z = await yerinde();
    await z.kapat(await z.gonder('6', { istasyonId: z.b.id }), 'teslim-al', '6');
    assert.deepEqual([await z.satir(), await z.satir(20, z.b.id)], [[1, 5], [6, 10]]);
  });

  test('4852 iki ardışık adım aynı istasyonda, ikisi de hâl değiştirmiyor: sonraki adım yalnız öncekinden geçeni görür', async () => {
    const x = await yerinde({ ayri: false });
    assert.deepEqual([await x.satir(), await x.satir(20)], [[2, 5], [5, 10]]);
    await x.paralel();
    await x.adimSay(1, 'saglam', 3);
    assert.deepEqual([await x.satir(), await x.satir(20)], [[2, 5], [2, 7]]);
    await x.kapat(await x.gonder('3', { istasyonId: x.b.id }), 'teslim-al', '3');
    assert.deepEqual([await x.satir(), await x.satir(20)], [[2, 5], [2, 7]], 'OP20 bitirdiği 3 parçayı gönderdi');
  });

  test('4852 iş yarıda başka istasyona alınır: orada sayılmayan parça düşülmez', async () => {
    const x = await yerinde();
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = $1', [x.ops[0], x.c.id]);
    const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder',
      { malzemeId: x.hm, miktar: '2', statuId: null, kaynak: { konumId: x.konumId }, hedef: { istasyonId: x.c.id }, uretimEmriId: x.e, kaynakKimligi: randomUUID(), kartOnayi: true });
    await x.kapat(t.govde.teslim, 'teslim-al', '2');
    assert.deepEqual(await x.satir(10, x.c.id), [2, 5]);
  });

  test('4852 sonraki adım hâl değiştirir: çektiği, hurdası, geri alınanı ve kendi satırı', async () => {
    for (const ayri of [true, false]) {
      const x = await yerinde({ statulu: [20], ayri });
      const op20 = async () => (ayri ? null : await x.satir(20));
      await x.paralel();
      for (const [tur, adet, kalan] of [['saglam', 3, 7], ['saglam', -1, 8], ['hurda', 1, 7]] as const) {
        await x.adimSay(1, tur, adet);
        assert.deepEqual([await x.satir(), await op20()], [[2, 5], ayri ? null : [kalan - 5, kalan]], `${String(ayri)} ${tur} ${String(adet)}`);
      }
    }
  });

  for (const k of [null, 'rework', 'red', 'hurda', 'kabul', 'sartli_kabul'] as const) test(`4852 hatalı 2 parça, karar ${k ?? 'yok'}: ana satır 0 / 3; kolun yaptığı da işlenmiştir`, async () => {
    const x = await yerinde();
    const h = await hatali(x.e, 2);
    if (k !== null) await karar(h.kayit, k);
    assert.deepEqual(await x.satir(), [0, 3]);
    await istasyonaVer(x, '3');
    assert.deepEqual(await x.satir(), [3, 3]);
    if (k !== 'rework') return;
    await bekleyenlereMakine(h.kol, await makineEkle(x.a.id));
    await baslat(h.kol); await bitir(h.kol, 2);
    await baslat(h.kol);
    for (const kalan of [1, 0]) {
      await x.say(1, h.kol);
      assert.deepEqual(await x.satir(), [3, 3], `kolda ${String(kalan)} kaldı`);
      if (kalan > 0) assert.deepEqual(await x.satir(await sonOpNo(h.kol), x.a.id, h.kol), [kalan, kalan], 'kolun satırı');
    }
    await bitir(h.kol, 2);
    assert.deepEqual(await x.satir(), [3, 3], 'kol katıldı');
  });

  for (const k of ['onay', 'ret'] as const) test(`4852 ilk parça karar bekler, sonra ${k}: üç anda da işlenmiştir`, async () => {
    const x = await yerinde({ saglam: 4 });
    const y = await yonetici();
    await o().vt.tx((db) => emirSayim(db, y, x.e, { tur: 'saglam', adet: 1 }, { kararBekliyor: true }));
    const bekleyen = await x.satir();
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, y.id, x.e, k));
    assert.deepEqual([bekleyen, await x.satir()], [[2, 5], [2, k === 'onay' ? 5 : 6]]);
  });

  test('4852 ortadaki hâl değiştirmeyen adım, birim miktar 2,5 ve girdisi sayımda düşen adım', async () => {
    const x = await yerinde({ statulu: [10], saglam: 0 });
    x.statu.set(20, x.statu.get(10)!);
    await bitir(x.e, 7);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, x.konumId)).durum, 200);
    await x.adimBaslat(1);
    assert.deepEqual(await x.satir(20, x.b.id), [7, 7]);
    await x.adimSay(1, 'saglam', 5);
    assert.deepEqual(await x.satir(20, x.b.id), [2, 2]);
    const y = await yerinde({ miktar: '2.5', teslim: '17.5' });
    assert.deepEqual(await y.satir(), [5, 12.5]);
    const z = await yerinde({ statulu: [10] });
    assert.deepEqual(await z.satir(), [2, 5]);
    const tek = await yerinde({ adim: 1 });
    assert.deepEqual(await tek.satir(), [2, 5]);
  });

  test('4852 elle taşınan parça: partisi emrinse ileri gitmiştir, emri bilinmiyorsa işlenmiş sayılmaya devam eder', async () => {
    const x = await yerinde();
    const hedefKonumId = await konumOf(x.b.id);
    await x.elle('tasima', { kaynakKonumId: x.konumId, hedefKonumId, miktar: '1' });
    assert.deepEqual(await x.satir(), [1, 5]);
    const lot = await emrinLotu(x, '2');
    assert.deepEqual(await x.satir(), [3, 5]);
    await x.elle('tasima', { partiId: lot, kaynakKonumId: x.konumId, hedefKonumId, miktar: '2' });
    assert.deepEqual(await x.satir(), [3, 5]);
  });

  test('4852 emrin partisindeki malzeme karantinaya taşınırsa ileri gitmiş sayılmaz', async () => {
    const x = await yerinde();
    const partiId = await emrinLotu(x, '3');
    assert.deepEqual(await x.satir(), [5, 5]);
    const karantina = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-4862', 'karantina' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!.id;
    await x.elle('tasima', { partiId, miktar: '3', kaynakKonumId: x.konumId, hedefKonumId: karantina });
    assert.deepEqual(await x.satir(), [2, 5]);
  });
  test('4852 başka istasyondaki kolda kabul edilen hatalı parça bu istasyonda işlenmiş sayılmaz', async () => {
    const x = await yerinde();
    const h = await hatali(x.e, 2);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(h.kol, x.c.makine);
    await baslat(h.kol); await bitir(h.kol, 2);
    await baslat(h.kol);
    const kk = await hatali(h.kol, 1);
    assert.deepEqual(await x.satir(), [0, 3]);
    await karar(kk.kayit, 'kabul');
    assert.deepEqual(await x.satir(), [1, 3]);
  });

  test('4852 emre elle verilen malzeme işlenenlerin içindedir: raftan yalnız kalanı düşer', async () => {
    for (const [statulu, ilk, sonra] of [[[], [5, 0], [5, 0]], [[10], [2, 3], [1, 4]]]) {
      const x = await yerinde({ statulu: statulu! });
      const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
      const verilen = async () => { const [m] = await istasyonSatirlari(x.a.id, x.e); return [Number(m!.istasyonda), Number(m!.emreVerilen ?? 0)]; };
      await x.elle('cikis', { konumId: kabul, miktar: '3', cikisNedeni: 'uretime_sarf', uretimEmriId: x.e });
      assert.deepEqual(await verilen(), ilk);
      await x.elle('cikis', { konumId: x.konumId, miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId: x.e });
      assert.deepEqual(await verilen(), sonra);
    }
  });

  test('4852 iş malzemelerinin sorgu sayısı emirle ve işlenmiş parçayla büyümez', async () => {
    const x = await yerinde({ saglam: 0 });
    const islenmemis = await isMalzemesiSorgusu(x.a.id);
    await x.say(5);
    const sayilar = [islenmemis, await isMalzemesiSorgusu(x.a.id)];
    for (let i = 0; i < 3; i += 1) {
      const e = await emirAc(x.mm, x.hm, await makineEkle(x.a.id), 3);
      sayilar.push(await isMalzemesiSorgusu(x.a.id));
      await baslat(e);
      await x.say(1, e);
      sayilar.push(await isMalzemesiSorgusu(x.a.id));
    }
    // Hammaddesi gelmemiş emir başlayınca malzeme isteği açılır (4866); isteklerin teslimi tek sorguyla okunur.
    assert.equal(new Set(sayilar.slice(3)).size, 1, sayilar.join(' '));
  });

  test('4852 bölünen emir: iki kolun işlediği de aynı rafta durur, ikisinin satırından düşer', async () => {
    const x = await yerinde();
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, await makineEkle(x.a.id));
    assert.deepEqual([await x.satir(), await x.satir(10, x.a.id, kol)], [[2, 3], [2, 2]]);
    await baslat(kol);
    await x.say(1, kol);
    assert.deepEqual([await x.satir(), await x.satir(10, x.a.id, kol)], [[1, 3], [1, 1]]);
  });

  test('4852 başka istasyondaki kol malzemesini bu raftan alır: giden parça işlenmemiştir', async () => {
    const x = await yerinde();
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, x.c.makine);
    assert.deepEqual(await x.satir(), [2, 3]);
    const t = await x.gonder('2', { istasyonId: x.c.id }, { uretimEmriId: kol });
    assert.deepEqual(await x.satir(), [0, 3], 'yolda');
    await x.kapat(t, 'teslim-al', '2');
    assert.deepEqual([await x.satir(), await x.satir(10, x.c.id, kol)], [[0, 3], [2, 2]]);
  });

  test('4852 rafta kolun ihtiyacından az malzeme kalınca kolun satırı da ana emrin işlediğini saymaz', async () => {
    const x = await yerinde({ teslim: '6' });
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, await makineEkle(x.a.id));
    assert.deepEqual([await x.satir(), await x.satir(10, x.a.id, kol)], [[1, 3], [1, 2]]);
  });

  test('4852 sonraki adımın kolu parçayı bu istasyondan çeker: burada işi süren kolun satırı değişmez', async () => {
    const x = await yerinde({ statulu: [20], teslim: '10' });
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, await makineEkle(x.a.id));
    await bitir(x.e, 8);
    assert.deepEqual(await x.satir(10, x.a.id, kol), [2, 2]);
    const sonrakiKol = await bol(x.e, 2, 3, 30);
    await bekleyenlereMakine(sonrakiKol, await makineEkle(x.b.id));
    await baslat(sonrakiKol);
    await x.say(3, sonrakiKol);
    assert.deepEqual(await x.satir(10, x.a.id, kol), [2, 2]);
  });

  test('4852 kolun bütünü yeniden hatalı: kolun içindeki tekrar adımının işlediği de düşer', async () => {
    const x = await yerinde();
    const h = await hatali(x.e, 2);
    await karar(h.kayit, 'rework');
    await istasyonaVer(x, '3');
    const tekraraGel = async () => { await bekleyenlereMakine(h.kol, await makineEkle(x.a.id)); await baslat(h.kol); await bitir(h.kol, 2); await baslat(h.kol); };
    await tekraraGel();
    const ikinci = await hatali(h.kol, 2);
    assert.equal(ikinci.kolAcildi, false);
    await karar(ikinci.kayit, 'rework');
    await tekraraGel();
    assert.deepEqual(await x.satir(), [3, 3]);
    await x.say(2, h.kol);
    assert.deepEqual(await x.satir(), [3, 3], 'tekrar adımı işledi');
  });

  test('4852 adımın bütünü hatalı, emir içinde rework: tekrar adımının işlediği düşer, sonraki adıma yalnız o geçer', async () => {
    const x = await yerinde({ saglam: 0, ayri: false, teslim: '12' });
    const h = await hatali(x.e, 10);
    assert.equal(h.kolAcildi, false);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(x.e, await makineEkle(x.a.id));
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    await x.say(4);
    assert.deepEqual([await x.satir(20), await x.satir(30)], [[4, 10], [0, 10]]);
  });

  test('4852 fasona giden parça gidişte, dönüşte ve gidiş geri alınınca işlenmiştir', async () => {
    const x = await yerinde();
    const fason = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, 'HPS-FSN', 'fason', 'ORN fason' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!.id;
    const lot = await emrinLotu(x, '7');
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE konum_id = $1 AND parti_id = $2', [x.konumId, x.partiId]);
    const tasi = async (kaynakKonumId: number, hedefKonumId: number, miktar: string) => {
      const c = await istek<{ hareketIdler: number[] } & Hata>('depo', 'POST', '/stok/tasima', { malzemeId: x.hm, partiId: lot, kaynakKonumId, hedefKonumId, miktar, aciklama: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await x.satir(), [2, 5]);
      return c.govde.hareketIdler[0]!;
    };
    // Fason yerine elle taşıma kapalıdır (4731); gidişin hareketi fason akışının yazdığı biçimde yazılır.
    const gonder = async (miktar: string) => {
      const kisiId = (await yonetici()).id, m = BigInt(miktar) * 1000n;
      const id = await o().vt.tx(async (db) => {
        const yazilan = await sorgular.hareketYaz(db, hareket({ tur: 'transfer', malzemeId: x.hm, partiId: lot, partiSecimi: 'kisi', kaynakKonumId: x.konumId, hedefKonumId: fason, miktar, kisiId }));
        for (const [konumId, fark] of [[x.konumId, -m], [fason, m]] as const) await bakiyeDegistir(db, { malzemeId: x.hm, konumId, partiId: lot, fark });
        return yazilan;
      });
      assert.deepEqual(await x.satir(), [2, 5]);
      return id;
    };
    await gonder('4');
    await tasi(fason, x.konumId, '3');
    const gidis = await gonder('2');
    const geri = await istek<Hata>('depo', 'POST', `/stok/hareketler/${String(gidis)}/geri-al`, { aciklama: 'ORN' });
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.deepEqual(await x.satir(), [2, 5]);
  });

  test('4852 dalların birleştiği adım aynı istasyonda: her dalın parçasından yalnız o daldan geçen görünür', async () => {
    const d = await dalliKur();
    await d.adimBaslat(d.e, await d.ie(10));
    await o().vt.tx(async (db) => emirSayim(db, await yonetici(), d.e, sayimGovdesi.parse({ tur: 'saglam', adet: 5 }), { ilkParca: 'gerekmez' }));
    const satir = async (op: number) => (await istasyonSatirlari(d.x.a.id, d.e, op)).map((m) => [m.malzemeId, Number(m.istasyonda), Number(m.gereken)]);
    assert.deepEqual([await satir(10), await satir(20)], [[[d.hm1, 7, 5]], [[d.hm2, 12, 10]]]);
    assert.deepEqual((await satir(30)).sort((a, b) => a[0]! - b[0]!), [[d.hm1, 5, 10], [d.hm2, 0, 10]].sort((a, b) => a[0]! - b[0]!));
  });
});
