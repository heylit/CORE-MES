import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { ENGEL_ILETISI, cihazEngelleriniSifirla, kisiEngelleriniKur } from '#cekirdek/cihaz-engeli.ts';
import { istekSiniriniSifirla } from '#cekirdek/istek-siniri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { alarmListeCevabi, engelListeCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import type { Engel } from '#paylasilan/sozlesme/guvenlik.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { olayYazicisiniKur, taramaYap } from './servis.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap { durum: number; govde: unknown }
// Müdürün yetkisi olmayan beş farklı okuma: beş farklı işlemde yetki reddi (kural 3 eşiği).
const YASAK_UCLAR = ['/guvenlik/ozet', '/guvenlik/reddedilen-istekler', '/guvenlik-alarmlari', '/guvenlik/engeller', '/guvenlik/kurallar'];

// 4119 a kural 3 ve 4119 eki 4: yetki reddi serisi kişiyi durdurur; 24 saat ve 7 gün birikimli seri yalnız kaydedilir ve alarm
// açar. Gerçek PostgreSQL, gerçek kapı, gerçek tarama.
describe('guvenlik: yetki reddi serisi engeli (4119 kural 3)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiCerezi = '';
  let mudurId = 0;
  let ikinciId = 0;
  let ucuncuId = 0;
  const olaylar: string[] = [];
  let olayGeriAl: () => void = () => undefined;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek(cerez: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap> {
    const basliklar: Record<string, string> = cerez === null ? {} : { cookie: cerez };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, remoteAddress: '10.70.0.2', ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  const gir = async (kullaniciAdi: string, ip = '10.70.0.2'): Promise<{ durum: number; govde: unknown; cerez: string }> => {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA }, remoteAddress: ip });
    return { durum: c.statusCode, govde: c.json(), cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' };
  };
  const tara = () => o().vt.tx((db) => taramaYap(db));
  const ayar = async (deger: string): Promise<void> => {
    const c = await istek(yoneticiCerezi, 'POST', '/ayarlar/guvenlik.engel-yetki-reddi/degistir', { deger });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const engeller = async (kisiAdi: string): Promise<Engel[]> => {
    const c = await istek(yoneticiCerezi, 'GET', '/guvenlik/engeller?gorunum=hepsi&sayfaBoyu=200');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return engelListeCevabi.parse(c.govde).satirlar.filter((e) => e.kural === 'yetki-reddi' && e.kisiAdi === kisiAdi);
  };
  const seri = async (cerez: string): Promise<void> => {
    for (const yol of YASAK_UCLAR) assert.equal((await istek(cerez, 'GET', yol)).durum, 403, yol);
  };
  const sureDk = (e: Engel): number => Math.round((Date.parse(e.bitis) - Date.parse(e.basladi)) / 60_000);

  before(async () => {
    ortam = await testVeritabaniKur('guvenlikretengel');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const rol = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'mudur'");
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    assert.ok(rol && yoneticiRolu);
    await ortam.vt.tx(async (db) => {
      const yonetici = await yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA });
      for (const [ad, kullaniciAdi] of [['Deneme Müdür', 'mudur'], ['Deneme Müdür 2', 'mudur2'], ['Deneme Müdür 3', 'mudur3']] as const) {
        const yeni = await yoneticiOlustur(db, { ad, kullaniciAdi, parola: PAROLA });
        await rolAta(db, yonetici, yeni, rol.id);
        await rolAl(db, yonetici, yeni, yoneticiRolu.id);
        if (kullaniciAdi === 'mudur') mudurId = yeni;
        else if (kullaniciAdi === 'mudur2') ikinciId = yeni;
        else ucuncuId = yeni;
      }
    });
    // Yönetici başka adresten girer: tek yönetici olduğundan cihazı muaftır, testteki adresle karışmasın.
    yoneticiCerezi = (await gir('yonetici', '127.0.0.1')).cerez;
    olayGeriAl = olayYazicisiniKur((metin) => { olaylar.push(metin); });
  });
  after(async () => {
    olayGeriAl();
    istekSiniriniSifirla();
    cihazEngelleriniSifirla();
    await app?.close();
    await ortam?.kaldir();
  });

  test('varsayılan yalnız kaydet: seri kişiye 15 dakikalık kayıt yazar, kişi durmaz, oturumu açık kalır, bildirim yok', async () => {
    const { cerez } = await gir('mudur');
    await seri(cerez);
    await tara();
    const satirlar = await engeller('Deneme Müdür');
    assert.deepEqual(satirlar.map((e) => [e.kip, e.kapsam, e.durum, e.ip, sureDk(e)]), [['kaydet', 'kisi', 'kayit', null, 15]]);
    assert.equal((await istek(cerez, 'GET', '/bildirimler')).durum, 200);
    assert.ok(!olaylar.some((m) => m.includes('Deneme Müdür')), olaylar.join('\n'));
    // Aynı seri ikinci taramada yeni satır yazmaz.
    await tara();
    assert.equal((await engeller('Deneme Müdür')).length, 1);
  });

  test('engelle: oturumlar kapanır, kişi giremez (tek tip 403 ve başvuru kodu), başka kişi etkilenmez; kaldırma hemen açar', async () => {
    await ayar('engelle');
    try {
      const { cerez } = await gir('mudur2');
      const ikinciOturum = (await gir('mudur2', '10.70.0.3')).cerez;
      await seri(cerez);
      await tara();
      const [satir] = await engeller('Deneme Müdür 2');
      assert.ok(satir);
      assert.deepEqual([satir.kip, satir.kapsam, satir.durum, sureDk(satir)], ['engelle', 'kisi', 'etkin', 15]);
      // İki cihazdaki oturum da kapandı.
      assert.equal((await istek(cerez, 'GET', '/bildirimler')).durum, 401);
      assert.equal((await istek(ikinciOturum, 'GET', '/bildirimler')).durum, 401);
      // Doğru parolayla giriş: neden, eşik, süre yok; cihaz engeliyle aynı ileti.
      const giris = await gir('mudur2', '10.70.0.9');
      assert.deepEqual([giris.durum, giris.govde], [403, { kod: 'YETKI_YOK', mesaj: `${ENGEL_ILETISI} Başvuru kodu: ${satir.basvuruKodu}` }]);
      // Yanlış parola engeli öğrenmez: olağan hatalı giriş cevabı.
      const yanlis = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'mudur2', parola: 'yanlis-parola-1' }, remoteAddress: '10.70.0.9' });
      assert.notEqual(yanlis.statusCode, 403, yanlis.body);
      // Hatalı denemeden sonraki kısa bekleme kilidi (oturum kuralı) geçsin.
      await new Promise((bitti) => { setTimeout(bitti, 1100); });
      // Engelli kişinin reddi seriyi uzatmaz: deftere yetki reddi yazılmadı.
      const ret = await o().vt.tek<{ sayi: number }>("SELECT count(*)::int AS sayi FROM guvenlik_red_olayi WHERE kisi_id = $1", [ikinciId]);
      assert.equal(ret?.sayi, YASAK_UCLAR.length);
      // Başka kişi girer.
      assert.equal((await gir('mudur')).durum, 200);
      assert.ok(olaylar.some((m) => m.includes('Deneme Müdür 2') && m.includes('engeli')), olaylar.join('\n'));
      assert.equal((await istek(yoneticiCerezi, 'POST', `/guvenlik/engeller/${String(satir.id)}/kaldir`, {})).durum, 200);
      const son = await gir('mudur2', '10.70.0.9');
      assert.equal(son.durum, 200, JSON.stringify(son.govde));
    } finally {
      await ayar('kaydet');
    }
  });

  test('engel bellekteyken açık kalmış oturum uçta durur (tek tip 403), ret deftere yazılmaz; liste taramada yeniden kurulur', async () => {
    const { cerez } = await gir('mudur', '10.70.0.6');
    const onceki = await o().vt.tek<{ sayi: number }>('SELECT count(*)::int AS sayi FROM guvenlik_red_olayi WHERE kisi_id = $1', [mudurId]);
    kisiEngelleriniKur([{ kisiId: mudurId, bitisMs: Date.now() + 60_000, kod: 'G-9999' }]);
    const c = await istek(cerez, 'GET', '/bildirimler');
    assert.deepEqual([c.durum, c.govde], [403, { kod: 'YETKI_YOK', mesaj: `${ENGEL_ILETISI} Başvuru kodu: G-9999` }]);
    assert.equal((await istek(cerez, 'GET', '/guvenlik/ozet')).durum, 403);
    await tara();
    const sonraki = await o().vt.tek<{ sayi: number }>('SELECT count(*)::int AS sayi FROM guvenlik_red_olayi WHERE kisi_id = $1', [mudurId]);
    assert.equal(sonraki?.sayi, onceki?.sayi);
    // Tablo uygulanan engel tutmadığından tarama listeyi boşaltır.
    assert.equal((await istek(cerez, 'GET', '/bildirimler')).durum, 200);
  });

  test('uzun pencere: kısa eşiğin altında 24 saate yayılan seri 24 saatlik kayıt ve yüksek önemli alarm açar; kapalı kip yazmaz', async () => {
    const yaz = async (kisiId: number, adet: number): Promise<void> => {
      // Her saat başı bir farklı uç: 15 dakikada eşiğe ulaşmaz, 24 saatte 15 farklı işlem olur.
      for (let i = 0; i < adet; i += 1) {
        await o().vt.sorgu(
          "INSERT INTO guvenlik_red_olayi (zaman, neden, kisi_id, yontem, yol, ip) VALUES (now() - make_interval(hours => $1), 'yetki', $2, 'GET', $3, '10.70.0.4')",
          [i + 1, kisiId, `/orn-uzun-${String(i)}`],
        );
      }
    };
    await ayar('kapali');
    await yaz(ucuncuId, 15);
    await tara();
    assert.equal((await engeller('Deneme Müdür 3')).filter((e) => sureDk(e) === 24 * 60).length, 0);
    // Kural kapalıyken uzun pencere alarmı da açılmaz (Test1 D3).
    const kapaliyken = alarmListeCevabi.parse((await istek(yoneticiCerezi, 'GET', '/guvenlik-alarmlari?gorunum=hepsi&sayfaBoyu=200')).govde).satirlar;
    assert.equal(kapaliyken.filter((a) => a.sinyal === 'yetki-reddi-serisi' && a.kisiId === ucuncuId).length, 0);
    await ayar('kaydet');
    await tara();
    const uzun = (await engeller('Deneme Müdür 3')).filter((e) => sureDk(e) === 24 * 60);
    assert.deepEqual(uzun.map((e) => [e.kip, e.kapsam, e.sayi]), [['kaydet', 'kisi', 15]]);
    const alarmlar = alarmListeCevabi.parse((await istek(yoneticiCerezi, 'GET', '/guvenlik-alarmlari?gorunum=hepsi&sayfaBoyu=200')).govde).satirlar;
    const alarm = alarmlar.find((a) => a.sinyal === 'yetki-reddi-serisi' && a.kisiId === ucuncuId);
    assert.ok(alarm, JSON.stringify(alarmlar));
    assert.equal(alarm.onem, 'yuksek');
    // Kişi durmaz: uzun pencere yalnız kaydeder.
    assert.equal((await gir('mudur3', '10.70.0.5')).durum, 200);
    // Kısa pencere bu kişiye kayıt yazmadı: uzun seri kısa eşiğe ulaşmadı.
    assert.equal((await engeller('Deneme Müdür 3')).filter((e) => sureDk(e) === 15).length, 0);
  });
});
