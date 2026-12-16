import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { belgeSablonlariCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { DOSYA_PARCASI } from '#paylasilan/sozlesme/dosya.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { belgeSablonuIcerigi } from './belge-eposta/servis.ts';

const PAROLA = 'dogru-parola-1';
const ANAHTAR = Buffer.alloc(32, 7).toString('base64');
interface Cevap<T = unknown> { durum: number; govde: T }

// 4425 E4 belge şablonu uçları (KURGU Testler T9): gerçek PostgreSQL ve gerçek giriş akışı; sabit ek dosya modülünün parçalı
// yüklemesiyle gelir.
describe('belge şablonu uçları (4425 E4; gerçek PostgreSQL)', () => {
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
       VALUES ($1, 'Ad', 'Deneme', $2, $3, $4, $5, $5)`, [`dnm_bsb_${String(++sayac)}`, kisiId, im?.id, eposta, kim('yonetici')]);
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

  const PDF = Buffer.from('%PDF-1.7\nORN genel satinalma sartlari\n%%EOF');
  const ozetOf = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  async function yukle(ad: string, icerik: Buffer): Promise<string> {
    const ozet = ozetOf(icerik);
    const toplam = Math.max(1, Math.ceil(icerik.length / DOSYA_PARCASI));
    for (let sira = 0; sira < toplam; sira++) {
      await tamam(ad, 'POST', `/dosyalar/${ozet}/parca`, { sira, toplam, veri: icerik.subarray(sira * DOSYA_PARCASI, (sira + 1) * DOSYA_PARCASI).toString('base64') });
    }
    return ozet;
  }
  // Tam `bayt` uzunlukta, `tohum`a göre farklı içerikli PDF.
  const pdfUret = (bayt: number, tohum: string): Buffer => {
    const bas = Buffer.from(`%PDF-1.7\n% ORN ${tohum}\n`);
    const son = Buffer.from('\n%%EOF');
    return Buffer.concat([bas, Buffer.alloc(bayt - bas.length - son.length, 0x20), son]);
  };
  const sablonlar = async () => belgeSablonlariCevabi.parse(await tamam('yonetici', 'GET', '/bildirimler/eposta/belge-sablonlari'));
  const siparis = async () => (await sablonlar()).sablonlar.find((x) => x.tur === 'siparis-emri');

  before(async () => {
    Object.assign(process.env, {
      TMIV2_POSTA_SUNUCUSU: '127.0.0.1:9', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'starttls',
      TMIV2_POSTA_HESAP_ANAHTARI: ANAHTAR,
    });
    ortam = await testVeritabaniKur('belge_sablonu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    await ortam.sahip.sorgu("INSERT INTO is_merkezi (kod, ad) VALUES ('TBSB', 'Deneme Merkezi')");
    await personel(kim('yonetici'), 'yonetici@ornek.local');
    await kisiEkle('satinalma', 'satin_alma', 'satinalma@ornek.local');
    await ayar('bildirim.eposta-kipi', 'kurum-ici');
  });
  after(async () => {
    process.env = eskiOrtam;
    await app?.close();
    await ortam?.kaldir();
  });

  test('T9: şablon yazma ve ek uçları e-posta kanalını yöneten işlemi ister; satın almacı 403', async () => {
    const ozet = await yukle('satinalma', PDF);
    assert.equal((await istek('satinalma', 'POST', '/bildirimler/eposta/belge-sablonlari/siparis-emri/degistir', { konu: 'x', metin: 'y', cc: [], surum: null })).durum, 403);
    assert.equal((await istek('satinalma', 'POST', '/bildirimler/eposta/belge-sablonlari/siparis-emri/ekler/ekle', { ozet, ad: 'a.pdf' })).durum, 403);
    assert.equal((await istek('satinalma', 'POST', `/bildirimler/eposta/belge-sablonlari/siparis-emri/ekler/${ozet}/sil`)).durum, 403);
    assert.equal((await istek('yonetici', 'POST', '/bildirimler/eposta/belge-sablonlari/bilinmeyen-belge/degistir', { konu: 'x', metin: 'y', cc: [], surum: null })).durum, 400);
  });

  test('BEP-01: kayıtlı şablon varsayılanın yerine geçer; bilinmeyen yer tutucu yazıldığı gibi kalır; sürüm koşullu yazım', async () => {
    const yol = '/bildirimler/eposta/belge-sablonlari/siparis-emri/degistir';
    const g = { konu: 'ORN Sipariş - {sipariş no}', metin: 'Sayın {tedarikçi}, {bilinmeyen} alan.', cc: ['Mudur@Ornek.Local'], surum: null };
    const c = belgeSablonlariCevabi.parse(await tamam('yonetici', 'POST', yol, g));
    const s = c.sablonlar.find((x) => x.tur === 'siparis-emri');
    assert.deepEqual(s && [s.konu, s.metin, s.cc, s.surum], ['ORN Sipariş - {sipariş no}', 'Sayın {tedarikçi}, {bilinmeyen} alan.', ['mudur@ornek.local'], 1]);
    assert.equal(c.sablonlar.find((x) => x.tur === 'teklif-talebi')?.surum, null);
    assert.equal((await istek('yonetici', 'POST', yol, g)).durum, 409);
    assert.equal((await siparis())?.surum, 1);
    assert.equal((await tamam<{ sablonlar: { tur: string; surum: number | null }[] }>('yonetici', 'POST', yol, { ...g, konu: 'ORN 2', surum: 1 })).sablonlar.find((x) => x.tur === 'siparis-emri')?.surum, 2);
    assert.equal((await istek('yonetici', 'POST', yol, { ...g, surum: 1 })).durum, 409);
    assert.equal((await siparis())?.konu, 'ORN 2');
    const icerik = await o().vt.tx((db) => belgeSablonuIcerigi(db, 'siparis-emri'));
    assert.deepEqual([icerik.konu, icerik.cc], ['ORN 2', ['mudur@ornek.local']]);
  });

  test('BEP-09: varsayılan CC yalnız şirket alan adı; konuda satır sonu reddedilir; şablon değişmez', async () => {
    const yol = '/bildirimler/eposta/belge-sablonlari/siparis-emri/degistir';
    const r = await istek<{ mesaj: string }>('yonetici', 'POST', yol, { konu: 'ORN 3', metin: 'm', cc: ['teklif@orn-tedarikci.example'], surum: 2 });
    assert.equal(r.durum, 400);
    assert.match(r.govde.mesaj, /yalnız şirket adresleri/);
    assert.equal((await istek('yonetici', 'POST', yol, { konu: 'ORN\r\nBcc: x@orn.example', metin: 'm', cc: [], surum: 2 })).durum, 400);
    assert.equal((await siparis())?.konu, 'ORN 2');
  });

  test('BEP-09: sabit ek yüklenen içerikle bağlanır, gönderime içeriğiyle gelir; tür dışı dosya bağlanmaz; silinir, ikinci silme 404', async () => {
    const ozet = await yukle('yonetici', PDF);
    const c = belgeSablonlariCevabi.parse(await tamam('yonetici', 'POST', '/bildirimler/eposta/belge-sablonlari/siparis-emri/ekler/ekle', { ozet, ad: 'ORN Genel Şartlar.pdf' }));
    assert.deepEqual(c.sablonlar.find((x) => x.tur === 'siparis-emri')?.ekler, [{ ozet, ad: 'ORN Genel Şartlar.pdf', boyut: PDF.length }]);
    const icerik = await o().vt.tx((db) => belgeSablonuIcerigi(db, 'siparis-emri'));
    assert.deepEqual(icerik.ekler.map((e) => [e.ad, e.icerik.equals(PDF)]), [['ORN Genel Şartlar.pdf', true]]);
    const duz = await yukle('yonetici', Buffer.from('ORN duz metin dosyasi'));
    assert.equal((await istek('yonetici', 'POST', '/bildirimler/eposta/belge-sablonlari/siparis-emri/ekler/ekle', { ozet: duz, ad: 'not.txt' })).durum, 400);
    const yok = ozetOf(Buffer.from('ORN yuklenmemis'));
    assert.equal((await istek('yonetici', 'POST', '/bildirimler/eposta/belge-sablonlari/siparis-emri/ekler/ekle', { ozet: yok, ad: 'x.pdf' })).durum, 400);
    assert.equal((await siparis())?.ekler.length, 1);
    await tamam('yonetici', 'POST', `/bildirimler/eposta/belge-sablonlari/siparis-emri/ekler/${ozet}/sil`);
    assert.equal((await siparis())?.ekler.length, 0);
    assert.equal((await istek('yonetici', 'POST', `/bildirimler/eposta/belge-sablonlari/siparis-emri/ekler/${ozet}/sil`)).durum, 404);
  });
  test('BEP-09: sabit ek sınırları: adında satır sonu 400; en çok 5 dosya; toplam tam 10 MB kabul, 1 bayt fazlası 400', async () => {
    const yol = '/bildirimler/eposta/belge-sablonlari/teklif-talebi/ekler';
    const ekle = (ozet: string, ad: string) => istek('yonetici', 'POST', `${yol}/ekle`, { ozet, ad });
    const sil = (ozet: string) => tamam('yonetici', 'POST', `${yol}/${ozet}/sil`);
    const ekler = async () => (await sablonlar()).sablonlar.find((x) => x.tur === 'teklif-talebi')?.ekler ?? [];
    assert.equal((await ekle(await yukle('yonetici', pdfUret(64, 'ad')), 'ORN\r\nBcc.pdf')).durum, 400);
    const bes: string[] = [];
    for (let i = 0; i < 5; i++) {
      const o = await yukle('yonetici', pdfUret(64, `sayi-${String(i)}`));
      assert.equal((await ekle(o, `ORN ek ${String(i)}.pdf`)).durum, 200);
      bes.push(o);
    }
    assert.equal((await ekle(await yukle('yonetici', pdfUret(64, 'sayi-5')), 'ORN ek 5.pdf')).durum, 400);
    assert.equal((await ekler()).length, 5);
    for (const o of bes) await sil(o);
    const MB = 1024 * 1024;
    const a = await yukle('yonetici', pdfUret(6 * MB, 'boyut-a'));
    const b = await yukle('yonetici', pdfUret(4 * MB, 'boyut-b'));
    assert.equal((await ekle(a, 'ORN 6 MB.pdf')).durum, 200);
    assert.equal((await ekle(b, 'ORN 4 MB.pdf')).durum, 200);
    assert.equal((await ekler()).reduce((t, e) => t + e.boyut, 0), 10 * MB);
    await sil(b);
    const c = await yukle('yonetici', pdfUret(4 * MB + 1, 'boyut-c'));
    assert.equal((await ekle(c, 'ORN 4 MB fazlasi.pdf')).durum, 400);
    assert.deepEqual((await ekler()).map((e) => e.ozet), [a]);
    await sil(a);
  });
});
