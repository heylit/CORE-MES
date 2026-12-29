import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ellePayiOrtami, type DalAdimi } from './elle-payi-ortak.test.ts';

// 5055: iki dalı aynı karttan gelen birleşme azaltılınca her dalın parçası kendi hâline döner; biri ötekinin yerine geri verilmez.
// OP10 (dal A) 4 kg, OP20 (dal B) 1 kg, OP30 birleşme; 9 adet, 45 kg. Veriler uydurmadır.
const DALLAR: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '4' }, { op: 20, dal: 'B', oncul: [], ham: '1' }, { op: 30, oncul: [10, 20] }];
describe('5055 aynı karttan gelen iki dalda birleşme sayımını azaltma (gerçek PostgreSQL)', () => {
  const { o, uyarilar, kanalSec, kur, verildi, dagit, kolAyir, sayimYaz, basla, bitir, say, stok, denkMi } = ellePayiOrtami('stok_dalli_ayni_kart');
  const dallariSay = async (id: number, adet: number): Promise<void> => { await say(id, adet, 0, 10); await say(id, adet, 0, 20); };
  // Hammadde (hâlsiz) ve dalların hâllerindeki miktar; hâl, dalın ilk sayımında açılır, A dalı önce sayılır.
  const halleri = async (malzemeId: number): Promise<number[]> => {
    const s = await stok(malzemeId);
    return [s['null'] ?? 0, ...Object.keys(s).filter((h) => h !== 'null').sort((a, b) => Number(a) - Number(b)).map((h) => s[h]!)];
  };
  const azaltipSay = async (id: number, adet: number, azalan: number): Promise<void> => {
    await basla(id, 30);
    await sayimYaz(id, adet - 1);
    await sayimYaz(id, -azalan);
    await sayimYaz(id, azalan);
    await bitir(id);
  };

  // Birleşmesi 9 sayılmış iş; dallar 9'ar parçadır.
  const birlesmesiSayili = async (adimlar = DALLAR, g: { stok?: string } = {}) => {
    const k = await kur({ adimlar, ...g });
    for (const a of adimlar.slice(0, -1)) await say(k.id, 9, 0, a.op);
    await basla(k.id, 30);
    await sayimYaz(k.id, 8);
    return k;
  };
  const hal = async (malzemeId: number): Promise<number[]> => (await o().sahip.sorgu<{ s: number }>(
    `SELECT DISTINCT hedef_statu_id AS s FROM stok_hareketi WHERE malzeme_id = $1 AND hedef_statu_id IS NOT NULL ORDER BY 1`, [malzemeId])).map((x) => x.s);
  // Hareket defteri yalnız ekleme alır; eski ya da eksik yazılmış çıkış denetim kapatılarak kurulur.
  const defteriBoz = async (sql: string, deger: unknown[]): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez');
    try { await o().sahip.sorgu(sql, deger); } finally { await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez'); }
  };
  const cikisHali = (id: number, malzemeId: number, eski: number, yeni: number | null) => defteriBoz(
    `UPDATE stok_hareketi h SET kaynak_statu_id = $4 WHERE tur = 'cikis' AND uretim_emri_id = $1 AND malzeme_id = $2 AND kaynak_statu_id = $3
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [id, malzemeId, eski, yeni]);

  for (const kanal of ['ret', 'terminal'] as const) describe(kanal, () => {
    test('K1, K2: 9 sayılır, 5 azaltılır; A dalı 20, B dalı 5 kg kendi hâlinde durur, yeniden sayınca biter', async () => {
      kanalSec(kanal);
      const k = await kur({ adimlar: DALLAR });
      await dallariSay(k.id, 9);
      await basla(k.id, 30);
      await sayimYaz(k.id, 8);
      await sayimYaz(k.id, -5);
      assert.deepEqual(await halleri(k.ham), [0, 20, 5]);
      await sayimYaz(k.id, 5);
      await bitir(k.id);
      await denkMi(k);
    });
    test('K4: birleşme bütünüyle geri alınır, 36 ve 9 kg döner', async () => {
      kanalSec(kanal);
      const k = await kur({ adimlar: DALLAR });
      await dallariSay(k.id, 9);
      await basla(k.id, 30);
      await sayimYaz(k.id, 8);
      await sayimYaz(k.id, -9);
      assert.deepEqual(await halleri(k.ham), [0, 36, 9]);
      await sayimYaz(k.id, 9);
      await bitir(k.id);
      await denkMi(k);
    });
    test('K3: ayrılıp birleşen kolda ve partilerde aynı', async () => {
      kanalSec(kanal);
      const k = await kur({ adimlar: DALLAR });
      await say(k.id, 9, 0, 10);
      const kol = await kolAyir(k.id, 2, 7);
      await say(k.id, 2, 0, 20);
      await say(kol, 7, 0, 20);
      await azaltipSay(k.id, 9, 5);
      await denkMi(k);
      const p = await kur({ adimlar: DALLAR });
      for (const [e, n] of (await dagit(p.id, [5, 4])).map((x, i) => [x, [5, 4][i]!] as const)) { await dallariSay(e, n); await azaltipSay(e, n, 2); }
      await denkMi(p);
    });
    test('K5: birleşme aynı karttan hammadde de çekerse üç kalem de kendi hâline döner', async () => {
      kanalSec(kanal);
      const k = await kur({ stok: '54', adimlar: [DALLAR[0]!, DALLAR[1]!, { ...DALLAR[2]!, ham: '1' }] });
      await dallariSay(k.id, 9);
      await basla(k.id, 30);
      await sayimYaz(k.id, 8);
      await sayimYaz(k.id, -5);
      assert.deepEqual(await halleri(k.ham), [5, 20, 5]);
      await sayimYaz(k.id, 5);
      await bitir(k.id);
      await denkMi(k);
    });
    for (const elle of ['19', '41']) test(`K11: ${elle} kg elle verilmiş`, async () => {
      kanalSec(kanal);
      const k = await kur({ adimlar: DALLAR });
      await verildi(k, elle);
      await dallariSay(k.id, 9);
      await azaltipSay(k.id, 9, 5);
      await denkMi(k);
    });
    test('K7: B dalı mamul başına 2 parça verir', async () => {
      kanalSec(kanal);
      const k = await kur({ stok: '54', adimlar: [DALLAR[0]!, { ...DALLAR[1]!, carpan: 2 }, DALLAR[2]!] });
      await say(k.id, 9, 0, 10);
      await say(k.id, 18, 0, 20);
      const [, , b] = await halleri(k.ham);
      await basla(k.id, 30);
      await sayimYaz(k.id, 8);
      const kalan = await stok(k.ham);
      await sayimYaz(k.id, -5);
      assert.deepEqual(await halleri(k.ham), [kalan['null'] ?? 0, 20, (b! * 5) / 9]);
      await sayimYaz(k.id, 5);
      await bitir(k.id);
      await denkMi(k, kalan['null'] ?? 0);
    });
    // Düzeltmeden önce azaltılıp karışmış iş: B'nin 4 kg'lık çıkışı A'nınki olarak durur, B'nin parçası stokta kalmıştır.
    const karismis = async () => {
      const k = await birlesmesiSayili();
      await sayimYaz(k.id, -5);
      const [a, b] = await hal(k.ham) as [number, number];
      await cikisHali(k.id, k.ham, b, a);
      for (const t of ['stok_bakiye', 'stok_rezerve']) await o().sahip.sorgu(`UPDATE ${t} SET miktar = miktar + CASE WHEN statu_id = $2 THEN -4 ELSE 4 END WHERE malzeme_id = $1 AND statu_id IN ($2, $3)`, [k.ham, a, b]);
      assert.deepEqual(await halleri(k.ham), [0, 16, 9]);
      return k;
    };
    test('K8a: eskiden karışmış iş bütünüyle geri alınınca bütün miktar döner, yeniden sayınca biter', async () => {
      kanalSec(kanal);
      const k = await karismis();
      await sayimYaz(k.id, -4);
      assert.deepEqual(await halleri(k.ham), [0, 36, 9]);
      await sayimYaz(k.id, 9);
      await bitir(k.id);
      await denkMi(k);
    });
    test('K8a: karışmış iş kısmen azaltılınca B dalının eksiği yalnız A dalının fazlasından tamamlanır', async () => {
      kanalSec(kanal);
      const k = await karismis();
      await sayimYaz(k.id, -2);
      assert.deepEqual(await halleri(k.ham), [0, 26, 9]);
    });
    test('K8b: B dalının çıkışı hiç yazılmamışsa A dalınınkinden tamamlanmaz', async () => {
      kanalSec(kanal);
      const k = await birlesmesiSayili();
      const [, b] = await hal(k.ham) as [number, number];
      await defteriBoz("UPDATE stok_hareketi SET cikis_nedeni = 'fire' WHERE tur = 'cikis' AND uretim_emri_id = $1 AND kaynak_statu_id = $2", [k.id, b]);
      await sayimYaz(k.id, -5);
      assert.deepEqual(await halleri(k.ham), [0, 20]);
    });
    test('K8b: aynı kartı hammadde olarak düşen başka adımın çıkışı da verilmez', async () => {
      kanalSec(kanal);
      const k = await birlesmesiSayili([{ op: 10, dal: 'A', oncul: [], ikinci: '1' }, { op: 20, dal: 'B', oncul: [], ham: '4', ikinci: '1' }, DALLAR[2]!], { stok: '36' });
      const [a] = await hal(k.ikinci) as [number];
      await defteriBoz("UPDATE stok_hareketi SET cikis_nedeni = 'fire' WHERE tur = 'cikis' AND uretim_emri_id = $1 AND malzeme_id = $2 AND kaynak_statu_id = $3", [k.id, k.ikinci, a]);
      await sayimYaz(k.id, -5);
      assert.deepEqual([await stok(k.ikinci), await halleri(k.ham)], [{}, [0, 20]]);
    });
    test('K8c: hâli sayımdan sonra açılan dalın hâlsiz çıkışı düştüğü hâle döner', async () => {
      kanalSec(kanal);
      const k = await birlesmesiSayili();
      const [a] = await hal(k.ham) as [number, number];
      await cikisHali(k.id, k.ham, a, null);
      await sayimYaz(k.id, -9);
      assert.deepEqual(await halleri(k.ham), [36, 9]);
    });
    test('K10: birleşmenin hurdası geri alınınca iki dalın payı kendi hâline döner', async () => {
      kanalSec(kanal);
      const k = await kur({ adimlar: DALLAR });
      await dallariSay(k.id, 9);
      await basla(k.id, 30);
      await sayimYaz(k.id, 3, 'hurda');
      assert.deepEqual(await halleri(k.ham), [0, 20, 5]);
      await sayimYaz(k.id, -1, 'hurda');
      assert.deepEqual(await halleri(k.ham), [0, 24, 6]);
      await sayimYaz(k.id, 6);
      await bitir(k.id);
      await denkMi(k);
    });
    test('K10: hurdanın bir dalı hâlsiz stoktan düşmüşse oraya döner', async () => {
      kanalSec(kanal);
      const k = await kur({ stok: '48', adimlar: DALLAR });
      await say(k.id, 9, 0, 10);
      await say(k.id, 9, 0, 20);
      const [, b] = await hal(k.ham) as [number, number];
      for (const t of ['stok_bakiye', 'stok_rezerve']) await o().sahip.sorgu(`DELETE FROM ${t} WHERE malzeme_id = $1 AND statu_id = $2`, [k.ham, b]);
      await basla(k.id, 30).catch(() => undefined);
      uyarilar.splice(0);
      const once = await stok(k.ham);
      await sayimYaz(k.id, 3, 'hurda');
      assert.notDeepEqual(await stok(k.ham), once);
      const topla = async (): Promise<number> => Math.round(Object.values(await stok(k.ham)).reduce((t, m) => t + Number(m), 0) * 1000) / 1000;
      const kalan = await topla();
      await sayimYaz(k.id, -1, 'hurda');
      assert.equal(await topla(), kalan + 5);
      await sayimYaz(k.id, -2, 'hurda');
      assert.deepEqual(await stok(k.ham), once);
    });
    test('K12: art arda azaltıp artırma (9, 7, 4, 6, 5, 9)', async () => {
      kanalSec(kanal);
      const k = await birlesmesiSayili();
      let adet = 9;
      for (const yeni of [7, 4, 6, 5]) {
        await sayimYaz(k.id, yeni - adet);
        adet = yeni;
        assert.deepEqual(await halleri(k.ham), [0, (9 - adet) * 4, 9 - adet]);
      }
      await sayimYaz(k.id, 4);
      await bitir(k.id);
      await denkMi(k);
    });
    test('K13: üç dal aynı karttan', async () => {
      kanalSec(kanal);
      const uc: DalAdimi[] = [DALLAR[0]!, DALLAR[1]!, { op: 25, dal: 'C', oncul: [], ham: '2' }, { op: 30, oncul: [10, 20, 25] }];
      const k = await birlesmesiSayili(uc, { stok: '63' });
      await sayimYaz(k.id, -5);
      assert.deepEqual(await halleri(k.ham), [0, 20, 5, 10]);
      await sayimYaz(k.id, 5);
      await bitir(k.id);
      await denkMi(k);
    });
  });
  test('K9: onaylı eksiyle sayılmış dal önce kendi eksisini kapatır', async () => {
    kanalSec('terminal');
    const k = await kur({ adimlar: DALLAR });
    await dallariSay(k.id, 9);
    const [, b] = await hal(k.ham) as [number, number];
    for (const t of ['stok_bakiye', 'stok_rezerve']) await o().sahip.sorgu(`UPDATE ${t} SET miktar = miktar - 3 WHERE malzeme_id = $1 AND statu_id = $2`, [k.ham, b]);
    await basla(k.id, 30);
    await sayimYaz(k.id, 8);
    assert.deepEqual(await stok(k.ham), { [String(b)]: -3 });
    uyarilar.splice(0);
    await sayimYaz(k.id, -5);
    assert.deepEqual(await halleri(k.ham), [0, 20, 2]);
    await sayimYaz(k.id, 5);
    assert.deepEqual(await stok(k.ham), { [String(b)]: -3 });
    uyarilar.splice(0);
  });
});
