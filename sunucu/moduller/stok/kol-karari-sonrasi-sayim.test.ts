// 5751: bölünen işin kolunda ayrılan parça kabul edilince sonraki adımı bekleyen lotu üst işin adına açılır. O adımı geçmiş lot, üst işin
// sayımında aday değildir: sayım kart istemez. 5750, 5756: lotunun bir kısmı reddedilmiş kolda ölçümle ya da sayılandan ayrılan parça sayılmış sağlamdır; kırmızı
// kolun payında kalır ve kabulle kalkar. Rota OP 10, 20, 30. Adetler [serbest, bekleyen, red, şartlı]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hataliKarariVer, isEmriKaynagiYaz } from '../uretim-emirleri/disari.ts';
import { basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

describe('5750, 5751, 5756 kolda ayrılan parçanın kararından sonra (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = basOperasyonOrtami('stok_kol_sayim');
  const { halde, o, olur } = t;
  const adim = async (id: number, op: number): Promise<{ id: number; sira: number; makine: number }> => (await o().vt.tek<{ id: number; sira: number; makine: number }>(
    'SELECT id::int AS id, sira::int AS sira, makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2 ORDER BY sira DESC LIMIT 1', [id, op]))!;
  // Kolun lotu: ret `adet` parçayı kızartır, kabul yeniden sunulanı bırakır.
  const lot = async (kol: Emir, karar: 'ret' | 'kabul', adet: number): Promise<void> => {
    const g = { uretimEmriId: kol.id, isEmriId: (await adim(kol.id, 20)).id, istasyonId: kol.ist.id, kisiId: (await t.kisi('yonetici')).id, adet: String(adet) }, ret = `ORN-R-${String(kol.id)}`;
    await (karar === 'ret' ? t.tx((db) => istasyonLotKarari(db, { ...g, karar, lotNo: ret })) : t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...g, lotNo: `ORN-YENI-${String(kol.id)}`, redler: [ret] })));
  };
  // 9 parça OP 10'u geçer; 4'ü OP 20'de kola ayrılır, kolun lotunun `reddedilen` kadarı kızarır, kol 2'sini sayar, ikisi ölçümle ayrılır ve karar alır.
  // ayirma: ikisi ölçümle ya da operatörün sayılmış sağlamdan ayırmasıyla ayrılır. kisim: karar parça parça verilir.
  const kur = async (karar: HataliKarari, { reddedilen = 0, lotlu = true, ayirma = 'olcum', kisim = false, say = ayirma === 'sayilmadan' ? 1 : 2, ayir = say }: { reddedilen?: number; lotlu?: boolean; ayirma?: 'olcum' | 'saglamdan' | 'sayilmadan'; kisim?: boolean; say?: number; ayir?: number } = {}): Promise<{ e: Emir; kol: Emir }> => {
    const e = await t.ac({ es: true, baslat: 10, ...(lotlu ? { lotlu: true as const } : {}) }), yonetici = await t.kisi('yonetici');
    await t.yurut(e, '10+9');
    await t.hamKalsin(e, 0);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 9 WHERE uretim_emri_id = $1 AND op_no = 10", [e.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 9 WHERE id = $1', [e.id]);
    const surum = (await o().vt.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [e.id]))!.s;
    const c = await olur(t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: (await adim(e.id, 20)).sira, adet: 4, surum, birlesmeOpNo: 30 }));
    const kol = { ...e, id: c.altEmirId }, is = (await adim(kol.id, 20)).id, makineId = await t.makineEkle(e.ist.id);
    await t.tx((db) => isEmriKaynagiYaz(db, yonetici, is, { tur: 'makine', id: makineId }));
    if (reddedilen > 0) await lot(kol, 'ret', reddedilen);
    await t.adimaBasla(kol, 20);
    await t.adimaSay(kol, 20, say);
    if (ayirma === 'olcum') {
      const { makine } = await adim(kol.id, 20), { id } = await t.dogru(await t.olc(kol, false, { op: 20, makine }));
      await olur(t.karar(id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' }));
      await t.olc(kol, true, { op: 20, makine });
    } else await olur(t.istek('operator', 'POST', `/uretim-emirleri/${String(kol.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: ayir, isEmriId: is, ...(ayirma === 'saglamdan' ? { saglamdan: true } : {}) }));
    let kayit = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [kol.id]))!.id;
    for (const beklenenAdet of kisim ? Array.from({ length: ayir }, (_x, n) => ayir - n) : [ayir]) {
      const { kalan } = await t.tx((db) => hataliKarariVer(db, yonetici, kayit, { karar, not: 'ORN not', ncrKimlik: null, beklenenAdet, ...(kisim ? { adet: 1 } : {}) }));
      kayit = kalan?.kayitId ?? kayit;
    }
    return { e, kol };
  };

  for (const [karar, ilk, son] of [['kabul', [2, 0, 0, 0], [9, 0, 0, 0]], ['sartli_kabul', [0, 0, 0, 2], [7, 0, 0, 2]]] as const) {
    test(`${karar}: üst iş kart okutmadan sayar, sayım kendi lotuna yazılır`, async () => {
      const { e, kol } = await kur(karar);
      assert.deepEqual([await halde(10), await halde(20)], [[7, 0, 0, 0], ilk]);
      await t.adimaBasla(e, 20);
      await t.adimaSay(e, 20, 5);
      await t.adimaSay(kol, 20, 2);
      assert.deepEqual([await halde(10), await halde(20)], [[0, 0, 0, 0], son]);
      const lotlar = await o().vt.sorgu<{ m: number }>(
        `SELECT sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
          WHERE r.uretim_emri_id = $1 AND b.miktar <> 0 GROUP BY r.id ORDER BY 1`, [e.id]);
      assert.deepEqual(lotlar.map((x) => x.m), [2, 5], 'kararla ayrılan ikisi kendi lotunda kalır');
    });
  }
  test('sayılacak parça kalmayınca fazla sayımın lotu yine sorulur', async () => {
    const { e } = await kur('kabul');
    await t.adimaBasla(e, 20);
    await t.adimaSay(e, 20, 5);
    await assert.rejects(t.adimaSay(e, 20, 1), /birden çok üretim lotu/u);
  });
  for (const lotlu of [true, false]) for (const [karar, adet, once, sonra] of [
    ['hurda', 2, [[6, 0, 1, 0], [0, 0, 0, 0]], [[7, 0, 0, 0], [0, 0, 0, 0]]],
    ['red', 2, [[6, 0, 3, 0], [0, 0, 0, 0]], [[7, 0, 2, 0], [0, 0, 0, 0]]],
    ...(lotlu ? [['kabul', 4, [[6, 0, 1, 0], [2, 0, 0, 0]], [[7, 0, 0, 0], [2, 0, 0, 0]]]] : []),
  ] as [HataliKarari, number, number[][], number[][]][]) test(`lot akışı ${lotlu ? 'açık' : 'kapalı'}, ${karar}: kolun yeniden kabulü reddedilmiş parçasını bırakır`, async () => {
    const { kol } = await kur(karar, { reddedilen: 1, lotlu });
    assert.deepEqual([await halde(10), await halde(20)], once);
    await lot(kol, 'kabul', adet);
    assert.deepEqual([await halde(10), await halde(20)], sonra);
  });
  // 5750: kısım kısım karar kaydı böler, ayırma tektir. 5756: operatörün sayılmış sağlamdan ayırdığı da kırmızıdan gitmez.
  for (const lotlu of [true, false]) for (const [ayirma, kisim] of [['olcum', true], ['saglamdan', false], ['saglamdan', true]] as const) {
    test(`lot akışı ${lotlu ? 'açık' : 'kapalı'}, ${ayirma}${kisim ? ', kısım kısım' : ''} hurda: kolun yeniden kabulü reddedilmiş parçasını bırakır`, async () => {
      const { kol } = await kur('hurda', { reddedilen: 1, lotlu, ayirma, kisim });
      assert.deepEqual([await halde(10), await halde(20)], [[6, 0, 1, 0], [0, 0, 0, 0]]);
      await lot(kol, 'kabul', 2);
      assert.deepEqual([await halde(10), await halde(20)], [[7, 0, 0, 0], [0, 0, 0, 0]]);
    });
  }
  test('5756: sayılmadan ayrılıp hurda olan parça kırmızıdan gider, kabulden sonra kırmızı kalmaz', async () => {
    const { kol } = await kur('hurda', { reddedilen: 1, ayirma: 'sayilmadan' });
    assert.deepEqual([await halde(10), await halde(20)], [[7, 0, 0, 0], [1, 0, 0, 0]]);
    await lot(kol, 'kabul', 3);
    assert.deepEqual([await halde(10), await halde(20)], [[7, 0, 0, 0], [1, 0, 0, 0]]);
  });
  // 5717: sayılmış sağlamdan ayrılan, lotun reddettiği değildir; "red" denince kırmızı olur ve kabul onu bırakmaz.
  for (const lotlu of [true, false]) for (const kisim of [false, true]) test(`lot akışı ${lotlu ? 'açık' : 'kapalı'}, saglamdan${kisim ? ', kısım kısım' : ''} red: ayrılanın hepsi kırmızı olur, kabul yalnız lotun reddini kaldırır`, async () => {
    const { kol } = await kur('red', { reddedilen: 1, lotlu, ayirma: 'saglamdan', kisim });
    assert.deepEqual([await halde(10), await halde(20)], [[6, 0, 3, 0], [0, 0, 0, 0]]);
    await lot(kol, 'kabul', 2);
    assert.deepEqual([await halde(10), await halde(20)], [[7, 0, 2, 0], [0, 0, 0, 0]]);
  });
  // Kısım kısım "red": lotun kırmızısını yalnız bir kısım kendine sayar, ötekiler kendi adına kırmızı olur; kalanlar sayılabilir.
  for (const lotlu of [true, false]) for (const [ayirma, say, ayir, once, sonra] of [
    ['sayilmadan', 2, 2, [[5, 0, 2, 0], [2, 0, 0, 0]], [[0, 0, 2, 0], [7, 0, 0, 0]]], ['saglamdan', 4, 4, [[5, 0, 4, 0], [0, 0, 0, 0]], [[0, 0, 4, 0], [5, 0, 0, 0]]],
  ] as const) test(`lot akışı ${lotlu ? 'açık' : 'kapalı'}, ${ayirma} ${String(ayir)}, kısım kısım red: hepsi kırmızı olur, üst iş kendi parçasını sayar`, async () => {
    const { e } = await kur('red', { reddedilen: 1, lotlu, ayirma, kisim: true, say, ayir });
    assert.deepEqual([await halde(10), await halde(20)], once);
    await t.adimaBasla(e, 20);
    await t.adimaSay(e, 20, 5);
    assert.deepEqual([await halde(10), await halde(20)], sonra);
  });
});
