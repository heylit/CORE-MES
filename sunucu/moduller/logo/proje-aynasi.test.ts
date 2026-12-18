import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoProjeAynaCevabi } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4611: Projeler > "Logo'da eksik". Logo proje aynası CORE karşılığıyla: bağlı (giden kutusu), aynı kodlu, eksik, pasif. Veri uydurmadır (ORN-).
describe('Logo proje aynası (4611, gerçek PostgreSQL)', () => {
  const PAROLA = 'dogru-parola-1';
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerez = new Map<string, string>();
  let yoneticiId = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const kod = `gecici_pa_${kullaniciAdi.replace(/-/g, '_')}`;
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [kod]);
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    await vt().tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: `ORN Kisi ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, kisi, rol.id);
      await rolAl(db, yoneticiId, kisi, yoneticiRolu.id);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  const liste = async (kim: string, sorgu = '') => {
    const c = await app.inject({ method: 'GET', url: `/api/logo/proje-ayna?${sorgu.includes('sayfaBoyu=') ? '' : 'sayfaBoyu=100'}${sorgu}`, headers: { cookie: cerez.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: c.json<LogoProjeAynaCevabi>() };
  };
  const nolar = (g: LogoProjeAynaCevabi) => g.satirlar.map((r) => r.logoKayitNo);
  const sayilar = (g: LogoProjeAynaCevabi) => Object.fromEntries(g.kumeler.map((k) => [k.deger, k.sayi]));
  const projeAc = async (kod: string, ad: string) =>
    (await ortam!.sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ($1, $2, $3) RETURNING id', [kod, ad, yoneticiId]))!.id;
  const logo = (ref: number, kod: string, ad: string, aktif: boolean) => ortam!.sahip.sorgu(
    'INSERT INTO logo_proje (logical_ref, kod, ad, aktif, logo_degisme, son_okuma) VALUES ($1, $2, $3, $4, now(), now())', [ref, kod, ad, aktif]);
  let bagli = 0;
  let ayni = 0;

  before(async () => {
    ortam = await testVeritabaniKur('logoprojeayna');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'pa-yonetici', parola: PAROLA }));
    await girisliKisi('pa-oku', ['projeler.oku']);
    await girisliKisi('pa-bos', ['sayfa.malzemeler']);
    await logo(101, 'ORN-P-1', 'ORN Proje Bir', true);
    await logo(102, ' orn-p-2 ', 'ORN Kılavuz  Projesi', true);
    await logo(103, 'ORN-P-3', 'ORN Proje Uc', false);
    await logo(104, 'ORN-P-4', 'ORN Pasif', false);
    await logo(105, 'ORN-P-0', 'ORN Proje Sifir', true);
    ayni = await projeAc('ORN-P-2', 'ORN CORE Iki');
    bagli = await projeAc('ORN-X-3', 'ORN CORE Bagli');
    // 103 Logo'da pasif ama CORE projesine bağlı; bağ (giden kutusu) aynı koddan ve pasiften önce gelir.
    await ortam.sahip.sorgu(
      "INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, logo_kayit_no) VALUES ('proje', $1, now(), 'gonderildi', '103')", [bagli]);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('PA-1 kümeler: bağlı (pasif olsa da) core, aynı kodlu (kırpılmış, büyük harf) bagla, kullanımdaki bağsız eksik, kullanımda olmayan pasif; sıra küme sonra kod', async () => {
    const r = await liste('pa-oku');
    assert.equal(r.durum, 200);
    assert.deepEqual(nolar(r.govde), [105, 101, 102, 103, 104]);
    assert.deepEqual(r.govde.satirlar.map((x) => x.kume), ['eksik', 'eksik', 'bagla', 'core', 'pasif']);
    assert.deepEqual(sayilar(r.govde), { '': 5, eksik: 2, bagla: 1, core: 1, pasif: 1 });
    const s102 = r.govde.satirlar.find((x) => x.logoKayitNo === 102)!;
    assert.deepEqual([s102.bagla, s102.core], [{ projeId: ayni, kod: 'ORN-P-2', ad: 'ORN CORE Iki' }, null]);
    assert.deepEqual(r.govde.satirlar.find((x) => x.logoKayitNo === 103)!.core, { projeId: bagli, kod: 'ORN-X-3', ad: 'ORN CORE Bagli' });
    assert.equal(r.govde.acik, false);
  });

  test('PA-2 küme süzgeci, arama (kod ve ad; büyük-küçük, ı/I, boşluk farksız; CORE karşılığının kodu) ve sayfa', async () => {
    const eksik = await liste('pa-oku', '&kume=eksik');
    assert.deepEqual([eksik.govde.toplam, nolar(eksik.govde)], [2, [105, 101]]);
    assert.deepEqual(nolar((await liste('pa-oku', '&kume=core')).govde), [103]);
    assert.deepEqual(nolar((await liste('pa-oku', '&kume=pasif')).govde), [104]);
    assert.deepEqual(nolar((await liste('pa-oku', '&kume=bagla')).govde), [102]);
    const ara = async (m: string) => (await liste('pa-oku', `&ara=${encodeURIComponent(m)}`)).govde;
    assert.deepEqual(nolar(await ara('kilavuz projesi')), [102], 'adda ı ve çift boşluk');
    assert.deepEqual(nolar(await ara('ORN-P-1')), [101], 'kod');
    assert.deepEqual(nolar(await ara('orn-x-3')), [103], 'CORE karşılığının kodu');
    const birlikte = await ara('proje');
    assert.deepEqual(sayilar(birlikte), { '': 4, eksik: 2, bagla: 1, core: 1, pasif: 0 });
    const s2 = await liste('pa-oku', '&sayfa=2&sayfaBoyu=2');
    assert.deepEqual([s2.govde.toplam, s2.govde.sayfa, nolar(s2.govde)], [5, 2, [102, 103]]);
  });

  test('PA-3 okuma anahtarı açıkken acik, proje okuması yapılmışsa son okuma zamanı', async () => {
    await ortam!.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id, guncelleme) VALUES ('logo.sozluk-okumasi', 'true'::jsonb, $1, now())
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [yoneticiId]);
    await ortam!.sahip.sorgu("INSERT INTO logo_secim_listesi_okuma (liste, son_okuma, sayi) VALUES ('proje', '2026-12-18T08:00:00Z', 5)");
    const r = await liste('pa-oku');
    assert.equal(r.govde.acik, true);
    assert.equal(Date.parse(r.govde.sonOkuma!), Date.parse('2026-12-18T08:00:00Z'));
  });

  test('PA-5 bağ kaynağı: elle bağ (zaten-vardi) bağlı; başarısız gönderim bağ sayılmaz', async () => {
    await logo(106, 'ORN-P-6', 'ORN Elle Bagli', true);
    await logo(107, 'ORN-P-7', 'ORN Reddedilen', true);
    const elle = await projeAc('ORN-Y-6', 'ORN CORE Elle');
    const red = await projeAc('ORN-Y-7', 'ORN CORE Red');
    await ortam!.sahip.sorgu(
      "INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, logo_kayit_no) VALUES ('proje', $1, now(), 'zaten-vardi', '106')", [elle]);
    // Başarısız gönderimde Logo kayıt no tutulmaz (logo_giden_butun); son sonuç hata kalır, proje bağsız görünür.
    await ortam!.sahip.sorgu(
      "INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, son_hata) VALUES ('proje', $1, now(), 'reddedildi', 'ORN hata')", [red]);
    const r = (await liste('pa-oku')).govde;
    const s = (no: number) => r.satirlar.find((x) => x.logoKayitNo === no)!;
    assert.deepEqual([s(106).kume, s(106).core], ['core', { projeId: elle, kod: 'ORN-Y-6', ad: 'ORN CORE Elle' }]);
    assert.deepEqual([s(107).kume, s(107).core], ['eksik', null]);
  });

  test('PA-4 yetki: projeyi göremeyen 403; geçersiz küme ve uzun arama 400', async () => {
    assert.equal((await liste('pa-bos')).durum, 403);
    assert.equal((await liste('pa-oku', '&kume=hata')).durum, 400);
    assert.equal((await liste('pa-oku', `&ara=${'a'.repeat(101)}`)).durum, 400);
  });
});
