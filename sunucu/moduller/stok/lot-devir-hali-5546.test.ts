import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { rotaUygulaOrtami, SURE } from './rota-uygula-ortak.test.ts';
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
    const ie = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [hedef.id]))!.id;
    await t.makineVer(hedef.id, true);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), hedef.id, undefined, undefined, ie, { refakatPartisiId: c.govde.yeni.id, gerekce: null }));
    const say = (adet: number) => t.yolla((db) => emirSayim(db, t.kim('operator'), hedef.id, { tur: 'saglam', adet, refakatPartisiId: c.govde.yeni.id }, { isEmriId: ie }));
    await say(1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), hedef.id, 'onay'));
    await say(8);
    assert.deepEqual(await t.haller(k.ham), { 'Adım 20/B': 45 });
  });
});
