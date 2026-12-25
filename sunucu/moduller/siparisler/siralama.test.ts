import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { rfqListesiSorgusu } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { birlesikSiparisSorgusu, birlesikTeklifSorgusu, type LogoBekleyenBelge } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { siparisListesiSorgusu, teklifListesiSorgusu } from '#paylasilan/sozlesme/siparisler.ts';
import type { SiparisListesiSorgusu } from '#paylasilan/sozlesme/siparisler.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { siralamaSayfalariniDene } from '#cekirdek/test-siralama.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import * as siparisler from './disari.ts';
import { rfqListesi } from './rfq-servis.ts';
import { bekleyenLogoBelgeleriOkuyucuKaydet, birlesikSiparisListesi, siparisLogoEksigiOkuyucuKaydet } from './servis.ts';
import { birlesikTeklifListesi } from './teklif-servis.ts';

// 4814 D2a: satış siparişi, teklif ve RFQ listeleri her izinli sütunda sunucuda, bütün listede sıralanır.
describe('siparisler listelerinin sıralaması (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisi: Kullanici;
  let firmalar: number[] = [];
  let siparisIdleri: number[] = [];
  let teklifIdleri: number[] = [];
  let rfqIdleri: number[] = [];

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const idAl = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_siralama');
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yazan', kullaniciAdi: 'siparis-siralama', parola: 'dogru-parola-1' }));
    kisi = { id, ad: 'Deneme Yazan', islemler: ['siparisler.oku', 'siparisler.fiyat-oku'] };
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-SIRA-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-sira-1', 'mamul', 'ORN-SIRA-', 1, 'aktif', '{"id":"orn-sira-1","com":{"ad":"ORN Mamul"}}', $1, $1) RETURNING no`, [id]))!.no;
    await o().sahip.sorgu("INSERT INTO ayar_firma_kodu (kod, ad) VALUES ('ORNA', 'ORN A'), ('ORNB', 'ORN B')");
    firmalar = [];
    // Ada göre: ORN Cam, ORN Çelik (pasif), ORN Zımba.
    for (const [ad, aktif] of [['ORN Zımba', true], ['ORN Çelik', false], ['ORN Cam', true]] as const) {
      firmalar.push(await idAl("INSERT INTO musteri_tedarikci_firma (ad, tur, aktif, olusturan_id) VALUES ($1, 'musteri', $2, $3) RETURNING id", [ad, aktif, id]));
    }
    siparisIdleri = []; teklifIdleri = []; rfqIdleri = [];
    for (const [i, [no, firma, kod, termin, durum, para, fiyat]] of ([
      ['ORN-10', 0, null, '2027-01-02', 'onayli', 'TRY', '90'], ['ORN-2', 1, 'ORNB', '2026-12-31', 'taslak', 'USD', '50'],
      ['ORN-1', 2, 'ORNA', '2027-01-02', 'iptal', 'TRY', '1200'],
    ] as const).entries()) {
      const s = await idAl(
        `INSERT INTO siparisler_siparis (no, firma_id, firma_kodu, siparis_tarihi, termin, durum, para_birimi, kdv_orani, iptal_nedeni, onaylayan_id, onay_zamani, olusturan_id)
         VALUES ($1, $2, $3, '2026-12-01', $4, $5, $6, 20, $7, $8, $9, $10) RETURNING id`,
        [no, firmalar[firma], kod, termin, durum, para, durum === 'iptal' ? 'Deneme' : null, durum === 'onayli' ? id : null, durum === 'onayli' ? '2026-12-02T08:00:00Z' : null, id],
      );
      siparisIdleri.push(s);
      await o().sahip.sorgu(
        "INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, 1, $3, 'uret')", [s, kart, fiyat]);
      teklifIdleri.push(await idAl(
        'INSERT INTO siparisler_teklif (no, firma_id, firma_kodu, baslik, para_birimi, istenen_tarih, olusturan_id) VALUES ($1, $2, $3, $1, $4, $5, $6) RETURNING id',
        [no, firmalar[firma], kod, para, i === 0 ? null : termin, id]));
      rfqIdleri.push(await idAl(
        'INSERT INTO siparisler_rfq (no, firma_id, musteri_rfq_no, konu, para_birimi, son_tarih, olusturan_id) VALUES ($1, $2, $3, $1, $4, $5, $6) RETURNING id',
        [no, firmalar[firma], kod, para, i === 0 ? null : termin, id]));
    }
  });
  after(async () => { await ortam?.kaldir(); });

  const siparisNolari = (s: SiparisListesiSorgusu, kim: Kullanici | undefined = kisi) =>
    o().vt.tx(async (db) => (await siparisler.siparisListesi(db, siparisListesiSorgusu.parse(s), kim)).satirlar.map((x) => x.no));

  test('sipariş: kod doğal sayı sırasıyla, firma görünen ada göre (pasif firma da yerinde), durum iş akışı sırasıyla', async () => {
    assert.deepEqual(await siparisNolari({ sirala: 'no' }), ['ORN-1', 'ORN-2', 'ORN-10']);
    assert.deepEqual(await siparisNolari({ sirala: 'firma' }), ['ORN-1', 'ORN-2', 'ORN-10'], 'Cam, Çelik, Zımba');
    assert.deepEqual(await siparisNolari({ sirala: 'firma', yon: 'azalan' }), ['ORN-10', 'ORN-2', 'ORN-1']);
    assert.deepEqual(await siparisNolari({ sirala: 'durum' }), ['ORN-2', 'ORN-10', 'ORN-1'], 'taslak, onaylı, iptal');
  });

  test('sipariş: boş değer iki yönde de sonda; tutar önce para birimine göre', async () => {
    assert.deepEqual(await siparisNolari({ sirala: 'firmaKodu' }), ['ORN-1', 'ORN-2', 'ORN-10']);
    assert.deepEqual(await siparisNolari({ sirala: 'firmaKodu', yon: 'azalan' }), ['ORN-2', 'ORN-1', 'ORN-10']);
    assert.deepEqual(await siparisNolari({ sirala: 'tutar' }), ['ORN-10', 'ORN-1', 'ORN-2'], '90 TRY, 1200 TRY, 50 USD');
  });

  test('sipariş: fiyat görmeyen tutara göre sıralayamaz (403); kullanıcısız okuma öteki sütunlarla ve sıralamasız çalışır', async () => {
    const fiyatsiz: Kullanici = { ...kisi, islemler: ['siparisler.oku'] };
    await assert.rejects(siparisNolari({ sirala: 'tutar' }, fiyatsiz), (h: unknown) => h instanceof UygulamaHatasi && h.durum === 403);
    const kullanicisiz = (s: SiparisListesiSorgusu) => o().vt.tx(async (db) => (await siparisler.siparisListesi(db, siparisListesiSorgusu.parse(s))).satirlar.map((x) => x.no));
    assert.equal((await kullanicisiz({})).length, 3);
    assert.deepEqual(await kullanicisiz({ sirala: 'no', yon: 'artan' }), ['ORN-1', 'ORN-2', 'ORN-10']);
  });

  const belge = (logoKayitNo: number, logoNo: string, e: Partial<LogoBekleyenBelge>): LogoBekleyenBelge => ({
    logoKayitNo, no: null, logoNo, tarih: '2020-12-03', termin: null, hal: 'eksik', nedenler: [], cariKodu: null, cariAdi: null, coreFirma: null,
    eksik: { malzeme: 1, satir: 0, eklenecek: 0, fiyat: 0, firma: false, termin: false, diger: false, logodaDegisti: false }, musteriSiparisNo: null, net: null, paraBirimi: null, kalemler: [], ...e,
  });

  test('birleşik liste: henüz sipariş olmamış Logo belgesi de siparişlerle tek sırada dizilir (4763)', async () => {
    bekleyenLogoBelgeleriOkuyucuKaydet(async () => ({ senkronOncesi: 0, belgeler: [
      belge(701, 'ORN-3', { coreFirma: { id: firmalar[1]!, ad: 'ORN Çelik' }, cariAdi: 'ORN Zümrüt', net: '100', paraBirimi: 'TRY' }),
      belge(702, 'ORN-20', { cariAdi: 'ORN Demir', hal: 'oneri', musteriSiparisNo: 'ORN-PO-1' }),
      belge(703, 'ORN-4', { cariAdi: 'ORN Elma', hal: 'iptal', net: '75', paraBirimi: 'USD', termin: '2026-12-30' }),
    ] }));
    siparisLogoEksigiOkuyucuKaydet(async () => new Map());
    const liste = (s: object, kim: Kullanici = kisi) => o().vt.tx((db) => birlesikSiparisListesi(db, birlesikSiparisSorgusu.parse(s), kim.islemler.includes('siparisler.fiyat-oku'), kim));
    const nolar = async (sirala: string, yon = 'artan') => (await liste({ sirala, yon })).satirlar.map((x) => (x.kaynak === 'logo' ? x.logoNo : x.no));
    assert.deepEqual(await nolar('no'), ['ORN-1', 'ORN-2', 'ORN-3', 'ORN-4', 'ORN-10', 'ORN-20']);
    assert.deepEqual(await nolar('firma'), ['ORN-1', 'ORN-3', 'ORN-2', 'ORN-20', 'ORN-4', 'ORN-10'], 'Cam, Çelik, Çelik, Demir, Elma, Zımba: CORE firması varsa onun adı, yoksa cari adı');
    assert.deepEqual(await nolar('firma', 'azalan'), ['ORN-10', 'ORN-4', 'ORN-20', 'ORN-2', 'ORN-3', 'ORN-1']);
    assert.deepEqual(await nolar('durum'), ['ORN-3', 'ORN-20', 'ORN-2', 'ORN-10', 'ORN-4', 'ORN-1'], 'eksik, öneri, taslak, onaylı, iptaller');
    assert.deepEqual(await nolar('tutar'), ['ORN-3', 'ORN-10', 'ORN-1', 'ORN-2', 'ORN-4', 'ORN-20'], '100, 108, 1440 TRY; 60, 75 USD; tutarı okunamayan sonda');
    assert.deepEqual(await nolar('tutar', 'azalan'), ['ORN-4', 'ORN-2', 'ORN-1', 'ORN-10', 'ORN-3', 'ORN-20']);
    assert.deepEqual((await nolar('termin')).slice(0, 2), ['ORN-4', 'ORN-2']);
    for (const yon of ['artan', 'azalan']) assert.deepEqual((await nolar('termin', yon)).slice(-2).sort(), ['ORN-20', 'ORN-3'], `terminsiz sonda (${yon})`);
    assert.deepEqual((await nolar('kaynak')).slice(3).sort(), ['ORN-20', 'ORN-3', 'ORN-4'], 'bekleyen belge Logo\'dan sayılır');
    for (const yon of ['artan', 'azalan']) assert.equal((await nolar('musteriSiparisNo', yon))[0], 'ORN-20', `belgenin müşteri numarası (${yon})`);
    await assert.rejects(liste({ sirala: 'tutar' }, { ...kisi, islemler: ['siparisler.oku'] }), (h: unknown) => h instanceof UygulamaHatasi && h.durum === 403);
    await siralamaSayfalariniDene(birlesikSiparisSorgusu.shape.sirala.unwrap().options, [...siparisIdleri, -701, -702, -703], async (s) => {
      const l = await liste(s);
      return { ...l, satirlar: l.satirlar.map((x) => ({ id: x.kaynak === 'logo' ? -x.logoKayitNo : x.id })) };
    });
  });

  test('birleşik teklif listesi: henüz teklif olmamış Logo teklifi de tekliflerle tek sırada dizilir (4763)', async () => {
    bekleyenLogoBelgeleriOkuyucuKaydet(async () => ({ senkronOncesi: 0, belgeler: [
      belge(801, 'ORN-3', { coreFirma: { id: firmalar[1]!, ad: 'ORN Çelik' }, cariAdi: 'ORN Zümrüt', termin: '2026-12-30', net: '100', paraBirimi: 'TRY' }),
      belge(802, 'ORN-20', { cariAdi: 'ORN Demir', tarih: '2020-12-04', musteriSiparisNo: 'ORN-PO-1' }),
    ] }));
    siparisLogoEksigiOkuyucuKaydet(async () => new Map());
    const liste = (s: object) => o().vt.tx((db) => birlesikTeklifListesi(db, birlesikTeklifSorgusu.parse(s), true, kisi));
    const nolar = async (sirala: string, yon = 'artan') => (await liste({ sirala, yon })).satirlar.map((x) => (x.kaynak === 'logo' ? x.logoNo : x.no));
    assert.deepEqual(await nolar('no'), ['ORN-1', 'ORN-2', 'ORN-3', 'ORN-10', 'ORN-20']);
    assert.deepEqual(await nolar('firma'), ['ORN-1', 'ORN-3', 'ORN-2', 'ORN-20', 'ORN-10'], 'Cam, Çelik, Çelik, Demir, Zımba');
    assert.deepEqual(await nolar('firma', 'azalan'), ['ORN-10', 'ORN-20', 'ORN-2', 'ORN-3', 'ORN-1']);
    assert.deepEqual((await nolar('durum')).slice(0, 2), ['ORN-20', 'ORN-3'], 'eksiği olan belgeler tekliflerden önce');
    assert.deepEqual((await nolar('olusturma')).slice(0, 2), ['ORN-3', 'ORN-20'], 'Logo belgesinin açılışı kendi tarihidir');
    assert.deepEqual((await nolar('istenen')).slice(0, 3), ['ORN-3', 'ORN-2', 'ORN-1']);
    for (const yon of ['artan', 'azalan']) assert.deepEqual((await nolar('istenen', yon)).slice(-2).sort(), ['ORN-10', 'ORN-20'], `tarihsiz sonda (${yon})`);
    assert.deepEqual((await nolar('kaynak')).slice(3).sort(), ['ORN-20', 'ORN-3']);
    for (const yon of ['artan', 'azalan']) {
      assert.equal((await nolar('tutar', yon))[0], 'ORN-3', `belgenin tutarı (${yon})`);
      assert.equal((await nolar('musteriSiparisNo', yon))[0], 'ORN-20', `belgenin müşteri numarası (${yon})`);
    }
    await o().sahip.sorgu("INSERT INTO siparisler_teklif_surumu (teklif_id, surum_no, olusturan_id) VALUES ($1, 1, $2)", [teklifIdleri[1], kisi.id]);
    for (const yon of ['artan', 'azalan']) assert.equal((await nolar('surum', yon))[0], 'ORN-2', `sürümü olmayan sonda (${yon})`);
    await siralamaSayfalariniDene(birlesikTeklifSorgusu.shape.sirala.unwrap().options, [...teklifIdleri, -801, -802], async (s) => {
      const l = await liste(s);
      return { ...l, satirlar: l.satirlar.map((x) => ({ id: x.kaynak === 'logo' ? -x.logoKayitNo : x.id })) };
    });
  });

  test('teklif ve RFQ: firma ada göre; boş tarih iki yönde de sonda', async () => {
    const teklifler = (s: object) => o().vt.tx(async (db) => (await siparisler.teklifListesi(db, teklifListesiSorgusu.parse(s))).satirlar.map((x) => x.no));
    const rfqler = (s: object) => o().vt.tx(async (db) => (await rfqListesi(db, rfqListesiSorgusu.parse(s))).satirlar.map((x) => x.no));
    for (const [oku, tarih] of [[teklifler, 'istenen'], [rfqler, 'son']] as const) {
      assert.deepEqual(await oku({ sirala: 'firma' }), ['ORN-1', 'ORN-2', 'ORN-10']);
      assert.deepEqual(await oku({ sirala: tarih }), ['ORN-2', 'ORN-1', 'ORN-10']);
      assert.deepEqual(await oku({ sirala: tarih, yon: 'azalan' }), ['ORN-1', 'ORN-2', 'ORN-10']);
    }
  });

  test('her izinli alan iki yönde sayfalanınca satır yinelenmez ve kaybolmaz; izinsiz alan 400 olur', async () => {
    await siralamaSayfalariniDene(siparisListesiSorgusu.shape.sirala.unwrap().options, siparisIdleri,
      (s) => o().vt.tx((db) => siparisler.siparisListesi(db, siparisListesiSorgusu.parse(s), kisi)));
    await siralamaSayfalariniDene(teklifListesiSorgusu.shape.sirala.unwrap().options, teklifIdleri,
      (s) => o().vt.tx((db) => siparisler.teklifListesi(db, teklifListesiSorgusu.parse(s), kisi)));
    await siralamaSayfalariniDene(rfqListesiSorgusu.shape.sirala.unwrap().options, rfqIdleri,
      (s) => o().vt.tx((db) => rfqListesi(db, rfqListesiSorgusu.parse(s))));
    for (const sirala of ['malzeme', 'constructor', 's.no; DROP TABLE siparisler_siparis']) {
      assert.equal(siparisListesiSorgusu.safeParse({ sirala }).success, false, sirala);
    }
  });
});
