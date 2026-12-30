import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { lotlarinIsleri, refakatPartisi } from './moduller/stok/disari.ts';
import { refakatKarti } from './moduller/uretim-emirleri/disari.ts';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import { kunyeOrtami, PROJE, sorguSayisi } from './etiket-kunyesi-ortak.test.ts';

// 5702: malzeme etiketinin işi ve ham maddesi, üretim lotu akışı kapalı ve açık. Kapalıyken istasyondaki malzemenin lotu alış lotunun
// kendisidir, açıkken işin üretim lotudur. Veriler uydurmadır.
for (const lotlu of [false, true]) describe(`5702 malzeme etiketinin işi, üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, () => {
  const { t, s, tamam, isi, kabul, istasyon, teslim, lotNo, emirNo, etiket, tasi, durumEtiketleri } = kunyeOrtami(`etiket_isleri_${lotlu ? 'acik' : 'kapali'}`, lotlu);
  const urunu = async (emir: number): Promise<number> => (await s().tek<{ m: number }>('SELECT malzeme_no::int AS m FROM uretim_emri WHERE id = $1', [emir]))!.m;

  test('biten parça depoda da iş kapanınca da kendi işini yazar; tedarikçisi yoktur, GKK ham maddesininkidir', async () => {
    const k = await isi(), a = await kabul(k.ham, '45');
    await teslim(k, a, '45');
    for (let i = 0; i < 3; i++) await t.say(k.id, 9);
    const urun = await urunu(k.id);
    assert.equal((await s().tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [k.id]))!.d, 'bitti');
    const beklenen = [await emirNo(k.id), PROJE, "Gerekmez | Ham maddesinin GKK'sı", `Üretimden | Ham madde ${await lotNo(a)}`];
    const oku = async () => (await durumEtiketleri(urun)).map(({ e }) => [e['EMİR NO'], e['PROJE'], e['GKK NO'], e['TEDARİKÇİ']]);
    assert.deepEqual(await oku(), [beklenen]);
    const p = (await s().tek<{ p: number; k: number }>('SELECT parti_id::int AS p, konum_id::int AS k FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [urun]))!;
    await tasi(urun, p.p, '9', p.k, { konumId: await t.depoGozu() }, null);
    assert.deepEqual((await durumEtiketleri(urun)).map((x) => x.yer), ['depo_zemini']);
    assert.deepEqual(await oku(), [beklenen]);
    t.uyarilar.splice(0);
  });

  test('hatalı ayrılınca kalan ve ayrılan parça işini yazar; istasyondaki malzeme GKK hâlini alış lotundan alır', async () => {
    const k = await isi(), a = await kabul(k.ham, '45');
    await teslim(k, a, '45');
    const once = await durumEtiketleri(k.ham);
    assert.deepEqual(once.map(({ e }) => [e['EMİR NO'], e['GKK NO']]), [[await emirNo(k.id), 'Gerekmez']]);
    assert.equal(once[0]!.lot === await lotNo(a), !lotlu);
    if (lotlu) assert.match(once[0]!.e['TEDARİKÇİ']!, new RegExp(`Asıl lot ${await lotNo(a)}`));
    await t.hataliylaBitir(k.id, 6, 3);
    const sonra = await durumEtiketleri(k.ham);
    assert.equal(sonra.length, 2);
    for (const { e } of sonra) assert.deepEqual([e['EMİR NO'], e['PROJE'], e['GKK NO']], [await emirNo(k.id), PROJE, 'Gerekmez']);
    if (lotlu) {
      // Ayrılan lot işe hiç verilmemiştir; işi ayrıldığı lotun girişinden bulunur.
      const p = (await s().tek<{ p: number }>("SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0 AND statu_id IS NULL", [k.ham]))!.p;
      assert.deepEqual((await t.tx((db) => lotlarinIsleri(db, [p]))).get(p), { islenmemis: [k.id], kalaniIssiz: false, islenmis: [], uretimEmriId: k.id });
    }
    t.uyarilar.splice(0);
  });

  test('malzemesini bitirmiş iş, aynı lotun sonradan işsiz gelen kısmına yazılmaz; işlediği parçada yazar', async () => {
    const k = await isi(), a = await kabul(k.ham, '100'), k2 = await isi(), depo = await t.depoGozu();
    await teslim(k, a, '45');
    await t.say(k.id, 9);
    await tasi(k.ham, a, '10', depo, { istasyonId: await istasyon(k2) }, null);
    const isleri = async () => (await durumEtiketleri(k.ham)).filter((x) => x.yer === 'istasyon').map(({ miktar, e }) => [miktar, e['EMİR NO']]);
    assert.deepEqual(await isleri(), [[45, await emirNo(k.id)], [10, 'İşe bağlı değil']]);
    await tasi(k.ham, a, '20', depo, { istasyonId: await istasyon(k2) }, k2.id);
    assert.deepEqual(await isleri(), lotlu ? [[45, await emirNo(k.id)], [10, 'İşe bağlı değil'], [20, await emirNo(k2.id)]]
      : [[45, await emirNo(k.id)], [30, `${await emirNo(k2.id)}, kalanı işsiz`]]);
    t.uyarilar.splice(0);
  });

  test('bölünen işin partisi malzemeyi geri verip başka iş alınca yalnız alan iş yazar', async () => {
    const k = await isi(), a = await kabul(k.ham, '45'), x = await isi(), depo = await t.depoGozu();
    await teslim(k, a, '45');
    const { altEmirIdleri } = await tamam(t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${k.id}/partilere-dagit`, {
      surum: (await s().tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [k.id]))!.s, partiler: [{ adet: 5 }, { adet: 4 }] }));
    const duran = (await s().sorgu<{ p: number; k: number; m: string }>("SELECT b.parti_id::int AS p, b.konum_id::int AS k, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.miktar > 0 AND k.tur = 'istasyon'", [k.ham]));
    // Üretim lotu yalnız kendi işinin adıyla döner.
    for (const d of duran) await tasi(k.ham, d.p, d.m, d.k, { konumId: depo }, lotlu ? null : altEmirIdleri[0]!);
    // Üretim lotu akışında lot kollara bölünür; başka işe verirken onay, lotun kendi işi içindir.
    const donen = await s().sorgu<{ p: number; k: number; m: string; is: number }>('SELECT b.parti_id::int AS p, b.konum_id::int AS k, b.miktar::text AS m, l.uretim_emri_id::int AS is FROM stok_bakiye b JOIN stok_parti l ON l.id = b.parti_id WHERE b.malzeme_id = $1 AND b.miktar > 0', [k.ham]);
    for (const d of donen) await tasi(k.ham, d.p, d.m, d.k, { istasyonId: await istasyon(x) }, x.id, null, lotlu ? d.is : undefined);
    for (const { e } of await durumEtiketleri(k.ham)) assert.equal(e['EMİR NO'], await emirNo(x.id));
    t.uyarilar.splice(0);
  });

  test('refakat kartı kendi lotunu, onun GKK hâlini, işini ve projesini yazar; sorgu sayısı kart sayısıyla büyümez', async () => {
    const kartlar: number[] = [];
    for (let i = 0; i < 3; i++) {
      const k = await isi(), a = await kabul(k.ham, '25'), b = await kabul(k.ham, '20');
      await teslim(k, a, '25');
      await teslim(k, b, '20');
      // Mal kabulü olmayan (devirden gelmiş) lotun kartı: GKK yazısı işin öteki lotlarından ayrılır.
      const devir = (await s().tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) SELECT malzeme_id, $2, acan_kisi_id FROM stok_parti WHERE id = $1 RETURNING id::int AS id', [b, `ORN-DEVIR-${i}`]))!.id;
      await s().sorgu("UPDATE stok_refakat_partisi SET parti_id = $2 WHERE uretim_emri_id = $3 AND parti_id = $1 AND durum = 'acik'", [b, devir, k.id]);
      const l = await s().sorgu<{ id: number; lot: number }>("SELECT id::int AS id, parti_id::int AS lot FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id IS NOT NULL AND durum = 'acik' ORDER BY id", [k.id]);
      assert.equal(l.length, 2);
      for (const kart of l) {
        const e = await etiket('refakat-100x150', 'refakat-partisi', kart.id);
        assert.deepEqual([e['EMİR NO'], e['PROJE'], e['HAM MADDE GKK NO'], e['HAM MADDE LOTU']!.split(' | ')[0]], [await emirNo(k.id), PROJE, kart.lot === devir ? 'GKK yok' : 'Gerekmez', await lotNo(kart.lot)]);
        kartlar.push(kart.id);
      }
    }
    const say = async (idler: number[]): Promise<number> => {
      const sorgu = () => istekBoyutlari().filter((b) => b.yol?.endsWith('/kayit-cikti')).reduce((n, b) => n + b.toplamSorgu, 0), once = sorgu();
      await tamam(t.istek('yonetici', 'GET', `/etiket-merkezi/sablonlar/refakat-100x150/kayit-cikti?dil=zpl&dpi=203&tur=refakat-partisi&id=${idler.join(',')}`));
      return sorgu() - once;
    };
    // Kartın kendi okuması kart başınadır; künyenin eklediği sayı sabittir.
    const kartOkumasi = (idler: number[]): Promise<number> => t.tx((db) => sorguSayisi(db, async (o) => { for (const id of idler) await refakatKarti(o, (await refakatPartisi(o, id))!.uretimEmriId); }));
    const eki = async (idler: number[]): Promise<number> => await say(idler) - await kartOkumasi(idler);
    assert.equal(await eki(kartlar), await eki(kartlar.slice(0, 1)));
    t.uyarilar.splice(0);
  });

  if (lotlu) test('lotsuz malzemeyle doğan refakat kartı işin öteki kartının lotunu yazmaz, sayımdan sonra da', async () => {
    const k = await isi(), a = await kabul(k.ham, '25'), depo = await t.depoGozu();
    await teslim(k, a, '25');
    await s().sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 20, now())", [k.ham, depo]);
    await tasi(k.ham, null, '20', depo, { istasyonId: await istasyon(k) }, k.id);
    const oku = async () => {
      const l = await s().sorgu<{ id: number }>("SELECT id::int AS id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND durum = 'acik' ORDER BY id", [k.id]);
      return Promise.all(l.map(async ({ id }) => { const e = await etiket('refakat-100x150', 'refakat-partisi', id); return [id === l[0]!.id ? e['HAM MADDE LOTU']!.split(' | ')[0] : e['HAM MADDE LOTU'], e['HAM MADDE GKK NO']]; }));
    };
    const beklenen = [[await lotNo(a), 'Gerekmez'], ['Lot bilinmiyor | Malzemenin lotu yazılmamış', 'Bulunamadı']];
    assert.deepEqual(await oku(), beklenen);
    await t.say(k.id, 9);
    assert.deepEqual(await oku(), beklenen);
    t.uyarilar.splice(0);
  });

  test('emirsiz teslim edilen yarı mamul lotunun işini yazar', async () => {
    const k = await isi(), a = await kabul(k.ham, '45');
    await teslim(k, a, '45');
    await t.say(k.id, 9);
    const y = (await s().tek<{ p: number; k: number; st: number }>('SELECT b.parti_id::int AS p, b.konum_id::int AS k, b.statu_id::int AS st FROM stok_bakiye b WHERE b.malzeme_id = $1 AND b.miktar > 0 AND b.statu_id IS NOT NULL', [k.ham]))!;
    const k2 = await isi();
    const ts = await tasi(k.ham, y.p, '10', y.k, { istasyonId: await istasyon(k2) }, null, y.st);
    const e = await etiket('teslim-100x100', 'teslim', ts);
    assert.deepEqual([e['EMİR NO'], e['PROJE']], [await emirNo(k.id), PROJE]);
    t.uyarilar.splice(0);
  });
});
