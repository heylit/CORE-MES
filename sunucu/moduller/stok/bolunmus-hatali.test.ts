import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, emirDevam, emirlerinMalzemeIhtiyaci, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5180: işin bir kısmı ileriki adımdan ayrılmışken önceki adım bütün parçayı işler. Hatalı ayırma da bütün parçaya bakar: adım kalan parça
// sayılmadan bitmez, ayrılan ana işin payındandır.
describe('5180 bölünmüş işin önceki adımında hatalı parça (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_bolunmus_hatali');
  const sorgu = <T>(sql: string, p: unknown[]): Promise<T[]> => t.o().sahip.sorgu(sql, p) as Promise<T[]>;
  const urun = async (id: number): Promise<number> => (await sorgu<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1', [id]))[0]!.m;
  const adim = async (e: number, op: number): Promise<{ id: number; durum: string }> => (await sorgu<{ id: number; durum: string }>('SELECT id, durum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))[0]!;
  // 8 adet, 5'i OP 20'den ayrılmış; OP 10 açık, s sağlam sayılmış.
  const kur = async (s: number, elle?: string): Promise<{ x: Dizi; kol: number }> => {
    const x = await t.kur({ adet: 8, stok: '40' });
    if (elle !== undefined) await t.verildi(x, elle);
    const kol = await t.kolAyir(x.id, 2, 5);
    await t.makineVer(x.id);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), x.id));
    if (s > 0) await say(x.id, s);
    return { x, kol };
  };
  const say = async (e: number, n: number): Promise<void> => {
    await t.sayimYaz(e, 1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay'));
    if (n > 1) await t.sayimYaz(e, n - 1);
  };
  // OP 10 bittikten sonra: kol OP 20'yi, ana iş kalanını yapar; OP 30 hepsini alır.
  const tamamla = async (x: Dizi, kol: number, ana: number, h?: Ayrilan): Promise<void> => {
    if (h !== undefined) await t.kalaniSay(h.kol, ana);
    await t.say(kol, 5);
    if (ana > 0) await t.say(x.id, ana);
    await t.say(x.id, 5 + ana);
  };

  for (const kanal of ['ret', 'terminal'] as const) test(`${kanal}: 5 sağlamdan sonra 1 hatalı ayrılır, kalan 2 sayılır`, async () => {
    t.kanalSec(kanal);
    try {
      const { x, kol } = await kur(5);
      const h = await t.hatali(x.id, 1);
      assert.equal((await adim(x.id, 10)).durum, 'calisiyor');
      await t.sayimYaz(x.id, 2); await t.bitir(x.id);
      await t.karar(h, 'kabul');
      await tamamla(x, kol, 3);
      assert.equal(await urun(x.id), 8);
      await t.denkMi(x);
    } finally { t.kanalSec('ret'); }
  });

  for (const elle of [undefined, '40']) for (const [k, ana] of [['kabul', 3], ['rework', 3], ['hurda', 0]] as const) test(`baştan 3 hatalı, ${k}${elle === undefined ? '' : ', malzeme elle verilmiş'}: adım açık kalır, kalan 5 sayılır`, async () => {
    const { x, kol } = await kur(0, elle);
    const h = await t.hatali(x.id, 3);
    assert.deepEqual([h.kolAcildi, (await adim(x.id, 10)).durum], [true, 'calisiyor']);
    await say(x.id, 5); await t.bitir(x.id);
    await t.karar(h, k);
    if (k === 'rework') await t.kalaniSay(h.kol, 3);
    await t.say(kol, 5);
    if (ana > 0) { await t.say(x.id, ana); await t.say(x.id, 5 + ana); assert.equal(await urun(x.id), 5 + ana); await t.denkMi(x); }
    else {
      // Ana işin payı kalmadı: OP 20 parçasız geçilir, iş ayrılmış partinin parçasıyla biter (1045 b).
      await t.makineVer(x.id);
      await t.yolla((db) => emirBaslat(db, t.kim('operator'), x.id));
      await t.bitir(x.id);
      await t.say(x.id, 5);
      assert.equal(await urun(x.id), 5);
      await t.denkMi(x);
    }
  });

  test('5 sağlam ve 3 hatalı: bütün parça işlendi, adım biter', async () => {
    const { x, kol } = await kur(5);
    const h = await t.hatali(x.id, 3);
    await t.bitir(x.id);
    await t.karar(h, 'kabul');
    await tamamla(x, kol, 3);
    assert.equal(await urun(x.id), 8);
    await t.denkMi(x);
  });

  test('ana işin payından ve eldeki parçadan fazlası ayrılmaz, iz kalmaz', async () => {
    const { x } = await kur(3);
    const dene = async (adet: number, metin: RegExp): Promise<void> => {
      const c = await t.istek<{ mesaj?: string }>('operator', 'POST', `/uretim-emirleri/${x.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
      assert.equal(c.durum, 400);
      assert.match(c.govde.mesaj ?? '', metin);
    };
    await dene(5, /en çok 3 hatalı ayrılır/);
    await dene(6, /henüz sayılmamış/);
    await t.hatali(x.id, 2);
    await dene(2, /en çok 1 hatalı ayrılır/);
    assert.equal((await sorgu('SELECT id FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [x.id])).length, 1);
  });

  test('iptal edilmiş kolun parçası elde sayılmaz; bölündükten sonra biten adım ve aynı adımdan bölünen iş bugünkü gibidir', async () => {
    const { x, kol } = await kur(0);
    await sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kol]);
    const c = await t.istek<{ mesaj?: string }>('operator', 'POST', `/uretim-emirleri/${x.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 4 });
    assert.equal(c.durum, 400);
    const y = await t.kur({ adet: 8, stok: '40' });
    await t.say(y.id, 8);
    await t.kolAyir(y.id, 2, 5);
    const h = await t.hataliylaKolsuz(y.id, 3);
    assert.equal(h.kolAcildi, false, 'OP 20 yalnız ana işin üç parçasını işler');
  });

  test('kısmi fasona ayrılmış işte de aynı', async () => {
    const x = await t.kur({ adet: 8, stok: '40' });
    const firma = (await sorgu<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) SELECT 'Deneme Fason', 'tedarikci', id, true FROM kisi LIMIT 1 RETURNING id", []))[0]!.id;
    const c = await t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${x.id}/is-emirleri/${(await adim(x.id, 20)).id}/kismi-fason`, { adet: 5, firmaId: firma, fasonIsaretle: true, surum: await t.surum(x.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.makineVer(x.id); await t.yolla((db) => emirBaslat(db, t.kim('operator'), x.id));
    const h = await t.hatali(x.id, 3);
    await say(x.id, 5); await t.bitir(x.id);
    await t.karar(h, 'kabul');
    await t.say(x.id, 3);
    const [k] = await sorgu<{ ana: number; kol: string }>("SELECT (SELECT saglam_adet FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20)::int AS ana, (SELECT durum FROM uretim_emri WHERE id = $2) AS kol", [x.id, c.govde.altEmirId]);
    assert.deepEqual(k, { ana: 3, kol: 'planli' });
    assert.deepEqual(await sorgu('SELECT id FROM stok_bakiye WHERE miktar < 0 AND malzeme_id IN ($1, $2)', [x.ham, x.ikinci]), []);
  });

  test('rework kolu ve bölünmüş iş birlikte: kol katıldıktan sonra parçası iki kez sayılmaz', async () => {
    const { x, kol } = await kur(4);
    const ilk = await t.hatali(x.id, 1);
    await t.karar(ilk, 'rework');
    const ikinci = await t.hatali(x.id, 1);
    await t.karar(ikinci, 'hurda');
    await t.sayimYaz(x.id, 2); await t.bitir(x.id);
    await t.kalaniSay(ilk.kol, 1);
    await t.say(kol, 5); await t.say(x.id, 2); await t.say(x.id, 7);
    assert.equal(await urun(x.id), 7);
    await t.denkMi(x);
  });

  const ayir = (e: number, adet: number) => t.istek<{ mesaj?: string }>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
  const hamIhtiyaci = async (x: Dizi, emirler: number[]): Promise<number> => {
    const m = await t.tx((db) => emirlerinMalzemeIhtiyaci(db, emirler));
    return emirler.reduce((n, e) => n + (m.get(e) ?? []).filter((r) => r.malzemeNo === x.ham).reduce((a, r) => a + Number(r.brut), 0), 0);
  };
  const geriAl = async (e: number, op: number) => t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${e}/is-emirleri/${(await adim(e, op)).id}/bitisi-geri-al`, { neden: 'ORN neden', surum: await t.surum(e) });

  test('parti önceki adım bitmeden başlamaz; hatalı ayrılırken parti hiçbir parçayı kullanmış olamaz', async () => {
    const { x, kol } = await kur(5);
    await assert.rejects(t.say(kol, 5), /önceki adım bitmeden başlamaz/);
    const once = await hamIhtiyaci(x, [x.id, kol]);
    const h = await t.hatali(x.id, 1);
    assert.equal(await hamIhtiyaci(x, [x.id, kol, h.kol]), once, 'hatalı kol ihtiyacı büyütmez');
    const [e] = await sorgu<{ n: number }>("SELECT sum(adet) FILTER (WHERE parca_emir_id IS NULL)::int AS n FROM uretim_emri WHERE id = ANY($1::int[])", [[x.id, kol, h.kol]]);
    assert.equal(e!.n, 8);
  });

  test('bekleyen hatalı parça bölünecek adede girmez; aynı anda ayıran iki terminal payı aşamaz', async () => {
    const { x } = await kur(0);
    const s = await Promise.all([1, 2].map(() => ayir(x.id, 2)));
    assert.deepEqual(s.map((c) => c.durum).sort(), [200, 400]);
    await assert.rejects(t.kolAyir(x.id, 2, 1), /Bölünen adet/);
    const { x: y } = await kur(0);
    await t.hatali(y.id, 1);
    await assert.rejects(t.kolAyir(y.id, 2, 2), /Bölünen adet/);
    await t.kolAyir(y.id, 2, 1);
    assert.equal((await ayir(y.id, 2)).durum, 400, 'ana işte bir parça kaldı');
    await say(y.id, 7); await t.bitir(y.id);
  });

  test('parti işe katılınca payı aşan hatalı da ayrılır', async () => {
    const { x, kol } = await kur(3);
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${x.id}/birlestir`, { kaynakEmirId: kol, surum: await t.surum(x.id), kaynakSurum: await t.surum(kol) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const h = await t.hatali(x.id, 5);
    await t.bitir(x.id);
    await t.karar(h, 'kabul');
    await t.kalaniSay(x.id, 8);
    assert.equal(await urun(x.id), 8);
    await t.denkMi(x);
  });

  test('biri ileride ayrılmış iki parti: sınır ana işin payıdır', async () => {
    const x = await t.kur({ adet: 8, stok: '40', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }] });
    const [a, b] = [await t.kolAyir(x.id, 2, 3), await t.kolAyir(x.id, 3, 2, 40)];
    await t.makineVer(x.id); await t.yolla((db) => emirBaslat(db, t.kim('operator'), x.id));
    assert.equal((await ayir(x.id, 4)).durum, 400);
    const h = await t.hatali(x.id, 3);
    await say(x.id, 5); await t.bitir(x.id);
    await t.karar(h, 'kabul');
    await t.say(a, 3); await t.say(x.id, 5); await t.say(b, 2); await t.say(x.id, 6); await t.say(x.id, 8);
    assert.equal(await urun(x.id), 8);
    await t.denkMi(x);
  });

  for (const k of ['kabul', 'hurda'] as const) test(`bölmeden önce ve sonra ayrılmış iki hatalı, ${k}`, async () => {
    const x = await t.kur({ adet: 8, stok: '40' });
    await t.makineVer(x.id); await t.yolla((db) => emirBaslat(db, t.kim('operator'), x.id));
    const ilk = await t.hatali(x.id, 1);
    const kol = await t.kolAyir(x.id, 2, 5);
    const ikinci = await t.hatali(x.id, 1);
    await say(x.id, 6); await t.bitir(x.id);
    await t.karar(ilk, k); await t.karar(ikinci, k);
    const ana = k === 'kabul' ? 3 : 1;
    await tamamla(x, kol, ana);
    assert.equal(await urun(x.id), 5 + ana);
    await t.denkMi(x);
  });

  test('kısmi karar: 3 hatalının 1 i hurda, 2 si kabul; ana işin OP 20 si 2 parçadır', async () => {
    const { x, kol } = await kur(0);
    const h = await t.hatali(x.id, 3);
    await say(x.id, 5); await t.bitir(x.id);
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.kayit, { karar: 'hurda', not: 'ORN not', ncrKimlik: null, adet: 1, beklenenAdet: 3 }));
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.kayit, { karar: 'kabul', not: 'ORN not', ncrKimlik: null, beklenenAdet: 2 }));
    await tamamla(x, kol, 2);
    assert.equal(await urun(x.id), 7);
    await t.denkMi(x);
  });

  test('doğrudan sayılmış hurda ana işin payındandır: pay bitince hatalı ayrılmaz', async () => {
    const { x } = await kur(0);
    await t.sayimYaz(x.id, 2, 'hurda');
    const ayir = (adet: number) => t.istek<{ mesaj?: string }>('operator', 'POST', `/uretim-emirleri/${String(x.id)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    const iki = await ayir(2);
    assert.equal(iki.durum, 400); assert.match(iki.govde.mesaj ?? '', /en çok 1 hatalı/);
    await t.sayimYaz(x.id, 1, 'hurda');
    assert.match((await ayir(1)).govde.mesaj ?? '', /ayrılacak parça kalmadı/);
    t.uyarilar.length = 0;
  });

  test('reddedilen ilk parça da ana işin payındandır', async () => {
    const { x } = await kur(0);
    await t.sayimYaz(x.id, 1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.id, 'ret'));
    const ayir = await t.istek<{ mesaj?: string }>('operator', 'POST', `/uretim-emirleri/${String(x.id)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 3 });
    assert.match(ayir.govde.mesaj ?? '', /en çok 2 hatalı/);
    assert.equal((await t.hatali(x.id, 2)).kolAcildi, true);
    t.uyarilar.length = 0;
  });

  test('ana işin payı kararı beklerken OP 20 parçasız geçilmez; hurdadan sonra parti de iptalse iş durur', async () => {
    const { x, kol } = await kur(0);
    const h = await t.hatali(x.id, 3);
    await say(x.id, 5); await t.bitir(x.id);
    const basla = async () => { await t.makineVer(x.id); return t.yolla((db) => emirBaslat(db, t.kim('operator'), x.id)); };
    await assert.rejects(basla(), /parti henüz gelmedi/);
    await t.karar(h, 'hurda');
    await basla(); await t.bitir(x.id);
    const g = await geriAl(x.id, 10);
    assert.equal(g.durum, 409);
    assert.match(g.govde.mesaj ?? '', /devam edilecek eksik yok/);
    await sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kol]);
    await assert.rejects(basla(), /Emir durdu/);
  });

  test('eskiden kendiliğinden bitmiş adım geri açılır, kalan sayılır, yeniden kendiliğinden bitmez', async () => {
    const { x, kol } = await kur(0);
    const h = await t.hatali(x.id, 3);
    await t.bitir(x.id);
    assert.equal((await adim(x.id, 10)).durum, 'tamam', 'eski sürümün bıraktığı hâl: beş parça sayılmadan bitmiş');
    const g = await geriAl(x.id, 10);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await t.yolla((db) => emirDevam(db, t.kim('operator'), x.id));
    await say(x.id, 2);
    assert.equal((await adim(x.id, 10)).durum, 'calisiyor');
    await t.sayimYaz(x.id, 3); await t.bitir(x.id);
    await t.karar(h, 'kabul');
    await tamamla(x, kol, 3);
    assert.equal(await urun(x.id), 8);
    await t.denkMi(x);
  });
});
