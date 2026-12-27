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

  const liste = (tur: SecilebilirTur, ek: Partial<SecimSorgusu> = {}) => o().vt.tx((db) => secimListesi(db, { tur, basilmamis: false, ...ek }));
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
    kisi = { id: kisiId, ad: 'Örnek Basan', islemler: ['etiket-merkezi.bas', 'etiket-merkezi.oku'] } as unknown as Kullanici;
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
    assert.deepEqual(Object.keys(l.satirlar[0]!).sort(), ['ayrinti', 'basim', 'baslik', 'grup', 'id']);

    // Ekranın sayısı önizlemeden, kâğıt sayısı basımdan gelir; ikisi de yer başına sayar.
    const onizleme = await o().vt.tx((db) => kayitCiktisi(db, 'malzeme-etiketi-100x50', { tur: 'lot', idler: [bir, iki, uc] }, { dil: 'zpl', dpi: 203, adet: 2, sade: false }));
    const baski = await bas('lot', [bir, iki, uc], 'malzeme-etiketi-100x50', 2);
    assert.deepEqual([onizleme.kayitlar.length, baski.sayfalar.length], [6, 6]);
    assert.deepEqual(await basliklar('lot', { basilmamis: true }), ['ORN-ESKI-KART']);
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
        await secimListesi(sayan, { tur, q: 'ORN', basilmamis: true });
      });
      return n;
    };
    const once = await say('lot');
    const yer = await yerAc('SS-1');
    for (let i = 0; i < 12; i++) await lotAc(`ORN-SS-${String(i)}`, [{ konum: yer }]);
    assert.equal((await liste('lot', { q: 'ORN-SS' })).toplam, 12);
    assert.equal(await say('lot'), once);
  });
});
