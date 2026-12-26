import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hurdaSayimiYansitUyarili } from './disari.ts';
import { type Kol, donenParcaOrtami } from './donen-parca-ortak.test.ts';
import type { Emir, Yer } from './sartli-fason-ortak.test.ts';

const HER_YER = {} as Yer;
// 5235: girdisiz rotada fasondan dönen parça hurda sayılınca stoktan düşer. Veriler uydurmadır (ORN-).
describe('stok: hurda sayılan dönen parça stoktan düşer (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const {
    o, ekle, istek, kisi, olur, yerde, denge, oda, surum, gonder, kabul, teslimEt, rafa, tekFason, parti, bolunmus, donmus, sonIstasyon, istasyona, ayriTezgah, baslat, say, kapat, sayKapat,
    stokta, toplam, kabulKonumu, yolla,
  } = donenParcaOrtami('stok_donen_hurda');
  const hurda = (k: Emir, adet: number): Promise<string | null> => say(k, adet, 'hurda');
  const hatali = async (id: number, adet: number): Promise<{ kayit: number; kol: number }> => {
    const h = await istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    return { kayit: h.govde.kayitId, kol: h.govde.hedefEmir.id };
  };
  const karar = async (h: { kayit: number }, k: 'kabul' | 'rework' | 'hurda', gorulen: { adet?: number; beklenenAdet?: number } = {}): Promise<void> => {
    const y = await kisi('yonetici');
    await o().vt.tx((db) => hataliKarariVer(db, y, h.kayit, { karar: k, not: 'ORN', ncrKimlik: null, ...gorulen }));
  };
  // Rework kolunun sıradaki adımını son istasyonda kendi tezgahına alıp başlatır.
  const kolBaslat = async (kol: number, e: Emir): Promise<Kol> => {
    const { istasyon } = await sonIstasyon(e);
    const makine = await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [`RW${randomUUID().slice(0, 8).toUpperCase()}`, istasyon]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [kol, makine, istasyon]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1 AND istasyon_id IS NULL', [kol, istasyon]);
    const k = { ...e, id: kol, adet: 0 };
    await baslat(k);
    return k;
  };
  const kolAdimi = async (kol: number, e: Emir, saglam: number): Promise<void> => { const k = await kolBaslat(kol, e); await say(k, saglam); await kapat(k); };
  const fire = async (e: Emir, konumId: number, adet: number, emirli = true): Promise<number> => {
    const c = await istek('yonetici', 'POST', '/stok/cikis', {
      malzemeId: e.malzeme, miktar: String(adet), konumId, partiId: e.parti, cikisNedeni: 'fire', aciklama: 'ORN', ...(emirli ? { uretimEmriId: e.id } : {}),
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return ekle("SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'cikis' AND cikis_nedeni = 'fire'", [e.malzeme]);
  };
  // Kurulumdan önceki hurda sayımı: kayıt vardır, stok hareketi yoktur.
  const eskiHurda = async (e: Emir, adet: number, op = 30): Promise<void> => {
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme)
      SELECT i.uretim_emri_id, i.id, $2, m.istasyon_id, 'hurda', $3::int, (SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'), $3::int < 0 FROM uretim_emirleri_is_emri i JOIN makine m ON m.id = i.makine_id WHERE i.uretim_emri_id = $1 AND i.op_no = $4`, [e.id, (await kisi('operator')).id, adet, op]);
  };
  const hazir = async (teslimli = false, ara = false): Promise<Emir> => {
    const e = await tekFason('rota', ara);
    await donmus(e, 10, 'rota');
    if (teslimli) await istasyona(e, 10);
    return e;
  };

  for (const model of ['rota', 'karantina'] as const) for (const teslimli of [false, true]) for (const once of [true, false]) {
    test(`1 (${model}): 1 hurda 9 sağlam, parça ${teslimli ? 'istasyonda' : 'kabulde'}, hurda ${once ? 'önce' : 'sonra'}`, async () => {
      const e = await tekFason(model);
      await donmus(e, 10, model);
      if (teslimli) await istasyona(e, 10);
      await baslat(e);
      if (once) { assert.equal(await hurda(e, 1), null); assert.equal(await toplam(e), 9); }
      await say(e, 9);
      if (!once) assert.equal(await hurda(e, 1), null);
      assert.deepEqual(await stokta(e), { istasyon: 9 });
      await denge();
      await kapat(e);
      assert.deepEqual(await stokta(e), { istasyon: 9 });
    });
  }

  for (const once of [true, false]) for (const teslimli of [false, true]) test(`2: fasondan ${once ? 'önce' : 'sonra'} bölünen 6 ve 4'ün 1'i hurda, parça ${teslimli ? 'istasyonda' : 'kabulde'}`, async () => {
    const e = await tekFason('rota');
    if (!once) await donmus(e, 10, 'rota');
    const [a, b] = await bolunmus(e, [6, 4]);
    for (const k of [a!, b!]) { if (once) await donmus(k, k.adet, 'rota'); if (teslimli) await istasyona(k, k.adet); }
    await baslat(b!);
    await say(b!, 3);
    assert.equal(await hurda(b!, 1), null);
    assert.equal(await toplam(e), 9);
    await kapat(b!);
    await sayKapat(a!, 6);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  for (const yer of ['raf', 'başka istasyon']) test(`3: parça ${yer === 'raf' ? 'rafta' : 'başka istasyonda'}yken hurda sayılır, geri alınınca oraya döner`, async () => {
    const e = await hazir();
    if (yer === 'raf') await rafa(e, await oda(), 10); else await teslimEt(e, { istasyonId: e.ist.id }, 10);
    await baslat(e);
    const ilk = await stokta(e);
    assert.equal(await hurda(e, 1), null);
    assert.equal(await toplam(e), 9);
    await hurda(e, -1);
    assert.deepEqual(await stokta(e), ilk);
    await hurda(e, 1);
    await say(e, 9);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  for (const teslimli of [false, true]) test(`4: hurda geri alınıp sağlam sayılır; sağlam azaltılıp hurda yazılır (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    await hurda(e, 2);
    assert.equal(await toplam(e), 8);
    await hurda(e, -1);
    assert.equal(await toplam(e), 9);
    await hurda(e, -1);
    await say(e, 10);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await say(e, -1);
    await hurda(e, 1);
    assert.equal(await toplam(e), 9);
    await say(e, -1);
    await hurda(e, 1);
    assert.equal(await toplam(e), 8);
    await denge();
  });

  for (const teslimli of [false, true]) test(`4: bütün parçalar sayıldıktan sonra önce hurda, sonra sağlamın düzeltmesi girilir (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    await say(e, 10);
    await hurda(e, 1);
    assert.equal(await toplam(e), 10);
    await say(e, -1);
    assert.equal(await toplam(e), 9);
    await say(e, -1);
    assert.equal(await toplam(e), 9);
    await say(e, 1);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  test('4: 10 sağlamdan sonra iki hurda; sağlam birer birer azaldıkça hurdalar birer birer düşer', async () => {
    const e = await hazir();
    await baslat(e);
    await say(e, 10);
    await hurda(e, 2);
    for (const beklenen of [9, 8, 8]) {
      await say(e, -1);
      assert.equal(await toplam(e), beklenen);
    }
    await denge();
  });

  for (const teslimli of [false, true]) for (const once of [true, false]) {
    const ad = `8 sağlam 2 hatalı, parça ${teslimli ? 'istasyonda' : 'kabulde'}, hatalı ${once ? 'önce' : 'sonra'}`;
    const kur = async (): Promise<{ e: Emir; h: { kayit: number; kol: number } }> => {
      const e = await hazir(teslimli);
      await baslat(e);
      if (!once) await say(e, 8);
      const h = await hatali(e.id, 2);
      if (once) await say(e, 8);
      return { e, h };
    };
    test(`5: ${ad}; ikisi hurda 8, kabul 10`, async () => {
      for (const [k, beklenen] of [['hurda', 8], ['kabul', 10]] as const) {
        const { e, h } = await kur();
        await karar(h, k);
        assert.equal(await toplam(e), beklenen, k);
      }
      await denge();
    });
    test(`5: ${ad}; biri hurda, öteki beklerken 9; öteki rework, sağlam sayılınca 9`, async () => {
      const { e, h } = await kur();
      await karar(h, 'hurda', { adet: 1, beklenenAdet: 2 });
      assert.equal(await toplam(e), 9);
      await karar(h, 'rework', { beklenenAdet: 1 });
      assert.equal(await toplam(e), 9);
      await kolAdimi(h.kol, e, 1);
      await kolAdimi(h.kol, e, 1);
      assert.equal(await toplam(e), 9);
      await denge();
    });
    for (const adim of [1, 2]) test(`5: ${ad}; rework kolunun ${adim === 1 ? 'tekrar adımında' : 'son adımında'} 1 hurda bir kez düşer`, async () => {
      const { e, h } = await kur();
      await karar(h, 'rework');
      if (adim === 2) await kolAdimi(h.kol, e, 2);
      const k = await kolBaslat(h.kol, e);
      await hurda(k, 1);
      assert.equal(await toplam(e), 9);
      await say(k, 1);
      await kapat(k);
      if (adim === 1) await kolAdimi(h.kol, e, 1);
      assert.equal(await toplam(e), 9);
      await denge();
    });
  }
  for (const teslimli of [false, true]) test(`5: hatalı ayrılan ve hurda olan parçadan sonra sayılan sağlam yeni ürün yazmaz (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    const h = await hatali(e.id, 2);
    await karar(h, 'hurda');
    assert.equal(await toplam(e), 8);
    await say(e, 8);
    assert.deepEqual(await stokta(e), { istasyon: 8 });
    await denge();
  });
  for (const teslimli of [false, true]) test(`5: rework kolunda ikinci kez hatalı ayrılan parça hurda olunca bir kez düşer (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    await say(e, 8);
    const h = await hatali(e.id, 2);
    await karar(h, 'rework');
    await kolAdimi(h.kol, e, 2);
    const k = await kolBaslat(h.kol, e);
    const h2 = await hatali(k.id, 1);
    await karar(h2, 'hurda');
    assert.equal(await toplam(e), 9);
    await say(k, 1);
    await kapat(k);
    assert.equal(await toplam(e), 9);
    await denge();
  });

  for (const teslimli of [false, true]) test(`6: fasondan sonra iki iç adım (${teslimli ? 'ilk istasyonda' : 'kabulde'})`, async () => {
    const op = teslimli ? await tekFason('rota', true) : await hazir(false, true);
    if (teslimli) { await donmus(op, 10, 'rota'); await istasyona(op, 10); }
    await baslat(op);
    await say(op, 9);
    await hurda(op, 1);
    assert.equal(await toplam(op), 9);
    await kapat(op);
    await baslat(op);
    await say(op, 8);
    await hurda(op, 1);
    assert.equal(await toplam(op), 8);
    await kapat(op);
    assert.equal(await toplam(op), 8);
    await denge();
  });
  test('6: ilk iç adımda bütün parçalar sayıldıktan sonraki fazla hurda parça düşürmez', async () => {
    const e = await hazir(false, true);
    await baslat(e);
    await say(e, 10);
    await hurda(e, 1);
    assert.equal(await toplam(e), 10);
    await kapat(e);
    await sayKapat(e, 10);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await denge();
  });
  test('6: ilk iç adımda önce hurda, sonra sağlamın düzeltmesi: son adım 9 sayar, stok 9', async () => {
    const e = await hazir(false, true);
    await baslat(e);
    await say(e, 10);
    await hurda(e, 1);
    await say(e, -1);
    assert.equal(await toplam(e), 9);
    await kapat(e);
    await sayKapat(e, 9);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });

  test('4: hurdanın yerine fazladan sağlam sayılmışken hurda geri alınır: fazladan yazılan ürün kalkar', async () => {
    const e = await hazir();
    await baslat(e);
    await hurda(e, 2);
    await say(e, 10);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await hurda(e, -2);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await say(e, -10);
    assert.deepEqual(await stokta(e), { kabul: 10 });
    await denge();
  });

  test('7: hepsi hurda olunca stokta parça kalmaz, geri alınınca hepsi döner', async () => {
    const e = await hazir();
    await baslat(e);
    await hurda(e, 10);
    assert.deepEqual(await stokta(e), {});
    await hurda(e, -10);
    assert.deepEqual(await stokta(e), { kabul: 10 });
    await denge();
  });
  for (const teslimli of [false, true]) test(`8: bütün parçalar sağlam sayıldıktan sonraki hurda on birinci parçadır (${teslimli ? 'istasyonda' : 'kabulde'})`, async () => {
    const e = await hazir(teslimli);
    await baslat(e);
    await say(e, 10);
    assert.equal(await hurda(e, 1), null);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await hurda(e, -1);
    assert.deepEqual(await stokta(e), { istasyon: 10 });
    await denge();
  });
  test('8: biten 6 rafa kalkmışken hurda sayılan, sayılmamış parçadan düşer', async () => {
    const e = await hazir();
    const raf = await oda();
    await baslat(e);
    await say(e, 6);
    await (await yolla(e, (await sonIstasyon(e)).konum, { konumId: raf }, 6))();
    await rafa(e, raf, 4);
    await hurda(e, 1);
    await say(e, 3);
    assert.deepEqual(await stokta(e), { istasyon: 3, oda: 6 });
    assert.equal(await hurda(e, 1), null);
    assert.equal(await toplam(e), 9);
    await denge();
  });

  test('8: biten 6 rafta, sayılmamış 4 yoldayken hurda rafa kalkmış bitmişten düşmez, uyarır', async () => {
    const e = await hazir();
    await baslat(e);
    await say(e, 6);
    await (await yolla(e, (await sonIstasyon(e)).konum, { konumId: await oda() }, 6))();
    const al = await yolla(e, await kabulKonumu(), { istasyonId: (await sonIstasyon(e)).istasyon }, 4);
    assert.match(await hurda(e, 1) ?? '', /1 parça yolda/);
    await al();
    assert.deepEqual(await stokta(e), { oda: 6, istasyon: 4 });
    await hurda(e, -1);
    await hurda(e, 1);
    assert.deepEqual(await stokta(e), { oda: 6, istasyon: 3 });
    await denge();
  });

  for (let tur = 1; tur <= 5; tur += 1) {
    test(`9: iki kol aynı anda, biri sağlam biri hurda (${String(tur)})`, async () => {
      const e = await hazir();
      const [a, b] = await bolunmus(e, [6, 4]);
      for (const k of [a!, b!]) { await ayriTezgah(k); await baslat(k); }
      await say(b!, 3);
      await Promise.all([say(a!, 6), hurda(b!, 1)]);
      assert.deepEqual(await stokta(e), { istasyon: 9 });
      await denge();
    });
    test(`9: aynı işte aynı anda iki hurda; hurda ile hurda kararı (${String(tur)})`, async () => {
      const e = await hazir();
      await baslat(e);
      await say(e, 5);
      await Promise.all([hurda(e, 1), hurda(e, 1)]);
      assert.equal(await toplam(e), 8);
      const h = await hatali(e.id, 2);
      await Promise.all([hurda(e, 1), karar(h, 'hurda')]);
      assert.equal(await toplam(e), 5);
      await denge();
    });
  }

  test('4 yolda: 6 kabuldeyken hurda kabuldekinden düşer; hepsi yoldayken uyarır, teslimden sonra geri alınıp yeniden girilince düşer', async () => {
    const e = await hazir();
    await baslat(e);
    const { istasyon } = await sonIstasyon(e);
    const al4 = await yolla(e, await kabulKonumu(), { istasyonId: istasyon }, 4);
    assert.equal(await hurda(e, 1), null);
    assert.equal(await toplam(e), 9);
    const al5 = await yolla(e, await kabulKonumu(), { istasyonId: istasyon }, 5);
    assert.match(await hurda(e, 1) ?? '', /1 parça yolda/);
    assert.equal(await toplam(e), 9);
    await al4();
    await al5();
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await hurda(e, -1);
    assert.equal(await toplam(e), 9, 'düşmemiş hurda geri alınınca parça yazılmaz');
    await hurda(e, 1);
    await say(e, 8);
    assert.deepEqual(await stokta(e), { istasyon: 8 });
    await denge();
  });
  test('4 yolda: iki hurdanın biri bulunur, uyarı biri söyler; geri almada yalnız düşen döner', async () => {
    const e = await hazir();
    await baslat(e);
    const al = await yolla(e, await kabulKonumu(), { istasyonId: (await sonIstasyon(e)).istasyon }, 9);
    assert.match(await hurda(e, 2) ?? '', /1 parça yolda/);
    assert.equal(await toplam(e), 9);
    await hurda(e, -2);
    assert.equal(await toplam(e), 10);
    await hurda(e, 2);
    await al();
    await hurda(e, 1);
    assert.equal(await toplam(e), 8, 'yalnız kendi parçası düşer');
    await denge();
  });

  for (const model of ['hurda önce', 'hurda sayılmadan'] as const) test(`10: elle fire, ${model}`, async () => {
    const e = await hazir();
    await baslat(e);
    if (model === 'hurda önce') await eskiHurda(e, 1);
    const f = await fire(e, await kabulKonumu(), 1);
    await say(e, 8);
    if (model === 'hurda önce') {
      await hurda(e, -1);
      assert.equal(await toplam(e), 9);
      await hurda(e, 1);
      assert.equal(await toplam(e), 9, 'elle düşülen parça bir daha düşmez');
      await hurda(e, -1);
      await say(e, 2);
      assert.equal(await toplam(e), 10, 'onuncu sağlam yeni üründür');
    } else {
      await say(e, 1);
      assert.equal(await toplam(e), 9);
      await hurda(e, 1);
      assert.equal(await toplam(e), 9);
      await olur(istek('yonetici', 'POST', `/stok/hareketler/${String(f)}/geri-al`, {}));
      assert.equal(await toplam(e), 10);
    }
    await denge();
  });
  test('10: hatalı ayrılan parça karardan önce elle fire ile düşülmüşse hurda kararı onu bir daha düşmez', async () => {
    const e = await hazir();
    await baslat(e);
    const h = await hatali(e.id, 2);
    await fire(e, await kabulKonumu(), 2);
    await karar(h, 'hurda');
    assert.equal(await toplam(e), 8);
    await say(e, 8);
    assert.deepEqual(await stokta(e), { istasyon: 8 });
    await denge();
  });
  test('10: iş numarasız elle fire eksi doğurmaz', async () => {
    const e = await hazir();
    await baslat(e);
    await eskiHurda(e, 1);
    await fire(e, await kabulKonumu(), 1, false);
    await hurda(e, -1);
    await hurda(e, 1);
    await say(e, 8);
    assert.equal(await toplam(e), 8);
    await denge();
  });
  test('10: kurulumdan önce sayılmış hurda: yenisi yalnız kendi parçasını düşer, eskisi geri alınınca parça yazılmaz', async () => {
    const e = await hazir();
    await baslat(e);
    await eskiHurda(e, 1);
    await say(e, 5);
    await hurda(e, 1);
    assert.equal(await toplam(e), 9);
    await hurda(e, -1);
    assert.equal(await toplam(e), 9, 'önce düşmemiş olan geri alınır');
    await hurda(e, -1);
    assert.equal(await toplam(e), 10);
    await denge();
  });

  for (const giris of [true, false]) test(`11: fasona gitmemiş işte hurda bugünkü gibi stoğa dokunmaz (${giris ? 'elle girişli' : 'elle girişsiz'})`, async () => {
    const e = await tekFason('rota');
    if (!giris) await olur(istek('yonetici', 'POST', `/stok/hareketler/${String(await ekle("SELECT id::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND tur = 'giris'", [e.malzeme, e.id]))}/geri-al`, {}));
    const son = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [e.id]))!.id;
    const kisiId = (await kisi('operator')).id;
    const hurdaNedeniId = await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'");
    const { istasyon } = await sonIstasyon(e);
    const ilk = await stokta(e);
    for (const fark of [1, -1]) {
      await eskiHurda(e, fark);
      const y = await o().vt.tx((db) => hurdaSayimiYansitUyarili(db, { uretimEmriId: e.id, isEmriId: son, istasyonId: istasyon, kisiId, hurdaNedeniId, fark: String(fark) }));
      assert.equal(y.uyari, null);
      assert.deepEqual(await stokta(e), ilk);
    }
    await denge();
  });

  test('12: 7 serbest, 2 şartlı, 1 red dönüşte hurda önce serbestten, sonra şartlıdan düşer; reddedilene dokunmaz, geri almada kalite aynı', async () => {
    const e = await tekFason('karantina');
    await gonder(e.id, e.op20, 10);
    await olur(kabul(e, e.op20, 10));
    await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { serbest: 7, sartli: 2, red: 1 }));
    await baslat(e);
    const ilk = await yerde(e, HER_YER, e.parti);
    await hurda(e, 8);
    assert.deepEqual(await yerde(e, HER_YER, e.parti), { sartli: 1, red: 1 });
    await hurda(e, -8);
    assert.deepEqual(await yerde(e, HER_YER, e.parti), ilk);
    await hurda(e, 1);
    await say(e, 8);
    assert.deepEqual(await yerde(e, HER_YER, e.parti), { serbest: 6, sartli: 2, red: 1 });
    await denge();
  });

  test('üste katılan kolun parçası üst işin son adımında hurda sayılır', async () => {
    const e = await tekFason('rota');
    const b = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum: await surum(e.id) });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    for (const k of [await parti(e, b.govde.altEmirId, 4), { ...e, adet: 6 }]) await donmus(k, k.adet, 'rota');
    await baslat(e);
    await hurda(e, 7);
    assert.equal(await toplam(e), 3);
    await hurda(e, -6);
    await say(e, 9);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    await denge();
  });
  test('kolun kolunda hurda: parça üst işin lotundan düşer, lotsuz satır doğmaz', async () => {
    const e = await hazir();
    const [a, b] = await bolunmus(e, [6, 4]);
    const [c, d] = await bolunmus(a!, [4, 2]);
    await baslat(d!);
    await hurda(d!, 1);
    await say(d!, 1);
    await kapat(d!);
    assert.equal(await toplam(e), 9);
    await sayKapat(b!, 4);
    await sayKapat(c!, 4);
    assert.deepEqual(await stokta(e), { istasyon: 9 });
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL', [e.malzeme]))!.n, 0);
    await denge();
  });

  // Yalnız son adımı olan işte toplam, girişlerin sırasından bağımsızdır: elde 10 parça, S sağlam ve H hurda sayılmışsa stok max(S, 10 - H).
  for (const tohum of [1, 2, 3, 4, 5, 6]) test(`rastgele sıra ${String(tohum)}: sağlam, hurda ve geri almalar hangi sırayla girilirse girilsin toplam aynıdır`, async () => {
    let x = tohum * 7919;
    const rast = (n: number): number => { x = (x * 48271) % 2147483647; return x % n; };
    const e = await hazir(tohum % 3 === 0);
    if (tohum % 3 === 1) await istasyona(e, 5);
    await baslat(e);
    let saglam = 0, hurdalar = 0;
    const sira: string[] = [];
    for (let i = 0; i < 14; i += 1) {
      const saglamMi = rast(3) > 0;
      const simdiki = saglamMi ? saglam : hurdalar;
      const fark = rast(3) === 0 && simdiki > 0 ? -(1 + rast(simdiki)) : 1 + rast(saglamMi ? 5 : 2);
      await say(e, fark, saglamMi ? 'saglam' : 'hurda');
      if (saglamMi) saglam += fark; else hurdalar += fark;
      sira.push(`${saglamMi ? 'S' : 'H'}${String(fark)}`);
      assert.equal(await toplam(e), Math.max(saglam, 10 - hurdalar), sira.join(' '));
    }
    await denge();
  });
});
