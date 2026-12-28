import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { DENETIM_TABLO_ADLARI, denetimAlanAdi, denetimAlaniAdli, denetimTabloAdi } from '#paylasilan/denetim-adlari.ts';
import { AYAR_TANIMLARI } from '#paylasilan/ayarlar.ts';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { kayitEtiketiKaydet, kayitEtiketleri } from './kayit-etiketleri.ts';

test('alan adı: tabloya özgü ad ortak adın önündedir; JSON alanı ve karşılıksız ad okunur yazılır', () => {
  assert.equal(denetimAlanAdi('uretim_emri', 'baslangic'), 'Planlanan başlangıç');
  assert.equal(denetimAlanAdi('vardiya', 'baslangic'), 'Başlangıç');
  assert.equal(denetimAlanAdi('malzeme_katalog_karti', 'kayit.cap'), 'Kart bilgisi: Cap');
  assert.equal(denetimAlanAdi('deneme', 'ic_kisim_adi'), 'İc kisim adi');
  assert.equal(denetimTabloAdi('deneme_tablosu'), 'Deneme tablosu');
});

describe('değişiklik defterinin adları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  before(async () => { ortam = await testVeritabaniKur('denetim_adlar'); });
  after(async () => { await ortam.kaldir(); });

  // Kişi iç tablo adı görmesin: deftere yeni bağlanan tablo adını da getirir.
  test('deftere yazan her tablonun ekranda adı vardır, adı olan tablo deftere yazar', async () => {
    const satirlar = await ortam.vt.sorgu<{ tablo: string }>(
      `SELECT DISTINCT c.relname AS tablo FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_class c ON c.oid = t.tgrelid
        WHERE p.proname = 'denetim_degisiklik_yaz' AND c.relnamespace = current_schema()::regnamespace ORDER BY 1`,
    );
    assert.deepEqual(satirlar.map((s) => s.tablo), Object.keys(DENETIM_TABLO_ADLARI).sort());
  });

  test('anahtar sütunlarının hepsinin adı vardır', async () => {
    const satirlar = await ortam.vt.sorgu<{ alan: string }>(
      `SELECT DISTINCT a.attname AS alan FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_constraint k ON k.conrelid = t.tgrelid AND k.contype = 'p'
         JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = ANY(k.conkey)
         JOIN pg_class c ON c.oid = t.tgrelid WHERE p.proname = 'denetim_degisiklik_yaz' AND c.relnamespace = current_schema()::regnamespace`,
    );
    assert.deepEqual(satirlar.map((s) => s.alan).filter((a) => !denetimAlaniAdli(a)), []);
  });

  // Bütün okuyucular gerçek şemada koşar: sahibi modülün sütunu değişirse sorgu burada düşer. Boş veritabanında karşılık yoktur.
  test('bağlı her okuyucu gerçek şemada koşar; olmayan kaydın etiketi yoktur', async () => {
    const UUID = '7f0c0e2a-1111-4222-8333-944445555666';
    const anahtarlar = await ortam.vt.sorgu<{ tablo: string; alan: string; tur: string }>(
      `SELECT DISTINCT c.relname AS tablo, a.attname AS alan, format_type(a.atttypid, NULL) AS tur
         FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_constraint k ON k.conrelid = c.oid AND k.contype = 'p' JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(k.conkey)
        WHERE p.proname = 'denetim_degisiklik_yaz' AND c.relnamespace = current_schema()::regnamespace`,
    );
    const satirlar = anahtarlar.map(({ tablo, alan, tur }) => ({ tablo, anahtar: { [alan]: tur === 'uuid' ? UUID : tur === 'text' ? 'yok' : 2147483000 } }));
    assert.deepEqual(await kayitEtiketleri(ortam.vt, satirlar), satirlar.map(() => ({})));
  });

  test('ayar ekrandaki başlığıyla, rol adıyla, kişi ve rol ayrı ayrı etiketlenir; türü tutmayan anahtar sorguya gitmez', async () => {
    const rol = await ortam.vt.tek<{ id: number; ad: string }>('SELECT id, ad FROM rol ORDER BY id LIMIT 1');
    assert.ok(rol);
    const etiketler = await kayitEtiketleri(ortam.vt, [
      { tablo: 'ayar', anahtar: { anahtar: 'sevkiyat.fabrika-enlem' } },
      { tablo: 'ayar', anahtar: { anahtar: 'kaldirilmis.ayar' } },
      { tablo: 'rol_islemi', anahtar: { rol_id: rol.id, islem: 'denetim.oku' } },
      { tablo: 'rol', anahtar: { id: 'metin' } },
      { tablo: 'rol', anahtar: { id: 99999999999 } },
      { tablo: 'satin_alma_siparis', anahtar: { talep_id: 'uuid-degil', teklif_id: 5 } },
    ]);
    assert.deepEqual(etiketler, [
      { anahtar: { ad: AYAR_TANIMLARI['sevkiyat.fabrika-enlem'].baslik, yol: '/ayarlar?ayar=sevkiyat.fabrika-enlem' } }, {},
      { rol_id: { ad: rol.ad, yol: '/personel/sistem-yetkileri' } }, {}, {}, {},
    ]);
  });

  // Defteri okuyan herkes firma adını göremez: firma yalnız koduyla yazılır.
  test('gerçek kayıtlar: görünen numara ve açılacak adres birebir; firma yalnız koduyla', async () => {
    const tek = async (sql: string, p: unknown[] = []) => (await ortam.sahip.tek<{ id: number }>(sql, p))!.id;
    const kisi = await tek("INSERT INTO kisi (ad) VALUES ('Deneme Kişi') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-D-', 1)");
    const malzeme = await tek(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-d-1', 'mamul', 'ORN-D-', 1, 'aktif', '{}', $1, $1) RETURNING no AS id`, [kisi]);
    const firma = await tek("INSERT INTO musteri_tedarikci_firma (kod, ad, tur, olusturan_id) VALUES ('ORN-F-1', 'Örnek Gizli Ad', 'ikisi', $1) RETURNING id", [kisi]);
    const siparis = await tek("INSERT INTO siparisler_siparis (no, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id) VALUES ('ORN-SS-1', $1, '2026-12-01', '2027-01-15', 20, $2) RETURNING id", [firma, kisi]);
    const satir = await tek("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 3, $2, 2, 5, 'stok') RETURNING id", [siparis, malzeme]);
    const rfq = await tek("INSERT INTO siparisler_rfq (no, firma_id, konu, olusturan_id) VALUES ('ORN-RFQ-1', $1, 'ORN Flanş', $2) RETURNING id", [firma, kisi]);
    const kalem = await tek("INSERT INTO siparisler_rfq_kalemi (rfq_id, sira, tanim, miktar) VALUES ($1, 4, 'ORN Mil', 2) RETURNING id", [rfq]);
    const rota = await tek("INSERT INTO rota_tanimi (malzeme_id, ad, acan_kisi_id) VALUES ($1, 'Deneme rotası', $2) RETURNING id", [malzeme, kisi]);
    // 5047: açan ve düzenleyen sütunu için deftere yeni yazılan tablolar.
    const hesap = await tek("INSERT INTO finans_hesap (ad, tur, para_birimi, acilis_tarihi, olusturan_id) VALUES ('ORN Kasa', 'kasa', 'TRY', '2026-12-01', $1) RETURNING id", [kisi]);
    const kiymet = await tek("INSERT INTO finans_sabit_kiymet (ad, bedel, kur, alis_tarihi, omur_ay, olusturan_id) VALUES ('ORN Kompresör', 100, 1, '2026-12-01', 60, $1) RETURNING id", [kisi]);
    const belge = await tek("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN Resim', 'teknik-resim', $1) RETURNING id", [kisi]);
    const aletTuru = await tek("INSERT INTO olcu_aleti_turu (ad) VALUES ('ORN Kumpas') RETURNING id");
    const alet = await tek("INSERT INTO olcu_aleti (no, tur_id, periyot_gun) VALUES ('ORN-A-1', $1, 365) RETURNING id", [aletTuru]);
    const [talepId, teklifId] = ['7f0c0e2a-1111-4222-8333-944445550001', '7f0c0e2a-1111-4222-8333-944445550002'];
    await ortam.sahip.sorgu("INSERT INTO satin_alma_talep (id, no, baslik, talep_eden_kisi_id, acan_kisi_id) VALUES ($1, 'ORN-T-1', 'ORN talep', $2, $2)", [talepId, kisi]);
    await ortam.sahip.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, teklif_tarihi, para_birimi) VALUES ($1, $2, '2026-12-01', 'TRY')", [talepId, teklifId]);
    const alim = await kayitEtiketleri(ortam.vt, [{ tablo: 'satin_alma_talep', anahtar: { id: talepId } }, { tablo: 'satin_alma_teklif', anahtar: { talep_id: talepId, id: teklifId } }]);
    const talepYolu = `/satin-alma/talepler?talep=${talepId}`;
    assert.deepEqual(alim, [{ id: { ad: 'ORN-T-1', yol: talepYolu } }, { talep_id: { ad: 'ORN-T-1', yol: talepYolu }, id: { ad: 'ORN-T-1', yol: `${talepYolu}&bolum=order` } }]);
    const satirlar = [
      ['finans_hesap', hesap, 'ORN Kasa', '/finans/ayarlar?sekme=hesaplar'],
      ['finans_sabit_kiymet', kiymet, 'ORN Kompresör', '/finans/ayarlar?sekme=sabit'],
      ['belge_merkezi_belge', belge, 'ORN Resim', `/cizimler/belge/${String(belge)}`],
      ['olcu_aleti', alet, 'ORN-A-1', `/kalibrasyon?alet=${String(alet)}`],
      ['musteri_tedarikci_firma', firma, 'ORN-F-1', `/musteri-tedarikci?firma=${String(firma)}`],
      ['siparisler_siparis', siparis, 'ORN-SS-1', `/siparisler/${String(siparis)}`],
      ['siparisler_siparis_satiri', satir, 'ORN-SS-1 / 3. satır', `/siparisler/${String(siparis)}`],
      ['siparisler_rfq_kalemi', kalem, 'ORN-RFQ-1 / 4. kalem', `/siparisler/rfq/${String(rfq)}`],
      ['kisi', kisi, 'Deneme Kişi', `/personel?kisi=${String(kisi)}`],
      ['rota_tanimi', rota, 'ORN-D-00001, Deneme rotası', `/recete-rota/schema?kayit=${String(malzeme)}`],
    ] as const;
    const e = await kayitEtiketleri(ortam.vt, satirlar.map(([tablo, id]) => ({ tablo, anahtar: { id } })));
    assert.deepEqual(e, satirlar.map(([, , ad, yol]) => ({ id: { ad, yol } })));
  });

  test('sayfadaki değerler okuyucu başına tek çağrıyla, yinelenmeden okunur; aynı alan iki kez bağlanamaz', async () => {
    const cagrilar: (readonly (number | string)[])[] = [];
    const oku = (_db: unknown, d: readonly (number | string)[]) => { cagrilar.push(d); return Promise.resolve(new Map(d.map((x) => [x, { ad: `N-${String(x)}`, yol: null }] as const))); };
    kayitEtiketiKaydet(['deneme_a.id', 'deneme_b.a_id'], 'sayi', oku);
    const e = await kayitEtiketleri(ortam.vt, [
      { tablo: 'deneme_a', anahtar: { id: 1 } }, { tablo: 'deneme_a', anahtar: { id: 1 } }, { tablo: 'deneme_b', anahtar: { a_id: 2, sira: 1 } },
    ]);
    assert.deepEqual(cagrilar, [[1, 2]]);
    assert.deepEqual(e, [{ id: { ad: 'N-1', yol: null } }, { id: { ad: 'N-1', yol: null } }, { a_id: { ad: 'N-2', yol: null } }]);
    assert.throws(() => { kayitEtiketiKaydet(['deneme_a.id'], 'sayi', oku); }, /iki kez/);
  });
});
