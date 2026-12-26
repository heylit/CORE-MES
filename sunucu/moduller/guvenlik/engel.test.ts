import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { ENGEL_DURUMU, ENGEL_ILETISI, cihazEngelleriniSifirla } from '#cekirdek/cihaz-engeli.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { engelListeCevabi, korumaCevabi, mesaiDisiCevabi, retListeCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import type { Engel } from '#paylasilan/sozlesme/guvenlik.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { ADRES_TARAMASI, YAYILAN_DENEME } from './kurallar.ts';
import { olayYazicisiniKur, taramaYap } from './servis.ts';

const PAROLA = 'dogru-parola-1';
// Oturum modülünün cihaz çerezi adı (oturum/kurallar.ts CIHAZ_CEREZI); başka modülün kurallar dosyası ithal edilmez.
const CIHAZ_CEREZI = 'tmiv2_cihaz';
interface Cevap { durum: number; govde: unknown; basliklar: Record<string, unknown> }

// 4119 a: otomatik cihaz engeli. Gerçek PostgreSQL, gerçek kapı (uygulamaKur), gerçek tarama.
describe('guvenlik: otomatik cihaz engeli (4119)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiCerezi = '';
  const olaylar: string[] = [];
  let olayGeriAl: () => void = () => undefined;
  let ipSayaci = 0;
  const yeniIp = (): string => { ipSayaci += 1; return `10.66.${ipSayaci >> 8}.${ipSayaci & 255}`; };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function istek(yontem: 'GET' | 'POST', yol: string, ip: string, secenek: { cerez?: string; govde?: unknown } = {}): Promise<Cevap> {
    const basliklar: Record<string, string> = secenek.cerez === undefined ? {} : { cookie: secenek.cerez };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: basliklar, remoteAddress: ip, ...(secenek.govde === undefined ? {} : { payload: secenek.govde as object }),
    });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined, basliklar: c.headers };
  }
  // Yönetici 127.0.0.1'den girer: o adres yönetici adresi olarak muaftır, testteki cihazlar başka adrestir.
  const yonetici = (yontem: 'GET' | 'POST', yol: string, govde?: unknown) => istek(yontem, yol, '127.0.0.1', { cerez: yoneticiCerezi, govde });

  const tara = () => o().vt.tx((db) => taramaYap(db));
  const ayar = async (anahtar: string, deger: string): Promise<void> => {
    const c = await yonetici('POST', `/ayarlar/${anahtar}/degistir`, { deger });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  // Mesai dışı kipi yalnız kendi kartının komutuyla yazılır (genel uç 422; 4119-15).
  const mesaiKipi = async (kip: 'kapali' | 'kaydet'): Promise<void> => {
    const beklenen = mesaiDisiCevabi.parse((await yonetici('GET', '/guvenlik/mesai-disi')).govde);
    const govde = { kip, pencere: beklenen.pencere, muafRoller: beklenen.muafRoller, beklenen: { kip: beklenen.kip, pencere: beklenen.pencere, muafRoller: beklenen.muafRoller } };
    const c = await yonetici('POST', '/guvenlik/mesai-disi/degistir', govde);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const tarama = async (ip: string, adet: number = ADRES_TARAMASI.farkliYol): Promise<void> => {
    for (let i = 0; i < adet; i += 1) assert.equal((await istek('GET', `/olmayan-${randomUUID()}`, ip)).durum, 404);
  };
  const cokAd = async (ip: string): Promise<void> => {
    for (let i = 0; i < YAYILAN_DENEME.esik; i += 1) {
      const c = await istek('POST', '/oturum/giris', ip, { govde: { kullaniciAdi: `yok-${String(i)}-${randomUUID().slice(0, 6)}`, parola: 'yanlis-parola-1' } });
      assert.equal(c.durum, 401, JSON.stringify(c.govde));
    }
  };
  const engeller = async (gorunum: 'etkin' | 'hepsi' = 'hepsi'): Promise<Engel[]> => {
    const c = await yonetici('GET', `/guvenlik/engeller?gorunum=${gorunum}&sayfaBoyu=200`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return engelListeCevabi.parse(c.govde).satirlar;
  };
  const ipEngelleri = async (ip: string) => (await engeller()).filter((e) => e.ip === ip);

  before(async () => {
    ortam = await testVeritabaniKur('guvenlikengel');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA }, remoteAddress: '127.0.0.1' });
    assert.equal(c.statusCode, 200, c.body);
    yoneticiCerezi = String(c.headers['set-cookie']).split(';')[0] ?? '';
    olayGeriAl = olayYazicisiniKur((metin) => { olaylar.push(metin); });
  });
  beforeEach(async () => {
    await ayar('guvenlik.engel-adres-taramasi', 'engelle');
    await ayar('guvenlik.engel-cok-ad', 'engelle');
  });
  after(async () => {
    olayGeriAl();
    cihazEngelleriniSifirla();
    await app?.close();
    await ortam?.kaldir();
  });

  test('adres taraması: cihazın bütün istekleri reddedilir, başka cihaz etkilenmez; yöneticiye bildirim ve olay günlüğü', async () => {
    const ip = yeniIp();
    await tarama(ip);
    await tara();
    const [engel] = await ipEngelleri(ip);
    assert.ok(engel);
    assert.deepEqual([engel.kural, engel.kip, engel.kapsam, engel.durum, engel.sayi], ['adres-taramasi', 'engelle', 'tum', 'etkin', ADRES_TARAMASI.farkliYol]);
    assert.equal(Date.parse(engel.bitis) - Date.parse(engel.basladi), 60 * 60 * 1000);
    assert.equal((await istek('GET', '/oturum', ip)).durum, ENGEL_DURUMU);
    assert.equal((await istek('POST', '/oturum/giris', ip, { govde: { kullaniciAdi: 'yonetici', parola: PAROLA } })).durum, ENGEL_DURUMU);
    assert.notEqual((await istek('GET', '/oturum', yeniIp())).durum, ENGEL_DURUMU);
    assert.ok(olaylar.some((m) => m.includes('engeli') && m.includes(ip)), olaylar.join('\n'));
    const bildirimler = (await yonetici('GET', '/bildirimler')).govde as { satirlar: { tur: string; yol: string | null }[] };
    assert.ok(bildirimler.satirlar.some((b) => b.tur === 'guvenlik.kritik-alarm' && b.yol === '/sistem/guvenlik/oturumlar'), JSON.stringify(bildirimler));
  });

  test('engellenen tarafa neden, eşik, süre ya da sayaç gitmez; iki engel türünün cevabı başvuru kodu dışında birebir aynıdır', async () => {
    const tumIp = yeniIp();
    const girisIp = yeniIp();
    await tarama(tumIp);
    await cokAd(girisIp);
    await tara();
    const tum = await istek('POST', '/oturum/giris', tumIp, { govde: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    const giris = await istek('POST', '/oturum/giris', girisIp, { govde: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    const [tumEngel] = await ipEngelleri(tumIp);
    const [girisEngel] = await ipEngelleri(girisIp);
    assert.ok(tumEngel && girisEngel);
    // 403: 429 istemcide eş zamanlı giriş sayılıp yeniden denenirdi (istemci oturum.ts girisCakismasiMi).
    assert.equal(tum.durum, 403);
    assert.deepEqual(tum.govde, { kod: 'YETKI_YOK', mesaj: `${ENGEL_ILETISI} Başvuru kodu: ${tumEngel.basvuruKodu}` });
    assert.deepEqual(giris.govde, { kod: 'YETKI_YOK', mesaj: `${ENGEL_ILETISI} Başvuru kodu: ${girisEngel.basvuruKodu}` });
    assert.match(tumEngel.basvuruKodu, /^G-\d{4,}$/);
    const kodsuz = (c: Cevap) => [c.durum, JSON.stringify(c.govde).replace(/G-\d+/, 'G-?')];
    assert.deepEqual(kodsuz(giris), kodsuz(tum));
    for (const c of [tum, giris]) {
      assert.equal(c.basliklar['retry-after'], undefined);
      assert.doesNotMatch(JSON.stringify(c.govde).replace(/G-\d+/, ''), /\d|tarama|adla|dakika|sure|süre|esik|eşik|sayı|kural/i);
    }
  });

  test('giriş ucundaki engel reddi yetki reddi defterine düşmez (kişili istekte de)', async () => {
    // Oturum başka adresten açılır: tek yöneticinin oturum adresi muaftır, engellenen adres o değildir.
    const giris = await istek('POST', '/oturum/giris', yeniIp(), { govde: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(giris.durum, 200, JSON.stringify(giris.govde));
    const cerez = String(giris.basliklar['set-cookie']).split(';')[0] ?? '';
    const ip = yeniIp();
    await cokAd(ip);
    await tara();
    const c = await istek('POST', '/oturum/giris', ip, { cerez, govde: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(c.durum, ENGEL_DURUMU);
    await tara();
    const retler = retListeCevabi.parse((await yonetici('GET', '/guvenlik/reddedilen-istekler?neden=yetki&sayfaBoyu=200')).govde).satirlar;
    assert.equal(retler.filter((r) => r.yol.startsWith('/oturum')).length, 0, JSON.stringify(retler));
  });

  test('çok adla giriş: cihazdan yalnız giriş reddedilir; öbür istekler sürer; süre 30 dakika', async () => {
    const ip = yeniIp();
    await cokAd(ip);
    await tara();
    const [engel] = await ipEngelleri(ip);
    assert.ok(engel);
    assert.deepEqual([engel.kural, engel.kapsam, engel.durum], ['cok-ad', 'giris', 'etkin']);
    assert.equal(Date.parse(engel.bitis) - Date.parse(engel.basladi), 30 * 60 * 1000);
    assert.equal((await istek('POST', '/oturum/giris', ip, { govde: { kullaniciAdi: 'yonetici', parola: PAROLA } })).durum, ENGEL_DURUMU);
    assert.equal((await istek('GET', '/oturum', ip)).durum, 200);
  });

  test('muafiyet: kayıtlı ortak cihaz çereziyle istek geçer, aynı adresteki kayıtsız istek reddedilir', async () => {
    const kayit = await yonetici('POST', '/oturum/ortak-cihazlar', { ad: 'ORN-Tezgah tableti' });
    assert.equal(kayit.durum, 200, JSON.stringify(kayit.govde));
    const cerez = ([] as string[]).concat((kayit.basliklar['set-cookie'] as string | string[] | undefined) ?? [])
      .find((c) => c.startsWith(`${CIHAZ_CEREZI}=`))?.split(';')[0];
    assert.ok(cerez);
    const ip = yeniIp();
    await tarama(ip);
    await tara();
    assert.equal((await ipEngelleri(ip)).length, 1);
    assert.equal((await istek('GET', '/oturum', ip)).durum, ENGEL_DURUMU);
    assert.equal((await istek('GET', '/oturum', ip, { cerez })).durum, 200);
    assert.equal((await istek('POST', '/oturum/giris', ip, { cerez, govde: { kullaniciAdi: 'yonetici', parola: PAROLA } })).durum, 200);
    // Uydurma çerez muaf değildir.
    assert.equal((await istek('GET', '/oturum', ip, { cerez: `${CIHAZ_CEREZI}=uydurma-belirtec` })).durum, ENGEL_DURUMU);
  });

  test('muafiyet: yalnız son etkin yöneticinin açık oturumlu cihazı muaftır; ikinci yönetici gelince muafiyet kalkar', async () => {
    const adres = yeniIp();
    const giris = await istek('POST', '/oturum/giris', adres, { govde: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(giris.durum, 200, JSON.stringify(giris.govde));
    await tarama(adres);
    await tara();
    assert.equal((await ipEngelleri(adres)).length, 0);
    await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici 2', kullaniciAdi: 'yonetici2', parola: PAROLA }));
    await tarama(adres, 1);
    await tara();
    assert.equal((await ipEngelleri(adres)).length, 1);
  });

  test('muafiyet: VPN aralığındaki ve yöneticinin açık oturumlu cihazı engellenmez', async () => {
    await ayar('guvenlik.vpn-adres-araligi', '10.31.0.0/16');
    try {
      await tarama('10.31.0.9');
      await tarama('127.0.0.1');
      await tara();
      assert.equal((await ipEngelleri('10.31.0.9')).length, 0);
      assert.equal((await ipEngelleri('127.0.0.1')).length, 0);
      assert.equal((await istek('GET', '/oturum', '10.31.0.9')).durum, 200);
    } finally {
      await ayar('guvenlik.vpn-adres-araligi', '');
    }
  });

  test('sürekli muafiyet: bu makine (::1) ve ters vekil adresi, yönetici oturumu olmadan da engellenmez', async () => {
    // ::1'den yönetici oturumu yoktur (yönetici 127.0.0.1'den girdi); muafiyet yalnız sürekli listeden gelir.
    const vekil = '10.67.0.5';
    const onceki = process.env.TMIV2_VEKIL_ADRESI;
    process.env.TMIV2_VEKIL_ADRESI = vekil;
    try {
      const kontrol = yeniIp();
      await tarama('::1');
      await tarama(vekil);
      await tarama(kontrol);
      await tara();
      assert.equal((await ipEngelleri('::1')).length, 0);
      assert.equal((await ipEngelleri(vekil)).length, 0);
      assert.equal((await ipEngelleri(kontrol)).length, 1);
      assert.equal((await istek('GET', '/oturum', '::1')).durum, 200);
      assert.equal((await istek('GET', '/oturum', vekil)).durum, 200);
    } finally {
      if (onceki === undefined) delete process.env.TMIV2_VEKIL_ADRESI;
      else process.env.TMIV2_VEKIL_ADRESI = onceki;
    }
  });

  test('giriş engeli ilk PIN belirleme kapısında da aynı cevabı verir', async () => {
    const ip = yeniIp();
    await cokAd(ip);
    await tara();
    const c = await istek('POST', '/oturum/pin-belirle', ip, { govde: { kullaniciAdi: 'yonetici', geciciPin: '1234', yeniPin: '5678' } });
    const [engel] = await ipEngelleri(ip);
    assert.ok(engel);
    assert.deepEqual([c.durum, c.govde], [ENGEL_DURUMU, { kod: 'YETKI_YOK', mesaj: `${ENGEL_ILETISI} Başvuru kodu: ${engel.basvuruKodu}` }]);
    // Engelsiz cihazdan aynı istek kapıdan geçer (kural reddi engel cevabı değildir).
    const serbest = await istek('POST', '/oturum/pin-belirle', yeniIp(), { govde: { kullaniciAdi: 'yonetici', geciciPin: '1234', yeniPin: '5678' } });
    assert.notEqual(serbest.durum, ENGEL_DURUMU, JSON.stringify(serbest.govde));
  });

  test('kip: yalnız kaydet engellemez ama listeye yazar, tekrar yazmaz; kapalı hiçbir şey yazmaz', async () => {
    await ayar('guvenlik.engel-adres-taramasi', 'kaydet');
    const ip = yeniIp();
    await tarama(ip);
    await tara();
    await tara();
    // Kayıt sürerken gelen yeni olay ikinci kayıt açmaz.
    await tarama(ip, 1);
    await tara();
    const kayitlar = await ipEngelleri(ip);
    assert.deepEqual(kayitlar.map((e) => [e.kip, e.durum]), [['kaydet', 'kayit']]);
    assert.equal((await istek('GET', '/oturum', ip)).durum, 200);
    assert.equal((await engeller('etkin')).filter((e) => e.ip === ip).length, 0);
    // Yalnız kaydet sessizdir: bildirim ve olay günlüğü yok (ölçüm).
    assert.ok(!olaylar.some((m) => m.includes(ip) && m.includes('engeli')), olaylar.join('\n'));

    await ayar('guvenlik.engel-adres-taramasi', 'kapali');
    const ip2 = yeniIp();
    await tarama(ip2);
    await tara();
    assert.equal((await ipEngelleri(ip2)).length, 0);
    assert.equal((await istek('GET', '/oturum', ip2)).durum, 200);
  });

  test('kaldırma: engel hemen kalkar; aynı eski olaylarla geri gelmez, yeni olayla gelir; ikinci kaldırma 404', async () => {
    const ip = yeniIp();
    await tarama(ip);
    await tara();
    const [engel] = await ipEngelleri(ip);
    assert.ok(engel);
    assert.equal((await istek('GET', '/oturum', ip)).durum, ENGEL_DURUMU);
    assert.equal((await yonetici('POST', `/guvenlik/engeller/${String(engel.id)}/kaldir`, {})).durum, 200);
    assert.equal((await istek('GET', '/oturum', ip)).durum, 200);
    const [kalkan] = await ipEngelleri(ip);
    assert.equal(kalkan?.durum, 'kaldirildi');
    assert.equal(kalkan?.kaldiranAdi, 'Deneme Yönetici');
    assert.equal((await yonetici('POST', `/guvenlik/engeller/${String(engel.id)}/kaldir`, {})).durum, 404);
    await tara();
    assert.equal((await ipEngelleri(ip)).length, 1);
    assert.equal((await istek('GET', '/oturum', ip)).durum, 200);
    await tarama(ip, 1);
    await tara();
    assert.equal((await ipEngelleri(ip)).filter((e) => e.durum === 'etkin').length, 1);
  });

  test('koruma ekranı otomatik engel maddesini kipe göre gösterir', async () => {
    const madde = async () => korumaCevabi.parse((await yonetici('GET', '/guvenlik/koruma')).govde).maddeler.find((m) => m.anahtar === 'otomatik-engel');
    assert.equal((await madde())?.durum, 'acik');
    await ayar('guvenlik.engel-adres-taramasi', 'kaydet');
    await ayar('guvenlik.engel-cok-ad', 'kapali');
    assert.equal((await madde())?.durum, 'uyari');
    await ayar('guvenlik.engel-adres-taramasi', 'kapali');
    // Genel istek sınırı (kural 4) varsayılanı yalnız kaydettir: madde uyarıda kalır.
    assert.equal((await madde())?.durum, 'uyari');
    await ayar('guvenlik.engel-istek-siniri', 'kapali');
    // Yetki reddi serisi (kural 3) varsayılanı da yalnız kaydettir.
    assert.equal((await madde())?.durum, 'uyari');
    await ayar('guvenlik.engel-yetki-reddi', 'kapali');
    // Toplu silme (kural 5a) varsayılanı da yalnız kaydettir.
    assert.equal((await madde())?.durum, 'uyari');
    await ayar('guvenlik.engel-toplu-islem', 'kapali');
    // Mesai dışı kullanım (dilim 4c) varsayılanı da yalnız kaydettir.
    assert.equal((await madde())?.durum, 'uyari');
    assert.equal((await yonetici('POST', '/ayarlar/guvenlik.engel-mesai-disi/degistir', { deger: 'kapali' })).durum, 422);
    await mesaiKipi('kapali');
    assert.equal((await madde())?.durum, 'kapali');
    await mesaiKipi('kaydet');
    await ayar('guvenlik.engel-istek-siniri', 'kaydet');
    await ayar('guvenlik.engel-yetki-reddi', 'kaydet');
    await ayar('guvenlik.engel-toplu-islem', 'kaydet');
  });
});
