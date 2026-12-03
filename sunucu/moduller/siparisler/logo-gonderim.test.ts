import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SiparisAyrintisi, SiparisDonusumCevabi, TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import {
  logoyaGidecekSatisSiparisleri, logoyaGidecekSatisTeklifleri, satisSiparisiLogoSonucu, satisTeklifiLogoSonucu, satisTeklifiLogoyaGonderilmeyecek,
} from './disari.ts';
import { kurYokIletisi } from './logo-gonderim.ts';
import type { SiparislerLogoTeklifi } from './disari.ts';
import { kaydir } from './test-tarihi.ts';

const PAROLA = 'dogru-parola-1';
const SINIR = 500;

describe('siparisler Logo satış sırası (H10; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let sayac = 0;
  let musteriId = 0;
  let mamulNo = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `sip-logo-${(sayac += 1)}`;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }

  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });

  async function komut<T = TeklifAyrintisi>(yol: string, govde: Record<string, unknown>, cerez = yonetici): Promise<T> {
    const c = await gonder(cerez, yol, govde);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<T>();
  }
  async function teklifAc(paraBirimi = 'TRY'): Promise<TeklifAyrintisi> {
    return komut('/siparisler/teklifler/ekle', {
      firmaId: musteriId, paraBirimi, baslik: 'Logo deneme talebi', istenenTarih: kaydir('2026-11-30'), aciklama: null,
      satirlar: [{ malzemeNo: mamulNo, tanim: 'Deneme parça A', miktar: '100' }, { malzemeNo: mamulNo, tanim: 'Deneme parça B', miktar: '10' }],
    });
  }
  const surumVer = (t: TeklifAyrintisi, iskontoOrani: string, ...birim: string[]): Promise<TeklifAyrintisi> =>
    komut(`/siparisler/teklifler/${t.id}/surum-ver`, {
      surum: t.surum, fiyatlar: t.satirlar.map((s, i) => ({ satirId: s.id, birimFiyat: birim[i] ?? '1' })), iskontoOrani, gecerlilik: kaydir('2026-12-31'),
    });

  const teklifSirasi = async (no: string): Promise<SiparislerLogoTeklifi[]> =>
    (await o().vt.tx((db) => logoyaGidecekSatisTeklifleri(db, SINIR))).filter((t) => t.no === no || t.no.startsWith(`${no}-R`));
  const siparisSirasi = async (no: string) => (await o().vt.tx((db) => logoyaGidecekSatisSiparisleri(db, SINIR))).filter((s) => s.no === no);

  async function kartAc(hizmet = false): Promise<number> {
    sayac += 1;
    const kimlik = `sip-logo-dnm-${sayac}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, hizmet_yonu, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $5, $6, 'SLG-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: 'Deneme mamul' } }), yoneticiId, hizmet ? 'hizmet' : 'mamul', hizmet ? 'verilen' : null],
    ))!.no;
  }

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_logo');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SLG-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    mamulNo = await kartAc();
    musteriId = (await komut<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: 'Logo deneme müşteri', tur: 'musteri' })).firma.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('müşteriye verilen her sürüm ayrı teklif olarak sıraya girer; yanıtsız talep girmez; satırda kart kodu, sürüm fiyatı ve iskonto', async () => {
    let t = await teklifAc();
    assert.deepEqual(await teklifSirasi(t.no), []);
    t = await surumVer(t, '5', '10', '20');
    t = await surumVer(t, '0', '12', '22');
    const sira = await teklifSirasi(t.no);
    assert.deepEqual(sira.map((x) => x.no), [t.no, `${t.no}-R2`]);
    const [ilk, ikinci] = sira;
    assert.deepEqual([ilk?.firmaId, ilk?.paraBirimi, ilk?.gecerlilikBitis, ilk?.kur], [musteriId, 'TRY', kaydir('2026-12-31'), null]);
    assert.match(ilk?.tarih ?? '', /^\d{4}-\d{2}-\d{2}$/);
    const kod = t.satirlar[0]?.malzemeKodu;
    assert.ok(kod);
    assert.deepEqual(ilk?.satirlar.map((s) => [s.satirId, s.stokKodu, s.hizmet, s.miktar, s.birimFiyat, s.iskontoYuzdesi]),
      t.satirlar.map((s, i) => [s.id, kod, false, s.miktar, i === 0 ? '10.0000' : '20.0000', '5.00']));
    assert.deepEqual(ikinci?.satirlar.map((s) => [s.birimFiyat, s.iskontoYuzdesi]), [['12.0000', null], ['22.0000', null]]);
    // 3471: satır tanımı Logo satır açıklaması, sürüm notu teklif notu olur.
    assert.deepEqual(ilk?.satirlar.map((s) => s.aciklama), ['Deneme parça A', 'Deneme parça B']);
    assert.equal(ilk?.not, null);
    t = await komut(`/siparisler/teklifler/${t.id}/surum-ver`, {
      surum: t.surum, fiyatlar: t.satirlar.map((s) => ({ satirId: s.id, birimFiyat: '13' })), iskontoOrani: '0', gecerlilik: kaydir('2026-12-31'), aciklama: 'Sürüm notu',
    });
    assert.equal((await teklifSirasi(t.no)).find((x) => x.no === `${t.no}-R3`)?.not, 'Sürüm notu');
  });

  test('3400-2: Logo satırına kartsız kalemin seçilen birimi, karta bağlı kalemde kartın birimi gider', async () => {
    sayac += 1;
    const kimlik = `sip-logo-dnm-${sayac}`;
    const adetKart = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'SLG-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: 'Deneme adetli', birim: 'adet' } }), yoneticiId],
    ))!.no;
    let t = await komut<TeklifAyrintisi>('/siparisler/teklifler/ekle', {
      firmaId: musteriId, baslik: 'Logo birim denemesi', istenenTarih: kaydir('2026-11-30'), aciklama: null,
      satirlar: [{ malzemeNo: adetKart, tanim: 'Kartlı', miktar: '3', birim: 'kg' }, { malzemeNo: null, tanim: 'Kartsız', miktar: '2.5', birim: 'kg' }],
    });
    t = await surumVer(t, '0', '10', '20');
    const [gonderim] = await teklifSirasi(t.no);
    assert.deepEqual(gonderim?.satirlar.map((s) => [s.miktar, s.birim]), [[t.satirlar[0]?.miktar, 'adet'], [t.satirlar[1]?.miktar, 'kg']]);
  });

  test('iskonto onayı bekleyen sürüm müşteriye gitmediği için sıraya girmez; müdür onaylayınca girer', async () => {
    const mudur = await girisYap('mudur');
    let t = await teklifAc();
    t = await surumVer(t, '10.01', '10', '20');
    assert.equal(t.durum, 'onay-bekliyor');
    assert.deepEqual(await teklifSirasi(t.no), []);
    await komut(`/siparisler/teklifler/${t.id}/iskonto-onayla`, { surum: t.surum }, mudur.cerez);
    assert.deepEqual((await teklifSirasi(t.no)).map((x) => [x.no, x.satirlar[0]?.iskontoYuzdesi]), [[t.no, '10.01']]);
  });

  test('sipariş kabul edilen sürümün Logo teklifinden, sipariş onaylanınca gider; teklif Logo\'da yokken ve taslakken gitmez', async () => {
    let t = await teklifAc();
    t = await surumVer(t, '0', '10', '20');
    t = await surumVer(t, '0', '11', '21');
    t = await komut(`/siparisler/teklifler/${t.id}/kabul`, { surum: t.surum, surumNo: 1 });
    const d = await komut<SiparisDonusumCevabi>(`/siparisler/teklifler/${t.id}/siparise-donustur`, {
      surum: t.surum, siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-20'), kdvOrani: '20', musteriSiparisNo: 'MS-DEN-1',
    });
    let s = await komut<SiparisAyrintisi>(`/siparisler/${d.siparisId}/onayla`, { surum: (await app.inject({
      method: 'GET', url: `/api/siparisler/${d.siparisId}`, headers: { cookie: yonetici },
    })).json<SiparisAyrintisi>().surum });
    assert.equal(s.durum, 'onayli');
    assert.deepEqual(await siparisSirasi(s.no), []);

    const [ilk] = await teklifSirasi(t.no);
    assert.ok(ilk);
    await o().vt.tx((db) => satisTeklifiLogoSonucu(db, ilk.id, {
      kayitNo: '7001', satirlar: ilk.satirlar.map((x, i) => ({ satirId: x.satirId, logoSatirRef: String(7101 + i) })),
    }));
    assert.deepEqual((await teklifSirasi(t.no)).map((x) => x.no), [`${t.no}-R2`]);
    const [sp] = await siparisSirasi(s.no);
    assert.deepEqual([sp?.teklifKayitNo, sp?.tarih], ['7001', kaydir('2026-10-19')]);
    assert.deepEqual(sp?.satirlar.map((x) => [x.teklifSatirRef, x.miktar]), [['7101', '100.000'], ['7102', '10.000']]);
    // 3471: müşteri sipariş no, sipariş açıklaması ve satır açıklaması Logo'ya gidecek sıradadır.
    assert.equal(sp?.musteriSiparisNo, 'MS-DEN-1');
    await o().vt.tx(async (db) => {
      await db.sorgu('UPDATE siparisler_siparis SET aciklama = $2 WHERE id = $1', [d.siparisId, 'Sipariş notu']);
      await db.sorgu('UPDATE siparisler_siparis_satiri SET aciklama = $2 WHERE siparis_id = $1 AND sira = 1', [d.siparisId, 'Satır notu']);
    });
    const [sp2] = await siparisSirasi(s.no);
    assert.deepEqual([sp2?.not, sp2?.satirlar.map((x) => x.aciklama)[0]], ['Sipariş notu', 'Satır notu']);

    await o().vt.tx((db) => satisSiparisiLogoSonucu(db, sp!.id, { kayitNo: '8001', satirlar: sp!.satirlar.map((x) => ({ satirId: x.satirId, logoSatirRef: '8101' })) }));
    assert.deepEqual(await siparisSirasi(s.no), []);
    s = (await app.inject({ method: 'GET', url: `/api/siparisler/${d.siparisId}`, headers: { cookie: yonetici } })).json<SiparisAyrintisi>();
    assert.equal(s.durum, 'onayli');
  });

  // 4153 3 b: teklifi Logo'ya gönderilmeyecek siparişin teklifi beklenmez; sipariş kart kodu, birimi, fiyatı ve KDV'siyle teklifsiz gelir.
  async function onayliSiparis(paraBirimi = 'TRY'): Promise<{ t: TeklifAyrintisi; s: SiparisAyrintisi }> {
    let t = await teklifAc(paraBirimi);
    t = await surumVer(t, '0', '10', '20');
    t = await komut(`/siparisler/teklifler/${t.id}/kabul`, { surum: t.surum, surumNo: 1 });
    const d = await komut<SiparisDonusumCevabi>(`/siparisler/teklifler/${t.id}/siparise-donustur`, {
      surum: t.surum, siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-20'), kdvOrani: '10', musteriSiparisNo: `MS-TKS-${paraBirimi}`,
    });
    const s = await komut<SiparisAyrintisi>(`/siparisler/${d.siparisId}/onayla`, { surum: (await app.inject({
      method: 'GET', url: `/api/siparisler/${d.siparisId}`, headers: { cookie: yonetici },
    })).json<SiparisAyrintisi>().surum });
    return { t, s };
  }
  const teklifiIsaretle = async (teklifId: number): Promise<void> => {
    const sira = (await o().sahip.tek<{ id: number }>("SELECT id FROM siparisler_logo_gonderim WHERE tur = 'teklif' AND teklif_id = $1", [teklifId]))!.id;
    await o().vt.tx((db) => satisTeklifiLogoyaGonderilmeyecek(db, [sira]));
  };

  test('4153: teklif sırası "gönderilmeyecek" olan sipariş teklifsiz sıraya girer (kart kodu, hizmet, birim, sipariş fiyatı, KDV); teklifi bekleyen sipariş girmez', async () => {
    const { t, s } = await onayliSiparis();
    // Hizmet kartı satılamaz (uç reddeder); kart türü yine de Logo satır türünü belirler, bu yüzden satır kartı doğrudan veride hizmete çevrilir.
    const hizmetNo = await kartAc(true);
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET malzeme_no = $2 WHERE siparis_id = $1 AND sira = (SELECT max(sira) FROM siparisler_siparis_satiri WHERE siparis_id = $1)', [s.id, hizmetNo]);
    assert.deepEqual(await siparisSirasi(s.no), [], 'teklif sırası bekliyorken sipariş teklifi bekler');
    await teklifiIsaretle(t.id);
    const [sp] = await siparisSirasi(s.no);
    assert.ok(sp);
    const kodu = async (no: number): Promise<string> =>
      (await o().sahip.tek<{ kod: string }>("SELECT 'SLG-DNM-' || lpad(sira_no::text, 5, '0') AS kod FROM malzeme_katalog_karti WHERE no = $1", [no]))!.kod;
    assert.deepEqual({ teklifKayitNo: sp.teklifKayitNo, teklifsiz: sp.teklifsiz, musteriSiparisNo: sp.musteriSiparisNo }, {
      teklifKayitNo: null, teklifsiz: { firmaId: musteriId, paraBirimi: 'TRY', kur: null, kdvOrani: '10.00' }, musteriSiparisNo: 'MS-TKS-TRY',
    });
    assert.deepEqual(sp.satirlar.map((x) => [x.teklifSatirRef, x.stokKodu, x.hizmet, x.miktar, x.birimFiyat]), [
      [null, await kodu(mamulNo), false, '100.000', '10.0000'], [null, await kodu(hizmetNo), true, '10.000', '20.0000'],
    ]);
  });

  test('4153: dövizli teklifsiz siparişte kur sipariş tarihi için Finans\'tan okunur; kur yoksa ya da ORAN_ESKIME_GUNU\'nden eskiyse sipariş gitmez, nedeni sırasına yazılır', async () => {
    const { t, s } = await onayliSiparis('GBP');
    await teklifiIsaretle(t.id);
    assert.deepEqual(await siparisSirasi(s.no), []);
    const sira = await o().sahip.tek<{ durum: string; hata: string }>("SELECT durum, hata FROM siparisler_logo_gonderim WHERE tur = 'siparis' AND siparis_id = $1", [s.id]);
    assert.deepEqual(sira, { durum: 'hata', hata: kurYokIletisi('GBP', kaydir('2026-10-19')) });
    await kurEkle('GBP', kaydir('2026-09-18'), 40, 41);
    assert.deepEqual(await siparisSirasi(s.no), [], 'sipariş tarihinden 31 gün eski kurla gitmez');
    await kurEkle('GBP', kaydir('2026-10-18'), 41.5, 42);
    const [sp] = await siparisSirasi(s.no);
    assert.deepEqual([sp?.teklifsiz?.paraBirimi, Number(sp?.teklifsiz?.kur)], ['GBP', 41.5]);
  });

  test('hata sonucu sırada kalır ve bekleyenlerin arkasına geçer; başka Logo kaydıyla gönderilmiş satıra ikinci kayıt yazılmaz', async () => {
    let a = await teklifAc();
    a = await surumVer(a, '0', '1', '1');
    const [x] = await teklifSirasi(a.no);
    assert.ok(x);
    await o().vt.tx((db) => satisTeklifiLogoSonucu(db, x.id, { hata: 'Firmanın Logo cari kodu yok.' }));
    let b = await teklifAc();
    b = await surumVer(b, '0', '1', '1');
    const hepsi = await o().vt.tx((db) => logoyaGidecekSatisTeklifleri(db, SINIR));
    const sira = hepsi.map((t) => t.no);
    assert.ok(sira.indexOf(b.no) < sira.indexOf(a.no), sira.join(','));
    const hata = await o().sahip.tek<{ durum: string; hata: string }>('SELECT durum, hata FROM siparisler_logo_gonderim WHERE id = $1', [x.id]);
    assert.deepEqual(hata, { durum: 'hata', hata: 'Firmanın Logo cari kodu yok.' });

    await o().vt.tx((db) => satisTeklifiLogoSonucu(db, x.id, { kayitNo: '9001', satirlar: [] }));
    await assert.rejects(o().vt.tx((db) => satisTeklifiLogoSonucu(db, x.id, { kayitNo: '9002', satirlar: [] })), { kod: 'GECERSIZ' });
    await o().vt.tx((db) => satisTeklifiLogoSonucu(db, x.id, { kayitNo: '9001', satirlar: [] }));
  });

  const gunEkle = (gun: number): string => new Date(Date.now() + gun * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
  const kurEkle = async (paraBirimi: string, tarih: string, alis: number, satis: number): Promise<void> => {
    const r = await gonder(yonetici, '/finans/kur-ciftleri/ekle', { paraBirimi, tarih, alis, satis });
    assert.equal(r.statusCode, 200, r.body);
  };
  const siraDurumu = (teklifId: number) => o().sahip.tek<{ durum: string; hata: string | null }>(
    "SELECT durum, hata FROM siparisler_logo_gonderim WHERE tur = 'teklif' AND teklif_id = $1", [teklifId]);

  test('dövizli teklifte kur teklif tarihi için Finans\'tan okunur (alış, tarihe kadarki son kur); kur yoksa teklif gitmez, sıraya neden yazılır, kur girilince sonraki turda gider; TRY\'de kur boş', async () => {
    const tl = await surumVer(await teklifAc(), '0', '1', '1');
    assert.equal((await teklifSirasi(tl.no))[0]?.kur, null);

    let d = await teklifAc('USD');
    d = await surumVer(d, '0', '10', '20');
    assert.deepEqual(await teklifSirasi(d.no), []);
    assert.deepEqual(await siraDurumu(d.id), { durum: 'hata', hata: kurYokIletisi('USD', gunEkle(0)) });
    assert.deepEqual(await teklifSirasi(d.no), []);

    // Teklif tarihine kadarki son kur alınır (önceki iki kurdan yenisi); teklif tarihinden sonraki tarihli kur kullanılmaz.
    await kurEkle('USD', gunEkle(-10), 31, 32);
    await kurEkle('USD', gunEkle(-3), 33.5, 34);
    await kurEkle('USD', gunEkle(1), 99, 100);
    const [gonderilecek] = await teklifSirasi(d.no);
    assert.deepEqual([gonderilecek?.paraBirimi, gonderilecek?.tarih, Number(gonderilecek?.kur)], ['USD', gunEkle(0), 33.5]);
  });

  test('teklif tarihine kadarki son kur ORAN_ESKIME_GUNU\'nden eskiyse kur yok sayılır; teklif gitmez, sıraya "yok ya da çok eski" yazılır', async () => {
    let e = await teklifAc('EUR');
    e = await surumVer(e, '0', '5', '5');
    await kurEkle('EUR', gunEkle(-60), 30, 31);
    assert.deepEqual(await teklifSirasi(e.no), []);
    assert.match((await siraDurumu(e.id))?.hata ?? '', /^EUR için \d{4}-\d{2}-\d{2} kuru Finans'ta yok ya da çok eski\.$/);
    // 30 gün sınırı dahil: tam 30 gün önceki kur geçerlidir.
    await kurEkle('EUR', gunEkle(-30), 36, 37);
    assert.equal(Number((await teklifSirasi(e.no))[0]?.kur), 36);
  });
});
