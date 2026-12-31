import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import { tamBolunur } from './elle-payi-kurallar.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { parcaIsleri } from './servis/parca-hazirla.ts';

// 5430: adetle izlenen çubuktan birden çok parça çıkar; reçetedeki miktar çubuğun payıdır. A numaraları kabul maddeleridir. Veriler uydurmadır.
describe('5430 çubuğun payıyla üretim (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const { kanalSec, o, istek, surum, kur, verildi, dagit, basla, bitir, sayimYaz, say, stok, denkMi, uyarilar } = ellePayiOrtami('stok_cubuk_payi');
  type Dizi = Awaited<ReturnType<typeof kur>>;
  const cubuklu = (birAdet: string, adet: number, stokta: string): Promise<Dizi> => kur({ adet, birAdet, stok: stokta, birim: 'adet' });
  const ayir = (k: Dizi, miktar: string) => o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, $3)', [k.ham, k.id, miktar]);
  const ayrilan = async (k: Dizi): Promise<number[]> => (await o().sahip.sorgu<{ m: number }>(
    'SELECT miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar > 0 ORDER BY uretim_emri_id', [k.ham])).map((x) => x.m);
  const statuluAyir = (k: Dizi, miktar: string) => o().sahip.sorgu(
    'INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)', [k.ham, k.statuler[0], k.id, miktar]);
  const statuluAyrilan = async (k: Dizi): Promise<number[]> => (await o().sahip.sorgu<{ m: number }>(
    'SELECT miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 0 ORDER BY uretim_emri_id', [k.ham])).map((x) => x.m);
  const fireYaz = (k: Dizi, yuzde: number) => o().sahip.sorgu(
    'UPDATE uretim_emirleri_is_emri_bileseni SET fire_yuzde = $2 WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [k.id, yuzde]);
  const paylar = async (k: Dizi): Promise<number[]> => (await o().sahip.sorgu<{ m: number }>(
    'SELECT miktar::float8 AS m FROM stok_elle_payi WHERE kaynak_emir_id = $1 AND malzeme_id = $2 AND NOT geri ORDER BY hedef_emir_id', [k.id, k.ham])).map((x) => x.m);
  const ilkAdimiSay = async (emir: number, adet: number): Promise<void> => {
    await basla(emir);
    if (adet > 1) await sayimYaz(emir, adet - 1);
    await bitir(emir);
  };
  const hamda = async (k: Dizi): Promise<number> => (await stok(k.ham))['null'] ?? 0;

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('A2, A3: çubuğun payı kadar parça bir çubukla biter; artan çubukta kalır', async () => {
      for (const [birAdet, adet, cubuk, kalan] of [['0.1428', 7, '1', 0], ['0.0175', 57, '1', 0.002], ['0.0175', 100, '2', 0.25]] as const) {
        const k = await cubuklu(birAdet, adet, cubuk);
        await ilkAdimiSay(k.id, adet);
        assert.equal(await hamda(k), kalan, birAdet);
      }
      assert.deepEqual(uyarilar.splice(0), []);
    });

    test('A4, A5: ayrılmış kesirli ve bütün çubuk partilere paylaştırılır, her parti sayılır', async () => {
      for (const [miktar, bolunen] of [['1.75', [0.437, 0.437, 0.437, 0.439]], ['2', [0.5, 0.5, 0.5, 0.5]]] as const) {
        const k = await cubuklu('0.0175', 100, '2');
        await ayir(k, miktar);
        const partiler = await dagit(k.id, [25, 25, 25, 25]);
        assert.deepEqual(await ayrilan(k), bolunen);
        for (const p of partiler) await ilkAdimiSay(p, 25);
        assert.equal(await hamda(k), 0.248);
      }
      assert.deepEqual(uyarilar.splice(0), []);
    });

    test('A8: elle verilen çubuk partilere paylaştırılır; yetmeyeni stoktan gelir', async () => {
      for (const [elle, partiler, kalan] of [['1', [25, 25, 25, 25], 0.248], ['2', [25, 25, 25, 25], 0], ['1', [10, 20, 30, 40], 0.25], ['2', [10, 20, 30, 40], 0]] as const) {
        const k = await cubuklu('0.0175', 100, '2');
        await verildi(k, elle);
        const l = await dagit(k.id, [...partiler]);
        if (elle === '1') assert.equal(Math.round((await paylar(k)).reduce((t, x) => t + x, 0) * 1000), 1000, 'verilenin hepsi partilere geçer');
        assert.equal((await paylar(k)).length, 4);
        for (const [i, p] of l.entries()) await ilkAdimiSay(p, partiler[i]!);
        assert.equal(await hamda(k), kalan, `${elle}: ${partiler.join('/')}`);
      }
      assert.deepEqual(uyarilar.splice(0), []);
    });

    test('A9: başlamamış parti iptal olunca elle verilen payı ana işe döner', async () => {
      const k = await cubuklu('0.0175', 100, '2');
      await verildi(k, '1');
      const [a, b] = await dagit(k.id, [50, 50]) as [number, number];
      assert.deepEqual(await paylar(k), [0.5, 0.5]);
      const c = await istek('yonetici', 'POST', `/adimli-emirler/${b}/iptal`, { surum: await surum(b) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await ilkAdimiSay(a, 50);
      assert.equal(await hamda(k), 0.625, 'a işi 0,875 kullandı: 0,5 elle verilen, 0,375 stoktan');
      assert.deepEqual(uyarilar.splice(0), []);
    });

    test('A9: ayrılan ve elle verilenin toplamı bölme, sayım, sayımı geri alma ve iptal boyunca değişmez', async () => {
      const k = await cubuklu('0.0175', 100, '3');
      await verildi(k, '1');
      await ayir(k, '0.75');
      const topla = (l: number[]) => Math.round(l.reduce((t, x) => t + x, 0) * 1000);
      const l = await dagit(k.id, [25, 25, 25, 25]);
      assert.deepEqual([topla(await ayrilan(k)), topla(await paylar(k))], [750, 1000]);
      // Sayılan parti kendi payını kullanır; sayımı geri alınınca aynısı döner.
      await basla(l[0]!);
      const [ayrili, elle] = [topla(await ayrilan(k)), topla(await paylar(k))];
      assert.equal(elle, 1000);
      const once = await stok(k.ham);
      await sayimYaz(l[0]!, 10);
      await sayimYaz(l[0]!, -10);
      assert.deepEqual([await stok(k.ham), topla(await paylar(k))], [once, elle]);
      assert.ok(Math.abs(topla(await ayrilan(k)) - ayrili) <= 1, 'ayrılan, sayılanın yuvarlaması kadar (binde bir) oynar');
      const c = await istek('yonetici', 'POST', `/adimli-emirler/${l[3]!}/iptal`, { surum: await surum(l[3]!) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(topla(await paylar(k)), elle, 'iptal edilenin elle payı ailede kalır');
      assert.deepEqual(uyarilar.splice(0), []);
    });

    test('A4: ilk adımı bölünmeden sayılan işin parçaları partilere kesirli paylaşılır, partiler biter', async () => {
      const k = await cubuklu('0.0175', 100, '1.75');
      await ilkAdimiSay(k.id, 100);
      const l = await dagit(k.id, [25, 25, 25, 25]);
      for (const p of l) { await ilkAdimiSay(p, 25); await ilkAdimiSay(p, 25); }
      // Partilerin ayrı yuvarlanan payından en çok binde bir artar (kilogramda da böyledir); eksiye düşmez.
      const kalanlar = Object.values(await stok(k.ham));
      assert.ok(kalanlar.every((m) => m >= 0 && m <= 0.001), JSON.stringify(kalanlar));
      assert.deepEqual(uyarilar.splice(0), []);
    });

    test('A5: 0,0033 pay, 300 parça, 4x75; iki adımda hurdayla çubuk eksiye düşmeden biter', async () => {
      const k = await cubuklu('0.0033', 300, '0.99');
      for (const [i, p] of (await dagit(k.id, [75, 75, 75, 75])).entries()) {
        await say(p, 74 - i, 1 + i);
        await say(p, 72 - i, 2);
        await say(p, 72 - i);
      }
      await denkMi(k);
    });

    test('A10: kullanılmayan pay geri alınabilir; ileti kesirli miktarı söyler', async () => {
      const k = await cubuklu('0.0175', 100, '2');
      const h = await verildi(k, '2');
      for (const p of await dagit(k.id, [25, 25, 25, 25])) await ilkAdimiSay(p, 25);
      const c = await istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {});
      assert.equal(c.durum, 409);
      assert.match(c.govde.mesaj ?? '', /en çok 0\.248 adet geri alınabilir/);
    });

    test('A6: bir ürüne bütün parça düşen adetli kartta bölme tam parçayladır', async () => {
      const k = await cubuklu('1', 10, '10');
      await ayir(k, '10');
      const l = await dagit(k.id, [3, 3, 4]);
      assert.deepEqual(await ayrilan(k), [3, 3, 4]);
      for (const [i, adet] of [3, 3, 4].entries()) { await ilkAdimiSay(l[i]!, adet); await ilkAdimiSay(l[i]!, adet); await ilkAdimiSay(l[i]!, adet); }
      await denkMi(k);
      // Ayrılan ihtiyaçtan azsa da bütün parça kalır: 7 parça üç partiye 2, 2, 3 düşer.
      const m = await cubuklu('1', 10, '10');
      await ayir(m, '7');
      await dagit(m.id, [3, 3, 4]);
      assert.deepEqual(await ayrilan(m), [2, 2, 3]);
      const n = await cubuklu('5', 7, '35');
      const h = await verildi(n, '4');
      await dagit(n.id, [1, 1, 5]);
      assert.ok((await paylar(n)).every((x) => Number.isInteger(x)), JSON.stringify(await paylar(n)));
      assert.ok(h > 0);
    });

    test('A4: partinin payı bütün çubuğa denk gelse de çubuk kesirli bölünür', async () => {
      // 0,04 x 25 = 1: üç çubuk dört partiye bütün bölünürse ikisi malzemesiz kalır, sayımı "başka emre ayrılı" diye durur.
      const k = await cubuklu('0.04', 100, '4');
      await ayir(k, '3');
      const l = await dagit(k.id, [25, 25, 25, 25]);
      assert.deepEqual(await ayrilan(k), [0.75, 0.75, 0.75, 0.75]);
      for (const p of l) await ilkAdimiSay(p, 25);
      assert.equal(await hamda(k), 0);
      const n = await cubuklu('0.04', 100, '4');
      await verildi(n, '3');
      const m = await dagit(n.id, [25, 25, 25, 25]);
      assert.deepEqual(await paylar(n), [0.75, 0.75, 0.75, 0.75]);
      for (const p of m) await ilkAdimiSay(p, 25);
      assert.equal(await hamda(n), 0);
      assert.deepEqual(uyarilar.splice(0), []);
    });

    test('A6: fire payı bütün parçayı bölmez; ayrılan ihtiyaçtan az ya da çoksa da', async () => {
      for (const [miktar, bolunen] of [['103', [25, 25, 25, 28]], ['60', [15, 15, 15, 15]], ['110', [27, 27, 27, 29]]] as const) {
        const k = await cubuklu('1', 100, '120');
        await fireYaz(k, 3);
        await ayir(k, miktar);
        await dagit(k.id, [25, 25, 25, 25]);
        assert.deepEqual(await ayrilan(k), bolunen, miktar);
      }
      // Elle verilen, ihtiyacından büyük pay alamaz; fireli ihtiyaç kesirliyse artan son partide kesir bırakır (bu işten önce de böyleydi).
      const k = await cubuklu('1', 100, '110');
      await fireYaz(k, 3);
      await verildi(k, '60');
      await dagit(k.id, [25, 25, 25, 25]);
      assert.deepEqual((await paylar(k)).toSorted((a, b) => a - b), [14.75, 14.75, 14.75, 15.75]);
    });

    test('A6: kart iki adımda da kullanılıyorsa ölçü iki satırdan da gelir', async () => {
      for (const [ikinci, bolunen] of [['1', [2, 2, 3]], ['0.5', [2.1, 2.1, 2.8]]] as const) {
        const k = await kur({ adet: 10, stok: '20', birim: 'adet', adimlar: [{ op: 10, ham: '1' }, { op: 20, ham: ikinci }, { op: 30 }] });
        await ayir(k, '7');
        await dagit(k.id, [3, 3, 4]);
        assert.deepEqual(await ayrilan(k), bolunen, ikinci);
      }
    });

    test('işlenmiş parçanın ayrılanı da hammaddesinin ölçüsüyle bölünür', async () => {
      const cubuk = await cubuklu('0.0175', 100, '2');
      await statuluAyir(cubuk, '1.75');
      await dagit(cubuk.id, [25, 25, 25, 25]);
      assert.deepEqual(await statuluAyrilan(cubuk), [0.437, 0.437, 0.437, 0.439]);
      const butun = await cubuklu('1', 10, '10');
      await statuluAyir(butun, '7');
      await dagit(butun.id, [3, 3, 4]);
      assert.deepEqual(await statuluAyrilan(butun), [2, 2, 3]);
    });
  });
});

describe('5430 çubuktan kesilmiş parça depoda (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { o, istek, kur, basla, bitir, sayimYaz, tx, baskaIstasyona, yonetici } = ellePayiOrtami('stok_cubuk_depoda');
  test('depocu parçayı adetle görür ve gönderir; istasyondaki son parça binde bir az dursa da eksik sayılmaz', async () => {
    const k = await kur({ adet: 100, birAdet: '0.0175', stok: '2', birim: 'adet' });
    await basla(k.id);
    await sayimYaz(k.id, 99);
    await bitir(k.id);
    await baskaIstasyona(k.id);
    const hedef = (await o().sahip.tek<{ i: number }>('SELECT istasyon_id AS i FROM uretim_emri WHERE id = $1', [k.id]))!.i;
    const kart = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 99, $2, $3, 'ORN-UL-CUBUK', 100) RETURNING id::int AS id", [k.id, k.ham, yonetici()]))!.id;
    const lot = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no, refakat_partisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id::int AS id', [k.ham, k.id, yonetici(), 'ORN-CUBUK', kart]))!.id;
    const bakiye = async (kalite: string): Promise<number> => (await o().sahip.tek<{ id: number }>(
      `UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1), parti_id = $2, kalite_durumu = $3
        WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 0 RETURNING id::int AS id`, [k.ham, lot, kalite]))!.id;
    await bakiye('karar_bekliyor');
    assert.deepEqual((await tx((db) => parcaIsleri(db))).filter((x) => x.emirId === k.id).map((x) => x.miktar), ['100'], 'karar bekleyen de parçayla');
    const bakiyeId = await bakiye('serbest');
    const gorunen = async (): Promise<string> => (await istek<{ adet: string }>('yonetici', 'GET', `/stok/parca-hazirla/${String(bakiyeId)}?emir=${String(k.id)}`)).govde.adet;
    assert.equal(await gorunen(), '100');
    const okutulan = await istek<{ kartSatirlari: { miktar: string; birAdet?: number }[] }>('yonetici', 'GET', `/stok/teslim-kutusu/kod-coz?kod=RP:${String(kart)}`);
    assert.deepEqual(okutulan.govde.kartSatirlari.map((x) => [x.miktar, x.birAdet]), [['1.750', 0.0175]], 'okutma cevabı parçanın payını taşır');
    const { teslim } = (await istek<{ teslim: { id: number; surum: number; miktar: string } }>('yonetici', 'POST', '/stok/parca-hazirla', { bakiyeId, emirId: k.id, adet: '26', kaynakKimligi: randomUUID() })).govde;
    assert.deepEqual([teslim.miktar, await gorunen()], ['0.455', '74']);
    assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: teslim.miktar })).durum, 200);
    await basla(k.id);
    await sayimYaz(k.id, 24);
    const duran = (await o().sahip.tek<{ m: string }>(
      'SELECT b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum n ON n.id = b.konum_id WHERE b.malzeme_id = $1 AND n.istasyon_id = $2 ORDER BY b.statu_id LIMIT 1', [k.ham, hedef]))!.m;
    assert.equal(duran, '0.017', '26. parça');
    const h = await istek<{ eksikler: unknown[] }>('yonetici', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: k.id, istasyonId: hedef });
    assert.deepEqual(h.govde.eksikler, []);
  });
  test('numarasız kartın depodaki parçası ve yoldakisi okutma cevabında payını taşır; gözün, lotun ve malzemenin etiketi de', async () => {
    const k = await kur({ adet: 100, birAdet: '0.0175', stok: '2', birim: 'adet' });
    await basla(k.id);
    await sayimYaz(k.id, 99);
    await bitir(k.id);
    await baskaIstasyona(k.id);
    const hedef = (await o().sahip.tek<{ i: number }>('SELECT istasyon_id AS i FROM uretim_emri WHERE id = $1', [k.id]))!.i;
    const lot = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, 'ORN-CUBUK-2') RETURNING id::int AS id", [k.ham, yonetici()]))!.id;
    const kart = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, parti_id, adet) VALUES ($1, 99, $2, $3, $4, 100) RETURNING id::int AS id', [k.id, k.ham, yonetici(), lot]))!.id;
    const b = (await o().sahip.tek<{ konum: number; statu: number }>(
      `UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1), parti_id = $2, kalite_durumu = 'serbest'
        WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 0 RETURNING konum_id::int AS konum, statu_id AS statu`, [k.ham, lot]))!;
    type Pay = { miktar: string; birAdet?: number };
    const okut = async () => {
      const c = (await istek<{ yerler: Pay[]; kartSatirlari: unknown[]; depoKarti: { yoldakiler?: Pay[] } }>('yonetici', 'GET', `/stok/teslim-kutusu/kod-coz?kod=RP:${String(kart)}`)).govde;
      assert.deepEqual(c.kartSatirlari, []);
      return [c.yerler, c.depoKarti.yoldakiler ?? []].map((l) => l.map((x) => [x.miktar, x.birAdet]));
    };
    assert.deepEqual(await okut(), [[['1.750', 0.0175]], []]);
    // Aynı parça gözün listesinde ve gözün etiketi okutulunca da payıyla gelir; çubuğun kendisi paysızdır.
    const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [b.konum]))!.kod;
    for (const yol of [`yerdeki-stok?konumId=${String(b.konum)}`, `kod-coz?kod=LOC:${encodeURIComponent(kod)}`]) {
      const l = (await istek<{ satirlar: (Pay & { malzemeId: number; statuId: number | null })[] }>('yonetici', 'GET', `/stok/teslim-kutusu/${yol}`)).govde.satirlar.filter((x) => x.malzemeId === k.ham);
      assert.deepEqual(l.filter((x) => x.statuId !== null).map((x) => [x.miktar, x.birAdet]), [['1.750', 0.0175]], yol);
      assert.ok(l.every((x) => x.statuId !== null || x.birAdet === undefined), yol);
    }
    for (const etiket of ['LOT:ORN-CUBUK-2', `MLZ:${String(k.ham)}`]) {
      const l = (await istek<{ yerler: (Pay & { statuId: number | null })[] }>('yonetici', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(etiket)}`)).govde.yerler;
      assert.deepEqual(l.filter((x) => x.statuId !== null).map((x) => [x.miktar, x.birAdet]), [['1.750', 0.0175]], etiket);
      assert.ok(l.every((x) => x.statuId !== null || x.birAdet === undefined), etiket);
    }
    assert.equal((await istek('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: k.ham, miktar: '0.455', statuId: b.statu, partiId: lot, kaynak: { konumId: b.konum }, hedef: { istasyonId: hedef }, refakatPartisiId: kart, uretimEmriId: k.id, kaynakKimligi: randomUUID(),
    })).durum, 200);
    assert.deepEqual(await okut(), [[['1.295', 0.0175]], [['0.455', 0.0175]]]);
  });
  test('5835: yerdeki satır adetle sayılmayan malzemenin birimini taşır, adetle sayılanda birim gelmez', async () => {
    for (const [birim, beklenen] of [['kg', 'kg'], ['adet', undefined]] as const) {
      const k = await kur({ adet: 10, stok: '20', birim });
      const konum = (await o().sahip.tek<{ id: number }>('SELECT konum_id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [k.ham]))!.id;
      const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [konum]))!.kod;
      for (const yol of [`yerdeki-stok?konumId=${String(konum)}`, `kod-coz?kod=LOC:${encodeURIComponent(kod)}`]) {
        const l = (await istek<{ satirlar: { malzemeId: number; birim?: string }[] }>('yonetici', 'GET', `/stok/teslim-kutusu/${yol}`)).govde.satirlar.filter((x) => x.malzemeId === k.ham);
        assert.ok(l.length > 0, yol);
        assert.deepEqual([...new Set(l.map((x) => x.birim))], [beklenen], `${birim} ${yol}`);
      }
    }
  });
});

describe('tamBolunur', () => {
  test('adetle sayılan malzeme, her satırında bir ürüne bütün parça düşüyorsa tam bölünür', () => {
    assert.deepEqual([tamBolunur('adet', ['1', '5']), tamBolunur('Adet', ['2.0000']), tamBolunur('adet', ['1', '0.0175']), tamBolunur('adet', ['0.0175', '1']), tamBolunur('kg', ['1']), tamBolunur(null, ['1'])],
      [true, true, false, false, false, false]);
  });
});
