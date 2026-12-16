import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoAynaKalemi, LogoOtomatikAlmaCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import { BEKLEME_NEDENLERI } from '../servis.ts';
import {
  DENEME_SURESI_GUN, ELLE_TUR_EN_AZ_ARA_MS, GERI_PENCERE, OTOMATIK_ALMA_ARALIGI_MS, OTOMATIK_ALMA_UYANMA_MS, TAM_OKUMA_ARALIGI_MS, YENIDEN_DENEME_MS, elleTurReddi,
  okumaBaslangici, otomatikAlmaDurumu, turSirasiGeldi, yenidenDenenirMi,
} from './kurallar.ts';
import {
  OTOMATIK_ALMA_KAPALI, TUR_KAYITLARI, elleTurIste, otomatikAlmaCevabi, otomatikAlmaIsi, senkronSirasi, turuCalistir, zamanliOtomatikAlma, LogoOkumaHatasi,
  type LogoBasligi, type OtomatikAlmaTurKaydi,
} from './servis.ts';

// 4422 D1: Logo'dan otomatik alma iskeleti. Saat sabittir; veri uydurmadır (ORN-).
const SIMDI = new Date('2026-12-12T09:00:00Z');
const dk = (n: number): Date => new Date(SIMDI.getTime() - n * 60_000);

// Logo'ya gitmeyen tür kaydı: testler yalnız gereken işlevi verir; açılmaması gereken kayıt açılırsa test düşer.
const sahteTur = (tur: LogoOtomatikAlmaTuru, ek: Partial<OtomatikAlmaTurKaydi> = {}): OtomatikAlmaTurKaydi => ({
  tur,
  yeniOku: () => Promise.resolve({ yer: null, basliklar: [] }),
  icerikOku: () => Promise.resolve({ satirlar: [] }),
  coreBagi: () => Promise.resolve(null),
  degerlendir: () => Promise.resolve({ alinir: false, durum: 'salt', nedenler: ['ORN eksik'] }),
  ac: () => Promise.reject(new Error('açılmamalı')),
  ...ek,
});
const baslik = (ref: number, ek: Partial<LogoBasligi> = {}): LogoBasligi => ({
  firma: 1, donem: 1, logoKayitNo: ref, logoNo: `ORN-TK-${String(ref)}`, tarih: '2026-12-12', cariKodu: 'ORN-C-2', cariAdi: 'ORN Firma C',
  net: '100', paraBirimi: 'TL', logoDurumu: 1, degisme: null, ...ek,
});
const kalem = (eksik: string | null): LogoAynaKalemi => ({ kod: 'ORN-K-1', ad: 'ORN kalem', miktar: '2', birim: 'adet', birimFiyat: '50', tutar: '100', eksik });

describe('otomatik alma kuralları (4422)', () => {
  test('OA-K1 sabitler: 5 dk tur, 200 geri pencere, günlük tam okuma, 30 dk yeniden deneme, 30 gün', () => {
    assert.equal(OTOMATIK_ALMA_ARALIGI_MS, 300_000);
    assert.equal(GERI_PENCERE, 200);
    assert.equal(TAM_OKUMA_ARALIGI_MS, 86_400_000);
    assert.equal(YENIDEN_DENEME_MS, 1_800_000);
    assert.equal(DENEME_SURESI_GUN, 30);
  });
  test('OA-K2 okuma başlangıcı: imleç - 200 (sıfırın altına inmez); tam okuma ilk turda ve 24 saatte bir', () => {
    assert.deepEqual(okumaBaslangici({ sonRef: 1000, sonTamOkuma: dk(60) }, SIMDI), { since: 800, tam: false });
    assert.deepEqual(okumaBaslangici({ sonRef: 150, sonTamOkuma: dk(60) }, SIMDI), { since: 0, tam: false });
    assert.deepEqual(okumaBaslangici({ sonRef: 1000, sonTamOkuma: null }, SIMDI), { since: 0, tam: true });
    assert.deepEqual(okumaBaslangici({ sonRef: 1000, sonTamOkuma: dk(24 * 60) }, SIMDI), { since: 0, tam: true });
    assert.deepEqual(okumaBaslangici({ sonRef: 1000, sonTamOkuma: dk(24 * 60 - 1) }, SIMDI), { since: 800, tam: false });
  });
  test('OA-K3 yeniden deneme: 30 dk dolmadan denenmez; 30 günü geçen ve alınmış fiş denenmez', () => {
    const s = (durum: 'salt' | 'alindi', ilk: number, son: number) => ({ durum, ilkGorulme: dk(ilk), sonDeneme: dk(son) });
    assert.equal(yenidenDenenirMi(s('salt', 60, 29), SIMDI), false);
    assert.equal(yenidenDenenirMi(s('salt', 60, 30), SIMDI), true);
    assert.equal(yenidenDenenirMi(s('salt', 30 * 24 * 60, 30), SIMDI), true);
    assert.equal(yenidenDenenirMi(s('salt', 30 * 24 * 60 + 1, 30), SIMDI), false);
    assert.equal(yenidenDenenirMi(s('alindi', 60, 60), SIMDI), false);
  });
  test('OA-K4 şerit durumu: bağlı olmayan tür, kapalı anahtar, kapalı bağlantı, köprüsüz ortam "kapali"; sonra yardımcı, durdu, çalışıyor', () => {
    const d = { turBagli: true, anahtarAcik: true, baglantiAcik: true, kopruVar: true, yardimcidaYok: false, durduNedeni: null };
    assert.equal(otomatikAlmaDurumu(d), 'calisiyor');
    for (const k of ['turBagli', 'anahtarAcik', 'baglantiAcik', 'kopruVar'] as const) assert.equal(otomatikAlmaDurumu({ ...d, [k]: false }), 'kapali', k);
    assert.equal(otomatikAlmaDurumu({ ...d, yardimcidaYok: true, durduNedeni: 'x' }), 'yardimci-eski');
    assert.equal(otomatikAlmaDurumu({ ...d, durduNedeni: 'Logo okunamadı.' }), 'durdu');
  });
  test('OA-K5 4458 uyanış: iş 5 sn\'de bir uyanır; tür hiç dönmediyse, 5 dk dolunca ya da istenince döner', () => {
    assert.equal(OTOMATIK_ALMA_UYANMA_MS, 5_000);
    const t = SIMDI.getTime();
    assert.equal(turSirasiGeldi(null, false, t), true);
    assert.equal(turSirasiGeldi(t - OTOMATIK_ALMA_ARALIGI_MS + 1, false, t), false);
    assert.equal(turSirasiGeldi(t - OTOMATIK_ALMA_ARALIGI_MS, false, t), true);
    assert.equal(turSirasiGeldi(t - 1, true, t), true);
  });
  test('OA-K6 4458 "Logo\'dan yenile" reddi: kapalı, yardımcı eski, sürüyor/sırada, son turdan 60 sn geçmeden; durdu ve ilk tur serbest', () => {
    assert.equal(ELLE_TUR_EN_AZ_ARA_MS, 60_000);
    const d = { durum: 'calisiyor' as const, siradaMi: false, sonTur: dk(2), simdi: SIMDI };
    assert.equal(elleTurReddi(d), null);
    assert.equal(elleTurReddi({ ...d, durum: 'durdu' }), null);
    assert.equal(elleTurReddi({ ...d, sonTur: null }), null);
    assert.equal(elleTurReddi({ ...d, sonTur: new Date(SIMDI.getTime() - 60_000) }), null);
    assert.equal(elleTurReddi({ ...d, sonTur: new Date(SIMDI.getTime() - 59_001) }), 'Son tur az önce yapıldı; 1 sn sonra yeniden deneyin.');
    assert.equal(elleTurReddi({ ...d, sonTur: new Date(SIMDI.getTime() - 20_000) }), 'Son tur az önce yapıldı; 40 sn sonra yeniden deneyin.');
    assert.match(elleTurReddi({ ...d, siradaMi: true }) ?? '', /zaten sürüyor/);
    assert.match(elleTurReddi({ ...d, durum: 'kapali', siradaMi: true }) ?? '', /^Logo senkronu kapalı/);
    assert.match(elleTurReddi({ ...d, durum: 'yardimci-eski' }) ?? '', /yardımcısı güncel değil/);
  });
});

describe('otomatik alma ucu ve işi (4422 D1, gerçek PostgreSQL)', () => {
  const PAROLA = 'dogru-parola-1';
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerez = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let yoneticiId = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const kod = `gecici_oa_${kullaniciAdi.replace(/-/g, '_')}`;
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [kod]);
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    const id = await vt().tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: `ORN Kisi ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, kisi, rol.id);
      await rolAl(db, yoneticiId, kisi, yoneticiRolu.id);
      return kisi;
    });
    kisiler.set(kullaniciAdi, id);
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  const oku = async (kim: string, tur: string) => {
    const c = await app.inject({ method: 'GET', url: `/api/logo/ayna?tur=${tur}`, headers: { cookie: cerez.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: c.json<LogoOtomatikAlmaCevabi>() };
  };
  const ayarYaz = (anahtar: string, deger: boolean, kisiId: number, zaman: Date) =>
    ortam!.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id, guncelleme) VALUES ($1, $2::jsonb, $3, $4)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = EXCLUDED.guncelleme`,
      [anahtar, JSON.stringify(deger), kisiId, zaman]);
  // Herhangi bir köprü çağrısı testi düşürür: D1'de iş Logo'ya hiç istek atmaz.
  const istekler: string[] = [];
  const kopru = new Proxy({}, { get: (_h, ad) => { istekler.push(String(ad)); throw new Error(`köprüye istek: ${String(ad)}`); } }) as KopruIstemcisi;

  before(async () => {
    // Sürücü sahte türlerle denenir; gerçek tür kayıtları (satış siparişi) kendi dosyasında.
    TUR_KAYITLARI.length = 0;
    ortam = await testVeritabaniKur('logootomatikalma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'oa-yonetici', parola: PAROLA }));
    await girisliKisi('oa-satis', ['siparisler.oku']);
    await girisliKisi('oa-fiyat', ['siparisler.oku', 'siparisler.fiyat-oku']);
    await girisliKisi('oa-satinalma', ['satin-alma.oku']);
    await girisliKisi('oa-bos', ['sayfa.malzemeler']);
    await girisliKisi('oa-satinalma-yaz', ['satin-alma.oku', 'satin-alma.yaz']);
  });
  after(async () => { TUR_KAYITLARI.length = 0; await app?.close(); await ortam?.kaldir(); });

  test('OA-1 anahtar kapalı: şerit "kapali", listeler boş; satın alma türü de okunur (kendi yetkisiyle)', async () => {
    const r = await oku('oa-satis', 'satis-siparisi');
    assert.equal(r.durum, 200);
    assert.deepEqual(r.govde, { durum: 'kapali', sonTur: null, acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 0, alinamayanlar: [], sonAlinanlar: [] });
    assert.equal((await oku('oa-satis', 'satis-teklifi')).govde.durum, 'kapali');
    assert.equal((await oku('oa-satinalma', 'satin-alma-siparisi')).durum, 200);
  });

  test('OA-2 yetki: belgeyi göremeyen 403; satış okuyan satın almayı, satın alma okuyan satışı göremez; bilinmeyen tür 400', async () => {
    assert.equal((await oku('oa-bos', 'satis-siparisi')).durum, 403);
    assert.equal((await oku('oa-satis', 'satin-alma-siparisi')).durum, 403);
    assert.equal((await oku('oa-satinalma', 'satis-teklifi')).durum, 403);
    assert.equal((await oku('oa-satis', 'proje')).durum, 400);
  });

  test('OA-3 alınamayan ve alınan satırlar; tutar yalnız fiyat görene; bugün alınan tesis gününden sayılır', async () => {
    const { sahip } = ortam!;
    await sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, cari_kodu, cari_adi, net, para_birimi, durum, nedenler, ilk_gorulme, son_deneme)
       VALUES ('satis-siparisi', 1, 1, 9101, 'ORN-SS-9101', '2026-12-11', 'ORN-C-1', 'ORN Firma B', 1250.5, 'TL', 'salt', '{"Firma CORE''da yok"}', now(), now())`);
    await sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, durum, core_id, core_no, ilk_gorulme, son_deneme, alinma)
       VALUES ('satis-siparisi', 1, 1, 9110, 'ORN-SS-9110', '2026-12-12', 'alindi', 7, 'SS-2026-007', now(), now(), now()),
              ('satis-teklifi', 1, 1, 9110, 'ORN-TK-9110', '2026-12-12', 'alindi', 8, 'TK-2026-008', now(), now(), now())`);
    const fiyatsiz = (await oku('oa-satis', 'satis-siparisi')).govde;
    assert.equal(fiyatsiz.alinamayanlar.length, 1);
    assert.deepEqual({ ...fiyatsiz.alinamayanlar[0], sonDeneme: '' }, {
      logoKayitNo: 9101, logoNo: 'ORN-SS-9101', tarih: '2026-12-11', cariKodu: 'ORN-C-1', firmaAdi: 'ORN Firma B', durum: 'salt',
      nedenler: ['Firma CORE\'da yok'], sonDeneme: '', net: null, paraBirimi: null, satirlar: [],
    });
    assert.deepEqual(fiyatsiz.sonAlinanlar.map((a) => [a.logoNo, a.coreId, a.coreNo]), [['ORN-SS-9110', 7, 'SS-2026-007']]);
    assert.equal(fiyatsiz.bugunAlinan, 1);
    const fiyatli = (await oku('oa-fiyat', 'satis-siparisi')).govde;
    assert.equal(fiyatli.alinamayanlar[0]?.net, '1250.5');
    assert.equal(fiyatli.alinamayanlar[0]?.paraBirimi, 'TL');
    assert.equal((await oku('oa-satis', 'satis-teklifi')).govde.alinamayanlar.length, 0, 'tür ayrı');
  });

  test('OA-4 tablo kısıtları: (tür, firma, dönem, kayıt no) tekil; "alindi" CORE kaydıyla gelir; tür listesi dışı reddedilir', async () => {
    const { sahip } = ortam!;
    const ekle = (tur: string, ref: number, durum: string, core: string) => sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, durum, core_id, core_no, alinma, ilk_gorulme, son_deneme)
       VALUES ($1, 1, 1, $2, 'ORN-X', '2026-12-12', $3, ${core}, now(), now())`, [tur, ref, durum]);
    const kisit = (ad: string) => (e: unknown) => (e as { constraint?: string }).constraint === ad;
    await assert.rejects(ekle('satis-siparisi', 9101, 'salt', 'NULL, NULL, NULL'), kisit('logo_ayna_tekil'));
    await assert.rejects(ekle('satis-siparisi', 9201, 'alindi', 'NULL, NULL, NULL'), kisit('logo_ayna_alinan'));
    await assert.rejects(ekle('satis-siparisi', 9202, 'salt', "3, 'SS-1', now()"), kisit('logo_ayna_alinan'));
    await assert.rejects(ekle('proje', 9203, 'salt', 'NULL, NULL, NULL'), kisit('logo_ayna_tur'));
    await ekle('satin-alma-siparisi', 9101, 'salt', 'NULL, NULL, NULL');
    await ekle('satis-siparisi', 9204, 'alindi', "3, 'SS-1', now()");
  });

  test('OA-5 iş: köprü yoksa, bağlantı kapalıysa ya da açık bağlı tür yoksa bekler ve Logo\'ya istek atmaz', async () => {
    const yon = kisiler.get('oa-satis')!;
    assert.equal((await otomatikAlmaIsi(vt(), null, () => SIMDI))?.neden, BEKLEME_NEDENLERI['ortam-degiskeni-yok']);
    assert.equal((await otomatikAlmaIsi(vt(), kopru, () => SIMDI))?.neden, BEKLEME_NEDENLERI.kapali);
    await ayarYaz('logo.baglanti', true, yon, SIMDI);
    assert.equal((await otomatikAlmaIsi(vt(), kopru, () => SIMDI))?.neden, OTOMATIK_ALMA_KAPALI, 'anahtar kapalı');
    await ayarYaz('logo.satis-siparisi-otomatik-alma', true, yon, SIMDI);
    assert.equal((await otomatikAlmaIsi(vt(), kopru, () => SIMDI))?.neden, OTOMATIK_ALMA_KAPALI, 'anahtar açık ama tür kaydı yok');
    assert.equal((await oku('oa-satis', 'satis-siparisi')).govde.durum, 'kapali', 'bağlı olmayan tür şeritte kapalı');
    assert.deepEqual(istekler, []);
  });

  test('OA-6 bağlı tür: anahtarı son açan kişi ve açılma anı tura geçer; başka Logo ayarını değiştiren kişi açan olmaz', async () => {
    const acan = kisiler.get('oa-fiyat')!;
    const baska = kisiler.get('oa-satinalma')!;
    const acilma = new Date('2026-12-12T07:30:00Z');
    await ayarYaz('logo.satis-siparisi-otomatik-alma', true, acan, acilma);
    await ayarYaz('logo.baglanti', true, baska, SIMDI);
    const turlar: number[] = [];
    TUR_KAYITLARI.push(sahteTur('satis-siparisi', { yeniOku: (_k, a) => { turlar.push(a.since); return Promise.resolve({ yer: null, basliklar: [] }); } }));
    assert.equal(await otomatikAlmaIsi(vt(), kopru, () => SIMDI), undefined);
    assert.deepEqual(turlar, [0], 'ilk tur baştan (tam okuma)');
    // Testte köprü değişkenleri yok: uç "kapali" der; köprülü ortamın cevabı servisten okunur.
    assert.equal((await oku('oa-satis', 'satis-siparisi')).govde.durum, 'kapali');
    const cevap = (tur: 'satis-siparisi' | 'satis-teklifi') => vt().tx((db) => otomatikAlmaCevabi(db, tur, { fiyatGorur: false, kopruVar: true, simdi: SIMDI }));
    const serit = await cevap('satis-siparisi');
    assert.equal(serit.durum, 'calisiyor');
    assert.equal(serit.acanKisi, 'ORN Kisi oa-fiyat');
    TUR_KAYITLARI.push(sahteTur('satis-teklifi', { yardimcidaYok: () => true }));
    await ayarYaz('logo.satis-teklifi-otomatik-alma', true, acan, acilma);
    assert.equal((await cevap('satis-teklifi')).durum, 'yardimci-eski');
    await ayarYaz('logo.satis-siparisi-otomatik-alma', false, acan, SIMDI);
    turlar.length = 0;
    assert.equal((await otomatikAlmaIsi(vt(), kopru, () => SIMDI))?.neden, OTOMATIK_ALMA_KAPALI, 'kapanınca tur koşmaz (teklif yardımcıyı bekler)');
    assert.deepEqual(turlar, []);
    assert.deepEqual(istekler, []);
  });

  // SENKRON S0 sürücüsü: başlangıç öncesi ve CORE'un gönderdiği fiş atlanır, eksikli fiş "salt" kalır, uygun fiş modül kaydıyla aynı
  // transaction'da "alindi" olur, açma düşerse modül kaydı da geri alınır ("hata"), imleç en büyük kayıt no'ya ilerler.
  test('OA-7 tur: atlama, salt, alındı, açma düşerse ikisi birden geri; imleç ve geri pencere; 30 dk sonra yeniden değerlendirme', async () => {
    const { sahip } = ortam!;
    await sahip.sorgu('CREATE TABLE oa_deneme (no text PRIMARY KEY)');
    await sahip.sorgu('GRANT SELECT, INSERT ON oa_deneme TO PUBLIC');
    // 5005 CORE'da zaten var: açma tekil kısıta çarpar (çift alma), aynı transaction'daki başlık satırı da geri alınmalı.
    await sahip.sorgu("INSERT INTO oa_deneme (no) VALUES ('ORN-TK-5005')");
    const kisiId = kisiler.get('oa-fiyat')!;
    const acilma = new Date('2026-12-12T07:30:00Z');
    const okunan: number[] = [];
    const icerik: number[] = [];
    let saltAlinir = false;
    const k = sahteTur('satis-teklifi', {
      yeniOku: (_k, a) => {
        okunan.push(a.since);
        assert.equal(a.from, '2026-12-12', 'anahtarın açıldığı tesis günü');
        return Promise.resolve({ yer: null, basliklar: [baslik(5001, { tarih: '2026-12-11' }), baslik(5002), baslik(5003), baslik(5004), baslik(5005)] });
      },
      icerikOku: (_k, b) => {
        icerik.push(b.logoKayitNo);
        return Promise.resolve({ satirlar: [kalem(b.logoKayitNo === 5003 ? 'CORE\'da yok' : null)], ek: { okuma: icerik.length }, logoDurumu: 4 });
      },
      coreBagi: (_db, b) => Promise.resolve(b.logoKayitNo === 5002 ? { coreId: 77, coreNo: 'TK-ORN-77' } : null),
      degerlendir: (_db, a) => Promise.resolve(a.logoKayitNo === 5003 && !saltAlinir
        ? { alinir: false, durum: 'salt', nedenler: ['Kalem ORN-K-1 CORE\'da yok'] } : { alinir: true }),
      ac: async (db, a) => {
        await db.sorgu('INSERT INTO oa_deneme (no) VALUES ($1)', [`${a.logoNo}-baslik`]);
        await db.sorgu('INSERT INTO oa_deneme (no) VALUES ($1)', [a.logoNo]);
        if (a.logoKayitNo === 5004) assert.deepEqual(a.satirlar, [kalem(null)]);
        return { coreId: a.logoKayitNo, coreNo: `TK-${String(a.logoKayitNo)}` };
      },
    });
    const ayna = async () => (await sahip.sorgu<{ ref: number; durum: string; coreNo: string | null; neden: string | null }>(
      `SELECT logo_kayit_no::int AS ref, durum, core_no AS "coreNo", nedenler[1] AS neden FROM logo_ayna WHERE tur = 'satis-teklifi' AND logo_kayit_no BETWEEN 5000 AND 5999 ORDER BY 1`));
    const modul = async () => (await sahip.sorgu<{ no: string }>('SELECT no FROM oa_deneme ORDER BY no')).map((r) => r.no);

    await turuCalistir(vt(), kopru, k, kisiId, acilma, SIMDI);
    assert.deepEqual(await ayna(), [
      { ref: 5002, durum: 'bagli', coreNo: 'TK-ORN-77', neden: null },
      { ref: 5003, durum: 'salt', coreNo: null, neden: 'Kalem ORN-K-1 CORE\'da yok' },
      { ref: 5004, durum: 'alindi', coreNo: 'TK-5004', neden: null },
      { ref: 5005, durum: 'hata', coreNo: null, neden: 'CORE\'da açılamadı: Veritabanı hatası 23505 (kısıt: oa_deneme_pkey)' },
    ]);
    assert.deepEqual(await modul(), ['ORN-TK-5004', 'ORN-TK-5004-baslik', 'ORN-TK-5005'], 'düşen açma kendi başlık satırını da geri alır');
    assert.deepEqual(icerik, [5003, 5004, 5005], 'atlanan fişin içeriği okunmaz');
    const ek = await sahip.tek<{ ek: unknown; durum: number }>(`SELECT ek, logo_durumu AS durum FROM logo_ayna WHERE tur = 'satis-teklifi' AND logo_kayit_no = 5003`);
    assert.deepEqual(ek, { ek: { okuma: 1 }, durum: 4 }, 'içeriğin eki ve Logo durumu aynaya yazılır');
    const imlec = await sahip.tek<{ ref: number; tam: Date | null; hata: string | null }>(
      `SELECT son_ref::int AS ref, son_tam_okuma AS tam, son_hata AS hata FROM logo_ayna_imlec WHERE tur = 'satis-teklifi'`);
    assert.deepEqual(imlec, { ref: 5005, tam: SIMDI, hata: null });

    // 5 dk sonra: geri pencereden okur, aynadakini yeniden almaz, 30 dk dolmayanı yeniden değerlendirmez.
    icerik.length = 0;
    saltAlinir = true;
    await turuCalistir(vt(), kopru, k, kisiId, acilma, new Date(SIMDI.getTime() + 5 * 60_000));
    assert.deepEqual(okunan, [0, 5005 - 200]);
    assert.deepEqual(icerik, []);
    assert.equal((await ayna()).find((r) => r.ref === 5003)?.durum, 'salt');

    // 31 dk sonra: salt satır eksik giderildiği için alınır; okunamayan ("hata") satırın içeriği yeniden okunur, açma yine düşer.
    await turuCalistir(vt(), kopru, k, kisiId, acilma, new Date(SIMDI.getTime() + 31 * 60_000));
    assert.deepEqual((await ayna()).map((r) => [r.ref, r.durum]), [[5002, 'bagli'], [5003, 'alindi'], [5004, 'alindi'], [5005, 'hata']]);
    assert.deepEqual(icerik, [5005]);
    assert.deepEqual(await modul(), ['ORN-TK-5003', 'ORN-TK-5003-baslik', 'ORN-TK-5004', 'ORN-TK-5004-baslik', 'ORN-TK-5005']);
    assert.deepEqual(istekler, []);
  });

  test('OA-8 ayna cevabı Logo kalemlerini taşır; fiyat görmeyene birim fiyat ve tutar null', async () => {
    const cevap = (fiyatGorur: boolean) => vt().tx((db) => otomatikAlmaCevabi(db, 'satis-teklifi', { fiyatGorur, kopruVar: true, simdi: SIMDI }));
    const fiyatsiz = (await cevap(false)).alinamayanlar.find((a) => a.logoKayitNo === 5005);
    assert.deepEqual(fiyatsiz?.satirlar, [{ ...kalem(null), birimFiyat: null, tutar: null }]);
    assert.equal(fiyatsiz?.net, null);
    assert.deepEqual((await cevap(true)).alinamayanlar.find((a) => a.logoKayitNo === 5005)?.satirlar, [kalem(null)]);
  });

  test('OA-9 Logo okunamazsa imleç yerinde kalır, hata yazılır; sonraki başarılı tur hatayı siler; dönem değişince imleç yeni dönemden', async () => {
    const { sahip } = ortam!;
    const kisiId = kisiler.get('oa-fiyat')!;
    const imlec = () => sahip.tek<{ ref: number; donem: number | null; hata: string | null }>(
      `SELECT son_ref::int AS ref, donem, son_hata AS hata FROM logo_ayna_imlec WHERE tur = 'satin-alma-talebi'`);
    await turuCalistir(vt(), kopru, sahteTur('satin-alma-talebi', { yeniOku: () => Promise.resolve({ yer: null, basliklar: [baslik(900, { tarih: '2026-01-01' })] }) }), kisiId, SIMDI, SIMDI);
    assert.deepEqual(await imlec(), { ref: 900, donem: 1, hata: null });
    await turuCalistir(vt(), kopru, sahteTur('satin-alma-talebi', { yeniOku: () => Promise.reject(new LogoOkumaHatasi('ORN bağlantı yok')) }), kisiId, SIMDI, SIMDI);
    assert.deepEqual(await imlec(), { ref: 900, donem: 1, hata: 'Logo okunamadı: ORN bağlantı yok' });
    await turuCalistir(vt(), kopru, sahteTur('satin-alma-talebi', { yeniOku: () => Promise.reject(new Error('ORN iç ayrıntı')) }), kisiId, SIMDI, SIMDI);
    assert.equal((await imlec())?.hata, 'Logo okunamadı: Beklenmeyen hata (Error)', 'iç hata iletisi şeride sızmaz');
    await turuCalistir(vt(), kopru, sahteTur('satin-alma-talebi', { yeniOku: () => Promise.resolve({ yer: null, basliklar: [baslik(3, { donem: 2, tarih: '2026-01-01' })] }) }), kisiId, SIMDI, SIMDI);
    assert.deepEqual(await imlec(), { ref: 3, donem: 2, hata: null });
    assert.equal((await sahip.tek<{ n: number }>(`SELECT count(*)::int AS n FROM logo_ayna WHERE tur = 'satin-alma-talebi'`))?.n, 0, 'başlangıç öncesi fiş aynaya girmez');
  });

  test('OA-10 yeniden okunur tür: Logo\'da öneri durumundaki fişin içeriği 30 dk sonra yeniden okunur, durumu değişince alınır', async () => {
    const { sahip } = ortam!;
    const kisiId = kisiler.get('oa-fiyat')!;
    let logoDurumu = 1;
    const okunan: number[] = [];
    const k = sahteTur('satin-alma-siparisi', {
      yeniOku: () => Promise.resolve({ yer: null, basliklar: [baslik(7001, { logoNo: 'ORN-SA-7001', logoDurumu: 1 })] }),
      icerikOku: (_k, b) => { okunan.push(b.logoKayitNo); return Promise.resolve({ satirlar: [kalem(null)], logoDurumu }); },
      yenidenOkunur: (a) => a.logoDurumu !== 4,
      degerlendir: (_db, a) => Promise.resolve(a.logoDurumu === 4 ? { alinir: true } : { alinir: false, durum: 'salt', nedenler: ['Logo\'da öneri'] }),
      ac: async (db, a) => { await db.sorgu('INSERT INTO oa_deneme (no) VALUES ($1)', [a.logoNo]); return { coreId: 1, coreNo: 'SA-1' }; },
    });
    const durum = async () => (await sahip.tek<{ d: string }>(`SELECT durum AS d FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = 7001`))?.d;
    await turuCalistir(vt(), kopru, k, kisiId, SIMDI, SIMDI);
    assert.equal(await durum(), 'salt');
    logoDurumu = 4;
    await turuCalistir(vt(), kopru, k, kisiId, SIMDI, new Date(SIMDI.getTime() + 10 * 60_000));
    assert.deepEqual(okunan, [7001], '30 dk dolmadan yeniden okunmaz');
    await turuCalistir(vt(), kopru, k, kisiId, SIMDI, new Date(SIMDI.getTime() + 31 * 60_000));
    assert.deepEqual(okunan, [7001, 7001]);
    assert.equal(await durum(), 'alindi');
  });
  // 4458: "Logo'dan yenile" türün turunu sıradaki uyanışa ister; tur zamanlanmış turun aynısıdır, Logo'ya ayrıca istek atılmaz.
  test('OA-11 4458 uyanış ve elle istek: tür 5 dk\'da bir ya da istenince döner; sürerken, sıradayken ve 60 sn dolmadan istek reddedilir', async () => {
    const yon = kisiler.get('oa-fiyat')!;
    const acilma = new Date('2026-12-12T07:30:00Z');
    TUR_KAYITLARI.length = 0;
    const donen: string[] = [];
    let icerden: (() => Promise<void>) | null = null;
    const kaydeden = (tur: LogoOtomatikAlmaTuru) => sahteTur(tur, {
      yeniOku: async () => { donen.push(tur); if (icerden) await icerden(); return { yer: null, basliklar: [] }; },
    });
    TUR_KAYITLARI.push(kaydeden('satis-siparisi'), kaydeden('satin-alma-talebi'));
    await ayarYaz('logo.baglanti', true, yon, acilma);
    await ayarYaz('logo.satis-siparisi-otomatik-alma', true, yon, acilma);
    await ayarYaz('logo.satin-alma-talebi-otomatik-alma', true, yon, acilma);
    const sira = senkronSirasi();
    const an = (sn: number) => new Date(SIMDI.getTime() + sn * 1000);
    const uyan = (sn: number) => zamanliOtomatikAlma(vt(), kopru, () => an(sn), sira);
    const iste = (sn: number, tur: LogoOtomatikAlmaTuru = 'satin-alma-talebi', kopruVar = true) =>
      vt().tx((db) => elleTurIste(db, tur, { kopruVar, simdi: an(sn) }, sira));

    assert.equal(await uyan(0), undefined);
    assert.deepEqual(donen.sort(), ['satin-alma-talebi', 'satis-siparisi'], 'ilk uyanışta açık türler döner');
    donen.length = 0;
    assert.equal(await uyan(60), undefined);
    assert.deepEqual(donen, [], '5 dk dolmadan tur yok');

    await assert.rejects(iste(30), /Son tur az önce yapıldı; 30 sn sonra/);
    assert.deepEqual(await iste(61), { sonuc: 'tamam', ileti: 'Logo\'dan birkaç saniye içinde okunacak.' });
    await assert.rejects(iste(62), /zaten sürüyor/, 'sıradayken ikinci istek');
    await uyan(65);
    assert.deepEqual(donen, ['satin-alma-talebi'], 'yalnız istenen tür döner');
    donen.length = 0;

    // Tur içindeki ret yakalanır: yeniOku'nun hatası turda "Logo okunamadı" olur, test düşmezdi.
    let icerdeki: unknown = null;
    icerden = async () => { icerdeki = await iste(1000, 'satis-siparisi').catch((e: unknown) => e); };
    await uyan(300);
    icerden = null;
    assert.deepEqual(donen, ['satis-siparisi'], 'talep 65. sn\'de döndü, 5 dk dolmadı');
    assert.match(String(icerdeki), /zaten sürüyor/, 'tur sürerken istek');
    donen.length = 0;
    await uyan(365);
    assert.deepEqual(donen, ['satin-alma-talebi'], 'talebin 5 dk\'sı doldu');
    assert.deepEqual([...sira.istenen, ...sira.suren], []);

    await assert.rejects(iste(1000, 'satin-alma-talebi', false), /Logo senkronu kapalı/);
    await ayarYaz('logo.satin-alma-talebi-otomatik-alma', false, yon, an(400));
    await assert.rejects(iste(1000), /Logo senkronu kapalı/);
    assert.deepEqual(istekler, []);
  });

  test('OA-12 4458 köprü yokken uyanış bekleme nedenini korur; ikinci uyanış iş yapmaz', async () => {
    const sira = senkronSirasi();
    assert.equal((await zamanliOtomatikAlma(vt(), null, () => SIMDI, sira))?.neden, BEKLEME_NEDENLERI['ortam-degiskeni-yok']);
    assert.equal((await zamanliOtomatikAlma(vt(), null, () => new Date(SIMDI.getTime() + 5_000), sira))?.neden, BEKLEME_NEDENLERI['ortam-degiskeni-yok']);
    assert.equal(sira.son.get('satis-siparisi'), SIMDI.getTime(), 'ikinci uyanışta tür yeniden sıraya girmez');
  });

  test('OA-13 4458 uç: yazma yetkisi türün kaydını açan işlemdir (okuyan 403, satın almacı satış türünde 403); köprüsüz ortamda 409', async () => {
    const gonder = (kim: string, tur: string) => app.inject({
      method: 'POST', url: `/api/logo/ayna/${tur}/simdi-al`, headers: { cookie: cerez.get(kim) ?? '', 'istek-kimligi': randomUUID() },
    });
    assert.equal((await gonder('oa-satinalma', 'satin-alma-talebi')).statusCode, 403);
    assert.equal((await gonder('oa-satis', 'satis-siparisi')).statusCode, 403);
    assert.equal((await gonder('oa-satinalma-yaz', 'satis-siparisi')).statusCode, 403);
    const c = await gonder('oa-satinalma-yaz', 'satin-alma-talebi');
    assert.equal(c.statusCode, 409);
    assert.match(c.body, /Logo senkronu kapalı/);
    assert.equal((await gonder('oa-satinalma-yaz', 'proje')).statusCode, 400);
    assert.deepEqual(istekler, []);
  });
});
