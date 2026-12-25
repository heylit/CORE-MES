import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MalzemeIhtiyaciCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { emirBaslat, emirSayim } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';

// 5026: OP10'un çıktısı yarı mamul kartıysa işin kendi yaptığı kart hazır stok sayılıp hammadde eksiğini gizlemez. 9 adet x 5 kg.
// K numaraları kabul maddeleri, T numaraları bakışın test satırlarıdır. Veriler uydurmadır.
describe('5026 çıktısı yarı mamul kartı olan adımda malzeme ihtiyacı (gerçek PostgreSQL)', () => {
  const t = ellePayiOrtami('kart_ihtiyaci');
  const { kur, basla, sayimYaz, bitir, dagit, kolAyir, istek, o, kim } = t;
  let no = 700;
  type Kartli = Dizi & { kart: number; depo: number };
  const kartliKur = async (g: Parameters<typeof kur>[0] = {}): Promise<Kartli> => {
    const k = await kur({ statusuz: true, ...g });
    no += 1;
    const y = t.yonetici();
    const kart = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'yarimamul', 'EP-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`ym-${String(no)}`, no, JSON.stringify({ id: `ym-${String(no)}`, com: { ad: 'Yarı parça', birim: 'adet' } }), y]))!.no;
    const rev = (await o().sahip.tek<{ r: number }>('SELECT kaynak_rota_revizyonu_id AS r FROM uretim_emri WHERE id = $1', [k.id]))!.r;
    for (const op of [10, 20, 30]) {
      await o().sahip.sorgu('INSERT INTO rota_adim_ciktisi (adim_id, cikti_malzeme_id) SELECT id, $3 FROM rota_adimi WHERE revizyon_id = $1 AND op_no = $2', [rev, op, op === 10 ? kart : null]);
    }
    for (const [alanlar, kisi] of [
      ["durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now()", y], ["durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now()", kim('planlama').id],
      ["durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = now()", y],
    ] as const) await o().sahip.sorgu(`UPDATE rota_revizyonu SET ${alanlar} WHERE id = $1`, [rev, kisi]);
    const depo = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1"))!.id;
    return { ...k, kart, depo };
  };
  const sahipsiz = (k: Kartli, miktar: number, konum = k.depo) =>
    o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', $3, now())", [k.kart, konum, miktar]);
  const oku = async <T>(yol: string): Promise<T> => {
    const c = await istek<T>('yonetici', 'GET', yol);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  // Emir başına [brüt, verilen, stoktan, alınacak]; satırı olmayan emir yoktur.
  const ihtiyac = async (k: Kartli): Promise<Record<number, number[]>> => Object.fromEntries((await oku<MalzemeIhtiyaciCevabi>('/recete-rota/malzeme-ihtiyaci')).emirler
    .flatMap((e) => e.hammadde.filter((h) => h.malzemeNo === k.ham).map((h) => [e.emirId, [h.brut, h.verilen, h.stoktan, h.alinacak].map(Number)])));
  const mrpNeti = async (k: Kartli): Promise<number> => (await oku<MrpIhtiyaciCevabi>('/plan/mrp-ihtiyaci')).satirlar.find((x) => x.malzeme.id === k.ham)?.net ?? 0;
  const yarim = async (id: number): Promise<void> => { await basla(id); await sayimYaz(id, 3); };

  test('K1, K7 (T1): işin yaptığı parça malzemesini iki kez düşürmez; sayım azalınca, bitince ve bitiş geri alınınca', async () => {
    const k = await kartliKur();
    await yarim(k.id);
    assert.deepEqual(await ihtiyac(k), { [k.id]: [45, 20, 25, 0] }, 'OP10 4/9');
    await sayimYaz(k.id, -2);
    assert.deepEqual(await ihtiyac(k), { [k.id]: [45, 10, 35, 0] }, 'OP10 2/9');
    await sayimYaz(k.id, 7);
    await bitir(k.id);
    assert.deepEqual(await ihtiyac(k), { [k.id]: [45, 45, 0, 0] }, 'OP10 bitti');
    await yarim(k.id);
    assert.deepEqual(await ihtiyac(k), { [k.id]: [45, 45, 0, 0] }, 'OP20 4/9');
    const e = await kartliKur();
    await basla(e.id);
    await sayimYaz(e.id, 7);
    await bitir(e.id);
    const op10 = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [e.id]))!.id;
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(op10)}/bitisi-geri-al`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await ihtiyac(e), { [e.id]: [45, 40, 5, 0] }, 'kısa biten OP10 yeniden açıldı');
  });

  test('K1: OP10 sürerken OP20 de sayılırsa ilerleyen parça malzemeyi yine düşürmez', async () => {
    const k = await kartliKur({ stok: '35' });
    await yarim(k.id);
    const op20 = (await o().sahip.tek<{ id: number }>("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 20 RETURNING id", [k.id]))!.id;
    await t.tx((db) => emirBaslat(db, kim('operator'), k.id, undefined, undefined, op20, { refakatPartisiId: null, gerekce: 'ORN gerekce' }));
    await t.tx((db) => emirSayim(db, kim('operator'), k.id, { tur: 'saglam', adet: 3 }, { ilkParca: 'gerekmez', isEmriId: op20 }));
    assert.deepEqual([await ihtiyac(k), await mrpNeti(k)], [{ [k.id]: [45, 20, 15, 10] }, 10]);
  });

  test('K2 (T1): malzeme azsa eksik görünür, MRP ile aynıdır', async () => {
    const k = await kartliKur({ stok: '35' });
    await yarim(k.id);
    assert.deepEqual([await ihtiyac(k), await mrpNeti(k)], [{ [k.id]: [45, 20, 15, 10] }, 10]);
  });

  test('K3, T8 (Risk 3): depodaki sahipsiz kart yapılmamış kısmı karşılar; kullanıldıktan sonra yeniden istenmez', async () => {
    const k = await kartliKur();
    await sahipsiz(k, 3);
    assert.deepEqual(await ihtiyac(k), { [k.id]: [30, 0, 30, 0] });
    // Bilinen ayrım: MRP sahipsiz ara kartı düşmez, 45 ister (5026 dışı).
    await yarim(k.id);
    assert.deepEqual(await ihtiyac(k), { [k.id]: [30, 20, 10, 0] }, 'OP10 4/9');
    await sayimYaz(k.id, 2);
    assert.deepEqual(await ihtiyac(k), { [k.id]: [30, 30, 0, 0] }, 'OP10 6/9: üç kartla dokuz olur');
  });

  test('K4 (T2): sahipsiz kart gerekenden çoksa hammadde istenmez', async () => {
    const k = await kartliKur();
    await sahipsiz(k, 20);
    assert.deepEqual(await ihtiyac(k), {});
  });

  test('T6: işin parçası fasonda ya da işe ayrılmışken sahipsiz kart hazır kalır', async () => {
    const k = await kartliKur();
    await sahipsiz(k, 3);
    await yarim(k.id);
    assert.equal((await o().sahip.tek<{ m: number }>('SELECT miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [k.kart, k.id]))?.m, 4, 'işin parçası ona ayrılıdır');
    const depo = (await o().sahip.tek<{ d: number }>('SELECT depo_id AS d FROM stok_konum WHERE id = $1', [k.depo]))!.d;
    const fason = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) VALUES ($1, 'EP-FSN-5026', 'fason') RETURNING id", [depo]))!.id;
    // Gidiş gibi: işin adıyla hareket yazılır, fasondaki parçanın işi oradan bilinir (4889).
    await o().sahip.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id, akis) VALUES ('transfer', pg_current_xact_id(), $5, 'fason') RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kisi_id, uretim_emri_id, kaynak_konum_id, hedef_konum_id, kaynak_kalite_durumu, hedef_kalite_durumu, parti_id, parti_secimi)
           SELECT 'transfer', malzeme_id, miktar, $5, $4, $2, $3, kalite_durumu, kalite_durumu, parti_id, CASE WHEN parti_id IS NULL THEN NULL ELSE 'kisi' END
             FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar > 0 RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [k.kart, k.konum, fason, k.id, t.yonetici()]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $3 WHERE malzeme_id = $1 AND konum_id = $2', [k.kart, k.konum, fason]);
    assert.deepEqual(await ihtiyac(k), { [k.id]: [30, 20, 10, 0] });
  });

  test('K6 (T5): hurda parça kendi yapılan sayılmaz, yeni malzeme istetmez', async () => {
    const k = await kartliKur();
    await basla(k.id);
    await sayimYaz(k.id, 6);
    await sayimYaz(k.id, 2, 'hurda');
    await bitir(k.id);
    assert.deepEqual(await ihtiyac(k), { [k.id]: [45, 45, 0, 0] }, 'OP10: 7 sağlam, 2 hurda');
    await basla(k.id);
    await sayimYaz(k.id, 1, 'hurda');
    assert.deepEqual(await ihtiyac(k), { [k.id]: [45, 45, 0, 0] }, 'OP20: 1 sağlam, 1 hurda');
  });

  test('T12: kısa biten adım sahipsiz kartla tamamlanmış sayılmaz, eksiği de istenmez', async () => {
    const k = await kartliKur();
    await sahipsiz(k, 3);
    await basla(k.id);
    await sayimYaz(k.id, 6);
    await bitir(k.id);
    const [brut, , stoktan, alinacak] = (await ihtiyac(k))[k.id]!;
    assert.deepEqual([brut, stoktan, alinacak], [45, 0, 0]);
  });

  test('K8 (T13): kol ve parti bugünkü sayıları verir', async () => {
    const k = await kartliKur();
    await yarim(k.id);
    const kol = await kolAyir(k.id, 2, 3);
    const l = await ihtiyac(k);
    assert.deepEqual([l[k.id], l[kol]], [[45, 20, 25, 0], undefined], 'kol');
    const e = await kartliKur();
    await yarim(e.id);
    const [a, b] = await dagit(e.id, [2, 3]) as [number, number];
    const p = await ihtiyac(e);
    assert.deepEqual([p[a], p[b]], [[10, 0, 10, 0], [15, 0, 15, 0]], '2+3 parti');
  });
});
