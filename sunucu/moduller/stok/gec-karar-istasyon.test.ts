import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliLotOrtami, kaliteOrtami, type Kurulum, type Lot } from './hatali-lot-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5505: ana iş ilerledikten sonra karara bağlanan parça, durduğu yerden sıradaki istasyona kendi partisinin lotuyla gider.
describe('stok: geç karar, her operasyon kendi istasyonunda (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const ortam = hataliLotOrtami('stok_gec_karar_istasyon');
  const { basla, bitir, defterTutar, dusen, ekle, gonder, hatali, hataliIste, karar, kur, o, say, stok, tasi, teslim } = ortam;
  const { al, hataliKur, kaliteye } = kaliteOrtami(ortam);

  const partininLotlari = (emir: number): Promise<(Lot & { parti: number })[]> => o().vt.sorgu(
    `SELECT r.id, r.lot_no AS "lotNo", p.id::int AS parti FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id WHERE r.uretim_emri_id = $1 ORDER BY r.id`, [emir]);
  const kararTeslimleri = (kayit: number): Promise<{ id: number; surum: number; miktar: string; lotNo: string; emir: number; adimEmri: number; kaynak: number; hedef: number; kalite: string }[]> => o().vt.sorgu(
    `SELECT t.id, t.surum, t.miktar::float8::text AS miktar, r.lot_no AS "lotNo", t.uretim_emri_id AS emir, i.uretim_emri_id AS "adimEmri", t.kaynak_konum_id AS kaynak, t.hedef_konum_id AS hedef, t.kalite_durumu AS kalite
       FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id JOIN uretim_emirleri_is_emri i ON i.id = t.is_emri_id
      WHERE t.kaynak_kimligi LIKE 'karar:' || $1::int || ':%' ORDER BY t.id`, [kayit]);
  // Sağlamlar lotlarıyla op sırasındaki istasyonda sayılır; istenirse sonrakine taşınır.
  const adimiSay = async (x: Kurulum, emir: number, lot: Lot, adet: number, sira: number): Promise<void> => {
    await basla(emir, lot.id);
    assert.equal(await say(emir, adet, lot.id), null);
    await bitir(emir);
    if (sira + 1 < x.ist.length) await tasi(x, lot, adet, x.ist[sira]!, x.ist[sira + 1]!, x.statu((sira + 1) * 10));
  };
  const anaIlerler = async (x: Kurulum, lot: Lot, adet: number, bitti: boolean): Promise<void> => {
    await say(x.e, adet, lot.id);
    await bitir(x.e);
    await tasi(x, lot, adet, x.ist[0]!, x.ist[1]!, x.statu(10));
    await adimiSay(x, x.e, lot, adet, 1);
    if (bitti) await adimiSay(x, x.e, lot, adet, 2);
  };
  const gec = async (hataliAdet = 2, onculler = false) => {
    const x = await kur({ adet: 9, adim: 3, statulu: true, onculler });
    await basla(x.e, x.lot.id);
    const h = await hatali(x.e, hataliAdet, x.lot);
    await anaIlerler(x, h.lot, 9 - hataliAdet, true);
    return { x, h };
  };

  for (const yer of ['istasyonda', 'kaliteye yolda', 'karantinada'] as const) for (const bitti of [false, true]) {
    test(`${yer}, ${bitti ? 'ana iş bitmiş' : 'ana iş son operasyonda bekliyor'}: şartlı kabul edilen parça partinin lotuyla gider, ürün 7 serbest 2 şartlı`, async () => {
      const { x, h, alanlar } = await hataliKur({ adet: 9, hataliAdet: 2, adim: 3 });
      if (yer !== 'istasyonda') {
        const [t] = (await kaliteye(h.kayit)).teslimler;
        if (yer === 'karantinada') await al(t!);
      }
      await anaIlerler(x, h.lot, 7, bitti);
      const c = await karar(h.kayit, 'sartli_kabul');
      const [t, ...oteki] = await kararTeslimleri(h.kayit);
      const [lot, ...otekiLot] = await partininLotlari(h.kol);
      assert.deepEqual([oteki, otekiLot], [[], []]);
      assert.equal(c.uyari, `lot ${lot!.lotNo} kartı basılsın`);
      assert.deepEqual([t!.lotNo, t!.emir, t!.adimEmri, t!.miktar, t!.kalite, t!.kaynak, t!.hedef],
        [lot!.lotNo, h.kol, h.kol, '2', 'sartli', yer === 'karantinada' ? alanlar[0] : x.ist[0]!.konum, x.ist[1]!.konum]);
      await teslim('operator', t!, '2');
      await basla(h.kol, lot!.id);
      assert.equal(await say(h.kol, 2, lot!.id), null);
      await bitir(h.kol);
      await teslim('operator', await gonder('depo', {
        malzemeId: x.hm, miktar: '2', statuId: x.statu(20), kaliteDurumu: 'sartli', kaynak: { istasyonId: x.ist[1]!.id }, hedef: { istasyonId: x.ist[2]!.id }, refakatPartisiId: lot!.id }), '2');
      if (bitti) {
        await basla(h.kol, lot!.id);
        assert.equal(await say(h.kol, 2, lot!.id), null);
        await bitir(h.kol);
      } else {
        await basla(x.e, h.lot.id);
        assert.equal(await say(x.e, 7, h.lot.id), null);
        assert.equal(await say(x.e, 2, lot!.id), null);
        await bitir(x.e);
      }
      assert.equal(await stok(x), 'C/mm/-/sartli=2 C/mm/-/serbest=7');
      assert.deepEqual(await dusen(x), { hm1: 9, mm: -9 });
      await defterTutar(x);
    });
  }

  test('sıradaki operasyonun istasyonu yok ya da pasif: parça yerinde, yine partinin lotunda; ileti lotu da söyler', async () => {
    for (const pasif of [false, true]) {
      const { x, h } = await gec(2, pasif);
      if (pasif) await o().sahip.sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [x.ist[1]!.id]);
      else await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL, makine_id = NULL WHERE uretim_emri_id = $1 AND op_no = 20', [h.kol]);
      const c = await karar(h.kayit, 'sartli_kabul');
      const [lot] = await partininLotlari(h.kol);
      assert.equal(c.uyari, `Sıradaki adımın (OP 20 Adım 2) istasyonu ${pasif ? 'pasif' : 'seçilmedi'}; parça istasyonda bekliyor. · lot ${lot!.lotNo} kartı basılsın`);
      assert.deepEqual(await kararTeslimleri(h.kayit), []);
      assert.equal(await ortam.lotStogu(x, lot!), 'A/hm1/10/sartli=2');
      await defterTutar(x);
    }
  });

  test('aynı işin iki geç kararı aynı anda: ikisi de geçer, her parti kendi lotunu alır', async () => {
    const x = await kur({ adet: 9, adim: 3, statulu: true });
    await basla(x.e, x.lot.id);
    const a = await hatali(x.e, 2, x.lot), b = await hatali(x.e, 3, a.lot);
    await anaIlerler(x, b.lot, 4, true);
    await Promise.all([karar(a.kayit, 'kabul'), karar(b.kayit, 'sartli_kabul')]);
    const lotlar = [await partininLotlari(a.kol), await partininLotlari(b.kol)];
    assert.deepEqual(lotlar.map((l) => l.length), [1, 1]);
    assert.notEqual(lotlar[0]![0]!.lotNo, lotlar[1]![0]!.lotNo);
    assert.deepEqual([await ortam.lotStogu(x, lotlar[0]![0]!), await ortam.lotStogu(x, lotlar[1]![0]!)], ['A/hm1/10/serbest=2', 'A/hm1/10/sartli=3']);
    await defterTutar(x);
  });

  test('kabulden sonra parça şartlıya çevrilir: partinin lotunda sayılır, ürün şartlı girer', async () => {
    const { x, h } = await gec();
    await karar(h.kayit, 'kabul');
    const [t] = await kararTeslimleri(h.kayit);
    await teslim('operator', t!, '2');
    const [lot] = await partininLotlari(h.kol);
    const kisiId = ortam.kisiler.get('yonetici')!;
    await o().vt.tx((db) => kaliteDegistir(db, kisiId, {
      malzemeId: x.hm, konumId: x.ist[1]!.konum, partiId: lot!.parti, statuId: x.statu(10), kaynak: 'serbest', hedef: 'sartli', miktar: 2000n, uretimEmriId: h.kol, aciklama: 'ORN neden' }));
    await basla(h.kol, lot!.id);
    await say(h.kol, 2, lot!.id);
    await bitir(h.kol);
    assert.equal(await stok(x), 'B/hm1/20/sartli=2 C/mm/-/serbest=7');
    await defterTutar(x);
  });

  test('önceden basılmış hatalı lot kartı partinin parçası sanılmaz; partinin lotu işini bulur, kartsız sayım onu kullanır', async () => {
    const { x, h } = await gec();
    await karar(h.kayit, 'kabul');
    await teslim('operator', (await kararTeslimleri(h.kayit))[0]!, '2');
    const [lot] = await partininLotlari(h.kol);
    const isi = async (kod: string) => (await ortam.tamam(ortam.istek<{ refakat: { uretimEmriId: number } }>('yonetici', 'GET', `/stok/kod-coz?kod=${kod}`))).refakat.uretimEmriId;
    assert.deepEqual([await isi(h.hLot!.lotNo), await isi(lot!.lotNo)], [x.e, h.kol]);
    await basla(h.kol, lot!.id);
    await assert.rejects(say(h.kol, 2, h.hLot!.id), /Bu kart üst partinin/);
    assert.equal(await say(h.kol, 2), null);
    assert.equal(await ortam.lotStogu(x, lot!), 'B/hm1/20/serbest=2');
    await defterTutar(x);
  });

  test('partinin kendi lotu varken içindeki hatalı parça kart sorulmadan o lottan ayrılır, üst işin aynı istasyonda duran lotundan değil', async () => {
    const x = await kur({ adet: 9, adim: 3, statulu: true });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = $3 WHERE uretim_emri_id = $1', [x.e, x.ist[0]!.id, x.ist[0]!.makine]);
    await basla(x.e, x.lot.id);
    const h = await hatali(x.e, 3, x.lot);
    await say(x.e, 6, h.lot.id);
    await bitir(x.e);
    await adimiSay({ ...x, ist: [] }, x.e, h.lot, 6, 1);
    await karar(h.kayit, 'kabul');
    const [lot] = await partininLotlari(h.kol);
    await ortam.kaynakYaz(h.kol, x.ist[0]!.makine);
    await basla(h.kol, lot!.id);
    await say(h.kol, 2);
    const ic = await ortam.tamam(hataliIste(h.kol, 1, null));
    const ust = await ekle('SELECT ust_refakat_partisi_id AS id FROM stok_uretim_lotu_soyu WHERE alt_refakat_partisi_id = $1', [ic.karantinaLotu!.id]);
    assert.equal(ust, lot!.id);
    await defterTutar(x);
  });
});
