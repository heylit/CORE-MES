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
});
