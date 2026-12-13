import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { belgeEpostaTuru, belgeEpostasiKuyrugaAl, belgeGonderimGecmisi, type BelgeGonderimIstegi } from './belge-eposta/gonderim.ts';
import type { Hat, PostaAyari } from './posta.ts';

const PAROLA = 'dogru-parola-1';
const ANAHTAR = Buffer.alloc(32, 7).toString('base64');
interface Cevap<T = unknown> { durum: number; govde: T }

// 4425 E3 belge e-postası kuyruğu (KURGU Testler T1-T3, T7, Risk k4): gerçek PostgreSQL; posta sunucusu bellekte sahte hat, bağlantı
// adresi ortamdaki 127.0.0.1. Kime firma kartındaki dış adres (çağıran modül çözer), CC şirket adresi.
describe('belge e-postası kuyruğu ve defteri (4425 E3; gerçek PostgreSQL)', () => {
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
       VALUES ($1, 'Ad', 'Deneme', $2, $3, $4, $5, $5)`, [`dnm_bek_${String(++sayac)}`, kisiId, im?.id, eposta, kim('yonetici')]);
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

  const GUNLUK = { uyar: () => undefined, hata: () => undefined };
  const PDF = Buffer.from('%PDF-1.7\nORN teklif talep formu\n%%EOF');
  const KIME = 'teklif@orn-tedarikci.example';
  const istekKur = (ek: Partial<BelgeGonderimIstegi> = {}): BelgeGonderimIstegi => ({
    kisiId: kim('satinalma'), belgeTuru: 'teklif-talebi', belgeKaydi: 'talep:1', belgeNo: 'ORN-RFQ-1', belgeSurumu: 3, pdfOzeti: 'a'.repeat(64),
    firmaId: 7, firmaAdi: 'ORN Tedarikçi', kime: KIME, cc: ['mudur@ornek.local', KIME.toUpperCase()], konu: 'Teklif Talebi - ORN-RFQ-1',
    metin: 'Sayın ORN Tedarikçi,\nEkteki formu iletiriz.', ekler: [{ ad: 'Teklif Talep Formu ORN-RFQ-1.pdf', icerik: PDF, kaynak: 'belge' }], ...ek,
  });
  const kuyrugaAl = (ek: Partial<BelgeGonderimIstegi> = {}) => o().vt.tx((db) => belgeEpostasiKuyrugaAl(db, istekKur(ek)));

  // Bellekte sahte posta hattı. `kip`: 'tamam' gönderir, 'kopuk' bağlantı hatası (geçici), 'kimlik' AUTH'ta 535 (kalıcı).
  function hat(kip: 'tamam' | 'kopuk' | 'kimlik') {
    const acilan: PostaAyari[] = [];
    const komutlar: string[] = [];
    return {
      acilan, komutlar,
      ac: (a: PostaAyari): Promise<Hat> => {
        acilan.push(a);
        if (kip === 'kopuk') return Promise.reject(new Error('ECONNREFUSED'));
        let sifreli = false;
        const cevap: { kod: number; satirlar: string[] }[] = [{ kod: 220, satirlar: ['x'] }];
        return Promise.resolve({
          yaz: (s: string) => {
            komutlar.push(s);
            const k = s.split(/[ :]/)[0]?.toUpperCase() ?? '';
            if (k === 'EHLO') cevap.push({ kod: 250, satirlar: sifreli ? ['x', 'AUTH PLAIN'] : ['x', 'STARTTLS'] });
            else if (k === 'STARTTLS') cevap.push({ kod: 220, satirlar: ['x'] });
            else if (k === 'AUTH') cevap.push(kip === 'kimlik' ? { kod: 535, satirlar: ['red'] } : { kod: 235, satirlar: ['x'] });
            else if (k === 'DATA') cevap.push({ kod: 354, satirlar: ['x'] });
            else if (k !== 'QUIT') cevap.push({ kod: 250, satirlar: ['x'] });
          },
          oku: () => Promise.resolve(cevap.shift() ?? { kod: 421, satirlar: [] }),
          tlsYukselt: () => { sifreli = true; return Promise.resolve(); },
          kapat: () => undefined,
        });
      },
    };
  }
  const satir = (id: number) => o().sahip.tek<{ durum: string; deneme: number; neden: string | null; ekler: unknown; cc: string[]; kime: string; icerik: number; ek: number }>(
    `SELECT durum, deneme, neden, ekler, cc, kime, (SELECT count(*)::int FROM bildirim_belge_gonderim_icerigi WHERE gonderim_id = g.id) AS icerik,
            (SELECT count(*)::int FROM bildirim_belge_gonderim_eki WHERE gonderim_id = g.id) AS ek FROM bildirim_belge_gonderimi g WHERE id = $1`, [id]);
  const hemen = () => o().sahip.sorgu("UPDATE bildirim_belge_gonderimi SET zamani = now() WHERE durum = 'bekliyor'");
  const tur = async (h: ReturnType<typeof hat>) => { await hemen(); return belgeEpostaTuru(o().vt, GUNLUK, h.ac); };

  before(async () => {
    Object.assign(process.env, {
      TMIV2_POSTA_SUNUCUSU: '127.0.0.1:2525', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'starttls',
      TMIV2_POSTA_HESAP_ANAHTARI: ANAHTAR,
    });
    ortam = await testVeritabaniKur('belge_kuyruk');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    await ortam.sahip.sorgu("INSERT INTO is_merkezi (kod, ad) VALUES ('TBEK', 'Deneme Merkezi')");
    await personel(kim('yonetici'), 'yonetici@ornek.local');
    await kisiEkle('satinalma', 'satin_alma', 'satinalma@ornek.local');
    await kisiEkle('satinalma2', 'satin_alma', 'satinalma2@ornek.local');
    await ayar('bildirim.eposta-kipi', 'kurum-ici');
    await tamam('satinalma', 'POST', '/bildirimler/posta-hesabim/kaydet', { parola: 'ORN-kisi-parolasi-1' });
    await tamam('satinalma2', 'POST', '/bildirimler/posta-hesabim/kaydet', { parola: 'ORN-kisi-parolasi-2' });
  });
  after(async () => {
    process.env = eskiOrtam;
    await app?.close();
    await ortam?.kaldir();
  });

  test('BEP-08: özellik kapalıyken kuyruğa alınmaz (409) ve iş beklemede görünür, bağlantı açılmaz', async () => {
    await assert.rejects(kuyrugaAl(), /Belge e-postası kapalı/);
    const h = hat('tamam');
    const r = await belgeEpostaTuru(o().vt, GUNLUK, h.ac);
    assert.ok('durum' in r);
    assert.equal(h.acilan.length, 0);
    await ayar('bildirim.belge-epostasi', true);
  });

  test('BEP-08: kişinin hesabıyla gider; bağlantı ortamdaki sunucuya; Kime ve CC ayrı alıcı; defterde ad ve boyut var, içerik silinir', async () => {
    const { id } = await kuyrugaAl();
    const once = await satir(id);
    assert.deepEqual([once?.durum, once?.icerik, once?.ek, once?.cc], ['bekliyor', 1, 1, ['mudur@ornek.local']]);
    const h = hat('tamam');
    assert.deepEqual(await tur(h), { gonderilen: 1, hata: 0, ertelenen: 0 });
    assert.deepEqual(h.acilan.map((a) => [a.sunucu, a.kapi, a.gonderen, a.kimlik?.kullanici]), [['127.0.0.1', 2525, 'satinalma@ornek.local', 'satinalma@ornek.local']]);
    assert.deepEqual(h.komutlar.filter((k) => k.startsWith('RCPT') || k.startsWith('MAIL')), ['MAIL FROM:<satinalma@ornek.local>', `RCPT TO:<${KIME}>`, 'RCPT TO:<mudur@ornek.local>']);
    const veri = h.komutlar.find((k) => k.includes('multipart/mixed')) ?? '';
    assert.match(veri, /^To: \S+ <teklif@orn-tedarikci\.example>$/m);
    assert.match(veri, /^Cc: <mudur@ornek\.local>$/m);
    assert.match(veri, /filename="Teklif Talep Formu ORN-RFQ-1.pdf"/);
    const s = await satir(id);
    assert.deepEqual([s?.durum, s?.deneme, s?.neden, s?.icerik, s?.ek], ['gonderildi', 1, null, 0, 0]);
    assert.deepEqual(s?.ekler, [{ ad: 'Teklif Talep Formu ORN-RFQ-1.pdf', mime: 'application/pdf', boyut: PDF.length, kaynak: 'belge' }]);
    assert.equal(JSON.stringify(s).includes('Ekteki formu'), false);
    const g = await o().vt.tx((db) => belgeGonderimGecmisi(db, 'teklif-talebi', 'talep:1'));
    assert.deepEqual(g.map((x) => [x.kisi, x.firma, x.kime, x.durum, x.ekler.length]), [['Deneme satinalma', 'ORN Tedarikçi', KIME, 'gonderildi', 1]]);
  });

  test('BEP-05, BEP-06, BEP-07: CC dış adres, başlıkta satır sonu, desteklenmeyen tür ve 20 MB aşımı reddedilir; hesabı olmayan gönderemez', async () => {
    await assert.rejects(kuyrugaAl({ cc: ['baska@orn-baska.example'] }), /CC yalnız/);
    await assert.rejects(kuyrugaAl({ konu: 'Teklif\r\nBcc: x@orn.example' }), /Konu bir satır/);
    await assert.rejects(kuyrugaAl({ kime: `${KIME}\r\nRCPT TO:<x@orn.example>` }), /Firma kartındaki e-posta adresi geçersiz/);
    await assert.rejects(kuyrugaAl({ cc: ['mudur@ornek.local\nx'] }), /CC adreslerinden biri geçersiz/);
    await assert.rejects(kuyrugaAl({ ekler: [{ ad: 'a.pdf\r\nX: y', icerik: PDF, kaynak: 'yuklenen' }] }), /Ek adı bir satır/);
    await assert.rejects(kuyrugaAl({ ekler: [{ ad: 'program.pdf', icerik: Buffer.from('MZ\x90ORN'), kaynak: 'yuklenen' }] }), /tür içerikten denetlenir/);
    const buyuk = Buffer.alloc(20 * 1024 * 1024 + 1 - PDF.length, 0x20);
    await assert.rejects(kuyrugaAl({ ekler: [{ ad: 'a.pdf', icerik: PDF, kaynak: 'belge' }, { ad: 'b.pdf', icerik: Buffer.concat([PDF.subarray(0, 8), buyuk]), kaynak: 'yuklenen' }] }), /20 MB/);
    await assert.rejects(kuyrugaAl({ kisiId: kim('yonetici') }), /parolanızı girin/);
  });

  test('BEP-08: geçici hata 3 denemeye dek ertelenir, sonra son hata; içerik silinir, neden adres ve parola taşımaz', async () => {
    const { id } = await kuyrugaAl({ belgeKaydi: 'talep:2' });
    const h = hat('kopuk');
    assert.deepEqual(await tur(h), { gonderilen: 0, hata: 0, ertelenen: 1 });
    assert.deepEqual([(await satir(id))?.durum, (await satir(id))?.deneme], ['bekliyor', 1]);
    await tur(h);
    assert.deepEqual(await tur(h), { gonderilen: 0, hata: 1, ertelenen: 0 });
    const s = await satir(id);
    assert.deepEqual([s?.durum, s?.deneme, s?.neden, s?.icerik, s?.ek], ['gonderilemedi', 3, 'Sunucuya bağlanılamadı', 0, 0]);
  });

  test('BEP-08: kalıcı hata (kimlik reddi) hemen son hatadır ve kişinin hesabına yazılır; parola hiçbir metinde yok', async () => {
    const { id } = await kuyrugaAl({ belgeKaydi: 'talep:3' });
    assert.deepEqual(await tur(hat('kimlik')), { gonderilen: 0, hata: 1, ertelenen: 0 });
    const s = await satir(id);
    assert.deepEqual([s?.durum, s?.deneme, s?.neden], ['gonderilemedi', 1, 'Sunucu kullanıcı adı ve parolayı reddetti (535)']);
    const hs = await o().sahip.tek<{ sonSonuc: string; sonHata: string }>('SELECT son_sonuc AS "sonSonuc", son_hata AS "sonHata" FROM bildirim_posta_hesabi WHERE kisi_id = $1', [kim('satinalma')]);
    assert.deepEqual(hs, { sonSonuc: 'gonderilemedi', sonHata: 'Sunucu kullanıcı adı ve parolayı reddetti (535)' });
    assert.equal(JSON.stringify([s, hs]).includes('ORN-kisi-parolasi'), false);
  });

  test('BEP-08: İK\'da pasife alınan kişinin kuyrukta bekleyen gönderimi gönderilmez; hesabı silinir', async () => {
    const { id } = await kuyrugaAl({ kisiId: kim('satinalma2'), belgeKaydi: 'talep:4' });
    await o().sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [kim('satinalma2')]);
    const h = hat('tamam');
    assert.deepEqual(await tur(h), { gonderilen: 0, hata: 1, ertelenen: 0 });
    assert.equal(h.acilan.length, 0);
    const s = await satir(id);
    assert.deepEqual([s?.durum, s?.neden, s?.icerik, s?.ek], ['gonderilemedi', 'E-posta hesabı kayıtlı değil.', 0, 0]);
    assert.equal(await o().sahip.tek('SELECT 1 FROM bildirim_posta_hesabi WHERE kisi_id = $1', [kim('satinalma2')]), null);
  });
});
