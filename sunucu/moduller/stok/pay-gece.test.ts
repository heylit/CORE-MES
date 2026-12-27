import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import { vtHataIzi } from '#cekirdek/db.ts';
import { payTemizliginiDurdur } from '#cekirdek/test-pay.ts';
import { defterFarklariCevabi, type ParcaSahibiKarsilastirmasi } from '#paylasilan/sozlesme/stok.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { PAY_ACILIS_DENEMESI, parcaSahibiIsi, parcaSahibiKarsilastirmasi } from './pay-gece.ts';
import { malzemeyiAc } from './servis/pay-acilis.ts';

// 5247 T12, T3: gece işi parçanın sahibi kaydını ekranla karşılaştırır, kaydı kapalı malzemeyi yeniden açar. Veriler uydurmadır.
describe('5247 parçanın sahibi: gece işi (gerçek PostgreSQL)', () => {
  const { o, tx, istek, kur, say } = hataliElleOrtami('stok_pay_gece');
  before(() => payTemizliginiDurdur(o().sahip));
  // Her test kendi gecesindedir; `gece` açılış saatlerinin içi, `gunduz` dışıdır.
  let gun = 0;
  const gece = { ilk: 0, son: 0 }, gunduz = { ilk: 0, son: 0 };
  const yeniGece = (): void => { gun += 1; gece.ilk = 2 - 24 * gun; gece.son = 24; gunduz.ilk = gece.ilk; gunduz.son = gece.ilk; };
  const gunluk: string[] = [];
  const is = (saatler = gece) => parcaSahibiIsi(o().vt, { uyar: (m) => { gunluk.push(m); }, hata: (m) => { gunluk.push(m); } }, saatler, 1);
  const sonuc = async (): Promise<ParcaSahibiKarsilastirmasi> => (await o().vt.okumaTx((db) => parcaSahibiKarsilastirmasi(db, gece.ilk)))!;
  const uc = async (kim = 'yonetici') => istek(kim, 'GET', '/stok/defter-farklari');
  const sahip = (sql: string, p: unknown[] = []) => o().sahip.sorgu(sql, p);
  const paylar = (m: number) => sahip('SELECT konum_id, parti_id, statu_id, kalite_durumu, uretim_emri_id, miktar::float8 AS m FROM stok_pay WHERE malzeme_id = $1 ORDER BY 1, 2, 3, 4, 5', [m]);
  const acik = async (m: number): Promise<boolean> => (await sahip('SELECT 1 FROM stok_pay_acilis WHERE malzeme_id = $1 AND kapanis IS NULL', [m])).length === 1;
  const kapat = (m: number, neden: string) => tx((db) => db.sorgu('SELECT stok_pay_kapat($1, $2)', [m, neden]));
  const ayar = async (deger: string): Promise<void> => { const c = await istek('yonetici', 'POST', '/ayarlar/stok.parca-sahibi/degistir', { deger }); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
  const sayilmis = async (): Promise<Dizi> => { const k = await kur(); await say(k.id, 9); await say(k.id, 4); return k; };
  afterEach(async () => { yeniGece(); await is(); yeniGece(); });
  yeniGece();

  test('hesap yokken "fark yok" demez; hesaplanınca bütün satırlar aynıdır; yetkisiz göremez', async () => {
    const k = await sayilmis();
    assert.deepEqual([(await sonuc()).zaman, (await sonuc()).guncel], [null, false]);
    assert.equal(await is(gunduz), undefined);
    const s = await sonuc();
    assert.deepEqual([s.guncel, s.bakilan > 0, s.ayni === s.bakilan, s.farkSayisi, s.hataSayisi, s.acilamayan], [true, true, true, 0, 0, null]);
    assert.ok(await acik(k.ham));
    const c = await uc();
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(defterFarklariCevabi.parse(c.govde).parcaSahibi?.bakilan, s.bakilan);
    assert.equal((await uc('planlama')).durum, 403);
  });

  test('payı elle bozulan malzeme farkıyla ve nedeniyle listelenir; ertesi gece düzelen kayıt aynıdır', async () => {
    const k = await sayilmis(), baska = await kur();
    const [satir] = await sahip('SELECT id FROM stok_pay WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND miktar > 0 ORDER BY id LIMIT 1', [k.ham, k.id]) as [{ id: number }];
    await sahip('UPDATE stok_pay SET uretim_emri_id = $2 WHERE id = $1', [satir.id, baska.id]);
    await is(gunduz);
    const s = await sonuc();
    assert.deepEqual([s.siniflar.farkli, s.farkSayisi, s.farklar.map((f) => [f.malzemeId, f.emirId, f.ekranda === '0', f.kayitta === '0']), s.hatalar.map((h) => [h.malzemeId, h.neden])],
      [1, 2, [[k.ham, k.id, false, true], [k.ham, baska.id, true, false]], [[k.ham, 'hareket']]]);
    await sahip('UPDATE stok_pay SET miktar = miktar + 1 WHERE id = $1', [satir.id]);
    yeniGece();
    await is(gunduz);
    assert.deepEqual((await sonuc()).hatalar.map((h) => h.neden).sort(), ['hareket', 'toplam']);
    await sahip('UPDATE stok_pay SET miktar = miktar - 1, uretim_emri_id = $2 WHERE id = $1', [satir.id, k.id]);
    yeniGece();
    await is(gunduz);
    assert.deepEqual([(await sonuc()).farkSayisi, (await sonuc()).hataSayisi], [0, 0]);
  });

  test('her gecenin sayıları ve hatayla kapanan malzemenin nedeni günlüğe bir kez yazılır', async () => {
    const [k, l] = [await sayilmis(), await sayilmis()];
    await sahip("SELECT stok_pay_kapat($1, 'hata', 'deneme_kisiti')", [k.ham]);
    await kapat(l.ham, 'kilit');
    gunluk.splice(0);
    await is(gunduz);
    await is(gunduz);
    const s = await sonuc();
    assert.equal(gunluk.length, 2, gunluk.join('\n'));
    assert.match(gunluk[0]!, new RegExp(`: ${String(s.bakilan)} satır, ${String(s.ayni)} aynı; farkli 0, .*; hata 0; kapalı: kilit 1, hata 1,`));
    assert.equal(gunluk[1], `Parça sahibi kaydı hatayla kapandı (malzeme ${String(k.ham)}): deneme_kisiti`);
    // Bilerek verilen arıza ortak denetimde hata sayılmaz.
    await sahip("UPDATE stok_pay_acilis SET kapanis_nedeni = 'kilit' WHERE kapanis_nedeni = 'hata'");
  });

  test('K17: sorgu hatasında eski sonuç tarihiyle kalır ve güncel görünmez', async () => {
    await sayilmis();
    await is(gunduz);
    const once = await sonuc();
    yeniGece();
    await sahip('ALTER TABLE stok_pay_devri RENAME TO stok_pay_devri_yok');
    try { await assert.rejects(is(gunduz)); } finally { await sahip('ALTER TABLE stok_pay_devri_yok RENAME TO stok_pay_devri'); }
    assert.deepEqual([(await sonuc()).zaman, (await sonuc()).guncel, (await sonuc()).bakilan], [once.zaman, false, once.bakilan]);
  });

  test('K3, K28: kapanan malzeme nedeniyle sayılır, gece aynı paylarla yeniden açılır; gündüz ve ikinci koşu bir şey açmaz', async () => {
    const [k, l] = [await sayilmis(), await sayilmis()];
    const once = [await paylar(k.ham), await paylar(l.ham)];
    await kapat(k.ham, 'kilit');
    await kapat(l.ham, 'eski-geri-alma');
    await is(gunduz);
    assert.deepEqual([(await sonuc()).kapali.kilit, (await sonuc()).kapali['eski-geri-alma'], (await sonuc()).acilamayan, await acik(k.ham)], [1, 1, null, false]);
    await Promise.all([is(), is()]);
    assert.deepEqual([await acik(k.ham), await acik(l.ham), (await sonuc()).acilamayan], [true, true, 0]);
    assert.deepEqual([await paylar(k.ham), await paylar(l.ham)], once);
    const n = async () => (await sahip('SELECT count(*)::int AS n FROM stok_pay_acilis') as [{ n: number }])[0].n;
    const sayi = await n();
    await is();
    assert.equal(await n(), sayi);
  });

  test('K28: hareket sürerken malzeme açılmaz, deneme sınırında bırakılır; ertesi gece açılır', async () => {
    const k = await sayilmis();
    await kapat(k.ham, 'kilit');
    let birak = (): void => undefined;
    const bekleyen = new Promise<void>((r) => { birak = r; });
    let kilitli = (): void => undefined;
    const alindi = new Promise<void>((r) => { kilitli = r; });
    const suren = o().sahip.tx(async (db) => { await db.sorgu('LOCK TABLE stok_hareketi IN ROW EXCLUSIVE MODE'); kilitli(); await bekleyen; });
    try {
      await alindi;
      await is();
      assert.deepEqual([await acik(k.ham), (await sonuc()).acilamayan], [false, 1]);
    } finally { birak(); await suren; }
    await is();
    assert.equal(await acik(k.ham), false, `gecede en çok ${String(PAY_ACILIS_DENEMESI)} deneme`);
    yeniGece();
    await is();
    assert.equal(await acik(k.ham), true);
  });

  test('K28: açılışın payları hesaplanırken başka işlem hareket yazamaz', async () => {
    const k = await sayilmis();
    await kapat(k.ham, 'kilit');
    const yazabildi: boolean[] = [];
    const yazmayiDene = async (): Promise<void> => {
      yazabildi.push(await o().sahip.tx((db) => db.sorgu('LOCK TABLE stok_hareketi IN ROW EXCLUSIVE MODE NOWAIT')).then(() => true, (h: unknown) => { assert.equal(vtHataIzi(h)?.code, '55P03'); return false; }));
    };
    await o().vt.tx(async (db) => {
      let ilk = true;
      const once = async (): Promise<void> => { if (!ilk) await yazmayiDene(); ilk = false; };
      await malzemeyiAc({ sorgu: async (sql, p) => { await once(); return db.sorgu(sql, p); }, tek: async (sql, p) => { await once(); return db.tek(sql, p); } }, k.ham);
    });
    assert.ok(yazabildi.length > 1);
    assert.deepEqual(yazabildi.filter(Boolean), []);
  });

  test('ayar kapatılınca kayıt durur ve sonuç gösterilmez; açılınca malzemeler gece yeniden açılır', async () => {
    const k = await sayilmis();
    await is(gunduz);
    await ayar('kapali');
    assert.equal(await acik(k.ham), false, 'gece beklenmez');
    assert.notEqual(await is(), undefined, 'kapalıyken iş bekler');
    assert.deepEqual([await acik(k.ham), defterFarklariCevabi.parse((await uc()).govde).parcaSahibi], [false, null]);
    await say(k.id, 2);
    await ayar('yaz');
    await is();
    assert.deepEqual([await acik(k.ham), (await sonuc()).kapali.acilmadi >= 1, (await sonuc()).acilamayan], [true, true, 0]);
  });

  test('durum satırı silinince (Sıfırdan başla) sonraki tur yeniden kurar', async () => {
    await sahip('DELETE FROM stok_pay_acilis WHERE malzeme_id IS NULL');
    await is(gunduz);
    assert.equal((await sahip('SELECT 1 FROM stok_pay_acilis WHERE malzeme_id IS NULL AND kapanis IS NULL')).length, 1);
  });
});
