import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5166: rework'e gönderilen parçanın hepsi rework'te hurda olunca hatalı kolun işi biter; üst iş onu beklemez, boş tekrar adımı kalmaz.
const DALLI: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [10, 30] }];

describe('5166 rework adımında hurda olan kol kapanır (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_rework_hurda');
  const sorgu = <T>(sql: string, p: unknown[]): Promise<T[]> => t.o().sahip.sorgu(sql, p) as Promise<T[]>;
  const durum = async (id: number): Promise<string> => (await sorgu<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [id]))[0]!.durum;
  const adimlar = (id: number) => sorgu<{ id: number; op: number; durum: string }>('SELECT id, op_no AS op, durum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id]);
  const urun = async (id: number): Promise<number> => (await sorgu<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1', [id]))[0]!.m;
  const istekler = async (): Promise<number> => (await sorgu<{ n: number }>('SELECT count(*)::int AS n FROM stok_malzeme_istegi', []))[0]!.n;
  const ac = async (e: number): Promise<void> => { await t.makineVer(e); await t.yolla((db) => emirBaslat(db, t.kim('operator'), e)); };
  // Sıradaki adımda sağlam ve hurda sayılır, adım biter.
  const hurdaSay = async (e: number, saglam: number, hurda: number): Promise<void> => {
    if (saglam > 0) { await t.basla(e); if (saglam > 1) await t.sayimYaz(e, saglam - 1); } else await ac(e);
    if (hurda > 0) await t.sayimYaz(e, hurda, 'hurda');
    await t.bitir(e);
  };
  // OP 10'da h parça hatalı ayrılır, kalanı sayılır; karar rework.
  const kur = async (adet: number, h: number, g: { adimlar?: DalAdimi[]; elle?: string } = {}): Promise<{ x: Dizi; a: Ayrilan }> => {
    const x = await t.kur({ adet, stok: String(adet * 5), ...(g.adimlar === undefined ? {} : { adimlar: g.adimlar }) });
    if (g.elle !== undefined) await t.verildi(x, g.elle);
    const a = await t.hataliylaKolsuz(x.id, h);
    if (a.kolAcildi) { await t.sayimYaz(x.id, 1); await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.id, 'onay')); if (adet - h > 1) await t.sayimYaz(x.id, adet - h - 1); await t.bitir(x.id); }
    await t.karar(a, 'rework');
    return { x, a };
  };

  for (const kanal of ['ret', 'terminal'] as const) for (const [ad, g] of [['düz', {}], ['elle malzemeli', { elle: '10' }], ['dallı', { adimlar: DALLI }]] as const) test(`${kanal}, ${ad}: kol kapanır, iş kalan parçayla biter`, async () => {
    t.kanalSec(kanal);
    try {
      const { x, a } = await kur(2, 1, g);
      const once = await istekler();
      await hurdaSay(a.kol, 0, 1);
      assert.equal(await durum(a.kol), 'iptal', 'sağlamsız katılan kol kapanır');
      assert.deepEqual((await adimlar(a.kol)).map((i) => i.durum), ['tamam', 'tamam']);
      if (ad === 'dallı') await t.say(x.id, 2, 0, 30);
      await t.kalaniSay(x.id, 1);
      assert.deepEqual([await durum(x.id), await urun(x.id), await istekler() - once], ['bitti', 1, 0]);
      if (ad !== 'dallı') await t.denkMi(x);
    } finally { t.kanalSec('ret'); }
  });

  test('iki parçanın biri hurda: kol öteki parçayla sürer; tekrar adımında o da hurda olunca kapanır', async () => {
    const { x, a } = await kur(3, 2);
    await hurdaSay(a.kol, 1, 1);
    assert.notEqual(await durum(a.kol), 'iptal');
    await hurdaSay(a.kol, 0, 1);
    assert.equal(await durum(a.kol), 'iptal');
    await t.kalaniSay(x.id, 1);
    assert.equal(await urun(x.id), 1);
    await t.denkMi(x);
  });

  test('sayılmadan bitirilen rework adımı kolu kapatmaz', async () => {
    const { a } = await kur(2, 1);
    await hurdaSay(a.kol, 0, 0);
    assert.equal((await adimlar(a.kol)).at(-1)!.durum, 'bekliyor');
  });

  test("bütün parçalar işin içinde rework'te hurda olunca iş durur, 0 parçayla bitmez", async () => {
    const { x, a } = await kur(2, 2);
    assert.equal(a.kolAcildi, false);
    await hurdaSay(x.id, 0, 2);
    await assert.rejects(ac(x.id), /Emir durdu/);
    assert.notEqual(await durum(x.id), 'bitti');
  });

  test('iki parçanın biri hurda, öteki sayılmamış: kol kapanmaz', async () => {
    const { a } = await kur(3, 2);
    await hurdaSay(a.kol, 0, 1);
    assert.notEqual(await durum(a.kol), 'iptal');
    assert.ok((await adimlar(a.kol)).some((i) => i.durum === 'bekliyor'));
    t.uyarilar.length = 0;
  });

  // Tekrar adımı hatalı kaydına bağlıysa silinmez; kol yine parçasız kapanır.
  test("rework'te yeniden hatalı ayrılıp yine rework'e giden parça hurda olunca kol kapanır, bitişi geri alınmaz", async () => {
    const { x, a } = await kur(2, 1);
    await ac(a.kol);
    const iki = await t.hatali(a.kol, 1);
    await t.karar(iki, 'rework');
    await hurdaSay(iki.kol, 0, 1);
    assert.equal(await durum(a.kol), 'iptal');
    const kalan = await adimlar(a.kol);
    assert.ok(kalan.every((i) => i.durum === 'tamam'), JSON.stringify(kalan));
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${a.kol}/is-emirleri/${kalan.at(-1)!.id}/bitisi-geri-al`);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    await t.kalaniSay(x.id, 1);
    assert.deepEqual([await durum(x.id), await urun(x.id)], ['bitti', 1]);
    await t.denkMi(x);
  });

  test('kapanan kolun bitişi geri alınmaz', async () => {
    const { a } = await kur(2, 1);
    await hurdaSay(a.kol, 0, 1);
    const r = (await adimlar(a.kol)).at(-1)!;
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${a.kol}/is-emirleri/${r.id}/bitisi-geri-al`);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /hepsi hurda sayılıp kapandı/);
  });

  test('tekrar adımında biri yeniden hatalı ayrılmış, öteki hurda: kol kapanır, ayrılan parça kararını bekler ve işe döner', async () => {
    const { x, a } = await kur(3, 2);
    await t.say(a.kol, 2);
    await ac(a.kol);
    const b = await t.hatali(a.kol, 1);
    await t.sayimYaz(a.kol, 1, 'hurda'); await t.bitir(a.kol);
    assert.equal(await durum(a.kol), 'iptal');
    await t.karar(b, 'kabul');
    await t.kalaniSay(x.id, 2);
    assert.equal(await urun(x.id), 2);
    await t.denkMi(x);
  });
});

describe("5166 fasondaki rework'ten yalnız hurda dönünce de kol kapanır (gerçek PostgreSQL)", () => {
  const t = fasonOrtami('stok_rework_hurda_fason');
  const sorgu = <T>(sql: string, p: unknown[]): Promise<T[]> => t.o().sahip.sorgu(sql, p) as Promise<T[]>;

  test('kolun parçası fasonda hurda: iş kalan parçayla sürer', async () => {
    const x = await t.isKur({ adet: 2, stok: '10', fasonOp: 20 });
    await t.makineVer(x.k.id);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), x.k.id));
    const h = await t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${x.k.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1 });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar: 'rework', not: 'ORN', ncrKimlik: null }));
    const kol = h.govde.hedefEmir.id;
    const rework = (await sorgu<{ id: number; sira: number }>("UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE uretim_emri_id = $1 AND durum = 'bekliyor' RETURNING id, sira", [kol, x.firma])).sort((a, b) => a.sira - b.sira)[0]!.id;
    await sorgu('UPDATE uretim_emri SET istasyon_id = NULL WHERE id = $1', [kol]);
    assert.equal((await t.istek('yonetici', 'POST', `/adimli-emirler/${kol}/is-emirleri/${rework}/fason-gidis`, { adet: 1 })).durum, 200);
    // Firmadan yalnız hurda dönmüş (Kalite Merkezi'nin reddinin yazdığı dönüş satırı).
    await sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman) VALUES ($1, 'donus', 0, 1, $2, now())", [rework, t.yonetici()]);
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${kol}/is-emirleri/${rework}/fason-tamamla`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await sorgu('SELECT durum FROM uretim_emri WHERE id = $1', [kol]), [{ durum: 'iptal' }]);
  });
});
