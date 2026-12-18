import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoAynaListesiCevabi, LogoOtomatikAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { AYNA_ACIKLAMA_EN_COK } from './kurallar.ts';

// 4515 D2: listenin "Logo'da eksik" sekmesi. Satırlar sayfalı uçtan; yeni tarih önce; fiyat yalnız fiyat görene; alınan ve bağlı satır gelmez;
// geçmiş: fiş tarihi senkron anahtarının açıldığı tesis gününden önce. Veri uydurmadır (ORN-).
describe('Logo ayna listesi (4515 D2, gerçek PostgreSQL)', () => {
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
    const kod = `gecici_al_${kullaniciAdi.replace(/-/g, '_')}`;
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
  const liste = async (kim: string, sorgu: string) => {
    const c = await app.inject({ method: 'GET', url: `/api/logo/ayna/liste?${sorgu}`, headers: { cookie: cerez.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: c.json<LogoAynaListesiCevabi>() };
  };
  const ekle = (tur: string, ref: number, tarih: string, durum: string, core = 'NULL, NULL, NULL') => ortam!.sahip.sorgu(
    `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, cari_kodu, cari_adi, net, para_birimi, durum, nedenler, satirlar,
                            core_id, core_no, alinma, ilk_gorulme, son_deneme)
     VALUES ($1, 1, 1, $2, $3, $4, 'ORN-C-1', 'ORN Firma A', 100.25, 'TL', $5, '{"ORN eksik"}',
             '[{"kod":"ORN-K-1","ad":"ORN kalem","miktar":"1","birim":"adet","birimFiyat":"100.25","tutar":"100.25","eksik":null}]'::jsonb,
             ${core}, now(), now())`,
    [tur, ref, `ORN-${String(ref)}`, tarih, durum]);

  before(async () => {
    ortam = await testVeritabaniKur('logoaynaliste');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'al-yonetici', parola: PAROLA }));
    await girisliKisi('al-satis', ['siparisler.oku']);
    await girisliKisi('al-fiyat', ['siparisler.oku', 'siparisler.fiyat-oku']);
    await girisliKisi('al-satinalma', ['satin-alma.oku']);
    await girisliKisi('al-bos', ['sayfa.malzemeler']);
    // 30 alınamayan (tarih 01..30 Kasım), 1 alınan, 1 başka tür.
    for (let i = 1; i <= 30; i++) await ekle('satis-siparisi', 1000 + i, `2026-11-${String(i).padStart(2, '0')}`, i % 3 === 0 ? 'hata' : 'salt');
    await ekle('satis-siparisi', 2000, '2026-11-30', 'alindi', "5, 'SS-2026-005', now()");
    await ekle('satis-teklifi', 3000, '2026-11-30', 'salt');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('AL-1 sayfalı: toplam alınamayan sayısı; yeni tarih önce; alınan ve başka tür gelmez; ikinci sayfa kalanı verir', async () => {
    const ilk = await liste('al-satis', 'tur=satis-siparisi&sayfa=1&sayfaBoyu=25');
    assert.equal(ilk.durum, 200);
    assert.equal(ilk.govde.toplam, 30);
    assert.equal(ilk.govde.satirlar.length, 25);
    assert.equal(ilk.govde.satirlar[0]?.logoNo, 'ORN-1030');
    assert.equal(ilk.govde.satirlar[24]?.logoNo, 'ORN-1006');
    const iki = await liste('al-satis', 'tur=satis-siparisi&sayfa=2&sayfaBoyu=25');
    assert.deepEqual(iki.govde.satirlar.map((s) => s.logoNo), ['ORN-1005', 'ORN-1004', 'ORN-1003', 'ORN-1002', 'ORN-1001']);
    assert.ok(!ilk.govde.satirlar.concat(iki.govde.satirlar).some((s) => s.logoNo === 'ORN-2000'), 'alınan satır listede yok');
    assert.equal((await liste('al-satis', 'tur=satis-teklifi')).govde.toplam, 1, 'tür ayrı; varsayılan sayfa');
  });

  test('AL-2 fiyat: görmeyene net, para birimi ve kalem fiyatı boş; görene dolu. Şerit toplamı da verir', async () => {
    const fiyatsiz = (await liste('al-satis', 'tur=satis-siparisi&sayfaBoyu=1')).govde.satirlar[0];
    assert.equal(fiyatsiz?.net, null);
    assert.equal(fiyatsiz?.paraBirimi, null);
    assert.equal(fiyatsiz?.satirlar[0]?.birimFiyat, null);
    assert.equal(fiyatsiz?.satirlar[0]?.tutar, null);
    const fiyatli = (await liste('al-fiyat', 'tur=satis-siparisi&sayfaBoyu=1')).govde.satirlar[0];
    assert.equal(fiyatli?.net, '100.25');
    assert.equal(fiyatli?.satirlar[0]?.birimFiyat, '100.25');
    const serit = await app.inject({ method: 'GET', url: '/api/logo/ayna?tur=satis-siparisi', headers: { cookie: cerez.get('al-satis') ?? '' } });
    assert.equal(serit.json<LogoOtomatikAlmaCevabi>().alinamayanSayisi, 30);
  });

  test('AL-3 yetki: belgeyi göremeyen 403; satış okuyan satın almayı göremez; bilinmeyen tür ve sayfa boyu sınırı 400', async () => {
    assert.equal((await liste('al-bos', 'tur=satis-siparisi')).durum, 403);
    assert.equal((await liste('al-satis', 'tur=satin-alma-siparisi')).durum, 403);
    assert.equal((await liste('al-satinalma', 'tur=satin-alma-siparisi')).durum, 200);
    assert.equal((await liste('al-satis', 'tur=proje')).durum, 400);
    assert.equal((await liste('al-satis', 'tur=satis-siparisi&sayfaBoyu=101')).durum, 400);
    assert.equal((await liste('al-satis', 'tur=satis-siparisi&sayfa=0')).durum, 400);
    // Test 4540-3: geçmiş fiş kalemlerini okutma, listeyle aynı tür yetkisini ister; göremeyen 403 (Logo'ya gidilmez).
    const oku = async (kim: string, tur: string) => (await app.inject({
      method: 'POST', url: `/api/logo/ayna/${tur}/icerik-oku`, headers: { cookie: cerez.get(kim) ?? '', 'istek-kimligi': randomUUID() },
      payload: { logoKayitNolari: [1] },
    })).statusCode;
    assert.equal(await oku('al-bos', 'satis-siparisi'), 403);
    assert.equal(await oku('al-satis', 'satin-alma-siparisi'), 403);
    assert.equal(await oku('al-satinalma', 'satis-siparisi'), 403);
  });

  test('AL-4 geçmiş: anahtar kapalıyken hiçbir satır geçmiş değil; açılınca açıldığı tesis gününden önceki tarihli satır geçmiş', async () => {
    const tumu = async () => (await liste('al-satis', 'tur=satis-siparisi&sayfaBoyu=100')).govde.satirlar;
    assert.ok((await tumu()).every((s) => !s.gecmis));
    await ortam!.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id, guncelleme) VALUES ('logo.satis-siparisi-otomatik-alma', 'true'::jsonb, $1, $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = EXCLUDED.guncelleme`,
      [kisiler.get('al-fiyat'), new Date('2026-11-15T09:00:00Z')]);
    const satirlar = await tumu();
    assert.deepEqual(satirlar.filter((s) => s.gecmis).map((s) => s.logoKayitNo).sort(), Array.from({ length: 14 }, (_x, i) => 1001 + i));
  });

  test('AL-5 (4552) firma: Logo adı içerikten gelir; CORE karşılığı şimdiki bağdan okunur, bağlanınca firma eksiği listeden düşer', async () => {
    await ortam!.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, cari_kodu, cari_adi, durum, nedenler, satirlar, ek, ilk_gorulme, son_deneme)
       VALUES ('satin-alma-siparisi', 1, 1, 5100, 'ORN-5100', '2026-11-20', 'ORN-C-5', NULL, 'salt', $1, '[]'::jsonb, '{"icerik":{"cariAdi":"ORN Logo Adi"}}'::jsonb, now(), now())`,
      [["Tedarikçi CORE'da yok (Logo cari ORN-C-5). CORE'a alın ya da CORE'daki firmayla eşleştirin.", 'ORN diger eksik']]);
    await girisliKisi('al-sa-2', ['satin-alma.oku']);
    const oku = async () => (await liste('al-sa-2', 'tur=satin-alma-siparisi&sayfa=1&sayfaBoyu=25')).govde.satirlar.find((x) => x.logoKayitNo === 5100)!;
    const once = await oku();
    assert.equal(once.firmaAdi, 'ORN Logo Adi');
    assert.equal(once.coreFirma, null);
    assert.equal(once.nedenler.length, 2);
    const firma = (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, logo_cari_kodu) VALUES ('ORN Bagli Tedarik', 'tedarikci', $1, 'orn-c-5') RETURNING id", [yoneticiId]))!.id;
    const sonra = await oku();
    assert.deepEqual(sonra.coreFirma, { id: firma, ad: 'ORN Bagli Tedarik' });
    assert.deepEqual(sonra.nedenler, ['ORN diger eksik']);
  });

  test('AL-6 (4553) satış siparişi içeriği kalem adı taşımaz: adsız kalemde CORE kartının adı, kartı olmayanda boş', async () => {
    await ortam!.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('AL-', 0) ON CONFLICT DO NOTHING");
    await ortam!.sahip.sorgu(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('al-6', 'hammadde', 'AL-', 1, 'aktif', $1, $2, $2)`, [JSON.stringify({ id: 'al-6', com: { ad: 'ORN CORE adi', birim: 'adet' } }), yoneticiId]);
    const kod = (await ortam!.sahip.tek<{ stok_kodu: string }>("SELECT stok_kodu FROM malzeme_katalog_karti WHERE kimlik = 'al-6'"))!.stok_kodu;
    const kalem = (k: string) => ({ kod: k, ad: null, miktar: '1', birim: 'adet', birimFiyat: null, tutar: null, eksik: null });
    await ortam!.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, cari_kodu, cari_adi, durum, nedenler, satirlar, ilk_gorulme, son_deneme)
       VALUES ('satis-siparisi', 1, 1, 6100, 'ORN-6100', '2026-12-01', 'ORN-C-1', 'ORN Firma A', 'salt', '{}', $1::jsonb, now(), now())`,
      [JSON.stringify([kalem(kod), kalem('ORN-YOK-6')])]);
    const s6 = (await liste('al-satis', 'tur=satis-siparisi&sayfa=1&sayfaBoyu=25')).govde.satirlar.find((x) => x.logoKayitNo === 6100)!;
    assert.deepEqual(s6.satirlar.map((k) => k.ad), ['ORN CORE adi', null]);
  });

  test('AL-7 (4552 Risk notu) uzun Logo satır açıklaması listede sınırda kesilir; kısa açıklama ve açıklamasız kalem olduğu gibi', async () => {
    const uzun = 'ç'.repeat(AYNA_ACIKLAMA_EN_COK + 40);
    const kalem = (aciklama?: string) => ({ kod: 'ORN-AC', ad: 'ORN', miktar: '1', birim: 'adet', birimFiyat: null, tutar: null, eksik: null, ...(aciklama === undefined ? {} : { aciklama }) });
    await ortam!.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, cari_kodu, cari_adi, durum, nedenler, satirlar, ilk_gorulme, son_deneme)
       VALUES ('satin-alma-siparisi', 1, 1, 6200, 'ORN-6200', '2026-12-01', NULL, NULL, 'salt', '{}', $1::jsonb, now(), now())`,
      [JSON.stringify([kalem(uzun), kalem('ORN kisa not'), kalem()])]);
    const s7 = (await liste('al-satinalma', 'tur=satin-alma-siparisi&sayfa=1&sayfaBoyu=25')).govde.satirlar.find((x) => x.logoKayitNo === 6200)!;
    const a = s7.satirlar.map((k) => k.aciklama);
    assert.equal([...(a[0] ?? '')].length, AYNA_ACIKLAMA_EN_COK);
    assert.ok(a[0]?.endsWith('…'));
    assert.deepEqual(a.slice(1), ['ORN kisa not', undefined]);
  });
  test('AL-8 (4605) arama ve küme bütün listede: Türkçe harf ve büyük-küçük farksız, % ve _ harf; firma kümesi CORE bağından, kalem kümesi durduran eksikten', async () => {
    const kalem = (ad: string, eksik: string | null) => ({ kod: 'ORN-K8', ad, miktar: '1', birim: 'adet', birimFiyat: null, tutar: null, eksik });
    const ekle8 = (ref: number, cari: string, durum: string, satir: object) => ortam!.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, cari_kodu, cari_adi, durum, nedenler, satirlar, ilk_gorulme, son_deneme)
       VALUES ('satis-teklifi', 1, 1, $1, $2, '2026-12-02', $3, 'ORN Musteri 8', $4, '{"ORN neden"}', $5::jsonb, now(), now())`,
      [ref, `ORN-${String(ref)}`, cari, durum, JSON.stringify([satir])]);
    await ekle8(7101, 'ORN-C-8', 'salt', kalem('ORN Şaft İç', "CORE'da yok"));
    await ekle8(7102, 'ORN-C-9', 'salt', kalem('ORN pim', "CORE'da yok, tanım olur"));
    await ekle8(7103, 'ORN-C-9', 'bekliyor', kalem('ORN %50_indirim', null));
    const oku = async (q: string) => (await liste('al-satis', `tur=satis-teklifi&sayfaBoyu=25${q}`)).govde;
    const sayilar = (g: LogoAynaListesiCevabi) => Object.fromEntries((g.kumeler ?? []).map((k) => [k.deger, k.sayi]));
    // 3000 (AL-1) ORN-C-1 carili, kalemi eşleşmiş; 7102'nin eksiği durdurmaz (tanım olur).
    assert.deepEqual(sayilar(await oku('')), { '': 4, firma: 4, kalem: 1, bekliyor: 1, hata: 0, gecmis: 0 });
    const kalemde = await oku('&kume=kalem');
    assert.deepEqual([kalemde.toplam, kalemde.satirlar.map((x) => x.logoKayitNo)], [1, [7101]]);
    const bekleyen = await oku('&kume=bekliyor');
    assert.deepEqual(bekleyen.satirlar.map((x) => x.logoKayitNo), [7103]);
    // Arama kalem adında, i/ı/I/İ ve büyük-küçük farksız; sayılar aramadan geçenlerden.
    for (const ara of ['şaft iç', 'ŞAFT IÇ', 'orn  şaft']) {
      const r = await oku(`&ara=${encodeURIComponent(ara)}`);
      assert.deepEqual([r.toplam, r.satirlar.map((x) => x.logoKayitNo), sayilar(r)['kalem']], [1, [7101], 1], ara);
    }
    for (const ara of ['%', '_']) assert.deepEqual((await oku(`&ara=${encodeURIComponent(ara)}`)).satirlar.map((x) => x.logoKayitNo), [7103], ara);
    assert.equal((await oku('&ara=orn-c-9')).toplam, 2, 'cari kodu aranır');
    assert.equal((await oku('&ara=musteri%208')).toplam, 3, 'cari adı aranır');
    assert.equal((await oku('&ara=orn-7102&kume=kalem')).toplam, 0, 'arama ve küme birlikte');
    // Cari CORE'da bir firmaya bağlanınca firma kümesinden düşer.
    await ortam!.sahip.sorgu(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, logo_cari_kodu) VALUES ('ORN Bagli Musteri 9', 'musteri', $1, 'orn-c-9')", [yoneticiId]);
    const firmada = await oku('&kume=firma');
    assert.deepEqual([firmada.toplam, firmada.satirlar.map((x) => x.logoKayitNo).sort()], [2, [3000, 7101]]);
    assert.equal((await liste('al-satis', 'tur=satis-teklifi&kume=proje')).durum, 400);
    assert.equal((await liste('al-satis', `tur=satis-teklifi&ara=${'a'.repeat(101)}`)).durum, 400);
  });

  test('AL-9 (4605) geçmiş kümesi senkron anahtarının açıldığı günden önceki fişleri sayar ve süzer', async () => {
    const r = await liste('al-satis', 'tur=satis-siparisi&kume=gecmis&sayfaBoyu=100');
    assert.equal(r.govde.toplam, 14);
    assert.ok(r.govde.satirlar.every((x) => x.gecmis));
    assert.equal(r.govde.kumeler?.find((k) => k.deger === 'hata')?.sayi, 10);
  });

  test('AL-10 (4605) aranan her alan tek başına bulur; alanda ı/I ve çift boşluk katlanır; hata kümesi süzer; firma kümesi cari kodunu büyük harf ve kırpılmış karşılaştırır, carisiz fiş girmez', async () => {
    const ekle10 = (ref: number, cari: string | null, cariAdi: string | null, durum: string, ek: object, nedenler: string[], aciklama: string) => ortam!.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, cari_kodu, cari_adi, durum, nedenler, satirlar, ek, ilk_gorulme, son_deneme)
       VALUES ('satin-alma-siparisi', 1, 1, $1, $2, '2026-12-03', $3, $4, $5, $6, $7::jsonb, $8::jsonb, now(), now())`,
      [ref, `ORN-${String(ref)}`, cari, cariAdi, durum, nedenler,
        JSON.stringify([{ kod: `ORN-K${String(ref)}`, ad: 'ORN', miktar: '1', birim: 'adet', birimFiyat: null, tutar: null, eksik: null, aciklama }]), JSON.stringify(ek)]);
    await ekle10(8101, ' orn-c-10 ', null, 'hata',
      { icerik: { projeKodu: 'ORN-PRJ-81', olusturan: 'ORN.KULLANICI81', cariAdi: 'ORN Icerik Adi 81' } }, ['ORN neden seksenbir'], 'ORN not doksanbir');
    await ekle10(8102, 'ORN-C-11', 'ORN  Kılavuz', 'salt', {}, ['ORN neden'], 'ORN not');
    await ortam!.sahip.sorgu(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, logo_cari_kodu) VALUES ('ORN Bagli Tedarik 10', 'tedarikci', $1, 'ORN-C-10')", [yoneticiId]);
    const oku = async (q: string) => (await liste('al-satinalma', `tur=satin-alma-siparisi&sayfaBoyu=100${q}`)).govde;
    const nolar = async (q: string) => (await oku(q)).satirlar.map((x) => x.logoKayitNo).sort();
    for (const [ara, alan] of [['prj-81', 'proje'], ['kullanici81', 'talep eden'], ['icerik adi 81', 'içerik cari adı'], ['seksenbir', 'neden'], ['doksanbir', 'kalem açıklaması']]) {
      assert.deepEqual(await nolar(`&ara=${encodeURIComponent(ara!)}`), [8101], alan);
    }
    assert.deepEqual(await nolar(`&ara=${encodeURIComponent('orn kilavuz')}`), [8102], 'alanda ı ve çift boşluk');
    const hatada = await oku('&kume=hata');
    assert.deepEqual([hatada.toplam, hatada.satirlar.map((x) => x.logoKayitNo)], [1, [8101]]);
    // 5100 AL-5'te bağlandı; 6200 (AL-7) carisiz; 8101 ' orn-c-10 ' ORN-C-10'a bağlı.
    assert.deepEqual(await nolar('&kume=firma'), [8102]);
  });
});

