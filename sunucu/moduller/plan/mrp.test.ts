import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 1472 M1 (1522 a): MRP ihtiyaç raporu gerçek PostgreSQL'de. Kartlar ve rotalar testte açılır; veriler uydurmadır.

describe('plan (gerçek PostgreSQL): MRP ihtiyaç raporu', () => {
  const { c, istek, tamam, kartAc, yeniAdim, yururlugeAlinmisRota, durum, kisiEkle, girisCerezi } = planTestOrtami();
  const yol = '/plan/mrp-ihtiyaci';

  test('açık emrin yarı mamulü ağacıyla hammaddeye açılır; yalnız okur; planlama ve müdür okur, operatör 403, oturumsuz 401', async () => {
    const hamY = await kartAc('hammadde');
    const hamM = await kartAc('hammadde');
    const yari = await kartAc('yarimamul');
    const mamul = await kartAc('mamul');
    // 1 yarı mamul = 3 hamY; 1 mamul = 2 yarı mamul + 1 hamM. Yarı mamulün stok kaydı yok: tamamı üretilecek gibi açılır.
    await yururlugeAlinmisRota(yari, [yeniAdim({ bilesenler: [{ malzemeId: hamY, miktar: 3, fireYuzde: 0 }] })]);
    const rota = await yururlugeAlinmisRota(mamul, [yeniAdim({ bilesenler: [{ malzemeId: yari, miktar: 2, fireYuzde: 0 }, { malzemeId: hamM, miktar: 1, fireYuzde: 0 }] })]);
    const bos = await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol);
    assert.equal(bos.satirlar.find((x) => x.malzeme.id === yari), undefined, 'emir yokken ihtiyaç yok');

    await tamam(c.planlama, 'POST', `/rota/revizyonlar/${rota}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 5, teslim: null });
    const { ortam } = durum();
    const sayim = async () => (await ortam!.sahip.tek<{ n: number }>('SELECT (SELECT count(*) FROM rota_patlatma) + (SELECT count(*) FROM stok_hareketi) AS n'))!.n;
    const once = await sayim();

    const r = await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol);
    const s = (id: number) => r.satirlar.find((x) => x.malzeme.id === id)!;
    assert.deepEqual([s(yari).brut, s(yari).serbest, s(yari).net, s(yari).acildi, s(yari).malzeme.tur], [10, null, null, true, 'yarimamul']);
    assert.deepEqual([s(hamY).brut, s(hamY).net, s(hamY).acilanlar.map((x) => x.id), s(hamY).acildi], [30, null, [yari], false]);
    assert.deepEqual([s(hamM).brut, s(hamM).acilanlar], [5, []]);
    assert.equal(s(hamM).emirler.length, 1);
    assert.deepEqual(s(hamY).emirler, s(hamM).emirler, 'açılan ihtiyaç kaynak emri taşır');
    assert.equal(await sayim(), once, 'rapor patlatma ya da stok hareketi yazmaz');

    assert.deepEqual([r.stokGorunur, r.satinAlmaGorunur], [true, true], 'planlama stok ve satın almayı okur');
    const m = await tamam<MrpIhtiyaciCevabi>(c.mudur, 'GET', yol);
    assert.deepEqual(m.satirlar.map((x) => [x.malzeme.id, x.brut]), r.satirlar.map((x) => [x.malzeme.id, x.brut]));

    // 1545 a: yalnız plan.planlama-oku olan stok ve satın alma miktarını görmez; brüt aynıdır.
    const rol = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('test_mrp_okur', 'test_mrp_okur') RETURNING id"))!.id;
    await ortam!.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.planlama-oku')", [rol]);
    await kisiEkle('mrpokur', rol);
    const yalniz = await tamam<MrpIhtiyaciCevabi>(await girisCerezi('mrpokur'), 'GET', yol);
    assert.deepEqual([yalniz.stokGorunur, yalniz.satinAlmaGorunur], [false, false]);
    const ys = yalniz.satirlar.find((x) => x.malzeme.id === hamM)!;
    assert.deepEqual([ys.brut, ys.serbest, ys.acikSiparis, ys.net, ys.emniyetPayi], [5, null, null, null, null]);
    assert.equal((await istek(c.operator, 'GET', yol)).statusCode, 403);
    assert.equal((await istek('', 'GET', yol)).statusCode, 401);
  });

  // B-2499-5: adımlarında hiç bileşen olmayan açık emrin ihtiyacı hesaplanamaz; sayıda görünür, sessiz düşmez.
  test('bileşensiz açık emir hesaplanamayan emir sayısına girer', async () => {
    const once = (await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol)).urunsuzEmir;
    // Rota adımı bileşen ister; bileşensiz emir eski ya da örnek veriden gelir (B-2499-4): emrin bileşenleri VT'de silinir.
    const ham = await kartAc('hammadde');
    const rota = await yururlugeAlinmisRota(await kartAc('mamul'), [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 1, fireYuzde: 0 }] })]);
    const e = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rota}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 5, teslim: null });
    await durum().ortam!.sahip.sorgu('DELETE FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id = ANY($1::int[])', [e.isEmriIdleri]);
    assert.equal((await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol)).urunsuzEmir, once + 1);
  });

  // B-2482-8 (2527-2): ilk adımı sayılmış emrin hammaddesi statü zincirindedir (stok rezervesi, statülü); MRP onu emre verilmiş sayar ve sahte
  // eksik göstermez. Zincir burada doğrudan rezerve satırıyla kurulur (sayım akışı stok testinde, zincir-miktari.test.ts).
  test('emrin statü zincirindeki hammaddesi emre verilmiş sayılır: OP 10 sayıldı, OP 20 sayılmadı, kalan 0 (B-2482-8)', async () => {
    const ham = await kartAc('hammadde');
    const mamul = await kartAc('mamul');
    const rota = await yururlugeAlinmisRota(mamul, [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [] })]);
    const { isEmriIdleri } = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rota}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 10, teslim: null });
    const { ortam } = durum();
    const emir = (await ortam!.sahip.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriIdleri[0]]))!.u;
    const brut = async () => (await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol)).satirlar.find((x) => x.malzeme.id === ham && x.emirler.length > 0)?.brut ?? 0;
    assert.equal(await brut(), 10, 'zincir yokken bütün ihtiyaç');
    const statu = (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ($1, 'OP 10 sonrası', $2, '#112233', 'HM') RETURNING id", [String(ham), `${String(mamul)}-o10-mrp`]))!.id;
    await ortam!.sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 6)', [ham, statu, emir]);
    assert.equal(await brut(), 4, '6 kg zincirde: kalan 4');
    await ortam!.sahip.sorgu('UPDATE stok_rezerve SET miktar = 10 WHERE uretim_emri_id = $1', [emir]);
    assert.equal(await brut(), 0, 'OP 10 bütünü sayıldı, OP 20 sayılmadı: kalan 0');
  });

  // 3175 (Risk M1, M2, M4): emrin MRP fişi plan MRP'sinin bu emre düşen satırlarıdır; hesap bütün açık emirlerle yapılır, süzgeç sonra.
  test('emrin MRP fişi: satırlar plan MRP sayfasındakiyle aynı; yalnız emri anan satır gelir; planlama okuması şart, bilinmeyen emir 404', async () => {
    const ham = await kartAc('hammadde');
    const baska = await kartAc('hammadde');
    const rota1 = await yururlugeAlinmisRota(await kartAc('mamul'), [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 2, fireYuzde: 0 }] })]);
    const rota2 = await yururlugeAlinmisRota(await kartAc('mamul'), [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 1, fireYuzde: 0 }, { malzemeId: baska, miktar: 1, fireYuzde: 0 }] })]);
    const e1 = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rota1}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 5, teslim: null });
    await tamam(c.planlama, 'POST', `/rota/revizyonlar/${rota2}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 3, teslim: null });
    const { ortam } = durum();
    const emir = (await ortam!.sahip.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [e1.isEmriIdleri[0]]))!.u;
    const tum = await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol);
    const emrin = await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', `/plan/uretim-emirleri/${String(emir)}/mrp`);
    const hamSatiri = tum.satirlar.find((x) => x.malzeme.id === ham)!;
    assert.deepEqual(emrin.satirlar.find((x) => x.malzeme.id === ham), hamSatiri, 'satır plan MRP sayfasındakiyle aynı (iki emrin toplamı)');
    assert.equal(hamSatiri.brut, 13);
    assert.equal(emrin.satirlar.some((x) => x.malzeme.id === baska), false, 'başka emrin malzemesi gelmez');
    assert.ok(emrin.satirlar.every((x) => tum.satirlar.some((y) => y.malzeme.id === x.malzeme.id && x.emirler.length > 0)));
    assert.deepEqual([emrin.stokGorunur, emrin.satinAlmaGorunur, emrin.urunsuzEmir], [true, true, 0]);
    const yalniz = await tamam<MrpIhtiyaciCevabi>(await girisCerezi('mrpokur'), 'GET', `/plan/uretim-emirleri/${String(emir)}/mrp`);
    const ys = yalniz.satirlar.find((x) => x.malzeme.id === ham)!;
    assert.deepEqual([ys.serbest, ys.acikSiparis, ys.net], [null, null, null], '1545 a null aynen');
    assert.equal((await istek(c.operator, 'GET', `/plan/uretim-emirleri/${String(emir)}/mrp`)).statusCode, 403);
    assert.equal((await istek(c.planlama, 'GET', '/plan/uretim-emirleri/999999/mrp')).statusCode, 404);
  });
  // 4498 D1 (T5-T8, T12, Risk U1-U2): ayrı açılmış YM emrinin kalan çıktısı arzdır; hammadde bir kez sayılır. Arz kümesi talep kümesiyle
  // aynıdır: yalnız planlı ve başlamış; taslak, bitti, iptal, arşiv ve üst kayıt arz değildir. Kalan = adet - son kök adımın sağlamı.
  test('açık YM emri arzdır: hammadde 10 (20 değil); taslak, bitti, iptal ve üst kayıt arz değil; son adım sağlamı düşer (4498)', async () => {
    const ham = await kartAc('hammadde');
    const yari = await kartAc('yarimamul');
    const ymRota = await yururlugeAlinmisRota(yari, [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [] })]);
    const mmRota = await yururlugeAlinmisRota(await kartAc('mamul'), [yeniAdim({ bilesenler: [{ malzemeId: yari, miktar: 1, fireYuzde: 0 }] })]);
    const projeId = durum().denemeProjeId;
    await tamam(c.planlama, 'POST', `/rota/revizyonlar/${mmRota}/emre-kopyala`, { projeId, adet: 10, teslim: null });
    const hamBrut = async (cerez = c.planlama) => (await tamam<MrpIhtiyaciCevabi>(cerez, 'GET', yol)).satirlar.find((x) => x.malzeme.id === ham)?.brut ?? 0;
    assert.equal(await hamBrut(), 10, 'YM emri yokken YM ağacından 10');
    const ym = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${ymRota}/emre-kopyala`, { projeId, adet: 10, teslim: '2026-11-04' });
    const { ortam } = durum();
    const emir = (await ortam!.sahip.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [ym.isEmriIdleri[0]]))!.u;
    assert.equal(await hamBrut(), 10, 'T1: planlı YM emri arz: YM açılmaz, yalnız YM emrinin kendi 10 kg');
    assert.equal(await hamBrut(await girisCerezi('mrpokur')), 10, 'T8: stok görmeyende brüt aynı, yeni alan yok');

    // U2/T2: son kök adımda 4 sağlam (karar bekleyen dahil 4): kalan arz 6, YM'den 4 açılır. İlk adımın sayımı arzı değiştirmez.
    const sayim = async (isEmriId: number, tur: string, adet: number) => ortam!.sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id)
       SELECT i.uretim_emri_id, (SELECT min(id) FROM kisi), COALESCE(i.istasyon_id, (SELECT min(id) FROM istasyon)), $2, $3, i.id FROM uretim_emirleri_is_emri i WHERE i.id = $1`,
      [isEmriId, tur, adet]);
    await sayim(ym.isEmriIdleri[0]!, 'saglam', 9);
    assert.equal(await hamBrut(), 10, 'ilk adımın sağlamı arz düşürmez');
    await sayim(ym.isEmriIdleri[1]!, 'saglam', 3);
    await sayim(ym.isEmriIdleri[1]!, 'karar_bekliyor', 1);
    assert.equal(await hamBrut(), 14, 'son adım 4: arz 6, YM 4 açılır');

    const durumla = async (sql: string) => { await ortam!.sahip.sorgu(sql, [emir]); return hamBrut(); };
    assert.equal(await durumla("UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = $1"), 14, 'başlamış emir arzdır');
    assert.equal(await durumla("UPDATE uretim_emri SET durum = 'taslak', baslama = NULL WHERE id = $1"), 10, 'T12/U1: taslak arz değil, talebi de yok: YM ağacından 10');
    assert.equal(await durumla("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1"), 10, 'T5: iptal arz değil');
    assert.equal(await durumla("UPDATE uretim_emri SET durum = 'bitti', iptal = NULL, baslama = now(), bitis = now(), saglam_adet = 4 WHERE id = $1"), 10, 'T12/U1: kapanmış arz değil');
    await ortam!.sahip.sorgu("UPDATE uretim_emri SET durum = 'planli', baslama = NULL, bitis = NULL, saglam_adet = NULL WHERE id = $1", [emir]);
    assert.equal(await durumla('UPDATE uretim_emri SET ust_kayit = true WHERE id = $1'), 10, 'T6: üst kayıt arz değil, talebi de yok (partiler sayılır)');
  });
  // 4498 D1 (Risk B1, Test eksik 1): ağaçtaki ara yarı mamulün (mamul > A > B > HAM) ayrı açık emri ağaçta arzdır: B emri varken HAM
  // A'nın ağacından yeniden açılmaz. Emrin son kök adımı iptalse arz bir önceki adımın sağlamıyla düşer (Test eksik 2).
  test('ağaçtaki ara YM\'nin açık emri arz: hammadde 10 (20 değil); iptal son adım atlanır (4498)', async () => {
    const ham = await kartAc('hammadde');
    const b = await kartAc('yarimamul');
    const bRota = await yururlugeAlinmisRota(b, [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [] }), yeniAdim({ bilesenler: [] })]);
    const a = await kartAc('yarimamul');
    await yururlugeAlinmisRota(a, [yeniAdim({ bilesenler: [{ malzemeId: b, miktar: 1, fireYuzde: 0 }] })]);
    const mmRota = await yururlugeAlinmisRota(await kartAc('mamul'), [yeniAdim({ bilesenler: [{ malzemeId: a, miktar: 1, fireYuzde: 0 }] })]);
    const projeId = durum().denemeProjeId;
    await tamam(c.planlama, 'POST', `/rota/revizyonlar/${mmRota}/emre-kopyala`, { projeId, adet: 10, teslim: null });
    const hamBrut = async () => (await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol)).satirlar.find((x) => x.malzeme.id === ham)?.brut ?? 0;
    assert.equal(await hamBrut(), 10, 'B emri yokken A ağacından 10');
    const bEmri = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${bRota}/emre-kopyala`, { projeId, adet: 10, teslim: '2026-11-04' });
    assert.equal(await hamBrut(), 10, 'B emri arz: A ağacında B açılmaz, yalnız B emrinin kendi 10 kg');
    const { ortam } = durum();
    const [, ikinci, son] = bEmri.isEmriIdleri;
    await ortam!.sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id)
       SELECT i.uretim_emri_id, (SELECT min(id) FROM kisi), COALESCE(i.istasyon_id, (SELECT min(id) FROM istasyon)), 'saglam', 4, i.id FROM uretim_emirleri_is_emri i WHERE i.id = $1`, [ikinci]);
    assert.equal(await hamBrut(), 10, 'ara adımın sağlamı arzı düşürmez');
    await ortam!.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [son]);
    assert.equal(await hamBrut(), 14, 'son adım iptal: son kök adım ikincidir, 4 sağlam -> arz 6, A ağacından 4');
  });
  // 4498 D1 (Test tur 2 eksik 7): B hem bir emrin doğrudan bileşeni hem başka ürünün ağacında ara düğüm; B'nin açık emri (10) doğrudan
  // netlemede düşer, ağaçta ikinci kez düşmez: hammadde B emrinden 10 + A ağacından 10 = 20 (10 değil).
  test('doğrudan ihtiyaç olan YM\'nin açık emri ağaçta ikinci kez düşmez (4498)', async () => {
    const ham = await kartAc('hammadde');
    const b = await kartAc('yarimamul');
    const bRota = await yururlugeAlinmisRota(b, [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 1, fireYuzde: 0 }] })]);
    const a = await kartAc('yarimamul');
    await yururlugeAlinmisRota(a, [yeniAdim({ bilesenler: [{ malzemeId: b, miktar: 1, fireYuzde: 0 }] })]);
    const projeId = durum().denemeProjeId;
    for (const malzemeId of [a, b]) {
      const rev = await yururlugeAlinmisRota(await kartAc('mamul'), [yeniAdim({ bilesenler: [{ malzemeId, miktar: 1, fireYuzde: 0 }] })]);
      await tamam(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId, adet: 10, teslim: null });
    }
    await tamam(c.planlama, 'POST', `/rota/revizyonlar/${bRota}/emre-kopyala`, { projeId, adet: 10, teslim: '2026-11-04' });
    const l = (await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol)).satirlar;
    assert.equal(l.find((x) => x.malzeme.id === ham)?.brut, 20);
    assert.equal(l.find((x) => x.malzeme.id === b)?.brut, 10, 'B doğrudan satır: talep 10, arz 10');
  });
});
