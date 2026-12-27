import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { EN_COK_KAYIT, type KayitTuru, type SecilebilirTur, type SecimSorgusu } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { secimListesi } from './liste.ts';
import { cikmadi, kayitCiktisi, yazdir } from './servis.ts';

// 5353: seçerek basma listeleri (gerçek PostgreSQL). Veriler ORN-.
describe('etiket-merkezi: seçim listesi', () => {
  let ortam: TestVeritabani | undefined;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  let kisi: Kullanici;
  let kisiId = 0;
  const depo = { ana: 0, yan: 0 };
  const malzeme = { mil: 0, flans: 0 };

  const liste = (tur: SecilebilirTur, ek: Partial<SecimSorgusu> = {}, kim: Kullanici = kisi) => o().vt.tx((db) => secimListesi(db, kim, { tur, basilmamis: false, ...ek }));
  const basliklar = async (tur: SecilebilirTur, ek: Partial<SecimSorgusu> = {}) => (await liste(tur, ek)).satirlar.map((k) => k.baslik);
  const bas = (tur: KayitTuru, idler: number[], sablon: string, adet = 1) => o().vt.tx((db) => yazdir(db, kisi, sablon, { adet, kayit: { tur, idler } }));
  // Yazıcıdan hata dönmüş baskı: defterde satırı vardır, basılmış sayılmaz.
  const hataliBaski = (tur: string, id: number) => o().sahip.sorgu(
    `WITH b AS (INSERT INTO etiket_merkezi_baski (sablon_anahtar, adet, kisi_id, sonuc, hata, yazici_id) VALUES ('konum-50x25', 1, $1, 'hata', 'ulaşılamadı',
       (SELECT id FROM etiket_merkezi_yazici LIMIT 1)) RETURNING id) INSERT INTO etiket_merkezi_baski_kaydi (baski_id, kaynak_tur, kaynak_id) SELECT id, $2, $3 FROM b`, [kisiId, tur, id]);
  const yerAc = (kod: string, ek: { depo?: number; tur?: string; ad?: string | null; aktif?: boolean } = {}) => tek(
    'INSERT INTO stok_konum (depo_id, kod, tur, ad, aktif) VALUES ($1, $2, $3, $4, $5) RETURNING id', [ek.depo ?? depo.ana, kod, ek.tur ?? 'depo_zemini', ek.ad ?? null, ek.aktif ?? true]);
  const kartAc = (sira: number, ad: string, ek: { tur?: string; durum?: string } = {}) => tek(
    `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, hizmet_yonu, acan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, $2, 'ESL-', $3, $4, $5, CASE WHEN $2 = 'hizmet' THEN 'alinan' END, $6, $6) RETURNING no AS id`,
    [`esl-${String(sira)}`, ek.tur ?? 'hammadde', sira, ek.durum ?? 'aktif', JSON.stringify({ id: `esl-${String(sira)}`, com: { ad } }), kisiId]);
  const lotAc = async (no: string, yerler: { konum: number; miktar?: number; durum?: string }[], ek: { malzeme?: number; emir?: number; kart?: number } = {}): Promise<number> => {
    const m = ek.malzeme ?? malzeme.mil;
    const id = await tek('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id, uretim_emri_id, refakat_partisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id::int AS id', [m, no, kisiId, ek.emir ?? null, ek.kart ?? null]);
    for (const y of yerler) await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris, kalite_durumu) VALUES ($1, $2, $3, $4, now(), $5)', [m, y.konum, id, y.miktar ?? 5, y.durum ?? 'serbest']);
    return id;
  };

  before(async () => {
    ortam = await testVeritabaniKur('etiket_merkezi_liste');
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Örnek Basan', kullaniciAdi: 'ornek.basan', parola: 'dogru-parola-1' }));
    kisi = { id: kisiId, ad: 'Örnek Basan', islemler: ['etiket-merkezi.bas', 'etiket-merkezi.oku', 'sayfa.uretim-emirleri', 'sevkiyat.oku'] } as unknown as Kullanici;
    await tek("INSERT INTO etiket_merkezi_yazici (ad, dil, dpi, baglanti, adres, degistiren_kisi_id) VALUES ('ORN-AG', 'zpl', 203, 'ag', '10.0.0.9', $1) RETURNING id", [kisiId]);
    depo.ana = await tek("SELECT id FROM stok_depo WHERE kod = 'ANA'");
    depo.yan = await tek("INSERT INTO stok_depo (kod, ad) VALUES ('ORNYAN', 'ORN Yan depo') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ESL-', 0)");
    malzeme.mil = await kartAc(1, 'Örnek çelik mil');
    malzeme.flans = await kartAc(2, 'Örnek flanş', { tur: 'mamul' });
  });
  after(async () => { await ortam?.kaldir(); });

  test('raf: yalnız kullanımdaki raflar, bölüm adıyla ve sayı sırasıyla; arama ve bölüm süzer, bölüm listesi süzgeçten daralmaz', async () => {
    const salon = (kod: string, ad: string) => tek('INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ($1, $2, 20, 20, 5, $3) RETURNING id', [kod, ad, kisiId]);
    const [s1, s2] = [await salon('ORNS1', 'ORN Hammadde bölümü'), await salon('ORNS2', 'ORN Mamul bölümü')];
    const raf = (s: number, kod: string, ad: string, aktif = true) => tek(
      `INSERT INTO atolye_raf (salon_id, kod, ad, tur, bolme_sayisi, kat_sayisi, goz_sayisi, bolme_genisligi, derinlik, yukseklik, x, z, donus, aktif)
       VALUES ($1, $2, $3, 'palet', 1, 1, 1, 1, 1, 2, 5, 5, 0, $4) RETURNING id`, [s, kod, ad, aktif]);
    const r10 = await raf(s1, 'R10', 'Örnek ince raf');
    await raf(s1, 'R2', 'R2');
    await raf(s2, 'R3', 'Örnek palet rafı');
    await raf(s1, 'R9', 'Sökülen raf', false);
    const l = await liste('raf');
    assert.deepEqual(l.satirlar.map((k) => [k.baslik, k.ayrinti, k.grup]), [['R2', '', 'ORN Hammadde bölümü'], ['R3', 'Örnek palet rafı', 'ORN Mamul bölümü'], ['R10', 'Örnek ince raf', 'ORN Hammadde bölümü']]);
    assert.deepEqual([l.toplam, l.gruplar], [3, ['ORN Hammadde bölümü', 'ORN Mamul bölümü']]);
    assert.deepEqual(await basliklar('raf', { q: 'İNCE' }), ['R10']);
    const suzulmus = await liste('raf', { grup: 'ORN Mamul bölümü', q: 'ince' });
    assert.deepEqual([suzulmus.satirlar, suzulmus.toplam, suzulmus.gruplar.length], [[], 0, 2]);
    // Aynı rafı ikinci kişi birkaç saniye sonra basarsa bugünkü soru gelir.
    await bas('raf', [r10], 'raf-100x100');
    await assert.rejects(o().vt.tx((db) => yazdir(db, kisi, 'raf-100x100', { adet: 1, kayit: { tur: 'raf', idler: [r10] }, azOnceSor: true })), (h: { kod?: string }) => h.kod === 'ONAY_GEREKLI');
    assert.deepEqual(await basliklar('raf', { basilmamis: true }), ['R2', 'R3']);
  });

  test('yer: kapalı yer, istasyonun yeri ve gerçek yer olmayan konum listede yok; 200 kayıttan çoğunda toplam görünür, basılanlar düşünce kalanı gelir', async () => {
    await yerAc('YP-1', { aktif: false });
    await yerAc('YP-2', { tur: 'bilemede' });
    await yerAc('YA-1', { tur: 'ara_alan', ad: 'Örnek ara alan', depo: depo.yan });
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT $1, 'YZ-' || lpad(n::text, 4, '0'), 'depo_zemini' FROM generate_series(1, 203) n", [depo.yan]);
    const hepsi = await liste('konum', { grup: 'ORN Yan depo' });
    assert.deepEqual([hepsi.satirlar.length, hepsi.toplam], [EN_COK_KAYIT, 204]);
    assert.deepEqual([hepsi.satirlar[0]?.baslik, hepsi.satirlar[0]?.ayrinti, hepsi.satirlar[0]?.grup, hepsi.satirlar[0]?.basim], ['YA-1', 'Örnek ara alan', 'ORN Yan depo', null]);
    assert.deepEqual(hepsi.gruplar, ['Ana depo', 'ORN Yan depo']);
    assert.deepEqual(await basliklar('konum', { q: 'yp-' }), []);
    assert.deepEqual(await basliklar('konum', { q: 'örnek ARA' }), ['YA-1']);
    await bas('konum', hepsi.satirlar.map((k) => k.id), 'konum-50x25');
    const kalan = await liste('konum', { grup: 'ORN Yan depo', basilmamis: true });
    assert.deepEqual([kalan.satirlar.map((k) => k.baslik), kalan.toplam], [['YZ-0200', 'YZ-0201', 'YZ-0202', 'YZ-0203'], 4]);
    assert.notEqual((await liste('konum', { q: 'YA-1' })).satirlar[0]?.basim, null);
  });

  test('makine yeri: teslim yeri açılmamış ve kapalı istasyon yok; Yer listesinde istasyon yeri görünmez', async () => {
    const merkez = (kod: string, ad: string) => tek('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [kod, ad]);
    const [torna, freze] = [await merkez('ORN-T', 'ORN Torna'), await merkez('ORN-F', 'ORN Freze')];
    const ist = async (kod: string, m: number, ek: { yer?: boolean; aktif?: boolean } = {}) => {
      const id = await tek('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, $4) RETURNING id', [kod, `Örnek ${kod}`, m, ek.aktif ?? true]);
      if (ek.yer ?? true) await tek("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) VALUES ($1, $2, 'istasyon', $3) RETURNING id", [depo.ana, `IST-${kod}`, id]);
      return id;
    };
    const t1 = await ist('T1', torna);
    await ist('F1', freze);
    await ist('YOK1', torna, { yer: false });
    await ist('ESKI1', torna, { aktif: false });
    const l = await liste('istasyon');
    assert.deepEqual(l.satirlar.map((k) => [k.baslik, k.ayrinti, k.grup]), [['IST-F1', 'Örnek F1', 'ORN Freze'], ['IST-T1', 'Örnek T1', 'ORN Torna']]);
    assert.deepEqual(l.satirlar.find((k) => k.baslik === 'IST-T1')?.id, t1);
    assert.deepEqual(await basliklar('istasyon', { grup: 'ORN Torna' }), ['IST-T1']);
    assert.deepEqual(await basliklar('konum', { q: 'IST-' }), []);
  });

  test('malzeme kodu: yalnız aktif kartlar; taslak, pasif, deneme ve hizmet kartı yok; tür süzer', async () => {
    const [taslak, pasif, hizmet, deneme] = [
      await kartAc(3, 'Örnek taslak', { durum: 'taslak' }), await kartAc(4, 'Örnek pasif', { durum: 'pasif' }), await kartAc(5, 'Örnek hizmet', { tur: 'hizmet' }), await kartAc(6, 'Örnek deneme')];
    await o().sahip.sorgu("INSERT INTO ayarlar_deneme_isareti (tur, kimlik, isaretleyen_id) VALUES ('malzeme', $1, $2)", [deneme, kisiId]);
    const l = await liste('malzeme', { q: 'ESL-' });
    assert.deepEqual(l.satirlar.map((k) => [k.id, k.ayrinti, k.grup]), [[malzeme.mil, 'Örnek çelik mil', 'Hammadde'], [malzeme.flans, 'Örnek flanş', 'Mamul']]);
    for (const no of [taslak, pasif, hizmet, deneme]) assert.equal(l.satirlar.some((k) => k.id === no), false);
    assert.deepEqual(l.gruplar, ['Hammadde', 'Mamul']);
    assert.deepEqual((await liste('malzeme', { grup: 'Mamul' })).satirlar.map((k) => k.id), [malzeme.flans]);
    await bas('malzeme', [malzeme.mil], 'malzeme-50x25');
    const kalan = await liste('malzeme', { basilmamis: true });
    assert.deepEqual([kalan.satirlar.map((k) => k.id), kalan.toplam], [[malzeme.flans], 1]);
  });

  test('depodaki malzeme: dolu bakiyesi olan lotlar; üretim lotu, hatalı ayrılan ve birleşen lot yok; satırdaki etiket sayısı basılanla aynı', async () => {
    const [a, b, c] = [await yerAc('LA-1'), await yerAc('LA-2'), await yerAc('LA-3', { depo: depo.yan })];
    const bir = await lotAc('ORN-LT-1', [{ konum: a }]);
    const uc = await lotAc('ORN-LT-3', [{ konum: a }, { konum: b }, { konum: c }], { malzeme: malzeme.flans });
    const iki = await lotAc('ORN-LT-2', [{ konum: b, durum: 'serbest' }, { konum: b, durum: 'karar_bekliyor' }]);
    await lotAc('ORN-LT-BOS', []);
    await lotAc('ORN-LT-EKSI', [{ konum: a, miktar: -2 }]);
    const merkez = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-L', 'ORN Lot') RETURNING id");
    const ist = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORN-L', 'Örnek L', $1) RETURNING id", [merkez]);
    const emir = await tek("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-P1', 'Örnek', 10, $1, $2) RETURNING id", [ist, kisiId]);
    const kart = (sira: number, lotNo: string | null, birlestigi: number | null = null) => tek(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet, birlestigi_refakat_partisi_id, birlesme_zamani)
       VALUES ($1, $2, $3, $4, $5, 5, $6, CASE WHEN $6::int IS NULL THEN NULL ELSE now() END) RETURNING id`, [emir, sira, malzeme.flans, kisiId, lotNo, birlestigi]);
    const lotKarti = await kart(1, 'ORN-UL-1');
    const uretimden = { malzeme: malzeme.flans, emir };
    await lotAc('ORN-UL-1', [{ konum: a }], { ...uretimden, kart: lotKarti });
    await lotAc('ORN-UL-1-H1', [{ konum: a }], { ...uretimden, kart: await kart(2, 'ORN-UL-1-H1') });
    await lotAc('ORN-BIRLESEN', [{ konum: a }], { ...uretimden, kart: await kart(3, null, lotKarti) });
    const numarasiz = await lotAc('ORN-ESKI-KART', [{ konum: a }], { ...uretimden, kart: await kart(4, null) });

    const l = await liste('lot');
    assert.deepEqual(l.satirlar.map((k) => k.id), [numarasiz, iki, uc, bir], 'yeni lot başta');
    assert.deepEqual(l.satirlar.filter((k) => k.baslik.startsWith('ORN-LT')).map((k) => [k.ayrinti.split(' · ').slice(1).join(' · '), k.grup]), [
      ['Örnek çelik mil · LA-2, 2 etiket', 'Ana depo'], ['Örnek flanş · 3 yerde, 3 etiket', 'Ana depo, ORN Yan depo'], ['Örnek çelik mil · LA-1', 'Ana depo']]);
    assert.deepEqual(await basliklar('lot', { grup: 'ORN Yan depo' }), ['ORN-LT-3']);
    assert.deepEqual(await basliklar('lot', { q: 'flanş' }), ['ORN-ESKI-KART', 'ORN-LT-3'], 'malzemenin adıyla bulunur');
    assert.deepEqual(await basliklar('lot', { q: 'lt-2' }), ['ORN-LT-2']);
    // Liste miktar, tedarikçi ve fiyat taşımaz.
    assert.deepEqual(Object.keys(l.satirlar[0]!).sort(), ['ayrinti', 'basim', 'baslik', 'engel', 'grup', 'id']);

    // Ekranın sayısı önizlemeden, kâğıt sayısı basımdan gelir; ikisi de yer başına sayar.
    const onizleme = await o().vt.tx((db) => kayitCiktisi(db, 'malzeme-etiketi-100x50', { tur: 'lot', idler: [bir, iki, uc] }, { dil: 'zpl', dpi: 203, adet: 2, sade: false }));
    const baski = await bas('lot', [bir, iki, uc], 'malzeme-etiketi-100x50', 2);
    assert.deepEqual([onizleme.kayitlar.length, baski.sayfalar.length], [6, 6]);
    assert.deepEqual(await basliklar('lot', { basilmamis: true }), ['ORN-ESKI-KART']);
  });

  // Üretim lotu ve hatalı parça: iki emir, iki istasyon. Operatör yalnız ikinci istasyona atanmıştır, emir listesini göremez.
  describe('emre bağlı türler', () => {
    const emir = { bir: 0, iki: 0, deneme: 0 };
    const no = { bir: '', iki: '' };
    const lot = { torna: 0, freze: 0, depo: 0, stoksuz: 0, hatali: 0, gizli: 0 };
    const hatali = { bekleyen: 0, hurda: 0, red: 0, kabul: 0, iptal: 0, gizli: 0 };
    let operator: Kullanici;
    let hataliAc: (e: number, opNo: number, karar?: string | null, iptal?: boolean, kol?: number) => Promise<number>;
    let emirsiz: Kullanici;
    before(async () => {
      const merkez = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-E', 'ORN Emir') RETURNING id");
      const ist = async (kod: string, ad: string) => {
        const id = await tek('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [kod, ad, merkez]);
        return { id, konum: await tek("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) VALUES ($1, $2, 'istasyon', $3) RETURNING id", [depo.ana, `IST-${kod}`, id]) };
      };
      const [torna, freze] = [await ist('ORN-E1', 'ORN Torna 1'), await ist('ORN-E2', 'ORN Freze 2')];
      const emirAc = (istasyon: number) => tek("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-EP', 'Örnek gövde', 10, $1, $2) RETURNING id", [istasyon, kisiId]);
      [emir.bir, emir.iki, emir.deneme] = [await emirAc(torna.id), await emirAc(freze.id), await emirAc(torna.id)];
      await o().sahip.sorgu("INSERT INTO ayarlar_deneme_isareti (tur, kimlik, isaretleyen_id) VALUES ('uretim_emri', $1, $2)", [emir.deneme, kisiId]);
      const noOku = async (id: number) => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
      [no.bir, no.iki] = [await noOku(emir.bir), await noOku(emir.iki)];

      const tip = await tek("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNSL', 'ORN tip', 'TAL') RETURNING id");
      const neden = await tek("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORNSL', 'ORN ölçü dışı', 900) RETURNING id");
      let dakika = 0;
      hataliAc = async (e: number, opNo: number, karar: string | null = null, iptal = false, kol = e): Promise<number> => {
        const adim = await tek('INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad) VALUES ($1, $2, $2, $3, $4) RETURNING id', [e, opNo, tip, `OP ${String(opNo)}`]);
        return tek(
          `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id, zaman, karar, karar_kisi_id, karar_zamani, iptal_zamani, iptal_kisi_id)
           VALUES ($1, $2, $8, $2, CASE WHEN $3::text IS NULL THEN $2::int END, $4, 2, $5, timestamptz '2026-12-01T08:00:00Z' + make_interval(mins => $6), $3, CASE WHEN $3::text IS NOT NULL THEN $5::int END,
             CASE WHEN $3::text IS NOT NULL THEN now() END, CASE WHEN $7 THEN now() END, CASE WHEN $7 THEN $5::int END) RETURNING id`,
          [e, adim, karar, neden, kisiId, dakika++, iptal, kol]);
      };
      hatali.bekleyen = await hataliAc(emir.bir, 10);
      hatali.hurda = await hataliAc(emir.iki, 20, 'hurda');
      hatali.red = await hataliAc(emir.bir, 30, 'red');
      hatali.kabul = await hataliAc(emir.bir, 40, 'kabul');
      hatali.iptal = await hataliAc(emir.bir, 50, null, true);
      hatali.gizli = await hataliAc(emir.deneme, 60);

      let sira = 0;
      const lotAcik = async (e: number, lotNo: string, konum: number | null, ek: { hatali?: number; durum?: string; birlesen?: number } = {}): Promise<number> => {
        const kart = await tek(
          `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet, hatali_kaydi_id, durum, iptal_eden_kisi_id, iptal_zamani, birlestigi_refakat_partisi_id, birlesme_zamani)
           VALUES ($1, $2, $3, $4, $5, 5, $6, $7, CASE WHEN $7 = 'iptal' THEN $4::int END, CASE WHEN $7 = 'iptal' THEN now() END, $8::int, CASE WHEN $8::int IS NOT NULL THEN now() END) RETURNING id`,
          [e, ++sira, malzeme.flans, kisiId, lotNo, ek.hatali ?? null, ek.durum ?? 'acik', ek.birlesen ?? null]);
        await lotAc(lotNo, konum === null ? [] : [{ konum }], { malzeme: malzeme.flans, emir: e, kart });
        return kart;
      };
      lot.depo = await lotAcik(emir.bir, 'UL-ORN-1', await yerAc('UL-YER', { depo: depo.yan }));
      lot.torna = await lotAcik(emir.bir, 'UL-ORN-2', torna.konum);
      lot.freze = await lotAcik(emir.iki, 'UL-ORN-3', freze.konum);
      lot.hatali = await lotAcik(emir.bir, 'UL-ORN-2-H1', torna.konum, { hatali: hatali.bekleyen });
      lot.stoksuz = await lotAcik(emir.bir, 'UL-ORN-4', null);
      lot.gizli = await lotAcik(emir.deneme, 'UL-ORN-9', torna.konum);
      await lotAcik(emir.bir, 'UL-ORN-IPTAL', torna.konum, { durum: 'iptal' });
      await lotAcik(emir.bir, 'UL-ORN-BIRLESEN', torna.konum, { birlesen: lot.torna });

      const operatorId = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Örnek Operatör', kullaniciAdi: 'ornek.operator', parola: 'dogru-parola-1' }));
      await o().sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2000-01-01', 100)", [freze.id, operatorId]);
      operator = { id: operatorId, ad: 'Örnek Operatör', islemler: ['etiket-merkezi.oku', 'uretim-emirleri.ara-istasyon'] } as unknown as Kullanici;
      emirsiz = { ...kisi, islemler: ['etiket-merkezi.oku', 'etiket-merkezi.bas'] };
    });
    const idler = async (tur: SecilebilirTur, ek: Partial<SecimSorgusu> = {}, kim: Kullanici = kisi) => (await liste(tur, ek, kim)).satirlar.map((k) => k.id);

    test('üretim lotu: açık lotlar, stoğu olan önde; hatalı ve stoksuz lot nedeniyle gelir, kartı basılan ile engelsiz satır aynıdır', async () => {
      const l = await liste('malzeme-karti', { q: 'UL-ORN' });
      assert.deepEqual(l.satirlar.map((k) => k.id), [lot.hatali, lot.freze, lot.torna, lot.depo, lot.stoksuz]);
      assert.deepEqual(l.satirlar.map((k) => k.engel), [
        'UL-ORN-2-H1 hatalı parça; hatalı parça etiketini basın.', null, null, null, 'UL-ORN-4 için stok yok; adet bilinmiyor.']);
      const torna = l.satirlar.find((k) => k.id === lot.torna)!;
      assert.deepEqual([torna.baslik, torna.ayrinti.split(' · ').slice(1), torna.grup], ['UL-ORN-2', ['Örnek flanş', no.bir], 'ORN Torna 1']);
      assert.deepEqual([l.satirlar.find((k) => k.id === lot.depo)?.grup, l.satirlar.at(-1)?.grup], ['ORN Yan depo', null]);
      for (const yer of ['ORN Torna 1', 'ORN Freze 2', 'ORN Yan depo']) assert.ok(l.gruplar.includes(yer), yer);
      const cikan = await o().vt.tx((db) => kayitCiktisi(db, 'teslim-100x100', { tur: 'malzeme-karti', idler: l.satirlar.map((k) => k.id) }, { dil: 'zpl', dpi: 203, adet: 1, sade: false }));
      assert.deepEqual(cikan.kayitlar.map((k) => k.id).sort(), l.satirlar.filter((k) => k.engel === null).map((k) => k.id).sort());
    });

    test('üretim lotu: emir no, malzeme adı ve durduğu yerle süzülür; basılan "hiç basılmayan"dan düşer', async () => {
      assert.deepEqual(await idler('malzeme-karti', { q: no.iki.toLowerCase() }), [lot.freze]);
      assert.ok((await idler('malzeme-karti', { q: 'FLANŞ' })).includes(lot.torna));
      assert.deepEqual(await idler('malzeme-karti', { q: 'UL-ORN', grup: 'ORN Torna 1' }), [lot.hatali, lot.torna]);
      assert.deepEqual(await idler('malzeme-karti', { q: 'UL-ORN', grup: 'ORN Yan depo' }), [lot.depo]);
      await bas('malzeme-karti', [lot.torna], 'teslim-100x100');
      assert.deepEqual(await idler('malzeme-karti', { q: 'UL-ORN', basilmamis: true }), [lot.hatali, lot.freze, lot.depo, lot.stoksuz]);
      assert.notEqual((await liste('malzeme-karti', { q: 'UL-ORN-2' })).satirlar.find((k) => k.id === lot.torna)?.basim, null);
    });

    test('hatalı parça: kararsız, hurda ve red yeniden eskiye; kabul edilen ve iptal edilen yok; emir ile operasyon birlikte aranır', async () => {
      const l = await liste('hatali-parca');
      assert.deepEqual(l.satirlar.map((k) => k.id), [hatali.red, hatali.hurda, hatali.bekleyen]);
      assert.deepEqual([l.toplam, l.gruplar], [3, ['KARAR BEKLİYOR', 'HURDA', 'RED']]);
      const b = l.satirlar.at(-1)!;
      assert.deepEqual([b.baslik, b.ayrinti, b.grup, b.engel], [`${no.bir} OP 10`, 'Örnek gövde · 2 adet · ORN ölçü dışı', 'KARAR BEKLİYOR', null]);
      assert.deepEqual(await idler('hatali-parca', { q: b.baslik }), [hatali.bekleyen]);
      assert.deepEqual(await idler('hatali-parca', { grup: 'KARAR BEKLİYOR' }), [hatali.bekleyen]);
      assert.deepEqual(await idler('hatali-parca', { grup: 'HURDA' }), [hatali.hurda]);
      assert.deepEqual(await idler('hatali-parca', { grup: 'YOK' }), []);
      await bas('hatali-parca', [hatali.red], 'hatali-parca-100x100');
      assert.deepEqual(await idler('hatali-parca', { basilmamis: true }), [hatali.hurda, hatali.bekleyen]);
    });

    test('T23: göremediği emrin lotu ve hatalı parçası listede, toplamda ve süzgeçte yok', async () => {
      const lotlar = await liste('malzeme-karti', {}, operator);
      assert.deepEqual([lotlar.satirlar.map((k) => k.id), lotlar.toplam, lotlar.gruplar], [[lot.freze], 1, ['ORN Freze 2']]);
      const parcalar = await liste('hatali-parca', {}, operator);
      assert.deepEqual([parcalar.satirlar.map((k) => k.id), parcalar.toplam, parcalar.gruplar], [[hatali.hurda], 1, ['HURDA']]);
      // Emir numarasıyla aramak da göstermez.
      assert.deepEqual(await idler('malzeme-karti', { q: no.bir }, operator), []);
      const bos = { satirlar: [], toplam: 0, gruplar: [] };
      // Emir araması yetkisi olmayan, istasyona atanmış olsa da görmez.
      const atanmis = { ...operator, islemler: ['etiket-merkezi.oku'] } as unknown as Kullanici;
      for (const tur of ['malzeme-karti', 'hatali-parca'] as const) for (const kim of [emirsiz, atanmis]) assert.deepEqual(await liste(tur, {}, kim), bos, tur);
      // Deneme işaretli emir aramada çıkmaz, listede de yoktur.
      assert.equal((await idler('malzeme-karti')).includes(lot.gizli), false);
      assert.equal((await idler('hatali-parca')).includes(hatali.gizli), false);
    });

    test('hatalı parça: kaydı taşıyan kol görülüyorsa ana emri görmeyen de bulur; başlamamış taslak emrinki operatöre çıkmaz', async () => {
      const kol = await tek('INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) SELECT parca_no, parca_ad, adet, istasyon_id, acan_id FROM uretim_emri WHERE id = $1 RETURNING id', [emir.iki]);
      const kolda = await hataliAc(emir.bir, 70, null, false, kol);
      const taslak = await hataliAc(emir.iki, 80);
      assert.deepEqual(await idler('hatali-parca', {}, operator), [taslak, kolda, hatali.hurda]);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [emir.iki]);
      const l = await liste('hatali-parca', {}, operator);
      assert.deepEqual([l.satirlar.map((k) => k.id), l.toplam, l.gruplar], [[kolda], 1, ['KARAR BEKLİYOR']]);
      assert.equal((await liste('malzeme-karti', {}, operator)).toplam, 0);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [emir.iki]);
      await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = now(), iptal_kisi_id = $2 WHERE id = ANY($1::int[])', [[kolda, taslak], kisiId]);
    });

    test('sevk kolisi: yalnız sevkiyatı gören okur; teslimi süren önce; kaldırılan, iptal edilen, gelen ve fason kalem yok', async () => {
      const firma = (ad: string) => tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [ad, kisiId]);
      const [a, b] = [await firma('ORN Müşteri A'), await firma('ORN Müşteri B')];
      const nokta = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('ORN Nokta', 'musteri', 39.95, 32.75, $1) RETURNING id", [b]);
      const is = async (belgeNo: string, tarih: string, durum = 'havuzda', iptal = false) => tek(
        `INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, belge_no, durum, durum_zamani, iptal_edildi)
         VALUES ($1, $1, 'teslimat', $2, 10, 1, $3, $4, now(), CASE WHEN $5 THEN now() END) RETURNING id`, [tarih, nokta, belgeNo, durum, iptal]);
      const elle = (f: number | null, aciklama: string, ek: { is?: number; yon?: string; kaldirildi?: boolean } = {}) => tek(
        `INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, yer_metni, aciklama, elle_turu, adet, is_id, kaldirildi, kaldiran_kisi_id)
         VALUES ('elle', $1, $2, CASE WHEN $2::int IS NULL THEN 'ORN yer' END, $3, 'numune', 1, $4, CASE WHEN $5 THEN now() END, CASE WHEN $5 THEN $6::int END) RETURNING id`, [ek.yon ?? 'gidis', f, aciklama, ek.is ?? null, ek.kaldirildi ?? false, kisiId]);
      // Araca konmamış ürün kaleminin firması kayıtta boştur, müşterisi emrin siparişindedir.
      const siparis = await tek(
        `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
         VALUES ('SP-ORN-5323-L', 'onayli', $1, '2026-12-01', '2026-12-31', 20, $2, $2, now()) RETURNING id`, [a, kisiId]);
      const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 200, 5) RETURNING id', [siparis, malzeme.flans]);
      await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [emir.bir, satir]);
      const urun = await tek("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, malzeme_no, adet, istenen_tarih) VALUES ('urun', 'gidis', $1, $2, 200, '2026-12-20') RETURNING id", [emir.bir, malzeme.flans]);
      const biten = await elle(null, 'ORN eski numune', { is: await is('ORN-IRS-1', '2026-12-28', 'tamamlandi') });
      const suren = await elle(null, 'ORN yeni numune', { is: await is('ORN-IRS-2', '2026-12-22') });
      await elle(a, 'ORN kaldırılan', { kaldirildi: true });
      await elle(a, 'ORN gelen', { yon: 'gelis' });
      await o().sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, uretim_emri_id, is_emri_id, adet) SELECT 'fason', 'gidis', $1, uretim_emri_id, id, 5 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $2 LIMIT 1", [a, emir.bir]);
      await elle(null, 'ORN iptal', { is: await is('ORN-IRS-3', '2026-12-23', 'havuzda', true) });
      const l = await liste('sevk-koli');
      assert.deepEqual(l.satirlar.map((k) => k.id), [suren, urun, biten]);
      assert.deepEqual([l.toplam, l.gruplar], [3, ['ORN Müşteri A', 'ORN Müşteri B']]);
      assert.deepEqual(l.satirlar.slice(0, 2).map((k) => [k.baslik, k.ayrinti.split(' · ').slice(-2), k.grup]), [
        ['ORN Müşteri B ORN-IRS-2', ['ORN yeni numune', '22.12.2026'], 'ORN Müşteri B'], [`ORN Müşteri A ${no.bir}`, ['Örnek flanş', '20.12.2026'], 'ORN Müşteri A']]);
      assert.deepEqual(await idler('sevk-koli', { q: no.bir }), [urun]);
      assert.deepEqual(await idler('sevk-koli', { grup: 'ORN Müşteri B' }), [suren, biten]);
      // Satırın başlığı basılan etiketin başlığıyla aynıdır; listedeki her kalem basılır.
      const cikan = await o().vt.tx((db) => kayitCiktisi(db, 'sevk-koli-100x100', { tur: 'sevk-koli', idler: l.satirlar.map((k) => k.id) }, { dil: 'zpl', dpi: 203, adet: 1, sade: false }));
      assert.deepEqual(new Map(cikan.kayitlar.map((k) => [k.id, k.baslik])), new Map(l.satirlar.map((k) => [k.id, k.baslik])));
      await assert.rejects(liste('sevk-koli', {}, emirsiz), (h: { kod?: string }) => h.kod === 'YETKI_YOK');
    });
  });

  test('hiç basılmayan: yazıcıdan dönen hata ve "Çıkmadı" basılmış saymaz; daha önce de basılmış kayıt "Çıkmadı" ile hiç basılmamış olmaz', async () => {
    const [ilk, ikinci, hata] = [await yerAc('CK-1'), await yerAc('CK-2'), await yerAc('CK-3')];
    const kalan = () => basliklar('konum', { q: 'CK-', basilmamis: true });
    await hataliBaski('konum', hata);
    assert.deepEqual(await kalan(), ['CK-1', 'CK-2', 'CK-3']);
    await bas('konum', [ikinci], 'konum-50x25');
    const onceki = (await liste('konum', { q: 'CK-2' })).satirlar[0]?.basim;
    const toplu = await bas('konum', [ilk, ikinci], 'konum-50x25');
    assert.deepEqual(await kalan(), ['CK-3']);
    await o().vt.tx((db) => cikmadi(db, kisi, toplu.baskiId, { neden: 'cikmadi' }));
    assert.deepEqual(await kalan(), ['CK-1', 'CK-3']);
    assert.equal((await liste('konum', { q: 'CK-2' })).satirlar[0]?.basim, onceki);
  });

  test('kalite durumu etiketi lotun malzeme etiketi sayılmaz', async () => {
    const lot = await lotAc('ORN-KD-1', [{ konum: await yerAc('KD-1') }]);
    await bas('kalite-durum', [await tek('SELECT id::int AS id FROM stok_bakiye WHERE parti_id = $1', [lot])], 'kalite-durum-100x50');
    assert.deepEqual(await basliklar('lot', { q: 'ORN-KD', basilmamis: true }), ['ORN-KD-1']);
  });

  test('sorgu sayısı kayıtla büyümez', async () => {
    const say = async (tur: SecilebilirTur): Promise<number> => {
      let n = 0;
      await o().vt.tx(async (db) => {
        const sayan: Db = { ...db, sorgu: (...a: Parameters<Db['sorgu']>) => { n += 1; return db.sorgu(...a); }, tek: (...a: Parameters<Db['tek']>) => { n += 1; return db.tek(...a); } } as Db;
        await secimListesi(sayan, kisi, { tur, q: 'ORN', basilmamis: true });
      });
      return n;
    };
    const once = await say('lot');
    const [onceKart, onceHatali, onceKoli] = [await say('malzeme-karti'), await say('hatali-parca'), await say('sevk-koli')];
    const yer = await yerAc('SS-1');
    for (let i = 0; i < 12; i++) await lotAc(`ORN-SS-${String(i)}`, [{ konum: yer }]);
    assert.equal((await liste('lot', { q: 'ORN-SS' })).toplam, 12);
    assert.equal(await say('lot'), once);
    // Kartı basılabilen, stoksuz ve hatalı lotlardan altışar tane daha.
    const kaynak = (await o().sahip.tek<{ emir: number }>("SELECT uretim_emri_id AS emir FROM stok_refakat_partisi WHERE lot_no = 'UL-ORN-2'"))!.emir;
    for (let i = 0; i < 18; i++) {
      const lotNo = i % 3 === 2 ? `UL-ORN-2-H${String(i + 10)}` : `UL-ORN-S${String(i)}`;
      const kart = await tek('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, $2, $3, $4, $5, 5) RETURNING id', [kaynak, 100 + i, malzeme.flans, kisiId, lotNo]);
      await lotAc(lotNo, i % 3 === 0 ? [] : [{ konum: yer }], { malzeme: malzeme.flans, emir: kaynak, kart });
    }
    await o().sahip.sorgu(`WITH a AS (INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad)
        SELECT $1, n, n, (SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'ORNSL'), 'OP ' || n FROM generate_series(101, 106) n RETURNING id)
      INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id)
      SELECT $1, a.id, $1, a.id, a.id, (SELECT id FROM hurda_nedeni WHERE kod = 'ORNSL'), 1, $2 FROM a`, [kaynak, kisiId]);
    await o().sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, yer_metni, aciklama, elle_turu, adet) SELECT 'elle', 'gidis', 'ORN yer', 'ORN çok ' || n, 'numune', 1 FROM generate_series(1, 12) n");
    assert.deepEqual([await say('malzeme-karti'), await say('hatali-parca'), await say('sevk-koli')], [onceKart, onceHatali, onceKoli]);
  });
});
