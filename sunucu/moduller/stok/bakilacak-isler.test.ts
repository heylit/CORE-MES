import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { bakilacakIslerCevabi, type BakilacakIs, type BakilacakIsNedeni } from '#paylasilan/sozlesme/stok.ts';
import { bakilacakIsler, bakilacakIsleriHesapla, bakilacakIsleriUnut, bakilacakIslerIsi } from './bakilacak-isler.ts';
import { urunSevkiYansit } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { eksiKapanisiNotu } from './kurallar.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// 5515. Veriler uydurmadır. Kabul maddelerinin numarası denemenin adındadır.
const KULLAN = 'Olduğu gibi kullan (müşteri onaylı)';
describe('5515 bakılacak işler (gerçek PostgreSQL)', () => {
  const t = uygunsuzlukKarariOrtami('stok_bakilacak_isler');
  const { ac, adimaBasla, adimaSay, alindi, basla, ekle, emirAc, gonder, ilkParca, isEmriNo, istek, istasyon, kapat, kisi, o, olur, statu, tx, yer, yeniFreze } = t;
  beforeEach(() => { bakilacakIsleriUnut(); });

  // Listenin bir işe ait satırları. Grup boyu sonucu değiştirmez: her okumada tek işlik grupla da hesaplanır.
  const liste = async (emirId: number, neden?: BakilacakIsNedeni): Promise<BakilacakIs[]> => o().vt.okumaTx(async (db) => {
    const hepsi = await bakilacakIsleriHesapla(db);
    assert.deepEqual(await bakilacakIsleriHesapla(db, 1), hepsi, 'grup boyu sonucu değiştirmez');
    return hepsi.filter((s) => s.emirId === emirId && (neden === undefined || s.neden === neden));
  });
  const ozet = (l: readonly BakilacakIs[]) => l.map((s) => [s.neden, s.opNo, s.miktar === null ? null : Number(s.miktar)]);
  const sayacla = async (tablo: string): Promise<number> => (await o().vt.tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${tablo}`))!.n;

  // OP 10 ve OP 20 ayrı istasyonda, malzemesi kendi yerinde: reddedilen parça sonradan sayılan sağlamın yanında durur (5511).
  // Düzeltme kurulmadan önceki hâl eskiAlis ile kurulur: sonraki operasyon sağlamı değil reddedileni almıştır.
  const yanYana = async (): Promise<Emir> => {
    await yeniFreze();
    const ist = await istasyon('talasli'), e = await emirAc(20, { ist, hamYeri: ist, oncekiIstasyondan: true });
    await adimaBasla(e, 10);
    return e;
  };
  const eskiAlis = (e: Emir): Promise<void> => o().sahip.tx(async (db) => {
    await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez');
    const alinan = await db.sorgu(`UPDATE stok_hareketi SET kaynak_kalite_durumu = 'red' WHERE uretim_emri_id = $1 AND kaynak_statu_id = $2 AND kaynak_kalite_durumu = 'serbest'
        AND aciklama ~ (chr(183) || ' OP 20') RETURNING id`, [e.id, statu.get(10)]);
    await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez');
    assert.ok(alinan.length > 0, 'sonraki operasyonun aldığı parça bulunur');
  });
  // Düzeltme kurulmadan önceki hâl (5401): OP 10'da 5 parça karar beklerken son operasyon sayılıp onaylanır, sonra OP 10 reddedilir; ürün serbest kalır.
  const gecmisIs = async (): Promise<{ e: Emir; lot: number }> => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 });
    await basla(e.id);
    await adimaSay(e, 10, 5, true);
    await alindi(await gonder(e, 5, { kaliteDurumu: 'karar_bekliyor' }), 5);
    await adimaBasla(e, 20);
    await adimaSay(e, 20, 5, true);
    await ilkParca(e, 'onay', await isEmriNo(e.id, 20));
    await ilkParca(e, 'ret', await isEmriNo(e.id, 10));
    await serbestSay(e);
    return { e, lot: await ekle('SELECT id::int AS id FROM stok_parti WHERE uretim_emri_id = $1', [e.id]) };
  };
  const serbestSay = (e: Emir) => o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'serbest' WHERE kalite_durumu = 'red' AND parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1)", [e.id]);
  const urunSatiri = async (lot: number, kalite: string) => (await o().vt.tek<{ konumId: number; malzemeId: number; miktar: string }>(
    'SELECT konum_id AS "konumId", malzeme_id AS "malzemeId", miktar::text AS miktar FROM stok_bakiye WHERE parti_id = $1 AND kalite_durumu = $2 AND miktar > 0', [lot, kalite]))!;
  const cikis = async (lot: number, miktar: number, kaliteDurumu: 'serbest' | 'red', neden: 'fire' | 'uretime_sarf', uretimEmriId?: number): Promise<void> => {
    const s = await urunSatiri(lot, kaliteDurumu);
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: s.malzemeId, konumId: s.konumId, partiId: lot, miktar: String(miktar), kaliteDurumu, cikisNedeni: neden, aciklama: 'ORN çıkış', ...(uretimEmriId === undefined ? {} : { uretimEmriId }) }));
  };

  test('kabul 1 (5511): serbest görünen reddedilmiş parça ve ondan düşülen hurda', async () => {
    const a = await yanYana();
    await adimaSay(a, 10, 4, true);
    await ilkParca(a, 'ret', await isEmriNo(a.id, 10));
    assert.deepEqual(await liste(a.id), [], 'reddedilen kırmızı durur, iş temizdir');
    await adimaSay(a, 10, 16);
    await adimaBasla(a, 20);
    await adimaSay(a, 20, 3);
    assert.deepEqual(await liste(a.id), [], 'sonraki operasyon sağlamı alır');
    await eskiAlis(a);
    const [s, ...baska] = await liste(a.id);
    assert.deepEqual([ozet([s!]), baska.length, s!.elde, s!.sevkEdildi], [[['karismis', 10, 3]], 0, true, false]);
    assert.match(s!.emirNo ?? '', /^STOK\.KARAREKSI-/);
    assert.deepEqual(s!.ayrinti, ['OP 10 sonrasında serbest görünen 16, kırmızı 1; üründe kırmızı 0']);

    const b = await yanYana();
    await adimaSay(b, 10, 4, true);
    await ilkParca(b, 'ret', await isEmriNo(b.id, 10));
    await adimaSay(b, 10, 16);
    await adimaBasla(b, 20);
    const op = await kisi('operator');
    await tx(async (db) => { await hurdaSay(db, op, b, 2); });
    assert.deepEqual(await liste(b.id), []);
    await eskiAlis(b);
    assert.deepEqual(ozet(await liste(b.id)), [['hurda', 10, 2]]);
  });
  const hurdaSay = async (db: Db, op: Awaited<ReturnType<typeof kisi>>, e: Emir, adet: number): Promise<void> => {
    const [{ emirSayim, operatorTerminaliyle }, { sayimGovdesi }] = [await import('../uretim-emirleri/disari.ts'), await import('#paylasilan/sozlesme/uretim-emirleri.ts')];
    const [isEmriId, hurdaNedeniId] = [await isEmriNo(e.id, 20), await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'")];
    await operatorTerminaliyle(db, () => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'hurda', adet, hurdaNedeniId }), { ilkParca: 'gerekmez', isEmriId }));
  };

  test('kabul 1 (5401): bekleyen parçası reddedilmiş, kararı erken ve takılı işler', async () => {
    const kur = async (op20Bekler: boolean): Promise<Emir> => {
      await yeniFreze();
      const e = await emirAc(20);
      await basla(e.id);
      await adimaSay(e, 10, 4, true);
      await alindi(await gonder(e, 4, { kaliteDurumu: 'karar_bekliyor' }), 4);
      await adimaBasla(e, 20);
      await adimaSay(e, 20, 3, op20Bekler);
      return e;
    };
    const a = await kur(true);
    await ilkParca(a, 'ret', await isEmriNo(a.id, 10));
    const [k] = await liste(a.id);
    assert.deepEqual([ozet([k!]), k!.ayrinti], [[['kararda', 20, 3]], ['OP 10 reddedildi: 4 adet']], 'bakılacak operasyon kararı bekleyendir');
    await ilkParca(a, 'ret', await isEmriNo(a.id, 20));
    assert.deepEqual(await liste(a.id), [], 'o da reddedilince satır düşer');

    const b = await kur(false);
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'serbest' WHERE statu_id = $1 AND malzeme_id = $2 AND kalite_durumu = 'karar_bekliyor'", [statu.get(20), yer.hm]);
    const [r] = await liste(b.id);
    assert.deepEqual([ozet([r!]), r!.ayrinti[0]], [[['erken', 10, 3]], '4 karar bekliyor, 0 sağlam sayılmış']);
    await ilkParca(b, 'onay', await isEmriNo(b.id, 10));
    assert.deepEqual(await liste(b.id, 'erken'), []);

    const c = await kur(false);
    const [u] = await liste(c.id);
    assert.deepEqual([ozet([u!]), u!.elde, u!.ayrinti.length], [[['takili', 20, 3]], true, 2]);
  });

  // Kararı verilmiş parça, işlenmiş olduğu hâlde karar bekler kalır.
  const takilsin = async (e: Emir, opNo: number, miktar: number): Promise<void> => {
    const kisiId = (await kisi('yonetici')).id, statuId = statu.get(opNo)!;
    const { konumId, partiId } = (await o().vt.tek<{ konumId: number; partiId: number }>(
      "SELECT konum_id::int AS \"konumId\", parti_id::int AS \"partiId\" FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = 'serbest' AND miktar >= $3", [yer.hm, statuId, miktar]))!;
    await tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'transfer', aciklama: 'ORN', malzemeId: yer.hm, partiId, partiSecimi: 'kisi', miktar: String(miktar), kisiId, uretimEmriId: e.id,
        kaynakKonumId: konumId, kaynakStatuId: statuId, kaynakKaliteDurumu: 'serbest', hedefKonumId: konumId, hedefStatuId: statuId, hedefKaliteDurumu: 'karar_bekliyor' }));
      for (const [kaliteDurumu, yon] of [['serbest', -1000n], ['karar_bekliyor', 1000n]] as const) await bakiyeDegistir(db, { malzemeId: yer.hm, konumId, partiId, statuId, kaliteDurumu, fark: BigInt(miktar) * yon });
    });
  };
  const takili = async (e: Emir) => (await liste(e.id)).map((s) => [s.neden, s.opNo, Number(s.miktar), s.ayrinti.at(-1)!.replace(/, lot.*/, '')]);

  test('5649: takılı parçanın adedi parça cinsindendir; azaltılıp yeniden sayılan bir kez sayılır, geri dönen parça önceki operasyonundadır', async () => {
    await yeniFreze();
    // Parça başına 2 birim malzeme.
    const ist = await istasyon('talasli'), e = await emirAc(20, { ist, hamYeri: ist, birim: '2', oncekiIstasyondan: true });
    await adimaBasla(e, 10);
    await adimaSay(e, 10, 9);
    await adimaBasla(e, 20);
    for (const adet of [6, -4, 5, -3, 3]) await adimaSay(e, 20, adet);
    assert.deepEqual(await liste(e.id), []);
    await takilsin(e, 20, 6);
    assert.deepEqual(await takili(e), [['takili', 20, 3, 'Üretimde, OP 20 sonrası: 3 adet karar bekliyor']]);
    await takilsin(e, 10, 2);
    assert.deepEqual(await takili(e), [['takili', 10, 1, 'Üretimde, OP 10 sonrası: 1 adet karar bekliyor'], ['takili', 20, 3, 'Üretimde, OP 20 sonrası: 3 adet karar bekliyor']]);
  });

  test('5649: hatalı ayrılıp kabul edilen parça kendi adediyle, işlendiği operasyonda yazılır', async () => {
    await yeniFreze();
    const ist = { ...yer.freze, makine: await t.makineEkle(yer.freze.id) }, e = await emirAc(20, { ist, hamYeri: ist });
    await adimaBasla(e, 10);
    await adimaSay(e, 10, 9);
    await adimaBasla(e, 20);
    const makine = await ekle('SELECT makine_id::int AS id FROM uretim_emirleri_is_emri WHERE id = $1', [await isEmriNo(e.id, 20)]);
    await adimaSay(e, 20, 2);
    await t.olc(e, true, { op: 20, makine });
    await adimaSay(e, 20, 3);
    // Ölçüm sınır dışı çıkar: son 3 parça hatalı bulunur, sayımdan düşer; kabul edilince hatalı parçanın emrinde yeniden sayılır.
    const { id } = await t.dogru(await t.olc(e, false, { op: 20, makine }));
    await olur(t.karar(id, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN' }));
    await t.olc(e, true, { op: 20, makine });
    const k = (await o().vt.tek<{ kayit: number; kol: number }>('SELECT id::int AS kayit, hedef_emir_id::int AS kol FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [e.id]))!;
    assert.deepEqual(await takili(e), [], '5654: kararı verilmemiş parça takılı değildir');
    await t.hataliKarari(k, 'kabul');
    await takilsin({ ...e, id: k.kol }, 20, 3);
    assert.deepEqual((await takili(e)).filter((s) => s[1] !== 10), [['takili', 20, 3, 'Üretimde, OP 20 sonrası: 3 adet karar bekliyor']]);
  });

  test('kabul 1, 4 (5401): sevk edilen, başka işte kullanılan ve rafta duran tek satırdadır; adet lotun değil hesabın adedidir', async () => {
    const { e, lot } = await gecmisIs(), diger = await emirAc(5);
    const firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) SELECT 'ORN müşteri', 'musteri', min(id) FROM kisi RETURNING id"), kisiId = (await kisi('yonetici')).id;
    const sevk = (onceki: 'planlandi' | 'yolda', yeni: 'yolda' | 'tamamlandi') =>
      tx((db) => urunSevkiYansit(db, { satirlar: [{ isId: 889_001, uretimEmriId: e.id, adet: '2', firmaId: firma }], onceki, yeni, kisiId }));
    await sevk('planlandi', 'yolda');
    assert.match((await liste(e.id))[0]!.ayrinti.join('\n'), /Sevk için yolda: 2 adet/);
    await sevk('yolda', 'tamamlandi');
    await cikis(lot, 1, 'serbest', 'uretime_sarf', diger.id);
    const [s, ...baska] = await liste(e.id);
    assert.deepEqual([ozet([s!]), baska.length, s!.sevkEdildi, s!.elde], [[['gecmis', 10, 5]], 0, true, true]);
    const [no, digerNo] = [await t.lotNo(lot), await t.emirNo(diger.id)];
    assert.equal(s!.ayrinti[0], '5 ret, 0 sağlam sayılmış');
    assert.ok(s!.ayrinti.includes(`Başka işte kullanıldı: 1 adet, lot ${no}, ${digerNo}`), s!.ayrinti.join('\n'));
    assert.match(s!.ayrinti.join('\n'), new RegExp(`Sevk edildi: 2 adet, lot ${no}, son sevk \\d\\d\\.\\d\\d\\.\\d{4}`));
    assert.match(s!.ayrinti.join('\n'), new RegExp(`Ürün: 2 adet serbest, lot ${no}`));
    await ac('orn-sevk', lot);
    assert.deepEqual((await liste(e.id)).map((x) => [Number(x.miktar), x.sevkEdildi]), [[3, true]], 'uygunsuzluk raftakini tutar; sevk edilen kalır');
  });

  test('kabul 4 (5401): uygunsuzluk ve hurda satırı düşürür, hurdanın geri alınması döndürür', async () => {
    const { e, lot } = await gecmisIs();
    assert.deepEqual(ozet(await liste(e.id)), [['gecmis', 10, 5]]);
    await ac('orn-hurda', lot);
    assert.deepEqual(await liste(e.id), []);
    await cikis(lot, 5, 'red', 'fire');
    assert.deepEqual(await liste(e.id), [], 'hurdaya çıkan iş geri gelmez');
    const h = await ekle("SELECT max(id)::int AS id FROM stok_hareketi WHERE parti_id = $1 AND tur = 'cikis' AND cikis_nedeni = 'fire'", [lot]);
    await olur(istek('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, { aciklama: 'ORN geri alma' }));
    assert.deepEqual(await liste(e.id), [], 'geri dönen parça kırmızıdır');
    await serbestSay(e);
    assert.deepEqual(ozet(await liste(e.id)), [['gecmis', 10, 5]], 'geri alınan hurda artık tutulan sayılmaz');
  });

  test('kabul 4 (5401): "olduğu gibi kullan" kararı kapsadığı adet kadar düşürür', async () => {
    const { e, lot } = await gecmisIs();
    await ac('orn-kullan', lot, 2);
    assert.deepEqual(ozet(await liste(e.id)), [['gecmis', 10, 3]]);
    await kapat('orn-kullan', KULLAN, [{ partiId: lot, miktar: '2' }]);
    assert.deepEqual(ozet(await liste(e.id)), [['gecmis', 10, 3]], 'bırakılan 2 geri gelmez, kalan 3 düşmez');
  });

  test('kabul 1, 4 (5504): alış lotunun uygunsuzluğu üretim lotuna işlememiş; lotun kendi kararı satırı düşürür', async () => {
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
    try {
      await yeniFreze();
      const e = await emirAc(20), raf = await ekle("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'ORN-RAF', 'ORN raf', 'depo_zemini' FROM stok_depo RETURNING id");
      await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: '20', konumId: raf }] }));
      const alis = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
      const g = await olur(istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: yer.hm, miktar: '20', statuId: null, partiId: alis, kaynak: { konumId: raf }, hedef: { istasyonId: e.ist.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
      await olur(istek('alan', 'POST', `/stok/teslimler/${String(g.teslim.id)}/teslim-al`, { surum: g.teslim.surum, alinan: '20' }));
      const uretim = await ekle('SELECT parti_id::int AS id FROM stok_teslim WHERE id = $1', [g.teslim.id]);
      assert.deepEqual(await liste(e.id), []);
      const kod = (await o().vt.tek<{ k: string }>("SELECT onek || lpad(sira_no::text, 5, '0') AS k FROM malzeme_katalog_karti WHERE no = $1", [yer.hm]))!.k;
      // Düzeltme kurulmadan önceki hâl: kayıt yazılırken lottan doğan üretim lotu aranmamıştı, parça serbest kaldı.
      await t.yaz('orn-alis', { lot: await t.lotNo(alis), emir: '', parcaNo: kod });
      assert.deepEqual(await liste(e.id), [], 'alış lotunun kaydı üretim lotunu da ayırır');
      await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'serbest' WHERE parti_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [uretim]);
      const [s] = await liste(e.id);
      assert.deepEqual([ozet([s!]), s!.birim, s!.elde], [[['alis-lotu', null, 20]], 'adet', true]);
      assert.deepEqual(s!.ayrinti, [`Üretim lotu ${await t.lotNo(uretim)}`, `Alış lotu ${await t.lotNo(alis)}, uygunsuzluk orn-alis`]);
      await t.yaz('orn-uretim', { lot: await t.lotNo(uretim), emir: '', parcaNo: kod });
      assert.deepEqual(await liste(e.id), [], 'üretim lotunun kendi uygunsuzluğu parçayı ayırır');
      await kapat('orn-uretim', KULLAN, (await t.sorulan('orn-uretim')).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })));
      assert.deepEqual(await liste(e.id), [], 'kalite bıraktıysa bakılacak iş değildir');
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'stok.uretim-lotu-akisi'"); }
  });

  test('kabul 1, 4 (5509): ürüne girmeyen parça; satır yanlış yazılan partinindir, sonraki sayım düşürür', async () => {
    await yeniFreze();
    const e = await emirAc(20), konumId = yer.freze.konum, malzemeId = yer.hm, kisiId = (await kisi('yonetici')).id;
    const yanlis = (partiId: number | null, uretimEmriId: number, miktar: number, aciklama = 'ORN') => tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'transfer', aciklama, malzemeId, partiId, partiSecimi: partiId === null ? null : 'kisi', miktar: String(miktar), kisiId, uretimEmriId,
        kaynakKonumId: konumId, kaynakStatuId: statu.get(20)!, kaynakKaliteDurumu: 'serbest', hedefKonumId: konumId, hedefStatuId: null, hedefKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { malzemeId, konumId, partiId, statuId: statu.get(20)!, kaliteDurumu: 'serbest', fark: BigInt(miktar) * -1000n });
      await bakiyeDegistir(db, { malzemeId, konumId, partiId, statuId: null, kaliteDurumu: 'serbest', fark: BigInt(miktar) * 1000n });
    });
    await yanlis(null, e.id, 30);
    const [s] = await liste(e.id);
    assert.deepEqual([s!.neden, s!.miktar, s!.ayrinti.at(-1)], ['girmeyen', null, `İstasyonda (IST-${String(yer.freze.id)}) 30 ham malzeme gibi duruyor`]);
    // Aynı gözde başka işin malzemesi (kendi partisiyle) durur; bu işin yanlış satırı boşalınca iş düşer.
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar: '20', konumId }] }));
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId, konumId, miktar: '30', partiId: null, cikisNedeni: 'diger', aciklama: 'ORN düzeltme' }));
    assert.deepEqual(await liste(e.id), []);

    const b = await emirAc(20);
    // Açıklamadaki uzun sayı operasyon numarası değildir; bütün gecenin hesabını düşürmez.
    await yanlis(null, b.id, 10, 'ORN · OP 99999999999');
    assert.deepEqual((await liste(b.id)).map((x) => x.neden), ['girmeyen']);
    await tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'sayim_eksik', aciklama: 'ORN sayım', malzemeId, miktar: '4', kisiId, kaynakKonumId: konumId, kaynakKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { malzemeId, konumId, partiId: null, statuId: null, kaliteDurumu: 'serbest', fark: -4000n });
    });
    assert.deepEqual(await liste(b.id), [], 'onaylanmış sayım sonrasında satır kalmaz');
  });

  test('5577: eksik alınan teslimde yerinde kalan malzeme işe yazılmış; doğru kapanış ve sonradan sayılan yer listelenmez', async () => {
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
    try {
      await yeniFreze();
      const raf = await ekle("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'ORN-RAF2', 'ORN raf', 'depo_zemini' FROM stok_depo RETURNING id");
      const malzemeId = yer.hm, kisiId = (await kisi('yonetici')).id;
      const ver = async (e: Emir, miktar: number, alinan: number, partiId: number, donus = false): Promise<{ parti: number; no: string }> => {
        const [kaynakKonumId, hedefKonumId] = donus ? [e.ist.konum, raf] : [raf, e.ist.konum];
        const g = await gonder(e, miktar, { statuId: null, partiId, kaynak: { konumId: kaynakKonumId }, hedef: { konumId: hedefKonumId } });
        await alindi(g, alinan);
        return (await o().vt.tek<{ parti: number; no: string }>('SELECT parti_id::int AS parti, no FROM stok_teslim WHERE id = $1', [g.id]))!;
      };
      // Düzeltme (5576) kurulmadan önceki hâl: teslimin yerinde kalan parçası işin eksisine yazılır.
      const eskiKapanis = (e: Emir, t: { parti: number; no: string }, miktar: number) => tx(async (db) => {
        const ortak = { malzemeId, partiId: t.parti, kaliteDurumu: 'serbest' as const, statuId: null };
        await hareketYaz(db, hareket({ tur: 'transfer', aciklama: eksiKapanisiNotu(t.no, null), malzemeId, partiId: t.parti, partiSecimi: 'kisi', miktar: String(miktar), kisiId, uretimEmriId: e.id,
          kaynakKonumId: raf, kaynakStatuId: null, kaynakKaliteDurumu: 'serbest', hedefKonumId: e.ist.konum, hedefStatuId: null, hedefKaliteDurumu: 'serbest' }));
        await bakiyeDegistir(db, { ...ortak, konumId: raf, fark: BigInt(miktar) * -1000n });
        await bakiyeDegistir(db, { ...ortak, konumId: e.ist.konum, fark: BigInt(miktar) * 1000n });
      });
      const lotNo = async (parti: number) => (await o().vt.tek<{ n: string }>('SELECT r.lot_no AS n FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE p.id = $1', [parti]))!.n;
      const a = await emirAc(20, { hamYeri: { id: 0, konum: raf, makine: 0 } }), b = await emirAc(20, { parti: a.parti }), c = await emirAc(20, { parti: a.parti });
      for (const e of [a, b, c]) await basla(e.id);

      await adimaSay(a, 10, 5);
      const t1 = await ver(a, 4, 1, a.parti);
      assert.deepEqual(await liste(a.id), [], 'bugünkü eksik alma kalanı yerinde bırakır');
      await eskiKapanis(a, t1, 2);
      const [s] = await liste(a.id);
      assert.deepEqual([ozet([s!]), s!.once, s!.birim, s!.malzemeId], [[['eksik-teslim', null, 2]], false, 'adet', malzemeId]);
      assert.deepEqual(s!.ayrinti, [`Lot ${await lotNo(t1.parti)}, malzemenin durduğu yer ORN-RAF2 (stokta 1 görünüyor), gittiği sanılan yer IST-${String(a.ist.id)}`, `Teslim ${t1.no}`]);

      // Rafa geri dönen parçanın eksiyi kapatması doğrudur; dönenden fazlası çekildiyse fark bilinmez.
      const t2 = await ver(b, 5, 5, a.parti);
      await ver(b, 5, 5, t2.parti, true);
      await adimaSay(b, 10, 2);
      const t3 = await ver(b, 5, 1, t2.parti);
      assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1 AND kaynak_konum_id = $2 AND aciklama LIKE '%eksiyi kapattı%'", [b.id, raf]))!.n, 1, 'dönenle kapandı');
      assert.deepEqual(await liste(b.id), []);
      await eskiKapanis(b, t3, 3);
      assert.deepEqual(await liste(b.id), [], 'dönen 5 parça çekilen 5 parçaya yetiyor');
      await eskiKapanis(b, t3, 1);
      await tx(async (db) => {
        // Sonradan dönen 2 parça önceki düşümü açıklamaz.
        const ortak = { malzemeId, partiId: t3.parti, kaliteDurumu: 'serbest' as const, statuId: null };
        await hareketYaz(db, hareket({ tur: 'transfer', aciklama: 'ORN dönüş', malzemeId, partiId: t3.parti, partiSecimi: 'kisi', miktar: '2', kisiId, uretimEmriId: b.id, kaynakKonumId: b.ist.konum, kaynakKaliteDurumu: 'serbest', hedefKonumId: raf, hedefKaliteDurumu: 'serbest' }));
        await bakiyeDegistir(db, { ...ortak, konumId: b.ist.konum, fark: -2000n });
        await bakiyeDegistir(db, { ...ortak, konumId: raf, fark: 2000n });
      });
      const [bilinmez] = await liste(b.id);
      assert.deepEqual([bilinmez!.neden, bilinmez!.miktar, bilinmez!.ayrinti.at(-1)], ['eksik-teslim', null, 'Bu lot oraya sonradan geri de dönmüş: fark kendiliğinden yazılmaz, yerinde sayılır']);

      // Kapanış geri alındıysa düşüm de geri alınmıştır.
      await adimaSay(c, 10, 5);
      const t4 = await ver(c, 4, 1, a.parti);
      await eskiKapanis(c, t4, 1);
      assert.deepEqual(ozet(await liste(c.id)), [['eksik-teslim', null, 1]]);
      const yazilan = (await o().vt.tek<{ id: number }>("SELECT max(id)::int AS id FROM stok_hareketi WHERE uretim_emri_id = $1 AND kaynak_konum_id = $2 AND aciklama LIKE '%eksiyi kapattı%'", [c.id, raf]))!.id;
      await tx(async (db) => {
        await hareketYaz(db, hareket({ tur: 'geri_alma', aciklama: 'ORN geri alma', malzemeId, partiId: t4.parti, partiSecimi: 'kisi', miktar: '1', kisiId, geriAlinanId: yazilan,
          kaynakKonumId: c.ist.konum, kaynakKaliteDurumu: 'serbest', hedefKonumId: raf, hedefKaliteDurumu: 'serbest' }));
        const ortak = { malzemeId, partiId: t4.parti, kaliteDurumu: 'serbest' as const, statuId: null };
        await bakiyeDegistir(db, { ...ortak, konumId: c.ist.konum, fark: -1000n });
        await bakiyeDegistir(db, { ...ortak, konumId: raf, fark: 1000n });
      });
      assert.deepEqual(await liste(c.id), []);

      await tx(async (db) => {
        await hareketYaz(db, hareket({ tur: 'sayim_fazla', aciklama: 'ORN sayım', malzemeId, miktar: '2', kisiId, hedefKonumId: raf, hedefKaliteDurumu: 'serbest' }));
        await bakiyeDegistir(db, { malzemeId, konumId: raf, partiId: null, statuId: null, kaliteDurumu: 'serbest', fark: 2000n });
      });
      assert.deepEqual([await liste(a.id), await liste(b.id)], [[], []], 'yer sayılınca satır kalmaz');
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'stok.uretim-lotu-akisi'"); }
  });

  test('5577: geri dönen malzeme yerinde dururken işin eksisi kapanmamış; teslim gelmeden, eksi kapanınca ve yer sayılınca listelenmez', async () => {
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
    try {
      await yeniFreze();
      const raf = await ekle("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'ORN-RAF3', 'ORN raf', 'depo_zemini' FROM stok_depo RETURNING id");
      const malzemeId = yer.hm, kisiId = (await kisi('yonetici')).id;
      const lotlu = async (konumId: number) => (await o().vt.tek<{ p: number; n: string }>(
        `SELECT b.parti_id::int AS p, r.lot_no AS n FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
          WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.miktar > 0 AND r.lot_no IS NOT NULL ORDER BY p.id DESC LIMIT 1`, [malzemeId, konumId]))!;
      // Düzeltme (5586) kurulmadan önceki hâl: alınan parça işin eksisini kapatır, dönen lot yerinde kalır.
      const tasi = (e: Emir, miktar: number, partiId: number, aciklama: string) => tx(async (db) => {
        await hareketYaz(db, hareket({ tur: 'transfer', aciklama, malzemeId, partiId, partiSecimi: 'kisi', miktar: String(miktar), kisiId, uretimEmriId: e.id, kaynakKonumId: raf, kaynakKaliteDurumu: 'serbest', hedefKonumId: e.ist.konum, hedefKaliteDurumu: 'serbest' }));
        await bakiyeDegistir(db, { malzemeId, partiId, kaliteDurumu: 'serbest', statuId: null, konumId: raf, fark: BigInt(miktar) * -1000n });
        await bakiyeDegistir(db, { malzemeId, partiId, kaliteDurumu: 'serbest', statuId: null, konumId: e.ist.konum, fark: BigInt(miktar) * 1000n });
      });
      const e = await emirAc(20, { hamYeri: { id: 0, konum: raf, makine: 0 } });
      await basla(e.id);
      const git = async (miktar: number, partiId: number, [k, h]: readonly [number, number]) => alindi(await gonder(e, miktar, { statuId: null, partiId, kaynak: { konumId: k }, hedef: { konumId: h } }), miktar);
      await git(5, e.parti, [raf, e.ist.konum]);
      await git(5, (await lotlu(e.ist.konum)).p, [e.ist.konum, raf]);
      await adimaSay(e, 10, 4);
      assert.deepEqual(await liste(e.id), [], 'eksi yeni teslimi bekliyor');
      await tasi(e, 1, e.parti, 'Teslim ORN-TS-9');
      const lot = await lotlu(raf), [s] = await liste(e.id);
      assert.deepEqual([ozet([s!]), s!.once, s!.birim, s!.malzemeId], [[['donen-malzeme', null, 4]], false, 'adet', malzemeId]);
      assert.deepEqual(s!.ayrinti, [`Dönen lot ${lot.n}, durduğu yer ORN-RAF3 (stokta 5 görünüyor), eksinin olduğu yer IST-${String(e.ist.id)}`, 'Teslim ORN-TS-9', 'Fark yazılandan büyük olabilir; iki yer sayılınca kesinleşir']);
      // Teslimden sonra açılan eksi sayılmaz; öncekinden fazlası yazılmaz.
      await adimaSay(e, 10, 3);
      assert.deepEqual(ozet(await liste(e.id)), [['donen-malzeme', null, 4]]);
      await tx(async (db) => {
        await hareketYaz(db, hareket({ tur: 'sayim_fazla', aciklama: 'ORN sayım', malzemeId, miktar: '2', kisiId, hedefKonumId: raf, hedefKaliteDurumu: 'serbest' }));
        await bakiyeDegistir(db, { malzemeId, konumId: raf, partiId: null, statuId: null, kaliteDurumu: 'serbest', fark: 2000n });
      });
      assert.deepEqual(await liste(e.id), [], 'yer sayılınca satır kalmaz');
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'stok.uretim-lotu-akisi'"); }
  });

  test('kabul 2: ayrılan kolun kararı ana işin satırındadır', async () => {
    await yeniFreze();
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-ilk-parca-bitirme', '"gec"', min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
    const e = await emirAc(20);
    await t.op10(e, 20);
    await alindi(await gonder(e, 20), 20);
    const kol = await t.kolAyir(e.id, 8), k = { ...e, id: kol };
    await basla(kol);
    await adimaSay(k, 20, 3, true);
    await t.bitir(kol);
    assert.deepEqual([(await liste(kol)).length, ozet(await liste(e.id, 'takili')), (await liste(e.id, 'takili'))[0]?.ayrinti], [0, [['takili', 20, 3]], [`${await t.emirNo(kol)} ana işe katıldı, kararı yazılamıyor`]]);
  });

  test('kabul 3, 5, 6: hesaplanmamış, güncel ve eski liste ayrı söylenir; hesap kayıt yazmaz, iki yetki aynı cevabı alır', async () => {
    const oku = async (kim: string) => istek('yonetici' === kim ? 'yonetici' : kim, 'GET', '/stok/bakilacak-isler');
    const { e } = await gecmisIs();
    assert.deepEqual(bakilacakIslerCevabi.parse((await oku('yonetici')).govde), { zaman: null, guncel: false, satirSayisi: 0, satirlar: [] });
    const once = [await sayacla('stok_hareketi'), await sayacla('stok_bakiye'), await sayacla('denetim_kaydi')];
    await bakilacakIslerIsi(o().vt);
    assert.deepEqual([await sayacla('stok_hareketi'), await sayacla('stok_bakiye'), await sayacla('denetim_kaydi')], once);
    const c = bakilacakIslerCevabi.parse((await oku('yonetici')).govde);
    assert.deepEqual([c.guncel, c.zaman !== null, c.satirSayisi, c.satirlar.filter((s) => s.emirId === e.id).length], [true, true, c.satirlar.length, 1]);

    // Ertesi gece hesap düşer: eski liste zamanıyla kalır, güncel değildir.
    const bozuk = { okumaTx: async <T>(): Promise<T> => { throw new Error('ORN okuma sınırı'); } };
    await assert.rejects(bakilacakIslerIsi(bozuk as never));
    const eski = await o().vt.okumaTx((db) => bakilacakIsler(db, 2 - 24));
    assert.deepEqual([eski.guncel, eski.zaman, eski.satirSayisi], [false, c.zaman, c.satirSayisi]);

    for (const [rol, islem] of [['depo', 'stok.eksi-onayla'], ['operator', 'kalite-merkezi.oku']] as const) {
      await o().sahip.sorgu('DELETE FROM rol_islemi WHERE islem = ANY($2::text[]) AND rol_id = (SELECT id FROM rol WHERE kod = $1)', [rol, ['stok.eksi-onayla', 'kalite-merkezi.oku']]);
      assert.equal((await oku(rol)).durum, 403, rol);
      await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, $2 FROM rol WHERE kod = $1', [rol, islem]);
      assert.deepEqual((await oku(rol)).govde, (await oku('yonetici')).govde, rol);
    }
    assert.equal((await istek('operator', 'GET', '/stok/defter-farklari')).durum, 403, 'kalite yetkisi Defter farkları\'nı açmaz');
  });
});
