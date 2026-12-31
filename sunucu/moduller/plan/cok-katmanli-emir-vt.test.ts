import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { KuyrukYazCevabi, MotorYerlesimiCevabi } from '#paylasilan/sozlesme/plan.ts';
import { emirDugumleri, testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
import { durumEmirlerSemasi, type ReceteRotaDurumCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 4298: bu dosya geçiş öncesi (eski kontrol modelli) emrin davranışını sınar; yeni emir 'rota' açılır.
testAcilisKontrolModeli('eski');

// 1476-D: çok katmanlı emrin alt düğümü plana kendi ürününün rotasıyla girer; tüketen kök adım alt düğümün son adımı bitmeden başlamaz.
describe('plan (gerçek PostgreSQL): çok katmanlı emir montaj bağıyla (1476-D)', () => {
  const o = planTestOrtami();
  const { c, tamam, planOku, durum } = o;
  test('alt düğüm adımları yerleşir; kökün tüketen adımı alt düğümün son adımından sonra başlar', async () => {
    const { makineA, denemeProjeId } = durum();
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const alt = await o.kartAc('yarimamul');
    await o.yururlugeAlinmisRota(alt, [a(), a({ bilesenler: [] })]);
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [{ malzemeId: alt, miktar: 2, fireYuzde: 0 }] }), a({ bilesenler: [] })]);
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
    assert.equal(k.isEmriIdleri.length, 4);

    const p0 = await planOku();
    const bul = (id: number) => [...p0.yerlesimler, ...p0.yerlesmemis].find((x) => x.isEmriId === id)!;
    const isler = k.isEmriIdleri.map(bul);
    const emirNo = isler[0]!.emirNo;
    const sira = [...isler].sort((x, y) => (x.opNo >= 1000 ? 0 : 1) - (y.opNo >= 1000 ? 0 : 1) || x.opNo - y.opNo);
    const y = await tamam<KuyrukYazCevabi>(c.planlama, 'POST', '/plan/kuyruklari-yaz', {
      planSurumu: p0.surum,
      kuyruklar: [{ kaynak: { tur: 'makine', id: makineA }, baslangic: ileriAn(1, 8).toISOString(), isler: sira.map((x) => ({ emirNo, opNo: x.opNo, dondurulmus: false, elle: false })) }],
    });
    assert.equal(y.yazilan, 4);
    assert.deepEqual(y.yerlesmeyen ?? [], []);
    const p = await planOku(y.taslak);
    const yer = (opNo: number) => p.yerlesimler.find((x) => x.emirNo === emirNo && x.opNo === opNo);
    const [d1, d2, k1] = [sira[0]!.opNo, sira[1]!.opNo, sira[2]!.opNo];
    assert.ok(yer(d1) && yer(d2) && yer(k1), JSON.stringify(p.yerlesmemis));
    assert.ok(Date.parse(yer(k1)!.baslangic) >= Date.parse(yer(d2)!.bitis), 'kökün tüketen adımı alt düğümün son adımını bekler');
  });

  // 4375 a (Risk k1): biten düğüm adımının kalan beklemesi kök adımdaki gibi hesaplanır ve uçtan gider; süresi geçen kalan alan yazmaz,
  // cevap sözleşmeden geçer. Bekleme 600 dk: bitişten 1 sa sonra 9 sa kalır, 11 sa sonra kalmaz.
  test('4375: biten düğüm adımının kalan beklemesi /recete-rota/durum cevabında; süresi geçince yok', async () => {
    const { makineA, denemeProjeId } = durum();
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const alt = await o.kartAc('yarimamul');
    await o.yururlugeAlinmisRota(alt, [a({ beklemeDk: 600 }), a({ bilesenler: [] })]);
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [{ malzemeId: alt, miktar: 1, fireYuzde: 0 }] })]);
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
    const satirlar = await o.vt().tx((db) => db.sorgu<{ id: number; u: number; n: number }>(
      'SELECT id, uretim_emri_id AS u, op_no AS n FROM uretim_emirleri_is_emri WHERE id = ANY($1::bigint[]) ORDER BY op_no', [k.isEmriIdleri]));
    const d1 = satirlar.filter((x) => x.n >= 1000)[0]!;
    const kalan = async (once: string) => {
      await o.vt().tx((db) => db.sorgu(`UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '${once}', bitis = now() - interval '${once}', saglam_adet = 5 WHERE id = $1`, [d1.id]));
      const d = await tamam<ReceteRotaDurumCevabi>(c.planlama, 'GET', '/recete-rota/durum');
      assert.doesNotThrow(() => durumEmirlerSemasi.parse(d.emirler));
      const emir = d.emirler!.orders.find((x) => x.id === String(d1.u))!;
      return emir.dugumler!.flatMap((x) => x.adimlar).find((x) => x.opNo === d1.n)!.beklemeKalanSaat;
    };
    const birSaatSonra = await kalan('1 hour');
    assert.ok(birSaatSonra !== undefined && birSaatSonra > 8.9 && birSaatSonra <= 9, String(birSaatSonra));
    assert.equal(await kalan('11 hours'), undefined);
  });

  // 1559 a: emirde fasona alınan alt düğüm adımı kökteki gibi döner (988 a): tezgâha yerleşmez, düğümün ardıl adımı önceki iç adımın
  // bitişinden emrin termin günü kadar sonra başlar.
  test('alt düğümde fasona alınan adım tezgâha yerleşmez; ardılı termin günü kadar bekler', async () => {
    const { makineA, yoneticiId, denemeProjeId } = durum();
    const firma = (await o.vt().tx((db) => db.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason 1559', 'tedarikci', $1, true) RETURNING id", [yoneticiId])))!.id;
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const alt = await o.kartAc('yarimamul');
    await o.yururlugeAlinmisRota(alt, [a(), a({ bilesenler: [] }), a({ bilesenler: [] })]);
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [{ malzemeId: alt, miktar: 1, fireYuzde: 0 }] })]);
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
    const satirlar = await o.vt().tx((db) => db.sorgu<{ id: number; u: number; n: number }>(
      'SELECT id, uretim_emri_id AS u, op_no AS n FROM uretim_emirleri_is_emri WHERE id = ANY($1::bigint[]) ORDER BY op_no', [k.isEmriIdleri]));
    const dugum = satirlar.filter((x) => x.n >= 1000);
    assert.equal(dugum.length, 3);
    const [d1, d2, d3] = dugum;
    const emir = d1!.u;
    const ayr = await tamam<{ emir: { surum: number } }>(c.planlama, 'GET', `/adimli-emirler/${emir}`);
    const uy = await o.istek(c.planlama, 'POST', `/adimli-emirler/${emir}/uretim-yeri`, { opNo: d2!.n, yer: 'fason', firmaId: firma, terminGun: 5, surum: ayr.emir.surum });
    assert.equal(uy.statusCode, 200, uy.body);
    const p = await o.taslaktaOner();
    assert.equal(p.yerlesimler.some((y) => y.isEmriId === d2!.id), false, 'fason düğüm adımı tezgâha yerleşmez');
    const y1 = o.yer(p, d1!.id), y3 = o.yer(p, d3!.id);
    assert.ok(y1 && y3, JSON.stringify(p.yerlesmemis));
    const gun = (Date.parse(y3.baslangic) - Date.parse(y1.bitis)) / 86_400_000;
    assert.ok(gun >= 5 - 1e-6 && gun < 6, `düğümün üçüncü adımı ilkin bitişinden ${String(gun)} gün sonra`);
  });
  // 4981: emirde süresi değişen alt düğüm adımının yeri uçtan gider ve sunucu motoru tezgâhı emrin süresi kadar tutar.
  test('alt düğümde süresi değişen adım motor yerleşiminde emrin süresi kadar sürer (4981)', async () => {
    const { makineA, denemeProjeId } = durum();
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const alt = await o.kartAc('yarimamul');
    await o.yururlugeAlinmisRota(alt, [a(), a({ bilesenler: [] })]);
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [{ malzemeId: alt, miktar: 1, fireYuzde: 0 }] })]);
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
    const [d1, d2] = await o.vt().tx((db) => db.sorgu<{ id: number; u: number; n: number }>(
      'SELECT id, uretim_emri_id AS u, op_no AS n FROM uretim_emirleri_is_emri WHERE id = ANY($1::bigint[]) AND op_no >= 1000 ORDER BY op_no', [k.isEmriIdleri]));
    await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET ayar_suresi_dk = '40', birim_sure_dk = '6' WHERE id = $1", [d2!.id]));
    const cevap = durumEmirlerSemasi.parse((await tamam<ReceteRotaDurumCevabi>(c.planlama, 'GET', '/recete-rota/durum')).emirler);
    const adimlar = cevap.orders.find((x) => x.id === String(d1!.u))!.dugumler![0]!.adimlar;
    assert.deepEqual(adimlar.map((x) => [x.yer?.setup, x.yer?.cycle]), [[10, 1], [40, 6]]);
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    const y = m.yerlesimler.find((x) => x.isEmriId === d2!.id)!;
    assert.ok(Math.abs((Date.parse(y.bitis) - Date.parse(y.baslangic)) / 60_000 - (40 + 5 * 6)) < 1, JSON.stringify(y));
  });

  // 4297: düğümün ortasındaki fasonun arkasına kendiliğinden giren kontrol adımı fasonun düğümünü alır; düğümsüz satır zinciri koparıyor,
  // kök adım alt düğümün son adımı bitmeden başlıyordu.
  for (const kontrol of ['gkk', 'kaynakta'] as const) {
    test(`düğüm ortasında fason + kendiliğinden ${kontrol} adımı: kontrol düğümü alır, kök adım düğümün son adımını bekler (4297)`, async () => {
      const { makineA, yoneticiId, denemeProjeId } = durum();
      const firma = (await o.vt().tx((db) => db.tek<{ id: number }>(
        "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason 4297 ${kontrol}`, yoneticiId])))!.id;
      const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
      const fasonAdimi = a({ kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, bilesenler: [], kontrolTuru: kontrol, muayeneSuresiSaat: kontrol === 'kaynakta' ? 2 : null });
      const alt = await o.kartAc('yarimamul');
      await o.yururlugeAlinmisRota(alt, [a(), fasonAdimi, a({ bilesenler: [] })]);
      const urun = await o.mamulAc();
      const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [{ malzemeId: alt, miktar: 1, fireYuzde: 0 }] }), a({ bilesenler: [] })]);
      const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
      const satirlar = await o.vt().tx((db) => db.sorgu<{ id: number; n: number; tur: string; fason: boolean; dugum: string | null; malzeme: number | null; kaynak: number | null; carpan: string | null }>(
        `SELECT id, op_no AS n, tur, fason_firma_id IS NOT NULL AS fason, dugum, dugum_malzeme_id AS malzeme, kaynak_op_no AS kaynak, birim_carpani::text AS carpan
           FROM uretim_emirleri_is_emri WHERE uretim_emri_id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1) ORDER BY sira`, [k.isEmriIdleri[0]]));
      const fason = satirlar.find((x) => x.fason)!;
      const kontrolAdimi = satirlar.find((x) => x.tur === 'ek');
      assert.ok(kontrolAdimi, 'fasonun arkasına kontrol adımı girer');
      assert.notEqual(fason.dugum, '0');
      assert.deepEqual([kontrolAdimi.dugum, kontrolAdimi.malzeme, kontrolAdimi.kaynak, kontrolAdimi.carpan], [fason.dugum, fason.malzeme, fason.kaynak, fason.carpan], 'kontrol adımı fasonun düğümünü alır');
      const son = satirlar.filter((x) => x.dugum === fason.dugum && x.tur === 'rota').at(-1)!;
      // Düğümün son adımı fason değil, düğümün gerçek son adımıdır (stok çıktısı düğüm malzemesi bu adımdadır).
      const dugumler = await o.vt().tx(async (db) => emirDugumleri(db, (await db.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [fason.id]))!.u));
      assert.deepEqual([dugumler.get(fason.n)?.dugumSonu, dugumler.get(son.n)?.dugumSonu], [false, true], 'fason düğümün son adımı sayılmaz');
      const kok = satirlar.filter((x) => x.dugum === '0').sort((x, y) => x.n - y.n)[0]!;
      const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
      const yk = m.yerlesimler.find((y) => y.isEmriId === kok.id), yd = m.yerlesimler.find((y) => y.isEmriId === son.id);
      assert.ok(yk && yd, JSON.stringify(m.yerlesmeyen));
      assert.ok(Date.parse(yk.baslangic) >= Date.parse(yd.bitis), 'kök adım düğümün son adımı bitmeden başlamaz');
    });
  }
  // 4297 (Risk c1): gitmeye başlamış fasonun arkasına sonradan giren kontrol düğümsüz kalır; düğüm fasonu düğüm sonu olmaktan çıkarır ve
  // sonraki dönüşün stok anahtarını değiştirirdi (önce dönen parça eski anahtarda kalır). Bekleyen fasonda düğümlü girer.
  for (const gitti of [true, false]) {
    test(`kontrol adımı sonradan girerken fason ${gitti ? 'gitmiş: düğümsüz, fason düğüm sonu kalır' : 'bekliyor: düğümlü'} (4297)`, async () => {
      const { makineA, yoneticiId, denemeProjeId } = durum();
      const firma = (await o.vt().tx((db) => db.tek<{ id: number }>(
        "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason 4297 ucus ${String(gitti)}`, yoneticiId])))!.id;
      const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
      const alt = await o.kartAc('yarimamul');
      await o.yururlugeAlinmisRota(alt, [a(), a({ kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, bilesenler: [], kontrolTuru: 'gkk' }), a({ bilesenler: [] })]);
      const urun = await o.mamulAc();
      const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [{ malzemeId: alt, miktar: 1, fireYuzde: 0 }] }), a({ bilesenler: [] }), a({ bilesenler: [] })]);
      const tip = (aktif: boolean) => o.vt().tx((db) => db.sorgu("UPDATE istasyonlar_operasyon_tipi SET aktif = $1 WHERE kod = 'GKK'", [aktif]));
      await tip(false);
      try {
        const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
        const oku = () => o.vt().tx((db) => db.sorgu<{ id: number; u: number; n: number; tur: string; fason: boolean; dugum: string | null }>(
          `SELECT id, uretim_emri_id AS u, op_no AS n, tur, fason_firma_id IS NOT NULL AS fason, dugum
             FROM uretim_emirleri_is_emri WHERE uretim_emri_id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1) ORDER BY sira`, [k.isEmriIdleri[0]]));
        const once = await oku();
        assert.ok(!once.some((x) => x.tur === 'ek'), 'GKK tipi kapalıyken kontrol adımı girmez');
        const fason = once.find((x) => x.fason)!;
        if (gitti) {
          await o.vt().tx(async (db) => {
            await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now(), surum = surum + 1 WHERE id = $1", [fason.id]);
            await db.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id) VALUES ($1, 'gidis', 3, NULL, $2), ($1, 'donus', 1, 0, $2)", [fason.id, yoneticiId]);
          });
        }
        await tip(true);
        // Kökteki bir adımı fasona çevirmek emrin bütün fasonları için otomatik kontrolü yeniden kurar (uretimYeriDegistir yolu).
        const [, k2] = once.filter((x) => x.dugum === '0').sort((x, y) => x.n - y.n);
        const ayr = await tamam<{ emir: { surum: number } }>(c.planlama, 'GET', `/adimli-emirler/${fason.u}`);
        const uy = await o.istek(c.planlama, 'POST', `/adimli-emirler/${fason.u}/uretim-yeri`, { opNo: k2!.n, yer: 'fason', firmaId: firma, terminGun: 5, surum: ayr.emir.surum });
        assert.equal(uy.statusCode, 200, uy.body);
        const sonra = await oku();
        const kontrolAdimi = sonra[sonra.findIndex((x) => x.id === fason.id) + 1];
        assert.equal(kontrolAdimi?.tur, 'ek', 'alt düğümdeki fasonun arkasına GKK girer');
        assert.equal(kontrolAdimi.dugum, gitti ? null : fason.dugum, gitti ? 'gitmiş fasonun kontrolü düğümsüz' : 'bekleyen fasonun kontrolü düğümlü');
        const dugumler = await o.vt().tx((db) => emirDugumleri(db, fason.u));
        assert.equal(dugumler.get(fason.n)?.dugumSonu, gitti, gitti ? 'gitmiş fason düğüm sonu kalır' : 'bekleyen fason düğüm sonu olmaktan çıkar');
      } finally {
        await tip(true);
      }
    });
  }
  // 4304 (Risk w1): hatalı parça kolu üstün patlatmasıyla çok katmanlı sayılır, kök adımı ve düğüm sonu olmayabilir (zincir üstte biter).
  // Plan hatasız kurulur, üstün birleşme adımı kolun son adımını bekler. Kol uretim-emirleri'nin açtığı biçimde elle kurulur.
  test('alt düğüm ortasından açılmış kol plana girer; üstün birleşme adımı kolun son adımından sonra başlar (4304)', async () => {
    const { makineA, denemeProjeId } = durum();
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const alt = await o.kartAc('yarimamul');
    await o.yururlugeAlinmisRota(alt, [a(), a({ bilesenler: [] })]);
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [{ malzemeId: alt, miktar: 1, fireYuzde: 0 }] }), a({ bilesenler: [] })]);
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
    const satirlar = await o.vt().tx((db) => db.sorgu<{ id: number; u: number; n: number; sira: number; dugum: string | null }>(
      `SELECT id, uretim_emri_id AS u, op_no AS n, sira, dugum FROM uretim_emirleri_is_emri
        WHERE uretim_emri_id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1) ORDER BY sira`, [k.isEmriIdleri[0]]));
    const [x, birlesme] = satirlar.filter((s) => s.dugum !== '0');
    const kolAdimi = await o.vt().tx(async (db) => {
      const kol = (await db.tek<{ id: number }>(
        `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no, kaynak_rota_revizyonu_id, patlatma_id, durum, ust_emir_id, bolunme_sira, birlesme_op_no, proje_id)
         SELECT parca_no, parca_ad, 2, acan_id, malzeme_no, kaynak_rota_revizyonu_id, patlatma_id, durum, id, $2, $3, proje_id FROM uretim_emri WHERE id = $1 RETURNING id`,
        [x!.u, x!.sira, birlesme!.n]))!.id;
      await db.sorgu('UPDATE uretim_emri SET adet = 3 WHERE id = $1', [x!.u]);
      const id = (await db.tek<{ id: number }>(
        `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, makine_id, ayar_suresi_dk, birim_sure_dk, bagimlilik, dugum, dugum_malzeme_id, kaynak_op_no, birim_carpani)
         SELECT $2, 1, op_no, operasyon_tipi_id, ad, makine_id, ayar_suresi_dk, birim_sure_dk, bagimlilik, dugum, dugum_malzeme_id, kaynak_op_no, birim_carpani FROM uretim_emirleri_is_emri WHERE id = $1 RETURNING id`,
        [x!.id, kol]))!.id;
      await db.sorgu('INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id) VALUES ($1)', [id]);
      return id;
    });
    const p = await o.taslaktaOner();
    const yk = o.yer(p, kolAdimi), yb = o.yer(p, birlesme!.id);
    assert.ok(yk && yb, JSON.stringify(p.yerlesmemis));
    assert.ok(Date.parse(yb.baslangic) >= Date.parse(yk.bitis), 'birleşme adımı kolun son adımını bekler');
  });
  test('alt parçanın sonuna elle eklenen iş önündeki adımın rota yerini almaz (5773)', async () => {
    const { makineA, denemeProjeId } = durum();
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const alt = await o.kartAc('yarimamul');
    const alt2 = await o.kartAc('yarimamul');
    for (const m of [alt, alt2]) await o.yururlugeAlinmisRota(m, [a()]);
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [alt, alt2].map((malzemeId) => ({ malzemeId, miktar: 1, fireYuzde: 0 })) })]);
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
    const oku = () => o.vt().tx((db) => db.sorgu<{ id: number; u: number; n: number; tip: number; dugum: string | null; tur: string }>(
      `SELECT id, uretim_emri_id AS u, op_no AS n, operasyon_tipi_id AS tip, dugum, tur FROM uretim_emirleri_is_emri
        WHERE uretim_emri_id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1) ORDER BY sira`, [k.isEmriIdleri[0]]));
    const ilk = (await oku()).find((x) => x.dugum !== '0')!;
    const { emir } = await tamam<{ emir: { surum: number } }>(c.planlama, 'GET', `/adimli-emirler/${ilk.u}`);
    await tamam(c.planlama, 'POST', `/adimli-emirler/${ilk.u}/ek-adim`, { surum: emir.surum, oncekiOpNo: ilk.n, opNo: ilk.n + 5, ad: 'Ek iş', operasyonTipiId: ilk.tip,
      kaynak: null, tur: 'ek', aciklama: null, ayarSuresiDk: '10', birimSureDk: '1', terminGun: null });
    const [once, ek, ikinci, kok] = await oku();
    assert.deepEqual([ek!.tur, ek!.dugum], ['ek', once!.dugum]);
    const e = (await tamam<ReceteRotaDurumCevabi>(c.planlama, 'GET', '/recete-rota/durum')).emirler!.orders.find((x) => x.id === String(ilk.u))!;
    assert.deepEqual([e.dugumler!.map((d) => [d.ustOpNo, d.adimlar.map((x) => x.opNo)]), e.ekAdimlar?.map((x) => x.opNo)], [[[kok!.n, [once!.n]], [kok!.n, [ikinci!.n]]], [ek!.n]]);
    // Makinesi seçilmemiş ek işe önündeki adımın rotadaki makinesi önerilmez.
    const p = await planOku();
    assert.equal(p.yerlesmemis.find((x) => x.isEmriId === ek!.id)?.nedenKodu, 'ek-adaysiz');
  });
  test('kökteki fasonun arkasına giren GKK kök düğümünü alır; ardılı fasonun termin günü kadar bekler (4297)', async () => {
    const { makineA, yoneticiId, denemeProjeId } = durum();
    const firma = (await o.vt().tx((db) => db.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason 4297 kok', 'tedarikci', $1, true) RETURNING id", [yoneticiId])))!.id;
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const alt = await o.kartAc('yarimamul');
    await o.yururlugeAlinmisRota(alt, [a()]);
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [{ malzemeId: alt, miktar: 1, fireYuzde: 0 }] }), a({ bilesenler: [] }), a({ bilesenler: [] })]);
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
    const oku = () => o.vt().tx((db) => db.sorgu<{ id: number; u: number; n: number; dugum: string | null }>(
      'SELECT id, uretim_emri_id AS u, op_no AS n, dugum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1) ORDER BY sira', [k.isEmriIdleri[0]]));
    const once = await oku();
    const [k1, k2, k3] = once.filter((x) => x.dugum === '0').sort((x, y) => x.n - y.n);
    const ayr = await tamam<{ emir: { surum: number } }>(c.planlama, 'GET', `/adimli-emirler/${k1!.u}`);
    const uy = await o.istek(c.planlama, 'POST', `/adimli-emirler/${k1!.u}/uretim-yeri`, { opNo: k2!.n, yer: 'fason', firmaId: firma, terminGun: 5, surum: ayr.emir.surum });
    assert.equal(uy.statusCode, 200, uy.body);
    const yeni = (await oku()).find((x) => !once.some((y) => y.id === x.id));
    assert.equal(yeni?.dugum, '0', 'kök fasonun arkasındaki GKK kök düğümündedir');
    const p = await o.taslaktaOner();
    const y1 = o.yer(p, k1!.id), y3 = o.yer(p, k3!.id);
    assert.ok(y1 && y3, JSON.stringify(p.yerlesmemis));
    const gun = (Date.parse(y3.baslangic) - Date.parse(y1.bitis)) / 86_400_000;
    assert.ok(gun >= 5 - 1e-6 && gun < 6, `kökün üçüncü adımı ilkin bitişinden ${String(gun)} gün sonra`);
  });
  // 4498 D2: 4309 "ayrı emir" ile açılan alt emir (besledigi_emir_id) /recete-rota/durum cevabında ana emrin tüketen düğüm adımına bağlı gelir
  // ve motor ana emrin tüketen adımını alt emrin son adımından sonra başlatır (T13 uçtan uca).
  test('ayrı yarı mamul emri ana emrin tüketen düğüm adımına bağlanır; tüketen adım alt emrin son adımını bekler (4498)', async () => {
    const { makineA, denemeProjeId } = durum();
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const alt2 = await o.kartAc('yarimamul');
    await o.yururlugeAlinmisRota(alt2, [a(), a({ bilesenler: [] })]);
    const alt = await o.kartAc('yarimamul');
    await o.yururlugeAlinmisRota(alt, [a({ bilesenler: [{ malzemeId: alt2, miktar: 3, fireYuzde: 0 }] }), a({ bilesenler: [] })]);
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [{ malzemeId: alt, miktar: 2, fireYuzde: 0 }] }), a({ bilesenler: [] })]);
    const k = await tamam<{ uretimEmriId: number; altEmirler?: { uretimEmriId: number; dugum: string }[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`,
      { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true, seviye: 1, ayriEmirDugumleri: ['0.1.1'] });
    assert.deepEqual((k.altEmirler ?? []).map((x) => x.dugum), ['0.1.1']);
    const altEmir = k.altEmirler![0]!.uretimEmriId;
    const ana = await o.vt().tx((db) => db.sorgu<{ id: number; n: number; kaynak: number | null; dugum: string | null }>(
      'SELECT id, op_no AS n, kaynak_op_no AS kaynak, dugum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [k.uretimEmriId]));
    const tuketen = ana.find((x) => x.dugum === '0.1')!;
    const altAdimlar = await o.vt().tx((db) => db.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [altEmir]));
    const d = await tamam<ReceteRotaDurumCevabi>(c.planlama, 'GET', '/recete-rota/durum');
    assert.doesNotThrow(() => durumEmirlerSemasi.parse(d.emirler));
    const emir = d.emirler!.orders.find((x) => x.id === String(altEmir))!;
    assert.deepEqual(emir.besleme, { ust: String(k.uretimEmriId), ustDugum: '0.1', ustOpNo: tuketen.kaynak, birim: 3 });
    assert.equal(d.emirler!.orders.find((x) => x.id === String(k.uretimEmriId))!.besleme, undefined);
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    const yt = m.yerlesimler.find((y) => y.isEmriId === tuketen.id), ya = m.yerlesimler.find((y) => y.isEmriId === altAdimlar.at(-1)!.id);
    assert.ok(yt && ya, JSON.stringify(m.yerlesmeyen));
    assert.ok(Date.parse(yt.baslangic) >= Date.parse(ya.bitis), 'ana emrin tüketen adımı ayrı emrin son adımını bekler');
  });
  // 5780: elle eklenen iş, arkasına (öncülü yoksa önüne) girdiği parçanın siparişinde dizilir; üst parçanın aynı anahtarlı adımına bağlanmaz.
  // altlar: alt parçaların adım sayısı; biten: ekleme öncesi biten ilk iş sayısı; ekler: [önündeki işin sırası (-1: en başa), numara farkı]; sira: plandaki iş sırası (E: eklenen).
  for (const [ad, altlar, kokAdim, ekler, beklenen, biten = 0] of [
    ['tek adımlı alt parçanın sonuna', [1, 1], 1, [[0, 5]], [[0, 'E0'], ['E0', 2]]],
    ['alt parçanın iki işinin arasına', [2, 1], 1, [[0, 5]], [[0, 'E0'], ['E0', 1], [1, 3], [2, 3]]],
    ['alt parçanın sonuna art arda iki iş', [1, 1], 2, [[0, 3], [1, 3]], [[0, 'E0'], ['E0', 'E1'], ['E1', 2], [2, 3]]],
    ['alt parçanın bitmiş işinin arkasına art arda iki iş', [2, 1], 1, [[0, 3], [1, 3]], [['E0', 'E1'], ['E1', 1], [1, 3], [2, 3]], 1],
    ['ana ürünün iki işinin arasına', [1, 1], 2, [[2, 5]], [[0, 2], [1, 2], [2, 'E0'], ['E0', 3]]],
    ['montajdan önceki son alt parçanın sonuna (5781)', [1, 2], 1, [[2, 10]], [[1, 2], [2, 'E0'], ['E0', 3], [0, 3]]],
    ['ilk alt parçanın önüne', [2, 1], 1, [[-1, -5]], [['E0', 0], [0, 1], [1, 3], [2, 3]]],
  ] as const) test(`çok katmanlı emirde ${ad} eklenen iş plana yerleşir, sırası korunur (5780)`, async () => {
    const { makineA, makineB, denemeProjeId } = durum();
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const kartlar: number[] = [];
    for (const n of altlar) {
      const alt = await o.kartAc('yarimamul');
      await o.yururlugeAlinmisRota(alt, Array.from({ length: n }, (_, i) => a(i === 0 ? {} : { bilesenler: [] })));
      kartlar.push(alt);
    }
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, Array.from({ length: kokAdim }, (_, i) => a({ bilesenler: i === 0 ? kartlar.map((malzemeId) => ({ malzemeId, miktar: 1, fireYuzde: 0 })) : [] })));
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
    const oku = () => o.vt().tx((db) => db.sorgu<{ id: number; u: number; n: number; tip: number }>(
      `SELECT id, uretim_emri_id AS u, op_no AS n, operasyon_tipi_id AS tip FROM uretim_emirleri_is_emri
        WHERE uretim_emri_id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1) ORDER BY sira`, [k.isEmriIdleri[0]]));
    const ilk = await oku(), eklenen: number[] = [];
    for (const x of ilk.slice(0, biten)) await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 5 WHERE id = $1", [x.id]));
    for (const [sira, fark] of ekler) {
      const l = await oku(), once = sira < 0 ? null : l[sira]!, komsu = once ?? l[0]!;
      const { emir } = await tamam<{ emir: { surum: number } }>(c.planlama, 'GET', `/adimli-emirler/${komsu.u}`);
      await tamam(c.planlama, 'POST', `/adimli-emirler/${komsu.u}/ek-adim`, { surum: emir.surum, oncekiOpNo: once?.n ?? null, opNo: komsu.n + fark, ad: 'Ek iş', operasyonTipiId: komsu.tip,
        kaynak: { tur: 'makine', id: makineB }, tur: 'ek', aciklama: null, ayarSuresiDk: '90', birimSureDk: '1', terminGun: null });
      eklenen.push((await oku()).find((x) => !l.some((y) => y.id === x.id))!.id);
    }
    const idOf = (x: number | string) => (typeof x === 'number' ? ilk[x]!.id : eklenen[Number(x.slice(1))]!);
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    const taslak = await o.taslaktaOner();
    for (const yerler of [m.yerlesimler, taslak.yerlesimler]) {
      const yer = (x: number | string) => yerler.find((y) => y.isEmriId === idOf(x));
      for (const [once, sonra] of beklenen) {
        assert.ok(yer(once) && yer(sonra), JSON.stringify([once, sonra, m.yerlesmeyen, taslak.yerlesmemis]));
        assert.ok(Date.parse(yer(sonra)!.baslangic) >= Date.parse(yer(once)!.bitis), `${String(sonra)}, ${String(once)} bitmeden başlamaz`);
      }
    }
  });
  // 5782: alt parçanın son işinden sonra elle eklenen fasonu montaj, fasonun önündeki işin bitişinden bekler.
  for (const [ad, altlar, once, ardi] of [
    ['ilk alt parçanın', [2, 1], 1, false], ['tek işli alt parçanın', [1, 1], 0, false], ['ardında ek iş de olan alt parçanın', [2, 1], 1, true],
  ] as const) test(`${ad} sonuna eklenen fasonun süresini montaj bekler (5782)`, async () => {
    const { makineA, makineB, yoneticiId, denemeProjeId } = durum();
    const firma = (await o.vt().tx((db) => db.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason 5782 ${ad}`, yoneticiId])))!.id;
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const kartlar: number[] = [];
    for (const n of altlar) {
      const alt = await o.kartAc('yarimamul');
      await o.yururlugeAlinmisRota(alt, Array.from({ length: n }, (_, i) => a(i === 0 ? {} : { bilesenler: [] })));
      kartlar.push(alt);
    }
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: kartlar.map((malzemeId) => ({ malzemeId, miktar: 1, fireYuzde: 0 })) })]);
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
    const oku = () => o.vt().tx((db) => db.sorgu<{ id: number; u: number; n: number; tip: number }>(
      `SELECT id, uretim_emri_id AS u, op_no AS n, operasyon_tipi_id AS tip FROM uretim_emirleri_is_emri
        WHERE uretim_emri_id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1) ORDER BY sira`, [k.isEmriIdleri[0]]));
    const ilk = await oku(), on = ilk[once]!, montaj = ilk.at(-1)!;
    const ekle = async (oncekiOpNo: number, opNo: number, ek: Record<string, unknown>) => {
      const { emir } = await tamam<{ emir: { surum: number } }>(c.planlama, 'GET', `/adimli-emirler/${on.u}`);
      await tamam(c.planlama, 'POST', `/adimli-emirler/${on.u}/ek-adim`, { surum: emir.surum, oncekiOpNo, opNo, ad: 'Ek', operasyonTipiId: on.tip, tur: 'ek', aciklama: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null, ...ek });
    };
    await ekle(on.n, on.n + 3, { kaynak: { tur: 'fason', id: firma }, terminGun: 5 });
    if (ardi) await ekle(on.n + 3, on.n + 6, { kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: '10', birimSureDk: '1' });
    const ek = ardi ? (await oku()).find((x) => x.n === on.n + 6)! : null;
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    const taslak = await o.taslaktaOner();
    for (const [yol, yerler] of [['motor', m.yerlesimler], ['taslak', taslak.yerlesimler]] as const) {
      const yer = (id: number) => yerler.find((y) => y.isEmriId === id);
      const y0 = yer(on.id), ym = yer(montaj.id), ye = ek === null ? null : yer(ek.id);
      assert.ok(y0 && ym && ye !== undefined, `${yol}: ${JSON.stringify([m.yerlesmeyen, taslak.yerlesmemis])}`);
      const gun = (Date.parse((ye ?? ym).baslangic) - Date.parse(y0.bitis)) / 86_400_000;
      assert.ok(gun >= 5 - 1e-6 && gun < 7, `${yol}: fasonun önündeki işin bitişinden ${String(gun)} gün sonra`);
      if (ye) assert.ok(Date.parse(ym.baslangic) >= Date.parse(ye.bitis), `${yol}: montaj ek işi bekler`);
    }
  });
  test('RR-7: istasyonlu alt düğüm adımı motor yerleşiminde istasyonun makinesini alır (kök rotada olmayan op numarası)', async () => {
    const { istasyonA, makineA, denemeProjeId } = durum();
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'istasyon', id: istasyonA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const alt = await o.kartAc('yarimamul');
    await o.yururlugeAlinmisRota(alt, [a(), a({ bilesenler: [] })]);
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [{ malzemeId: alt, miktar: 1, fireYuzde: 0 }] }), a({ bilesenler: [] })]);
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 3, teslim: null, cokKatmanli: true });
    assert.equal(k.isEmriIdleri.length, 4);
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    for (const id of k.isEmriIdleri) {
      assert.equal(m.yerlesmeyen.find((x) => x.isEmriId === id), undefined, `iş ${String(id)} yerleşmeli: ${JSON.stringify(m.yerlesmeyen)}`);
      assert.deepEqual(m.yerlesimler.find((y) => y.isEmriId === id)?.kaynak, { tur: 'makine', id: makineA });
    }
  });
});
