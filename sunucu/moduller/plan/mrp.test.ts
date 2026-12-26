import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { malzemeStokDurumlari, parcaRevizyonuCozucusu, serbestRevizyonlari } from '../stok/disari.ts';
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
    // 5221: fasondan dönecek miktar stok ve satın almayı birlikte ister; yalnız satın almayı gören görmez.
    const saRol = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('test_mrp_sa', 'test_mrp_sa') RETURNING id"))!.id;
    await ortam!.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.planlama-oku'), ($1, 'satin-alma.oku')", [saRol]);
    await kisiEkle('mrpsa', saRol);
    const sa = await tamam<MrpIhtiyaciCevabi>(await girisCerezi('mrpsa'), 'GET', yol);
    const ss = sa.satirlar.find((x) => x.malzeme.id === hamM)!;
    assert.deepEqual([sa.stokGorunur, sa.satinAlmaGorunur, ss.acikSiparis !== null, ss.net, ss.fasondan], [false, true, true, null, null]);
    assert.equal(s(hamM).fasondan, 0);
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
  // 4620 D7d1 (8 a; Risk 1-3, Test D7d1-1..4): mamul ve yarı mamulde serbest stok yürürlükteki revizyonla sayılır. Sayılan = aynı + bilinmeyen;
  // farklı revizyon sayılmaz. Ayar tek yerde: ağaç açılımı, netleme, emniyet payı ve emrin MRP fişi aynı sayıyı görür.
  test('4620 D7d1: YM serbesti 10 C + 2 bilinmeyen = 12, 4 B sayılmaz; statülü C yok; emniyet ve açılım 12 ile; hammadde ayrımsız', async () => {
    const ham = await kartAc('hammadde');
    const yari = await kartAc('yarimamul');
    await yururlugeAlinmisRota(yari, [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 3, fireYuzde: 0 }] })]);
    const rota = await yururlugeAlinmisRota(await kartAc('mamul'), [yeniAdim({ bilesenler: [{ malzemeId: yari, miktar: 1, fireYuzde: 0 }] })]);
    const e = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rota}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 14, teslim: null });
    const { ortam } = durum();
    const vt = ortam!.sahip;
    const emir = (await vt.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [e.isEmriIdleri[0]]))!.u;
    const parti = async (malzeme: number, no: string, rev: string | null) => (await vt.tek<{ id: number }>(
      `INSERT INTO stok_parti (malzeme_id, tedarikci_parti_no, acan_kisi_id, parca_revizyonu, lot_no) VALUES ($1, $2, (SELECT min(id) FROM kisi), $3, $2) RETURNING id`,
      [malzeme, `${no}-${String(malzeme)}`, rev]))!.id;
    const bakiye = (malzeme: number, partiId: number | null, miktar: string, statu: number | null = null, kalite = 'serbest') => vt.sorgu(
      `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) SELECT $1, id, $2, $3, $5, $4, now() FROM stok_konum WHERE kod = 'KABUL'`,
      [malzeme, partiId, statu, miktar, kalite]);
    await bakiye(yari, await parti(yari, 'C1', 'C'), '7');
    await bakiye(yari, await parti(yari, 'C2', ' c '), '3'); // boşluk ve harf büyüklüğü gözetilmez (mal kabul kuralı)
    await bakiye(yari, await parti(yari, 'B1', 'B'), '4');
    await bakiye(yari, await parti(yari, 'X1', null), '2');
    const statu = (await vt.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ($1, 'OP 10 sonrası', $2, '#112233', 'YM') RETURNING id", [String(yari), `${String(yari)}-o10-d7d`]))!.id;
    await bakiye(yari, await parti(yari, 'C3', 'C'), '5', statu); // Test a: aynı revizyonda statülü parti serbeste girmez
    await bakiye(yari, await parti(yari, 'C4', 'C'), '6', null, 'red'); // kullanılamaz kalite serbeste girmez
    await bakiye(ham, await parti(ham, 'H1', 'Z'), '1');
    await bakiye(ham, await parti(ham, 'H2', 'Y'), '1');
    await vt.sorgu('INSERT INTO stok_malzeme_ayari (malzeme_id, kritik_seviye) VALUES ($1, 5) ON CONFLICT (malzeme_id) DO UPDATE SET kritik_seviye = 5', [yari]);

    const satir = (r: MrpIhtiyaciCevabi, id: number) => r.satirlar.find((x) => x.malzeme.id === id && x.emirler.length > 0)!;
    const brutu = (r: MrpIhtiyaciCevabi, id: number) => r.satirlar.find((x) => x.malzeme.id === id && x.emirler.length > 0)?.brut ?? 0;
    // Çözücü bağlı değil (Risk 2): ayrım yok, bugünkü sayı 16 (statülü ve red hariç).
    parcaRevizyonuCozucusu(async () => new Map());
    const once = await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol);
    assert.deepEqual([satir(once, yari).serbest, satir(once, yari).revizyon], [16, { yururlukte: null, farkli: 0, farkliRevizyonlar: [], bilinmiyor: 0 }]);
    assert.deepEqual([satir(once, yari).net, satir(once, yari).emniyetPayi, satir(once, yari).acildi, brutu(once, ham)], [3, 3, false, 0], 'bugün: 16 stok 14 ihtiyacı karşılar, emniyet 5 - 2 = 3 açılmaz');

    const istenen: number[][] = [];
    parcaRevizyonuCozucusu(async (_db, idler) => { istenen.push([...idler]); return new Map(idler.map((id) => [id, id === yari ? 'C' : 'Z'] as const)); });
    try {
      const r = await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol);
      const ys = satir(r, yari);
      assert.deepEqual([ys.serbest, ys.revizyon], [12, { yururlukte: 'C', farkli: 4, farkliRevizyonlar: ['B'], bilinmiyor: 2 }], 'aynı 10 + bilinmeyen 2; B sayılmaz');
      // Risk 3: 14 - 12 = 2 eksik ağaçla açılır (2 x 3 = 6 kg hammadde), stok kalmaz, emniyet 5, net 7. Farklı revizyon sayılsaydı eksik 0,
      // emniyet 3, hammadde yok (yukarıdaki bugünkü sayı).
      assert.deepEqual([ys.brut, ys.emniyetPayi, ys.net, ys.acildi], [14, 5, 7, true]);
      const hs = satir(r, ham);
      assert.deepEqual([hs.brut, hs.serbest, hs.revizyon], [6, 2, null], 'hammaddede revizyon ayrımı yok: Y de sayılır');
      assert.equal(istenen.flat().filter((id) => id === yari).length, 1, 'Test b: yürürlükteki revizyon bir turda bir kez okunur');
      // Risk 1: aynı + farklı + bilinmeyen = stok kartının serbesti (ortak süzgeç).
      const k = (await serbestRevizyonlari(vt, [yari, ham]));
      const d = await malzemeStokDurumlari(vt, [yari, ham]);
      for (const id of [yari, ham]) {
        const x = k.get(id)!;
        assert.equal(Number(x.ayni) + Number(x.farkli) + Number(x.bilinmiyor), Number(d.get(id)!.serbest), `toplam eşit ${String(id)}`);
      }
      assert.deepEqual([k.get(yari)!.ayni, k.get(yari)!.farkli, k.get(yari)!.bilinmiyor], ['10', '4', '2']);
      // Emrin MRP fişi aynı satır.
      const emrin = await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', `/plan/uretim-emirleri/${String(emir)}/mrp`);
      assert.deepEqual(satir(emrin, yari), ys);
      // 1545 a: stok görmeyen revizyonu da görmez.
      const yalniz = await tamam<MrpIhtiyaciCevabi>(await girisCerezi('mrpokur'), 'GET', yol);
      assert.deepEqual([satir(yalniz, yari).serbest, satir(yalniz, yari).revizyon, satir(yalniz, yari).brut], [null, null, 14]);
      // Çözücü hata verirse (Risk 2) bugünkü sayı.
      parcaRevizyonuCozucusu(async () => { throw new Error('deneme'); });
      assert.equal(satir(await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol), yari).serbest, 16);
    } finally { parcaRevizyonuCozucusu(async () => new Map()); }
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
  // 5221 (K1, K8, K11, K12, K13): son adımı fason olan YM emrinin çıktısı, teslimi ne olursa olsun ihtiyacı kapatır; hammadde bir kez istenir.
  test('son adımı fason YM emri: teslim boş, erken ve geçken hammadde 10 (20 değil); ağaçtaki ara YM\'de de; iptal son adımda içerideki adıma bakılır (5221)', async () => {
    const ham = await kartAc('hammadde');
    const b = await kartAc('yarimamul');
    const bRota = await yururlugeAlinmisRota(b, [
      yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 1, fireYuzde: 0 }] }),
      yeniAdim({ ad: 'Deneme kaplama', kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, bilesenler: [] }),
    ]);
    const projeId = durum().denemeProjeId;
    const kullanan = async (malzemeId: number, teslim: string | null) => {
      const rev = await yururlugeAlinmisRota(await kartAc('mamul'), [yeniAdim({ bilesenler: [{ malzemeId, miktar: 1, fireYuzde: 0 }] })]);
      return tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId, adet: 10, teslim });
    };
    const emirNo = async (isEmriId: number) => (await durum().ortam!.sahip.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.u;
    const oku = async () => (await tamam<MrpIhtiyaciCevabi>(c.planlama, 'GET', yol)).satirlar;
    const satir = async (id: number) => (await oku()).find((x) => x.malzeme.id === id);
    const isi = await kullanan(b, null);
    const [ilkIs] = isi.isEmriIdleri;
    // Başlamış işin tüketim günü bellidir: teslimi sorulan arz geçken ya da boşken düşmezdi.
    await durum().ortam!.sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = $1", [await emirNo(ilkIs!)]);
    assert.equal((await satir(ham))?.brut, 10, 'YM emri yokken ağaçtan 10');
    const ym = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${bRota}/emre-kopyala`, { projeId, adet: 10, teslim: null });
    const ymEmri = await emirNo(ym.isEmriIdleri[0]!);
    for (const teslim of [null, '2020-01-02', '2099-01-20']) {
      await durum().ortam!.sahip.sorgu('UPDATE uretim_emri SET teslim = $2 WHERE id = $1', [ymEmri, teslim]);
      const s = (await satir(b))!;
      assert.deepEqual([(await satir(ham))?.brut, s.fasondan, s.eksikTarihi, s.acildi], [10, 10, null, false], String(teslim));
    }
    const m = await tamam<MrpIhtiyaciCevabi>(await girisCerezi('mrpokur'), 'GET', yol);
    assert.equal(m.satirlar.find((x) => x.malzeme.id === b)?.fasondan, null, 'stok ve satın alma görmeyende düşen miktar yok');

    await durum().ortam!.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [ym.isEmriIdleri[1]]);
    assert.deepEqual([(await satir(ham))?.brut, (await satir(b))?.fasondan], [20, 0], 'K8: son fason iptal, içerideki adımın 2099 günü yetişmez');
    await durum().ortam!.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL, bitis = NULL WHERE id = $1", [ym.isEmriIdleri[1]]);
    await durum().ortam!.sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [await emirNo(ilkIs!)]);

    const a = await kartAc('yarimamul');
    await yururlugeAlinmisRota(a, [yeniAdim({ bilesenler: [{ malzemeId: b, miktar: 1, fireYuzde: 0 }] })]);
    await kullanan(a, null);
    assert.equal((await satir(ham))?.brut, 10, 'K12: B ağaçta ara düğüm, fasondaki 10 açılmaz');
    await durum().ortam!.sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [ymEmri]);
    assert.equal((await satir(ham))?.brut, 10, 'K11: iptal emir arz değil; ağaçtan 10');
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
