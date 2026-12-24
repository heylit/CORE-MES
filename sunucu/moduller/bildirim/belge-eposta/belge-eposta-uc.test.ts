import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { belgeSablonlariCevabi, postaHesabimCevabi, postaHesaplariCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
const ANAHTAR = Buffer.alloc(32, 7).toString('base64');
interface Cevap<T = unknown> { durum: number; govde: T }

// Belge e-postası (4425) uçları: gerçek PostgreSQL ve gerçek giriş akışı. Posta sunucusu bu dilimde bağlanmaz (adres 127.0.0.1, kapalı kapı).
describe('belge e-postası uçları (4425; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sayac = 0;
  const eskiOrtam = { ...process.env };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): number => {
    const id = kisiler.get(ad);
    if (id === undefined) throw new Error(`kişi yok: ${ad}`);
    return id;
  };
  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '' }, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function tamam<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek<T>(ad, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde;
  }
  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function personel(kisiId: number, eposta: string | null): Promise<void> {
    const im = await o().sahip.tek<{ id: number }>('SELECT id FROM is_merkezi ORDER BY id LIMIT 1');
    await o().sahip.sorgu(
      `INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, is_merkezi_id, eposta, olusturan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'Ad', 'Deneme', $2, $3, $4, $5, $5)`, [`dnm_bep_${String(++sayac)}`, kisiId, im?.id, eposta, kim('yonetici')]);
  }
  async function kisiEkle(kullaniciAdi: string, rolKodu: string, eposta: string | null): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, kim('yonetici'), yeni, rol?.id ?? 0);
      await rolAl(db, kim('yonetici'), yeni, yoneticiRolu?.id ?? 0);
      return yeni;
    });
    kisiler.set(kullaniciAdi, id);
    await personel(id, eposta);
    await giris(kullaniciAdi);
  }
  const ayar = (anahtar: string, deger: unknown): Promise<unknown> => tamam('yonetici', 'POST', `/ayarlar/${anahtar}/degistir`, { deger });

  before(async () => {
    Object.assign(process.env, {
      TMIV2_POSTA_SUNUCUSU: '127.0.0.1:9', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok',
      TMIV2_POSTA_HESAP_ANAHTARI: ANAHTAR,
    });
    ortam = await testVeritabaniKur('belge_eposta');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    await ortam.sahip.sorgu("INSERT INTO is_merkezi (kod, ad) VALUES ('TBEP', 'Deneme Merkezi')");
    await personel(kim('yonetici'), 'yonetici@ornek.local');
    await kisiEkle('satinalma', 'satin_alma', 'satinalma@ornek.local');
    await kisiEkle('adressiz', 'satin_alma', null);
    await kisiEkle('bakimci', 'bakim', 'bakimci@ornek.local');
    await kisiEkle('mudur', 'mudur', 'mudur@ornek.local');
    await ayar('bildirim.eposta-kipi', 'kurum-ici');
  });
  after(async () => {
    process.env = eskiOrtam;
    await app?.close();
    await ortam?.kaldir();
  });

  test('BEP-02: hesabım adresi İK\'dan okur; hesap yokken kayıtlı değil, özellik kapalıyken nedeni yazılır', async () => {
    const h = postaHesabimCevabi.parse(await tamam('satinalma', 'GET', '/bildirimler/posta-hesabim'));
    assert.equal(h.adres, 'satinalma@ornek.local');
    assert.equal(h.kayitli, false);
    assert.equal(h.ozellik.acik, false);
    assert.match(h.ozellik.neden ?? '', /kapalı/);
    await ayar('bildirim.belge-epostasi', true);
    assert.deepEqual(postaHesabimCevabi.parse(await tamam('satinalma', 'GET', '/bildirimler/posta-hesabim')).ozellik, { acik: true, neden: null });
    assert.equal(postaHesabimCevabi.parse(await tamam('adressiz', 'GET', '/bildirimler/posta-hesabim')).adres, null);
    assert.equal((await istek('bakimci', 'GET', '/bildirimler/posta-hesabim')).durum, 403);
    // Hesap belge gönderen içindir: satın almayı yalnız okuyan müdür satışta yazdığı için (satış teklifi; 4519 a) hesabını görür.
    assert.equal((await istek('mudur', 'GET', '/bildirimler/posta-hesabim')).durum, 200);
    await ayar('bildirim.belge-epostasi', false);
  });

  test('BEP-02: anahtar ortamda yoksa ayar açık olsa da özellik kapalıdır', async () => {
    await ayar('bildirim.belge-epostasi', true);
    delete process.env['TMIV2_POSTA_HESAP_ANAHTARI'];
    try {
      const h = postaHesabimCevabi.parse(await tamam('satinalma', 'GET', '/bildirimler/posta-hesabim'));
      assert.equal(h.ozellik.acik, false);
      assert.equal(h.ozellik.neden, 'Posta hesabı şifreleme anahtarı sunucuda tanımlı değil; bilgi işlem tanımlar.');
    } finally {
      process.env['TMIV2_POSTA_HESAP_ANAHTARI'] = ANAHTAR;
      await ayar('bildirim.belge-epostasi', false);
    }
  });

  test('hesap listesi ve belge şablonları e-posta kanalını yöneten işlemi ister; satın almacı göremez', async () => {
    assert.equal((await istek('satinalma', 'GET', '/bildirimler/eposta/hesaplar')).durum, 403);
    assert.equal((await istek('satinalma', 'GET', '/bildirimler/eposta/belge-sablonlari')).durum, 403);
    const l = postaHesaplariCevabi.parse(await tamam('yonetici', 'GET', '/bildirimler/eposta/hesaplar'));
    const s = l.hesaplar.find((h) => h.kisiId === kim('satinalma'));
    assert.deepEqual(s && { adres: s.adres, kayitli: s.kayitli, sonGonderim: s.sonGonderim }, { adres: 'satinalma@ornek.local', kayitli: false, sonGonderim: null });
  });

  test('hesap listesinde son hata yalnız son sonuç gönderilemedi iken görünür; parola alanı yok', async () => {
    const k = kim('satinalma');
    await o().sahip.sorgu(
      `INSERT INTO bildirim_posta_hesabi (kisi_id, sifreli, iv, etiket, kaydeden_kisi_id, son_deneme, son_sonuc, son_hata)
       VALUES ($1, $2, $3, $4, $1, now(), 'gonderildi', 'ORN eski hata')`, [k, Buffer.from([1]), Buffer.alloc(12), Buffer.alloc(16)]);
    try {
      const satir = async () => postaHesaplariCevabi.parse(await tamam('yonetici', 'GET', '/bildirimler/eposta/hesaplar')).hesaplar.find((h) => h.kisiId === k);
      const gitti = await satir();
      assert.deepEqual(gitti && { kayitli: gitti.kayitli, sonHata: gitti.sonHata }, { kayitli: true, sonHata: null });
      await o().sahip.sorgu("UPDATE bildirim_posta_hesabi SET son_sonuc = 'gonderilemedi' WHERE kisi_id = $1", [k]);
      assert.equal((await satir())?.sonHata, 'ORN eski hata');
      assert.equal(Object.keys(gitti ?? {}).some((a) => /parola|sifre/i.test(a)), false);
    } finally {
      await o().sahip.sorgu('DELETE FROM bildirim_posta_hesabi WHERE kisi_id = $1', [k]);
    }
  });

  test('BEP-01: şablon satırı yokken kod varsayılanı döner; yer tutucular yazıldığı gibidir', async () => {
    const c = belgeSablonlariCevabi.parse(await tamam('yonetici', 'GET', '/bildirimler/eposta/belge-sablonlari'));
    assert.deepEqual(c.sablonlar.map((s) => [s.tur, s.surum, s.ekler.length]), [['teklif-talebi', null, 0], ['siparis-emri', null, 0], ['satis-teklifi', null, 0]]);
    assert.match(c.sablonlar[0]?.konu ?? '', /\{RFQ no\}/);
    assert.deepEqual(c.alanAdlari, ['ornek.local']);
  });

  test('göç: kısa iv ve bütünlüğü bozuk gönderim satırı reddedilir, geçerli satır kabul edilir', async () => {
    const k = kim('satinalma');
    await assert.rejects(o().sahip.sorgu(
      "INSERT INTO bildirim_posta_hesabi (kisi_id, sifreli, iv, etiket, kaydeden_kisi_id) VALUES ($1, '\\x01', '\\x01', $2, $1)", [k, Buffer.alloc(16)]),
    /bildirim_posta_hesabi_iv_gecerli/);
    await o().sahip.sorgu('INSERT INTO bildirim_posta_hesabi (kisi_id, sifreli, iv, etiket, kaydeden_kisi_id) VALUES ($1, $2, $3, $4, $1)',
      [k, Buffer.from([1]), Buffer.alloc(12), Buffer.alloc(16)]);
    await o().sahip.sorgu('DELETE FROM bildirim_posta_hesabi WHERE kisi_id = $1', [k]);
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO bildirim_belge_gonderimi (kisi_id, belge_turu, belge_kaydi, belge_no, firma_id, firma_adi, kime, durum)
       VALUES ($1, 'teklif-talebi', 'k1', 'ORN-RFQ-1', 1, 'ORN Firma', 'orn@ornek.local', 'gonderildi')`, [k]), /bildirim_belge_gonderimi_sonuc_butun/);
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO bildirim_belge_gonderimi (kisi_id, belge_turu, belge_kaydi, belge_no, firma_id, firma_adi, kime)
       VALUES ($1, 'bilinmeyen-belge', 'k1', 'ORN-RFQ-1', 1, 'ORN Firma', 'orn@ornek.local')`, [k]), /bildirim_belge_gonderimi_tur_gecerli/);
  });
});
