import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MalKabulKomutu } from '#paylasilan/sozlesme/stok.ts';
import { fasonGkkKarari, girisKontroluUygula, istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { EtkilenenSecim, EtkilenenSoru } from './etkilenen-cevap-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { olcumAyirmasiOrtami } from './olcum-ayirmasi-ortak.test.ts';
import { numuneKarariYansit, numuneTeslimi } from './servis.ts';
import { dilimOzeti, tutanlarTamam } from './tutan-olcum-ortak.test.ts';

// 5563 3b-1b teslim 2: mal kabul, fason dönüşü, lot reddi, numune ve ölçüm ayırması parçayı kendi kaydıyla tutar ve bırakır. Veriler uydurmadır (ORN-).
describe('5563 mal kabul, fason, lot reddi ve numune tutması (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = gecenKararOrtami('stok_tutan_turler');
  const { alindi, basla, dondu, emirAc, fasonFirma, gonder, isEmriNo, istek, kapat, kismiFason, kisi, o, olur, op10, sorulan, statu, tamir, tx, uygunsuzlukAc, yeniFreze, yer } = t;
  const ozet = (hm = yer.hm): Promise<string[]> => dilimOzeti(o(), hm, { statu });
  const tamam = (ne?: string): Promise<void> => tutanlarTamam(o(), ne);
  const yonetici = async (): Promise<number> => (await kisi('yonetici')).id;
  const kalan = async (): Promise<Record<string, number>> => Object.fromEntries((await o().vt.sorgu<{ q: string; m: number }>(
    'SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1', [yer.hm])).map((x) => [x.q, x.m]));
  let sira = 0;
  const kimlik = (): string => `ORN-TT-${String(sira += 1)}`;

  // Aynı lotun iki satırı: kimliği satırdır.
  const gkkGirisi = async (miktarlar: readonly string[]): Promise<{ partiId: number; satirlar: number[] }> => {
    await yeniFreze();
    await fasonFirma();
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [yer.hm]);
    const satirlar: number[] = [];
    let partiId: number | null = null;
    for (const miktar of miktarlar) {
      const govde = { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar, ...(partiId === null ? { parti: { tedarikciPartiNo: kimlik() } } : { partiId }) }] } as unknown as MalKabulKomutu;
      await olur(istek('yonetici', 'POST', '/stok/mal-kabul', govde));
      satirlar.push(await t.ekle('SELECT max(id)::int AS id FROM stok_mal_kabul_satiri', []));
      partiId = await t.ekle('SELECT parti_id AS id FROM stok_mal_kabul_satiri WHERE id = $1', [satirlar.at(-1)]);
    }
    return { partiId: partiId!, satirlar };
  };
  const girisKarari = async (g: { partiId: number }, satir: number, sonuc: 'serbest' | 'sartli' | 'red' | 'iade', miktar: string, kaynak: 'karar_bekliyor' | 'red' = 'karar_bekliyor'): Promise<void> => {
    const kisiId = await yonetici();
    await tx((db) => girisKontroluUygula(db, kisiId, { malKabulSatirId: satir, partiId: g.partiId, kaynak, miktar, sonuc, aciklama: 'ORN' }));
  };

  test('giriş kontrolü: bölünmüş kararda yalnız reddedilen satırın kaydıyla tutulu kalır; ret sonra iade edilir (16)', async () => {
    const g = await gkkGirisi(['40']), satir = g.satirlar[0]!;
    assert.deepEqual(await ozet(), ['karar_bekliyor 40 [mal_kabul:acik]']);
    await tamam('girdi');
    await girisKarari(g, satir, 'serbest', '20');
    await girisKarari(g, satir, 'sartli', '8');
    await tamam('serbest ve şartlı');
    await girisKarari(g, satir, 'red', '12');
    assert.deepEqual(await ozet(), ['red 12 [mal_kabul:acik]', 'sartli 8 [mal_kabul:birakan]']);
    await tamam('red');
    await girisKarari(g, satir, 'iade', '5', 'red');
    assert.deepEqual(await ozet(), ['red 7 [mal_kabul:acik]', 'sartli 8 [mal_kabul:birakan]']);
    await girisKarari(g, satir, 'serbest', '7', 'red');
    assert.deepEqual(await ozet(), ['sartli 8 [mal_kabul:birakan]']);
    await tamam('yeniden kontrol');
  });
  test('aynı lot iki satırla girer: birinin kararı ötekinin tutmasını bırakmaz (16, 27)', async () => {
    const son: string[][] = [];
    for (const arada of [true, false]) {
      const g = await gkkGirisi(['10', '15']), [a, b] = g.satirlar as [number, number];
      if (arada) await tamam('girdi');
      await girisKarari(g, b, 'serbest', '15');
      if (arada) await tamam('ikincisi serbest');
      await girisKarari(g, a, 'red', '10');
      const dilim = await ozet();
      const kayitlar = await o().vt.sorgu<{ kayit: string }>("SELECT t->>'kayit' AS kayit FROM stok_tutan_dilim d, jsonb_array_elements(d.tutanlar) t WHERE d.malzeme_id = $1", [yer.hm]);
      assert.deepEqual(kayitlar, [{ kayit: String(a) }]);
      son.push(dilim);
      await tamam();
    }
    assert.deepEqual(son, [['red 10 [mal_kabul:acik]'], ['red 10 [mal_kabul:acik]']]);
  });

  test('uygunsuzluktan giriş kontrolüne dönen parçayı yine mal kabul satırı tutar (16)', async () => {
    const g = await gkkGirisi(['10']), u = kimlik();
    await uygunsuzlukAc(u, g.partiId, 3, undefined);
    await tamam('uygunsuzluk');
    await girisKarari(g, g.satirlar[0]!, 'serbest', '7');
    await tamam('kontrol');
    await tamir(u);
    assert.deepEqual(await ozet(), [`karar_bekliyor 3 [mal_kabul:acik,uygunsuzluk ${u}:birakan]`]);
    await tamam('kapandı');
    await girisKarari(g, g.satirlar[0]!, 'serbest', '3');
    assert.deepEqual(await kalan(), { serbest: 10 });
    await tamam('ikinci kontrol');
  });
  test('aynı lotun iki satırı: uygunsuzluk ikisinden parça almışken iki kontrol de verilir, kimse tutmaz (16)', async () => {
    const g = await gkkGirisi(['4', '6']), u = kimlik();
    await uygunsuzlukAc(u, g.partiId, 6, undefined);
    await girisKarari(g, g.satirlar[0]!, 'serbest', '4');
    await tamam('ilk kontrol');
    await tamir(u);
    await girisKarari(g, g.satirlar[1]!, 'serbest', '6');
    assert.deepEqual(await kalan(), { serbest: 10 });
    await tamam('ikinci kontrol');
  });

  for (const once of ['uygunsuzluk', 'ret'] as const) test(`aynı lotta uygunsuzluk ve kontrol reddi, önce ${once}: kontrolün bıraktığı ve iade ettiği parça uygunsuzluğunki olmaz (26)`, async () => {
    const g = await gkkGirisi(['5', '4']), u = kimlik(), sirayla = [(): Promise<unknown> => uygunsuzlukAc(u, g.partiId, 2, undefined), (): Promise<unknown> => girisKarari(g, g.satirlar[1]!, 'red', '4')];
    for (const adim of once === 'uygunsuzluk' ? sirayla : [...sirayla].reverse()) await adim();
    await girisKarari(g, g.satirlar[1]!, 'serbest', '3', 'red');
    await tamam('kabul');
    await girisKarari(g, g.satirlar[1]!, 'iade', '1', 'red');
    assert.deepEqual(await ozet(), ['karar_bekliyor 3 [mal_kabul:acik]', `red 2 [mal_kabul:acik,uygunsuzluk ${u}:acik]`]);
    await tamir(u);
    await tamam('uygunsuzluk kapandı');
  });

  test('kayıt başlamadan giren lotun kontrolü: reddedilen parça kaydını o anda alır, bırakılanı kimse tutmaz (26)', async () => {
    const g = await gkkGirisi(['10']);
    await o().sahip.sorgu('ALTER TABLE stok_tutan_olayi DISABLE TRIGGER USER');
    await o().sahip.sorgu("DELETE FROM stok_tutan_olayi o USING stok_hareketi h WHERE h.id = o.hareket_id AND h.malzeme_id = $1", [yer.hm]);
    await o().sahip.sorgu('ALTER TABLE stok_tutan_olayi ENABLE TRIGGER USER');
    await girisKarari(g, g.satirlar[0]!, 'serbest', '6');
    await girisKarari(g, g.satirlar[0]!, 'red', '4');
    assert.deepEqual(await ozet(), ['red 4 [mal_kabul:acik]']);
    await tamam('karar');
  });

  const donen = async (adet: number): Promise<{ e: Emir; kol: number; isEmriId: number }> => {
    await yeniFreze();
    const e = await emirAc(12);
    await op10(e, 12); await alindi(await gonder(e, 12), 12);
    const kol = await kismiFason(e.id, adet, await fasonFirma()), isEmriId = await isEmriNo(kol, 20);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET donus_kontrolu = 'gkk' WHERE id = $1", [isEmriId]);
    return { e, kol, isEmriId };
  };
  const fasonKarari = async (isEmriId: number, sonuc: 'serbest' | 'sartli' | 'red', adet: number): Promise<void> => {
    const kisiId = await yonetici();
    await tx((db) => fasonGkkKarari(db, kisiId, { isEmriId, adet, sonuc, not: null }));
  };
  test('fason dönüşünün giriş kontrolü: iki dönüş aynı kaydı taşır, bırakma yalnız kararın götürdüğü parçayadır (17)', async () => {
    const { kol, isEmriId } = await donen(9);
    await dondu(kol, 4);
    await tamam('ilk dönüş');
    await fasonKarari(isEmriId, 'red', 1);
    await fasonKarari(isEmriId, 'serbest', 3);
    await tamam('ilk karar');
    await dondu(kol, 5);
    await tamam('ikinci dönüş');
    await fasonKarari(isEmriId, 'sartli', 2);
    await fasonKarari(isEmriId, 'serbest', 3);
    await tamam('ikinci karar');
    assert.equal((await kalan())['red'], 1);
    assert.deepEqual((await ozet()).filter((x) => x.includes('red ')), ['20:red 1 [sartli_fason:acik]']);
  });

  test('kontrolsüz dönüşün red payı: firmadayken uygunsuzluğa giren parça kendi kaydıyla döner, dönüş ayrıca tutmaz (17)', async () => {
    const { e, kol, isEmriId } = await donen(6), u = kimlik();
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET donus_kontrolu = NULL WHERE id = $1", [isEmriId]);
    await uygunsuzlukAc(u, e.parti, 2, undefined, (s) => [{ anahtar: s.satirlar.find((x) => x.aciklama.startsWith('YLD'))!.anahtar, miktar: '2' }]);
    await tamam('uygunsuzluk');
    await dondu(kol, 6);
    assert.deepEqual((await ozet()).filter((x) => x.includes('red')).map((x) => x.replace(/^\d+:/, '')), [`red 2 [uygunsuzluk ${u}:acik]`]);
    await tamam('döndü');
    await tamir(u);
    await tamam('kapandı');
  });

  test('kontrol beklerken uygunsuzluğa giren fason parçası bırakılınca dönüş de tutmaz; ötekiler kontrolü bekler (17)', async () => {
    const { e, kol, isEmriId } = await donen(6), u = kimlik();
    await dondu(kol, 6);
    await uygunsuzlukAc(u, e.parti, 2, undefined, (s) => [{ anahtar: s.satirlar.find((x) => x.hal === 'karar_bekliyor')!.anahtar, miktar: '2' }]);
    await tamam('uygunsuzluk');
    await tamir(u);
    assert.deepEqual((await ozet()).map((x) => x.replace(/^\d+:/, '')), ['karar_bekliyor 4 [sartli_fason:acik]']);
    await tamam('kapandı');
    await fasonKarari(isEmriId, 'serbest', 4);
    assert.deepEqual(await ozet(), []);
    await tamam('kontrol');
  });

  test('fason dönüşünün kararı verildikten sonra uygunsuzluktan bırakılan parçayı da dönüş tutmaz (17)', async () => {
    const { e, kol, isEmriId } = await donen(6), u = kimlik();
    await dondu(kol, 6);
    await uygunsuzlukAc(u, e.parti, 2, undefined, (s) => [{ anahtar: s.satirlar.find((x) => x.hal === 'karar_bekliyor')!.anahtar, miktar: '2' }]);
    await fasonKarari(isEmriId, 'serbest', 4);
    await tamir(u);
    assert.deepEqual(await ozet(), []);
    await tamam('kapandı');
  });

  const isiKapat = (id: number): Promise<unknown> => o().sahip.sorgu(`INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())
    ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()`, [id]);
  test('aynı lotta kararı verilemeyen kapanmış iş ve kararı bekleyen açık iş: serbest kalan yalnız kapanmış işindir, bekleyeni kendi işi tutar', async () => {
    // Açık işin parçası daha eskidir: yaş sırasıyla seçilseydi o giderdi.
    const { a: kapanan, b: acik } = await t.ortakLot(), u = kimlik();
    await t.adimaSay(acik, 10, 5, true);
    await t.adimaSay(kapanan, 10, 8, true);
    await uygunsuzlukAc(u, kapanan.parti, undefined, undefined);
    await tamam('uygunsuzluk');
    await isiKapat(kapanan.id);
    await tamir(u);
    await tamam('kapandı');
    const tutan = await o().vt.sorgu<{ q: string; m: number; kayit: string }>(
      `SELECT d.kalite_durumu AS q, d.miktar::float AS m, x->>'kayit' AS kayit FROM stok_tutan_dilim d, jsonb_array_elements(d.tutanlar) x WHERE d.malzeme_id = $1 AND x->>'tur' = 'ilk_parca'`, [yer.hm]);
    assert.deepEqual(tutan, [{ q: 'karar_bekliyor', m: 5, kayit: String(await isEmriNo(acik.id, 10)) }]);
  });

  test('bölünmüş işin partisi kapanınca kararı verilemeyen parçasını parti kendi kaydıyla bırakır', async () => {
    await yeniFreze();
    const e = await emirAc(35, { adimlar: 2 }), u = kimlik();
    const { surum } = (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    const c = await istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 5 }, { adet: 30 }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const parti = { ...e, id: c.govde.altEmirIdleri[0]! };
    await t.adimaBasla(parti, 10);
    await t.adimaSay(parti, 10, 5, true);
    await uygunsuzlukAc(u, e.parti, undefined, undefined);
    for (const id of [e.id, ...c.govde.altEmirIdleri]) await isiKapat(id);
    await tamir(u);
    assert.deepEqual([await kalan(), await ozet()], [{ serbest: 40 }, []]);
    await tamam('kapandı');
  });

  const lotlu = async (): Promise<{ e: Emir; ret: (adet: number, lotNo: string) => Promise<string>; kabul: (adet: number, redler: string[]) => Promise<string> }> => {
    await yeniFreze();
    const e = await emirAc(10);
    await op10(e, 10); await alindi(await gonder(e, 10), 10); await basla(e.id);
    const l = { uretimEmriId: e.id, isEmriId: await isEmriNo(e.id, 20), istasyonId: yer.freze.id, kisiId: await yonetici() };
    return {
      e, ret: (adet, lotNo) => tx((db) => istasyonLotKarari(db, { ...l, adet: String(adet), lotNo, karar: 'ret' })),
      kabul: async (adet, redler) => (await tx((db) => yenidenSunulanLotuKabulEt(db, { ...l, adet: String(adet), lotNo: 'ORN-YENI', redler }))).serbest,
    };
  };
  test('lot reddi: yeniden sunulan lot kabul edilince biter (19)', async () => {
    const { ret, kabul } = await lotlu();
    assert.equal(await ret(6, 'ORN-R1'), '6');
    assert.deepEqual(await ozet(), ['10:red 6 [lot_reddi:acik]']);
    await tamam('ret');
    assert.equal(await kabul(6, ['ORN-R1']), '6');
    assert.deepEqual(await ozet(), []);
    await tamam('kabul');
  });
  test('açık uygunsuzluktaki parçaya lot reddi ve kalkması: uygunsuzluğun tutması kaybolmaz (19)', async () => {
    for (const son of ['acik', 'Hurda', 'Tamir'] as const) {
      const { e, ret, kabul } = await lotlu(), u = kimlik();
      await uygunsuzlukAc(u, e.parti, undefined, undefined);
      assert.equal(await ret(6, 'ORN-R2'), '6', son);
      await tamam(`${son}: ret`);
      if (son === 'Hurda') await kapat(u, 'Hurda');
      if (son === 'Tamir') await tamir(u);
      await tamam(`${son}: kapanış`);
      const serbest = await kabul(6, ['ORN-R2']);
      assert.equal(serbest, son === 'Tamir' ? '6' : '0', son);
      await tamam(`${son}: kabul`);
      const l = (await ozet()).filter((x) => x.startsWith('10:'));
      if (son === 'Tamir') assert.deepEqual(l, []);
      else assert.ok(l.length > 0 && l.every((x) => x.includes(`uygunsuzluk ${u}:${son === 'acik' ? 'acik' : 'birakmayan'}`)), JSON.stringify(l));
    }
  });
  const islenen = (adet: number) => (s: EtkilenenSoru): EtkilenenSecim => [{ anahtar: s.satirlar.find((x) => x.parca.endsWith(' bitmiş'))!.anahtar, miktar: String(adet) }];
  test('iki uygunsuzluktaki parçalar tek lot reddinden kalkınca her biri yalnız kendi uygunsuzluğunda kalır (19)', async () => {
    const { e, ret, kabul } = await lotlu(), a = kimlik(), b = kimlik();
    await uygunsuzlukAc(a, e.parti, 3, undefined, islenen(3));
    await uygunsuzlukAc(b, e.parti, 4, undefined, islenen(4));
    const kirmizi = async (): Promise<string[]> => (await ozet()).filter((x) => x.startsWith('10:red'));
    await ret(6, 'ORN-R3');
    await tamam('ret');
    // Lotta açık kayıt sürerken yalnız kayıttan çekilen 3 parçanın reddi kalkar.
    assert.equal(await kabul(6, ['ORN-R3']), '0');
    assert.deepEqual(await kirmizi(), ['10:red 3 [lot_reddi:acik]', `10:red 3 [lot_reddi:birakan,uygunsuzluk ${a}:acik]`, `10:red 4 [uygunsuzluk ${b}:acik]`]);
    await tamam('kabul');
    await tamir(a); await tamir(b);
    assert.deepEqual(await kirmizi(), ['10:red 3 [lot_reddi:acik]']);
    await tamam('kapandı');
    assert.equal(await kabul(3, ['ORN-R3']), '3');
    await tamam('ikinci kabul');
  });
  test('uygunsuzluk "Yeniden işle" ile kapandıktan sonra lot reddi kalkarsa parçayı kimse tutmaz (19)', async () => {
    const { e, ret, kabul } = await lotlu(), u = kimlik();
    await uygunsuzlukAc(u, e.parti, undefined, undefined);
    await ret(6, 'ORN-R4');
    await kapat(u, 'Yeniden işle', (await sorulan(u)).map((x) => ({ partiId: x.partiId, miktar: x.redMiktar })));
    await tamam('kapandı');
    assert.equal(await kabul(6, ['ORN-R4']), '6');
    await tamam('kabul');
  });
  test('numune reddi parçayı teslimin kaydıyla tutar; uygunsuzluk kapanınca da kalır (20)', async () => {
    const { e } = await lotlu(), kaynakKimligi = kimlik(), kisiId = await yonetici(), u = kimlik(), isEmriId = await isEmriNo(e.id, 10);
    const n = await tx((db) => numuneTeslimi(db, { uretimEmriId: e.id, isEmriId, istasyonId: yer.freze.id, kisiId, adet: 1, kaynakKimligi, hedefIstasyonId: yer.depo.id }));
    assert.ok('teslim' in n, JSON.stringify(n));
    await alindi((await o().vt.tek<{ id: number; surum: number }>('SELECT id::int, surum FROM stok_teslim WHERE id = $1', [n.teslim.id]))!, 1);
    await uygunsuzlukAc(u, e.parti, undefined, undefined);
    assert.deepEqual(await tx((db) => numuneKarariYansit(db, { kaynakKimligi, karar: 'ret', kisiId })), { red: '1' });
    await tamam('ret');
    await tamir(u);
    assert.deepEqual((await ozet()).filter((x) => x.includes('numune')), [`10:red 1 [numune:acik,uygunsuzluk ${u}:birakan]`]);
    await tamam('kapandı');
  });
});

describe('5563 ölçüm ayırmasının tutması (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = olcumAyirmasiOrtami('stok_tutan_olcum');
  const { alindi, basla, bitir, dogru, emirAc, gonder, karar, o, olc, olur, say, statu, uygunsuzluguKapat, yeniFreze, yer } = t;
  const ozet = (): Promise<string[]> => dilimOzeti(o(), yer.hm, { statu });
  const tamam = (ne?: string): Promise<void> => tutanlarTamam(o(), ne);
  const ayrilan = async (adet: number): Promise<{ e: Emir; id: number }> => {
    await yeniFreze();
    const e = await emirAc(20);
    await basla(e.id); await say(e.id, adet);
    const { id } = await dogru(await olc(e, false));
    return { e, id };
  };
  test('sağlam denince biter; redde parçayı uygunsuzluk tutar, ölçüm tutmaz; uygunsuzluk kapanınca açılır (18)', async () => {
    const { e, id } = await ayrilan(8);
    await bitir(e.id);
    assert.deepEqual(await ozet(), ['10:karar_bekliyor 8 [olcum:acik]']);
    await tamam('ayrıldı');
    await olur(karar(id, { karar: 'saglam', adet: 3 }));
    assert.deepEqual(await ozet(), ['10:karar_bekliyor 5 [olcum:acik]']);
    const { ncr } = await olur(karar(id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' }));
    await tamam('hatalı');
    assert.ok(ncr);
    assert.deepEqual(await ozet(), ['10:karar_bekliyor 3 [olcum:acik]', `10:red 2 [olcum:birakan,uygunsuzluk ${ncr.kimlik}:acik]`]);
    await uygunsuzluguKapat(ncr.kimlik);
    assert.deepEqual(await ozet(), ['10:karar_bekliyor 3 [olcum:acik]']);
    await tamam('kapandı');
  });
  test('operasyon sürerken hatalı denen ayrılanı hatalı kaydı tutar; ölçümün tutması sayımla kalkar (18)', async () => {
    const { id } = await ayrilan(8);
    const cevap = await olur(karar(id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' }));
    assert.equal(cevap.ncr, null);
    await tamam('hatalı');
    const l = await ozet();
    assert.ok(l.includes('10:karar_bekliyor 6 [olcum:acik]') && l.filter((x) => x.includes('hatali')).every((x) => !x.includes('olcum')), JSON.stringify(l));
  });
  test('ayırma sürerken sayılan parçayı da ölçüm tutar, sayım azaltılınca da karar verilince de biter (18)', async () => {
    const { e, id } = await ayrilan(4);
    await say(e.id, 3);
    assert.deepEqual(await ozet(), ['10:karar_bekliyor 7 [olcum:acik]']);
    await tamam('sayıldı');
    await olur(karar(id, { karar: 'saglam', adet: 7 }));
    assert.deepEqual(await ozet(), []);
    await tamam('sağlam');
  });
  test('ayrılan parça sonraki istasyona yoldayken ve oradayken sağlam denir (18, 28)', async () => {
    const { e, id } = await ayrilan(6), yolda = await gonder(e, 6, { kaliteDurumu: 'karar_bekliyor' });
    await tamam('yolda');
    await alindi(yolda, 6);
    await tamam('alındı');
    await olur(karar(id, { karar: 'saglam', adet: 6 }));
    assert.deepEqual(await ozet(), []);
    await tamam('sağlam');
  });
});
