import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { ARAYA, type RotaAdimi, rotaUygulaOrtami, SURE } from './rota-uygula-ortak.test.ts';
import { parcaRevizyonuCozucusu } from './disari.ts';
import { rotasiUygulananIsinIstekleri } from './servis/artan-istegi.ts';
import { artanlarinYeri } from './servis/beklenen-hal.ts';
import { ihtiyacaVerilen } from './servis/verilen.ts';
import { emirBaslat, emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';

// 5546: numaralı lot, yalnız parçasının hâlini bekleyen işe verilir. Rota güncellenip sonraki adım sayılınca lotun doğduğu revizyon eski
// kalır, parçanın hâli yeni revizyondadır; yalnız revizyona bakan verme parçayı ilerletemeyecek işe bağlardı. Veriler uydurmadır.
describe('numaralı lot yalnız hâlini bekleyen işe verilir (5546)', { timeout: 280_000 }, () => {
  const t = rotaUygulaOrtami(hataliElleOrtami('lot5546'));
  before(async () => { await t.lotAkisiAc(t.yonetici()); });
  let n = 0;
  const lotluIs = async (): Promise<{ k: Dizi; lot: number }> => {
    n += 1;
    const k = await t.kur({ stok: '45' });
    const lot = (await t.o().sahip.tek<{ id: number }>('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 1, $2, $3, $4, 9) RETURNING id', [k.id, k.ham, t.yonetici(), `ORN-UL-${String(n)}`]))!.id;
    const parti = (await t.o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id, uretim_emri_id, refakat_partisi_id) VALUES ($1, $4, $5, $2, $3) RETURNING id::int", [k.ham, k.id, lot, `ORN-UL-${String(n)}`, t.yonetici()]))!.id;
    await t.o().sahip.sorgu('UPDATE stok_bakiye SET parti_id = $2 WHERE malzeme_id = $1', [k.ham, parti]);
    return { k, lot };
  };
  const lotaSay = async (e: number, lot: number, adet: number, op?: number): Promise<void> => {
    const ie = op === undefined ? undefined : (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!.id;
    await t.makineVer(e);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), e, undefined, undefined, ie, { refakatPartisiId: lot, gerekce: null }));
    const yaz = (a: number) => t.yolla((db) => emirSayim(db, t.kim('operator'), e, { tur: 'saglam', adet: a, refakatPartisiId: lot }, ie === undefined ? undefined : { isEmriId: ie }));
    await yaz(1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay'));
    if (adet > 1) await yaz(adet - 1);
    await t.bitir(e);
  };

  const cizim = async (e: number): Promise<void> => {
    const kisi = t.yonetici(); const ozet = randomBytes(32).toString('hex'); const q = t.o().sahip;
    const belge = (await q.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [kisi]))!.id;
    await q.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", [ozet, kisi]);
    const c = (await q.tek<{ id: number }>("INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, yukleyen_id) VALUES ($1, 1, $2, 'pdf', $3) RETURNING id", [belge, ozet, kisi]))!.id;
    await q.sorgu("UPDATE uretim_emri SET parca_revizyon_kodu = 'ORN-A', parca_cizim_belge_id = $2, parca_cizim_revizyon_id = $3 WHERE id = $1", [e, belge, c]);
  };
  const kapa = async (id: number): Promise<void> => {
    await t.o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await t.o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL, saglam_adet = NULL WHERE id = $1", [id]);
    await t.o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  };
  const revizyonla = async (lot: number, e: number): Promise<void> => {
    await t.o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
    await t.o().sahip.sorgu("UPDATE stok_refakat_partisi SET mamul_revizyonu = 'ORN-A', rota_revizyonu_id = (SELECT kaynak_rota_revizyonu_id FROM uretim_emri WHERE id = $2) WHERE id = $1", [lot, e]);
    await t.o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
  };
  // Kaynak iş eski rotayla açılır ve OP 10'u sayar; hedef iş aynı eski rotayladır. Kaynak iş kapanınca lotu artar.
  const artanLot = async (g: { guncel: boolean; ikinciAdim: boolean }) => {
    const { k, lot } = await lotluIs();
    await revizyonla(lot, k.id);
    const hedef = await t.ikinciEmir(k);
    await lotaSay(k.id, lot, 9);
    if (g.guncel) await t.guncelle(k, SURE);
    if (g.ikinciAdim) await lotaSay(k.id, lot, 9);
    await cizim(k.id); await cizim(hedef.id);
    await kapa(k.id);
    return { k, lot, hedef };
  };
  const durum = async (ham: number) => ({
    haller: await t.haller(ham), lotlar: await t.o().sahip.sorgu('SELECT id, uretim_emri_id, lot_no FROM stok_refakat_partisi WHERE malzeme_id = $1 ORDER BY id', [ham]),
    ayrilan: await t.o().sahip.sorgu('SELECT statu_id, uretim_emri_id, miktar FROM stok_rezerve WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY 1, 2', [ham]),
  });

  for (const [ad, guncel] of [['rotası değişmemiş', false], ['rotası sonradan güncellenmiş', true]] as const) test(`${ad} işin ilk adımdan çıkan lotu, o parçayı bekleyen işe verilir`, async () => {
    const { lot, hedef } = await artanLot({ guncel, ikinciAdim: false });
    const c = await t.istek<{ sonOpNo: number }>('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot)}/emre-bagla`, { uretimEmriId: hedef.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.sonOpNo, 10);
  });
  test('parçası yeni rotanın adımından çıkmış lot eski rotalı işe verilmez; lot ekranı ve artan onayı aynı cevabı verir, hiçbir şey yazılmaz', async () => {
    const { k, lot, hedef } = await artanLot({ guncel: true, ikinciAdim: true });
    const once = await durum(k.ham);
    const hedefNo = (await t.o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [hedef.id]))!.no;
    const x = (await t.istek<{ satirlar: { eskiEmirId: number; malzemeId: number; konumId: number; partiId: number; statuId: number; miktar: string; lotNo: string }[] }>('yonetici', 'GET', '/stok/artan-parcalar')).govde.satirlar.find((s) => s.eskiEmirId === k.id)!;
    const baglama = await t.istek<{ mesaj: string }>('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot)}/emre-bagla`, { uretimEmriId: hedef.id });
    const verme = await t.istek<{ mesaj: string }>('yonetici', 'POST', '/stok/artan-parcalar/ver', { malzemeId: x.malzemeId, konumId: x.konumId, partiId: x.partiId, statuId: x.statuId, kaliteDurumu: 'serbest', eskiEmirId: k.id, uretimEmriId: hedef.id, miktar: x.miktar });
    const beklenen = [409, `${x.lotNo}: ${hedefNo} bu operasyondan çıkan parçayı beklemiyor.`];
    assert.deepEqual([[baglama.durum, baglama.govde.mesaj], [verme.durum, verme.govde.mesaj]], [beklenen, beklenen]);
    assert.deepEqual(await durum(k.ham), once);
  });
  test('R6: lotla parça almış, OP 10\'u saymamış iş güncellenir; parça hâlini korur, OP 20 eksisiz sayılır', async () => {
    const { k, lot, hedef } = await artanLot({ guncel: true, ikinciAdim: false });
    const c = await t.istek<{ yeni: { id: number } }>('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot)}/emre-bagla`, { uretimEmriId: hedef.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const u = await t.uygula(hedef.id);
    assert.equal(u.durum, 200, JSON.stringify(u.govde));
    assert.deepEqual(await t.adimRevizyonlari(hedef.id), { 10: 'A', 20: null, 30: null });
    await eksisizSay(hedef.id, c.govde.yeni.id, 20);
    assert.deepEqual(await t.haller(k.ham), { 'Adım 20/B': 45 });
  });
  const eksisizSay = async (emir: number, lot: number, op: number): Promise<void> => {
    const ie = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [emir, op]))!.id;
    await t.makineVer(emir, true);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), emir, undefined, undefined, ie, { refakatPartisiId: lot, gerekce: null }));
    const say = (adet: number) => t.yolla((db) => emirSayim(db, t.kim('operator'), emir, { tur: 'saglam', adet, refakatPartisiId: lot }, { isEmriId: ie }));
    await say(1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), emir, 'onay'));
    await say(8);
  };
  test('D5: eski revizyonda doğmuş, OP 20\'yi yeni rotayla geçmiş lot yeni rotalı işe bağlanır; o iş yalnız OP 30\'u sayar, ham maddesi yeniden düşmez', async () => {
    const { k, lot } = await artanLot({ guncel: true, ikinciAdim: true });
    const hedef = (await t.ikinciEmir(k)).id;
    await cizim(hedef);
    assert.deepEqual(await t.haller(k.ham), { 'Adım 20/B': 45 });
    const c = await t.istek<{ yeni: { id: number }; sonOpNo: number }>('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot)}/emre-bagla`, { uretimEmriId: hedef });
    assert.deepEqual([c.durum, c.govde.sonOpNo], [200, 20], JSON.stringify(c.govde));
    await eksisizSay(hedef, c.govde.yeni.id, 30);
    assert.deepEqual([await t.haller(k.ham), await t.urunStogu(hedef), (await t.o().sahip.sorgu('SELECT statu_id FROM stok_rezerve WHERE uretim_emri_id = $1 AND miktar <> 0', [hedef])).length], [{}, 9, 0]);
  });
  test('R7: lotla gelen parçanın operasyonu rotadan çıkarsa rota uygulanmaz; lot geri alınamadığından ileti yalnız bitirmeyi söyler', async () => {
    const KISA: RotaAdimi[] = [{ ad: 'Adım 20', ham: 5 }, { ad: 'Adım 30' }];
    const { k, lot, hedef } = await artanLot({ guncel: false, ikinciAdim: false });
    assert.equal((await t.istek('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot)}/emre-bagla`, { uretimEmriId: hedef.id })).durum, 200);
    await t.yeniRota(k, KISA);
    const once = await durum(k.ham), c = await t.uygula(hedef.id);
    assert.deepEqual([c.durum, c.govde.mesaj], [409, 'OP 10: başka işten bu operasyondan çıkmış parça verildi; OP 10 bu emirden çıkarılamaz. Emri bu rotayla bitirin.']);
    assert.deepEqual(await durum(k.ham), once);
  });
  // Malzeme İhtiyacı'nda malzemenin satırı: brüt ve hazır lotun sayıldığı işler (5647).
  const ihtiyac = async (malzemeId: number) => {
    const c = await t.istek<MrpIhtiyaciCevabi>('yonetici', 'GET', '/plan/mrp-ihtiyaci');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const s = c.govde.satirlar.find((x) => x.malzeme.id === malzemeId);
    return { brut: s?.brut ?? 0, lotlar: (s?.hazirLotlar ?? []).map((h) => [h.emirId, h.opNo, h.dusulen]) };
  };
  // Risk R1-R5: hedef listesi, terminalin onay isteği, malzeme ihtiyacı ve verme aynı cevabı verir.
  for (const [ad, g, hedefB, olur] of [['R1', { guncel: false, ikinciAdim: false }, false, true], ['R2', { guncel: true, ikinciAdim: false }, false, true], ['R3', { guncel: true, ikinciAdim: false }, true, false], ['R4', { guncel: true, ikinciAdim: true }, false, false], ['R5', { guncel: true, ikinciAdim: true }, true, true]] as const) test(`${ad}: numaralı lotta liste, onay isteği, malzeme ihtiyacı ve verme aynı cevabı verir`, async () => {
    const { k, hedef: a } = await artanLot(g);
    let hedef = a.id;
    if (hedefB) { hedef = (await t.ikinciEmir(k)).id; await cizim(hedef); }
    const x = (await t.istek<{ satirlar: { eskiEmirId: number; malzemeId: number; konumId: number; partiId: number; statuId: number; miktar: string }[] }>('yonetici', 'GET', '/stok/artan-parcalar')).govde.satirlar.find((s) => s.eskiEmirId === k.id)!;
    const l = await t.istek<{ isler: { uretimEmriId: number; engel: string | null }[] }>('yonetici', 'GET', `/stok/artan-parcalar/hedefler?eskiEmirId=${String(k.id)}&statuId=${String(x.statuId)}&partiId=${String(x.partiId)}`);
    const liste = l.govde.isler.find((y) => y.uretimEmriId === hedef)!.engel;
    const id = (await t.o().sahip.tek<{ id: number }>('INSERT INTO stok_artan_istegi (uretim_emri_id, malzeme_id, statu_id, kisi_id) VALUES ($1, $2, $3, $4) RETURNING id', [hedef, x.malzemeId, x.statuId, t.yonetici()]))!.id;
    await t.tx((db) => rotasiUygulananIsinIstekleri(db, hedef));
    const acik = (await t.o().sahip.tek<{ a: boolean }>('SELECT kapandi IS NULL AS a FROM stok_artan_istegi WHERE id = $1', [id]))!.a;
    const sayildi = (await ihtiyac(k.ham)).lotlar.some(([emir]) => emir === hedef);
    const v = await t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/artan-parcalar/ver', { malzemeId: x.malzemeId, konumId: x.konumId, partiId: x.partiId, statuId: x.statuId, kaliteDurumu: 'serbest', eskiEmirId: k.id, uretimEmriId: hedef, miktar: x.miktar });
    assert.deepEqual([liste === null, acik, sayildi, v.durum === 200], [olur, olur, olur, olur]);
  });
  // Araya operasyon girince açık iş numaralarını korur, yenisi en büyüğü alır (OP 10, 40, 20, 30); yeni açılan iş rotanın numaralarını taşır (10, 20, 30, 40).
  const arayaGiren = async (g: { sayim: number; yeniIs: boolean; malzemeli?: boolean; lotYeniRevizyonda?: boolean }) => {
    const { k, lot } = await lotluIs();
    await revizyonla(lot, k.id);
    const eskiHedef = (await t.ikinciEmir(k)).id;
    await lotaSay(k.id, lot, 9);
    await t.guncelle(k, g.malzemeli === true ? [ARAYA[0]!, { ad: 'Yeni', ikinci: 2 }, ARAYA[2]!, ARAYA[3]!] : ARAYA);
    assert.equal((await t.uygula(eskiHedef)).durum, 200);
    if (g.malzemeli === true) {
      await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, kalite_durumu, ilk_giris) SELECT $1, konum_id, 40, 'serbest', now() FROM stok_bakiye WHERE malzeme_id = $2 LIMIT 1", [k.ikinci, k.ham]);
      await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 18)', [k.ikinci, eskiHedef]);
    }
    for (let i = 0; i < g.sayim; i += 1) await lotaSay(k.id, lot, 9);
    const hedef = g.yeniIs ? (await t.ikinciEmir(k)).id : eskiHedef;
    if (g.lotYeniRevizyonda === true) await revizyonla(lot, hedef);
    await cizim(k.id); await cizim(hedef);
    await kapa(k.id);
    const x = (await t.istek<{ satirlar: { eskiEmirId: number; malzemeId: number; partiId: number; statuId: number }[] }>('yonetici', 'GET', '/stok/artan-parcalar')).govde.satirlar.find((s) => s.eskiEmirId === k.id)!;
    const l = await t.istek<{ isler: { uretimEmriId: number; engel: string | null }[] }>('yonetici', 'GET', `/stok/artan-parcalar/hedefler?eskiEmirId=${String(k.id)}&statuId=${String(x.statuId)}&partiId=${String(x.partiId)}`);
    const istekId = (await t.o().sahip.tek<{ id: number }>('INSERT INTO stok_artan_istegi (uretim_emri_id, malzeme_id, statu_id, kisi_id) VALUES ($1, $2, $3, $4) RETURNING id', [hedef, x.malzemeId, x.statuId, t.yonetici()]))!.id;
    await t.tx((db) => rotasiUygulananIsinIstekleri(db, hedef));
    const acik = (await t.o().sahip.tek<{ a: boolean }>('SELECT kapandi IS NULL AS a FROM stok_artan_istegi WHERE id = $1', [istekId]))!.a;
    const [ham, ikinci] = [await ihtiyac(k.ham), await ihtiyac(k.ikinci)];
    const v = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot)}/emre-bagla`, { uretimEmriId: hedef });
    return { k, hedef, ham, ikinci, sonra: (await ihtiyac(k.ham)).brut, liste: l.govde.isler.find((y) => y.uretimEmriId === hedef)!.engel, acik, v };
  };
  test('araya giren operasyonun numarası en büyük olsa da ondan çıkan lot son adımı bitirmiş sayılmaz; liste ne diyorsa bağlama onu yapar', async () => {
    const { liste, acik, v } = await arayaGiren({ sayim: 1, yeniIs: false });
    assert.deepEqual([liste, acik, v.durum, v.govde.mesaj], [null, true, 200, undefined]);
  });
  test('araya giren operasyonu da geçmiş lot bağlanınca o operasyonun malzemesi işe ayrılı kalmaz', async () => {
    const { k, hedef, v } = await arayaGiren({ sayim: 2, yeniIs: false, malzemeli: true });
    assert.equal(v.durum, 200, JSON.stringify(v.govde));
    assert.deepEqual(await t.o().sahip.sorgu('SELECT miktar FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND miktar <> 0', [hedef, k.ikinci]), []);
  });
  test('5647: araya giren operasyonun malzemesi, lot onu geçtiyse ihtiyaçtan düşer', async () => {
    for (const sayim of [1, 2]) {
      const { hedef, ham, ikinci, sonra, v } = await arayaGiren({ sayim, yeniIs: false, malzemeli: true });
      assert.equal(v.durum, 200, JSON.stringify(v.govde));
      assert.deepEqual([ham, ikinci.brut], [{ brut: 0, lotlar: [[hedef, [10, 40, 20][sayim]!, 9]] }, 0], String(sayim));
      assert.equal(sonra, 0, 'bağlayınca ham madde yeniden istenmez');
    }
  });
  test('5647: numaralı lotta olmayan artan, eski rotayla açılmış işin ham maddesinden düşer; parçasını beklemeyen yeni rotalı işinki tam istenir', async () => {
    const k = await t.kur({ stok: '45' });
    const eskiyle = (await t.ikinciEmir(k)).id;
    await t.say(k.id, 9, 0, 10);
    await t.guncelle(k, SURE);
    const yeniyle = (await t.ikinciEmir(k)).id;
    for (const e of [k.id, eskiyle, yeniyle]) await cizim(e);
    // Yeni rotalı işin teslimi önce: yalnız sıraya bakan bir eşleme lotu ona yazardı.
    await t.o().sahip.sorgu("UPDATE uretim_emri SET teslim = '2030-01-01' WHERE id = $1", [yeniyle]);
    await kapa(k.id);
    assert.deepEqual(await ihtiyac(k.ham), { brut: 45, lotlar: [[eskiyle, 10, 9]] });
  });
  test('5647: işi açılmamış ürün için artan, parçayı çıkaran operasyonun revizyonunda aranır: işin rotası güncellense de önce sayılan eskide kalır', async () => {
    const revizyonlar = async (ikinciAdim: boolean) => {
      const { k, hedef } = await artanLot({ guncel: true, ikinciAdim });
      const yer = await t.tx((db) => artanlarinYeri(db, [{ id: 1, uretimEmriId: k.id, haller: [], numarali: true, rotaRevizyonuId: null, sonOpNo: ikinciAdim ? 20 : 10 }]));
      const isin = async (e: number) => (await t.o().sahip.tek<{ r: number }>('SELECT kaynak_rota_revizyonu_id AS r FROM uretim_emri WHERE id = $1', [e]))!.r;
      return { yer: yer.get(1)?.revizyonId, eski: await isin(hedef.id), yeni: await isin(k.id) };
    };
    const [ilk, ikinci] = [await revizyonlar(false), await revizyonlar(true)];
    assert.notEqual(ilk.eski, ilk.yeni);
    assert.deepEqual([ilk.yer, ikinci.yer], [ilk.eski, ikinci.yeni]);
  });
  test('5663: lotun ara operasyonda yediği malzeme, bağlandığı işten yeniden istenmez', async () => {
    for (const sayim of [1, 2]) {
      const { k, ikinci, v } = await arayaGiren({ sayim, yeniIs: false, malzemeli: true });
      assert.equal(v.durum, 200, JSON.stringify(v.govde));
      assert.deepEqual([ikinci.brut, (await ihtiyac(k.ikinci)).brut], [0, 0], String(sayim));
    }
  });
  const IKINCILI: RotaAdimi[] = [ARAYA[0]!, { ad: 'Yeni', ikinci: 2 }, ARAYA[2]!, ARAYA[3]!];
  const BIRLESEN: RotaAdimi[] = [ARAYA[0]!, { ad: 'Dal A', ikinci: 2, dal: 'A', oncul: [10] }, { ad: 'Dal B', dal: 'B', oncul: [10] }, { ad: 'Birleş', oncul: [20, 30], birlesen: ['A', 'B'] }, { ad: 'Son' }];
  const stokKoy = (k: Dizi) => t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, kalite_durumu, ilk_giris) SELECT $1, konum_id, 400, 'serbest', now() FROM stok_bakiye WHERE malzeme_id = $2 LIMIT 1", [k.ikinci, k.ham]);
  const bagla = async (lot: number, hedef: number): Promise<number> => {
    const v = await t.istek<{ yeni: { id: number } }>('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot)}/emre-bagla`, { uretimEmriId: hedef });
    assert.equal(v.durum, 200, JSON.stringify(v.govde));
    return v.govde.yeni.id;
  };
  const iki = async (k: Dizi) => [(await ihtiyac(k.ham)).brut, (await ihtiyac(k.ikinci)).brut];
  // Kaynak iş verilen adımları sayar ve kapanır; hedef işler aynı rotayladır.
  const gecmisLot = async (rota: readonly RotaAdimi[], sayilan: readonly (readonly [ad: string, adet: number])[], hedefler: readonly number[]) => {
    const { k, lot } = await lotluIs();
    await revizyonla(lot, k.id);
    const isler: number[] = [];
    for (const adet of hedefler) isler.push((await t.ikinciEmir(k, adet)).id);
    await lotaSay(k.id, lot, 9);
    await t.guncelle(k, rota);
    await stokKoy(k);
    for (const e of isler) assert.equal((await t.uygula(e)).durum, 200);
    for (const [ad, adet] of sayilan) await lotaSay(k.id, lot, adet, (await t.o().sahip.tek<{ o: number }>('SELECT op_no AS o FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ad = $2', [k.id, ad]))!.o);
    for (const e of [k.id, ...isler]) await cizim(e);
    await kapa(k.id);
    return { k, lot, isler };
  };
  for (const [ad, rota, sayilan, adet, once, sonra] of [
    ['düz rota, iş lottan büyük: yalnız kalan adedin malzemesi', IKINCILI, [['Yeni', 9]], 18, [45, 18], [45, 18]],
    ['dal içindeki lot, malzemeli dala girmemiş', BIRLESEN, [['Dal B', 9]], 9, [45, 18], [0, 18]],
    ['dallı rotada birleşmeyi geçmiş: iki malzeme de', BIRLESEN, [['Dal A', 9], ['Dal B', 9], ['Birleş', 9]], 9, [0, 0], [0, 0]],
    ['dallı rotada birleşmeyi geçmiş, iş lottan büyük', BIRLESEN, [['Dal A', 9], ['Dal B', 9], ['Birleş', 9]], 18, [45, 18], [45, 18]],
    ['dal içindeki lot, öteki dalda 9 adedin 4 adedi sayılmış', BIRLESEN, [['Dal A', 4], ['Dal B', 9]], 9, [45, 18], [0, 10]],
  ] as const) test(`5663: bağlanan lotun getirdiği malzeme yeniden istenmez; ${ad}`, async () => {
    const { k, lot, isler } = await gecmisLot(rota, sayilan, [adet]);
    const ilk = await iki(k);
    await bagla(lot, isler[0]!);
    assert.deepEqual([ilk, await iki(k)], [once, sonra]);
  });
  test('5663: iş kalan adedini kendi sayıp operasyonları bitirince ihtiyaç kapanır, verilen ihtiyacı aşmaz', async () => {
    const { k, lot, isler: [hedef] } = await gecmisLot(IKINCILI, [['Yeni', 9]], [18]);
    await stokKoy({ ...k, ikinci: k.ham });
    await bagla(lot, hedef!);
    const verilen = async () => Object.fromEntries((await t.tx((db) => ihtiyacaVerilen(db, [hedef!]))).map((x) => [x.malzemeId === k.ham ? 'ham' : 'ikinci', Number(x.miktar)]));
    assert.deepEqual(await verilen(), { ham: 45, ikinci: 18 });
    await t.say(hedef!, 9, 0, 10);
    assert.deepEqual(await verilen(), { ham: 90, ikinci: 18 });
  });
  test('5663: iki kez devredilen lot yalnız son işin ihtiyacından düşer', async () => {
    const { k, lot, isler: [b, c] } = await gecmisLot(IKINCILI, [['Yeni', 9]], [9, 9]);
    const ikinciLot = await bagla(lot, b!);
    assert.deepEqual(await iki(k), [45, 18]);
    await kapa(b!);
    await bagla(ikinciLot, c!);
    assert.deepEqual(await iki(k), [0, 0]);
    const verilen = await t.tx((db) => ihtiyacaVerilen(db, [c!]));
    assert.deepEqual(verilen.map((x) => Number(x.miktar)).sort((x, y) => x - y), [18, 45]);
  });
  test('5663: numaralı lotta olmayan artan da malzemesini getirir; devir geri alınınca malzeme yeniden istenir', async () => {
    const k = await t.kur({ stok: '45' });
    const hedef = (await t.ikinciEmir(k)).id;
    await t.guncelle(k, IKINCILI);
    await stokKoy(k);
    assert.equal((await t.uygula(hedef)).durum, 200);
    await t.say(k.id, 9, 0, 10);
    await t.say(k.id, 9, 0, (await t.o().sahip.tek<{ o: number }>('SELECT op_no AS o FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ad = $2', [k.id, 'Yeni']))!.o);
    for (const e of [k.id, hedef]) await cizim(e);
    await kapa(k.id);
    const [s] = (await t.istek<{ satirlar: { eskiEmirId: number; malzemeId: number; konumId: number; partiId: number | null; statuId: number; kaliteDurumu: string; miktar: string }[] }>('yonetici', 'GET', '/stok/artan-parcalar')).govde.satirlar.filter((x) => x.eskiEmirId === k.id);
    const v = await t.istek<{ devirId: number }>('yonetici', 'POST', '/stok/artan-parcalar/ver', { malzemeId: s!.malzemeId, konumId: s!.konumId, partiId: s!.partiId, statuId: s!.statuId, kaliteDurumu: s!.kaliteDurumu, eskiEmirId: k.id, uretimEmriId: hedef, miktar: s!.miktar });
    assert.equal(v.durum, 200, JSON.stringify(v.govde));
    const verilen = async () => (await t.tx((db) => ihtiyacaVerilen(db, [hedef]))).map((x) => Number(x.miktar)).sort((x, y) => x - y);
    assert.deepEqual([await iki(k), await verilen()], [[0, 0], [18, 45]]);
    const g = await t.istek('yonetici', 'POST', `/stok/artan-devirleri/${String(v.govde.devirId)}/geri-al`, {});
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual(await verilen(), []);
  });
  const verileni = async (k: Dizi, e: number, say?: (n: number) => void) => {
    let n = 0;
    const l = await t.tx((db) => ihtiyacaVerilen(new Proxy(db, { get: (h, ad, al) => {
      const d = Reflect.get(h, ad, al) as unknown;
      return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
    } }), [e]));
    say?.(n);
    const m = (no: number) => Number(l.find((x) => x.malzemeId === no)?.miktar ?? 0);
    return [m(k.ham), m(k.ikinci)];
  };
  test('5663: bağlanan lot bölününce ya da sayım geri alınınca getirdiği malzeme değişmez', async () => {
    const { k, lot, isler: [hedef] } = await gecmisLot(IKINCILI, [['Yeni', 9]], [18]);
    await stokKoy({ ...k, ikinci: k.ham });
    const yeni = await bagla(lot, hedef!);
    const b = await t.istek('yonetici', 'POST', `/stok/uretim-lotlari/${String(yeni)}/bol`, { miktar: '20', malzemeId: k.ham });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.deepEqual(await verileni(k, hedef!), [45, 18]);
    await t.basla(hedef!, 10);
    await t.sayimYaz(hedef!, 8);
    const ie = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [hedef]))!.id;
    await t.yolla((db) => emirSayim(db, t.kim('operator'), hedef!, { tur: 'saglam', adet: -3 }, { isEmriId: ie }));
    assert.deepEqual((await verileni(k, hedef!))[1], 18);
    const ayrilan = (await t.o().sahip.tek<{ m: number }>('SELECT coalesce(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND statu_id IS NULL', [hedef, k.ham]))!.m;
    assert.ok(ayrilan <= 15, `yalnız geri alınan 3 parçanınki ayrılı kalır: ${String(ayrilan)}`);
  });
  test('5663: yeniden açılan eski iş verdiği parçanın iki malzemesini de yeniden ister', async () => {
    const { k, lot, isler: [hedef] } = await gecmisLot(IKINCILI, [['Yeni', 9]], [9]);
    // Kapanan işin ayrılanı kalkar; kapa() yalnız durumu yazar.
    await t.o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [k.id]);
    await bagla(lot, hedef!);
    await t.o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await t.o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', iptal = NULL, baslama = coalesce(baslama, now()) WHERE id = $1", [k.id]);
    await t.o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    assert.deepEqual([await verileni(k, k.id), await verileni(k, hedef!)], [[0, 0], [45, 18]]);
  });
  const yeniAdim = async (e: number): Promise<number> => (await t.o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ad = 'Yeni'", [e]))!.id;
  const bileseni = async (e: number, malzeme: number, miktar = 2) => t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2, miktar = $3 WHERE is_emri_id = $1', [await yeniAdim(e), malzeme, miktar]);
  // Lot OP 10'u saymış, iki işin rotası güncellenmiş; "Yeni" operasyonun malzemesi iş iş değiştirilip sayılır ve lot bağlanır.
  const bilesenli = async (kaynakta: (k: Dizi) => Promise<unknown>, hedefte?: (k: Dizi, hedef: number) => Promise<unknown>) => {
    const { k, lot } = await lotluIs();
    await revizyonla(lot, k.id);
    const hedef = (await t.ikinciEmir(k)).id;
    await lotaSay(k.id, lot, 9);
    await t.guncelle(k, IKINCILI);
    await stokKoy(k);
    assert.equal((await t.uygula(hedef)).durum, 200);
    await kaynakta(k);
    await hedefte?.(k, hedef);
    await lotaSay(k.id, lot, 9);
    for (const e of [k.id, hedef]) await cizim(e);
    await kapa(k.id);
    await bagla(lot, hedef);
    return { k, hedef };
  };
  test('5663: eski iş aynı operasyonda başka malzeme yemişse yeni işin istediği malzeme yine istenmez, yenen malzeme yeni işe yazılmaz', async () => {
    const oteki = await t.kur({ stok: '45' });
    const { k, hedef } = await bilesenli(async (x) => { await stokKoy({ ...x, ikinci: oteki.ikinci }); await bileseni(x.id, oteki.ikinci, 3); });
    const l = await t.tx((db) => ihtiyacaVerilen(db, [hedef]));
    assert.deepEqual([await verileni(k, hedef), l.some((x) => x.malzemeId === oteki.ikinci), await iki(k)], [[45, 18], false, [0, 0]]);
  });
  test('5663: iki operasyonda da yenen malzemenin parçayla taşınanı bir kez sayılır', async () => {
    const { k, hedef } = await bilesenli(async (x) => { await stokKoy({ ...x, ikinci: x.ham }); await bileseni(x.id, x.ham); }, (x, h) => bileseni(h, x.ham));
    assert.deepEqual([(await verileni(k, hedef))[0], (await ihtiyac(k.ham)).brut], [63, 0]);
  });
  test('5663: elle verilen malzeme getirilene eklenir, fazlası görünür kalır', async () => {
    const { k, lot, isler: [hedef] } = await gecmisLot(IKINCILI, [['Yeni', 9]], [18]);
    await bagla(lot, hedef!);
    await t.verildi(k, '14', hedef!, k.ikinci);
    assert.deepEqual([(await verileni(k, hedef!))[1], (await ihtiyac(k.ikinci)).brut], [32, 4]);
    await t.verildi(k, '10', hedef!, k.ikinci);
    assert.deepEqual([(await verileni(k, hedef!))[1], (await ihtiyac(k.ikinci)).brut], [42, 0]);
  });
  test('5663: lot bağlanmış iş partilere dağıtılınca getirilen malzeme toplamda bir kez sayılır', async () => {
    const { k, lot, isler: [hedef] } = await gecmisLot(IKINCILI, [['Yeni', 9]], [18]);
    await bagla(lot, hedef!);
    const once = [await verileni(k, hedef!), await iki(k)];
    const partiler = await t.dagit(hedef!, [9, 9]);
    const toplam = [0, 0];
    for (const e of [hedef!, ...partiler]) { const v = await verileni(k, e); toplam[0]! += v[0]!; toplam[1]! += v[1]!; }
    assert.deepEqual([toplam, await iki(k)], once);
  });
  test('5663: bağlanan lottan çıkan hurda, işin kendi parçasının hurdası gibi sayılır', async () => {
    const { k, lot, isler: [hedef] } = await gecmisLot(IKINCILI, [['Yeni', 9]], [9]);
    await bagla(lot, hedef!);
    const son = async (e: number) => { await t.basla(e, 20); await t.sayimYaz(e, 7); await t.sayimYaz(e, 1, 'hurda'); };
    await son(hedef!);
    const x = await t.kur({ stok: '45' });
    const yalniz = (await t.ikinciEmir(x)).id;
    await t.guncelle(x, IKINCILI);
    await stokKoy(x);
    assert.equal((await t.uygula(yalniz)).durum, 200);
    await t.say(yalniz, 9, 0, 10);
    await t.say(yalniz, 9, 0, 40);
    await son(yalniz);
    assert.deepEqual(await verileni(k, hedef!), await verileni(x, yalniz));
  });
  test('5663: işe verilen lot artınca okumanın sorgu sayısı değişmez', async () => {
    const sayilar: number[] = [];
    const { k, lot, isler: [hedef] } = await gecmisLot(IKINCILI, [['Yeni', 9]], [18]);
    const b = await t.istek<{ yeni: { id: number } }>('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot)}/bol`, { miktar: '20', malzemeId: k.ham });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    await bagla(lot, hedef!);
    assert.deepEqual(await verileni(k, hedef!, (n) => sayilar.push(n)), [25, 10]);
    await bagla(b.govde.yeni.id, hedef!);
    assert.deepEqual(await verileni(k, hedef!, (n) => sayilar.push(n)), [45, 18]);
    assert.ok(sayilar[1]! <= sayilar[0]! + 1, `iki lotta soy bir kademe derin olabilir: ${sayilar.join(', ')}`);
  });
  for (const [adet, kalan] of [[9, [10, 4]], [18, [55, 22]]] as const) test(`5663: bağlamadan önce hurda çıkmış lot yalnız kalan sağlamın malzemesini getirir (${String(adet)} adetlik iş)`, async () => {
    const { k, lot } = await lotluIs();
    await revizyonla(lot, k.id);
    const hedef = (await t.ikinciEmir(k, adet)).id;
    await lotaSay(k.id, lot, 9);
    await t.guncelle(k, IKINCILI);
    await stokKoy(k);
    assert.equal((await t.uygula(hedef)).durum, 200);
    const op = (await t.o().sahip.tek<{ o: number }>("SELECT op_no AS o FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ad = 'Yeni'", [k.id]))!.o;
    const ie = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [k.id, op]))!.id;
    await t.makineVer(k.id);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), k.id, undefined, undefined, ie, { refakatPartisiId: lot, gerekce: null }));
    const hn = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM hurda_nedeni WHERE aktif ORDER BY id DESC LIMIT 1'))!.id;
    const yaz = (tur: 'saglam' | 'hurda', a: number) => t.yolla((db) => emirSayim(db, t.kim('operator'), k.id, { tur, adet: a, refakatPartisiId: lot, ...(tur === 'hurda' ? { hurdaNedeniId: hn } : {}) } as never, { isEmriId: ie }));
    await yaz('saglam', 1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), k.id, 'onay'));
    await yaz('saglam', 6); await yaz('hurda', 2);
    await t.bitir(k.id);
    for (const e of [k.id, hedef]) await cizim(e);
    await kapa(k.id);
    await bagla(lot, hedef);
    assert.deepEqual([await verileni(k, hedef), await iki(k)], [[35, 14], [...kalan]], '7 parça geldi, kalanın malzemesi istenir');
  });
  test('5663: dağıtılmış işte bir partiye bağlanan lot, kardeş partinin kaldırılan ayrılanını üstlenmez', async () => {
    const { k, lot, isler: [hedef] } = await gecmisLot(BIRLESEN, [['Dal A', 9], ['Dal B', 9], ['Birleş', 9]], [18]);
    await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, kalite_durumu, ilk_giris) SELECT $1, konum_id, 400, 'serbest', now() FROM stok_bakiye WHERE malzeme_id = $2 AND statu_id IS NULL LIMIT 1", [k.ham, k.ikinci]);
    const [p1, p2] = await t.dagit(hedef!, [9, 9]) as [number, number];
    for (const e of [p1, p2]) await cizim(e);
    await bagla(lot, p1);
    await t.say(p2, 9, 0, 10);
    assert.deepEqual([await verileni(k, p1), await verileni(k, p2)], [[45, 18], [45, 0]]);
    await t.o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [p2]);
    assert.deepEqual([await verileni(k, p1), await verileni(k, p2)], [[45, 18], [0, 0]]);
  });
  test('5663: ayrı işlerden lot almış iş sayısı artınca okumanın sorgu sayısı artmaz', async () => {
    const hedefler: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const { lot, isler } = await gecmisLot(IKINCILI, [['Yeni', 9]], [9]);
      await bagla(lot, isler[0]!);
      hedefler.push(isler[0]!);
    }
    const say = (l: readonly number[]) => t.tx(async (db) => {
      let n = 0;
      await ihtiyacaVerilen(new Proxy(db, { get: (h, ad, al) => {
        const d = Reflect.get(h, ad, al) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } }), l);
      return n;
    });
    assert.equal(await say(hedefler), await say(hedefler.slice(0, 1)));
  });
  test('5647: parçayı çıkaran operasyonun numarası farklı olan işe lot sayılmaz, ham maddesi tam istenir', async () => {
    const { ham } = await arayaGiren({ sayim: 2, yeniIs: true });
    assert.equal(ham.lotlar.length, 0, JSON.stringify(ham));
  });
  for (const lotYeniRevizyonda of [false, true]) test(`parçayı çıkaran operasyonun numarası yeni işte farklıysa liste, onay isteği ve bağlama reddeder (lot ${lotYeniRevizyonda ? 'işle aynı' : 'eski'} revizyonda doğmuş)`, async () => {
    const { liste, acik, v } = await arayaGiren({ sayim: 2, yeniIs: true, lotYeniRevizyonda });
    assert.equal(liste, 'Parçayı çıkaran operasyonun numarası bu işte farklı.');
    assert.deepEqual([acik, v.durum, v.govde.mesaj?.endsWith(liste)], [false, 409, true], JSON.stringify(v.govde));
  });
  test('numarası en büyük olmayan son operasyonu da bitirmiş lot bağlanmaz: son adımı bitirmiş', async () => {
    const { k, lot } = await lotluIs();
    await revizyonla(lot, k.id);
    const hedef = (await t.ikinciEmir(k)).id;
    await lotaSay(k.id, lot, 9);
    await t.guncelle(k, ARAYA);
    assert.equal((await t.uygula(hedef)).durum, 200);
    for (let i = 0; i < 3; i += 1) await lotaSay(k.id, lot, 9);
    await cizim(k.id); await cizim(hedef);
    await kapa(k.id);
    const v = await t.istek<{ mesaj: string }>('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot)}/emre-bagla`, { uretimEmriId: hedef });
    assert.equal(v.durum, 409);
    assert.match(v.govde.mesaj, /lot son adımı \(OP30\) bitirmiş/);
  });
  // Yan yana iki dal: Dal A malzeme yer, Dal B yemez. İşten yalnız lotun gerçekten geçtiği dalların malzemesi düşer.
  for (const [ad, dallar, kalan] of [['yalnız öteki daldan', [['Dal B', 9]], ['18.000']], ['yalnız malzemeli daldan', [['Dal A', 9]], []], ['iki daldan da', [['Dal A', 9], ['Dal B', 9]], []], ['malzemeli daldan kısmen', [['Dal A', 4], ['Dal B', 9]], ['10.000']]] as const) test(`dallı rotada ${ad} geçmiş lot bağlanınca işe ayrılı kalan malzeme`, async () => {
    const { k, lot } = await lotluIs();
    await revizyonla(lot, k.id);
    const hedef = (await t.ikinciEmir(k)).id;
    await t.guncelle(k, [ARAYA[0]!, { ad: 'Dal A', ikinci: 2, dal: 'A', oncul: [10] }, { ad: 'Dal B', dal: 'B', oncul: [10] }, { ad: 'Birleş', oncul: [20, 30], birlesen: ['A', 'B'] }]);
    assert.equal((await t.uygula(hedef)).durum, 200);
    await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, kalite_durumu, ilk_giris) SELECT $1, konum_id, 40, 'serbest', now() FROM stok_bakiye WHERE malzeme_id = $2 LIMIT 1", [k.ikinci, k.ham]);
    await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 18)', [k.ikinci, hedef]);
    await lotaSay(k.id, lot, 9);
    for (const [dal, adet] of dallar) await lotaSay(k.id, lot, adet, (await t.o().sahip.tek<{ o: number }>('SELECT op_no AS o FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ad = $2', [k.id, dal]))!.o);
    await cizim(k.id); await cizim(hedef);
    await kapa(k.id);
    const v = await t.istek('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot)}/emre-bagla`, { uretimEmriId: hedef });
    assert.equal(v.durum, 200, JSON.stringify(v.govde));
    assert.deepEqual((await t.o().sahip.sorgu<{ miktar: string }>('SELECT miktar FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND statu_id IS NULL AND miktar <> 0', [hedef, k.ikinci])).map((x) => x.miktar), kalan);
  });
  test('iki kez verilen lotun önceki işte geçtiği dalın malzemesi son işte de ayrılı kalmaz', async () => {
    const { k, lot } = await lotluIs();
    await revizyonla(lot, k.id);
    const h1 = (await t.ikinciEmir(k)).id, h2 = (await t.ikinciEmir(k)).id;
    await t.guncelle(k, [ARAYA[0]!, { ad: 'Dal A', ikinci: 2, dal: 'A', oncul: [10] }, { ad: 'Dal B', dal: 'B', oncul: [10] }, { ad: 'Birleş', oncul: [20, 30], birlesen: ['A', 'B'] }]);
    for (const h of [h1, h2]) assert.equal((await t.uygula(h)).durum, 200);
    await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, kalite_durumu, ilk_giris) SELECT $1, konum_id, 80, 'serbest', now() FROM stok_bakiye WHERE malzeme_id = $2 LIMIT 1", [k.ikinci, k.ham]);
    for (const h of [h1, h2]) await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 18)', [k.ikinci, h]);
    await lotaSay(k.id, lot, 9);
    for (const dal of ['Dal A', 'Dal B']) await lotaSay(k.id, lot, 9, (await t.o().sahip.tek<{ o: number }>('SELECT op_no AS o FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ad = $2', [k.id, dal]))!.o);
    for (const e of [k.id, h1, h2]) await cizim(e);
    const kalan = async (h: number) => (await t.o().sahip.sorgu<{ miktar: string }>('SELECT miktar FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND statu_id IS NULL AND miktar <> 0', [h, k.ikinci])).map((x) => x.miktar);
    await kapa(k.id);
    const v = await t.istek<{ yeni: { id: number } }>('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot)}/emre-bagla`, { uretimEmriId: h1 });
    assert.equal(v.durum, 200, JSON.stringify(v.govde));
    await kapa(h1);
    const v2 = await t.istek<{ sonOpNo: number }>('yonetici', 'POST', `/stok/uretim-lotlari/${String(v.govde.yeni.id)}/emre-bagla`, { uretimEmriId: h2 });
    assert.equal(v2.durum, 200, JSON.stringify(v2.govde));
    assert.deepEqual([await kalan(h1), await kalan(h2)], [[], []]);
  });
  // Araya operasyon giren iki iş: k güncellenmiş (OP 10, 40, 20, 30), rota ve yeni açılan iş 10, 20, 30, 40.
  const arayaGirenArtan = async (lotla: boolean) => {
    const { k, lot } = lotla ? await lotluIs() : { k: await t.kur({ stok: '45' }), lot: null };
    if (lot !== null) await revizyonla(lot, k.id);
    const say = () => (lot === null ? t.say(k.id, 9) : lotaSay(k.id, lot, 9));
    await say();
    await t.guncelle(k, ARAYA);
    await say();
    await cizim(k.id);
    return k;
  };
  test('5647: işi açılmamış ürün için artanın operasyonu rotadaki numarasıyla okunur, kendi işindekiyle değil', async () => {
    try {
      for (const lotla of [true, false]) {
        const k = await arayaGirenArtan(lotla);
        await kapa(k.id);
        const urun = (await t.o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [k.id]))!.m;
        // Ürünü bileşen isteyen başka iş: ürün için iş açılmamıştır, ihtiyaç rotasından okunur.
        const isteyen = await t.kur({ stok: '45' });
        await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [isteyen.id, urun]);
        parcaRevizyonuCozucusu(async (_db, idler) => new Map(idler.filter((id) => id === urun).map((id) => [id, 'ORN-A'] as const)));
        assert.deepEqual((await ihtiyac(urun)).lotlar, [[null, 20, 9]], String(lotla));
      }
    } finally { parcaRevizyonuCozucusu(async () => new Map()); }
  });
  test('5647: numaralı lotta olmayan artan, operasyonun numarası farklı olan işe de sayılır', async () => {
    const k = await arayaGirenArtan(false);
    const yeni = (await t.ikinciEmir(k)).id;
    await cizim(yeni);
    await kapa(k.id);
    const i = await ihtiyac(k.ham);
    assert.deepEqual([i.brut, i.lotlar.map(([emir, , adet]) => [emir, adet])], [0, [[yeni, 9]]]);
  });
});
