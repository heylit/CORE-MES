import assert from 'node:assert/strict';
import { before, describe, test as kos } from 'node:test';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hurdaAzaltmaOrtami, type Girdi } from './hurda-sonra-azaltma-ortak.test.ts';

const h = 'hurda' as const;
const DOGRU: readonly Girdi[] = [[-1], [1, h]], ONCE_HURDA: readonly Girdi[] = [[1, h], [-1]];
// Durumlar iki veritabanına bölünür; her bölüm kendi süre sınırının altında kalır.
for (const bolum of [0, 1]) describe(`5153 hurdadan sonra sağlam azaltmanın sınırları, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  let sira = 0;
  const test = (ad: string, is: () => Promise<void>): void => { if (sira++ % 2 === bolum) kos(ad, is); };
  const { o, kur, dagit, verildi, stok, uyarilar, sayimYaz, basla, bitir, say, hal, hatali, karar, yonetici } = hurdaAzaltmaOrtami(`stok_hurda_azaltma_sinir_${bolum}`);
  const ayar = (anahtar: string, deger: unknown) => o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2, (SELECT min(id) FROM kisi))
    ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [`uretim-emirleri.${anahtar}`, JSON.stringify(deger)]);
  before(() => ayar('uyari-girenden-fazla', true));
  const yaz = async (e: number, dizi: readonly Girdi[]): Promise<void> => { for (const [adet, tur] of dizi) await sayimYaz(e, adet, tur ?? 'saglam'); };
  // 9 parçalık düz işte OP 20: saglam kadar sayılmış.
  const op20 = async (saglam = 9, k?: Dizi): Promise<Dizi> => {
    const x = k ?? await kur();
    await say(x.id, 9);
    await basla(x.id, 20);
    if (saglam > 1) await sayimYaz(x.id, saglam - 1);
    uyarilar.splice(0);
    return x;
  };
  const hareketler = (k: Dizi) => o().sahip.sorgu<{ tur: string; neden: string | null; miktar: number; lot: string | null }>(
    `SELECT h.tur, h.cikis_nedeni AS neden, h.miktar::float8 AS miktar, p.lot_no AS lot FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id WHERE h.malzeme_id = $1 ORDER BY h.id`, [k.ham]);

  test('gelenden fazla hurda bir kez uyarır ve ne yapılacağını söyler; gelen kadarı ve kapalı ayar uyarmaz', async () => {
    const k = await op20(8);
    await sayimYaz(k.id, 1, h);
    assert.deepEqual(uyarilar.splice(0), []);
    await sayimYaz(k.id, 1, h);
    assert.equal(uyarilar.length, 1);
    assert.match(uyarilar[0]!, /1 fazla.*Sayılmış parça hurdaya çıktıysa sağlam sayıyı azaltın\./u);
    assert.equal(uyarilar.splice(0)[0]!.match(/fazla/gu)!.length, 1, 'aynı neden iki kez söylenmez');
    await ayar('uyari-girenden-fazla', false);
    try {
      await sayimYaz(k.id, 1, h);
      assert.deepEqual(uyarilar.splice(0), []);
    } finally { await ayar('uyari-girenden-fazla', true); }
  });
  test('partilere dağıtılmış işte sınır partinin kendi payıdır', async () => {
    const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
    await say(k.id, 9);
    const [ana, oteki] = await dagit(k.id, [6, 3]) as [number, number];
    await basla(ana, 20);
    await sayimYaz(ana, 5);
    await basla(oteki, 20);
    uyarilar.splice(0);
    await sayimYaz(ana, 1, h);
    assert.equal(uyarilar.splice(0).length, 1);
    await sayimYaz(oteki, 1, h);
    assert.deepEqual(uyarilar.splice(0), []);
  });
  test('hurdanın parçası gelen hâldense azaltma hurdaya dokunmaz; sayım kaydı her durumda aynı kalır', async () => {
    const k = await op20(7);
    await sayimYaz(k.id, 1, h);
    const once = (await hareketler(k)).length;
    await sayimYaz(k.id, -1);
    assert.deepEqual((await hareketler(k)).slice(once).filter((x) => x.neden === 'fire' || x.tur === 'geri_alma'), []);
    const x = await op20();
    await sayimYaz(x.id, 1, h);
    const kayit = () => o().sahip.sorgu("SELECT id, kisi_id, hurda_nedeni_id, adet, zaman::text FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda' ORDER BY id", [x.id]);
    const ilk = await kayit();
    assert.equal(ilk.length, 1);
    await sayimYaz(x.id, -1);
    assert.deepEqual(await kayit(), ilk);
  });
  test('kalite kararıyla hurda olan parçanın çıkışı yerinde kalır; yalnız elle girilen hurda düzelir', async () => {
    const kos = async (dizi: readonly Girdi[]): Promise<string[]> => {
      const k = await op20(8);
      await karar(await hatali(k.id, 1), 'hurda');
      const kararin = () => o().sahip.sorgu<{ id: number }>(`SELECT h.id FROM stok_hareketi h WHERE h.malzeme_id = $1 AND h.cikis_nedeni = 'fire' AND h.aciklama LIKE '%hatalı adım%'
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) ORDER BY h.id`, [k.ham]);
      const ilk = await kararin();
      assert.ok(ilk.length > 0, 'kararın çıkışı var');
      await yaz(k.id, dizi);
      assert.deepEqual(await kararin(), ilk);
      return hal(k);
    };
    assert.deepEqual(await kos(ONCE_HURDA), await kos(DOGRU));
  });
  test('iki lotlu işte hurda, sayılmış parçasının lotundan düşmeye devam eder', async () => {
    const kos = async (dizi: readonly Girdi[]): Promise<unknown[]> => {
      const k = await kur({ stok: '0' });
      for (const [lot, miktar] of [['A', 20], ['B', 25]] as const) {
        const p = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3) RETURNING id', [k.ham, yonetici(), `ORN-${lot}-${k.ham}`]))!.id;
        await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris, parti_id) VALUES ($1, $2, 'serbest', $3, now(), $4)", [k.ham, k.konum, miktar, p]);
      }
      await op20(9, k);
      await yaz(k.id, dizi);
      const lotlar = await o().sahip.sorgu(`SELECT left(p.lot_no, 5) AS lot, split_part(s.kaynak_adim, '-o', 2) AS hal, sum(b.miktar)::float8 AS m FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN recete_rota_statu s ON s.id = b.statu_id
        WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2 ORDER BY 1, 2`, [k.ham]);
      const fire = await o().sahip.sorgu(`SELECT left(p.lot_no, 5) AS lot, split_part(s.kaynak_adim, '-o', 2) AS hal, h.miktar::float8 AS m FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id LEFT JOIN recete_rota_statu s ON s.id = h.kaynak_statu_id
        WHERE h.malzeme_id = $1 AND h.cikis_nedeni = 'fire' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [k.ham]);
      return [lotlar, fire];
    };
    assert.deepEqual(await kos(ONCE_HURDA), await kos(DOGRU));
  });
  test('"Malzeme istasyonda yok" Durdur iken de aynı sonuç', async () => {
    await ayar('terminal-malzeme-yok', 'durdur');
    try {
      const x = await op20(), y = await op20();
      await yaz(x.id, DOGRU);
      await yaz(y.id, ONCE_HURDA);
      assert.deepEqual(await hal(y), await hal(x));
    } finally { await ayar('terminal-malzeme-yok', 'gec'); }
  });
  test('iki parti aynı anda azaltır, hurda da aynı anda girilir; sıralı girilmişle aynıdır', async () => {
    const kos = async (birlikte: boolean): Promise<string[]> => {
      const k = await kur({ adet: 12, stok: '60' });
      await say(k.id, 12);
      const [a, b, c] = await dagit(k.id, [4, 4, 4]) as [number, number, number];
      for (const e of [a, b, c]) { await basla(e, 20); await sayimYaz(e, 3); }
      for (const e of [a, b]) await sayimYaz(e, 1, h);
      const isler = [() => sayimYaz(a, -1), () => sayimYaz(b, -1), () => sayimYaz(c, 1, h)];
      if (birlikte) await Promise.all(isler.map((i) => i())); else for (const i of isler) await i();
      await sayimYaz(c, -1);
      for (const e of [a, b, c]) await bitir(e);
      return hal(k);
    };
    const sirali = await kos(false);
    for (let i = 0; i < 3; i += 1) assert.deepEqual(await kos(true), sirali);
  });
  test('azaltmada hurdanın yeniden düşmesi, daha önce bildirilen eksiği ikinci kez uyarmaz', async () => {
    const k = await kur({ adimlar: [
      { op: 5, dal: 'B', oncul: [], ikinci: '2' }, { op: 10, dal: 'A', oncul: [], ham: '6', carpan: 3 }, { op: 12, dal: 'A', oncul: [10], carpan: 3 }, { op: 30, oncul: [5, 12] }], adet: 4, stok: '24' });
    await verildi(k, '24');
    await say(k.id, 4, 0, 5);
    await say(k.id, 12, 0, 10);
    const isler = await dagit(k.id, [2, 1, 1]) as [number, number, number];
    for (const [i, id] of isler.entries()) await say(id, [6, 3, 3][i]!, 0, 12);
    await basla(isler[0], 30);
    await sayimYaz(isler[0], 1, 'hurda');
    uyarilar.splice(0);
    await sayimYaz(isler[0], 2);
    assert.equal(uyarilar.splice(0).length, 1);
    for (const id of isler.slice(1)) await basla(id, 30);
    uyarilar.splice(0);
    await sayimYaz(isler[0], -1);
    assert.deepEqual(uyarilar.splice(0), []);
    await sayimYaz(isler[0], -1, 'hurda');
    assert.deepEqual([uyarilar.splice(0), await stok(k.ham)], [[], {}]);
  });
});
